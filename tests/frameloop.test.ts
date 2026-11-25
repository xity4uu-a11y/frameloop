import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  canvasPointToNormalizedSource,
  clampPlayhead,
  clampTrimRange,
  computeFrameLayout,
  evaluateZoomState,
  resolveCanvasDimensions,
  springResponse,
  zoomAt
} from '../src/lib/compositor';
import { createDefaultDemoKeyframes, evaluateDemoCursor } from '../src/lib/demoScene';
import {
  decodeGif89a,
  encodeGif89a,
  quantizePaletteMedianCut,
  type GifFrameInput
} from '../src/lib/gifEncoder';
import { DEFAULT_STUDIO_CONFIG, validatePresetPlugin } from '../src/lib/presets';
import type { FramingConfig, SpringConfig } from '../src/types';

function createColorPatternFrame(
  width: number,
  height: number,
  frameIdx: number,
  highEntropy = false
): GifFrameInput {
  const rgba = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const p = (y * width + x) * 4;
      if (highEntropy) {
        // Deterministic pseudo-random color field to force deep LZW table growth & clear-code resets
        const hash = ((x * 73856093) ^ (y * 19349663) ^ ((frameIdx + 1) * 83492791)) >>> 0;
        rgba[p] = hash & 0xff;
        rgba[p + 1] = (hash >>> 8) & 0xff;
        rgba[p + 2] = (hash >>> 16) & 0xff;
        rgba[p + 3] = 255;
      } else {
        // Crisp 4-quadrant UI-like blocks shifting cleanly per frame
        const shift = frameIdx * 18;
        const left = x < width / 2;
        const top = y < height / 2;
        if (left && top) {
          rgba[p] = 243;
          rgba[p + 1] = 243;
          rgba[p + 2] = 241;
        } else if (!left && top) {
          rgba[p] = 29;
          rgba[p + 1] = 29;
          rgba[p + 2] = 31;
        } else if (left && !top) {
          rgba[p] = (31 + shift) & 0xff;
          rgba[p + 1] = 110;
          rgba[p + 2] = 67;
        } else {
          rgba[p] = 0;
          rgba[p + 1] = (102 + shift) & 0xff;
          rgba[p + 2] = 204;
        }
        rgba[p + 3] = 255;
      }
    }
  }
  return { rgba, delayMs: 80 };
}

describe('Pure-TS GIF89a Encoder & LZW Bitstream', () => {
  it('writes valid GIF89a header, logical screen descriptor, Netscape 2.0 loop block, and trailer 0x3B', () => {
    const width = 48;
    const height = 32;
    const frames = [
      createColorPatternFrame(width, height, 0),
      createColorPatternFrame(width, height, 1),
      createColorPatternFrame(width, height, 2)
    ];

    const bytes = encodeGif89a(frames, { width, height, loopCount: 0 });
    expect(bytes.length).toBeGreaterThan(64);

    // Header: GIF89a
    const header = String.fromCharCode(...bytes.slice(0, 6));
    expect(header).toBe('GIF89a');

    // Logical Screen Descriptor width/height little-endian
    const lsdWidth = bytes[6] | (bytes[7] << 8);
    const lsdHeight = bytes[8] | (bytes[9] << 8);
    expect(lsdWidth).toBe(width);
    expect(lsdHeight).toBe(height);
    expect((bytes[10] & 0x80) !== 0).toBe(true); // Global Color Table flag set

    // Trailer byte 0x3B
    expect(bytes[bytes.length - 1]).toBe(0x3b);

    // Full structural decode round-trip
    const decoded = decodeGif89a(bytes);
    expect(decoded.header).toBe('GIF89a');
    expect(decoded.width).toBe(width);
    expect(decoded.height).toBe(height);
    expect(decoded.hasGlobalColorTable).toBe(true);
    expect(decoded.loopCount).toBe(0);
    expect(decoded.hasTrailer).toBe(true);
    expect(decoded.frames).toHaveLength(3);
    expect(decoded.frames[0].delayMs).toBe(80);
    expect(decoded.frames[0].indices.length).toBe(width * height);
  });

  it('round-trips high-entropy multi-frame LZW streams across 9..12-bit code shifts and Clear resets', () => {
    // 140x100 = 14,000 random-ish pixels per frame -> forces > 4096 dictionary entries & multiple clearCode resets
    const width = 140;
    const height = 100;
    const frames = [
      createColorPatternFrame(width, height, 0, true),
      createColorPatternFrame(width, height, 1, true)
    ];

    const bytes = encodeGif89a(frames, { width, height, loopCount: 3, dither: false });
    const decoded = decodeGif89a(bytes);

    expect(decoded.hasTrailer).toBe(true);
    expect(decoded.loopCount).toBe(3);
    expect(decoded.frames).toHaveLength(2);
    expect(decoded.frames[0].indices.length).toBe(width * height);
    expect(decoded.frames[1].indices.length).toBe(width * height);
    // Compressed size should be non-trivial and well-formed
    expect(bytes.length).toBeGreaterThan(2000);
  });

  it('handles exact LZW code-width boundary transitions (e.g., 511/512/513 pixels) and Floyd-Steinberg dithering', () => {
    for (const pixelCount of [1, 254, 255, 256, 511, 512, 513]) {
      const rgba = new Uint8ClampedArray(pixelCount * 4);
      for (let i = 0; i < pixelCount; i++) {
        rgba[i * 4] = (i * 37) & 0xff;
        rgba[i * 4 + 1] = (i * 91) & 0xff;
        rgba[i * 4 + 2] = (i * 151) & 0xff;
        rgba[i * 4 + 3] = 255;
      }

      const bytes = encodeGif89a([{ rgba, delayMs: 100 }], {
        width: pixelCount,
        height: 1,
        loopCount: null,
        dither: pixelCount === 512
      });

      const decoded = decodeGif89a(bytes);
      expect(decoded.loopCount).toBeNull();
      expect(decoded.hasTrailer).toBe(true);
      expect(decoded.frames).toHaveLength(1);
      expect(decoded.frames[0].indices.length).toBe(pixelCount);
    }
  });

  it('quantizes exact colors accurately using Median-Cut without corrupting distinct palette regions', () => {
    const width = 20;
    const height = 20;
    const frame = createColorPatternFrame(width, height, 0, false);
    const { palette, colorCount, paletteBits } = quantizePaletteMedianCut([frame], 16);

    expect(colorCount).toBe(4);
    expect(paletteBits).toBe(2);
    expect(palette.length).toBe((1 << paletteBits) * 3);

    const bytes = encodeGif89a([frame], { width, height, maxColors: 16 });
    const decoded = decodeGif89a(bytes);
    // Top-left pixel (0,0) should round-trip closely to (243, 243, 241)
    expect(Math.abs(decoded.frames[0].rgba[0] - 243)).toBeLessThanOrEqual(4);
    expect(Math.abs(decoded.frames[0].rgba[1] - 243)).toBeLessThanOrEqual(4);
    expect(Math.abs(decoded.frames[0].rgba[2] - 241)).toBeLessThanOrEqual(4);
  });
});

