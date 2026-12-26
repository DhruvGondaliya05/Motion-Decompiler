import type { GroundTruthManifest } from '../lab/types';
import { computeMedian } from '../video/frameTiming';
import type { PositionErrorSummary, TrackedPoint, TrackingResult } from './types';

export const POSITION_TARGET_PX = 1.0;

/**
 * Compares tracked (x, y) centres against a Test Lab GroundTruthManifest by real timestamp.
 * Reports exact average and worst error in pixels without rounding tricks.
 */
export function computePositionErrorSummary(
  points: readonly TrackedPoint[],
  manifest: GroundTruthManifest,
  maxTimestampDiffSec = 0.02,
): PositionErrorSummary | null {
  if (points.length === 0 || manifest.frames.length === 0) {
    return null;
  }

  let matchedFrames = 0;
  let lowConfidenceFrames = 0;
  let sumError = 0;
  let worstErrorPx = 0;
  let worstFrameIndex = 0;

  for (const point of points) {
    if (point.status === 'low-confidence') {
      lowConfidenceFrames += 1;
    }

    // Match nearest ground-truth frame by real presentation timestamp.
    let bestTruth = manifest.frames[0]!;
    let bestDiff = Math.abs(point.timestamp - bestTruth.timestamp);
    for (let i = 1; i < manifest.frames.length; i += 1) {
      const candidate = manifest.frames[i]!;
      const diff = Math.abs(point.timestamp - candidate.timestamp);
      if (diff < bestDiff) {
        bestDiff = diff;
        bestTruth = candidate;
      }
    }

    if (bestDiff > maxTimestampDiffSec) {
      continue;
    }

    const err = Math.hypot(point.x - bestTruth.x, point.y - bestTruth.y);
    matchedFrames += 1;
    sumError += err;
    if (err >= worstErrorPx) {
      worstErrorPx = err;
      worstFrameIndex = point.frameIndex;
    }
  }

  if (matchedFrames === 0) {
    return null;
  }

  const avgErrorPx = sumError / matchedFrames;
  return {
    matchedFrames,
    lowConfidenceFrames,
    avgErrorPx,
    worstErrorPx,
    worstFrameIndex,
    passedTarget: worstErrorPx <= POSITION_TARGET_PX && lowConfidenceFrames === 0,
  };
}

export function summarizeTrackingResult(
  params: {
    refFrameIndex: number;
    refBox: TrackingResult['refBox'];
    emptyFrameIndex: number | null;
    maskKeptFraction: number | null;
    points: readonly TrackedPoint[];
    elapsedMs: number;
  },
): TrackingResult {
  const confidences = params.points.map((p) => p.confidence);
  const minConfidence = confidences.length > 0 ? Math.min(...confidences) : 0;
  const medianConfidence = computeMedian(confidences);
  const lowConfidenceFrameIndices = params.points
    .filter((p) => p.status === 'low-confidence')
    .map((p) => p.frameIndex);
  const fullFrameFallbackCount = params.points.filter((p) => p.usedFullFrameSearch).length;

  return {
    ...params,
    minConfidence,
    medianConfidence,
    lowConfidenceFrameIndices,
    fullFrameFallbackCount,
  };
}
