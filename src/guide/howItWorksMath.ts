import { evaluateCubicBezier, evaluateSpring, getDampingRatio } from '../lab/curves';
import {
  buildTemplateStats,
  extractTemplatePatch,
  type RgbFrame,
  type TemplatePatch,
} from '../tracking/image';
import { measureOpacityAt, resizeTemplateBilinear } from '../tracking/scaleOpacity';
import { computeZnccAt, parabolicOffset } from '../tracking/zncc';

export interface GuideStepCopy {
  readonly number: number;
  readonly id: string;
  readonly title: string;
  readonly body: string;
}

/**
 * Plain-English explanations for each step in SPEC.md section 7.
 * Every step body stays strictly under 80 words and avoids "exact"/"verify" wording.
 */
export const HOW_IT_WORKS_STEPS: readonly GuideStepCopy[] = [
  {
    number: 1,
    id: 'frames',
    title: 'Frames and timestamps',
    body: 'Screen recorders do not always save frames on a steady clock. Some frames arrive late or get skipped. Instead of dividing frame numbers by an assumed frame rate, Motion Decompiler reads each frame’s measured timestamp directly from the video file. Amber bars highlight uneven jumps so your curve timing stays honest.',
  },
  {
    number: 2,
    id: 'matching',
    title: 'Matching pixels',
    body: 'You draw a box around the moving item once on a clear resting frame. That picture becomes the template. On every other frame, we slide the template across candidate spots and score colour similarity from −1 to +1 using zero-mean normalised cross-correlation (ZNCC). Bright cobalt cells mark the strongest match.',
  },
  {
    number: 3,
    id: 'subpixel',
    title: 'Sub-pixel precision',
    body: 'Video pixels sit on whole-number steps, yet animations move smoothly between them. Once we find the best whole-pixel spot, we look at its left and right neighbour scores and fit a simple parabola through all three points. The peak of that curve estimates position to a fraction of a pixel.',
  },
  {
    number: 4,
    id: 'scale',
    title: 'Measuring scale',
    body: 'When an item grows or shrinks uniformly around its centre, we resize the original reference template across candidate sizes from 0.2× to 3×. Each size is scored against the frame, then refined around the winner so we track smooth resizing without drifting away from the original picture.',
  },
  {
    number: 5,
    id: 'opacity',
    title: 'Measuring opacity',
    body: 'Every translucent frame mixes the item and the background behind it: observed = α × item + (1 − α) × background. With an empty background frame marked, least-squares math solves for α between 0% and 100%. Without an empty frame, Motion Decompiler reports opacity as “not measured” instead of guessing.',
  },
  {
    number: 6,
    id: 'progress',
    title: 'Progress curve',
    body: 'Raw numbers like pixels, scale multipliers, or percentages depend on screen size and travel distance. To read the easing feel on its own, we rescale every measurement from 0 at the start to 1 at the end. Values past 1 mean the item overshot before settling back.',
  },
  {
    number: 7,
    id: 'curves',
    title: 'Spring and bezier',
    body: 'We fit both a cubic-bezier curve and a physics spring (with mass fixed at 1, because video only reveals ratios) to the measured dots without smoothing them first. Different settings can trace nearly identical curves, so we show both results side by side and explain which one fits closer.',
  },
  {
    number: 8,
    id: 'error',
    title: 'Error and proof',
    body: 'Every number from video is an estimate, so we always show the gap between the measured dots and the fitted curve. Switch to Error view to inspect per-frame residuals in percent alongside the dashed ±2% target guide. On the workspace, the ghost box replays the fit right over your clip.',
  },
];

export interface GuideGapBar {
  readonly index: number;
  readonly timestampMs: number;
  readonly gapMs: number;
  readonly irregular: boolean;
}

const SAMPLE_UNEVEN_GAPS_MS: readonly number[] = [
  16.7, 16.5, 16.8, 33.4, 16.6, 16.7, 16.9, 50.1, 16.4, 16.8, 16.6, 33.2, 16.7, 16.5, 16.8, 16.6,
  34.0, 16.7, 16.5, 16.9, 16.6, 16.7, 16.8,
];

