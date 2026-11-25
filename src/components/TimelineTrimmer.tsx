import { useRef, type PointerEvent } from 'react';
import { clamp, clampTrimRange } from '../lib/compositor';
import { formatTimecode } from '../lib/recorder';
import type { TrimRange, ZoomKeyframe } from '../types';

interface TimelineTrimmerProps {
  totalDuration: number;
  currentTime: number;
  trim: TrimRange;
  gifMaxDurationSec: number;
  keyframes: ZoomKeyframe[];
  selectedKeyframeId: string | null;
  disabled: boolean;
  onSeek: (timeSec: number) => void;
  onChangeTrim: (next: TrimRange) => void;
  onSelectKeyframe: (id: string) => void;
  onAddKeyframeAtPlayhead: () => void;
  onClearKeyframes: () => void;
}

type DragMode = 'scrub' | 'in' | 'out' | null;

export function TimelineTrimmer({
  totalDuration,
  currentTime,
  trim,
  gifMaxDurationSec,
  keyframes,
  selectedKeyframeId,
  disabled,
  onSeek,
  onChangeTrim,
  onSelectKeyframe,
  onAddKeyframeAtPlayhead,
  onClearKeyframes
}: TimelineTrimmerProps) {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const dragModeRef = useRef<DragMode>(null);

  const safeDuration = Math.max(0.5, totalDuration);
  const trimDuration = Math.max(0, trim.outTime - trim.inTime);
  const exceedsGifCap = trimDuration > gifMaxDurationSec + 0.05;

  const clientXToTime = (clientX: number): number => {
    const el = trackRef.current;
    if (!el) return 0;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0) return 0;
    const frac = clamp((clientX - rect.left) / rect.width, 0, 1);
    return Number((frac * safeDuration).toFixed(3));
  };

  const applyPointer = (clientX: number) => {
    const mode = dragModeRef.current;
    if (!mode || disabled) return;
    const t = clientXToTime(clientX);

    if (mode === 'scrub') {
      onSeek(clamp(t, trim.inTime, trim.outTime));
    } else if (mode === 'in') {
      const next = clampTrimRange(Math.min(t, trim.outTime - 0.25), trim.outTime, safeDuration);
      onChangeTrim(next);
      if (currentTime < next.inTime) onSeek(next.inTime);
    } else if (mode === 'out') {
      const next = clampTrimRange(trim.inTime, Math.max(t, trim.inTime + 0.25), safeDuration);
      onChangeTrim(next);
      if (currentTime > next.outTime) onSeek(next.outTime);
    }
  };

  const beginDrag = (mode: DragMode, event: PointerEvent<HTMLElement>) => {
    if (disabled) return;
    event.stopPropagation();
    dragModeRef.current = mode;
    event.currentTarget.setPointerCapture(event.pointerId);
    applyPointer(event.clientX);
  };

  const handleMove = (event: PointerEvent<HTMLElement>) => {
    if (!dragModeRef.current) return;
    applyPointer(event.clientX);
  };

  const endDrag = (event: PointerEvent<HTMLElement>) => {
    if (!dragModeRef.current) return;
    dragModeRef.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  };

  const tickInterval = safeDuration <= 6 ? 1 : safeDuration <= 20 ? 3 : 5;
  const ticks: number[] = [];
  for (let sec = 0; sec <= safeDuration + 0.001; sec += tickInterval) {
    ticks.push(Number(Math.min(sec, safeDuration).toFixed(1)));
  }
  if (ticks[ticks.length - 1] < safeDuration - 0.3) {
    ticks.push(Number(safeDuration.toFixed(1)));
  }

  const inPct = (trim.inTime / safeDuration) * 100;
  const outPct = (trim.outTime / safeDuration) * 100;
  const playheadPct = (clamp(currentTime, 0, safeDuration) / safeDuration) * 100;

  return (
    <section className="timeline-panel" aria-label="Timeline trimmer and zoom track">
      <div className="timeline-header">
        <div className="timeline-metrics mono">
          <span>
            In <strong>{formatTimecode(trim.inTime)}</strong>
          </span>
          <span>
            Out <strong>{formatTimecode(trim.outTime)}</strong>
          </span>
          <span>
            Span <strong>{trimDuration.toFixed(1)}s</strong>
          </span>
          {exceedsGifCap && (
            <span className="timeline-warn-pill">
              GIF export caps at first {gifMaxDurationSec}s
            </span>
          )}
        </div>

        <div className="toolbar-group">
          <button
            type="button"
            className="btn btn-sm"
            onClick={onAddKeyframeAtPlayhead}
            disabled={disabled}
          >
            + Add Zoom at Playhead
          </button>
          <button
            type="button"
            className="btn btn-sm btn-subtle"
            onClick={onClearKeyframes}
            disabled={disabled || keyframes.length === 0}
          >
            Clear Zooms ({keyframes.length})
          </button>
        </div>
      </div>

      <div ref={trackRef} className="timeline-track-shell">
        <div
          className="timeline-ruler"
          onPointerDown={(e) => beginDrag('scrub', e)}
          onPointerMove={handleMove}
          onPointerUp={endDrag}
        >
          {ticks.map((sec) => (
            <div
              key={sec}
              className="ruler-tick"
              style={{ left: `${(sec / safeDuration) * 100}%` }}
            >
              <span className="ruler-tick-label">{sec}s</span>
              <span className="ruler-tick-line" />
            </div>
          ))}
        </div>

        <div
          className="trim-bar-lane"
          onPointerDown={(e) => beginDrag('scrub', e)}
          onPointerMove={handleMove}
          onPointerUp={endDrag}
        >
          <div className="trim-excluded" style={{ left: 0, width: `${inPct}%` }} />
          <div
            className="trim-excluded"
            style={{ left: `${outPct}%`, width: `${Math.max(0, 100 - outPct)}%` }}
          />
          <div
            className="trim-window"
            style={{ left: `${inPct}%`, width: `${Math.max(0, outPct - inPct)}%` }}
          />

          <div
            role="slider"
            tabIndex={0}
            aria-label="Trim in handle"
            aria-valuemin={0}
            aria-valuemax={safeDuration}
            aria-valuenow={trim.inTime}
            className="trim-handle"
            style={{ left: `${inPct}%` }}
            onPointerDown={(e) => beginDrag('in', e)}
            onPointerMove={handleMove}
            onPointerUp={endDrag}
          />

          <div
            role="slider"
            tabIndex={0}
            aria-label="Trim out handle"
            aria-valuemin={0}
            aria-valuemax={safeDuration}
            aria-valuenow={trim.outTime}
            className="trim-handle"
            style={{ left: `${outPct}%` }}
            onPointerDown={(e) => beginDrag('out', e)}
            onPointerMove={handleMove}
            onPointerUp={endDrag}
          />
        </div>

        <div className="zoom-lane">
          {keyframes.length === 0 && (
            <span className="zoom-lane-label">
              Zoom Track · Click capture preview or "+ Add Zoom at Playhead"
            </span>
          )}
          {keyframes.map((kf) => {
            const leftPct = clamp((kf.timeSec / safeDuration) * 100, 0, 98);
            const widthPct = clamp((kf.durationSec / safeDuration) * 100, 3.5, 100 - leftPct);
            const isSelected = kf.id === selectedKeyframeId;
            return (
              <div
                key={kf.id}
                role="button"
                tabIndex={0}
                className={`zoom-span ${isSelected ? 'selected' : ''}`}
                style={{ left: `${leftPct}%`, width: `${widthPct}%` }}
                onClick={(e) => {
                  e.stopPropagation();
                  onSelectKeyframe(kf.id);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onSelectKeyframe(kf.id);
                  }
                }}
                title={`${kf.label ?? 'Zoom'} · ${kf.scale.toFixed(2)}x at ${kf.timeSec.toFixed(1)}s`}
              >
                <span className="zoom-span-text">
                  {kf.scale.toFixed(2)}x {kf.label ? `· ${kf.label}` : ''}
                </span>
              </div>
            );
          })}
        </div>

        <div className="playhead-line" style={{ left: `${playheadPct}%` }}>
          <div className="playhead-cap" />
        </div>
      </div>
    </section>
  );
}