describe('Spring Auto-Zoom Physics & Keyframe Evaluation', () => {
  const spring: SpringConfig = {
    stiffness: 195,
    damping: 25,
    transitionSec: 0.5
  };

  it('satisfies exact boundary conditions and smooth progression for springResponse', () => {
    expect(springResponse(0, 0.5, 200, 28)).toBe(0);
    expect(springResponse(-0.2, 0.5, 200, 28)).toBe(0);
    expect(springResponse(0.5, 0.5, 200, 28)).toBe(1);
    expect(springResponse(2.0, 0.5, 200, 28)).toBe(1);

    const p1 = springResponse(0.1, 0.5, 200, 28);
    const p2 = springResponse(0.25, 0.5, 200, 28);
    const p3 = springResponse(0.4, 0.5, 200, 28);
    expect(p1).toBeGreaterThan(0);
    expect(p2).toBeGreaterThan(p1);
    expect(p3).toBeGreaterThanOrEqual(p2);
    expect(p3).toBeLessThanOrEqual(1.06);
  });

  it('interpolates zoom-in, hold, and zoom-out cleanly with zoomAt clamping', () => {
    const kf = zoomAt(1.4, -0.2, 2.0, 2.0, 2.0, 'Corner');
    expect(kf.x).toBe(1);
    expect(kf.y).toBe(0);
    expect(kf.scale).toBe(2.0);

    // Before keyframe
    const before = evaluateZoomState(1.0, [kf], spring);
    expect(before.scale).toBe(1);
    expect(before.activeKeyframeId).toBeNull();

    // Mid zoom-in
    const midIn = evaluateZoomState(2.2, [kf], spring);
    expect(midIn.scale).toBeGreaterThan(1.05);
    expect(midIn.scale).toBeLessThan(2.05);
    expect(midIn.activeKeyframeId).toBe(kf.id);

    // Hold plateau
    const hold = evaluateZoomState(3.2, [kf], spring);
    expect(hold.scale).toBeCloseTo(2.0, 4);
    expect(hold.focusX).toBeCloseTo(1.0, 4);
    expect(hold.focusY).toBeCloseTo(0.0, 4);

    // Mid zoom-out
    const midOut = evaluateZoomState(4.2, [kf], spring);
    expect(midOut.scale).toBeGreaterThan(1.0);
    expect(midOut.scale).toBeLessThan(2.0);

    // After exit transition
    const after = evaluateZoomState(5.0, [kf], spring);
    expect(after.scale).toBe(1);
    expect(after.activeKeyframeId).toBeNull();
  });
});

