import type { BoxRect, TrackedPoint } from './types';

export interface RgbFrame {
  readonly width: number;
  readonly height: number;
  /** Packed RGB bytes (length = width * height * 3). */
  readonly data: Uint8Array;
}

export interface TemplatePatch {
  readonly width: number;
  readonly height: number;
  /** Packed RGB bytes (length = width * height * 3). */
  readonly data: Uint8Array;
  /** Optional binary mask (1 = keep element pixel, 0 = ignore background pixel). */
  readonly mask: Uint8Array | null;
  /** Number of active pixels in the template. */
  readonly activePixelCount: number;
  /** Precomputed zero-mean RGB values for active pixels (length = width * height * 3; 0 where masked). */
  readonly centered: Float32Array;
  /** Precomputed L2 norm of `centered` (sqrt of sum of squared centered values). */
  readonly norm: number;
}

export function clampBoxToFrame(rect: BoxRect, frameWidth: number, frameHeight: number): BoxRect {
  const x = Math.max(0, Math.min(frameWidth - 1, Math.round(rect.x)));
  const y = Math.max(0, Math.min(frameHeight - 1, Math.round(rect.y)));
  const right = Math.max(x + 1, Math.min(frameWidth, Math.round(rect.x + rect.width)));
  const bottom = Math.max(y + 1, Math.min(frameHeight, Math.round(rect.y + rect.height)));
  return {
    x,
    y,
    width: right - x,
    height: bottom - y,
  };
}

export function rgbaToRgbFrame(
  rgba: Uint8ClampedArray | Uint8Array,
  width: number,
  height: number,
): RgbFrame {
  const pixelCount = width * height;
  const data = new Uint8Array(pixelCount * 3);
  for (let i = 0, s = 0, d = 0; i < pixelCount; i += 1, s += 4, d += 3) {
    data[d] = rgba[s]!;
    data[d + 1] = rgba[s + 1]!;
    data[d + 2] = rgba[s + 2]!;
  }
  return { width, height, data };
}

export function downsample2x(frame: RgbFrame): RgbFrame {
  const outW = Math.max(1, Math.floor(frame.width / 2));
  const outH = Math.max(1, Math.floor(frame.height / 2));
  const data = new Uint8Array(outW * outH * 3);
  const src = frame.data;
  const rowStride = frame.width * 3;

  for (let y = 0; y < outH; y += 1) {
    const sy = y * 2;
    const row0 = sy * rowStride;
    const row1 = (sy + 1) * rowStride;
    for (let x = 0; x < outW; x += 1) {
      const sx = x * 6;
      const d = (y * outW + x) * 3;
      const i00 = row0 + sx;
      const i10 = i00 + 3;
      const i01 = row1 + sx;
      const i11 = i01 + 3;
      data[d] = (src[i00]! + src[i10]! + src[i01]! + src[i11]! + 2) >> 2;
      data[d + 1] = (src[i00 + 1]! + src[i10 + 1]! + src[i01 + 1]! + src[i11 + 1]! + 2) >> 2;
      data[d + 2] = (src[i00 + 2]! + src[i10 + 2]! + src[i01 + 2]! + src[i11 + 2]! + 2) >> 2;
    }
  }
  return { width: outW, height: outH, data };
}

export function downsampleMask2x(mask: Uint8Array, width: number, height: number): Uint8Array {
  const outW = Math.max(1, Math.floor(width / 2));
  const outH = Math.max(1, Math.floor(height / 2));
  const out = new Uint8Array(outW * outH);
  for (let y = 0; y < outH; y += 1) {
    const sy = y * 2;
    for (let x = 0; x < outW; x += 1) {
      const sx = x * 2;
      const sum =
        mask[sy * width + sx]! +
        mask[sy * width + sx + 1]! +
        mask[(sy + 1) * width + sx]! +
        mask[(sy + 1) * width + sx + 1]!;
      out[y * outW + x] = sum >= 2 ? 1 : 0;
    }
  }
  return out;
}

export function extractTemplatePatch(
  refFrame: RgbFrame,
  rect: BoxRect,
  mask: Uint8Array | null = null,
): TemplatePatch {
  const clamped = clampBoxToFrame(rect, refFrame.width, refFrame.height);
  const { x: rx, y: ry, width: w, height: h } = clamped;
  const pixelCount = w * h;
  const data = new Uint8Array(pixelCount * 3);

  for (let row = 0; row < h; row += 1) {
    const srcStart = ((ry + row) * refFrame.width + rx) * 3;
    const dstStart = row * w * 3;
    data.set(refFrame.data.subarray(srcStart, srcStart + w * 3), dstStart);
  }

  return buildTemplateStats(data, w, h, mask);
}

