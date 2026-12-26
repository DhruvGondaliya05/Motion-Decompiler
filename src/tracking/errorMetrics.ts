import type { GroundTruthManifest } from '../lab/types';
import { computeMedian } from '../video/frameTiming';
import type {
  PositionErrorSummary,
  ScaleOpacityErrorSummary,
  TrackedPoint,
  TrackingResult,
} from './types';

export const POSITION_TARGET_PX = 1.0;

function findNearestTruth(point: TrackedPoint, manifest: GroundTruthManifest) {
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
  return { truth: bestTruth, diff: bestDiff };
}

/**
 * Compares tracked movement against a Test Lab GroundTruthManifest by real timestamp.
 * Removes the constant box-draw offset at the reference frame (scaled by truth.scale / refScale)
 * so practice scoring grades tracking accuracy instead of where the user drew the box.
 * Excludes low-opacity frames where the element is invisible while reporting their count honestly.
 */
export function computePositionErrorSummary(
  points: readonly TrackedPoint[],
  manifest: GroundTruthManifest,
  maxTimestampDiffSec = 0.02,
): PositionErrorSummary | null {
  if (points.length === 0 || manifest.frames.length === 0) {
    return null;
  }

  const refPoint = points.find((p) => p.status === 'reference') ?? points[0]!;
  const refMatch = findNearestTruth(refPoint, manifest);
  const refScale = Math.max(0.05, refMatch.truth.scale);
  const hasRefOffset = refMatch.diff <= maxTimestampDiffSec;
  const boxOffsetX = hasRefOffset ? refPoint.x - refMatch.truth.x : 0;
  const boxOffsetY = hasRefOffset ? refPoint.y - refMatch.truth.y : 0;

  let matchedFrames = 0;
  let lowConfidenceFrames = 0;
  let lowOpacityFrames = 0;
  let sumError = 0;
  let worstErrorPx = 0;
  let worstFrameIndex = 0;

  for (const point of points) {
    if (point.status === 'low-opacity') {
      lowOpacityFrames += 1;
      continue;
    }
    if (point.status === 'low-confidence') {
      lowConfidenceFrames += 1;
    }

    const { truth, diff } = findNearestTruth(point, manifest);
    if (diff > maxTimestampDiffSec) {
      continue;
    }

    const scaleRatio = truth.scale / refScale;
    const expectedX = truth.x + boxOffsetX * scaleRatio;
    const expectedY = truth.y + boxOffsetY * scaleRatio;
    const err = Math.hypot(point.x - expectedX, point.y - expectedY);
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
    lowOpacityFrames,
    avgErrorPx,
    worstErrorPx,
    worstFrameIndex,
    passedTarget: worstErrorPx <= POSITION_TARGET_PX && lowConfidenceFrames === 0,
  };
}

export function computeScaleOpacityErrorSummary(
  points: readonly TrackedPoint[],
  manifest: GroundTruthManifest,
  maxTimestampDiffSec = 0.02,
): ScaleOpacityErrorSummary | null {
  if (points.length === 0 || manifest.frames.length === 0) {
    return null;
  }

  const refPoint = points.find((p) => p.status === 'reference') ?? points[0]!;
  const refMatch = findNearestTruth(refPoint, manifest);
  const refScale = Math.max(0.05, refMatch.truth.scale);

  let matchedScaleFrames = 0;
  let sumScaleErr = 0;
  let worstScaleErr = 0;
  let matchedOpacityFrames = 0;
  let sumOpacityErr = 0;
  let worstOpacityErr = 0;
  let lowOpacityHeldFrames = 0;

  for (const point of points) {
    const { truth, diff } = findNearestTruth(point, manifest);
    if (diff > maxTimestampDiffSec) {
      continue;
    }

    if (point.status === 'low-opacity') {
      lowOpacityHeldFrames += 1;
    } else {
      const expectedScale = truth.scale / refScale;
      const sErr = Math.abs(point.scale - expectedScale);
      matchedScaleFrames += 1;
      sumScaleErr += sErr;
      if (sErr > worstScaleErr) worstScaleErr = sErr;
    }

    if (point.opacity !== null) {
      const oErr = Math.abs(point.opacity - truth.opacity);
      matchedOpacityFrames += 1;
      sumOpacityErr += oErr;
      if (oErr > worstOpacityErr) worstOpacityErr = oErr;
    }
  }

  if (matchedScaleFrames === 0 && matchedOpacityFrames === 0) {
    return null;
  }

  return {
    matchedScaleFrames,
    avgScaleError: matchedScaleFrames > 0 ? sumScaleErr / matchedScaleFrames : 0,
    worstScaleError: worstScaleErr,
    matchedOpacityFrames,
    avgOpacityError: matchedOpacityFrames > 0 ? sumOpacityErr / matchedOpacityFrames : 0,
    worstOpacityError: worstOpacityErr,
    lowOpacityHeldFrames,
  };
}

export function summarizeTrackingResult(params: {
  refFrameIndex: number;
  refBox: TrackingResult['refBox'];
  emptyFrameIndex: number | null;
  trackScale: boolean;
  maskKeptFraction: number | null;
  points: readonly TrackedPoint[];
  invisibleCandidateFrameIndices?: readonly number[];
  elapsedMs: number;
}): TrackingResult {
  const confidences = params.points.map((p) => p.confidence);
  const minConfidence = confidences.length > 0 ? Math.min(...confidences) : 0;
  const medianConfidence = computeMedian(confidences);
  const lowConfidenceFrameIndices = params.points
    .filter((p) => p.status === 'low-confidence')
    .map((p) => p.frameIndex);
  const lowOpacityFrameIndices = params.points
    .filter((p) => p.status === 'low-opacity')
    .map((p) => p.frameIndex);
  const fullFrameFallbackCount = params.points.filter((p) => p.usedFullFrameSearch).length;

  return {
    ...params,
    invisibleCandidateFrameIndices: params.invisibleCandidateFrameIndices ?? [],
    minConfidence,
    medianConfidence,
    lowConfidenceFrameIndices,
    lowOpacityFrameIndices,
    fullFrameFallbackCount,
  };
}
