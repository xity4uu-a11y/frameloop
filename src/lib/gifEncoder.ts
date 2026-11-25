/**
 * Pure-TypeScript GIF89a animated image encoder and spec verification decoder.
 * Zero external dependencies. Implements:
 * - 5-5-5 RGB histogram + Median-Cut palette quantization (up to 256 colors)
 * - Fast 15-bit cached nearest-color mapping + optional Floyd-Steinberg dithering
 * - Variable-width LSB-first LZW compression (9..12-bit with Clear/EOI sync)
 * - Netscape 2.0 Application Extension looping & Graphic Control Extension delays
 */

export interface GifFrameInput {
  rgba: Uint8ClampedArray;
  delayMs: number;
}

export interface GifEncodeOptions {
  width: number;
  height: number;
  maxColors?: number; // 2..256, default 256
  loopCount?: number | null; // 0 = infinite loop, null = no Netscape block
  dither?: boolean;
  onProgress?: (phase: 'quantizing' | 'encoding', percent: number, frameIndex: number, totalFrames: number) => void;
}

export interface DecodedGifFrame {
  delayMs: number;
  width: number;
  height: number;
  indices: Uint8Array;
  rgba: Uint8ClampedArray;
}

export interface DecodedGif {
  header: string;
  width: number;
  height: number;
  hasGlobalColorTable: boolean;
  globalPaletteSize: number;
  globalPalette: Uint8Array;
  loopCount: number | null;
  frames: DecodedGifFrame[];
  hasTrailer: boolean;
}

class ByteBuffer {
  private buf: Uint8Array;
  private len = 0;

  constructor(initialCapacity = 65536) {
    this.buf = new Uint8Array(initialCapacity);
  }

  private ensure(extra: number): void {
    const needed = this.len + extra;
    if (needed <= this.buf.length) return;
    let nextCap = this.buf.length * 2;
    while (nextCap < needed) nextCap *= 2;
    const grown = new Uint8Array(nextCap);
    grown.set(this.buf.subarray(0, this.len), 0);
    this.buf = grown;
  }

  writeByte(b: number): void {
    this.ensure(1);
    this.buf[this.len++] = b & 0xff;
  }

  writeUint16LE(v: number): void {
    this.ensure(2);
    this.buf[this.len++] = v & 0xff;
    this.buf[this.len++] = (v >>> 8) & 0xff;
  }

  writeBytes(bytes: ArrayLike<number>): void {
    this.ensure(bytes.length);
    for (let i = 0; i < bytes.length; i++) {
      this.buf[this.len++] = bytes[i] & 0xff;
    }
  }

  writeAscii(str: string): void {
    this.ensure(str.length);
    for (let i = 0; i < str.length; i++) {
      this.buf[this.len++] = str.charCodeAt(i) & 0xff;
    }
  }

  toUint8Array(): Uint8Array {
    return this.buf.slice(0, this.len);
  }
}

interface ColorEntry {
  r: number;
  g: number;
  b: number;
  count: number;
}

interface ColorBox {
  entries: ColorEntry[];
  totalCount: number;
  rMin: number;
  rMax: number;
  gMin: number;
  gMax: number;
  bMin: number;
  bMax: number;
}

function buildBox(entries: ColorEntry[]): ColorBox {
  let rMin = 255;
  let rMax = 0;
  let gMin = 255;
  let gMax = 0;
  let bMin = 255;
  let bMax = 0;
  let totalCount = 0;

  for (let i = 0; i < entries.length; i++) {
    const e = entries[i];
    totalCount += e.count;
    if (e.r < rMin) rMin = e.r;
    if (e.r > rMax) rMax = e.r;
    if (e.g < gMin) gMin = e.g;
    if (e.g > gMax) gMax = e.g;
    if (e.b < bMin) bMin = e.b;
    if (e.b > bMax) bMax = e.b;
  }

  return { entries, totalCount, rMin, rMax, gMin, gMax, bMin, bMax };
}