export function buildTemplateStats(
  data: Uint8Array,
  width: number,
  height: number,
  mask: Uint8Array | null,
): TemplatePatch {
  const pixelCount = width * height;
  let activePixelCount = 0;
  let sumR = 0;
  let sumG = 0;
  let sumB = 0;

  for (let i = 0; i < pixelCount; i += 1) {
    if (mask && mask[i] === 0) {
      continue;
    }
    activePixelCount += 1;
    const p = i * 3;
    sumR += data[p]!;
    sumG += data[p + 1]!;
    sumB += data[p + 2]!;
  }

  const centered = new Float32Array(pixelCount * 3);
  if (activePixelCount === 0) {
    return { width, height, data, mask, activePixelCount: 0, centered, norm: 0 };
  }

  // Subtract each RGB channel mean separately so flat tinted patches have zero variance.
  const meanR = sumR / activePixelCount;
  const meanG = sumG / activePixelCount;
  const meanB = sumB / activePixelCount;
  let normSq = 0;

  for (let i = 0; i < pixelCount; i += 1) {
    if (mask && mask[i] === 0) {
      continue;
    }
    const p = i * 3;
    const r = data[p]! - meanR;
    const g = data[p + 1]! - meanG;
    const b = data[p + 2]! - meanB;
    centered[p] = r;
    centered[p + 1] = g;
    centered[p + 2] = b;
    normSq += r * r + g * g + b * b;
  }

  return {
    width,
    height,
    data,
    mask,
    activePixelCount,
    centered,
    norm: Math.sqrt(normSq),
  };
}

export function buildTemplatePyramid(
  baseTemplate: TemplatePatch,
  pyramidMinDim: number,
  maxPyramidLevel: number,
): TemplatePatch[] {
  const levels: TemplatePatch[] = [baseTemplate];
  let current = baseTemplate;

  for (let level = 1; level <= maxPyramidLevel; level += 1) {
    const nextW = Math.floor(current.width / 2);
    const nextH = Math.floor(current.height / 2);
    if (nextW < pyramidMinDim || nextH < pyramidMinDim) {
      break;
    }
    const downFrame = downsample2x({
      width: current.width,
      height: current.height,
      data: current.data,
    });
    const downMask = current.mask
      ? downsampleMask2x(current.mask, current.width, current.height)
      : null;
    const nextPatch = buildTemplateStats(downFrame.data, downFrame.width, downFrame.height, downMask);
    if (nextPatch.activePixelCount < 25 || nextPatch.norm <= 1e-6) {
      break;
    }
    levels.push(nextPatch);
    current = nextPatch;
  }

  return levels;
}

export function buildFramePyramid(frame: RgbFrame, maxLevel: number): RgbFrame[] {
  const levels: RgbFrame[] = [frame];
  let current = frame;
  for (let level = 1; level <= maxLevel; level += 1) {
    if (Math.floor(current.width / 2) < 16 || Math.floor(current.height / 2) < 16) {
      break;
    }
    const next = downsample2x(current);
    levels.push(next);
    current = next;
  }
  return levels;
}

export interface PatchDetailResult {
  readonly ok: boolean;
  readonly stdDev: number;
  readonly reason?: string;
}

/**
 * Rejects flat, featureless boxes (solid colour) before tracking starts.
 */
export function measurePatchDetail(
  template: TemplatePatch,
  minPatchStdDev: number,
): PatchDetailResult {
  if (template.width < 6 || template.height < 6) {
    return {
      ok: false,
      stdDev: 0,
      reason: 'The box is too small. Draw a box at least 6 × 6 pixels around the element.',
    };
  }
  if (template.activePixelCount < 20) {
    return {
      ok: false,
      stdDev: 0,
      reason:
        'Too few element pixels remain inside the box after masking the background. Redraw the box or clear the empty frame.',
    };
  }

  const stdDev = template.norm / Math.sqrt(template.activePixelCount * 3);
  if (stdDev < minPatchStdDev) {
    return {
      ok: false,
      stdDev,
      reason:
        'This box is almost a flat colour with no edges to track. Redraw the box so it includes the element’s border or inner detail.',
    };
  }

  return { ok: true, stdDev };
}

export interface BackgroundMaskResult {
  readonly mask: Uint8Array;
  readonly keptFraction: number;
  readonly activePixelCount: number;
}

export function buildBackgroundMask(
  refFrame: RgbFrame,
  emptyFrame: RgbFrame,
  rect: BoxRect,
  colorThreshold: number,
): BackgroundMaskResult {
  const clamped = clampBoxToFrame(rect, refFrame.width, refFrame.height);
  const { x: rx, y: ry, width: w, height: h } = clamped;
  const pixelCount = w * h;
  const mask = new Uint8Array(pixelCount);
  let activePixelCount = 0;

  for (let row = 0; row < h; row += 1) {
    const fy = ry + row;
    for (let col = 0; col < w; col += 1) {
      const fx = rx + col;
      const idx = (fy * refFrame.width + fx) * 3;
      const dr = Math.abs(refFrame.data[idx]! - emptyFrame.data[idx]!);
      const dg = Math.abs(refFrame.data[idx + 1]! - emptyFrame.data[idx + 1]!);
      const db = Math.abs(refFrame.data[idx + 2]! - emptyFrame.data[idx + 2]!);
      const maxDiff = Math.max(dr, dg, db);
      if (maxDiff > colorThreshold) {
        mask[row * w + col] = 1;
        activePixelCount += 1;
      }
    }
  }

  return {
    mask,
    keptFraction: pixelCount > 0 ? activePixelCount / pixelCount : 0,
    activePixelCount,
  };
}

