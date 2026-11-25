import { useState, type MouseEvent, type RefObject } from 'react';
import { canvasPointToNormalizedSource } from '../lib/compositor';
import { formatTimecode } from '../lib/recorder';
import type { FrameLayout, SourceMode, ZoomEvaluation } from '../types';

interface CanvasStageProps {
  canvasRef: RefObject<HTMLCanvasElement | null>;
  canvasWidth: number;
  canvasHeight: number;
  sourceWidth: number;
  sourceHeight: number;
  sourceMode: SourceMode;
  isPlaying: boolean;
  currentTime: number;
  totalDuration: number;
  lastLayoutRef: RefObject<FrameLayout | null>;
  zoomState: ZoomEvaluation;
  onTogglePlay: () => void;
  onJumpToStart: () => void;
  onAddZoomAtPoint: (x: number, y: number) => void;
}

export function CanvasStage({
  canvasRef,
  canvasWidth,
  canvasHeight,
  sourceWidth,
  sourceHeight,
  sourceMode,
  isPlaying,
  currentTime,
  totalDuration,
  lastLayoutRef,
  zoomState,
  onTogglePlay,
  onJumpToStart,
  onAddZoomAtPoint
}: CanvasStageProps) {
  const [hoverTarget, setHoverTarget] = useState<{ x: number; y: number } | null>(null);

  const mapPointer = (event: MouseEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    const layout = lastLayoutRef.current;
    if (!canvas || !layout) return null;
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    const scaleX = canvas.width / rect.width;
    const scaleY = canvas.height / rect.height;
    const cx = (event.clientX - rect.left) * scaleX;
    const cy = (event.clientY - rect.top) * scaleY;
    return canvasPointToNormalizedSource(cx, cy, layout, sourceWidth, sourceHeight);
  };

  const handleMouseMove = (event: MouseEvent<HTMLCanvasElement>) => {
    setHoverTarget(mapPointer(event));
  };

  const handleClick = (event: MouseEvent<HTMLCanvasElement>) => {
    if (sourceMode === 'live') return;
    const pt = mapPointer(event);
    if (pt) {
      onAddZoomAtPoint(pt.x, pt.y);
    }
  };

  const sourceLabel =
    sourceMode === 'demo'
      ? 'Synthetic Demo Scene'
      : sourceMode === 'live'
        ? 'Live Screen Capture'
        : 'Recorded Screen Clip';

  return (
    <section className="canvas-stage" aria-label="Canvas preview">
      <div className="canvas-viewport">
        <canvas
          ref={canvasRef}
          width={canvasWidth}
          height={canvasHeight}
          className="studio-canvas"
          onMouseMove={handleMouseMove}
          onMouseLeave={() => setHoverTarget(null)}
          onClick={handleClick}
        />

        {hoverTarget && sourceMode !== 'live' && (
          <div className="canvas-hover-tag">
            Click to zoom ({Math.round(hoverTarget.x * 100)}%, {Math.round(hoverTarget.y * 100)}%)
          </div>
        )}

        <div className="canvas-zoom-pill">
          {zoomState.scale.toFixed(2)}x · {canvasWidth}x{canvasHeight}
        </div>
      </div>

      <div className="stage-controls">
        <div className="stage-meta-group">
          <button
            type="button"
            className="btn btn-sm"
            onClick={onJumpToStart}
            disabled={sourceMode === 'live'}
            title="Jump to trim In point"
          >
            <svg width="11" height="11" viewBox="0 0 16 16" fill="none" aria-hidden="true">
              <path d="M3 3v10M13 3.5L6.5 8 13 12.5V3.5z" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
            </svg>
          </button>

          <button
            type="button"
            className="btn btn-sm btn-primary"
            onClick={onTogglePlay}
            disabled={sourceMode === 'live'}
          >
            {isPlaying ? (
              <>
                <svg width="11" height="11" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                  <rect x="3.5" y="3" width="3" height="10" rx="0.8" fill="currentColor" />
                  <rect x="9.5" y="3" width="3" height="10" rx="0.8" fill="currentColor" />
                </svg>
                Pause
              </>
            ) : (
              <>
                <svg width="11" height="11" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                  <path d="M4.5 3.2L12.5 8l-8 4.8V3.2z" fill="currentColor" />
                </svg>
                Play
              </>
            )}
          </button>

          <span className="mono" style={{ fontSize: '12px', color: 'var(--text-primary)' }}>
            {formatTimecode(currentTime)} / {formatTimecode(totalDuration)}
          </span>
        </div>

        <div className="stage-meta-group">
          <span className="source-pill">
            {sourceMode === 'live' && <span className="rec-dot" aria-hidden="true" />}
            {sourceLabel}
          </span>
          <span className="hint-text">
            {sourceMode === 'live'
              ? 'Stop capture to trim and add zoom keyframes'
              : 'Click capture surface to drop a spring zoom keyframe'}
          </span>
        </div>
      </div>
    </section>
  );
}
