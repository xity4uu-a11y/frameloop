import { clamp, lerp, zoomAt } from './compositor';
import type { ZoomKeyframe } from '../types';

export const DEMO_DURATION_SEC = 15;
export const DEMO_SOURCE_WIDTH = 1280;
export const DEMO_SOURCE_HEIGHT = 800;

export interface DemoCursorState {
  x: number; // normalized 0..1
  y: number; // normalized 0..1
  clickProgress: number; // 0 = no click, (0..1] = expanding ripple
}

interface CursorStop {
  time: number;
  x: number;
  y: number;
  clickAt?: number;
}

const CURSOR_STOPS: CursorStop[] = [
  { time: 0.0, x: 0.18, y: 0.28 },
  { time: 1.2, x: 0.39, y: 0.145, clickAt: 1.3 },
  { time: 4.3, x: 0.39, y: 0.145 },
  { time: 5.5, x: 0.76, y: 0.385, clickAt: 5.65 },
  { time: 8.7, x: 0.76, y: 0.385 },
  { time: 9.9, x: 0.48, y: 0.75, clickAt: 10.05 },
  { time: 13.4, x: 0.48, y: 0.75 },
  { time: 15.0, x: 0.22, y: 0.32 }
];

function easeInOutCubic(t: number): number {
  const c = clamp(t, 0, 1);
  return c < 0.5 ? 4 * c * c * c : 1 - Math.pow(-2 * c + 2, 3) / 2;
}

/**
 * Pure deterministic cursor trajectory for the built-in product demo scene.
 */
export function evaluateDemoCursor(timeSec: number): DemoCursorState {
  const t = ((timeSec % DEMO_DURATION_SEC) + DEMO_DURATION_SEC) % DEMO_DURATION_SEC;

  let prev = CURSOR_STOPS[0];
  let next = CURSOR_STOPS[CURSOR_STOPS.length - 1];

  for (let i = 0; i < CURSOR_STOPS.length - 1; i++) {
    if (t >= CURSOR_STOPS[i].time && t <= CURSOR_STOPS[i + 1].time) {
      prev = CURSOR_STOPS[i];
      next = CURSOR_STOPS[i + 1];
      break;
    }
  }

  const span = Math.max(0.001, next.time - prev.time);
  const progress = easeInOutCubic((t - prev.time) / span);
  const x = lerp(prev.x, next.x, progress);
  const y = lerp(prev.y, next.y, progress);

  let clickProgress = 0;
  for (let i = 0; i < CURSOR_STOPS.length; i++) {
    const cAt = CURSOR_STOPS[i].clickAt;
    if (cAt !== undefined && t >= cAt && t <= cAt + 0.55) {
      clickProgress = (t - cAt) / 0.55;
      break;
    }
  }

  return { x, y, clickProgress };
}

/**
 * Returns 3 spring zoom keyframes aligned to the demo cursor interaction dwell points.
 */
export function createDefaultDemoKeyframes(): ZoomKeyframe[] {
  return [
    zoomAt(0.41, 0.16, 1.85, 1.0, 2.9, 'Command Bar'),
    zoomAt(0.73, 0.39, 1.9, 5.2, 3.0, 'Release Gate'),
    zoomAt(0.5, 0.76, 1.75, 9.7, 3.1, 'Build Output')
  ];
}

function roundRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.lineTo(x + w - rad, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
  ctx.lineTo(x + w, y + h - rad);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
  ctx.lineTo(x + rad, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
  ctx.lineTo(x, y + rad);
  ctx.quadraticCurveTo(x, y, x + rad, y);
  ctx.closePath();
}

/**
 * Renders a crisp, deterministic minimalist product workspace at timestamp `timeSec`.
 * Enables instant preview, spring zoom testing, and GIF/WebM export without requiring
 * OS screen recording permissions.
 */
export function renderDemoScene(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  timeSec: number
): void {
  const t = ((timeSec % DEMO_DURATION_SEC) + DEMO_DURATION_SEC) % DEMO_DURATION_SEC;
  const sx = width / DEMO_SOURCE_WIDTH;
  const sy = height / DEMO_SOURCE_HEIGHT;

  ctx.save();
  ctx.scale(sx, sy);

  // Base app background
  ctx.fillStyle = '#FAFAFB';
  ctx.fillRect(0, 0, DEMO_SOURCE_WIDTH, DEMO_SOURCE_HEIGHT);

  // Left sidebar
  ctx.fillStyle = '#F3F3F6';
  ctx.fillRect(0, 0, 224, DEMO_SOURCE_HEIGHT);
  ctx.fillStyle = '#E4E4E8';
  ctx.fillRect(224, 0, 1, DEMO_SOURCE_HEIGHT);

  // Sidebar workspace header
  ctx.fillStyle = '#1D1D1F';
  ctx.fillRect(24, 28, 22, 22);
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(29, 33, 12, 12);
  ctx.fillStyle = '#1D1D1F';
  ctx.font = '600 15px Inter, -apple-system, sans-serif';
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.fillText('Buildship Studio', 56, 39);

  const navItems = [
    { label: 'Overview', active: true },
    { label: 'Deployments', active: false },
    { label: 'Edge Metrics', active: false },
    { label: 'Artifacts', active: false },
    { label: 'Audit Trail', active: false },
    { label: 'Settings', active: false }
  ];

  navItems.forEach((item, idx) => {
    const ny = 84 + idx * 38;
    if (item.active) {
      roundRectPath(ctx, 14, ny - 14, 196, 30, 7);
      ctx.fillStyle = '#FFFFFF';
      ctx.fill();
      ctx.strokeStyle = '#E2E2E7';
      ctx.lineWidth = 1;
      ctx.stroke();
    }
    ctx.fillStyle = item.active ? '#1D1D1F' : '#636369';
    ctx.font = `${item.active ? 600 : 400} 13px Inter, -apple-system, sans-serif`;
    ctx.fillText(item.label, 28, ny + 1);
  });

  // Sidebar footer status pill
  roundRectPath(ctx, 16, 728, 192, 48, 8);
  ctx.fillStyle = '#FFFFFF';
  ctx.fill();
  ctx.strokeStyle = '#E5E5EA';
  ctx.stroke();
  ctx.fillStyle = '#2A7B4F';
  ctx.beginPath();
  ctx.arc(32, 745, 4, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#1D1D1F';
  ctx.font = '500 12px Inter, -apple-system, sans-serif';
  ctx.fillText('Local Engine Active', 44, 746);
  ctx.fillStyle = '#7A7A82';
  ctx.font = '400 11px "JetBrains Mono", monospace';
  ctx.fillText('v1.0.0 · 0 B sent', 44, 764);

  // Main header bar
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(225, 0, DEMO_SOURCE_WIDTH - 225, 68);
  ctx.fillStyle = '#E5E5EA';
  ctx.fillRect(225, 68, DEMO_SOURCE_WIDTH - 225, 1);

  ctx.fillStyle = '#1D1D1F';
  ctx.font = '600 16px Inter, -apple-system, sans-serif';
  ctx.fillText('Release Pipeline', 260, 35);

  ctx.fillStyle = '#7A7A82';
  ctx.font = '400 12px "JetBrains Mono", monospace';
  ctx.fillText(`t=${t.toFixed(2)}s`, 1170, 35);

  // Command / Filter Bar (Target 1: ~0.39, 0.145)
  const cmdFocused = t >= 1.3 && t < 5.2;
  roundRectPath(ctx, 260, 94, 620, 44, 9);
  ctx.fillStyle = '#FFFFFF';
  ctx.fill();
  ctx.strokeStyle = cmdFocused ? '#1D1D1F' : '#DCDCE2';
  ctx.lineWidth = cmdFocused ? 1.5 : 1;
  ctx.stroke();

  const fullQuery = 'release promote v1.0.0 --verify-checksum --offline';
  const typedChars =
    t < 1.5
      ? 0
      : t < 4.0
        ? Math.floor(((t - 1.5) / 2.3) * fullQuery.length)
        : fullQuery.length;
  const visibleQuery = fullQuery.slice(0, clamp(typedChars, 0, fullQuery.length));

  ctx.fillStyle = '#8E8E93';
  ctx.font = '500 13px "JetBrains Mono", monospace';
  ctx.fillText('$', 278, 117);

  ctx.fillStyle = visibleQuery.length > 0 ? '#1D1D1F' : '#9A9AA2';
  ctx.font = '400 13px "JetBrains Mono", monospace';
  ctx.fillText(
    visibleQuery.length > 0 ? visibleQuery : 'Type a release command...',
    296,
    117
  );

  // Blinking caret during typing window
  if (cmdFocused && Math.floor(t * 2.5) % 2 === 0) {
    const textW = ctx.measureText(visibleQuery).width;
    ctx.fillStyle = '#1D1D1F';
    ctx.fillRect(298 + textW, 107, 1.5, 19);
  }

  // Right status pill beside command bar
  const verified = t >= 5.75;
  roundRectPath(ctx, 902, 94, 338, 44, 9);
  ctx.fillStyle = verified ? '#EDF7F1' : '#FFFFFF';
  ctx.fill();
  ctx.strokeStyle = verified ? '#C3E3D0' : '#E2E2E7';
  ctx.lineWidth = 1;
  ctx.stroke();

  ctx.fillStyle = verified ? '#1F6E43' : '#636369';
  ctx.font = '500 12.5px Inter, -apple-system, sans-serif';
  ctx.fillText(
    verified ? 'Checksum verified · Ready to package' : 'Awaiting release verification',
    920,
    117
  );

  // Three metric / release cards (Row 2)
  const cardTop = 166;
  const cardH = 198;

  // Card 1: Bundle Footprint
  roundRectPath(ctx, 260, cardTop, 312, cardH, 12);
  ctx.fillStyle = '#FFFFFF';
  ctx.fill();
  ctx.strokeStyle = '#E5E5EA';
  ctx.stroke();

  ctx.fillStyle = '#6E6E73';
  ctx.font = '500 12px Inter, -apple-system, sans-serif';
  ctx.fillText('STATIC BUNDLE FOOTPRINT', 284, cardTop + 28);
  ctx.fillStyle = '#1D1D1F';
  ctx.font = '600 32px "JetBrains Mono", monospace';
  ctx.fillText('58.4 kB', 284, cardTop + 74);
  ctx.fillStyle = '#2A7B4F';
  ctx.font = '500 12px Inter, -apple-system, sans-serif';
  ctx.fillText('Zero runtime network dependencies', 284, cardTop + 108);

  // Subtle bar chart inside Card 1
  const bars = [0.38, 0.52, 0.44, 0.65, 0.58, 0.72, 0.68, 0.84, 0.78, 0.92];
  bars.forEach((hFrac, idx) => {
    const bx = 284 + idx * 26;
    const bh = Math.round(hFrac * (verified ? 48 : 38));
    roundRectPath(ctx, bx, cardTop + 178 - bh, 18, bh, 3);
    ctx.fillStyle = idx >= 7 && verified ? '#1D1D1F' : '#DCDCE2';
    ctx.fill();
  });

  // Card 2: Frame Pipeline Timing
  roundRectPath(ctx, 594, cardTop, 312, cardH, 12);
  ctx.fillStyle = '#FFFFFF';
  ctx.fill();
  ctx.strokeStyle = '#E5E5EA';
  ctx.stroke();

  ctx.fillStyle = '#6E6E73';
  ctx.font = '500 12px Inter, -apple-system, sans-serif';
  ctx.fillText('GIF89A ENCODE LATENCY', 618, cardTop + 28);
  ctx.fillStyle = '#1D1D1F';
  ctx.font = '600 32px "JetBrains Mono", monospace';
  ctx.fillText(verified ? '14.2 ms' : '18.6 ms', 618, cardTop + 74);
  ctx.fillStyle = '#6E6E73';
  ctx.font = '400 12px Inter, -apple-system, sans-serif';
  ctx.fillText('Median-Cut 256-color + LZW', 618, cardTop + 108);

  // Sparkline polyline inside Card 2
  ctx.beginPath();
  for (let i = 0; i <= 14; i++) {
    const px = 618 + i * 18.5;
    const wave = Math.sin(i * 0.65 + t * 0.9) * 8 + (verified ? -6 : 2);
    const py = cardTop + 156 + wave;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.strokeStyle = '#1D1D1F';
  ctx.lineWidth = 2;
  ctx.stroke();

  // Card 3: Release Gate Action Card (Target 2: ~0.76, 0.385)
  roundRectPath(ctx, 928, cardTop, 312, cardH, 12);
  ctx.fillStyle = '#FFFFFF';
  ctx.fill();
  ctx.strokeStyle = verified ? '#1D1D1F' : '#E5E5EA';
  ctx.lineWidth = verified ? 1.5 : 1;
  ctx.stroke();

  ctx.fillStyle = '#6E6E73';
  ctx.font = '500 12px Inter, -apple-system, sans-serif';
  ctx.fillText('RELEASE GATE', 952, cardTop + 28);
  ctx.fillStyle = '#1D1D1F';
  ctx.font = '600 18px Inter, -apple-system, sans-serif';
  ctx.fillText(verified ? 'Canary Verified' : 'Pending Approval', 952, cardTop + 62);
  ctx.fillStyle = '#6E6E73';
  ctx.font = '400 12.5px Inter, -apple-system, sans-serif';
  ctx.fillText(
    verified ? 'Signed locally · 0 external calls' : 'Click to run deterministic check',
    952,
    cardTop + 90
  );

  // Action button inside Card 3
  roundRectPath(ctx, 952, cardTop + 124, 264, 42, 8);
  ctx.fillStyle = verified ? '#1F6E43' : '#1D1D1F';
  ctx.fill();
  ctx.fillStyle = '#FFFFFF';
  ctx.font = '500 13px Inter, -apple-system, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(
    verified ? 'Verified · Ready to Export' : 'Run Local Verification',
    952 + 132,
    cardTop + 146
  );
  ctx.textAlign = 'left';

  // Bottom Output Terminal Panel (Target 3: ~0.48, 0.75)
  const termTop = 392;
  const termH = 380;
  roundRectPath(ctx, 260, termTop, 980, termH, 12);
  ctx.fillStyle = '#15161A';
  ctx.fill();
  ctx.strokeStyle = '#2A2C33';
  ctx.lineWidth = 1;
  ctx.stroke();

  // Terminal header
  ctx.fillStyle = '#1D1F25';
  roundRectPath(ctx, 261, termTop + 1, 978, 38, 11);
  ctx.fill();
  ctx.fillStyle = '#2A2C33';
  ctx.fillRect(260, termTop + 39, 980, 1);

  ctx.fillStyle = '#A0A4B0';
  ctx.font = '500 12px "JetBrains Mono", monospace';
  ctx.fillText('LOCAL BUILD & EXPORT STREAM', 282, termTop + 21);
  ctx.fillStyle = '#69BA70';
  ctx.fillText('OFFLINE', 1170, termTop + 21);

  const logEntries = [
    { at: 0.2, prefix: '00:00.2', text: 'frameloop studio initialized (canvas 1280x800, spring solver active)', tone: '#D4D6DC' },
    { at: 1.5, prefix: '00:01.5', text: '$ release promote v1.0.0 --verify-checksum --offline', tone: '#FFFFFF' },
    { at: 3.4, prefix: '00:03.4', text: '  quantizer: median-cut 256-color table built in 6.4ms', tone: '#9FA4B0' },
    { at: 5.7, prefix: '00:05.7', text: '  gate: canary checksum verified (sha256:9c4a...e81d)', tone: '#7FD19C' },
    { at: 7.4, prefix: '00:07.4', text: '  compositor: spring zoom keyframe #2 locked (scale 1.90x)', tone: '#9FA4B0' },
    { at: 10.1, prefix: '00:10.1', text: '  lzw: variable-width 9..12-bit bitstream verified round-trip', tone: '#7FD19C' },
    { at: 11.4, prefix: '00:11.4', text: '  privacy: 0 network requests · 0 bytes uploaded', tone: '#FFFFFF' },
    { at: 12.6, prefix: '00:12.6', text: '  ready: export GitHub-ready GIF89a or VP9 WebM locally', tone: '#E8C675' }
  ];

  ctx.font = '400 13px "JetBrains Mono", monospace';
  let rowIdx = 0;
  for (let i = 0; i < logEntries.length; i++) {
    const entry = logEntries[i];
    if (t < entry.at) continue;
    const ly = termTop + 72 + rowIdx * 34;
    ctx.fillStyle = '#5F6472';
    ctx.fillText(entry.prefix, 284, ly);
    ctx.fillStyle = entry.tone;
    ctx.fillText(entry.text, 362, ly);
    rowIdx++;
  }

  // Render crisp synthetic vector pointer + subtle click ripple
  const cursor = evaluateDemoCursor(t);
  const cx = cursor.x * DEMO_SOURCE_WIDTH;
  const cy = cursor.y * DEMO_SOURCE_HEIGHT;

  if (cursor.clickProgress > 0) {
    const rippleRadius = 8 + cursor.clickProgress * 28;
    const rippleAlpha = (1 - cursor.clickProgress) * 0.45;
    ctx.beginPath();
    ctx.arc(cx, cy, rippleRadius, 0, Math.PI * 2);
    ctx.strokeStyle = `rgba(29, 29, 31, ${rippleAlpha.toFixed(3)})`;
    ctx.lineWidth = 2;
    ctx.stroke();
  }

  // Classic crisp vector cursor arrow with thin light halo
  ctx.save();
  ctx.translate(cx, cy);
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(0, 22);
  ctx.lineTo(5.8, 16.8);
  ctx.lineTo(10.5, 25);
  ctx.lineTo(13.6, 23.4);
  ctx.lineTo(9.0, 15.2);
  ctx.lineTo(16.2, 15.2);
  ctx.closePath();
  ctx.fillStyle = '#1D1D1F';
  ctx.fill();
  ctx.lineWidth = 1.6;
  ctx.strokeStyle = '#FFFFFF';
  ctx.stroke();
  ctx.restore();

  ctx.restore();
}
