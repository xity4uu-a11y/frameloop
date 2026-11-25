import { useState } from 'react';
import { BACKDROP_LIST, resolveCanvasDimensions } from '../lib/compositor';
import { pickSupportedWebmMimeType } from '../lib/recorder';
import type {
  AspectRatioPreset,
  BackdropId,
  ExportConfig,
  FramingConfig,
  PresetPlugin,
  SpringConfig,
  StudioConfig,
  TrimRange,
  WindowBezelStyle,
  ZoomKeyframe
} from '../types';

type InspectorTab = 'presets' | 'framing' | 'zoom' | 'export';

interface InspectorPanelProps {
  config: StudioConfig;
  presets: PresetPlugin[];
  activePresetId: string | null;
  keyframes: ZoomKeyframe[];
  selectedKeyframeId: string | null;
  totalDuration: number;
  trim: TrimRange;
  onApplyPreset: (preset: PresetPlugin) => void;
  onUpdateFraming: (patch: Partial<FramingConfig>) => void;
  onUpdateBackdrop: (id: BackdropId) => void;
  onUpdateSpring: (patch: Partial<SpringConfig>) => void;
  onUpdateExport: (patch: Partial<ExportConfig>) => void;
  onSelectKeyframe: (id: string) => void;
  onUpdateKeyframe: (id: string, patch: Partial<ZoomKeyframe>) => void;
  onDeleteKeyframe: (id: string) => void;
  onAddKeyframeAtPlayhead: () => void;
}

const ASPECT_OPTIONS: AspectRatioPreset[] = ['16:9', '16:10', '4:3', '1:1', '9:16'];

const BEZEL_OPTIONS: { value: WindowBezelStyle; label: string }[] = [
  { value: 'macos-light', label: 'macOS Light Bezel' },
  { value: 'macos-dark', label: 'macOS Dark Bezel' },
  { value: 'minimal-border', label: 'Minimal 1px Border' },
  { value: 'none', label: 'Borderless Frame' }
];