function boxMaxRange(box: ColorBox): number {
  const dr = box.rMax - box.rMin;
  const dg = box.gMax - box.gMin;
  const db = box.bMax - box.bMin;
  return Math.max(dr, dg, db);
}

/**
 * Median-Cut palette quantizer over a 15-bit RGB histogram (32,768 buckets)
 * with exact weighted channel centroids.
 */
export function quantizePaletteMedianCut(
  frames: GifFrameInput[],
  maxColors = 256
): { palette: Uint8Array; colorCount: number; paletteBits: number } {
  const clampedMax = Math.max(2, Math.min(256, Math.floor(maxColors)));
  const counts = new Uint32Array(32768);
  const rSums = new Float64Array(32768);
  const gSums = new Float64Array(32768);
  const bSums = new Float64Array(32768);

  let totalPixels = 0;
  for (let f = 0; f < frames.length; f++) {
    totalPixels += frames[f].rgba.length >>> 2;
  }

  // Keep quantization fast while covering every frame uniformly
  const pixelStride = Math.max(1, Math.floor(totalPixels / 300000));

  for (let f = 0; f < frames.length; f++) {
    const rgba = frames[f].rgba;
    const stepBytes = pixelStride * 4;
    for (let i = 0; i < rgba.length; i += stepBytes) {
      const r = rgba[i];
      const g = rgba[i + 1];
      const b = rgba[i + 2];
      const key = ((r & 0xf8) << 7) | ((g & 0xf8) << 2) | (b >>> 3);
      counts[key]++;
      rSums[key] += r;
      gSums[key] += g;
      bSums[key] += b;
    }
  }

  const entries: ColorEntry[] = [];
  for (let key = 0; key < 32768; key++) {
    const count = counts[key];
    if (count === 0) continue;
    entries.push({
      r: Math.round(rSums[key] / count),
      g: Math.round(gSums[key] / count),
      b: Math.round(bSums[key] / count),
      count
    });
  }

  if (entries.length === 0) {
    const palette = new Uint8Array(6); // 2 black entries
    return { palette, colorCount: 2, paletteBits: 1 };
  }

  const boxes: ColorBox[] = [buildBox(entries)];

  while (boxes.length < clampedMax) {
    let bestIdx = -1;
    let bestScore = -1;

    for (let i = 0; i < boxes.length; i++) {
      const box = boxes[i];
      if (box.entries.length <= 1) continue;
      const range = boxMaxRange(box);
      if (range <= 0) continue;
      // Prioritize wide color boxes weighted mildly by pixel population
      const score = range * Math.log2(box.totalCount + 2);
      if (score > bestScore) {
        bestScore = score;
        bestIdx = i;
      }
    }

    if (bestIdx === -1) break;

    const target = boxes[bestIdx];
    const dr = target.rMax - target.rMin;
    const dg = target.gMax - target.gMin;
    const db = target.bMax - target.bMin;

    const sorted = target.entries.slice();
    if (dg >= dr && dg >= db) {
      sorted.sort((a, b) => a.g - b.g);
    } else if (dr >= dg && dr >= db) {
      sorted.sort((a, b) => a.r - b.r);
    } else {
      sorted.sort((a, b) => a.b - b.b);
    }

    const half = target.totalCount / 2;
    let running = 0;
    let splitIdx = 1;
    for (let i = 0; i < sorted.length - 1; i++) {
      running += sorted[i].count;
      if (running >= half) {
        splitIdx = i + 1;
        break;
      }
    }

    const left = buildBox(sorted.slice(0, splitIdx));
    const right = buildBox(sorted.slice(splitIdx));
    boxes.splice(bestIdx, 1, left, right);
  }

  const usedColors = Math.min(clampedMax, boxes.length);
  let paletteBits = 1;
  while ((1 << paletteBits) < usedColors && paletteBits < 8) {
    paletteBits++;
  }
  const tableEntries = 1 << paletteBits;
  const palette = new Uint8Array(tableEntries * 3);

  for (let i = 0; i < usedColors; i++) {
    const box = boxes[i];
    let rAcc = 0;
    let gAcc = 0;
    let bAcc = 0;
    let weight = 0;
    for (let j = 0; j < box.entries.length; j++) {
      const e = box.entries[j];
      rAcc += e.r * e.count;
      gAcc += e.g * e.count;
      bAcc += e.b * e.count;
      weight += e.count;
    }
    const base = i * 3;
    palette[base] = weight > 0 ? Math.round(rAcc / weight) : 0;
    palette[base + 1] = weight > 0 ? Math.round(gAcc / weight) : 0;
    palette[base + 2] = weight > 0 ? Math.round(bAcc / weight) : 0;
  }

  return { palette, colorCount: usedColors, paletteBits };
}

