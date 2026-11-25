import { formatBytes, triggerBlobDownload } from '../lib/recorder';
import type { ExportProgress, ExportResult } from '../types';

interface ExportBannerProps {
  progress: ExportProgress | null;
  result: ExportResult | null;
  onCancel: () => void;
  onDismissResult: () => void;
}

export function ExportBanner({
  progress,
  result,
  onCancel,
  onDismissResult
}: ExportBannerProps) {
  if (!progress && !result) return null;

  if (progress) {
    return (
      <aside className="export-overlay" aria-live="polite">
        <div className="export-overlay-head">
          <span className="export-overlay-title">
            {progress.format === 'gif'
              ? 'Encoding Animated GIF89a Locally'
              : 'Encoding WebM Video Locally'}
          </span>
          <button type="button" className="btn btn-sm" onClick={onCancel}>
            Cancel
          </button>
        </div>

        <div className="progress-track">
          <div className="progress-fill" style={{ width: `${progress.percent}%` }} />
        </div>

        <div className="field-label-bar">
          <span>{progress.detail}</span>
          <span className="field-value">{progress.percent}%</span>
        </div>
      </aside>
    );
  }

  if (!result) return null;

  return (
    <aside className="export-overlay" aria-live="polite">
      <div className="export-overlay-head">
        <span className="export-overlay-title">
          {result.format === 'gif' ? 'GIF89a Export Ready' : 'WebM Export Ready'}
        </span>
        <button type="button" className="btn btn-sm btn-subtle" onClick={onDismissResult}>
          Close
        </button>
      </div>

      {result.format === 'gif' && (
        <img
          src={result.objectUrl}
          alt="Encoded animated GIF89a preview"
          className="export-gif-preview"
        />
      )}

      <div className="export-stats-grid">
        <div className="stat-cell">
          <span className="stat-label">Size</span>
          <span className="stat-val">{formatBytes(result.byteLength)}</span>
        </div>
        <div className="stat-cell">
          <span className="stat-label">Output</span>
          <span className="stat-val">
            {result.width}x{result.height}
          </span>
        </div>
        <div className="stat-cell">
          <span className="stat-label">Frames</span>
          <span className="stat-val">
            {result.frameCount} ({result.elapsedMs}ms)
          </span>
        </div>
      </div>

      <div className="field-label-bar">
        <span className="mono" style={{ fontSize: '10.5px', overflow: 'hidden', textOverflow: 'ellipsis' }}>
          {result.filename}
        </span>
      </div>

      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
        <span style={{ fontSize: '11px', color: 'var(--pass-text)', fontWeight: 500 }}>
          0 bytes uploaded · Saved locally
        </span>
        <button
          type="button"
          className="btn btn-sm btn-primary"
          onClick={() => triggerBlobDownload(result.objectUrl, result.filename)}
        >
          Download Again
        </button>
      </div>
    </aside>
  );
}
