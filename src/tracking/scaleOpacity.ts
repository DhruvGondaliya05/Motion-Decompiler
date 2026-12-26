import {
  buildFramePyramid,
  buildTemplatePyramid,
  buildTemplateStats,
  type RgbFrame,
  type TemplatePatch,
} from './image';

type TemplatePyramid = ReturnType<typeof buildTemplatePyramid>;
import type { BoxRect, TrackingConfig } from './types';
import { parabolicOffset, trackElementInFrame, type SearchMatch } from './zncc';

const WIDE_SCALE_CANDIDATES: readonly number[] = [
  0.25, 0.35, 0.45, 0.55, 0.68, 0.82, 1.0, 1.2, 1.45, 1.75, 2.15, 2.6, 3.0,
];

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

export function sampleRgbBilinear(
  frame: RgbFrame,
  x: number,
  y: number,
): [number, number, number] {
  const cx = clamp(x, 0, frame.width - 1);
  const cy = clamp(y, 0, frame.height - 1);
  const x0 = Math.floor(cx);
  const y0 = Math.floor(cy);
  const x1 = Math.min(frame.width - 1, x0 + 1);
  const y1 = Math.min(frame.height - 1, y0 + 1);
  const fx = cx - x0;
  const fy = cy - y0;

  const w00 = (1 - fx) * (1 - fy);
  const w10 = fx * (1 - fy);
  const w01 = (1 - fx) * fy;
  const w11 = fx * fy;

  const i00 = (y0 * frame.width + x0) * 3;
  const i10 = (y0 * frame.width + x1) * 3;
  const i01 = (y1 * frame.width + x0) * 3;
  const i11 = (y1 * frame.width + x1) * 3;
  const d = frame.data;

  return [
    d[i00]! * w00 + d[i10]! * w10 + d[i01]! * w01 + d[i11]! * w11,
    d[i00 + 1]! * w00 + d[i10 + 1]! * w10 + d[i01 + 1]! * w01 + d[i11 + 1]! * w11,
    d[i00 + 2]! * w00 + d[i10 + 2]! * w10 + d[i01 + 2]! * w01 + d[i11 + 2]! * w11,
  ];
}

/**
 * Resizes the original reference box patch uniformly about its centre using bilinear
 * interpolation. Always reads from the original reference frame to avoid drift.
 */
export function resizeTemplateBilinear(
  refFrame: RgbFrame,
  refBox: BoxRect,
  scale: number,
  mask: Uint8Array | null = null,
): TemplatePatch {
  const safeScale = clamp(scale, 0.2, 3.0);
  const sw = Math.max(6, Math.round(refBox.width * safeScale));
  const sh = Math.max(6, Math.round(refBox.height * safeScale));
  const cxRef = refBox.x + refBox.width / 2;
  const cyRef = refBox.y + refBox.height / 2;

  const data = new Uint8Array(sw * sh * 3);
  const scaledMask = mask ? new Uint8Array(sw * sh) : null;

  for (let ty = 0; ty < sh; ty += 1) {
    const dy = ty + 0.5 - sh / 2;
    const srcY = cyRef + dy / safeScale - 0.5;
    for (let tx = 0; tx < sw; tx += 1) {
      const dx = tx + 0.5 - sw / 2;
      const srcX = cxRef + dx / safeScale - 0.5;
      const [r, g, b] = sampleRgbBilinear(refFrame, srcX, srcY);
      const outIdx = (ty * sw + tx) * 3;
      data[outIdx] = Math.round(r);
      data[outIdx + 1] = Math.round(g);
      data[outIdx + 2] = Math.round(b);

      if (mask && scaledMask) {
        const mx = clamp(Math.round(srcX - refBox.x), 0, refBox.width - 1);
        const my = clamp(Math.round(srcY - refBox.y), 0, refBox.height - 1);
        scaledMask[ty * sw + tx] = mask[my * refBox.width + mx]!;
      }
    }
  }

  return buildTemplateStats(data, sw, sh, scaledMask);
}