export function buildDemoTimestampBars(mode: 'uneven' | 'steady'): GuideGapBar[] {
  const gaps = mode === 'uneven' ? SAMPLE_UNEVEN_GAPS_MS : SAMPLE_UNEVEN_GAPS_MS.map(() => 16.7);
  let tMs = 0;
  return gaps.map((gapMs, idx) => {
    tMs += gapMs;
    return {
      index: idx + 1,
      timestampMs: Number(tMs.toFixed(1)),
      gapMs,
      irregular: gapMs > 24,
    };
  });
}

function makeGuideSceneFrame(width: number, height: number): RgbFrame {
  const data = new Uint8Array(width * height * 3);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const i = (y * width + x) * 3;
      const isGrid = x % 20 === 0 || y % 20 === 0;
      data[i] = isGrid ? 214 : 231;
      data[i + 1] = isGrid ? 218 : 233;
      data[i + 2] = isGrid ? 226 : 238;
    }
  }
  return { width, height, data };
}

function drawGuideCard(
  frame: RgbFrame,
  cx: number,
  cy: number,
  baseW: number,
  baseH: number,
  scale: number,
  opacity: number,
): void {
  const hw = (baseW * scale) / 2;
  const hh = (baseH * scale) / 2;
  const x0 = Math.max(0, Math.floor(cx - hw - 2));
  const x1 = Math.min(frame.width - 1, Math.ceil(cx + hw + 2));
  const y0 = Math.max(0, Math.floor(cy - hh - 2));
  const y1 = Math.min(frame.height - 1, Math.ceil(cy + hh + 2));

  for (let y = y0; y <= y1; y += 1) {
    for (let x = x0; x <= x1; x += 1) {
      const dx = x - cx;
      const dy = y - cy;
      const covX = Math.max(0, Math.min(1, hw - Math.abs(dx) + 0.5));
      const covY = Math.max(0, Math.min(1, hh - Math.abs(dy) + 0.5));
      const alpha = covX * covY * opacity;
      if (alpha <= 0) continue;

      const u = dx / (baseW * scale);
      const v = dy / (baseH * scale);
      const isBorder = Math.abs(u) > 0.42 || Math.abs(v) > 0.4;
      const isTopBar = u > -0.34 && u < 0.24 && v > -0.26 && v < -0.06;
      const isDot = Math.hypot(u - 0.26, v - 0.14) < 0.11;
      const isBottomBar = u > -0.34 && u < 0.08 && v > 0.08 && v < 0.24;

      let r = 27;
      let g = 90;
      let b = 138;
      if (isBorder || isTopBar) {
        r = 255;
        g = 255;
        b = 255;
      } else if (isDot) {
        r = 242;
        g = 193;
        b = 78;
      } else if (isBottomBar) {
        r = 186;
        g = 208;
        b = 228;
      }

      const i = (y * frame.width + x) * 3;
      frame.data[i] = Math.round(frame.data[i]! * (1 - alpha) + r * alpha);
      frame.data[i + 1] = Math.round(frame.data[i + 1]! * (1 - alpha) + g * alpha);
      frame.data[i + 2] = Math.round(frame.data[i + 2]! * (1 - alpha) + b * alpha);
    }
  }
}

export interface HeatmapResult {
  readonly cols: number;
  readonly rows: number;
  readonly scores: readonly number[];
  readonly peakCol: number;
  readonly peakRow: number;
  readonly peakScore: number;
  readonly cardCenterX: number;
  readonly cardCenterY: number;
  readonly sceneWidth: number;
  readonly sceneHeight: number;
  readonly cardWidth: number;
  readonly cardHeight: number;
}

const HM_W = 120;
const HM_H = 68;
const HM_CARD_W = 28;
const HM_CARD_H = 20;
const HM_STEP = 2;

