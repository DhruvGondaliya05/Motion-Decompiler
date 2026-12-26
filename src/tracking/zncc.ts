import { buildFramePyramid, type RgbFrame, type TemplatePatch } from './image';
import type { ManualAnchor, TrackedPoint, TrackingConfig } from './types';

export interface ZnccEvaluation {
  readonly score: number;
  readonly visibleFraction: number;
}

/**
 * Evaluates RGB vector ZNCC when the template's top-left corner sits at (topLeftX, topLeftY).
 * Uses a fast single-pass formula when fully inside the frame, and falls back to exact subset
 * statistics when partially overlapping frame edges. Never divides by zero.
 */
export function computeZnccAt(
  frame: RgbFrame,
  template: TemplatePatch,
  topLeftX: number,
  topLeftY: number,
  minVisibleFraction = 0.5,
): ZnccEvaluation {
  const tw = template.width;
  const th = template.height;
  const fw = frame.width;
  const fh = frame.height;
  const img = frame.data;

  const fullyInside =
    topLeftX >= 0 && topLeftY >= 0 && topLeftX + tw <= fw && topLeftY + th <= fh;

  if (fullyInside) {
    if (template.activePixelCount === 0 || template.norm <= 1e-9) {
      return { score: 0, visibleFraction: 1 };
    }

    const centered = template.centered;
    const mask = template.mask;
    let sumR = 0;
    let sumG = 0;
    let sumB = 0;
    let sumR2 = 0;
    let sumG2 = 0;
    let sumB2 = 0;
    let dot = 0;

    if (!mask) {
      for (let ty = 0; ty < th; ty += 1) {
        let i = ((topLeftY + ty) * fw + topLeftX) * 3;
        let t = ty * tw * 3;
        for (let tx = 0; tx < tw; tx += 1, i += 3, t += 3) {
          const ir = img[i]!;
          const ig = img[i + 1]!;
          const ib = img[i + 2]!;
          sumR += ir;
          sumG += ig;
          sumB += ib;
          sumR2 += ir * ir;
          sumG2 += ig * ig;
          sumB2 += ib * ib;
          dot += ir * centered[t]! + ig * centered[t + 1]! + ib * centered[t + 2]!;
        }
      }
    } else {
      for (let ty = 0; ty < th; ty += 1) {
        const imgRowOffset = ((topLeftY + ty) * fw + topLeftX) * 3;
        const tplRowOffset = ty * tw;
        for (let tx = 0; tx < tw; tx += 1) {
          const pIdx = tplRowOffset + tx;
          if (mask[pIdx] === 0) {
            continue;
          }
          const i = imgRowOffset + tx * 3;
          const t = pIdx * 3;
          const ir = img[i]!;
          const ig = img[i + 1]!;
          const ib = img[i + 2]!;
          sumR += ir;
          sumG += ig;
          sumB += ib;
          sumR2 += ir * ir;
          sumG2 += ig * ig;
          sumB2 += ib * ib;
          dot += ir * centered[t]! + ig * centered[t + 1]! + ib * centered[t + 2]!;
        }
      }
    }

    const n = template.activePixelCount;
    const varI =
      sumR2 - (sumR * sumR) / n + (sumG2 - (sumG * sumG) / n) + (sumB2 - (sumB * sumB) / n);
    if (varI <= 1e-9) {
      return { score: 0, visibleFraction: 1 };
    }
    const score = dot / (template.norm * Math.sqrt(varI));
    return {
      score: Number.isFinite(score) ? Math.max(-1, Math.min(1, score)) : 0,
      visibleFraction: 1,
    };
  }

  // Partial overlap near frame edges: compute per-channel means/variances strictly over visible & unmasked pixels.
  const xStart = Math.max(0, -topLeftX);
  const yStart = Math.max(0, -topLeftY);
  const xEnd = Math.min(tw, fw - topLeftX);
  const yEnd = Math.min(th, fh - topLeftY);
  if (xStart >= xEnd || yStart >= yEnd || template.activePixelCount === 0) {
    return { score: 0, visibleFraction: 0 };
  }

  const tplData = template.data;
  const mask = template.mask;
  let visibleCount = 0;
  let sumTR = 0;
  let sumTG = 0;
  let sumTB = 0;
  let sumIR = 0;
  let sumIG = 0;
  let sumIB = 0;

  for (let ty = yStart; ty < yEnd; ty += 1) {
    const imgRow = ((topLeftY + ty) * fw + topLeftX) * 3;
    const tplRow = ty * tw;
    for (let tx = xStart; tx < xEnd; tx += 1) {
      const pIdx = tplRow + tx;
      if (mask && mask[pIdx] === 0) {
        continue;
      }
      visibleCount += 1;
      const i = imgRow + tx * 3;
      const t = pIdx * 3;
      sumTR += tplData[t]!;
      sumTG += tplData[t + 1]!;
      sumTB += tplData[t + 2]!;
      sumIR += img[i]!;
      sumIG += img[i + 1]!;
      sumIB += img[i + 2]!;
    }
  }

  const visibleFraction = visibleCount / template.activePixelCount;
  if (visibleCount < 16 || visibleFraction < minVisibleFraction) {
    return { score: 0, visibleFraction };
  }

  const meanTR = sumTR / visibleCount;
  const meanTG = sumTG / visibleCount;
  const meanTB = sumTB / visibleCount;
  const meanIR = sumIR / visibleCount;
  const meanIG = sumIG / visibleCount;
  const meanIB = sumIB / visibleCount;

  let varT = 0;
  let varI = 0;
  let cov = 0;

  for (let ty = yStart; ty < yEnd; ty += 1) {
    const imgRow = ((topLeftY + ty) * fw + topLeftX) * 3;
    const tplRow = ty * tw;
    for (let tx = xStart; tx < xEnd; tx += 1) {
      const pIdx = tplRow + tx;
      if (mask && mask[pIdx] === 0) {
        continue;
      }
      const i = imgRow + tx * 3;
      const t = pIdx * 3;
      const tr = tplData[t]! - meanTR;
      const tg = tplData[t + 1]! - meanTG;
      const tb = tplData[t + 2]! - meanTB;
      const ir = img[i]! - meanIR;
      const ig = img[i + 1]! - meanIG;
      const ib = img[i + 2]! - meanIB;
      varT += tr * tr + tg * tg + tb * tb;
      varI += ir * ir + ig * ig + ib * ib;
      cov += tr * ir + tg * ig + tb * ib;
    }
  }

  if (varT <= 1e-9 || varI <= 1e-9) {
    return { score: 0, visibleFraction };
  }
  const score = cov / Math.sqrt(varT * varI);
  return {
    score: Number.isFinite(score) ? Math.max(-1, Math.min(1, score)) : 0,
    visibleFraction,
  };
}