function findNearestPaletteIndex(
  r: number,
  g: number,
  b: number,
  palette: Uint8Array,
  colorCount: number
): number {
  let bestIdx = 0;
  let bestDist = Infinity;

  for (let i = 0; i < colorCount; i++) {
    const base = i * 3;
    const dr = r - palette[base];
    const dg = g - palette[base + 1];
    const db = b - palette[base + 2];
    // Perceptually weighted squared distance (redmean-inspired weights)
    const dist = 2 * dr * dr + 4 * dg * dg + 3 * db * db;
    if (dist < bestDist) {
      bestDist = dist;
      bestIdx = i;
      if (dist === 0) break;
    }
  }

  return bestIdx;
}

export function mapRgbaToPalette(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  palette: Uint8Array,
  colorCount: number,
  cache: Int16Array,
  dither: boolean
): Uint8Array {
  const pixelCount = width * height;
  const indices = new Uint8Array(pixelCount);

  if (!dither) {
    for (let p = 0; p < pixelCount; p++) {
      const off = p * 4;
      const r = rgba[off];
      const g = rgba[off + 1];
      const b = rgba[off + 2];
      const key = ((r & 0xf8) << 7) | ((g & 0xf8) << 2) | (b >>> 3);
      let idx = cache[key];
      if (idx === -1) {
        idx = findNearestPaletteIndex(r, g, b, palette, colorCount);
        cache[key] = idx;
      }
      indices[p] = idx;
    }
    return indices;
  }

  // Floyd-Steinberg error diffusion dithering
  const workR = new Float32Array(pixelCount);
  const workG = new Float32Array(pixelCount);
  const workB = new Float32Array(pixelCount);
  for (let p = 0; p < pixelCount; p++) {
    const off = p * 4;
    workR[p] = rgba[off];
    workG[p] = rgba[off + 1];
    workB[p] = rgba[off + 2];
  }

  for (let y = 0; y < height; y++) {
    const rowOff = y * width;
    for (let x = 0; x < width; x++) {
      const p = rowOff + x;
      const r = Math.max(0, Math.min(255, Math.round(workR[p])));
      const g = Math.max(0, Math.min(255, Math.round(workG[p])));
      const b = Math.max(0, Math.min(255, Math.round(workB[p])));

      const key = ((r & 0xf8) << 7) | ((g & 0xf8) << 2) | (b >>> 3);
      let idx = cache[key];
      if (idx === -1) {
        idx = findNearestPaletteIndex(r, g, b, palette, colorCount);
        cache[key] = idx;
      }
      indices[p] = idx;

      const base = idx * 3;
      const er = r - palette[base];
      const eg = g - palette[base + 1];
      const eb = b - palette[base + 2];

      if (x + 1 < width) {
        const right = p + 1;
        workR[right] += (er * 7) / 16;
        workG[right] += (eg * 7) / 16;
        workB[right] += (eb * 7) / 16;
      }
      if (y + 1 < height) {
        const below = p + width;
        if (x > 0) {
          workR[below - 1] += (er * 3) / 16;
          workG[below - 1] += (eg * 3) / 16;
          workB[below - 1] += (eb * 3) / 16;
        }
        workR[below] += (er * 5) / 16;
        workG[below] += (eg * 5) / 16;
        workB[below] += (eb * 5) / 16;
        if (x + 1 < width) {
          workR[below + 1] += er / 16;
          workG[below + 1] += eg / 16;
          workB[below + 1] += eb / 16;
        }
      }
    }
  }

  return indices;
}