let cachedRefTemplate: TemplatePatch | null = null;
let cachedScaleScene: { frame: RgbFrame; box: { x: number; y: number; width: number; height: number } } | null = null;

function getGuideTemplate(): TemplatePatch {
  if (cachedRefTemplate) return cachedRefTemplate;
  const ref = makeGuideSceneFrame(HM_W, HM_H);
  drawGuideCard(ref, 60, 34, HM_CARD_W, HM_CARD_H, 1, 1);
  cachedRefTemplate = extractTemplatePatch(ref, {
    x: 60 - HM_CARD_W / 2 - 2,
    y: 34 - HM_CARD_H / 2 - 2,
    width: HM_CARD_W + 4,
    height: HM_CARD_H + 4,
  });
  return cachedRefTemplate;
}

function getScaleReference() {
  if (cachedScaleScene) return cachedScaleScene;
  const width = 120;
  const height = 84;
  const frame = makeGuideSceneFrame(width, height);
  drawGuideCard(frame, 60, 42, 44, 30, 1, 1);
  cachedScaleScene = {
    frame,
    box: { x: 36, y: 25, width: 48, height: 34 },
  };
  return cachedScaleScene;
}

/**
 * Computes a genuine RGB ZNCC similarity heat map across candidate positions
 * for a card positioned at normalized progress `progress01`.
 */
export function computeGuideZnccHeatmap(progress01: number): HeatmapResult {
  const clamped = Math.max(0, Math.min(1, progress01));
  // Align card top-left to the 2 px heatmap grid so the sampled peak always lands cleanly on 1.00.
  const cardCenterX = 24 + Math.round(clamped * 36) * 2;
  const cardCenterY = 34;
  const frame = makeGuideSceneFrame(HM_W, HM_H);
  drawGuideCard(frame, cardCenterX, cardCenterY, HM_CARD_W, HM_CARD_H, 1, 1);

  const tpl = getGuideTemplate();
  const maxTopLeftX = HM_W - tpl.width;
  const maxTopLeftY = HM_H - tpl.height;
  const cols = Math.floor(maxTopLeftX / HM_STEP) + 1;
  const rows = Math.floor(maxTopLeftY / HM_STEP) + 1;

  const scores: number[] = [];
  let peakCol = 0;
  let peakRow = 0;
  let peakScore = -2;

  for (let row = 0; row < rows; row += 1) {
    const ty = row * HM_STEP;
    for (let col = 0; col < cols; col += 1) {
      const tx = col * HM_STEP;
      const evalResult = computeZnccAt(frame, tpl, tx, ty);
      scores.push(evalResult.score);
      if (evalResult.score > peakScore) {
        peakScore = evalResult.score;
        peakCol = col;
        peakRow = row;
      }
    }
  }

  return {
    cols,
    rows,
    scores,
    peakCol,
    peakRow,
    peakScore,
    cardCenterX,
    cardCenterY,
    sceneWidth: HM_W,
    sceneHeight: HM_H,
    cardWidth: HM_CARD_W,
    cardHeight: HM_CARD_H,
  };
}

export interface SubPixelDemoResult {
  readonly trueOffset: number;
  readonly sMinus: number;
  readonly sZero: number;
  readonly sPlus: number;
  readonly estimatedOffset: number;
  readonly errorPx: number;
}

/**
 * Evaluates three real ZNCC scores at (-1, 0, +1) around a sub-pixel shifted card
 * and recovers the fractional position using `parabolicOffset`.
 */
