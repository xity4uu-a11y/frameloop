import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CanvasStage } from './components/CanvasStage';
import { ExportBanner } from './components/ExportBanner';
import { InspectorPanel } from './components/InspectorPanel';
import { TimelineTrimmer } from './components/TimelineTrimmer';
import { Toolbar } from './components/Toolbar';
import {
  clampTrimRange,
  compositeFrame,
  evaluateZoomState,
  resolveCanvasDimensions,
  zoomAt
} from './lib/compositor';
import {
  createDefaultDemoKeyframes,
  DEMO_DURATION_SEC,
  DEMO_SOURCE_HEIGHT,
  DEMO_SOURCE_WIDTH,
  renderDemoScene
} from './lib/demoScene';
import {
  DEFAULT_STUDIO_CONFIG,
  loadCommunityPresets,
  presetToStudioConfig
} from './lib/presets';
import {
  exportCompositedGif,
  exportCompositedWebM,
  startScreenCaptureSession,
  triggerBlobDownload,
  type LiveCaptureHandle,
  type RecordedClip
} from './lib/recorder';
import type {
  BackdropId,
  ExportConfig,
  ExportProgress,
  ExportResult,
  FrameLayout,
  FramingConfig,
  PresetPlugin,
  SourceMode,
  SpringConfig,
  StudioConfig,
  ThemeMode,
  TrimRange,
  ZoomEvaluation,
  ZoomKeyframe
} from './types';

