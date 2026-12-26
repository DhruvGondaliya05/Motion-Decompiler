import { evaluateCurveAtTime } from '../lab/curves';
import type { GroundTruthManifest } from '../lab/types';
import { estimateSpringSettleDurationSec, evaluateAxisFit } from './fit';
import type { AxisFitResult, FitBenchmarkSummary, FitChoice } from './types';

export const CURVE_TARGET_PCT = 2.0;
export const SPRING_PARAM_TARGET_PCT = 10.0;

/**
 * Compares a fitted curve honestly against a Test Lab GroundTruthManifest.
 * Never loosens targets or hides parameter misses.
 */
export function computeFitBenchmark(
  axisFit: AxisFitResult,
  choice: FitChoice,
  manifest: GroundTruthManifest,
  medianFrameGapMs: number | null,
): FitBenchmarkSummary {
  const trueDurationSec =
    manifest.curve.type === 'spring'
      ? estimateSpringSettleDurationSec(manifest.curve.stiffness, manifest.curve.damping, 1)
      : manifest.activeDurationSec;

  const fittedDurationSec =
    choice === 'bezier'
      ? axisFit.bezier.durationSec
      : choice === 'spring'
        ? axisFit.spring.settleDurationSec
        : axisFit.linear.durationSec;

  const sampleStart = manifest.t0Sec;
  const sampleEnd = manifest.t0Sec + Math.max(trueDurationSec, fittedDurationSec);
  const sampleCount = 200;
  let sumErr = 0;
  let worstErr = 0;

  for (let i = 0; i <= sampleCount; i += 1) {
    const t = sampleStart + (i / sampleCount) * (sampleEnd - sampleStart);
    const trueP = evaluateCurveAtTime(
      manifest.curve,
      t,
      manifest.t0Sec,
      manifest.activeDurationSec,
    );
    const fitP = evaluateAxisFit(axisFit, choice, t);
    const err = Math.abs(trueP - fitP);
    sumErr += err;
    if (err > worstErr) worstErr = err;
  }

  const avgCurveErrorPct = (sumErr / (sampleCount + 1)) * 100;
  const worstCurveErrorPct = worstErr * 100;
  const durationErrorMs = Math.abs(fittedDurationSec - trueDurationSec) * 1000;
  const frameMs = medianFrameGapMs && medianFrameGapMs > 0 ? medianFrameGapMs : 1000 / manifest.targetFps;
  const durationErrorFrames = durationErrorMs / frameMs;

  let stiffnessErrorPct: number | null = null;
  let dampingErrorPct: number | null = null;
  let passedSpringTarget: boolean | null = null;

  if (manifest.curve.type === 'spring') {
    stiffnessErrorPct =
      (Math.abs(axisFit.spring.stiffness - manifest.curve.stiffness) / manifest.curve.stiffness) *
      100;
    dampingErrorPct =
      (Math.abs(axisFit.spring.damping - manifest.curve.damping) / manifest.curve.damping) * 100;
    passedSpringTarget =
      stiffnessErrorPct <= SPRING_PARAM_TARGET_PCT && dampingErrorPct <= SPRING_PARAM_TARGET_PCT;
  }

  return {
    avgCurveErrorPct,
    worstCurveErrorPct,
    passedCurveTarget: worstCurveErrorPct <= CURVE_TARGET_PCT,
    durationErrorMs,
    durationErrorFrames,
    passedDurationTarget: durationErrorFrames <= 1.0,
    stiffnessErrorPct,
    dampingErrorPct,
    passedSpringTarget,
  };
}