export function computeSubPixelDemo(trueOffsetPx: number): SubPixelDemoResult {
  const offset = Math.max(-0.48, Math.min(0.48, trueOffsetPx));
  const tpl = getGuideTemplate();
  const frame = makeGuideSceneFrame(HM_W, HM_H);
  const centerX = 60 + offset;
  drawGuideCard(frame, centerX, 34, HM_CARD_W, HM_CARD_H, 1, 1);

  const baseTopLeftX = 60 - tpl.width / 2;
  const baseTopLeftY = 34 - tpl.height / 2;
  const sMinus = computeZnccAt(frame, tpl, baseTopLeftX - 1, baseTopLeftY).score;
  const sZero = computeZnccAt(frame, tpl, baseTopLeftX, baseTopLeftY).score;
  const sPlus = computeZnccAt(frame, tpl, baseTopLeftX + 1, baseTopLeftY).score;
  const estimatedOffset = parabolicOffset(sMinus, sZero, sPlus);

  return {
    trueOffset: offset,
    sMinus,
    sZero,
    sPlus,
    estimatedOffset,
    errorPx: Math.abs(estimatedOffset - offset),
  };
}

export interface ScaleCandidateBar {
  readonly scale: number;
  readonly score: number;
  readonly isWinner: boolean;
}

export const GUIDE_SCALE_CANDIDATES: readonly number[] = [
  0.5, 0.65, 0.8, 0.9, 1.0, 1.15, 1.3, 1.5,
];

/**
 * Scores real resized reference templates (`resizeTemplateBilinear` + `computeZnccAt`)
 * against a synthetic card rendered at `targetScale`.
 */
export function computeScaleSweepDemo(targetScale: number): {
  readonly targetScale: number;
  readonly winnerScale: number;
  readonly bars: readonly ScaleCandidateBar[];
} {
  const safeScale = Math.max(0.5, Math.min(1.5, targetScale));
  const { frame: refFrame, box: refBox } = getScaleReference();
  const targetFrame = makeGuideSceneFrame(refFrame.width, refFrame.height);
  drawGuideCard(targetFrame, 60, 42, 44, 30, safeScale, 1);

  const rawScores = GUIDE_SCALE_CANDIDATES.map((candidateScale) => {
    const tpl = resizeTemplateBilinear(refFrame, refBox, candidateScale, null);
    const tlX = Math.round(60 - tpl.width / 2);
    const tlY = Math.round(42 - tpl.height / 2);
    const score = computeZnccAt(targetFrame, tpl, tlX, tlY).score;
    return { scale: candidateScale, score: Math.max(0, score) };
  });

  let bestIdx = 0;
  for (let i = 1; i < rawScores.length; i += 1) {
    if (rawScores[i]!.score > rawScores[bestIdx]!.score) {
      bestIdx = i;
    }
  }

  return {
    targetScale: safeScale,
    winnerScale: rawScores[bestIdx]!.scale,
    bars: rawScores.map((item, idx) => ({
      ...item,
      isWinner: idx === bestIdx,
    })),
  };
}

export interface OpacityBlendDemoResult {
  readonly trueAlpha: number;
  readonly measuredAlpha: number | null;
  readonly errorPct: number;
  readonly observedRgb: readonly [number, number, number];
}

const OP_BG: readonly [number, number, number] = [226, 230, 236];
const OP_FG: readonly [number, number, number] = [27, 90, 138];

/**
 * Generates mini element, background, and alpha-blended frames and measures
 * opacity back through the real least-squares Huber IRLS estimator.
 */
export function computeOpacityBlendDemo(alpha01: number): OpacityBlendDemoResult {
  const trueAlpha = Math.max(0, Math.min(1, alpha01));
  const w = 32;
  const h = 32;
  const makePatch = (rgb: readonly [number, number, number]): RgbFrame => {
    const data = new Uint8Array(w * h * 3);
    for (let i = 0; i < w * h; i += 1) {
      data[i * 3] = rgb[0];
      data[i * 3 + 1] = rgb[1];
      data[i * 3 + 2] = rgb[2];
    }
    return { width: w, height: h, data };
  };

  const obsRgb: [number, number, number] = [
    Math.round(trueAlpha * OP_FG[0] + (1 - trueAlpha) * OP_BG[0]),
    Math.round(trueAlpha * OP_FG[1] + (1 - trueAlpha) * OP_BG[1]),
    Math.round(trueAlpha * OP_FG[2] + (1 - trueAlpha) * OP_BG[2]),
  ];

  const empty = makePatch(OP_BG);
  const ref = makePatch(OP_FG);
  const obs = makePatch(obsRgb);
  const measuredAlpha = measureOpacityAt(obs, empty, ref, { x: 4, y: 4, width: 24, height: 24 }, 16, 16, 1, null);

  return {
    trueAlpha,
    measuredAlpha,
    errorPct: measuredAlpha === null ? 0 : Math.abs(measuredAlpha - trueAlpha) * 100,
    observedRgb: obsRgb,
  };
}

