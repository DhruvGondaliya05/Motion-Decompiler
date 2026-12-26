import type { FrameEntry, TimingSummary } from './types';

const DUPLICATE_EPSILON_SEC = 1e-7;
const IRREGULAR_MIN_DIFF_MS = 2;
const IRREGULAR_RELATIVE_DIFF = 0.15;

export function buildFrameEntries(
  rawTimestamps: readonly number[],
  trackDurationSec: number,
): FrameEntry[] {
  const sorted = rawTimestamps
    .filter((value) => Number.isFinite(value))
    .slice()
    .sort((a, b) => a - b);

  const unique: number[] = [];
  for (const timestamp of sorted) {
    const previous = unique[unique.length - 1];
    if (previous === undefined || timestamp - previous > DUPLICATE_EPSILON_SEC) {
      unique.push(timestamp);
    }
  }

  if (unique.length === 0) {
    return [];
  }

  const positiveGapsSec: number[] = [];
  for (let i = 1; i < unique.length; i += 1) {
    const current = unique[i]!;
    const previous = unique[i - 1]!;
    const gap = current - previous;
    if (gap > 0) {
      positiveGapsSec.push(gap);
    }
  }

  const fallbackDurationSec =
    positiveGapsSec.length > 0 ? computeMedian(positiveGapsSec) : Math.max(0, trackDurationSec);

  const frames: FrameEntry[] = [];
  for (let i = 0; i < unique.length; i += 1) {
    const timestamp = unique[i]!;
    const previous = i > 0 ? unique[i - 1]! : null;
    const next = i + 1 < unique.length ? unique[i + 1]! : null;
    const deltaMs = previous === null ? null : (timestamp - previous) * 1000;
    const duration =
      next !== null
        ? Math.max(0, next - timestamp)
        : trackDurationSec > timestamp
          ? trackDurationSec - timestamp
          : fallbackDurationSec;

    frames.push({
      index: i,
      timestamp,
      duration,
      deltaMs,
    });
  }

  return frames;
}

export function computeMedian(values: readonly number[]): number {
  if (values.length === 0) {
    return 0;
  }
  const sorted = values.slice().sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) {
    return sorted[middle]!;
  }
  return (sorted[middle - 1]! + sorted[middle]!) / 2;
}

export function analyzeFrameTiming(frames: readonly FrameEntry[]): TimingSummary {
  const gapsMs: number[] = [];
  for (let i = 1; i < frames.length; i += 1) {
    const deltaMs = frames[i]?.deltaMs;
    if (deltaMs !== null && deltaMs !== undefined && Number.isFinite(deltaMs) && deltaMs > 0) {
      gapsMs.push(deltaMs);
    }
  }

  if (gapsMs.length === 0) {
    return {
      isVariableFrameRate: false,
      minGapMs: null,
      medianGapMs: null,
      maxGapMs: null,
      averageFps: null,
      irregularFrameIndices: [],
    };
  }

  let minGapMs = gapsMs[0]!;
  let maxGapMs = gapsMs[0]!;
  for (const gap of gapsMs) {
    if (gap < minGapMs) minGapMs = gap;
    if (gap > maxGapMs) maxGapMs = gap;
  }

  const medianGapMs = computeMedian(gapsMs);
  const thresholdMs = Math.max(IRREGULAR_MIN_DIFF_MS, medianGapMs * IRREGULAR_RELATIVE_DIFF);

  const irregularFrameIndices: number[] = [];
  for (let i = 1; i < frames.length; i += 1) {
    const frame = frames[i]!;
    if (frame.deltaMs !== null && Math.abs(frame.deltaMs - medianGapMs) > thresholdMs) {
      irregularFrameIndices.push(frame.index);
    }
  }

  const first = frames[0]!;
  const last = frames[frames.length - 1]!;
  const spanSec = last.timestamp - first.timestamp;
  const averageFps = spanSec > 0 ? (frames.length - 1) / spanSec : null;

  return {
    isVariableFrameRate: irregularFrameIndices.length > 0,
    minGapMs,
    medianGapMs,
    maxGapMs,
    averageFps,
    irregularFrameIndices,
  };
}

export function isIrregularGap(deltaMs: number | null, medianGapMs: number | null): boolean {
  if (deltaMs === null || medianGapMs === null || medianGapMs <= 0) {
    return false;
  }
  const thresholdMs = Math.max(IRREGULAR_MIN_DIFF_MS, medianGapMs * IRREGULAR_RELATIVE_DIFF);
  return Math.abs(deltaMs - medianGapMs) > thresholdMs;
}

export function stepFrameIndex(current: number, delta: number, totalFrames: number): number {
  if (totalFrames <= 0) {
    return 0;
  }
  return Math.min(totalFrames - 1, Math.max(0, current + delta));
}

export function findNearestFrameIndex(
  frames: readonly FrameEntry[],
  targetTimestampSec: number,
): number {
  if (frames.length === 0) {
    return 0;
  }
  if (targetTimestampSec <= frames[0]!.timestamp) {
    return 0;
  }
  const lastIndex = frames.length - 1;
  if (targetTimestampSec >= frames[lastIndex]!.timestamp) {
    return lastIndex;
  }

  let low = 0;
  let high = lastIndex;
  while (low <= high) {
    const mid = Math.floor((low + high) / 2);
    const midTime = frames[mid]!.timestamp;
    if (midTime === targetTimestampSec) {
      return mid;
    }
    if (midTime < targetTimestampSec) {
      low = mid + 1;
    } else {
      high = mid - 1;
    }
  }

  const beforeIndex = Math.max(0, high);
  const afterIndex = Math.min(lastIndex, low);
  const diffBefore = Math.abs(targetTimestampSec - frames[beforeIndex]!.timestamp);
  const diffAfter = Math.abs(frames[afterIndex]!.timestamp - targetTimestampSec);
  return diffAfter < diffBefore ? afterIndex : beforeIndex;
}

export function chooseFilmstripIndices(totalFrames: number, maxThumbnails = 24): number[] {
  if (totalFrames <= 0 || maxThumbnails <= 0) {
    return [];
  }
  if (totalFrames <= maxThumbnails) {
    return Array.from({ length: totalFrames }, (_, index) => index);
  }
  if (maxThumbnails === 1) {
    return [0];
  }

  const indices: number[] = [];
  for (let i = 0; i < maxThumbnails; i += 1) {
    const mapped = Math.round((i * (totalFrames - 1)) / (maxThumbnails - 1));
    if (indices[indices.length - 1] !== mapped) {
      indices.push(mapped);
    }
  }
  return indices;
}
