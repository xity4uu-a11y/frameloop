import type {
  AspectRatioPreset,
  BackdropDefinition,
  BackdropId,
  FrameLayout,
  FramingConfig,
  Rect,
  SpringConfig,
  StudioConfig,
  TrimRange,
  ZoomEvaluation,
  ZoomKeyframe
} from '../types';

export const BACKDROPS: Record<BackdropId, BackdropDefinition> = {
  'studio-alabaster': {
    id: 'studio-alabaster',
    label: 'Alabaster Paper',
    baseColor: '#F3F3F1',
    tone: 'light'
  },
  'studio-slate': {
    id: 'studio-slate',
    label: 'Anodized Slate',
    baseColor: '#E6E9EE',
    tone: 'light'
  },
  'studio-grid-light': {
    id: 'studio-grid-light',
    label: 'Architectural Grid (Light)',
    baseColor: '#F7F7F5',
    gridColor: '#E3E3DE',
    gridSizePx: 24,
    tone: 'light'
  },
  'studio-pure-white': {
    id: 'studio-pure-white',
    label: 'Studio White',
    baseColor: '#FFFFFF',
    tone: 'light'
  },
  'studio-obsidian': {
    id: 'studio-obsidian',
    label: 'Matte Obsidian',
    baseColor: '#151619',
    tone: 'dark'
  },
  'studio-charcoal': {
    id: 'studio-charcoal',
    label: 'Graphite Slate',
    baseColor: '#212328',
    tone: 'dark'
  },
  'studio-grid-dark': {
    id: 'studio-grid-dark',
    label: 'Architectural Grid (Dark)',
    baseColor: '#131417',
    gridColor: '#22242B',
    gridSizePx: 24,
    tone: 'dark'
  },
  'studio-pure-black': {
    id: 'studio-pure-black',
    label: 'Deep Black',
    baseColor: '#0A0B0D',
    tone: 'dark'
  }
};

export const BACKDROP_LIST: BackdropDefinition[] = Object.values(BACKDROPS);

export const ASPECT_RATIO_VALUES: Record<AspectRatioPreset, number> = {
  '16:9': 16 / 9,
  '16:10': 16 / 10,
  '4:3': 4 / 3,
  '1:1': 1,
  '9:16': 9 / 16
};