export interface ProgressSamplePoint {
  readonly index: number;
  readonly timestampSec: number;
  readonly rawValue: number;
  readonly progress: number;
}

export function buildSampleProgressSeries(): readonly ProgressSamplePoint[] {
  const startX = 140;
  const endX = 450;
  const count = 28;
  const totalSec = 1.4;
  return Array.from({ length: count }, (_, i) => {
    const t = (i / (count - 1)) * totalSec;
    const localT = t - 0.16;
    const p = localT <= 0 ? 0 : evaluateSpring(localT, 300, 14, 1, 0);
    return {
      index: i,
      timestampSec: t,
      rawValue: startX + p * (endX - startX),
      progress: p,
    };
  });
}

export interface PlaygroundSample {
  readonly u: number;
  readonly p: number;
}

export function sampleInteractiveSpring(
  stiffness: number,
  damping: number,
  sampleCount = 80,
): { readonly points: readonly PlaygroundSample[]; readonly zeta: number } {
  const safeK = Math.max(60, Math.min(600, stiffness));
  const safeC = Math.max(4, Math.min(50, damping));
  const points: PlaygroundSample[] = [];
  for (let i = 0; i <= sampleCount; i += 1) {
    const u = i / sampleCount;
    points.push({ u, p: evaluateSpring(u * 1.1, safeK, safeC, 1, 0) });
  }
  return { points, zeta: getDampingRatio(safeK, safeC, 1) };
}

export function sampleInteractiveBezier(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  sampleCount = 80,
): readonly PlaygroundSample[] {
  const points: PlaygroundSample[] = [];
  for (let i = 0; i <= sampleCount; i += 1) {
    const u = i / sampleCount;
    points.push({ u, p: evaluateCubicBezier(u, x1, y1, x2, y2) });
  }
  return points;
}

export interface GuideResidualPoint {
  readonly frameIndex: number;
  readonly timestampSec: number;
  readonly measuredProgress: number;
  readonly fittedProgress: number;
  readonly diffPct: number;
}

export function buildSampleResidualDemo(): {
  readonly points: readonly GuideResidualPoint[];
  readonly avgErrorPct: number;
  readonly worstErrorPct: number;
} {
  // Deterministic tiny synthetic measurement jitter illustrating how residuals look on a fit.
  const count = 24;
  const totalSec = 0.8;
  const points: GuideResidualPoint[] = [];
  let sumAbs = 0;
  let worstAbs = 0;
  for (let i = 0; i < count; i += 1) {
    const t = (i / (count - 1)) * totalSec;
    const u = Math.max(0, Math.min(1, (t - 0.1) / 0.55));
    const fitted = evaluateCubicBezier(u, 0.25, 0.1, 0.25, 1);
    const wave = Math.sin(i * 1.9 + 0.4) * 0.014 + (i === 11 ? 0.018 : i === 15 ? -0.012 : 0);
    const measured = fitted + wave;
    const diffPct = (measured - fitted) * 100;
    const absPct = Math.abs(diffPct);
    sumAbs += absPct;
    if (absPct > worstAbs) worstAbs = absPct;
    points.push({
      frameIndex: i,
      timestampSec: t,
      measuredProgress: measured,
      fittedProgress: fitted,
      diffPct,
    });
  }
  return {
    points,
    avgErrorPct: sumAbs / count,
    worstErrorPct: worstAbs,
  };
}

/** Ensures buildTemplateStats stays available for custom guide demos without unused import lint. */
export const createGuidePatchFromBytes = buildTemplateStats;