export interface JointScaleMatch extends SearchMatch {
  readonly scale: number;
}

/**
 * Fast strided check for whether `frame` contains noticeable content differing from
 * `emptyFrame`. Avoids expensive 13-scale full-frame fallback sweeps on blank fade-in frames.
 */
export function hasVisibleForeground(
  frame: RgbFrame,
  emptyFrame: RgbFrame,
  diffThreshold = 14,
  minFraction = 0.0005,
): boolean {
  if (frame.width !== emptyFrame.width || frame.height !== emptyFrame.height) {
    return true;
  }
  const stride = 4;
  let total = 0;
  let changed = 0;
  const fd = frame.data;
  const ed = emptyFrame.data;

  for (let y = 0; y < frame.height; y += stride) {
    const rowOff = y * frame.width;
    for (let x = 0; x < frame.width; x += stride) {
      const idx = (rowOff + x) * 3;
      const maxDiff = Math.max(
        Math.abs(fd[idx]! - ed[idx]!),
        Math.abs(fd[idx + 1]! - ed[idx + 1]!),
        Math.abs(fd[idx + 2]! - ed[idx + 2]!),
      );
      if (maxDiff > diffThreshold) changed += 1;
      total += 1;
    }
  }
  return total > 0 && changed / total >= minFraction;
}

/**
 * Fast strided RGB standard-deviation check to skip expensive multi-scale sweeps on blank frames.
 */
export function frameHasDetail(frame: RgbFrame, minStdDev = 3): boolean {
  const stride = 8;
  let count = 0;
  let sumR = 0;
  let sumG = 0;
  let sumB = 0;
  const d = frame.data;

  for (let y = 0; y < frame.height; y += stride) {
    const rowOff = y * frame.width;
    for (let x = 0; x < frame.width; x += stride) {
      const idx = (rowOff + x) * 3;
      sumR += d[idx]!;
      sumG += d[idx + 1]!;
      sumB += d[idx + 2]!;
      count += 1;
    }
  }
  if (count < 2) return false;
  const mR = sumR / count;
  const mG = sumG / count;
  const mB = sumB / count;
  let sq = 0;
  for (let y = 0; y < frame.height; y += stride) {
    const rowOff = y * frame.width;
    for (let x = 0; x < frame.width; x += stride) {
      const idx = (rowOff + x) * 3;
      const dr = d[idx]! - mR;
      const dg = d[idx + 1]! - mG;
      const db = d[idx + 2]! - mB;
      sq += dr * dr + dg * dg + db * db;
    }
  }
  return Math.sqrt(sq / (count * 3)) >= minStdDev;
}

/**
 * Jointly estimates position (x, y) and uniform scale (0.2x - 3.0x) about the centre
 * using a precomputed frame pyramid, coarse-to-fine cached scale hill-climb around `prevScale`,
 * wide fallback only when visible detail exists and score is poor, and guarded 3-point
 * parabola refinement (only accepted when it genuinely improves the match score).
 */
