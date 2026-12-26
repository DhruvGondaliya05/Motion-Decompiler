import { computeMedian } from '../video/frameTiming';
import type { TrackedPoint } from '../tracking/types';
import type { AxisName, PreparedAxis, SignalPoint } from './types';

function computeStdDev(values: readonly number[]): number {
  if (values.length < 2) {
    return 0;
  }
  let sum = 0;
  for (const v of values) sum += v;
  const mean = sum / values.length;
  let sq = 0;
  for (const v of values) {
    const d = v - mean;
    sq += d * d;
  }
  return Math.sqrt(sq / (values.length - 1));
}

function estimateStillNoise(values: readonly number[]): number {
  const n = values.length;
  if (n < 6) {
    return 0.05;
  }
  const win = Math.max(4, Math.min(10, Math.floor(n * 0.18)));
  const head = values.slice(0, win);
  const tail = values.slice(n - win);
  const headStd = computeStdDev(head);
  const tailStd = computeStdDev(tail);
  return Math.max(0.05, Math.min(headStd, tailStd));
}

/**
 * Prepares a single tracked coordinate axis for curve fitting WITHOUT smoothing
 * (per SPEC.md section 4.7, smoothing distorts easing curves).
 */
export function prepareAxisSignal(
  trackedPoints: readonly TrackedPoint[],
  axis: AxisName,
): PreparedAxis {
  const usable = trackedPoints
    .filter((pt) => pt.status !== 'low-confidence' && Number.isFinite(pt.timestamp))
    .slice()
    .sort((a, b) => a.timestamp - b.timestamp);

  const values = usable.map((pt) => (axis === 'x' ? pt.x : pt.y));
  if (usable.length < 3) {
    const fallbackVal = values[0] ?? 0;
    const t0 = usable[0]?.timestamp ?? 0;
    return {
      axis,
      startValue: fallbackVal,
      endValue: fallbackVal,
      distancePx: 0,
      noiseStdDev: 0,
      hasMotion: false,
      isRoundTrip: false,
      firstMoveSec: t0,
      settleSec: t0,
      activeSpanSec: 0,
      points: [],
      fitPoints: [],
      droppedRepeatCount: 0,
      overshootCount: 0,
      hasSecondaryOscillation: false,
      peakProgress: 0,
      peakTimeSec: null,
    };
  }

  const noiseStdDev = estimateStillNoise(values);
  const edgeWin = Math.max(2, Math.min(8, Math.floor(values.length * 0.12)));
  const startValue = computeMedian(values.slice(0, edgeWin));
  const endValue = computeMedian(values.slice(values.length - edgeWin));
  const distancePx = endValue - startValue;

  let minVal = values[0]!;
  let maxVal = values[0]!;
  for (const v of values) {
    if (v < minVal) minVal = v;
    if (v > maxVal) maxVal = v;
  }
  const excursion = maxVal - minVal;
  const isRoundTrip =
    excursion > 8.0 && Math.abs(distancePx) < excursion * 0.15;
  const motionThreshold = Math.max(2.0, 6 * noiseStdDev);
  const hasMotion = !isRoundTrip && Math.abs(distancePx) > motionThreshold;

  const firstTs = usable[0]!.timestamp;
  const lastTs = usable[usable.length - 1]!.timestamp;

  if (!hasMotion) {
    const points: SignalPoint[] = usable.map((pt, i) => ({
      frameIndex: pt.frameIndex,
      timestamp: pt.timestamp,
      value: values[i]!,
      progress: 0,
      isRepeatDropped: false,
    }));
    return {
      axis,
      startValue,
      endValue,
      distancePx,
      noiseStdDev,
      hasMotion: false,
      isRoundTrip,
      firstMoveSec: firstTs,
      settleSec: lastTs,
      activeSpanSec: Math.max(0, lastTs - firstTs),
      points,
      fitPoints: [],
      droppedRepeatCount: 0,
      overshootCount: 0,
      hasSecondaryOscillation: false,
      peakProgress: 0,
      peakTimeSec: null,
    };
  }

  const progressValues = values.map((v) => (v - startValue) / distancePx);
  const moveEpsPx = Math.max(0.4, 4 * noiseStdDev, Math.abs(distancePx) * 0.004);

  let firstMoveIdx = 0;
  for (let i = 0; i < values.length; i += 1) {
    if (Math.abs(values[i]! - startValue) > moveEpsPx) {
      firstMoveIdx = i;
      break;
    }
  }

  let lastUnsettledIdx = values.length - 1;
  for (let i = values.length - 1; i >= 0; i -= 1) {
    if (Math.abs(values[i]! - endValue) > moveEpsPx) {
      lastUnsettledIdx = i;
      break;
    }
  }
  const settleIdx = Math.min(values.length - 1, lastUnsettledIdx + 1);

  const firstMoveSec = usable[firstMoveIdx]!.timestamp;
  const settleSec = usable[settleIdx]!.timestamp;
  const activeSpanSec = Math.max(0.05, settleSec - firstMoveSec);

  // Detect repeated frames in the middle of fast motion only (never near spring settle or peaks).
  const repeatDiffThreshold = Math.max(0.15, 2.0 * noiseStdDev);
  const fastVelocityThreshold = (Math.abs(distancePx) / activeSpanSec) * 0.35;
  const points: SignalPoint[] = [];
  let droppedRepeatCount = 0;

  for (let i = 0; i < usable.length; i += 1) {
    let isRepeatDropped = false;
    const inFastInterior = i > firstMoveIdx + 1 && i < settleIdx - 2;
    if (inFastInterior) {
      const diffFromPrev = Math.abs(values[i]! - values[i - 1]!);
      const dtAround = usable[i + 1]!.timestamp - usable[i - 1]!.timestamp;
      const localVel =
        dtAround > 1e-5 ? Math.abs(values[i + 1]! - values[i - 1]!) / dtAround : 0;
      const farFromOvershootPeak = progressValues[i]! < 0.96 && progressValues[i]! > 0.04;
      if (diffFromPrev <= repeatDiffThreshold && localVel > fastVelocityThreshold && farFromOvershootPeak) {
        isRepeatDropped = true;
        droppedRepeatCount += 1;
      }
    }

    points.push({
      frameIndex: usable[i]!.frameIndex,
      timestamp: usable[i]!.timestamp,
      value: values[i]!,
      progress: progressValues[i]!,
      isRepeatDropped,
    });
  }

  // Keep a small still lead-in and lead-out around active motion so t0 and settle stay tightly pinned.
  const fitStartIdx = Math.max(0, firstMoveIdx - 6);
  const fitEndIdx = Math.min(points.length - 1, settleIdx + 8);
  const fitPoints = points
    .slice(fitStartIdx, fitEndIdx + 1)
    .filter((pt) => !pt.isRepeatDropped);

  // Count significant overshoots & secondary oscillations (distinguishes bouncy spring vs back bezier).
  const ovThreshold = Math.max(0.015, (3 * noiseStdDev) / Math.max(1, Math.abs(distancePx)));
  let peakProgress = -Infinity;
  let peakTimeSec: number | null = null;
  let overshootCount = 0;
  let inOvershoot = false;
  let sawFirstOvershoot = false;
  let hasSecondaryOscillation = false;

  for (const pt of fitPoints) {
    if (pt.progress > peakProgress) {
      peakProgress = pt.progress;
      peakTimeSec = pt.timestamp;
    }
    if (!inOvershoot && pt.progress > 1 + ovThreshold) {
      overshootCount += 1;
      inOvershoot = true;
      sawFirstOvershoot = true;
    } else if (inOvershoot && pt.progress <= 1 + ovThreshold * 0.4) {
      inOvershoot = false;
    }
    if (sawFirstOvershoot && !inOvershoot && pt.progress < 1 - ovThreshold) {
      hasSecondaryOscillation = true;
    }
  }

  return {
    axis,
    startValue,
    endValue,
    distancePx,
    noiseStdDev,
    hasMotion: true,
    isRoundTrip: false,
    firstMoveSec,
    settleSec,
    activeSpanSec,
    points,
    fitPoints,
    droppedRepeatCount,
    overshootCount,
    hasSecondaryOscillation,
    peakProgress: Number.isFinite(peakProgress) ? peakProgress : 1,
    peakTimeSec,
  };
}
