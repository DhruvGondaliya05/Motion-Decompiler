import type { CurveSpec, ElementState, TestCaseDefinition } from './types';

const CRITICAL_ZETA_EPSILON = 1e-4;

function bezierAxis(s: number, p1: number, p2: number): number {
  const inv = 1 - s;
  return 3 * inv * inv * s * p1 + 3 * inv * s * s * p2 + s * s * s;
}

function bezierAxisDerivative(s: number, p1: number, p2: number): number {
  const inv = 1 - s;
  return 3 * inv * inv * p1 + 6 * inv * s * (p2 - p1) + 3 * s * s * (1 - p2);
}

/**
 * Evaluates CSS cubic-bezier(x1, y1, x2, y2) at normalized time u.
 * Handles x1/x2 at 0 or 1 safely using Newton-Raphson with bisection fallback.
 */
export function evaluateCubicBezier(
  u: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
): number {
  if (u <= 0) return 0;
  if (u >= 1) return 1;

  const cx1 = Math.min(1, Math.max(0, x1));
  const cx2 = Math.min(1, Math.max(0, x2));

  let lo = 0;
  let hi = 1;
  let s = u;

  for (let i = 0; i < 12; i += 1) {
    const x = bezierAxis(s, cx1, cx2);
    const err = x - u;
    if (Math.abs(err) < 1e-7) {
      break;
    }
    if (err < 0) {
      lo = s;
    } else {
      hi = s;
    }

    const slope = bezierAxisDerivative(s, cx1, cx2);
    const newton = Math.abs(slope) > 1e-6 ? s - err / slope : Number.NaN;
    if (Number.isFinite(newton) && newton > lo && newton < hi) {
      s = newton;
    } else {
      s = (lo + hi) * 0.5;
    }
  }

  return bezierAxis(s, y1, y2);
}

/**
 * Exact damped harmonic oscillator progress (0 -> 1) with mass fixed at 1.
 * Matches SPEC.md section 4.8.
 */
export function evaluateSpring(
  tSec: number,
  stiffness: number,
  damping: number,
  mass = 1,
  initialVelocity = 0,
): number {
  if (tSec <= 0) return 0;
  if (stiffness <= 0 || mass <= 0) return 0;

  const omega0 = Math.sqrt(stiffness / mass);
  const zeta = damping / (2 * Math.sqrt(stiffness * mass));

  if (Math.abs(zeta - 1) < CRITICAL_ZETA_EPSILON) {
    return 1 - (1 + (omega0 - initialVelocity) * tSec) * Math.exp(-omega0 * tSec);
  }

  if (zeta < 1) {
    const omegaD = omega0 * Math.sqrt(1 - zeta * zeta);
    const decay = Math.exp(-zeta * omega0 * tSec);
    return (
      1 -
      decay *
        (Math.cos(omegaD * tSec) + ((zeta * omega0 - initialVelocity) / omegaD) * Math.sin(omegaD * tSec))
    );
  }

  const root = Math.sqrt(zeta * zeta - 1);
  const r1 = -omega0 * (zeta - root);
  const r2 = -omega0 * (zeta + root);
  const a = (-initialVelocity - r2) / (r1 - r2);
  const b = 1 - a;
  return 1 - (a * Math.exp(r1 * tSec) + b * Math.exp(r2 * tSec));
}

export function evaluateCurveAtTime(
  curve: CurveSpec,
  timeSec: number,
  t0Sec: number,
  activeDurationSec: number,
): number {
  const localT = timeSec - t0Sec;
  if (localT <= 0) return 0;

  switch (curve.type) {
    case 'linear':
      return activeDurationSec <= 0 ? 1 : Math.min(1, localT / activeDurationSec);
    case 'cubic-bezier':
      return activeDurationSec <= 0
        ? 1
        : evaluateCubicBezier(localT / activeDurationSec, curve.x1, curve.y1, curve.x2, curve.y2);
    case 'spring':
      return evaluateSpring(
        localT,
        curve.stiffness,
        curve.damping,
        curve.mass,
        curve.initialVelocity,
      );
  }
}

export function interpolateState(from: ElementState, to: ElementState, progress: number): ElementState {
  const rawOpacity = from.opacity + (to.opacity - from.opacity) * progress;
  const rawScale = from.scale + (to.scale - from.scale) * progress;
  return {
    x: from.x + (to.x - from.x) * progress,
    y: from.y + (to.y - from.y) * progress,
    scale: Math.max(0.05, rawScale),
    opacity: Math.min(1, Math.max(0, rawOpacity)),
  };
}

export function evaluateCaseAtTime(
  testCase: TestCaseDefinition,
  timeSec: number,
): { readonly progress: number; readonly state: ElementState } {
  const progress = evaluateCurveAtTime(
    testCase.curve,
    timeSec,
    testCase.leadInSec,
    testCase.activeDurationSec,
  );
  return {
    progress,
    state: interpolateState(testCase.from, testCase.to, progress),
  };
}

/** Deterministic Mulberry32 PRNG — same seed always gives the same sequence. */
export function createSeededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function getTotalDurationSec(testCase: TestCaseDefinition): number {
  return testCase.leadInSec + testCase.activeDurationSec + testCase.leadOutSec;
}

export function generateFrameTimestamps(
  totalDurationSec: number,
  targetFps: 30 | 60,
  timingMode: 'constant' | 'uneven',
  seed: number,
): number[] {
  const baseStepSec = 1 / targetFps;
  const timestamps: number[] = [];

  if (timingMode === 'constant') {
    const count = Math.max(2, Math.floor(totalDurationSec * targetFps) + 1);
    for (let i = 0; i < count; i += 1) {
      timestamps.push(Number((i * baseStepSec).toFixed(6)));
    }
    return timestamps;
  }

  const rand = createSeededRandom(seed);
  let t = 0;
  let frame = 0;
  while (t <= totalDurationSec + 1e-6) {
    timestamps.push(Number(t.toFixed(6)));
    // Deterministic screen-recorder jitter + occasional dropped frames.
    const jitter = (rand() - 0.5) * 0.004;
    const isDrop = frame > 2 && frame % 11 === 0;
    const isBigStutter = frame > 6 && frame % 29 === 0;
    const multiplier = isBigStutter ? 3 : isDrop ? 2 : 1;
    const step = Math.max(0.008, baseStepSec * multiplier + jitter);
    t += step;
    frame += 1;
  }

  return timestamps;
}

export function sampleCurvePolyline(
  curve: CurveSpec,
  activeDurationSec: number,
  sampleCount = 80,
): { readonly u: number; readonly p: number }[] {
  const points: { u: number; p: number }[] = [];
  const count = Math.max(2, sampleCount);
  for (let i = 0; i <= count; i += 1) {
    const u = i / count;
    const p = evaluateCurveAtTime(curve, u * activeDurationSec, 0, activeDurationSec);
    points.push({ u, p });
  }
  return points;
}

export function formatCurveSummary(curve: CurveSpec): string {
  switch (curve.type) {
    case 'linear':
      return 'linear (constant speed)';
    case 'cubic-bezier':
      return `cubic-bezier(${curve.x1}, ${curve.y1}, ${curve.x2}, ${curve.y2})`;
    case 'spring':
      return `spring · k=${curve.stiffness}, c=${curve.damping}, m=${curve.mass}`;
  }
}

export function getDampingRatio(stiffness: number, damping: number, mass = 1): number {
  return damping / (2 * Math.sqrt(stiffness * mass));
}
