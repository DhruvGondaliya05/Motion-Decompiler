import { evaluateCubicBezier, evaluateSpring, getDampingRatio } from '../lab/curves';
import type { TrackedPoint } from '../tracking/types';
import { huberLoss, multiStartNelderMead } from './nelderMead';
import { evaluateLinearStops, formatCssLinearEasing, simplifyToLinearStops } from './rdp';
import { prepareAxisSignal } from './signalPrep';
import type {
  AxisFitResult,
  AxisName,
  BezierFit,
  FitChoice,
  FitMotionOptions,
  FitResidual,
  LinearFit,
  MotionFitResult,
  PreparedAxis,
  RoundTripAxisFit,
  RoundTripSummary,
  SpringFit,
} from './types';

const HUBER_DELTA = 0.02;
const SPRING_SETTLE_THRESHOLD = 0.005;

export function estimateSpringSettleDurationSec(
  stiffness: number,
  damping: number,
  mass = 1,
  threshold = SPRING_SETTLE_THRESHOLD,
): number {
  const step = 0.002;
  const maxTime = 5.0;
  let lastUnsettled = 0.05;
  for (let t = step; t <= maxTime; t += step) {
    const p = evaluateSpring(t, stiffness, damping, mass, 0);
    if (Math.abs(p - 1) > threshold) {
      lastUnsettled = t;
    }
  }
  return Math.min(maxTime, Math.max(0.05, lastUnsettled + step));
}