export function InspectorPanel({
  config,
  presets,
  activePresetId,
  keyframes,
  selectedKeyframeId,
  totalDuration,
  trim,
  onApplyPreset,
  onUpdateFraming,
  onUpdateBackdrop,
  onUpdateSpring,
  onUpdateExport,
  onSelectKeyframe,
  onUpdateKeyframe,
  onDeleteKeyframe,
  onAddKeyframeAtPlayhead
}: InspectorPanelProps) {
  const [tab, setTab] = useState<InspectorTab>('framing');

  const selectedKf = keyframes.find((k) => k.id === selectedKeyframeId) ?? null;
  const gifDims = resolveCanvasDimensions(config.framing.aspectRatio, config.exportSettings.gifWidth);
  const webmDims = resolveCanvasDimensions(config.framing.aspectRatio, config.exportSettings.webmWidth);
  const effectiveGifSec = Math.min(
    Math.max(0.25, trim.outTime - trim.inTime),
    config.exportSettings.gifMaxDurationSec
  );
  const estGifFrames = Math.max(2, Math.round(effectiveGifSec * config.exportSettings.gifFps));
  const detectedWebmMime = pickSupportedWebmMimeType();

  return (
    <aside className="inspector" aria-label="Studio inspector">
      <div className="inspector-tabs" role="tablist">
        {(
          [
            ['presets', 'Presets'],
            ['framing', 'Framing'],
            ['zoom', 'Zoom'],
            ['export', 'Export']
          ] as [InspectorTab, string][]
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={tab === key}
            className={`inspector-tab ${tab === key ? 'active' : ''}`}
            onClick={() => setTab(key)}
          >
            {label}
          </button>
        ))}
      </div>

      <div className="inspector-scroll">
        {tab === 'presets' && (
          <div className="inspector-section">
            <h2 className="section-title">Community Preset Plugins ({presets.length})</h2>
            <div className="preset-list">
              {presets.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  className={`preset-card ${activePresetId === preset.id ? 'active' : ''}`}
                  onClick={() => onApplyPreset(preset)}
                >
                  <div className="preset-card-top">
                    <span className="preset-name">{preset.name}</span>
                    <span className="preset-spec">
                      {preset.framing.aspectRatio} · {preset.exportSettings.gifFps}fps
                    </span>
                  </div>
                  <p className="preset-desc">{preset.description}</p>
                </button>
              ))}
            </div>
            <div className="notice-bar">
              Presets are loaded from validated JSON files in <code>plugins/</code>.
            </div>
          </div>
        )}

        {tab === 'framing' && (
          <>
            <div className="inspector-section">
              <h2 className="section-title">Aspect Ratio</h2>
              <div className="segmented">
                {ASPECT_OPTIONS.map((ratio) => (
                  <button
                    key={ratio}
                    type="button"
                    className={`segmented-btn ${config.framing.aspectRatio === ratio ? 'active' : ''}`}
                    onClick={() => onUpdateFraming({ aspectRatio: ratio })}
                  >
                    {ratio}
                  </button>
                ))}
              </div>
            </div>

            <div className="inspector-section">
              <h2 className="section-title">Architectural Backdrop</h2>
              <div className="backdrop-grid">
                {BACKDROP_LIST.map((bd) => {
                  const bgStyle = bd.gridColor
                    ? {
                        backgroundColor: bd.baseColor,
                        backgroundImage: `linear-gradient(to right, ${bd.gridColor} 1px, transparent 1px), linear-gradient(to bottom, ${bd.gridColor} 1px, transparent 1px)`,
                        backgroundSize: '10px 10px'
                      }
                    : { backgroundColor: bd.baseColor };
                  return (
                    <button
                      key={bd.id}
                      type="button"
                      className={`backdrop-swatch ${config.backdropId === bd.id ? 'active' : ''}`}
                      style={bgStyle}
                      title={bd.label}
                      aria-label={bd.label}
                      onClick={() => onUpdateBackdrop(bd.id)}
                    />
                  );
                })}
              </div>
            </div>

            <div className="inspector-section">
              <h2 className="section-title">Window Bezel &amp; Geometry</h2>
              <div className="field-row">
                <span className="field-label-bar">Bezel Style</span>
                <select
                  className="select-input"
                  value={config.framing.bezelStyle}
                  onChange={(e) =>
                    onUpdateFraming({ bezelStyle: e.target.value as WindowBezelStyle })
                  }
                >
                  {BEZEL_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>

              {(config.framing.bezelStyle === 'macos-light' ||
                config.framing.bezelStyle === 'macos-dark') && (
                <div className="field-row">
                  <span className="field-label-bar">Window Title</span>
                  <input
                    type="text"
                    className="text-input"
                    value={config.framing.windowTitle}
                    onChange={(e) => onUpdateFraming({ windowTitle: e.target.value })}
                    placeholder="Product Demo"
                  />
                </div>
              )}

              <div className="field-row">
                <div className="field-label-bar">
                  <span>Frame Padding</span>
                  <span className="field-value">{config.framing.paddingPx} px</span>
                </div>
                <input
                  type="range"
                  className="range-input"
                  min={0}
                  max={120}
                  step={2}
                  value={config.framing.paddingPx}
                  onChange={(e) => onUpdateFraming({ paddingPx: Number(e.target.value) })}
                />
              </div>

              <div className="field-row">
                <div className="field-label-bar">
                  <span>Corner Radius</span>
                  <span className="field-value">{config.framing.cornerRadiusPx} px</span>
                </div>
                <input
                  type="range"
                  className="range-input"
                  min={0}
                  max={28}
                  step={1}
                  value={config.framing.cornerRadiusPx}
                  onChange={(e) => onUpdateFraming({ cornerRadiusPx: Number(e.target.value) })}
                />
              </div>

              <div className="field-row">
                <div className="field-label-bar">
                  <span>Ambient Shadow</span>
                  <span className="field-value">
                    {Math.round(config.framing.shadowStrength * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  className="range-input"
                  min={0}
                  max={1}
                  step={0.05}
                  value={config.framing.shadowStrength}
                  onChange={(e) => onUpdateFraming({ shadowStrength: Number(e.target.value) })}
                />
              </div>
            </div>
          </>
        )}

        {tab === 'zoom' && (
          <>
            <div className="inspector-section">
              <h2 className="section-title">Spring Motion Physics</h2>
              <div className="field-row">
                <div className="field-label-bar">
                  <span>Stiffness</span>
                  <span className="field-value">{config.spring.stiffness}</span>
                </div>
                <input
                  type="range"
                  className="range-input"
                  min={80}
                  max={360}
                  step={5}
                  value={config.spring.stiffness}
                  onChange={(e) => onUpdateSpring({ stiffness: Number(e.target.value) })}
                />
              </div>

              <div className="field-row">
                <div className="field-label-bar">
                  <span>Damping</span>
                  <span className="field-value">{config.spring.damping}</span>
                </div>
                <input
                  type="range"
                  className="range-input"
                  min={12}
                  max={48}
                  step={1}
                  value={config.spring.damping}
                  onChange={(e) => onUpdateSpring({ damping: Number(e.target.value) })}
                />
              </div>

              <div className="field-row">
                <div className="field-label-bar">
                  <span>Transition Duration</span>
                  <span className="field-value">{config.spring.transitionSec.toFixed(2)} s</span>
                </div>
                <input
                  type="range"
                  className="range-input"
                  min={0.2}
                  max={1.1}
                  step={0.05}
                  value={config.spring.transitionSec}
                  onChange={(e) => onUpdateSpring({ transitionSec: Number(e.target.value) })}
                />
              </div>
            </div>

            {selectedKf && (
              <div className="inspector-section">
                <div className="field-label-bar">
                  <h2 className="section-title">Selected Keyframe</h2>
                  <button
                    type="button"
                    className="btn btn-sm btn-danger"
                    onClick={() => onDeleteKeyframe(selectedKf.id)}
                  >
                    Remove
                  </button>
                </div>

                <div className="field-row">
                  <span className="field-label-bar">Label</span>
                  <input
                    type="text"
                    className="text-input"
                    value={selectedKf.label ?? ''}
                    onChange={(e) => onUpdateKeyframe(selectedKf.id, { label: e.target.value })}
                    placeholder="Zoom focus"
                  />
                </div>

                <div className="field-row">
                  <div className="field-label-bar">
                    <span>Zoom Scale</span>
                    <span className="field-value">{selectedKf.scale.toFixed(2)}x</span>
                  </div>
                  <input
                    type="range"
                    className="range-input"
                    min={1.15}
                    max={3.0}
                    step={0.05}
                    value={selectedKf.scale}
                    onChange={(e) =>
                      onUpdateKeyframe(selectedKf.id, { scale: Number(e.target.value) })
                    }
                  />
                </div>

                <div className="field-row">
                  <div className="field-label-bar">
                    <span>Start Time</span>
                    <span className="field-value">{selectedKf.timeSec.toFixed(2)} s</span>
                  </div>
                  <input
                    type="range"
                    className="range-input"
                    min={0}
                    max={Math.max(0.5, totalDuration - 0.4)}
                    step={0.1}
                    value={selectedKf.timeSec}
                    onChange={(e) =>
                      onUpdateKeyframe(selectedKf.id, { timeSec: Number(e.target.value) })
                    }
                  />
                </div>

                <div className="field-row">
                  <div className="field-label-bar">
                    <span>Hold Duration</span>
                    <span className="field-value">{selectedKf.durationSec.toFixed(2)} s</span>
                  </div>
                  <input
                    type="range"
                    className="range-input"
                    min={0.5}
                    max={8.0}
                    step={0.1}
                    value={selectedKf.durationSec}
                    onChange={(e) =>
                      onUpdateKeyframe(selectedKf.id, { durationSec: Number(e.target.value) })
                    }
                  />
                </div>

                <div className="field-row">
                  <div className="field-label-bar">
                    <span>Focus X / Y</span>
                    <span className="field-value">
                      {Math.round(selectedKf.x * 100)}%, {Math.round(selectedKf.y * 100)}%
                    </span>
                  </div>
                  <input
                    type="range"
                    className="range-input"
                    min={0}
                    max={1}
                    step={0.01}
                    value={selectedKf.x}
                    onChange={(e) =>
                      onUpdateKeyframe(selectedKf.id, { x: Number(e.target.value) })
                    }
                  />
                  <input
                    type="range"
                    className="range-input"
                    min={0}
                    max={1}
                    step={0.01}
                    value={selectedKf.y}
                    onChange={(e) =>
                      onUpdateKeyframe(selectedKf.id, { y: Number(e.target.value) })
                    }
                  />
                </div>
              </div>
            )}

            <div className="inspector-section">
              <div className="field-label-bar">
                <h2 className="section-title">Keyframes ({keyframes.length})</h2>
                <button type="button" className="btn btn-sm" onClick={onAddKeyframeAtPlayhead}>
                  + Add
                </button>
              </div>
              <div className="kf-list">
                {keyframes.map((kf, idx) => (
                  <div
                    key={kf.id}
                    role="button"
                    tabIndex={0}
                    className={`kf-row ${kf.id === selectedKeyframeId ? 'active' : ''}`}
                    onClick={() => onSelectKeyframe(kf.id)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        onSelectKeyframe(kf.id);
                      }
                    }}
                  >
                    <div>
                      <div className="kf-row-title">{kf.label || `Keyframe #${idx + 1}`}</div>
                      <div className="kf-row-meta">
                        {kf.timeSec.toFixed(1)}s · {kf.durationSec.toFixed(1)}s hold
                      </div>
                    </div>
                    <span className="preset-spec">{kf.scale.toFixed(2)}x</span>
                  </div>
                ))}
              </div>
            </div>
          </>
        )}

        {tab === 'export' && (
          <>
            <div className="inspector-section">
              <h2 className="section-title">Pure-TS GIF89a Encoder</h2>
              <div className="field-row">
                <div className="field-label-bar">
                  <span>GIF Output Width</span>
                  <span className="field-value">
                    {gifDims.width}x{gifDims.height}
                  </span>
                </div>
                <input
                  type="range"
                  className="range-input"
                  min={420}
                  max={1120}
                  step={20}
                  value={config.exportSettings.gifWidth}
                  onChange={(e) => onUpdateExport({ gifWidth: Number(e.target.value) })}
                />
              </div>

              <div className="field-row">
                <div className="field-label-bar">
                  <span>Frame Rate</span>
                  <span className="field-value">{config.exportSettings.gifFps} fps</span>
                </div>
                <input
                  type="range"
                  className="range-input"
                  min={6}
                  max={20}
                  step={1}
                  value={config.exportSettings.gifFps}
                  onChange={(e) => onUpdateExport({ gifFps: Number(e.target.value) })}
                />
              </div>

              <div className="field-row">
                <div className="field-label-bar">
                  <span>Max GIF Duration</span>
                  <span className="field-value">{config.exportSettings.gifMaxDurationSec} s</span>
                </div>
                <input
                  type="range"
                  className="range-input"
                  min={3}
                  max={30}
                  step={1}
                  value={config.exportSettings.gifMaxDurationSec}
                  onChange={(e) => onUpdateExport({ gifMaxDurationSec: Number(e.target.value) })}
                />
              </div>

              <label className="toggle-row">
                <span>Floyd-Steinberg Dithering</span>
                <input
                  type="checkbox"
                  checked={config.exportSettings.gifDither}
                  onChange={(e) => onUpdateExport({ gifDither: e.target.checked })}
                />
              </label>

              <label className="toggle-row">
                <span>Infinite Loop (Netscape 2.0)</span>
                <input
                  type="checkbox"
                  checked={config.exportSettings.gifLoopCount === 0}
                  onChange={(e) => onUpdateExport({ gifLoopCount: e.target.checked ? 0 : 1 })}
                />
              </label>

              <div className="notice-bar mono">
                Est. {estGifFrames} frames · 256-color Median-Cut · LZW 9..12-bit
              </div>
            </div>

            <div className="inspector-section">
              <h2 className="section-title">WebM Video (MediaRecorder)</h2>
              <div className="field-row">
                <div className="field-label-bar">
                  <span>WebM Output Width</span>
                  <span className="field-value">
                    {webmDims.width}x{webmDims.height}
                  </span>
                </div>
                <input
                  type="range"
                  className="range-input"
                  min={640}
                  max={1920}
                  step={80}
                  value={config.exportSettings.webmWidth}
                  onChange={(e) => onUpdateExport({ webmWidth: Number(e.target.value) })}
                />
              </div>

              <div className="field-row">
                <div className="field-label-bar">
                  <span>Frame Rate</span>
                  <span className="field-value">{config.exportSettings.webmFps} fps</span>
                </div>
                <input
                  type="range"
                  className="range-input"
                  min={24}
                  max={60}
                  step={6}
                  value={config.exportSettings.webmFps}
                  onChange={(e) => onUpdateExport({ webmFps: Number(e.target.value) })}
                />
              </div>

              <div className="field-row">
                <div className="field-label-bar">
                  <span>Target Bitrate</span>
                  <span className="field-value">{config.exportSettings.webmBitrateKbps} kbps</span>
                </div>
                <input
                  type="range"
                  className="range-input"
                  min={1500}
                  max={12000}
                  step={500}
                  value={config.exportSettings.webmBitrateKbps}
                  onChange={(e) => onUpdateExport({ webmBitrateKbps: Number(e.target.value) })}
                />
              </div>

              <div className="notice-bar">
                Browser codec: <span className="mono">{detectedWebmMime}</span>. Encoding runs
                exclusively in local memory with 0 bytes uploaded.
              </div>
            </div>
          </>
        )}
      </div>
    </aside>
  );
}