const HASH_SIZE = 16384;
const HASH_MASK = HASH_SIZE - 1;

/**
 * Spec-compliant GIF89a LSB-first variable-width LZW compressor.
 * Writes `minCodeSize`, length-prefixed sub-blocks (<= 255 bytes), and `0x00` terminator.
 */
export function lzwEncodeToBuffer(
  indices: Uint8Array,
  minCodeSize: number,
  out: ByteBuffer
): void {
  const safeMinCodeSize = Math.max(2, Math.min(8, minCodeSize));
  out.writeByte(safeMinCodeSize);

  const clearCode = 1 << safeMinCodeSize;
  const eoiCode = clearCode + 1;
  let codeSize = safeMinCodeSize + 1;
  let maxCode = 1 << codeSize;
  let nextCode = eoiCode + 1;

  const hashKeys = new Int32Array(HASH_SIZE);
  const hashVals = new Int32Array(HASH_SIZE);
  hashKeys.fill(-1);

  const subBlock = new Uint8Array(255);
  let subLen = 0;
  let bitAcc = 0;
  let bitCount = 0;

  const flushSubBlock = (): void => {
    if (subLen === 0) return;
    out.writeByte(subLen);
    out.writeBytes(subBlock.subarray(0, subLen));
    subLen = 0;
  };

  const emitCode = (code: number, widthBits: number): void => {
    bitAcc |= (code & ((1 << widthBits) - 1)) << bitCount;
    bitCount += widthBits;
    while (bitCount >= 8) {
      subBlock[subLen++] = bitAcc & 0xff;
      bitAcc >>>= 8;
      bitCount -= 8;
      if (subLen === 255) {
        flushSubBlock();
      }
    }
  };

  emitCode(clearCode, codeSize);

  if (indices.length > 0) {
    let prefix = indices[0];

    for (let i = 1; i < indices.length; i++) {
      const k = indices[i];
      const combined = (prefix << 8) | k;
      let slot = ((combined * 2654435761) >>> 18) & HASH_MASK;
      let found = -1;

      while (hashKeys[slot] !== -1) {
        if (hashKeys[slot] === combined) {
          found = hashVals[slot];
          break;
        }
        slot = (slot + 1) & HASH_MASK;
      }

      if (found !== -1) {
        prefix = found;
      } else {
        emitCode(prefix, codeSize);

        if (nextCode < 4096) {
          hashKeys[slot] = combined;
          hashVals[slot] = nextCode;
          nextCode++;
          // Synchronize codeSize increase with canonical GIF89a decoder phase shift
          if (nextCode > maxCode && codeSize < 12) {
            codeSize++;
            maxCode = 1 << codeSize;
          }
        } else {
          emitCode(clearCode, codeSize);
          hashKeys.fill(-1);
          codeSize = safeMinCodeSize + 1;
          maxCode = 1 << codeSize;
          nextCode = eoiCode + 1;
        }

        prefix = k;
      }
    }

    emitCode(prefix, codeSize);
    // If decoder adds its final entry hitting maxCode upon receiving `prefix`,
    // decoder bumps codeSize before reading `eoiCode`. Match that exact width.
    if (nextCode === maxCode && codeSize < 12) {
      codeSize++;
    }
  }

  emitCode(eoiCode, codeSize);

  if (bitCount > 0) {
    subBlock[subLen++] = bitAcc & 0xff;
    bitAcc = 0;
    bitCount = 0;
  }
  flushSubBlock();
  out.writeByte(0x00); // Block terminator
}

/**
 * Encodes an array of RGBA frames into a spec-compliant animated GIF89a binary byte array.
 */