/**
 * Extracts a rectangular sub-frame without allocating or reading the rest of the frame.
 */
export function cropRgbFrame(
  frame: RgbFrame,
  x: number,
  y: number,
  width: number,
  height: number,
): RgbFrame {
  const cx = Math.max(0, Math.min(frame.width - 1, Math.floor(x)));
  const cy = Math.max(0, Math.min(frame.height - 1, Math.floor(y)));
  const cw = Math.max(1, Math.min(frame.width - cx, Math.ceil(width)));
  const ch = Math.max(1, Math.min(frame.height - cy, Math.ceil(height)));
  const data = new Uint8Array(cw * ch * 3);
  const srcStride = frame.width * 3;
  const dstStride = cw * 3;

  for (let row = 0; row < ch; row += 1) {
    const srcStart = (cy + row) * srcStride + cx * 3;
    data.set(frame.data.subarray(srcStart, srcStart + dstStride), row * dstStride);
  }
  return { width: cw, height: ch, data };
}

/**
 * Measures per-channel RGB standard deviation inside a rectangular region centred at (cx, cy).
 */
export function measureRegionStdDev(
  frame: RgbFrame,
  centerX: number,
  centerY: number,
  width: number,
  height: number,
): number {
  const x0 = Math.max(0, Math.floor(centerX - width / 2));
  const y0 = Math.max(0, Math.floor(centerY - height / 2));
  const x1 = Math.min(frame.width, Math.ceil(centerX + width / 2));
  const y1 = Math.min(frame.height, Math.ceil(centerY + height / 2));
  if (x1 <= x0 || y1 <= y0) return 0;

  let count = 0;
  let sumR = 0;
  let sumG = 0;
  let sumB = 0;
  const d = frame.data;

  for (let y = y0; y < y1; y += 1) {
    const rowOff = y * frame.width;
    for (let x = x0; x < x1; x += 1) {
      const i = (rowOff + x) * 3;
      sumR += d[i]!;
      sumG += d[i + 1]!;
      sumB += d[i + 2]!;
      count += 1;
    }
  }
  if (count < 2) return 0;
  const mR = sumR / count;
  const mG = sumG / count;
  const mB = sumB / count;
  let sq = 0;
  for (let y = y0; y < y1; y += 1) {
    const rowOff = y * frame.width;
    for (let x = x0; x < x1; x += 1) {
      const i = (rowOff + x) * 3;
      const dr = d[i]! - mR;
      const dg = d[i + 1]! - mG;
      const db = d[i + 2]! - mB;
      sq += dr * dr + dg * dg + db * db;
    }
  }
  return Math.sqrt(sq / (count * 3));
}

/**
 * Identifies low-confidence frame runs that look empty/invisible rather than clipped off-screen.
 * Only activates when no empty background frame has been marked yet.
 */
export function detectInvisibleFrames(
  points: readonly TrackedPoint[],
  contrastRatios: ReadonlyMap<number, number>,
  emptyFrameIndex: number | null,
): number[] {
  if (emptyFrameIndex !== null || points.length === 0) {
    return [];
  }

  const sorted = points.slice().sort((a, b) => a.frameIndex - b.frameIndex);
  const candidates: number[] = [];

  let i = 0;
  while (i < sorted.length) {
    if (sorted[i]!.status !== 'low-confidence') {
      i += 1;
      continue;
    }
    const start = i;
    while (i < sorted.length && sorted[i]!.status === 'low-confidence') {
      i += 1;
    }
    const end = i - 1;
    const prev = start > 0 ? sorted[start - 1] : undefined;
    const next = i < sorted.length ? sorted[i] : undefined;

    // If a neighbor was clipped at a frame edge, the item likely left the screen rather than fading out.
    const adjacentToEdgeExit =
      prev?.status === 'partial-edge' ||
      next?.status === 'partial-edge' ||
      (prev !== undefined && prev.visibleFraction < 0.95) ||
      (next !== undefined && next.visibleFraction < 0.95);
    if (adjacentToEdgeExit) {
      continue;
    }

    for (let k = start; k <= end; k += 1) {
      const pt = sorted[k]!;
      const ratio = contrastRatios.get(pt.frameIndex);
      if ((ratio !== undefined && ratio < 0.35) || (pt.confidence < 0.25 && (ratio ?? 1) < 0.5)) {
        candidates.push(pt.frameIndex);
      }
    }
  }

  return candidates;
}