export function App() {
  const presets = useMemo(() => loadCommunityPresets(), []);
  const initialPreset = presets[0] ?? null;

  const [theme, setTheme] = useState<ThemeMode>('light');
  const [activePresetId, setActivePresetId] = useState<string | null>(initialPreset?.id ?? null);
  const [config, setConfig] = useState<StudioConfig>(() =>
    initialPreset ? presetToStudioConfig(initialPreset) : DEFAULT_STUDIO_CONFIG
  );

  const [sourceMode, setSourceMode] = useState<SourceMode>('demo');
  const [sourceDims, setSourceDims] = useState({
    width: DEMO_SOURCE_WIDTH,
    height: DEMO_SOURCE_HEIGHT
  });
  const [totalDuration, setTotalDuration] = useState<number>(DEMO_DURATION_SEC);
  const [trim, setTrim] = useState<TrimRange>({ inTime: 0, outTime: DEMO_DURATION_SEC });
  const [currentTime, setCurrentTime] = useState<number>(0);
  const [isPlaying, setIsPlaying] = useState<boolean>(true);

  const [keyframes, setKeyframes] = useState<ZoomKeyframe[]>(() => createDefaultDemoKeyframes());
  const [selectedKeyframeId, setSelectedKeyframeId] = useState<string | null>(() => {
    const defaults = createDefaultDemoKeyframes();
    return defaults[0]?.id ?? null;
  });

  const [exportProgress, setExportProgress] = useState<ExportProgress | null>(null);
  const [exportResult, setExportResult] = useState<ExportResult | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const demoCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const captureHandleRef = useRef<LiveCaptureHandle | null>(null);
  const recordedClipRef = useRef<RecordedClip | null>(null);
  const lastLayoutRef = useRef<FrameLayout | null>(null);
  const exportAbortRef = useRef<AbortController | null>(null);

  const timeRef = useRef<number>(0);
  const isPlayingRef = useRef<boolean>(isPlaying);
  const trimRef = useRef<TrimRange>(trim);
  const configRef = useRef<StudioConfig>(config);
  const keyframesRef = useRef<ZoomKeyframe[]>(keyframes);
  const sourceModeRef = useRef<SourceMode>(sourceMode);
  const sourceDimsRef = useRef(sourceDims);

  useEffect(() => {
    isPlayingRef.current = isPlaying;
  }, [isPlaying]);
  useEffect(() => {
    trimRef.current = trim;
  }, [trim]);
  useEffect(() => {
    configRef.current = config;
  }, [config]);
  useEffect(() => {
    keyframesRef.current = keyframes;
  }, [keyframes]);
  useEffect(() => {
    sourceModeRef.current = sourceMode;
  }, [sourceMode]);
  useEffect(() => {
    sourceDimsRef.current = sourceDims;
  }, [sourceDims]);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);

  const previewDims = useMemo(
    () => resolveCanvasDimensions(config.framing.aspectRatio, 960),
    [config.framing.aspectRatio]
  );

  const zoomState: ZoomEvaluation = useMemo(
    () => evaluateZoomState(currentTime, keyframes, config.spring),
    [currentTime, keyframes, config.spring]
  );

  // Create reusable offscreen canvas for Demo Scene + hidden video element for screen clips
  useEffect(() => {
    const offscreen = document.createElement('canvas');
    offscreen.width = DEMO_SOURCE_WIDTH;
    offscreen.height = DEMO_SOURCE_HEIGHT;
    demoCanvasRef.current = offscreen;

    const vid = document.createElement('video');
    vid.muted = true;
    vid.playsInline = true;
    vid.preload = 'auto';
    videoRef.current = vid;

    return () => {
      if (captureHandleRef.current) {
        void captureHandleRef.current.stop();
      }
      if (recordedClipRef.current) {
        URL.revokeObjectURL(recordedClipRef.current.objectUrl);
      }
      if (exportAbortRef.current) {
        exportAbortRef.current.abort();
      }
    };
  }, []);

  // Main real-time 60fps compositing loop
  useEffect(() => {
    let rafId = 0;
    let lastWallMs = performance.now();
    let lastUiSyncMs = 0;

    const tick = (nowMs: number) => {
      const dtSec = Math.min(0.1, Math.max(0, (nowMs - lastWallMs) / 1000));
      lastWallMs = nowMs;

      const mode = sourceModeRef.current;
      const activeTrim = trimRef.current;

      if (mode === 'demo' && isPlayingRef.current) {
        let nextT = timeRef.current + dtSec;
        if (nextT > activeTrim.outTime || nextT < activeTrim.inTime) {
          nextT = activeTrim.inTime;
        }
        timeRef.current = nextT;
      } else if (mode === 'recorded' && videoRef.current) {
        const vid = videoRef.current;
        if (isPlayingRef.current) {
          if (vid.paused && vid.readyState >= 2) {
            void vid.play().catch(() => {});
          }
          if (vid.currentTime >= activeTrim.outTime || vid.currentTime < activeTrim.inTime - 0.05) {
            vid.currentTime = activeTrim.inTime;
          }
          timeRef.current = vid.currentTime;
        } else if (!vid.paused) {
          vid.pause();
        }
      }

      const canvas = canvasRef.current;
      if (canvas) {
        const ctx = canvas.getContext('2d');
        if (ctx) {
          const cw = canvas.width;
          const ch = canvas.height;
          const activeConfig = configRef.current;
          const activeKeyframes = keyframesRef.current;

          if (mode === 'demo' && demoCanvasRef.current) {
            const dCtx = demoCanvasRef.current.getContext('2d');
            if (dCtx) {
              renderDemoScene(dCtx, DEMO_SOURCE_WIDTH, DEMO_SOURCE_HEIGHT, timeRef.current);
              const { layout } = compositeFrame(
                ctx,
                demoCanvasRef.current,
                DEMO_SOURCE_WIDTH,
                DEMO_SOURCE_HEIGHT,
                cw,
                ch,
                activeConfig,
                timeRef.current,
                activeKeyframes
              );
              lastLayoutRef.current = layout;
            }
          } else if ((mode === 'live' || mode === 'recorded') && videoRef.current) {
            const vid = videoRef.current;
            if (vid.readyState >= 2) {
              const vw = vid.videoWidth || sourceDimsRef.current.width;
              const vh = vid.videoHeight || sourceDimsRef.current.height;
              const { layout } = compositeFrame(
                ctx,
                vid,
                vw,
                vh,
                cw,
                ch,
                activeConfig,
                mode === 'live' ? 0 : timeRef.current,
                mode === 'live' ? [] : activeKeyframes
              );
              lastLayoutRef.current = layout;
            }
          }
        }
      }

      // Sync React playhead timecode cleanly at ~20Hz while playing
      if (nowMs - lastUiSyncMs > 48) {
        lastUiSyncMs = nowMs;
        setCurrentTime(Number(timeRef.current.toFixed(2)));
      }

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [previewDims.width, previewDims.height]);

  // Spacebar Play/Pause shortcut
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.code !== 'Space') return;
      const tag = (event.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || tag === 'BUTTON') return;
      if (sourceModeRef.current === 'live') return;
      event.preventDefault();
      setIsPlaying((prev) => !prev);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const handleStopCapture = useCallback(async () => {
    const handle = captureHandleRef.current;
    if (!handle) return;
    captureHandleRef.current = null;

    try {
      const clip = await handle.stop();
      if (recordedClipRef.current) {
        URL.revokeObjectURL(recordedClipRef.current.objectUrl);
      }
      recordedClipRef.current = clip;

      const vid = videoRef.current;
      if (vid) {
        vid.srcObject = null;
        vid.src = clip.objectUrl;
        vid.load();
        await new Promise<void>((resolve) => {
          const done = () => resolve();
          vid.addEventListener('loadedmetadata', done, { once: true });
          setTimeout(done, 500);
        });
      }

      const resolvedDuration =
        vid && Number.isFinite(vid.duration) && vid.duration > 0.25
          ? Number(vid.duration.toFixed(2))
          : clip.durationSec;

      const w = vid?.videoWidth || clip.width;
      const h = vid?.videoHeight || clip.height;

      setSourceDims({ width: w, height: h });
      setTotalDuration(resolvedDuration);
      setTrim(clampTrimRange(0, resolvedDuration, resolvedDuration));
      timeRef.current = 0;
      setCurrentTime(0);
      setKeyframes([]);
      setSelectedKeyframeId(null);
      setSourceMode('recorded');
      setIsPlaying(true);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to finalize screen capture.');
      setSourceMode('demo');
    }
  }, []);

  const handleStartCapture = useCallback(async () => {
    setErrorMessage(null);
    try {
      const handle = await startScreenCaptureSession(() => {
        void handleStopCapture();
      });
      captureHandleRef.current = handle;

      const vid = videoRef.current;
      if (vid) {
        vid.pause();
        vid.removeAttribute('src');
        vid.srcObject = handle.stream;
        await vid.play().catch(() => {});
      }

      const trackSettings = handle.stream.getVideoTracks()[0]?.getSettings();
      setSourceDims({
        width: trackSettings?.width ?? 1280,
        height: trackSettings?.height ?? 720
      });
      setSourceMode('live');
      setIsPlaying(false);
    } catch (err) {
      if (err instanceof DOMException && err.name === 'NotAllowedError') {
        setErrorMessage('Screen capture permission was dismissed. You can test anytime with Load Demo Scene.');
      } else {
        setErrorMessage(err instanceof Error ? err.message : 'Unable to start screen capture.');
      }
    }
  }, [handleStopCapture]);

  const handleLoadDemo = useCallback(() => {
    setErrorMessage(null);
    if (videoRef.current) {
      videoRef.current.pause();
      videoRef.current.srcObject = null;
      videoRef.current.removeAttribute('src');
    }
    if (recordedClipRef.current) {
      URL.revokeObjectURL(recordedClipRef.current.objectUrl);
      recordedClipRef.current = null;
    }

    const demoKfs = createDefaultDemoKeyframes();
    setSourceMode('demo');
    setSourceDims({ width: DEMO_SOURCE_WIDTH, height: DEMO_SOURCE_HEIGHT });
    setTotalDuration(DEMO_DURATION_SEC);
    setTrim({ inTime: 0, outTime: DEMO_DURATION_SEC });
    timeRef.current = 0;
    setCurrentTime(0);
    setKeyframes(demoKfs);
    setSelectedKeyframeId(demoKfs[0]?.id ?? null);
    setIsPlaying(true);
  }, []);

  const handleSeek = useCallback((nextTime: number) => {
    const clamped = Math.max(trimRef.current.inTime, Math.min(trimRef.current.outTime, nextTime));
    timeRef.current = clamped;
    setCurrentTime(clamped);
    if (sourceModeRef.current === 'recorded' && videoRef.current) {
      videoRef.current.currentTime = clamped;
    }
  }, []);

  const handleAddZoomAtPoint = useCallback((x: number, y: number) => {
    const kf = zoomAt(
      x,
      y,
      1.85,
      timeRef.current,
      2.4,
      `Focus (${Math.round(x * 100)}%, ${Math.round(y * 100)}%)`
    );
    setKeyframes((prev) => [...prev, kf].sort((a, b) => a.timeSec - b.timeSec));
    setSelectedKeyframeId(kf.id);
  }, []);

  const handleAddKeyframeAtPlayhead = useCallback(() => {
    handleAddZoomAtPoint(0.5, 0.5);
  }, [handleAddZoomAtPoint]);

  const handleSelectKeyframe = useCallback(
    (id: string) => {
      setSelectedKeyframeId(id);
      const target = keyframesRef.current.find((k) => k.id === id);
      if (target) {
        const previewAt = Math.min(
          trimRef.current.outTime,
          Math.max(trimRef.current.inTime, target.timeSec + configRef.current.spring.transitionSec)
        );
        handleSeek(previewAt);
      }
    },
    [handleSeek]
  );

  const handleUpdateKeyframe = useCallback((id: string, patch: Partial<ZoomKeyframe>) => {
    setKeyframes((prev) =>
      prev
        .map((kf) => (kf.id === id ? { ...kf, ...patch } : kf))
        .sort((a, b) => a.timeSec - b.timeSec)
    );
  }, []);

  const handleDeleteKeyframe = useCallback((id: string) => {
    setKeyframes((prev) => prev.filter((kf) => kf.id !== id));
    setSelectedKeyframeId((prev) => (prev === id ? null : prev));
  }, []);

  const handleApplyPreset = useCallback((preset: PresetPlugin) => {
    setActivePresetId(preset.id);
    setConfig(presetToStudioConfig(preset));
  }, []);

  const handleUpdateFraming = useCallback((patch: Partial<FramingConfig>) => {
    setActivePresetId(null);
    setConfig((prev) => ({ ...prev, framing: { ...prev.framing, ...patch } }));
  }, []);

  const handleUpdateBackdrop = useCallback((backdropId: BackdropId) => {
    setActivePresetId(null);
    setConfig((prev) => ({ ...prev, backdropId }));
  }, []);

  const handleUpdateSpring = useCallback((patch: Partial<SpringConfig>) => {
    setActivePresetId(null);
    setConfig((prev) => ({ ...prev, spring: { ...prev.spring, ...patch } }));
  }, []);

  const handleUpdateExport = useCallback((patch: Partial<ExportConfig>) => {
    setActivePresetId(null);
    setConfig((prev) => ({ ...prev, exportSettings: { ...prev.exportSettings, ...patch } }));
  }, []);

  const runExport = useCallback(async (format: 'gif' | 'webm') => {
    setErrorMessage(null);
    if (exportResult) {
      URL.revokeObjectURL(exportResult.objectUrl);
      setExportResult(null);
    }

    const controller = new AbortController();
    exportAbortRef.current = controller;
    setIsPlaying(false);

    try {
      const common = {
        sourceMode: sourceModeRef.current,
        sourceVideo: videoRef.current,
        sourceWidth: sourceDimsRef.current.width,
        sourceHeight: sourceDimsRef.current.height,
        totalDurationSec: totalDuration,
        trim: trimRef.current,
        config: configRef.current,
        keyframes: keyframesRef.current,
        onProgress: setExportProgress,
        signal: controller.signal
      };

      const result =
        format === 'gif' ? await exportCompositedGif(common) : await exportCompositedWebM(common);

      setExportProgress(null);
      setExportResult(result);
      triggerBlobDownload(result.objectUrl, result.filename);
    } catch (err) {
      setExportProgress(null);
      if (!(err instanceof DOMException && err.name === 'AbortError')) {
        setErrorMessage(err instanceof Error ? err.message : `Failed to export ${format.toUpperCase()}.`);
      }
    } finally {
      exportAbortRef.current = null;
    }
  }, [exportResult, totalDuration]);

  const handleCancelExport = useCallback(() => {
    exportAbortRef.current?.abort();
    setExportProgress(null);
  }, []);

  const handleDismissResult = useCallback(() => {
    if (exportResult) {
      URL.revokeObjectURL(exportResult.objectUrl);
    }
    setExportResult(null);
  }, [exportResult]);

  return (
    <div className="studio-shell">
      <Toolbar
        sourceMode={sourceMode}
        isExporting={exportProgress !== null}
        theme={theme}
        onStartCapture={() => void handleStartCapture()}
        onStopCapture={() => void handleStopCapture()}
        onLoadDemo={handleLoadDemo}
        onExportGif={() => void runExport('gif')}
        onExportWebm={() => void runExport('webm')}
        onToggleTheme={() => setTheme((prev) => (prev === 'light' ? 'dark' : 'light'))}
      />

      <main className="studio-body">
        <div className="stage-column">
          <CanvasStage
            canvasRef={canvasRef}
            canvasWidth={previewDims.width}
            canvasHeight={previewDims.height}
            sourceWidth={sourceDims.width}
            sourceHeight={sourceDims.height}
            sourceMode={sourceMode}
            isPlaying={isPlaying}
            currentTime={currentTime}
            totalDuration={totalDuration}
            lastLayoutRef={lastLayoutRef}
            zoomState={zoomState}
            onTogglePlay={() => setIsPlaying((prev) => !prev)}
            onJumpToStart={() => handleSeek(trim.inTime)}
            onAddZoomAtPoint={handleAddZoomAtPoint}
          />

          <TimelineTrimmer
            totalDuration={totalDuration}
            currentTime={currentTime}
            trim={trim}
            gifMaxDurationSec={config.exportSettings.gifMaxDurationSec}
            keyframes={keyframes}
            selectedKeyframeId={selectedKeyframeId}
            disabled={sourceMode === 'live' || exportProgress !== null}
            onSeek={handleSeek}
            onChangeTrim={setTrim}
            onSelectKeyframe={handleSelectKeyframe}
            onAddKeyframeAtPlayhead={handleAddKeyframeAtPlayhead}
            onClearKeyframes={() => {
              setKeyframes([]);
              setSelectedKeyframeId(null);
            }}
          />

          <ExportBanner
            progress={exportProgress}
            result={exportResult}
            onCancel={handleCancelExport}
            onDismissResult={handleDismissResult}
          />

          {errorMessage && (
            <div className="error-toast" role="alert">
              <span>{errorMessage}</span>
              <button
                type="button"
                className="btn btn-sm btn-danger"
                onClick={() => setErrorMessage(null)}
              >
                Dismiss
              </button>
            </div>
          )}
        </div>

        <InspectorPanel
          config={config}
          presets={presets}
          activePresetId={activePresetId}
          keyframes={keyframes}
          selectedKeyframeId={selectedKeyframeId}
          totalDuration={totalDuration}
          trim={trim}
          onApplyPreset={handleApplyPreset}
          onUpdateFraming={handleUpdateFraming}
          onUpdateBackdrop={handleUpdateBackdrop}
          onUpdateSpring={handleUpdateSpring}
          onUpdateExport={handleUpdateExport}
          onSelectKeyframe={handleSelectKeyframe}
          onUpdateKeyframe={handleUpdateKeyframe}
          onDeleteKeyframe={handleDeleteKeyframe}
          onAddKeyframeAtPlayhead={handleAddKeyframeAtPlayhead}
        />
      </main>
    </div>
  );
}