export function encodeGif89a(
  frames: GifFrameInput[],
  options: GifEncodeOptions
): Uint8Array {
  const { width, height } = options;
  if (!Number.isInteger(width) || width <= 0 || width > 65535) {
    throw new RangeError(`Invalid GIF width: ${width}`);
  }
  if (!Number.isInteger(height) || height <= 0 || height > 65535) {
    throw new RangeError(`Invalid GIF height: ${height}`);
  }
  if (frames.length === 0) {
    throw new Error('encodeGif89a requires at least one frame');
  }

  const expectedLen = width * height * 4;
  for (let i = 0; i < frames.length; i++) {
    if (frames[i].rgba.length !== expectedLen) {
      throw new RangeError(
        `Frame ${i} RGBA length ${frames[i].rgba.length} does not match ${width}x${height}x4 (${expectedLen})`
      );
    }
  }

  const maxColors = options.maxColors ?? 256;
  const loopCount = options.loopCount === undefined ? 0 : options.loopCount;
  const dither = options.dither ?? false;

  options.onProgress?.('quantizing', 10, 0, frames.length);
  const { palette, colorCount, paletteBits } = quantizePaletteMedianCut(frames, maxColors);
  const minCodeSize = Math.max(2, paletteBits);

  const out = new ByteBuffer(Math.max(65536, width * height));

  // 1. Header
  out.writeAscii('GIF89a');

  // 2. Logical Screen Descriptor
  out.writeUint16LE(width);
  out.writeUint16LE(height);
  const gctPacked = 0x80 | (7 << 4) | ((paletteBits - 1) & 0x07);
  out.writeByte(gctPacked);
  out.writeByte(0x00); // Background color index
  out.writeByte(0x00); // Pixel aspect ratio

  // 3. Global Color Table
  out.writeBytes(palette);

  // 4. Netscape 2.0 Application Extension (for animated looping)
  if (loopCount !== null) {
    out.writeByte(0x21); // Extension Introducer
    out.writeByte(0xff); // Application Extension Label
    out.writeByte(0x0b); // Block Size = 11
    out.writeAscii('NETSCAPE2.0');
    out.writeByte(0x03); // Sub-block length
    out.writeByte(0x01); // Sub-block ID
    out.writeUint16LE(Math.max(0, Math.min(65535, Math.floor(loopCount))));
    out.writeByte(0x00); // Block terminator
  }

  // Reusable 15-bit nearest-color lookup cache across frames
  const colorCache = new Int16Array(32768);
  colorCache.fill(-1);

  // 5. Frames (Graphic Control Extension + Image Descriptor + LZW Image Data)
  for (let i = 0; i < frames.length; i++) {
    const frame = frames[i];
    const delayCs = Math.max(2, Math.min(65535, Math.round(frame.delayMs / 10)));

    // Graphic Control Extension
    out.writeByte(0x21);
    out.writeByte(0xf9);
    out.writeByte(0x04);
    out.writeByte(0x04); // Disposal method 1 (do not dispose), no user input, no transparency
    out.writeUint16LE(delayCs);
    out.writeByte(0x00); // Transparent color index (unused)
    out.writeByte(0x00); // Block terminator

    // Image Descriptor
    out.writeByte(0x2c);
    out.writeUint16LE(0); // Left
    out.writeUint16LE(0); // Top
    out.writeUint16LE(width);
    out.writeUint16LE(height);
    out.writeByte(0x00); // Uses Global Color Table, non-interlaced

    // Indexed pixels + LZW compression
    const indices = mapRgbaToPalette(
      frame.rgba,
      width,
      height,
      palette,
      colorCount,
      colorCache,
      dither
    );
    lzwEncodeToBuffer(indices, minCodeSize, out);

    const pct = 15 + Math.round(((i + 1) / frames.length) * 85);
    options.onProgress?.('encoding', pct, i + 1, frames.length);
  }

  // 6. Trailer
  out.writeByte(0x3b);

  return out.toUint8Array();
}

/**
 * Canonical GIF89a decoder used to validate bitstream integrity and exact
 * LZW round-trip decompression.
 */
