export interface BoxRect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export type TrackFrameStatus =
  | 'reference'
  | 'tracked'
  | 'low-confidence'
  | 'low-opacity'
  | 'manual'
  | 'partial-edge';

export interface TrackedPoint {
  readonly frameIndex: number;
  readonly timestamp: number;
  /** Element box centre X in full-resolution display pixels. */
  readonly x: number;
  /** Element box centre Y in full-resolution display pixels. */
  readonly y: number;
  /** Uniform scale relative to reference frame (1.0 when scale tracking is off). */
  readonly scale: number;
  /** Measured opacity in [0, 1] relative to reference frame, or null ("not measured"). */
  readonly opacity: number | null;
  /** RGB ZNCC similarity score in [-1, 1] (1.0 for reference and manual anchors). */
  readonly confidence: number;
  readonly status: TrackFrameStatus;
  readonly usedFullFrameSearch: boolean;
  readonly visibleFraction: number;
}

export interface ManualAnchor {
  readonly frameIndex: number;
  /** Locked element box centre X in full-resolution display pixels. */
  readonly x: number;
  /** Locked element box centre Y in full-resolution display pixels. */
  readonly y: number;
}

export interface TrackingConfig {
  /** Local search radius in full-resolution pixels around the predicted position. */
  readonly searchRadiusPx: number;
  /** Minimum template dimension allowed when downsampling pyramid levels. */
  readonly pyramidMinDim: number;
  /** Maximum pyramid downsample levels (0 = full-res only). */
  readonly maxPyramidLevel: number;
  /** Below this ZNCC score, trigger full-frame fallback search. */
  readonly fullSearchThreshold: number;
  /** Below this ZNCC score, flag frame red as low confidence. */
  readonly lowConfidenceThreshold: number;
  /** Below this opacity (when background exists), hold last reliable pose. */
  readonly lowOpacityThreshold: number;
  /** Per-pixel max RGB difference threshold for optional empty-frame background mask. */
  readonly maskColorThreshold: number;
  /** Minimum visible fraction of template pixels required when near frame edges. */
  readonly minVisibleFraction: number;
  /** Minimum RGB standard deviation required to accept a reference box as textured. */
  readonly minPatchStdDev: number;
  /** Allowed uniform scale range relative to reference frame. */
  readonly minScale: number;
  readonly maxScale: number;
}

export const DEFAULT_TRACKING_CONFIG: TrackingConfig = {
  searchRadiusPx: 64,
  pyramidMinDim: 10,
  maxPyramidLevel: 4,
  fullSearchThreshold: 0.72,
  lowConfidenceThreshold: 0.65,
  lowOpacityThreshold: 0.08,
  maskColorThreshold: 18,
  minVisibleFraction: 0.5,
  minPatchStdDev: 6,
  minScale: 0.2,
  maxScale: 3.0,
};

export interface TrackingResult {
  readonly refFrameIndex: number;
  readonly refBox: BoxRect;
  readonly emptyFrameIndex: number | null;
  readonly trackScale: boolean;
  readonly maskKeptFraction: number | null;
  readonly points: readonly TrackedPoint[];
  readonly minConfidence: number;
  readonly medianConfidence: number;
  readonly lowConfidenceFrameIndices: readonly number[];
  readonly lowOpacityFrameIndices: readonly number[];
  readonly invisibleCandidateFrameIndices: readonly number[];
  readonly fullFrameFallbackCount: number;
  readonly elapsedMs: number;
}

export interface PositionErrorSummary {
  readonly matchedFrames: number;
  readonly lowConfidenceFrames: number;
  readonly lowOpacityFrames: number;
  readonly avgErrorPx: number;
  readonly worstErrorPx: number;
  readonly worstFrameIndex: number;
  readonly passedTarget: boolean;
}

export interface ScaleOpacityErrorSummary {
  readonly matchedScaleFrames: number;
  readonly avgScaleError: number;
  readonly worstScaleError: number;
  readonly matchedOpacityFrames: number;
  readonly avgOpacityError: number;
  readonly worstOpacityError: number;
  readonly lowOpacityHeldFrames: number;
}

export interface TrackPositionRequestParams {
  readonly refFrameIndex: number;
  readonly refBox: BoxRect;
  readonly emptyFrameIndex: number | null;
  readonly trackScale: boolean;
  readonly anchors: readonly ManualAnchor[];
  readonly startFromFrameIndex?: number;
  readonly direction?: 'both' | 'forward' | 'backward';
  readonly existingPoints?: readonly TrackedPoint[];
}