export function clamp(value: number, min: number, max: number): number {
  if (Number.isNaN(value)) return min;
  return Math.max(min, Math.min(max, value));
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/**
 * Resolves even-numbered pixel canvas dimensions for a given aspect ratio preset
 * and target width (even dimensions keep VP8/VP9/GIF encoders crisp and aligned).
 */
export function resolveCanvasDimensions(
  aspectRatio: AspectRatioPreset,
  targetWidth: number
): { width: number; height: number } {
  const ratio = ASPECT_RATIO_VALUES[aspectRatio];
  const safeWidth = Math.max(240, Math.round(targetWidth / 2) * 2);
  const rawHeight = Math.round(safeWidth / ratio);
  const safeHeight = Math.max(240, Math.round(rawHeight / 2) * 2);
  return { width: safeWidth, height: safeHeight };
}

/**
 * Analytical second-order damped spring response normalized cleanly over [0, transitionSec].
 * Guarantees exact endpoints: 0 at elapsedSec <= 0, 1 at elapsedSec >= transitionSec.
 */
export function springResponse(
  elapsedSec: number,
  transitionSec: number,
  stiffness = 190,
  damping = 24
): number {
  if (elapsedSec <= 0) return 0;
  const safeTransition = Math.max(0.05, transitionSec);
  if (elapsedSec >= safeTransition) return 1;

  const k = Math.max(20, stiffness);
  const c = Math.max(2, damping);
  const omega0 = Math.sqrt(k);
  const zeta = c / (2 * omega0);

  // Map normalized [0, 1] time onto physical settling horizon (~0.85s reference)
  const u = elapsedSec / safeTransition;
  const horizonSec = Math.max(0.45, Math.min(1.4, safeTransition * 1.45));
  const t = u * horizonSec;

  const evalRaw = (sec: number): number => {
    if (Math.abs(zeta - 1) < 1e-4) {
      return 1 - (1 + omega0 * sec) * Math.exp(-omega0 * sec);
    }
    if (zeta < 1) {
      const omegaD = omega0 * Math.sqrt(1 - zeta * zeta);
      const decay = Math.exp(-zeta * omega0 * sec);
      return 1 - decay * (Math.cos(omegaD * sec) + ((zeta * omega0) / omegaD) * Math.sin(omegaD * sec));
    }
    const root = Math.sqrt(zeta * zeta - 1);
    const r1 = -omega0 * (zeta - root);
    const r2 = -omega0 * (zeta + root);
    const c1 = r2 / (r2 - r1);
    const c2 = -r1 / (r2 - r1);
    return 1 - (c1 * Math.exp(r1 * sec) + c2 * Math.exp(r2 * sec));
  };

  const endVal = evalRaw(horizonSec);
  const rawVal = evalRaw(t);
  const normalized = Math.abs(endVal) > 1e-6 ? rawVal / endVal : u;

  // Apply gentle tail blend in the final 10% so any subtle underdamped ripple settles cleanly to 1
  if (u > 0.9) {
    const tail = (u - 0.9) / 0.1;
    const smoothTail = tail * tail * (3 - 2 * tail);
    return lerp(normalized, 1, smoothTail);
  }
  return normalized;
}

/**
 * Convenience constructor for validated ZoomKeyframes.
 */
export function zoomAt(
  x: number,
  y: number,
  scale = 1.85,
  timeSec = 0,
  durationSec = 2.4,
  label?: string
): ZoomKeyframe {
  const safeX = clamp(x, 0, 1);
  const safeY = clamp(y, 0, 1);
  const safeScale = clamp(scale, 1.0, 3.5);
  const safeTime = Math.max(0, Number(timeSec.toFixed(3)));
  const safeDuration = Math.max(0.4, Number(durationSec.toFixed(3)));
  const id = `zk-${Math.round(safeTime * 1000)}-${Math.round(safeX * 100)}-${Math.round(safeY * 100)}`;

  return {
    id,
    timeSec: safeTime,
    durationSec: safeDuration,
    x: safeX,
    y: safeY,
    scale: safeScale,
    label
  };
}

/**
 * Evaluates smooth spring-damped zoom camera state at `timeSec` across sorted keyframes.
 */
export function evaluateZoomState(
  timeSec: number,
  keyframes: ZoomKeyframe[],
  spring: SpringConfig
): ZoomEvaluation {
  if (keyframes.length === 0) {
    return { scale: 1, focusX: 0.5, focusY: 0.5, activeKeyframeId: null, progress: 0 };
  }

  const sorted = keyframes.slice().sort((a, b) => a.timeSec - b.timeSec);
  const transitionSec = clamp(spring.transitionSec, 0.1, 1.5);

  // Check active or transitioning keyframe windows
  let bestEval: ZoomEvaluation = {
    scale: 1,
    focusX: 0.5,
    focusY: 0.5,
    activeKeyframeId: null,
    progress: 0
  };

  for (let i = 0; i < sorted.length; i++) {
    const kf = sorted[i];
    const start = kf.timeSec;
    const holdEnd = kf.timeSec + kf.durationSec;
    const exitEnd = holdEnd + transitionSec;

    if (timeSec < start || timeSec > exitEnd) continue;

    let factor = 0;
    if (timeSec < start + transitionSec) {
      // Zooming in
      factor = springResponse(timeSec - start, transitionSec, spring.stiffness, spring.damping);
    } else if (timeSec <= holdEnd) {
      // Holding zoomed focus
      factor = 1;
    } else {
      // Zooming out back to 1.0x
      const outFactor = springResponse(
        timeSec - holdEnd,
        transitionSec,
        spring.stiffness,
        spring.damping
      );
      factor = 1 - outFactor;
    }

    const clampedFactor = clamp(factor, 0, 1.08);
    const scale = Math.max(1, lerp(1, kf.scale, clampedFactor));

    if (scale >= bestEval.scale) {
      bestEval = {
        scale,
        focusX: lerp(0.5, kf.x, clamp(clampedFactor, 0, 1)),
        focusY: lerp(0.5, kf.y, clamp(clampedFactor, 0, 1)),
        activeKeyframeId: kf.id,
        progress: clamp(factor, 0, 1)
      };
    }
  }

  return bestEval;
}

/**
 * Clamps interactive timeline In/Out trim handles within [0, totalDuration]
 * while preserving a minimum playable duration.
 */
export function clampTrimRange(
  inTime: number,
  outTime: number,
  totalDuration: number,
  minDurationSec = 0.25
): TrimRange {
  const safeTotal = Math.max(0.25, totalDuration);
  const safeMin = Math.min(Math.max(0.05, minDurationSec), safeTotal);

  let clampedIn = clamp(inTime, 0, Math.max(0, safeTotal - safeMin));
  let clampedOut = clamp(outTime, safeMin, safeTotal);

  if (clampedOut - clampedIn < safeMin) {
    if (clampedIn + safeMin <= safeTotal) {
      clampedOut = clampedIn + safeMin;
    } else {
      clampedIn = Math.max(0, clampedOut - safeMin);
    }
  }

  return {
    inTime: Number(clampedIn.toFixed(3)),
    outTime: Number(clampedOut.toFixed(3))
  };
}

export function clampPlayhead(timeSec: number, trim: TrimRange): number {
  return clamp(timeSec, trim.inTime, trim.outTime);
}

/**
 * Computes exact framing geometry (outer window rect, bezel header height,
 * inner media rect, and zoomed source crop rect bounded safely within the source).
 */
export function computeFrameLayout(
  canvasWidth: number,
  canvasHeight: number,
  sourceWidth: number,
  sourceHeight: number,
  framing: FramingConfig,
  zoom: ZoomEvaluation
): FrameLayout {
  const safeCanvasW = Math.max(1, canvasWidth);
  const safeCanvasH = Math.max(1, canvasHeight);
  const safeSourceW = Math.max(1, sourceWidth);
  const safeSourceH = Math.max(1, sourceHeight);

  // Scale padding proportionally relative to a 960px studio reference canvas
  const scaleFactor = Math.min(safeCanvasW, safeCanvasH) / 600;
  const maxAllowedPad = Math.min(safeCanvasW, safeCanvasH) * 0.35;
  const pad = clamp(framing.paddingPx * scaleFactor, 0, maxAllowedPad);

  const availW = Math.max(40, safeCanvasW - pad * 2);
  const availH = Math.max(40, safeCanvasH - pad * 2);

  const hasTitleBar = framing.bezelStyle === 'macos-light' || framing.bezelStyle === 'macos-dark';
  const titleBarHeight = hasTitleBar ? Math.max(20, Math.round(28 * Math.min(1.25, Math.max(0.75, scaleFactor)))) : 0;

  const sourceAspect = safeSourceW / safeSourceH;
  const maxContentH = Math.max(32, availH - titleBarHeight);

  let contentW = availW;
  let contentH = contentW / sourceAspect;
  if (contentH > maxContentH) {
    contentH = maxContentH;
    contentW = contentH * sourceAspect;
  }

  const outerW = Math.round(contentW);
  const outerH = Math.round(contentH + titleBarHeight);
  const outerX = Math.round((safeCanvasW - outerW) / 2);
  const outerY = Math.round((safeCanvasH - outerH) / 2);

  const outerRect: Rect = { x: outerX, y: outerY, width: outerW, height: outerH };
  const contentRect: Rect = {
    x: outerX,
    y: outerY + titleBarHeight,
    width: outerW,
    height: outerH - titleBarHeight
  };

  // Compute bounded source crop rect from zoom state
  const safeZoomScale = clamp(zoom.scale, 1, 4);
  const cropW = safeSourceW / safeZoomScale;
  const cropH = safeSourceH / safeZoomScale;

  const desiredCenterX = clamp(zoom.focusX, 0, 1) * safeSourceW;
  const desiredCenterY = clamp(zoom.focusY, 0, 1) * safeSourceH;

  const cropX = clamp(desiredCenterX - cropW / 2, 0, Math.max(0, safeSourceW - cropW));
  const cropY = clamp(desiredCenterY - cropH / 2, 0, Math.max(0, safeSourceH - cropH));

  const sourceCropRect: Rect = {
    x: cropX,
    y: cropY,
    width: cropW,
    height: cropH
  };

  const cornerRadiusPx = clamp(
    Math.round(framing.cornerRadiusPx * Math.min(1.3, Math.max(0.65, scaleFactor))),
    0,
    Math.floor(Math.min(outerW, outerH) / 4)
  );

  return {
    canvasWidth: safeCanvasW,
    canvasHeight: safeCanvasH,
    outerRect,
    titleBarHeight,
    contentRect,
    sourceCropRect,
    cornerRadiusPx
  };
}

/**
 * Converts a click coordinate inside the preview canvas to a normalized (0..1, 0..1)
 * target on the underlying source capture, accounting for the active crop/zoom!
 */
export function canvasPointToNormalizedSource(
  canvasX: number,
  canvasY: number,
  layout: FrameLayout,
  sourceWidth: number,
  sourceHeight: number
): { x: number; y: number } | null {
  const { contentRect, sourceCropRect } = layout;
  if (
    canvasX < contentRect.x ||
    canvasX > contentRect.x + contentRect.width ||
    canvasY < contentRect.y ||
    canvasY > contentRect.y + contentRect.height
  ) {
    return null;
  }

  const relX = (canvasX - contentRect.x) / Math.max(1, contentRect.width);
  const relY = (canvasY - contentRect.y) / Math.max(1, contentRect.height);

  const srcX = sourceCropRect.x + relX * sourceCropRect.width;
  const srcY = sourceCropRect.y + relY * sourceCropRect.height;

  return {
    x: clamp(Number((srcX / Math.max(1, sourceWidth)).toFixed(4)), 0, 1),
    y: clamp(Number((srcY / Math.max(1, sourceHeight)).toFixed(4)), 0, 1)
  };
}

function traceRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const radius = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

function drawBackdrop(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  backdropId: BackdropId
): void {
  const backdrop = BACKDROPS[backdropId] ?? BACKDROPS['studio-alabaster'];
  ctx.fillStyle = backdrop.baseColor;
  ctx.fillRect(0, 0, width, height);

  if (backdrop.gridColor && backdrop.gridSizePx) {
    const step = backdrop.gridSizePx;
    ctx.save();
    ctx.strokeStyle = backdrop.gridColor;
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = step; x < width; x += step) {
      ctx.moveTo(x + 0.5, 0);
      ctx.lineTo(x + 0.5, height);
    }
    for (let y = step; y < height; y += step) {
      ctx.moveTo(0, y + 0.5);
      ctx.lineTo(width, y + 0.5);
    }
    ctx.stroke();
    ctx.restore();
  }
}