export function decodeGif89a(bytes: Uint8Array): DecodedGif {
  if (bytes.length < 14) {
    throw new Error('GIF stream too short');
  }

  let pos = 0;
  const readByte = (): number => {
    if (pos >= bytes.length) throw new Error(`Unexpected EOF at offset ${pos}`);
    return bytes[pos++];
  };
  const readUint16LE = (): number => {
    const lo = readByte();
    const hi = readByte();
    return lo | (hi << 8);
  };
  const readAscii = (len: number): string => {
    let s = '';
    for (let i = 0; i < len; i++) s += String.fromCharCode(readByte());
    return s;
  };

  const header = readAscii(6);
  if (header !== 'GIF89a' && header !== 'GIF87a') {
    throw new Error(`Invalid GIF header: ${header}`);
  }

  const width = readUint16LE();
  const height = readUint16LE();
  const packed = readByte();
  readByte(); // bg color index
  readByte(); // pixel aspect ratio

  const hasGlobalColorTable = (packed & 0x80) !== 0;
  const globalPaletteSize = hasGlobalColorTable ? 1 << ((packed & 0x07) + 1) : 0;
  const globalPalette = hasGlobalColorTable
    ? bytes.slice(pos, pos + globalPaletteSize * 3)
    : new Uint8Array(0);
  pos += globalPaletteSize * 3;

  let loopCount: number | null = null;
  let pendingDelayMs = 0;
  const frames: DecodedGifFrame[] = [];
  let hasTrailer = false;

  while (pos < bytes.length) {
    const introducer = readByte();
    if (introducer === 0x3b) {
      hasTrailer = true;
      break;
    }

    if (introducer === 0x21) {
      const label = readByte();
      if (label === 0xf9) {
        const blockSize = readByte();
        if (blockSize !== 4) throw new Error(`Unexpected GCE size: ${blockSize}`);
        readByte(); // packed
        const delayCs = readUint16LE();
        pendingDelayMs = delayCs * 10;
        readByte(); // transparent index
        const term = readByte();
        if (term !== 0) throw new Error('Missing GCE terminator');
      } else if (label === 0xff) {
        const blockSize = readByte();
        const appId = readAscii(blockSize);
        const subBlocks: Uint8Array[] = [];
        while (true) {
          const subSize = readByte();
          if (subSize === 0) break;
          subBlocks.push(bytes.slice(pos, pos + subSize));
          pos += subSize;
        }
        if (appId === 'NETSCAPE2.0' && subBlocks.length > 0 && subBlocks[0].length >= 3 && subBlocks[0][0] === 1) {
          loopCount = subBlocks[0][1] | (subBlocks[0][2] << 8);
        }
      } else {
        // Skip unknown extension sub-blocks
        while (true) {
          const subSize = readByte();
          if (subSize === 0) break;
          pos += subSize;
        }
      }
      continue;
    }

    if (introducer === 0x2c) {
      readUint16LE(); // left
      readUint16LE(); // top
      const frameW = readUint16LE();
      const frameH = readUint16LE();
      const imgPacked = readByte();
      const hasLocalColorTable = (imgPacked & 0x80) !== 0;
      let activePalette = globalPalette;
      if (hasLocalColorTable) {
        const localSize = 1 << ((imgPacked & 0x07) + 1);
        activePalette = bytes.slice(pos, pos + localSize * 3);
        pos += localSize * 3;
      }

      const minCodeSize = readByte();
      const compressedChunks: Uint8Array[] = [];
      let compressedTotal = 0;
      while (true) {
        const subSize = readByte();
        if (subSize === 0) break;
        const chunk = bytes.slice(pos, pos + subSize);
        compressedChunks.push(chunk);
        compressedTotal += subSize;
        pos += subSize;
      }

      const compressed = new Uint8Array(compressedTotal);
      let cOff = 0;
      for (const chunk of compressedChunks) {
        compressed.set(chunk, cOff);
        cOff += chunk.length;
      }

      const indices = lzwDecode(compressed, minCodeSize, frameW * frameH);
      const rgba = new Uint8ClampedArray(frameW * frameH * 4);
      for (let i = 0; i < indices.length; i++) {
        const pOff = indices[i] * 3;
        const oOff = i * 4;
        rgba[oOff] = activePalette[pOff] ?? 0;
        rgba[oOff + 1] = activePalette[pOff + 1] ?? 0;
        rgba[oOff + 2] = activePalette[pOff + 2] ?? 0;
        rgba[oOff + 3] = 255;
      }

      frames.push({
        delayMs: pendingDelayMs,
        width: frameW,
        height: frameH,
        indices,
        rgba
      });
      pendingDelayMs = 0;
      continue;
    }

    throw new Error(`Unknown GIF block introducer 0x${introducer.toString(16)} at offset ${pos - 1}`);
  }

  return {
    header,
    width,
    height,
    hasGlobalColorTable,
    globalPaletteSize,
    globalPalette,
    loopCount,
    frames,
    hasTrailer
  };
}

