import { clampTrimRange, compositeFrame, resolveCanvasDimensions } from './compositor';
import { DEMO_SOURCE_HEIGHT, DEMO_SOURCE_WIDTH, renderDemoScene } from './demoScene';
import { encodeGif89a, type GifFrameInput } from './gifEncoder';
import type {
  ExportProgress,
  ExportResult,
  SourceMode,
  StudioConfig,
  TrimRange,
  ZoomKeyframe
} from '../types';

export interface LiveCaptureHandle {
  stream: MediaStream;
  stop: () => Promise<RecordedClip>;
}

export interface RecordedClip {
  blob: Blob;
  objectUrl: string;
  durationSec: number;
  width: number;
  height: number;
  mimeType: string;
}

export function pickSupportedWebmMimeType(): string {
  if (typeof MediaRecorder === 'undefined') {
    return 'video/webm';
  }
  const candidates = [
    'video/webm;codecs=vp9',
    'video/webm;codecs=vp8',
    'video/webm'
  ];
  for (const mime of candidates) {
    if (MediaRecorder.isTypeSupported(mime)) {
      return mime;
    }
  }
  return 'video/webm';
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} kB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function formatTimecode(seconds: number): string {
  const safe = Math.max(0, seconds);
  const mins = Math.floor(safe / 60);
  const secs = Math.floor(safe % 60);
  const tenths = Math.floor((safe % 1) * 10);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${tenths}`;
}

export function triggerBlobDownload(objectUrl: string, filename: string): void {
  const anchor = document.createElement('a');
  anchor.href = objectUrl;
  anchor.download = filename;
  anchor.rel = 'noopener';
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
}

/**
 * Starts a browser-only screen capture session via `getDisplayMedia()` and records
 * raw frames locally in memory using `MediaRecorder`. Zero network requests.
 */
export async function startScreenCaptureSession(
  onTrackEnded?: () => void
): Promise<LiveCaptureHandle> {
  if (
    typeof navigator === 'undefined' ||
    !navigator.mediaDevices ||
    typeof navigator.mediaDevices.getDisplayMedia !== 'function'
  ) {
    throw new Error(
      'Screen capture is not available in this browser context. Use HTTPS/localhost or Load Demo Scene.'
    );
  }

  const stream = await navigator.mediaDevices.getDisplayMedia({
    video: {
      frameRate: { ideal: 30, max: 60 }
    },
    audio: false
  });

  const videoTrack = stream.getVideoTracks()[0];
  const settings = videoTrack?.getSettings();
  const initialW = settings?.width ?? 1280;
  const initialH = settings?.height ?? 720;

  const mimeType = pickSupportedWebmMimeType();
  const recorder = new MediaRecorder(stream, {
    mimeType,
    videoBitsPerSecond: 6_000_000
  });

  const chunks: Blob[] = [];
  const startedAt = performance.now();

  recorder.ondataavailable = (event) => {
    if (event.data && event.data.size > 0) {
      chunks.push(event.data);
    }
  };

  let resolvedClip: RecordedClip | null = null;
  let stopPromise: Promise<RecordedClip> | null = null;

  const stop = (): Promise<RecordedClip> => {
    if (resolvedClip) return Promise.resolve(resolvedClip);
    if (stopPromise) return stopPromise;

    stopPromise = new Promise<RecordedClip>((resolve) => {
      recorder.onstop = () => {
        const elapsedSec = Math.max(0.5, (performance.now() - startedAt) / 1000);
        const blob = new Blob(chunks, { type: mimeType });
        const objectUrl = URL.createObjectURL(blob);
        const trackSettings = videoTrack?.getSettings();
        resolvedClip = {
          blob,
          objectUrl,
          durationSec: Number(elapsedSec.toFixed(2)),
          width: trackSettings?.width ?? initialW,
          height: trackSettings?.height ?? initialH,
          mimeType
        };
        stream.getTracks().forEach((track) => track.stop());
        resolve(resolvedClip);
      };

      if (recorder.state !== 'inactive') {
        recorder.stop();
      } else {
        stream.getTracks().forEach((track) => track.stop());
        const blob = new Blob(chunks, { type: mimeType });
        resolvedClip = {
          blob,
          objectUrl: URL.createObjectURL(blob),
          durationSec: Math.max(0.5, Number(((performance.now() - startedAt) / 1000).toFixed(2))),
          width: initialW,
          height: initialH,
          mimeType
        };
        resolve(resolvedClip);
      }
    });

    return stopPromise;
  };

  if (videoTrack) {
    videoTrack.addEventListener('ended', () => {
      onTrackEnded?.();
    });
  }

  recorder.start(250);
  return { stream, stop };
}

function nextFrameYield(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

function seekVideoTo(video: HTMLVideoElement, targetSec: number): Promise<void> {
  return new Promise((resolve) => {
    const safeTime = Math.max(
      0,
      Math.min(targetSec, Number.isFinite(video.duration) ? Math.max(0, video.duration - 0.01) : targetSec)
    );
    if (Math.abs(video.currentTime - safeTime) < 0.004 && video.readyState >= 2) {
      resolve();
      return;
    }

    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      video.removeEventListener('seeked', finish);
      resolve();
    };

    video.addEventListener('seeked', finish, { once: true });
    // Safety timeout in case a headless browser does not fire seeked
    setTimeout(finish, 350);
    video.currentTime = safeTime;
  });
}

export interface GifExportParams {
  sourceMode: SourceMode;
  sourceVideo: HTMLVideoElement | null;
  sourceWidth: number;
  sourceHeight: number;
  totalDurationSec: number;
  trim: TrimRange;
  config: StudioConfig;
  keyframes: ZoomKeyframe[];
  onProgress?: (progress: ExportProgress) => void;
  signal?: AbortSignal;
}

/**
 * Deterministically samples the trimmed timeline window, composites backdrops + bezel +
 * spring auto-zoom onto an offscreen canvas, and encodes a valid animated GIF89a purely in TS.
 */
export async function exportCompositedGif(params: GifExportParams): Promise<ExportResult> {
  const startedAt = performance.now();
  const {
    sourceMode,
    sourceVideo,
    totalDurationSec,
    config,
    keyframes,
    onProgress,
    signal
  } = params;

  const clampedTrim = clampTrimRange(params.trim.inTime, params.trim.outTime, totalDurationSec);
  const rawDuration = clampedTrim.outTime - clampedTrim.inTime;
  const effectiveDuration = Math.min(rawDuration, config.exportSettings.gifMaxDurationSec);
  const fps = Math.max(5, Math.min(20, Math.round(config.exportSettings.gifFps)));
  const delayMs = Math.round(1000 / fps);
  const totalFrames = Math.max(2, Math.round(effectiveDuration * fps));

  const { width, height } = resolveCanvasDimensions(
    config.framing.aspectRatio,
    config.exportSettings.gifWidth
  );

  const exportCanvas = document.createElement('canvas');
  exportCanvas.width = width;
  exportCanvas.height = height;
  const exportCtx = exportCanvas.getContext('2d', { willReadFrequently: true });
  if (!exportCtx) {
    throw new Error('Could not acquire 2D context for GIF export canvas');
  }

  let demoCanvas: HTMLCanvasElement | null = null;
  let demoCtx: CanvasRenderingContext2D | null = null;
  const srcW = sourceMode === 'demo' ? DEMO_SOURCE_WIDTH : Math.max(1, params.sourceWidth);
  const srcH = sourceMode === 'demo' ? DEMO_SOURCE_HEIGHT : Math.max(1, params.sourceHeight);

  if (sourceMode === 'demo') {
    demoCanvas = document.createElement('canvas');
    demoCanvas.width = DEMO_SOURCE_WIDTH;
    demoCanvas.height = DEMO_SOURCE_HEIGHT;
    demoCtx = demoCanvas.getContext('2d');
  }

  const wasPlaying = sourceVideo ? !sourceVideo.paused : false;
  const prevVideoTime = sourceVideo ? sourceVideo.currentTime : 0;
  if (sourceVideo && sourceMode === 'recorded') {
    sourceVideo.pause();
  }

  const sampledFrames: GifFrameInput[] = [];

  for (let i = 0; i < totalFrames; i++) {
    if (signal?.aborted) {
      throw new DOMException('Export cancelled', 'AbortError');
    }

    const t = clampedTrim.inTime + (i / Math.max(1, totalFrames - 1)) * effectiveDuration;

    if (sourceMode === 'demo' && demoCanvas && demoCtx) {
      renderDemoScene(demoCtx, DEMO_SOURCE_WIDTH, DEMO_SOURCE_HEIGHT, t);
      compositeFrame(exportCtx, demoCanvas, srcW, srcH, width, height, config, t, keyframes);
    } else if (sourceVideo && sourceVideo.readyState >= 2) {
      if (sourceMode === 'recorded') {
        await seekVideoTo(sourceVideo, t);
      }
      compositeFrame(exportCtx, sourceVideo, srcW, srcH, width, height, config, t, keyframes);
    } else {
      throw new Error('No active media source available for GIF export');
    }

    const imageData = exportCtx.getImageData(0, 0, width, height);
    sampledFrames.push({
      rgba: new Uint8ClampedArray(imageData.data),
      delayMs
    });

    onProgress?.({
      format: 'gif',
      phase: 'sampling',
      percent: Math.round(((i + 1) / totalFrames) * 55),
      currentFrame: i + 1,
      totalFrames,
      detail: `Compositing frame ${i + 1} of ${totalFrames} (${width}x${height})`
    });

    if (i % 3 === 0) {
      await nextFrameYield();
    }
  }

  if (sourceVideo && sourceMode === 'recorded') {
    sourceVideo.currentTime = prevVideoTime;
    if (wasPlaying) {
      void sourceVideo.play();
    }
  }

  if (signal?.aborted) {
    throw new DOMException('Export cancelled', 'AbortError');
  }

  onProgress?.({
    format: 'gif',
    phase: 'quantizing',
    percent: 60,
    currentFrame: totalFrames,
    totalFrames,
    detail: 'Building 256-color Median-Cut palette'
  });
  await nextFrameYield();

  const gifBytes = encodeGif89a(sampledFrames, {
    width,
    height,
    maxColors: 256,
    loopCount: config.exportSettings.gifLoopCount,
    dither: config.exportSettings.gifDither,
    onProgress: (phase, pct, frameIndex, count) => {
      const mapped = 58 + Math.round((pct / 100) * 42);
      onProgress?.({
        format: 'gif',
        phase,
        percent: Math.min(100, mapped),
        currentFrame: frameIndex,
        totalFrames: count,
        detail:
          phase === 'quantizing'
            ? 'Quantizing 256-color Global Color Table'
            : `LZW encoding frame ${frameIndex} of ${count}`
      });
    }
  });

  const blob = new Blob([gifBytes.buffer as ArrayBuffer], { type: 'image/gif' });
  const objectUrl = URL.createObjectURL(blob);
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const filename = `frameloop-${width}x${height}-${fps}fps-${stamp}.gif`;

  return {
    format: 'gif',
    filename,
    blob,
    byteLength: gifBytes.byteLength,
    width,
    height,
    frameCount: totalFrames,
    durationSec: Number(effectiveDuration.toFixed(2)),
    elapsedMs: Math.round(performance.now() - startedAt),
    objectUrl
  };
}

export interface WebmExportParams {
  sourceMode: SourceMode;
  sourceVideo: HTMLVideoElement | null;
  sourceWidth: number;
  sourceHeight: number;
  totalDurationSec: number;
  trim: TrimRange;
  config: StudioConfig;
  keyframes: ZoomKeyframe[];
  onProgress?: (progress: ExportProgress) => void;
  signal?: AbortSignal;
}

/**
 * Exports the composited & trimmed studio canvas as a local VP9/VP8 WebM video
 * using browser `canvas.captureStream()` + `MediaRecorder`. Zero bytes leave the browser.
 */
export async function exportCompositedWebM(params: WebmExportParams): Promise<ExportResult> {
  const startedAt = performance.now();
  const {
    sourceMode,
    sourceVideo,
    totalDurationSec,
    config,
    keyframes,
    onProgress,
    signal
  } = params;

  if (typeof MediaRecorder === 'undefined') {
    throw new Error('MediaRecorder API is not supported in this browser.');
  }

  const clampedTrim = clampTrimRange(params.trim.inTime, params.trim.outTime, totalDurationSec);
  const durationSec = clampedTrim.outTime - clampedTrim.inTime;
  const fps = Math.max(24, Math.min(60, Math.round(config.exportSettings.webmFps)));

  const { width, height } = resolveCanvasDimensions(
    config.framing.aspectRatio,
    config.exportSettings.webmWidth
  );

  const exportCanvas = document.createElement('canvas');
  exportCanvas.width = width;
  exportCanvas.height = height;
  const exportCtx = exportCanvas.getContext('2d');
  if (!exportCtx) {
    throw new Error('Could not acquire 2D context for WebM export canvas');
  }

  let demoCanvas: HTMLCanvasElement | null = null;
  let demoCtx: CanvasRenderingContext2D | null = null;
  const srcW = sourceMode === 'demo' ? DEMO_SOURCE_WIDTH : Math.max(1, params.sourceWidth);
  const srcH = sourceMode === 'demo' ? DEMO_SOURCE_HEIGHT : Math.max(1, params.sourceHeight);

  if (sourceMode === 'demo') {
    demoCanvas = document.createElement('canvas');
    demoCanvas.width = DEMO_SOURCE_WIDTH;
    demoCanvas.height = DEMO_SOURCE_HEIGHT;
    demoCtx = demoCanvas.getContext('2d');
  }

  const stream = exportCanvas.captureStream(fps);
  const mimeType = pickSupportedWebmMimeType();
  const recorder = new MediaRecorder(stream, {
    mimeType,
    videoBitsPerSecond: Math.max(1_000_000, config.exportSettings.webmBitrateKbps * 1000)
  });

  const chunks: Blob[] = [];
  recorder.ondataavailable = (event) => {
    if (event.data && event.data.size > 0) {
      chunks.push(event.data);
    }
  };

  const totalFrames = Math.max(1, Math.round(durationSec * fps));
  let renderedFrames = 0;

  if (sourceVideo && sourceMode === 'recorded') {
    await seekVideoTo(sourceVideo, clampedTrim.inTime);
    await sourceVideo.play().catch(() => {});
  }

  const blobPromise = new Promise<Blob>((resolve, reject) => {
    recorder.onerror = () => reject(new Error('WebM MediaRecorder error'));
    recorder.onstop = () => {
      stream.getTracks().forEach((t) => t.stop());
      resolve(new Blob(chunks, { type: mimeType }));
    };
  });

  recorder.start(200);

  await new Promise<void>((resolve, reject) => {
    const startWallMs = performance.now();

    const step = () => {
      if (signal?.aborted) {
        if (recorder.state !== 'inactive') recorder.stop();
        reject(new DOMException('Export cancelled', 'AbortError'));
        return;
      }

      const elapsedSec = (performance.now() - startWallMs) / 1000;
      const currentT = Math.min(clampedTrim.outTime, clampedTrim.inTime + elapsedSec);

      if (sourceMode === 'demo' && demoCanvas && demoCtx) {
        renderDemoScene(demoCtx, DEMO_SOURCE_WIDTH, DEMO_SOURCE_HEIGHT, currentT);
        compositeFrame(exportCtx, demoCanvas, srcW, srcH, width, height, config, currentT, keyframes);
      } else if (sourceVideo && sourceVideo.readyState >= 2) {
        compositeFrame(exportCtx, sourceVideo, srcW, srcH, width, height, config, currentT, keyframes);
      }

      renderedFrames++;
      const pct = Math.min(98, Math.round((elapsedSec / Math.max(0.1, durationSec)) * 100));
      onProgress?.({
        format: 'webm',
        phase: 'recording',
        percent: pct,
        currentFrame: renderedFrames,
        totalFrames,
        detail: `Encoding WebM (${mimeType.replace('video/', '')}) · ${formatTimecode(elapsedSec)} / ${formatTimecode(durationSec)}`
      });

      if (elapsedSec >= durationSec) {
        onProgress?.({
          format: 'webm',
          phase: 'finalizing',
          percent: 99,
          currentFrame: renderedFrames,
          totalFrames,
          detail: 'Finalizing local WebM container'
        });
        if (sourceVideo && sourceMode === 'recorded') {
          sourceVideo.pause();
        }
        if (recorder.state !== 'inactive') {
          recorder.stop();
        }
        resolve();
        return;
      }

      requestAnimationFrame(step);
    };

    requestAnimationFrame(step);
  });

  const blob = await blobPromise;
  const objectUrl = URL.createObjectURL(blob);
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const filename = `frameloop-${width}x${height}-${fps}fps-${stamp}.webm`;

  return {
    format: 'webm',
    filename,
    blob,
    byteLength: blob.size,
    width,
    height,
    frameCount: renderedFrames,
    durationSec: Number(durationSec.toFixed(2)),
    elapsedMs: Math.round(performance.now() - startedAt),
    objectUrl
  };
}