export function trackPositionAndScale(
  frame: RgbFrame,
  refFrame: RgbFrame,
  refBox: BoxRect,
  mask: Uint8Array | null,
  predictedCenterX: number,
  predictedCenterY: number,
  prevScale: number,
  config: TrackingConfig,
  options?: {
    readonly emptyFrame?: RgbFrame | null;
    readonly pyramidCache?: Map<number, TemplatePyramid>;
  },
): JointScaleMatch {
  const maxDim = Math.max(refBox.width, refBox.height);
  const stepCoarse = Math.max(0.025, 2.5 / maxDim);
  const stepFine = Math.max(0.004, 0.75 / maxDim);
  const cache = options?.pyramidCache;
  const emptyFrame = options?.emptyFrame ?? null;
  const framePyramid = buildFramePyramid(frame, config.maxPyramidLevel);

  const getPyramid = (s: number): TemplatePyramid => {
    const key = Math.round(s * 1000);
    const cached = cache?.get(key);
    if (cached) return cached;
    const tpl = resizeTemplateBilinear(refFrame, refBox, key / 1000, mask);
    const pyr = buildTemplatePyramid(tpl, config.pyramidMinDim, config.maxPyramidLevel);
    if (cache) {
      if (cache.size >= 160) {
        const firstKey = cache.keys().next().value;
        if (firstKey !== undefined) cache.delete(firstKey);
      }
      cache.set(key, pyr);
    }
    return pyr;
  };

  const evalScale = (
    s: number,
    cx: number,
    cy: number,
    radiusOverride?: number,
    allowFullSearch = true,
  ): SearchMatch => {
    const pyr = getPyramid(s);
    const localCfg: TrackingConfig = {
      ...config,
      ...(radiusOverride !== undefined ? { searchRadiusPx: radiusOverride } : {}),
      ...(!allowFullSearch ? { fullSearchThreshold: -1 } : {}),
    };
    return trackElementInFrame(frame, pyr, cx, cy, localCfg, framePyramid);
  };

  const visible = emptyFrame
    ? hasVisibleForeground(frame, emptyFrame)
    : frameHasDetail(frame);

  let bestScale = prevScale;
  let bestMatch = evalScale(prevScale, predictedCenterX, predictedCenterY, undefined, visible);
  let usedFullFrameSearch = bestMatch.usedFullFrameSearch;

  if (!visible && bestMatch.score < config.fullSearchThreshold) {
    return {
      ...bestMatch,
      scale: prevScale,
      usedFullFrameSearch,
    };
  }

  const probeRadius = Math.min(8, config.searchRadiusPx);
  const tested = new Map<number, SearchMatch>([[Math.round(prevScale * 1000), bestMatch]]);
  const probe = (s: number, radius = probeRadius): SearchMatch => {
    const clampedS = clamp(s, config.minScale, config.maxScale);
    const key = Math.round(clampedS * 1000);
    const existing = tested.get(key);
    if (existing) return existing;
    const m = evalScale(key / 1000, bestMatch.centerX, bestMatch.centerY, radius, false);
    tested.set(key, m);
    if (m.score > bestMatch.score) {
      bestMatch = m;
      bestScale = key / 1000;
    }
    return m;
  };

  // Explicitly probe exact reference scale 1.0 when close so resting frames never stay biased.
  if (Math.abs(prevScale - 1.0) <= stepCoarse * 2.5 && 1.0 >= config.minScale && 1.0 <= config.maxScale) {
    probe(1.0);
  }

  const down1 = clamp(prevScale - stepCoarse, config.minScale, config.maxScale);
  const up1 = clamp(prevScale + stepCoarse, config.minScale, config.maxScale);
  const mDown = tested.has(Math.round(down1 * 1000)) ? null : probe(down1);
  const mUp = tested.has(Math.round(up1 * 1000)) ? null : probe(up1);

  const shouldClimbDown = mDown !== null && bestScale === Math.round(down1 * 1000) / 1000;
  const shouldClimbUp = mUp !== null && bestScale === Math.round(up1 * 1000) / 1000;

  if (shouldClimbDown || shouldClimbUp) {
    const dir = shouldClimbDown ? -1 : 1;
    for (let k = 2; k <= 5; k += 1) {
      const candidate = clamp(prevScale + dir * k * stepCoarse, config.minScale, config.maxScale);
      if (tested.has(Math.round(candidate * 1000))) break;
      const prevBest = bestMatch.score;
      const m = probe(candidate);
      if (m.score <= prevBest) break;
    }
  } else if (bestMatch.score < config.fullSearchThreshold) {
    for (let k = -3; k <= 3; k += 1) {
      const candidate = clamp(prevScale + k * stepCoarse, config.minScale, config.maxScale);
      if (tested.has(Math.round(candidate * 1000))) continue;
      probe(candidate);
    }
  }

  if (bestMatch.score < config.fullSearchThreshold && visible) {
    for (const s of WIDE_SCALE_CANDIDATES) {
      if (s < config.minScale || s > config.maxScale) continue;
      if (tested.has(Math.round(s * 1000))) continue;
      const m = evalScale(s, predictedCenterX, predictedCenterY, undefined, true);
      tested.set(Math.round(s * 1000), m);
      if (m.score > bestMatch.score) {
        bestMatch = m;
        bestScale = s;
        if (m.usedFullFrameSearch) usedFullFrameSearch = true;
      }
    }
  }

  // Fine local refinement around bestScale (stepFine) so pixel-quantized masks lock onto true size.
  const fineRadius = 3;
  const fineCenter = bestScale;
  const fDown = probe(fineCenter - stepFine, fineRadius);
  const fUp = probe(fineCenter + stepFine, fineRadius);
  if (fDown.score > bestMatch.score - 1e-12 && bestScale === Math.round(clamp(fineCenter - stepFine, config.minScale, config.maxScale) * 1000) / 1000) {
    for (let k = 2; k <= 3; k += 1) {
      const prevBest = bestMatch.score;
      const m = probe(fineCenter - k * stepFine, fineRadius);
      if (m.score <= prevBest) break;
    }
  } else if (fUp.score > bestMatch.score - 1e-12 && bestScale === Math.round(clamp(fineCenter + stepFine, config.minScale, config.maxScale) * 1000) / 1000) {
    for (let k = 2; k <= 3; k += 1) {
      const prevBest = bestMatch.score;
      const m = probe(fineCenter + k * stepFine, fineRadius);
      if (m.score <= prevBest) break;
    }
  }

  // Fine 3-point parabola refinement; accept ONLY if score strictly improves or matches bestMatch.
  const ds = stepFine;
  let refinedScale = bestScale;
  let finalMatch = bestMatch;
  if (bestScale - ds >= config.minScale && bestScale + ds <= config.maxScale) {
    const minus = probe(bestScale - ds, fineRadius);
    const plus = probe(bestScale + ds, fineRadius);
    if (bestMatch.score >= minus.score && bestMatch.score >= plus.score) {
      const offset = parabolicOffset(minus.score, bestMatch.score, plus.score);
      const candidateScale = clamp(bestScale + offset * ds, config.minScale, config.maxScale);
      if (Math.abs(candidateScale - bestScale) > 1e-4) {
        const candidateMatch = evalScale(
          candidateScale,
          bestMatch.centerX,
          bestMatch.centerY,
          fineRadius,
          false,
        );
        if (candidateMatch.score >= bestMatch.score) {
          refinedScale = candidateScale;
          finalMatch = candidateMatch;
        }
      }
    }
  }

  return {
    ...finalMatch,
    scale: refinedScale,
    usedFullFrameSearch: usedFullFrameSearch || finalMatch.usedFullFrameSearch,
  };
}