function lzwDecode(compressed: Uint8Array, minCodeSize: number, expectedPixels: number): Uint8Array {
  const clearCode = 1 << minCodeSize;
  const eoiCode = clearCode + 1;

  let codeSize = minCodeSize + 1;
  let nextCode = eoiCode + 1;
  let codeMask = (1 << codeSize) - 1;

  const prefixTable = new Int32Array(4096);
  const suffixTable = new Uint8Array(4096);
  const stack = new Uint8Array(4096);

  for (let i = 0; i < clearCode; i++) {
    prefixTable[i] = -1;
    suffixTable[i] = i;
  }

  const output = new Uint8Array(expectedPixels);
  let outPos = 0;

  let bitPos = 0;
  const totalBits = compressed.length * 8;
  const readCode = (): number => {
    if (bitPos + codeSize > totalBits) {
      throw new Error('Unexpected end of LZW bitstream');
    }
    let byteIdx = bitPos >>> 3;
    let bitOffset = bitPos & 7;
    let acc = compressed[byteIdx] >>> bitOffset;
    let bitsRead = 8 - bitOffset;
    while (bitsRead < codeSize) {
      byteIdx++;
      acc |= compressed[byteIdx] << bitsRead;
      bitsRead += 8;
    }
    bitPos += codeSize;
    return acc & codeMask;
  };

  let prevCode = -1;
  let firstChar = 0;

  while (bitPos + codeSize <= totalBits) {
    const code = readCode();
    if (code === clearCode) {
      codeSize = minCodeSize + 1;
      codeMask = (1 << codeSize) - 1;
      nextCode = eoiCode + 1;
      prevCode = -1;
      continue;
    }
    if (code === eoiCode) {
      break;
    }

    let inCode = code;
    let stackLen = 0;

    if (code === nextCode && prevCode !== -1) {
      stack[stackLen++] = firstChar;
      inCode = prevCode;
    } else if (code > nextCode) {
      throw new Error(`Invalid LZW code ${code} (nextCode=${nextCode})`);
    }

    while (inCode >= clearCode) {
      stack[stackLen++] = suffixTable[inCode];
      inCode = prefixTable[inCode];
    }

    firstChar = suffixTable[inCode];
    stack[stackLen++] = firstChar;

    for (let i = stackLen - 1; i >= 0; i--) {
      if (outPos < expectedPixels) {
        output[outPos++] = stack[i];
      }
    }

    if (prevCode !== -1 && nextCode < 4096) {
      prefixTable[nextCode] = prevCode;
      suffixTable[nextCode] = firstChar;
      nextCode++;
      if (nextCode === (1 << codeSize) && codeSize < 12) {
        codeSize++;
        codeMask = (1 << codeSize) - 1;
      }
    }

    prevCode = code;
  }

  if (outPos !== expectedPixels) {
    throw new Error(`LZW decoded ${outPos} pixels, expected ${expectedPixels}`);
  }

  return output;
}