/**
 * Fits a parabola through (sMinus, sZero, sPlus) to recover sub-pixel offset in [-0.5, 0.5].
 * Guards against flat plateaus or non-maximum peaks (denom >= 0).
 */
export function parabolicOffset(sMinus: number, sZero: number, sPlus: number): number {
  const denom = 2 * (sMinus - 2 * sZero + sPlus);
  if (!Number.isFinite(denom) || denom >= -1e-9) {
    return 0;
  }
  const offset = (sMinus - sPlus) / denom;
  if (!Number.isFinite(offset)) {
    return 0;
  }
  return Math.max(-0.5, Math.min(0.5, offset));
}

export interface SearchMatch {
  readonly topLeftX: number;
  readonly topLeftY: number;
  readonly centerX: number;
  readonly centerY: number;
  readonly score: number;
  readonly visibleFraction: number;
  readonly usedFullFrameSearch: boolean;
}

function searchGrid(
  frame: RgbFrame,
  template: TemplatePatch,
  minX: number,
  maxX: number,
  minY: number,
  maxY: number,
  step: number,
  minVisibleFraction: number,
): { x: number; y: number; score: number; visibleFraction: number } {
  let bestX = minX;
  let bestY = minY;
  let bestScore = -2;
  let bestVisible = 0;

  for (let y = minY; y <= maxY; y += step) {
    for (let x = minX; x <= maxX; x += step) {
      const result = computeZnccAt(frame, template, x, y, minVisibleFraction);
      if (result.visibleFraction >= minVisibleFraction && result.score > bestScore) {
        bestScore = result.score;
        bestX = x;
        bestY = y;
        bestVisible = result.visibleFraction;
      }
    }
  }

  return {
    x: bestX,
    y: bestY,
    score: bestScore < -1 ? 0 : bestScore,
    visibleFraction: bestVisible,
  };
}

function getSearchBounds(
  frameW: number,
  frameH: number,
  tplW: number,
  tplH: number,
  centerX: number,
  centerY: number,
  radius: number,
  allowPartial: boolean,
): { minX: number; maxX: number; minY: number; maxY: number } {
  const padX = allowPartial ? Math.floor(tplW * 0.45) : 0;
  const padY = allowPartial ? Math.floor(tplH * 0.45) : 0;
  const limitMinX = -padX;
  const limitMaxX = Math.max(limitMinX, frameW - tplW + padX);
  const limitMinY = -padY;
  const limitMaxY = Math.max(limitMinY, frameH - tplH + padY);

  return {
    minX: Math.max(limitMinX, Math.round(centerX - radius)),
    maxX: Math.min(limitMaxX, Math.round(centerX + radius)),
    minY: Math.max(limitMinY, Math.round(centerY - radius)),
    maxY: Math.min(limitMaxY, Math.round(centerY + radius)),
  };
}

