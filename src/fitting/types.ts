import type { CurveSpec } from '../lab/types';
import type { BoxRect } from '../tracking/types';

export type AxisName = 'x' | 'y' | 'scale' | 'opacity';

export interface SignalPoint {
  readonly frameIndex: number;
  readonly timestamp: number;
  readonly value: number;
  readonly progress: number;
  readonly isRepeatDropped: boolean;
}

export interface PreparedAxis {
  readonly axis: AxisName;
  readonly startValue: number;
  readonly endValue: number;
  readonly distancePx: number;
  readonly noiseStdDev: number;
  readonly hasMotion: boolean;
  readonly isRoundTrip: boolean;
  readonly firstMoveSec: number;
  readonly settleSec: number;
  readonly activeSpanSec: number;
  readonly points: readonly SignalPoint[];
  readonly fitPoints: readonly SignalPoint[];
  readonly droppedRepeatCount: number;
  readonly overshootCount: number;
  readonly hasSecondaryOscillation: boolean;
  readonly peakProgress: number;
  readonly peakTimeSec: number | null;
  readonly endNotVisible: boolean;
  readonly startNotVisible: boolean;
  readonly lastVisibleFrameIndex: number | null;
  readonly lastVisibleTimestampSec: number | null;
  readonly firstVisibleFrameIndex: number | null;
  readonly firstVisibleTimestampSec: number | null;
  readonly hasHiddenOpacityStart: boolean;
  readonly hiddenOpacityStartSec: number | null;
}

export interface FitResidual {
  readonly frameIndex: number;
  readonly timestamp: number;
  readonly measuredProgress: number;
  readonly fittedProgress: number;
  readonly diffProgress: number;
  readonly diffPx: number;
}

export interface BezierFit {
  readonly type: 'cubic-bezier';
  readonly x1: number;
  readonly y1: number;
  readonly x2: number;
  readonly y2: number;
  readonly t0Sec: number;
  readonly durationSec: number;
  readonly avgErrorPct: number;
  readonly rmsErrorPct: number;
  readonly worstErrorPct: number;
  readonly avgErrorPx: number;
  readonly worstErrorPx: number;
  readonly worstFrameIndex: number;
  readonly residuals: readonly FitResidual[];
}

export interface SpringFit {
  readonly type: 'spring';
  readonly stiffness: number;
  readonly damping: number;
  readonly mass: 1;
  readonly t0Sec: number;
  readonly settleDurationSec: number;
  readonly dampingRatio: number;
  readonly avgErrorPct: number;
  readonly rmsErrorPct: number;
  readonly worstErrorPct: number;
  readonly avgErrorPx: number;
  readonly worstErrorPx: number;
  readonly worstFrameIndex: number;
  readonly residuals: readonly FitResidual[];
}

export interface LinearStop {
  /** Percentage of total duration in [0, 100]. */
  readonly pct: number;
  /** Progress value (0 start, 1 end; may overshoot). */
  readonly value: number;
}

export interface LinearFit {
  readonly type: 'linear';
  readonly t0Sec: number;
  readonly durationSec: number;
  readonly stops: readonly LinearStop[];
  readonly cssEasing: string;
  readonly avgErrorPct: number;
  readonly rmsErrorPct: number;
  readonly worstErrorPct: number;
  readonly avgErrorPx: number;
  readonly worstErrorPx: number;
  readonly worstFrameIndex: number;
  readonly residuals: readonly FitResidual[];
}

export type FitChoice = 'bezier' | 'spring' | 'linear';

export interface RoundTripAxisFit {
  readonly outbound: AxisFitResult;
  readonly returnLeg: AxisFitResult;
  readonly splitTimestampSec: number;
  readonly turningFrameIndex: number;
  readonly holdDurationSec: number;
}

export interface RoundTripSummary {
  readonly turningFrameIndex: number;
  readonly turningTimestampSec: number;
  readonly splitTimestampSec: number;
  readonly outboundT0Sec: number;
  readonly outboundDurationSec: number;
  readonly holdDurationSec: number;
  readonly returnT0Sec: number;
  readonly returnDurationSec: number;
  readonly outboundRecommendation: FitChoice;
  readonly returnRecommendation: FitChoice;
}

export interface FitMotionOptions {
  readonly refBox?: BoxRect | null;
  readonly trackScale?: boolean;
  readonly emptyFrameIndex?: number | null;
  readonly invisibleCandidateFrameIndices?: readonly number[];
}

export interface AxisFitResult {
  readonly axis: AxisName;
  readonly prepared: PreparedAxis;
  readonly bezier: BezierFit;
  readonly spring: SpringFit;
  readonly linear: LinearFit;
  readonly recommendation: FitChoice;
  readonly recommendationReason: string;
  readonly roundTrip?: RoundTripAxisFit;
}

export interface MotionFitResult {
  readonly mode: 'none' | 'unreliable' | 'single' | 'separate-xy' | 'round-trip';
  readonly primary: AxisFitResult | null;
  readonly xAxis: AxisFitResult | null;
  readonly yAxis: AxisFitResult | null;
  readonly scaleAxis: AxisFitResult | null;
  readonly opacityAxis: AxisFitResult | null;
  readonly combinedCurveDiffPct: number | null;
  readonly isPartial: boolean;
  readonly endNotVisible: boolean;
  readonly startNotVisible: boolean;
  readonly partialReason: string | null;
  readonly roundTrip: RoundTripSummary | null;
  readonly unreliableReason: string | null;
  readonly notes: readonly string[];
}

export interface FitCurveEvaluation {
  readonly curve: CurveSpec;
  readonly t0Sec: number;
  readonly durationSec: number;
}

export interface FitBenchmarkSummary {
  readonly avgCurveErrorPct: number;
  readonly worstCurveErrorPct: number;
  readonly passedCurveTarget: boolean;
  readonly durationErrorMs: number;
  readonly durationErrorFrames: number;
  readonly passedDurationTarget: boolean;
  readonly stiffnessErrorPct: number | null;
  readonly dampingErrorPct: number | null;
  readonly passedSpringTarget: boolean | null;
}

export interface CssExportSettings {
  readonly recordingScale: 1 | 2 | 3;
  readonly slowMoFactor: 1 | 2 | 4;
}

export interface CssPreviewKeyframe {
  readonly offset: number;
  readonly translate: string;
  readonly scale: string;
  readonly opacity: number;
  readonly easing?: string;
}

export interface PreviewAnimationSpec {
  readonly label: string;
  readonly distanceXCssPx: number;
  readonly distanceYCssPx: number;
  readonly scaleFrom: number;
  readonly scaleTo: number;
  readonly opacityFrom: number;
  readonly opacityTo: number;
  readonly durationMs: number;
  readonly easing: string;
  readonly keyframes?: readonly CssPreviewKeyframe[];
}

export interface CssExportResult {
  readonly code: string;
  readonly preview: PreviewAnimationSpec;
}