/**
 * Least-squares opacity estimator:
 * observed = alpha * element + (1 - alpha) * background
 * alpha = sum((O - B)(T - B)) / sum((T - B)^2), clamped to [0, 1].
 *
 * Samples BOTH current frame (O) and empty background frame (B) at the element's
 * current sub-pixel position and scaled size. Returns null ("not measured") if
 * element and background contrast is too small to measure honestly.
 */
export function measureOpacityAt(
  frame: RgbFrame,
  emptyFrame: RgbFrame,
  refFrame: RgbFrame,
  refBox: BoxRect,
  centerX: number,
  centerY: number,
  scale: number,
  mask: Uint8Array | null = null,
): number | null {
  const safeScale = clamp(scale, 0.2, 3.0);
  const sw = Math.max(6, Math.round(refBox.width * safeScale));
  const sh = Math.max(6, Math.round(refBox.height * safeScale));
  const cxRef = refBox.x + refBox.width / 2;
  const cyRef = refBox.y + refBox.height / 2;

  const ooList: number[] = [];
  const otList: number[] = [];
  const ttList: number[] = [];
  let sumOt = 0;
  let sumTt = 0;
  let count = 0;

  for (let ty = 0; ty < sh; ty += 1) {
    const dy = ty + 0.5 - sh / 2;
    const obsY = centerY + dy - 0.5;
    if (obsY < 0 || obsY > frame.height - 1) continue;
    const srcY = cyRef + dy / safeScale - 0.5;
    if (srcY < 0 || srcY > refFrame.height - 1) continue;

    for (let tx = 0; tx < sw; tx += 1) {
      const dx = tx + 0.5 - sw / 2;
      const obsX = centerX + dx - 0.5;
      if (obsX < 0 || obsX > frame.width - 1) continue;
      const srcX = cxRef + dx / safeScale - 0.5;
      if (srcX < 0 || srcX > refFrame.width - 1) continue;

      if (mask) {
        const mx = clamp(Math.round(srcX - refBox.x), 0, refBox.width - 1);
        const my = clamp(Math.round(srcY - refBox.y), 0, refBox.height - 1);
        if (mask[my * refBox.width + mx] === 0) continue;
      }

      const [or, og, ob] = sampleRgbBilinear(frame, obsX, obsY);
      const [br, bg, bb] = sampleRgbBilinear(emptyFrame, obsX, obsY);
      const [tr, tg, tb] = sampleRgbBilinear(refFrame, srcX, srcY);

      if (!mask) {
        const [rbr, rbg, rbb] = sampleRgbBilinear(emptyFrame, srcX, srcY);
        const refDiffSq = (tr - rbr) * (tr - rbr) + (tg - rbg) * (tg - rbg) + (tb - rbb) * (tb - rbb);
        // Skip padded background pixels around the element when no explicit mask was supplied.
        if (refDiffSq < 3 * 16) continue;
      }

      const tbr = tr - br;
      const tbg = tg - bg;
      const tbb = tb - bb;
      const obr = or - br;
      const obg = og - bg;
      const obb = ob - bb;

      const oo = obr * obr + obg * obg + obb * obb;
      const ot = obr * tbr + obg * tbg + obb * tbb;
      const tt = tbr * tbr + tbg * tbg + tbb * tbb;

      ooList.push(oo);
      otList.push(ot);
      ttList.push(tt);
      sumOt += ot;
      sumTt += tt;
      count += 1;
    }
  }

  // Require sufficient element-to-background contrast (average per-channel diff >= 4/255).
  if (count < 16 || sumTt < count * 3 * 16) {
    return null;
  }

  let alpha = sumOt / sumTt;
  if (!Number.isFinite(alpha)) {
    return null;
  }
  alpha = clamp(alpha, 0, 1);

  // Huber IRLS downweights sharp resampled/compressed edge seams that otherwise pull
  // unweighted least-squares opacity toward zero (errors-in-variables attenuation bias).
  const delta = 12;
  for (let iter = 0; iter < 6; iter += 1) {
    let wOt = 0;
    let wTt = 0;
    for (let i = 0; i < count; i += 1) {
      const oo = ooList[i]!;
      const ot = otList[i]!;
      const tt = ttList[i]!;
      const rSq = Math.max(0, oo - 2 * alpha * ot + alpha * alpha * tt);
      const r = Math.sqrt(rSq);
      const w = r <= delta ? 1 : delta / r;
      wOt += w * ot;
      wTt += w * tt;
    }
    if (wTt <= 1e-6) {
      break;
    }
    const nextAlpha = clamp(wOt / wTt, 0, 1);
    if (!Number.isFinite(nextAlpha)) {
      break;
    }
    if (Math.abs(nextAlpha - alpha) < 1e-4) {
      alpha = nextAlpha;
      break;
    }
    alpha = nextAlpha;
  }

  return alpha;
}
