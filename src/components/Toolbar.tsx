import type { SourceMode, ThemeMode } from '../types';

interface ToolbarProps {
  sourceMode: SourceMode;
  isExporting: boolean;
  theme: ThemeMode;
  onStartCapture: () => void;
  onStopCapture: () => void;
  onLoadDemo: () => void;
  onExportGif: () => void;
  onExportWebm: () => void;
  onToggleTheme: () => void;
}

export function Toolbar({
  sourceMode,
  isExporting,
  theme,
  onStartCapture,
  onStopCapture,
  onLoadDemo,
  onExportGif,
  onExportWebm,
  onToggleTheme
}: ToolbarProps) {
  const isLive = sourceMode === 'live';

  return (
    <header className="toolbar">
      <div className="toolbar-group">
        <div className="brand-mark">
          <span className="brand-icon" aria-hidden="true">
            <svg width="14" height="14" viewBox="0 0 16 16" fill="none">
              <rect
                x="2"
                y="3.2"
                width="12"
                height="9.6"
                rx="2.2"
                stroke="currentColor"
                strokeWidth="1.6"
              />
              <circle cx="8" cy="8" r="1.8" fill="currentColor" />
            </svg>
          </span>
          <span className="brand-name">frameloop</span>
          <span className="brand-version">v1.0</span>
        </div>

        {!isLive ? (
          <button
            type="button"
            className="btn"
            onClick={onStartCapture}
            disabled={isExporting}
          >
            <svg width="13" height="13" viewBox="0 0 16 16" fill="none" aria-hidden="true">
              <circle cx="8" cy="8" r="5.5" stroke="currentColor" strokeWidth="1.5" />
              <circle cx="8" cy="8" r="2.5" fill="currentColor" />
            </svg>
            Start Screen Capture
          </button>
        ) : (
          <button type="button" className="btn btn-danger" onClick={onStopCapture}>
            <span className="rec-dot" aria-hidden="true" />
            Stop Capture
          </button>
        )}

        <button
          type="button"
          className="btn btn-subtle"
          onClick={onLoadDemo}
          disabled={isExporting || isLive}
        >
          Load Demo Scene
        </button>
      </div>

      <div className="toolbar-group">
        <div className="privacy-badge" title="All capture, compositing, and GIF/WebM encoding run strictly in browser memory.">
          <svg width="12" height="12" viewBox="0 0 16 16" fill="none" aria-hidden="true">
            <path
              d="M8 1.8L3 3.8v4c0 3.1 2.1 5.6 5 6.4 2.9-.8 5-3.3 5-6.4v-4L8 1.8z"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinejoin="round"
            />
            <path
              d="M5.8 8.2l1.5 1.5 3-3.2"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
          <span>Local Browser Engine · 0 bytes uploaded</span>
        </div>

        <button
          type="button"
          className="btn btn-primary"
          onClick={onExportGif}
          disabled={isExporting || isLive}
        >
          Export GIF (GitHub Ready)
        </button>

        <button
          type="button"
          className="btn"
          onClick={onExportWebm}
          disabled={isExporting || isLive}
        >
          Export WebM
        </button>

        <button
          type="button"
          className="btn btn-icon"
          onClick={onToggleTheme}
          aria-label={theme === 'light' ? 'Switch to dark mode' : 'Switch to light mode'}
          title={theme === 'light' ? 'Switch to dark mode' : 'Switch to light mode'}
        >
          {theme === 'light' ? (
            <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
              <path
                d="M12.9 10.2A5.3 5.3 0 015.8 3.1a5.4 5.4 0 107.1 7.1z"
                stroke="currentColor"
                strokeWidth="1.4"
                strokeLinejoin="round"
              />
            </svg>
          ) : (
            <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
              <circle cx="8" cy="8" r="3" stroke="currentColor" strokeWidth="1.4" />
              <path
                d="M8 1.8v1.6M8 12.6v1.6M1.8 8h1.6M12.6 8h1.6M3.6 3.6l1.1 1.1M11.3 11.3l1.1 1.1M12.4 3.6l-1.1 1.1M4.7 11.3l-1.1 1.1"
                stroke="currentColor"
                strokeWidth="1.4"
                strokeLinecap="round"
              />
            </svg>
          )}
        </button>
      </div>
    </header>
  );
}