/**
 * Full studio frame compositor: renders architectural backdrop, subtle layered shadow,
 * rounded macOS window bezel, and spring-zoomed source media onto `ctx`.
 */
export function compositeFrame(
  ctx: CanvasRenderingContext2D,
  source: CanvasImageSource,
  sourceWidth: number,
  sourceHeight: number,
  canvasWidth: number,
  canvasHeight: number,
  config: StudioConfig,
  timeSec: number,
  keyframes: ZoomKeyframe[]
): { layout: FrameLayout; zoom: ZoomEvaluation } {
  const zoom = evaluateZoomState(timeSec, keyframes, config.spring);
  const layout = computeFrameLayout(
    canvasWidth,
    canvasHeight,
    sourceWidth,
    sourceHeight,
    config.framing,
    zoom
  );

  // 1. Clean architectural backdrop
  drawBackdrop(ctx, canvasWidth, canvasHeight, config.backdropId);

  const { outerRect, contentRect, sourceCropRect, titleBarHeight, cornerRadiusPx } = layout;
  const shadowStrength = clamp(config.framing.shadowStrength, 0, 1);

  // 2. Subtle ambient studio drop shadow
  if (shadowStrength > 0.01) {
    const backdropTone = (BACKDROPS[config.backdropId] ?? BACKDROPS['studio-alabaster']).tone;
    const baseAlpha = backdropTone === 'dark' ? 0.55 : 0.16;
    ctx.save();
    ctx.shadowColor = `rgba(12, 14, 18, ${(baseAlpha * shadowStrength).toFixed(3)})`;
    ctx.shadowBlur = Math.round(36 * shadowStrength);
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = Math.round(14 * shadowStrength);
    ctx.fillStyle = backdropTone === 'dark' ? '#111216' : '#FFFFFF';
    traceRoundedRect(
      ctx,
      outerRect.x,
      outerRect.y,
      outerRect.width,
      outerRect.height,
      cornerRadiusPx
    );
    ctx.fill();
    ctx.restore();
  }

  // 3. Clipped window surface + title bar + zoomed media
  ctx.save();
  traceRoundedRect(
    ctx,
    outerRect.x,
    outerRect.y,
    outerRect.width,
    outerRect.height,
    cornerRadiusPx
  );
  ctx.clip();

  // Fill window backing
  const isDarkBezel = config.framing.bezelStyle === 'macos-dark';
  ctx.fillStyle = isDarkBezel ? '#1C1E22' : '#FFFFFF';
  ctx.fillRect(outerRect.x, outerRect.y, outerRect.width, outerRect.height);

  // Draw zoomed source frame inside contentRect
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(
    source,
    sourceCropRect.x,
    sourceCropRect.y,
    sourceCropRect.width,
    sourceCropRect.height,
    contentRect.x,
    contentRect.y,
    contentRect.width,
    contentRect.height
  );

  // Draw macOS title bar if enabled
  if (titleBarHeight > 0) {
    ctx.fillStyle = isDarkBezel ? '#23252A' : '#F4F4F6';
    ctx.fillRect(outerRect.x, outerRect.y, outerRect.width, titleBarHeight);

    // 1px bottom divider under title bar
    ctx.fillStyle = isDarkBezel ? '#31343C' : '#E2E2E7';
    ctx.fillRect(outerRect.x, outerRect.y + titleBarHeight - 1, outerRect.width, 1);

    // Traffic light dots (muted, crisp Apple-inspired dots)
    const dotRadius = Math.max(3.5, Math.min(5.2, titleBarHeight * 0.175));
    const dotY = outerRect.y + titleBarHeight / 2;
    const dotStartX = outerRect.x + Math.round(titleBarHeight * 0.58);
    const dotGap = Math.round(dotRadius * 3.15);
    const dotColors = isDarkBezel
      ? ['#5E3B3B', '#615538', '#3B5C43']
      : ['#DF6E67', '#E3B85B', '#69BA70'];

    for (let i = 0; i < 3; i++) {
      ctx.beginPath();
      ctx.arc(dotStartX + i * dotGap, dotY, dotRadius, 0, Math.PI * 2);
      ctx.fillStyle = dotColors[i];
      ctx.fill();
    }

    // Window title text
    if (config.framing.windowTitle.trim().length > 0) {
      ctx.fillStyle = isDarkBezel ? '#9FA4B0' : '#6E6E73';
      const fontSize = Math.max(10, Math.round(titleBarHeight * 0.41));
      ctx.font = `500 ${fontSize}px Inter, -apple-system, BlinkMacSystemFont, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(
        config.framing.windowTitle.trim(),
        outerRect.x + outerRect.width / 2,
        dotY + 0.5,
        Math.max(40, outerRect.width - 140)
      );
    }
  }

  ctx.restore();

  // 4. Crisp 1px hairline window border
  if (config.framing.bezelStyle !== 'none') {
    ctx.save();
    traceRoundedRect(
      ctx,
      outerRect.x + 0.5,
      outerRect.y + 0.5,
      outerRect.width - 1,
      outerRect.height - 1,
      cornerRadiusPx
    );
    ctx.lineWidth = 1;
    ctx.strokeStyle = isDarkBezel
      ? 'rgba(255, 255, 255, 0.12)'
      : 'rgba(29, 29, 31, 0.12)';
    ctx.stroke();
    ctx.restore();
  }

  return { layout, zoom };
}