function refineFromCoarsePeak(
  framePyramid: readonly RgbFrame[],
  templatePyramid: readonly TemplatePatch[],
  coarseLevel: number,
  coarseX: number,
  coarseY: number,
  minVisibleFraction: number,
): { x: number; y: number; score: number; visibleFraction: number } {
  let x = coarseX;
  let y = coarseY;
  let lastResult = { x, y, score: 0, visibleFraction: 0 };

  for (let level = coarseLevel - 1; level >= 0; level -= 1) {
    const frame = framePyramid[level]!;
    const tpl = templatePyramid[level]!;
    const cx = x * 2;
    const cy = y * 2;
    const bounds = getSearchBounds(frame.width, frame.height, tpl.width, tpl.height, cx, cy, 2, true);
    lastResult = searchGrid(
      frame,
      tpl,
      bounds.minX,
      bounds.maxX,
      bounds.minY,
      bounds.maxY,
      1,
      minVisibleFraction,
    );
    // Expand by one pixel ring only if the peak landed right on the ±2 search border.
    const onBorder =
      lastResult.x === bounds.minX ||
      lastResult.x === bounds.maxX ||
      lastResult.y === bounds.minY ||
      lastResult.y === bounds.maxY;
    if (onBorder) {
      const wide = getSearchBounds(frame.width, frame.height, tpl.width, tpl.height, cx, cy, 3, true);
      const wideResult = searchGrid(
        frame,
        tpl,
        wide.minX,
        wide.maxX,
        wide.minY,
        wide.maxY,
        1,
        minVisibleFraction,
      );
      if (wideResult.score > lastResult.score) {
        lastResult = wideResult;
      }
    }
    x = lastResult.x;
    y = lastResult.y;
  }

  return lastResult;
}

function applySubPixelRefinement(
  frame: RgbFrame,
  template: TemplatePatch,
  intX: number,
  intY: number,
  centerScore: number,
  visibleFraction: number,
  minVisibleFraction: number,
): SearchMatch {
  let dx = 0;
  let dy = 0;

  const left = computeZnccAt(frame, template, intX - 1, intY, minVisibleFraction);
  const right = computeZnccAt(frame, template, intX + 1, intY, minVisibleFraction);
  if (
    left.visibleFraction >= minVisibleFraction &&
    right.visibleFraction >= minVisibleFraction &&
    centerScore >= left.score &&
    centerScore >= right.score
  ) {
    dx = parabolicOffset(left.score, centerScore, right.score);
  }

  const up = computeZnccAt(frame, template, intX, intY - 1, minVisibleFraction);
  const down = computeZnccAt(frame, template, intX, intY + 1, minVisibleFraction);
  if (
    up.visibleFraction >= minVisibleFraction &&
    down.visibleFraction >= minVisibleFraction &&
    centerScore >= up.score &&
    centerScore >= down.score
  ) {
    dy = parabolicOffset(up.score, centerScore, down.score);
  }

  const topLeftX = intX + dx;
  const topLeftY = intY + dy;
  return {
    topLeftX,
    topLeftY,
    centerX: topLeftX + template.width / 2,
    centerY: topLeftY + template.height / 2,
    score: centerScore,
    visibleFraction,
    usedFullFrameSearch: false,
  };
}

