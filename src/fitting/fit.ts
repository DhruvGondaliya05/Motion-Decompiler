import { evaluateCubicBezier, evaluateSpring, getDampingRatio } from '../lab/curves';
import type { TrackedPoint } from '../tracking/types';
import { huberLoss, multiStartNelderMead } from './nelderMead';
import { evaluateLinearStops, formatCssLinearEasing, simplifyToLinearStops } from './rdp';
import { prepareAxisSignal } from './signalPrep';
import type {
  AxisFitResult,
  BezierFit,
  FitChoice,
  FitResidual,
  LinearFit,
  MotionFitResult,
  PreparedAxis,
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

function evaluateChoiceAt(axisFit: AxisFitResult, choice: FitChoice, timestamp: number): number {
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

export function evaluateAxisFit(
  axisFit: AxisFitResult,
  choice: FitChoice,
  timestamp: number,
): number {
  return evaluateChoiceAt(axisFit, choice, timestamp);
}

/**
 * Fits tracked X and Y axes and checks whether diagonal motion shares one curve
 * or needs two separate nested wrappers (SPEC.md section 4.9).
 */
export function fitTrackedMotion(trackedPoints: readonly TrackedPoint[]): MotionFitResult {
  const prepX = prepareAxisSignal(trackedPoints, 'x');
  const prepY = prepareAxisSignal(trackedPoints, 'y');
  const prepScale = prepareAxisSignal(trackedPoints, 'scale');
  const prepOpacity = prepareAxisSignal(trackedPoints, 'opacity');
  const notes: string[] = [];

  if (prepX.isRoundTrip || prepY.isRoundTrip) {
    notes.push(
      'This element returns close to where it started (loop or shake). Version 1 expects a one-way transition from A to B.',
    );
  }

  const anyMotion =
    prepX.hasMotion || prepY.hasMotion || prepScale.hasMotion || prepOpacity.hasMotion;

  if (!anyMotion) {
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
    notes,
  };
}