describe('Timeline Trim Clamping & Aspect-Ratio Framing Layout', () => {
  it('clamps out-of-range and inverted In/Out trim handles safely', () => {
    const basic = clampTrimRange(-4, 22, 15);
    expect(basic).toEqual({ inTime: 0, outTime: 15 });

    const inverted = clampTrimRange(9, 8.5, 15, 0.5);
    expect(inverted.outTime - inverted.inTime).toBeGreaterThanOrEqual(0.5);
    expect(inverted.outTime).toBeLessThanOrEqual(15);

    const endEdge = clampTrimRange(14.9, 15, 15, 0.5);
    expect(endEdge.inTime).toBe(14.5);
    expect(endEdge.outTime).toBe(15);

    expect(clampPlayhead(2.0, { inTime: 3, outTime: 10 })).toBe(3);
    expect(clampPlayhead(12.0, { inTime: 3, outTime: 10 })).toBe(10);
    expect(clampPlayhead(6.5, { inTime: 3, outTime: 10 })).toBe(6.5);
  });

  it('computes even-pixel aspect-ratio canvas dimensions across all presets', () => {
    const r169 = resolveCanvasDimensions('16:9', 800);
    expect(r169).toEqual({ width: 800, height: 450 });
    expect(r169.width % 2).toBe(0);
    expect(r169.height % 2).toBe(0);

    const r1610 = resolveCanvasDimensions('16:10', 960);
    expect(r1610).toEqual({ width: 960, height: 600 });

    const r43 = resolveCanvasDimensions('4:3', 800);
    expect(r43).toEqual({ width: 800, height: 600 });

    const r11 = resolveCanvasDimensions('1:1', 720);
    expect(r11).toEqual({ width: 720, height: 720 });

    const r916 = resolveCanvasDimensions('9:16', 540);
    expect(r916).toEqual({ width: 540, height: 960 });
  });

  it('keeps zoomed source crop bounds strictly inside source dimensions and round-trips pointer clicks', () => {
    const framing: FramingConfig = { ...DEFAULT_STUDIO_CONFIG.framing };
    const layoutCorner = computeFrameLayout(960, 540, 1280, 800, framing, {
      scale: 2.5,
      focusX: 0.99,
      focusY: 0.02,
      activeKeyframeId: 'test',
      progress: 1
    });

    expect(layoutCorner.titleBarHeight).toBeGreaterThan(0);
    expect(layoutCorner.sourceCropRect.x).toBeGreaterThanOrEqual(0);
    expect(layoutCorner.sourceCropRect.y).toBeGreaterThanOrEqual(0);
    expect(layoutCorner.sourceCropRect.x + layoutCorner.sourceCropRect.width).toBeLessThanOrEqual(1280.001);
    expect(layoutCorner.sourceCropRect.y + layoutCorner.sourceCropRect.height).toBeLessThanOrEqual(800.001);

    // Borderless framing removes title bar
    const borderless = computeFrameLayout(
      960,
      540,
      1280,
      800,
      { ...framing, bezelStyle: 'none' },
      { scale: 1, focusX: 0.5, focusY: 0.5, activeKeyframeId: null, progress: 0 }
    );
    expect(borderless.titleBarHeight).toBe(0);
    expect(borderless.contentRect.y).toBe(borderless.outerRect.y);

    // Center click maps to (0.5, 0.5) on unzoomed source
    const centerPt = canvasPointToNormalizedSource(
      borderless.contentRect.x + borderless.contentRect.width / 2,
      borderless.contentRect.y + borderless.contentRect.height / 2,
      borderless,
      1280,
      800
    );
    expect(centerPt).not.toBeNull();
    expect(centerPt!.x).toBeCloseTo(0.5, 2);
    expect(centerPt!.y).toBeCloseTo(0.5, 2);
  });

  it('produces deterministic demo cursor trajectories and valid default keyframes', () => {
    const c1 = evaluateDemoCursor(3.25);
    const c2 = evaluateDemoCursor(3.25);
    expect(c1).toEqual(c2);
    expect(c1.x).toBeGreaterThanOrEqual(0);
    expect(c1.x).toBeLessThanOrEqual(1);
    expect(c1.y).toBeGreaterThanOrEqual(0);
    expect(c1.y).toBeLessThanOrEqual(1);

    const kfs = createDefaultDemoKeyframes();
    expect(kfs.length).toBe(3);
    for (const kf of kfs) {
      expect(kf.scale).toBeGreaterThan(1);
    }
  });
});

describe('Community Preset Plugins Validation (5/5)', () => {
  const expectedPlugins = [
    'github-readme-15s-gif.json',
    'product-hunt-16x9.json',
    'terminal-crisp-capture.json',
    'mobile-portrait-reel.json',
    'minimal-dark-bezel.json'
  ];

  it('validates all 5 preset plugins in plugins/ against the strict schema', () => {
    const pluginsDir = path.resolve(process.cwd(), 'plugins');
    const files = fs.readdirSync(pluginsDir).filter((f) => f.endsWith('.json'));

    expect(files.length).toBe(5);
    for (const expected of expectedPlugins) {
      expect(files).toContain(expected);
      const raw = JSON.parse(fs.readFileSync(path.join(pluginsDir, expected), 'utf8'));
      const result = validatePresetPlugin(raw);
      expect(result.errors).toEqual([]);
      expect(result.valid).toBe(true);
      expect(raw.id).toBe(expected.replace(/\.json$/, ''));
    }
  });
});