export function trackElementInFrame(
  frame: RgbFrame,
  templatePyramid: readonly TemplatePatch[],
  predictedCenterX: number,
  predictedCenterY: number,
  config: TrackingConfig,
  precomputedFramePyramid?: readonly RgbFrame[],
): SearchMatch {
  const baseTemplate = templatePyramid[0]!;
  const maxUsableLevel = Math.min(templatePyramid.length - 1, config.maxPyramidLevel);
  const framePyramid = precomputedFramePyramid ?? buildFramePyramid(frame, maxUsableLevel);
  const topLevel = Math.min(maxUsableLevel, framePyramid.length - 1);
  const scale = 1 << topLevel;

  const topFrame = framePyramid[topLevel]!;
  const topTemplate = templatePyramid[topLevel]!;
  const predTopLeftX = (predictedCenterX - baseTemplate.width / 2) / scale;
  const predTopLeftY = (predictedCenterY - baseTemplate.height / 2) / scale;
  const adaptiveRadiusPx = Math.max(
    config.searchRadiusPx,
    Math.round(Math.max(frame.width, frame.height) * 0.06),
  );
  const coarseRadius = Math.max(4, Math.ceil(adaptiveRadiusPx / scale));

  const localBounds = getSearchBounds(
    topFrame.width,
    topFrame.height,
    topTemplate.width,
    topTemplate.height,
    predTopLeftX,
    predTopLeftY,
    coarseRadius,
    true,
  );
  const coarseLocal = searchGrid(
    topFrame,
    topTemplate,
    localBounds.minX,
    localBounds.maxX,
    localBounds.minY,
    localBounds.maxY,
    1,
    config.minVisibleFraction,
  );

  let bestLevel0 =
    topLevel > 0
      ? refineFromCoarsePeak(
          framePyramid,
          templatePyramid,
          topLevel,
          coarseLocal.x,
          coarseLocal.y,
          config.minVisibleFraction,
        )
      : coarseLocal;

  let usedFullFrameSearch = false;

  if (bestLevel0.score < config.fullSearchThreshold) {
    // Fallback full-frame scan on coarsest valid level (stride 2 on large frames for speed).
    const fullBounds = getSearchBounds(
      topFrame.width,
      topFrame.height,
      topTemplate.width,
      topTemplate.height,
      (topFrame.width - topTemplate.width) / 2,
      (topFrame.height - topTemplate.height) / 2,
      Math.max(topFrame.width, topFrame.height),
      false,
    );
    const roughStride = topFrame.width * topFrame.height > 200_000 ? 2 : 1;
    const coarseFull = searchGrid(
      topFrame,
      topTemplate,
      fullBounds.minX,
      fullBounds.maxX,
      fullBounds.minY,
      fullBounds.maxY,
      roughStride,
      config.minVisibleFraction,
    );
    const fullSeed =
      roughStride > 1
        ? searchGrid(
            topFrame,
            topTemplate,
            Math.max(fullBounds.minX, coarseFull.x - 2),
            Math.min(fullBounds.maxX, coarseFull.x + 2),
            Math.max(fullBounds.minY, coarseFull.y - 2),
            Math.min(fullBounds.maxY, coarseFull.y + 2),
            1,
            config.minVisibleFraction,
          )
        : coarseFull;

    const refinedFull =
      topLevel > 0
        ? refineFromCoarsePeak(
            framePyramid,
            templatePyramid,
            topLevel,
            fullSeed.x,
            fullSeed.y,
            config.minVisibleFraction,
          )
        : fullSeed;

    if (refinedFull.score > bestLevel0.score) {
      bestLevel0 = refinedFull;
      usedFullFrameSearch = true;
    }
  }

  const subPixel = applySubPixelRefinement(
    frame,
    baseTemplate,
    bestLevel0.x,
    bestLevel0.y,
    bestLevel0.score,
    bestLevel0.visibleFraction,
    config.minVisibleFraction,
  );

  return {
    ...subPixel,
    usedFullFrameSearch,
  };
}

/**
 * Predicts next centre position from recent velocity using real timestamps.
 * Never assumes uniform frame spacing.
 */
export function predictNextCenter(
  recentPoints: readonly Pick<TrackedPoint, 'timestamp' | 'x' | 'y' | 'status'>[],
  targetTimestamp: number,
  maxJumpPx = 120,
): { readonly x: number; readonly y: number } {
  const latest = recentPoints[recentPoints.length - 1];
  if (!latest) {
    return { x: 0, y: 0 };
  }
  const previous = recentPoints.length >= 2 ? recentPoints[recentPoints.length - 2] : undefined;
  if (!previous) {
    return { x: latest.x, y: latest.y };
  }

  const dtPrev = latest.timestamp - previous.timestamp;
  const dtNext = targetTimestamp - latest.timestamp;
  if (Math.abs(dtPrev) < 1e-6 || !Number.isFinite(dtNext)) {
    return { x: latest.x, y: latest.y };
  }

  // Only extrapolate in the same direction (avoids wild overshoots after large gaps).
  if (dtPrev * dtNext <= 0) {
    return { x: latest.x, y: latest.y };
  }

  const vx = (latest.x - previous.x) / dtPrev;
  const vy = (latest.y - previous.y) / dtPrev;
  const rawDx = vx * dtNext;
  const rawDy = vy * dtNext;
  const jump = Math.hypot(rawDx, rawDy);
  const clampFactor = jump > maxJumpPx ? maxJumpPx / jump : 1;

  return {
    x: latest.x + rawDx * clampFactor,
    y: latest.y + rawDy * clampFactor,
  };
}

export function classifyTrackStatus(
  score: number,
  visibleFraction: number,
  lowConfidenceThreshold: number,
): TrackedPoint['status'] {
  if (score < lowConfidenceThreshold) {
    return 'low-confidence';
  }
  if (visibleFraction < 0.999) {
    return 'partial-edge';
  }
  return 'tracked';
}

export function findAnchorMap(
  anchors: readonly ManualAnchor[],
): Map<number, ManualAnchor> {
  const map = new Map<number, ManualAnchor>();
  for (const anchor of anchors) {
    map.set(anchor.frameIndex, anchor);
  }
  return map;
}