function computeResiduals(
  prepared: PreparedAxis,
  evaluator: (timestamp: number) => number,
): {
  residuals: FitResidual[];
  avgErrorPct: number;
  rmsErrorPct: number;
  worstErrorPct: number;
  avgErrorPx: number;
  worstErrorPx: number;
  worstFrameIndex: number;
} {
  const absDist = Math.abs(prepared.distancePx);
  const residuals: FitResidual[] = [];
  let sumAbs = 0;
  let sumSq = 0;
  let worstAbs = 0;
  let worstFrameIndex = prepared.fitPoints[0]?.frameIndex ?? 0;

  for (const pt of prepared.fitPoints) {
    const fitted = evaluator(pt.timestamp);
    const diff = pt.progress - fitted;
    const absDiff = Math.abs(diff);
    residuals.push({
      frameIndex: pt.frameIndex,
      timestamp: pt.timestamp,
      measuredProgress: pt.progress,
      fittedProgress: fitted,
      diffProgress: diff,
      diffPx: diff * prepared.distancePx,
    });
    sumAbs += absDiff;
    sumSq += absDiff * absDiff;
    if (absDiff >= worstAbs) {
      worstAbs = absDiff;
      worstFrameIndex = pt.frameIndex;
    }
  }

  const count = Math.max(1, residuals.length);
  const avgAbs = sumAbs / count;
  const rmsAbs = Math.sqrt(sumSq / count);
  return {
    residuals,
    avgErrorPct: avgAbs * 100,
    rmsErrorPct: rmsAbs * 100,
    worstErrorPct: worstAbs * 100,
    avgErrorPx: avgAbs * absDist,
    worstErrorPx: worstAbs * absDist,
    worstFrameIndex,
  };
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function fitBezier(prepared: PreparedAxis): BezierFit {
  const points = prepared.fitPoints;
  const t0Guess = Math.max(points[0]!.timestamp, prepared.firstMoveSec - 0.015);
  const spanGuess = Math.max(0.08, prepared.activeSpanSec);
  const tMin = points[0]!.timestamp - 0.2;
  const tMax = points[points.length - 1]!.timestamp - 0.02;

  // Parameterize as (x1, y1, x2, y2, t0OffsetScaled, logDurationRatio) so all axes are O(1).
  const decode = (p: readonly number[]) => {
    const x1 = clamp(p[0]!, 0, 1);
    const y1 = clamp(p[1]!, -1, 2);
    const x2 = clamp(p[2]!, 0, 1);
    const y2 = clamp(p[3]!, -1, 2);
    const t0Sec = clamp(t0Guess + p[4]! * spanGuess, tMin, tMax);
    const durationSec = clamp(spanGuess * Math.exp(clamp(p[5]!, -2.5, 2.5)), 0.03, 10);
    return { x1, y1, x2, y2, t0Sec, durationSec };
  };

  const objective = (p: readonly number[]) => {
    const { x1, y1, x2, y2, t0Sec, durationSec } = decode(p);
    let penalty = 0;
    if (p[0]! < 0 || p[0]! > 1) penalty += 2 * Math.min(Math.abs(p[0]!), Math.abs(p[0]! - 1));
    if (p[2]! < 0 || p[2]! > 1) penalty += 2 * Math.min(Math.abs(p[2]!), Math.abs(p[2]! - 1));
    if (p[1]! < -1 || p[1]! > 2) penalty += 0.5 * Math.min(Math.abs(p[1]! + 1), Math.abs(p[1]! - 2));
    if (p[3]! < -1 || p[3]! > 2) penalty += 0.5 * Math.min(Math.abs(p[3]! + 1), Math.abs(p[3]! - 2));

    let loss = 0;
    for (const pt of points) {
      const u = (pt.timestamp - t0Sec) / durationSec;
      const pred = evaluateCubicBezier(u, x1, y1, x2, y2);
      loss += huberLoss(pt.progress - pred, HUBER_DELTA);
    }
    return loss / points.length + penalty;
  };

  const starts: readonly (readonly number[])[] = [
    [0.0, 0.0, 1.0, 1.0, 0.0, 0.0], // linear
    [0.25, 0.1, 0.25, 1.0, 0.0, 0.0], // CSS ease
    [0.42, 0.0, 0.58, 1.0, 0.0, 0.0], // ease-in-out
    [0.16, 1.0, 0.3, 1.0, 0.0, 0.0], // expo out
    [0.42, 0.0, 1.0, 1.0, 0.0, 0.0], // ease-in
    [0.0, 0.0, 0.58, 1.0, 0.0, 0.0], // ease-out
    [0.34, 1.56, 0.64, 1.0, 0.0, 0.0], // overshoot back
    [0.3, 1.3, 0.5, 1.0, -0.02, -0.25], // snappy overshoot
  ];
  const steps = [0.12, 0.2, 0.12, 0.2, 0.04, 0.12];

  const solved = multiStartNelderMead(objective, starts, steps, 900, 1e-11);
  let best = decode(solved.params);

  // If the measured data never genuinely overshoots or anticipates, prefer a monotonic
  // [0, 1] cubic-bezier unless an unconstrained overshoot meaningfully lowers the fit loss.
  if (prepared.overshootCount === 0 && prepared.peakProgress <= 1.01 && (best.y1 < 0 || best.y1 > 1 || best.y2 < 0 || best.y2 > 1)) {
    const decodeMono = (p: readonly number[]) => {
      const x1 = clamp(p[0]!, 0, 1);
      const y1 = clamp(p[1]!, 0, 1);
      const x2 = clamp(p[2]!, 0, 1);
      const y2 = clamp(p[3]!, 0, 1);
      const t0Sec = clamp(t0Guess + p[4]! * spanGuess, tMin, tMax);
      const durationSec = clamp(spanGuess * Math.exp(clamp(p[5]!, -2.5, 2.5)), 0.03, 10);
      return { x1, y1, x2, y2, t0Sec, durationSec };
    };
    const objMono = (p: readonly number[]) => {
      const { x1, y1, x2, y2, t0Sec, durationSec } = decodeMono(p);
      let penalty = 0;
      for (const k of [0, 1, 2, 3] as const) {
        if (p[k]! < 0 || p[k]! > 1) {
          penalty += 2 * Math.min(Math.abs(p[k]!), Math.abs(p[k]! - 1));
        }
      }
      let loss = 0;
      for (const pt of points) {
        const pred = evaluateCubicBezier((pt.timestamp - t0Sec) / durationSec, x1, y1, x2, y2);
        loss += huberLoss(pt.progress - pred, HUBER_DELTA);
      }
      return loss / points.length + penalty;
    };
    const monoStarts = starts.slice(0, 6);
    const monoSolved = multiStartNelderMead(objMono, monoStarts, steps, 900, 1e-11);
    if (monoSolved.loss <= solved.loss * 1.15) {
      best = decodeMono(monoSolved.params);
    }
  }
  const metrics = computeResiduals(prepared, (ts) =>
    evaluateCubicBezier((ts - best.t0Sec) / best.durationSec, best.x1, best.y1, best.x2, best.y2),
  );

  return {
    type: 'cubic-bezier',
    x1: best.x1,
    y1: best.y1,
    x2: best.x2,
    y2: best.y2,
    t0Sec: best.t0Sec,
    durationSec: best.durationSec,
    ...metrics,
  };
}

function fitSpring(prepared: PreparedAxis): SpringFit {
  const points = prepared.fitPoints;
  const t0Guess = Math.max(points[0]!.timestamp, prepared.firstMoveSec - 0.012);
  const tMin = points[0]!.timestamp - 0.2;
  const tMax = points[points.length - 1]!.timestamp - 0.02;

  // Optimize in (ln(omega0), ln(zeta), t0OffsetScaled) so all 3 parameters share O(1) scale.
  const decode = (p: readonly number[]) => {
    const omega0 = clamp(Math.exp(clamp(p[0]!, Math.log(1.5), Math.log(60))), 1.5, 60);
    const zeta = clamp(Math.exp(clamp(p[1]!, Math.log(0.05), Math.log(4))), 0.05, 4);
    const t0Sec = clamp(t0Guess + p[2]! * 0.15, tMin, tMax);
    const stiffness = omega0 * omega0;
    const damping = 2 * zeta * omega0;
    return { stiffness, damping, omega0, zeta, t0Sec };
  };

  const objective = (p: readonly number[]) => {
    const { stiffness, damping, t0Sec } = decode(p);
    let loss = 0;
    for (const pt of points) {
      const pred = evaluateSpring(pt.timestamp - t0Sec, stiffness, damping, 1, 0);
      loss += huberLoss(pt.progress - pred, HUBER_DELTA);
    }
    return loss / points.length;
  };

  const starts: number[][] = [
    [Math.log(17), Math.log(0.4), 0], // bouncy
    [Math.log(15), Math.log(1.0), 0], // critical
    [Math.log(12), Math.log(1.45), 0], // heavy overdamped
    [Math.log(22), Math.log(0.65), 0], // snappy gentle overshoot
    [Math.log(9), Math.log(0.9), 0], // slow smooth
    [Math.log(28), Math.log(0.25), 0], // very bouncy
  ];

  // Analytical starting guess from overshoot M (SPEC.md section 4.8).
  const overshootM = prepared.peakProgress - 1;
  if (
    overshootM > 0.005 &&
    overshootM < 0.99 &&
    prepared.peakTimeSec !== null &&
    prepared.peakTimeSec > t0Guess + 0.02
  ) {
    const lnM = Math.log(overshootM);
    const zetaGuess = -lnM / Math.sqrt(Math.PI * Math.PI + lnM * lnM);
    const omegaD = Math.PI / (prepared.peakTimeSec - t0Guess);
    const omega0Guess = omegaD / Math.sqrt(Math.max(0.05, 1 - zetaGuess * zetaGuess));
    if (Number.isFinite(omega0Guess) && omega0Guess >= 1.5 && omega0Guess <= 60) {
      starts.unshift([Math.log(omega0Guess), Math.log(clamp(zetaGuess, 0.05, 2)), 0]);
    }
  }

  const steps = [0.22, 0.25, 0.1];
  const solved = multiStartNelderMead(objective, starts, steps, 700, 1e-11);
  const best = decode(solved.params);
  const settleDurationSec = estimateSpringSettleDurationSec(best.stiffness, best.damping, 1);
  const metrics = computeResiduals(prepared, (ts) =>
    evaluateSpring(ts - best.t0Sec, best.stiffness, best.damping, 1, 0),
  );

  return {
    type: 'spring',
    stiffness: best.stiffness,
    damping: best.damping,
    mass: 1,
    t0Sec: best.t0Sec,
    settleDurationSec,
    dampingRatio: getDampingRatio(best.stiffness, best.damping, 1),
    ...metrics,
  };
}

function fitLinearFallback(prepared: PreparedAxis): LinearFit {
  const t0Sec = prepared.firstMoveSec;
  const durationSec = Math.max(0.05, prepared.settleSec - t0Sec);
  const samples = prepared.fitPoints.map((pt) => ({
    u: clamp((pt.timestamp - t0Sec) / durationSec, 0, 1),
    p: pt.progress,
  }));
  // Ensure monotone non-decreasing u before RDP.
  samples.sort((a, b) => a.u - b.u);
  const stops = simplifyToLinearStops(samples, 0.008);
  const cssEasing = formatCssLinearEasing(stops);
  const metrics = computeResiduals(prepared, (ts) =>
    evaluateLinearStops(stops, (ts - t0Sec) / durationSec),
  );

  return {
    type: 'linear',
    t0Sec,
    durationSec,
    stops,
    cssEasing,
    ...metrics,
  };
}

function chooseRecommendation(
  prepared: PreparedAxis,
  bezier: BezierFit,
  spring: SpringFit,
): { choice: FitChoice; reason: string } {
  // SPEC.md section 4.8:
  // If both errors exceed 2% of distance -> linear() simplified with RDP.
  if (bezier.rmsErrorPct > 2.0 && spring.rmsErrorPct > 2.0) {
    return {
      choice: 'linear',
      reason:
        'Both bezier and spring errors exceeded 2% of the travel distance, so CSS linear() captures the curve more faithfully.',
    };
  }

  // Recommend bezier if within 10% of spring error AND at most one overshoot without extra bounce.
  const bezierCloseEnough = bezier.rmsErrorPct <= spring.rmsErrorPct * 1.1;
  const singleOvershootOnly = prepared.overshootCount <= 1 && !prepared.hasSecondaryOscillation;
  if (bezierCloseEnough && singleOvershootOnly) {
    return {
      choice: 'bezier',
      reason:
        'Cubic-bezier matches the motion within 10% of the spring fit with at most one overshoot.',
    };
  }

  return {
    choice: 'spring',
    reason: singleOvershootOnly
      ? 'Spring fits the measured dots noticeably closer than cubic-bezier.'
      : 'Detected multiple bounce oscillations, which a damped spring models naturally.',
  };
}

function fitPreparedAxis(prepared: PreparedAxis): AxisFitResult {
  const bezier = fitBezier(prepared);
  const spring = fitSpring(prepared);
  const linear = fitLinearFallback(prepared);
  const { choice, reason } = chooseRecommendation(prepared, bezier, spring);

  return {
    axis: prepared.axis,
    prepared,
    bezier,
    spring,
    linear,
    recommendation: choice,
    recommendationReason: reason,
  };
}

export function fitSingleAxis(
  trackedPoints: readonly TrackedPoint[],
  axis: 'x' | 'y' | 'scale' | 'opacity',
): AxisFitResult {
  const prepared = prepareAxisSignal(trackedPoints, axis);
  return fitPreparedAxis(prepared);
}

/**
 * When an element fades in while scaling/moving, the first low-opacity frames are hidden so
 * the raw visible start value is already partway through the transition. Using the synced
 * opacity fit (which observes the full 0 -> 1 ramp), solve least-squares `v0` strictly over
 * the real measured visible frames. Never invents data points; accepts only when consistent.
 */
function maybeRecoverHiddenFadeStart(
  prepared: PreparedAxis,
  opacityAxis: AxisFitResult | null,
): PreparedAxis {
  if (!prepared.hasHiddenOpacityStart || !opacityAxis || prepared.fitPoints.length < 4) {
    return prepared;
  }

  const opChoice = opacityAxis.recommendation;
  const opT0 =
    opChoice === 'bezier'
      ? opacityAxis.bezier.t0Sec
      : opChoice === 'spring'
        ? opacityAxis.spring.t0Sec
        : opacityAxis.linear.t0Sec;
  const opDur =
    opChoice === 'bezier'
      ? opacityAxis.bezier.durationSec
      : opChoice === 'spring'
        ? opacityAxis.spring.settleDurationSec
        : opacityAxis.linear.durationSec;
  const firstVisibleTs = prepared.points[0]?.timestamp ?? 0;
  if (opT0 > firstVisibleTs + 0.025) {
    return prepared;
  }
  const opSettle = opacityAxis.prepared.settleSec;
  if (Math.abs(opSettle - prepared.settleSec) > Math.max(0.08, 0.25 * opDur)) {
    return prepared;
  }

  const v1 = prepared.endValue;
  let num = 0;
  let den = 0;
  let sampleCount = 0;
  for (const pt of prepared.fitPoints) {
    const p = evaluateChoiceAt(opacityAxis, opChoice, pt.timestamp);
    if (p >= 0.98) continue;
    const oneMinusP = 1 - p;
    num += (v1 - pt.value) * oneMinusP;
    den += oneMinusP * oneMinusP;
    sampleCount += 1;
  }
  if (sampleCount < 3 || den < 1e-4) {
    return prepared;
  }

  const v0 = v1 - num / den;
  const newDist = v1 - v0;
  if (
    !Number.isFinite(v0) ||
    Math.sign(newDist) !== Math.sign(prepared.distancePx) ||
    Math.abs(newDist) <= Math.abs(prepared.distancePx)
  ) {
    return prepared;
  }

  let sqErr = 0;
  for (const pt of prepared.fitPoints) {
    const p = evaluateChoiceAt(opacityAxis, opChoice, pt.timestamp);
    const predVal = v0 + p * newDist;
    const err = (pt.value - predVal) / newDist;
    sqErr += err * err;
  }
  const rmsErrPct = Math.sqrt(sqErr / prepared.fitPoints.length) * 100;
  if (rmsErrPct > 2.5) {
    return prepared;
  }

  const updatedPoints = prepared.points.map((pt) => ({
    ...pt,
    progress: (pt.value - v0) / newDist,
  }));
  const updatedFitPoints = prepared.fitPoints.map((pt) => ({
    ...pt,
    progress: (pt.value - v0) / newDist,
  }));
  const firstMoveSec = Math.min(prepared.firstMoveSec, opT0, prepared.hiddenOpacityStartSec ?? opT0);
  const activeSpanSec = Math.max(0.05, prepared.settleSec - firstMoveSec);

  return {
    ...prepared,
    startValue: v0,
    distancePx: newDist,
    firstMoveSec,
    activeSpanSec,
    points: updatedPoints,
    fitPoints: updatedFitPoints,
  };
}

function getLegWindow(axisFit: AxisFitResult, choice: FitChoice): { t0Sec: number; durationSec: number } {
  if (choice === 'bezier') {
    return { t0Sec: axisFit.bezier.t0Sec, durationSec: axisFit.bezier.durationSec };
  }
  if (choice === 'spring') {
    return { t0Sec: axisFit.spring.t0Sec, durationSec: axisFit.spring.settleDurationSec };
  }
  return { t0Sec: axisFit.linear.t0Sec, durationSec: axisFit.linear.durationSec };
}

function evaluateSingleLegAt(axisFit: AxisFitResult, choice: FitChoice, timestamp: number): number {
  switch (choice) {
    case 'bezier':
      return evaluateCubicBezier(
        (timestamp - axisFit.bezier.t0Sec) / axisFit.bezier.durationSec,
        axisFit.bezier.x1,
        axisFit.bezier.y1,
        axisFit.bezier.x2,
        axisFit.bezier.y2,
      );
    case 'spring':
      return evaluateSpring(
        timestamp - axisFit.spring.t0Sec,
        axisFit.spring.stiffness,
        axisFit.spring.damping,
        1,
        0,
      );
    case 'linear':
      return evaluateLinearStops(
        axisFit.linear.stops,
        (timestamp - axisFit.linear.t0Sec) / axisFit.linear.durationSec,
      );
  }
}

function evaluateChoiceAt(axisFit: AxisFitResult, choice: FitChoice, timestamp: number): number {
  const rt = axisFit.roundTrip;
  if (!rt) {
    return evaluateSingleLegAt(axisFit, choice, timestamp);
  }
  const baseStart = rt.outbound.prepared.startValue;
  const baseSpan = rt.outbound.prepared.distancePx;
  if (Math.abs(baseSpan) < 1e-6) {
    return 0;
  }
  if (timestamp <= rt.splitTimestampSec) {
    return evaluateSingleLegAt(rt.outbound, choice, timestamp);
  }
  const retP = evaluateSingleLegAt(rt.returnLeg, choice, timestamp);
  const retVal = rt.returnLeg.prepared.startValue + retP * rt.returnLeg.prepared.distancePx;
  return (retVal - baseStart) / baseSpan;
}

export function evaluateAxisFit(
  axisFit: AxisFitResult,
  choice: FitChoice,
  timestamp: number,
): number {
  return evaluateChoiceAt(axisFit, choice, timestamp);
}

function getUsableAxisPoints(
  trackedPoints: readonly TrackedPoint[],
  axis: AxisName,
): { point: TrackedPoint; value: number }[] {
  return trackedPoints
    .filter((pt) => {
      if (!Number.isFinite(pt.timestamp) || pt.status === 'low-confidence') return false;
      if (axis === 'opacity') return pt.opacity !== null && Number.isFinite(pt.opacity);
      return pt.status !== 'low-opacity';
    })
    .slice()
    .sort((a, b) => a.timestamp - b.timestamp)
    .map((pt) => ({
      point: pt,
      value:
        axis === 'x'
          ? pt.x
          : axis === 'y'
            ? pt.y
            : axis === 'scale'
              ? pt.scale
              : pt.opacity ?? 0,
    }));
}

function assessUnreliableReason(
  trackedPoints: readonly TrackedPoint[],
  preps: readonly PreparedAxis[],
  options?: FitMotionOptions,
): string | null {
  if (trackedPoints.length < 4) return null;
  if (preps.some((p) => p.endNotVisible || p.startNotVisible)) return null;

  const invisibleSet = new Set(
    options?.emptyFrameIndex === null || options?.emptyFrameIndex === undefined
      ? (options?.invisibleCandidateFrameIndices ?? [])
      : [],
  );
  const nonInvisibleLowConf = trackedPoints.filter(
    (p) => p.status === 'low-confidence' && !invisibleSet.has(p.frameIndex),
  );
  const lowConfRatio = nonInvisibleLowConf.length / Math.max(1, trackedPoints.length);
  if (nonInvisibleLowConf.length < 4 || lowConfRatio < 0.2) {
    return null;
  }

  const getExcursion = (axis: AxisName): number => {
    const items = getUsableAxisPoints(trackedPoints, axis);
    if (items.length < 2) return 0;
    let minV = items[0]!.value;
    let maxV = items[0]!.value;
    for (const item of items) {
      if (item.value < minV) minV = item.value;
      if (item.value > maxV) maxV = item.value;
    }
    return maxV - minV;
  };

  const posExcursion = Math.hypot(getExcursion('x'), getExcursion('y'));
  const scaleExcursion = getExcursion('scale');
  const opacityExcursion = getExcursion('opacity');
  const refSpan = options?.refBox ? Math.max(options.refBox.width, options.refBox.height) : 100;
  const minTravelPx = Math.max(24, refSpan * 0.25);

  const isTinyTravel =
    posExcursion < minTravelPx && scaleExcursion < 0.08 && opacityExcursion < 0.15;
  if (!isTinyTravel) {
    return null;
  }

  const pct = Math.round(lowConfRatio * 100);
  const scaleHint = options?.trackScale
    ? ' Redraw a tighter box around a sharp edge, or check if the item rotates or changes shape.'
    : ' If the element resizes, turn on “Track scale (0.2×–3×)” under Optional and track again. If it rotates or changes shape, version 1 does not support that yet.';

  return `Tracking lost the element on ${nonInvisibleLowConf.length} of ${trackedPoints.length} frames (${pct}%) and the remaining measured shift is only ${posExcursion.toFixed(1)} px — too small and unreliable to export.${scaleHint}`;
}

function findRoundTripSplit(
  trackedPoints: readonly TrackedPoint[],
  prep: PreparedAxis,
): {
  turningFrameIndex: number;
  turningTimestampSec: number;
  splitTimestampSec: number;
} | null {
  const items = getUsableAxisPoints(trackedPoints, prep.axis);
  if (items.length < 6) return null;

  let turnIdx = 0;
  let maxDelta = -1;
  let minVal = items[0]!.value;
  let maxVal = items[0]!.value;
  for (let i = 0; i < items.length; i += 1) {
    const v = items[i]!.value;
    if (v < minVal) minVal = v;
    if (v > maxVal) maxVal = v;
    const d = Math.abs(v - prep.startValue);
    if (d > maxDelta) {
      maxDelta = d;
      turnIdx = i;
    }
  }

  const excursion = maxVal - minVal;
  const turnVal = items[turnIdx]!.value;
  const plateauTol = Math.max(prep.noiseStdDev * 4, excursion * 0.025);
  let startP = turnIdx;
  while (startP > 0 && Math.abs(items[startP - 1]!.value - turnVal) <= plateauTol) {
    startP -= 1;
  }
  let endP = turnIdx;
  while (endP < items.length - 1 && Math.abs(items[endP + 1]!.value - turnVal) <= plateauTol) {
    endP += 1;
  }
  const midIdx = Math.max(2, Math.min(items.length - 3, Math.floor((startP + endP) / 2)));

  return {
    turningFrameIndex: items[turnIdx]!.point.frameIndex,
    turningTimestampSec: items[turnIdx]!.point.timestamp,
    splitTimestampSec: items[midIdx]!.point.timestamp,
  };
}

function fitRoundTripAxis(
  trackedPoints: readonly TrackedPoint[],
  axis: AxisName,
  split: {
    turningFrameIndex: number;
    turningTimestampSec: number;
    splitTimestampSec: number;
  },
): AxisFitResult | null {
  const allSorted = trackedPoints
    .filter((pt) => Number.isFinite(pt.timestamp))
    .slice()
    .sort((a, b) => a.timestamp - b.timestamp);
  const leg1Points = allSorted.filter((pt) => pt.timestamp <= split.splitTimestampSec + 1e-6);
  const leg2Points = allSorted.filter((pt) => pt.timestamp >= split.splitTimestampSec - 1e-6);
  if (leg1Points.length < 3 || leg2Points.length < 3) return null;

  const prep1 = prepareAxisSignal(leg1Points, axis);
  const prep2 = prepareAxisSignal(leg2Points, axis);
  if (!prep1.hasMotion && !prep2.hasMotion) return null;
  if (!prep1.hasMotion || !prep2.hasMotion) return null;

  const outbound = fitPreparedAxis(prep1);
  const returnLeg = fitPreparedAxis(prep2);

  const outWin = getLegWindow(outbound, outbound.recommendation);
  const retWin = getLegWindow(returnLeg, returnLeg.recommendation);
  const rawHold = retWin.t0Sec - (outWin.t0Sec + outWin.durationSec);
  const holdDurationSec = rawHold > 0.025 ? rawHold : 0;

  const roundTrip: RoundTripAxisFit = {
    outbound,
    returnLeg,
    splitTimestampSec: split.splitTimestampSec,
    turningFrameIndex: split.turningFrameIndex,
    holdDurationSec,
  };

  const fullUsable = getUsableAxisPoints(trackedPoints, axis);
  const baseStart = outbound.prepared.startValue;
  const baseSpan = outbound.prepared.distancePx;
  const fullPoints = fullUsable.map(({ point, value }) => ({
    frameIndex: point.frameIndex,
    timestamp: point.timestamp,
    value,
    progress: Math.abs(baseSpan) > 1e-6 ? (value - baseStart) / baseSpan : 0,
    isRepeatDropped: false,
  }));

  const fullPrepared: PreparedAxis = {
    ...outbound.prepared,
    isRoundTrip: true,
    hasMotion: true,
    points: fullPoints,
    fitPoints: fullPoints,
    settleSec: returnLeg.prepared.settleSec,
    activeSpanSec: Math.max(0.05, returnLeg.prepared.settleSec - outbound.prepared.firstMoveSec),
  };

  const evalRT = (choice: FitChoice, ts: number): number => {
    if (Math.abs(baseSpan) < 1e-6) return 0;
    if (ts <= split.splitTimestampSec) {
      return evaluateSingleLegAt(outbound, choice, ts);
    }
    const retP = evaluateSingleLegAt(returnLeg, choice, ts);
    const retVal = returnLeg.prepared.startValue + retP * returnLeg.prepared.distancePx;
    return (retVal - baseStart) / baseSpan;
  };

  const bezStats = computeResiduals(fullPrepared, (ts) => evalRT('bezier', ts));
  const sprStats = computeResiduals(fullPrepared, (ts) => evalRT('spring', ts));
  const linStats = computeResiduals(fullPrepared, (ts) => evalRT('linear', ts));

  return {
    axis,
    prepared: fullPrepared,
    bezier: { ...outbound.bezier, ...bezStats },
    spring: { ...outbound.spring, ...sprStats },
    linear: { ...outbound.linear, ...linStats },
    recommendation: outbound.recommendation,
    recommendationReason:
      'Detected round-trip motion (A → B → A). Split at the turning point so both outbound and return legs export as multi-step keyframes.',
    roundTrip,
  };
}

/**
 * Fits tracked X, Y, scale, and opacity axes.
 * - Guards against fake small motion when many frames are low-confidence (rotation / scale off).
 * - Splits round-trip A → B → A motion at the turning point into multi-step keyframes.
 * - Checks whether diagonal motion shares one curve or needs two nested wrappers (SPEC.md section 4.9).
 */
export function fitTrackedMotion(
  trackedPoints: readonly TrackedPoint[],
  options?: FitMotionOptions,
): MotionFitResult {
  const prepX = prepareAxisSignal(trackedPoints, 'x');
  const prepY = prepareAxisSignal(trackedPoints, 'y');
  const prepScale = prepareAxisSignal(trackedPoints, 'scale');
  const prepOpacity = prepareAxisSignal(trackedPoints, 'opacity');
  const preps = [prepX, prepY, prepScale, prepOpacity];
  const notes: string[] = [];

  const unreliableReason = assessUnreliableReason(trackedPoints, preps, options);
  if (unreliableReason) {
    return {
      mode: 'unreliable',
      primary: null,
      xAxis: null,
      yAxis: null,
      scaleAxis: null,
      opacityAxis: null,
      combinedCurveDiffPct: null,
      isPartial: false,
      endNotVisible: false,
      startNotVisible: false,
      partialReason: null,
      roundTrip: null,
      unreliableReason,
      notes: [unreliableReason],
    };
  }

  const anyRoundTrip = preps.some((p) => p.isRoundTrip);
  const anyOneWayMotion = preps.some((p) => p.hasMotion);

  if (anyRoundTrip && !anyOneWayMotion) {
    const driverPrep = prepX.isRoundTrip
      ? prepX
      : prepY.isRoundTrip
        ? prepY
        : prepScale.isRoundTrip
          ? prepScale
          : prepOpacity;
    const split = findRoundTripSplit(trackedPoints, driverPrep);
    if (split) {
      const rtX = prepX.isRoundTrip ? fitRoundTripAxis(trackedPoints, 'x', split) : null;
      const rtY = prepY.isRoundTrip ? fitRoundTripAxis(trackedPoints, 'y', split) : null;
      const rtScale = prepScale.isRoundTrip ? fitRoundTripAxis(trackedPoints, 'scale', split) : null;
      const rtOpacity = prepOpacity.isRoundTrip
        ? fitRoundTripAxis(trackedPoints, 'opacity', split)
        : null;
      const primaryRT = rtX ?? rtY ?? rtScale ?? rtOpacity;
      if (primaryRT && primaryRT.roundTrip) {
        const outWin = getLegWindow(primaryRT.roundTrip.outbound, primaryRT.roundTrip.outbound.recommendation);
        const retWin = getLegWindow(primaryRT.roundTrip.returnLeg, primaryRT.roundTrip.returnLeg.recommendation);
        const summary: RoundTripSummary = {
          turningFrameIndex: split.turningFrameIndex,
          turningTimestampSec: split.turningTimestampSec,
          splitTimestampSec: split.splitTimestampSec,
          outboundT0Sec: outWin.t0Sec,
          outboundDurationSec: outWin.durationSec,
          holdDurationSec: primaryRT.roundTrip.holdDurationSec,
          returnT0Sec: retWin.t0Sec,
          returnDurationSec: retWin.durationSec,
          outboundRecommendation: primaryRT.roundTrip.outbound.recommendation,
          returnRecommendation: primaryRT.roundTrip.returnLeg.recommendation,
        };
        const holdNote =
          summary.holdDurationSec > 0.025
            ? `, holding ~${Math.round(summary.holdDurationSec * 1000)} ms`
            : '';
        notes.push(
          `Detected round-trip motion (A → B → A): split at frame ${split.turningFrameIndex + 1} (${Math.round(split.turningTimestampSec * 1000)} ms)${holdNote} and exported multi-step keyframes.`,
        );
        return {
          mode: 'round-trip',
          primary: primaryRT,
          xAxis: rtX,
          yAxis: rtY,
          scaleAxis: rtScale,
          opacityAxis: rtOpacity,
          combinedCurveDiffPct: null,
          isPartial: false,
          endNotVisible: false,
          startNotVisible: false,
          partialReason: null,
          roundTrip: summary,
          unreliableReason: null,
          notes,
        };
      }
    }
  }

  if (anyRoundTrip) {
    notes.push(
      'One axis returned close to its start point while another moved one-way. Inspect the curve graph closely.',
    );
  }

  if (!anyOneWayMotion) {
    return {
      mode: 'none',
      primary: null,
      xAxis: null,
      yAxis: null,
      scaleAxis: null,
      opacityAxis: null,
      combinedCurveDiffPct: null,
      isPartial: false,
      endNotVisible: false,
      startNotVisible: false,
      partialReason: null,
      roundTrip: null,
      unreliableReason: null,
      notes: [
        ...notes,
        'No movement, scale, or opacity change beyond tracking noise was detected.',
      ],
    };
  }

  // Fit opacity first so visible frames of fade-in scale/position can recover hidden launch start.
  const opacityAxis = prepOpacity.hasMotion ? fitPreparedAxis(prepOpacity) : null;
  const xAxis = prepX.hasMotion
    ? fitPreparedAxis(maybeRecoverHiddenFadeStart(prepX, opacityAxis))
    : null;
  const yAxis = prepY.hasMotion
    ? fitPreparedAxis(maybeRecoverHiddenFadeStart(prepY, opacityAxis))
    : null;
  const scaleAxis = prepScale.hasMotion
    ? fitPreparedAxis(maybeRecoverHiddenFadeStart(prepScale, opacityAxis))
    : null;

  if (xAxis && xAxis.prepared.droppedRepeatCount > 0) {
    notes.push(
      `Dropped ${xAxis.prepared.droppedRepeatCount} repeated frame(s) during fast X motion (kept first timestamp).`,
    );
  }
  if (yAxis && yAxis.prepared.droppedRepeatCount > 0) {
    notes.push(
      `Dropped ${yAxis.prepared.droppedRepeatCount} repeated frame(s) during fast Y motion (kept first timestamp).`,
    );
  }

  let mode: MotionFitResult['mode'] = 'single';
  let combinedCurveDiffPct: number | null = null;

  if (xAxis && yAxis) {
    let maxDiff = 0;
    for (const pt of yAxis.prepared.fitPoints) {
      const pFromX = evaluateChoiceAt(xAxis, xAxis.recommendation, pt.timestamp);
      const diff = Math.abs(pt.progress - pFromX);
      if (diff > maxDiff) maxDiff = diff;
    }
    combinedCurveDiffPct = maxDiff * 100;
    if (combinedCurveDiffPct > 2.0) {
      mode = 'separate-xy';
      notes.push(
        `X and Y follow different timing curves (${combinedCurveDiffPct.toFixed(1)}% max difference), so CSS export uses two nested wrappers.`,
      );
    }
  }

  const activeAxes = [xAxis, yAxis, scaleAxis, opacityAxis].filter(
    (item): item is AxisFitResult => item !== null,
  );
  const endNotVisibleAxis = activeAxes.find((a) => a.prepared.endNotVisible) ?? null;
  const startNotVisibleAxis = activeAxes.find((a) => a.prepared.startNotVisible) ?? null;
  const endNotVisible = endNotVisibleAxis !== null;
  const startNotVisible = startNotVisibleAxis !== null;
  const isPartial = endNotVisible || startNotVisible;

  let partialReason: string | null = null;
  if (endNotVisibleAxis && startNotVisibleAxis) {
    const startF = (startNotVisibleAxis.prepared.firstVisibleFrameIndex ?? 0) + 1;
    const endF = (endNotVisibleAxis.prepared.lastVisibleFrameIndex ?? 0) + 1;
    partialReason = `The start and end of this motion aren't visible (item tracked only from frame ${startF} to frame ${endF} while still moving). Code below is a partial estimate covering visible frames only.`;
    notes.push(partialReason);
  } else if (endNotVisibleAxis) {
    const endF = (endNotVisibleAxis.prepared.lastVisibleFrameIndex ?? 0) + 1;
    const endMs = ((endNotVisibleAxis.prepared.lastVisibleTimestampSec ?? 0) * 1000).toFixed(0);
    partialReason = `The end of this motion isn't visible — the element was lost while still moving after frame ${endF} (${endMs} ms). Distance and duration below are a partial estimate covering visible frames only.`;
    notes.push(partialReason);
  } else if (startNotVisibleAxis) {
    const startF = (startNotVisibleAxis.prepared.firstVisibleFrameIndex ?? 0) + 1;
    const startMs = ((startNotVisibleAxis.prepared.firstVisibleTimestampSec ?? 0) * 1000).toFixed(0);
    partialReason = `The start of this motion isn't visible — the element first appeared while already moving at frame ${startF} (${startMs} ms). Code below is a partial estimate covering visible frames only.`;
    notes.push(partialReason);
  }

  const primary: AxisFitResult =
    xAxis && yAxis
      ? Math.abs(xAxis.prepared.distancePx) >= Math.abs(yAxis.prepared.distancePx)
        ? xAxis
        : yAxis
      : xAxis ??
        yAxis ??
        (scaleAxis &&
        opacityAxis &&
        scaleAxis.prepared.hasHiddenOpacityStart &&
        opacityAxis.bezier.rmsErrorPct < scaleAxis.bezier.rmsErrorPct
          ? opacityAxis
          : scaleAxis ?? opacityAxis!);

  return {
    mode,
    primary,
    xAxis,
    yAxis,
    scaleAxis,
    opacityAxis,
    combinedCurveDiffPct,
    isPartial,
    endNotVisible,
    startNotVisible,
    partialReason,
    roundTrip: null,
    unreliableReason: null,
    notes,
  };
}
