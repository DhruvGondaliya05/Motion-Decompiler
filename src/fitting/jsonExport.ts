import type { GroundTruthManifest } from '../lab/types';
import {
  computePositionErrorSummary,
  computeScaleOpacityErrorSummary,
} from '../tracking/errorMetrics';
import type { TrackingResult } from '../tracking/types';
import type { ClipMetadata } from '../video/types';
import { computeFitBenchmark } from './fitMetrics';
import type {
  AxisFitResult,
  CssExportSettings,
  FitChoice,
  MotionFitResult,
} from './types';

function roundOpt(value: number | null, decimals: number): number | null {
  if (value === null || !Number.isFinite(value)) return null;
  const rounded = Number(value.toFixed(decimals));
  return Object.is(rounded, -0) ? 0 : rounded;
}

function summarizeAxis(axisFit: AxisFitResult | null, slowMoFactor: number) {
  if (!axisFit) return null;
  const { prepared, bezier, spring, linear, recommendation, recommendationReason } = axisFit;
  return {
    axis: axisFit.axis,
    startValue: roundOpt(prepared.startValue, 4),
    endValue: roundOpt(prepared.endValue, 4),
    delta: roundOpt(prepared.distancePx, 4),
    noiseStdDev: roundOpt(prepared.noiseStdDev, 5),
    droppedRepeatCount: prepared.droppedRepeatCount,
    overshootCount: prepared.overshootCount,
    recommendation,
    recommendationReason,
    bezier: {
      x1: roundOpt(bezier.x1, 4),
      y1: roundOpt(bezier.y1, 4),
      x2: roundOpt(bezier.x2, 4),
      y2: roundOpt(bezier.y2, 4),
      t0Sec: roundOpt(bezier.t0Sec, 4),
      durationSec: roundOpt(bezier.durationSec / slowMoFactor, 4),
      avgErrorPct: roundOpt(bezier.avgErrorPct, 3),
      rmsErrorPct: roundOpt(bezier.rmsErrorPct, 3),
      worstErrorPct: roundOpt(bezier.worstErrorPct, 3),
    },
    spring: {
      stiffness: roundOpt(spring.stiffness * slowMoFactor * slowMoFactor, 2),
      damping: roundOpt(spring.damping * slowMoFactor, 2),
      mass: 1,
      dampingRatio: roundOpt(spring.dampingRatio, 4),
      t0Sec: roundOpt(spring.t0Sec, 4),
      settleDurationSec: roundOpt(spring.settleDurationSec / slowMoFactor, 4),
      avgErrorPct: roundOpt(spring.avgErrorPct, 3),
      rmsErrorPct: roundOpt(spring.rmsErrorPct, 3),
      worstErrorPct: roundOpt(spring.worstErrorPct, 3),
    },
    linear: {
      t0Sec: roundOpt(linear.t0Sec, 4),
      durationSec: roundOpt(linear.durationSec / slowMoFactor, 4),
      stops: linear.stops.map((s) => ({
        pct: roundOpt(s.pct, 2),
        value: roundOpt(s.value, 4),
      })),
      avgErrorPct: roundOpt(linear.avgErrorPct, 3),
      rmsErrorPct: roundOpt(linear.rmsErrorPct, 3),
      worstErrorPct: roundOpt(linear.worstErrorPct, 3),
    },
  };
}

export interface BuildJsonExportParams {
  readonly metadata: ClipMetadata;
  readonly trackingResult: TrackingResult;
  readonly motion: MotionFitResult;
  readonly activeAxis: AxisFitResult | null;
  readonly selectedChoice: FitChoice;
  readonly settings: CssExportSettings;
  readonly groundTruth: GroundTruthManifest | null;
}

/**
 * Deterministic JSON export containing raw frame measurements, fitted models,
 * error metrics, and settings. Never includes clock timestamps or random IDs,
 * and emits `null` for opacity whenever no empty background frame was supplied.
 */
export function buildJsonExport(params: BuildJsonExportParams): string {
  const {
    metadata,
    trackingResult,
    motion,
    activeAxis,
    selectedChoice,
    settings,
    groundTruth,
  } = params;

  const activeFitStats = activeAxis
    ? selectedChoice === 'bezier'
      ? activeAxis.bezier
      : selectedChoice === 'spring'
        ? activeAxis.spring
        : activeAxis.linear
    : null;

  const posTruth = groundTruth
    ? computePositionErrorSummary(trackingResult.points, groundTruth)
    : null;
  const scaleOpacityTruth = groundTruth
    ? computeScaleOpacityErrorSummary(trackingResult.points, groundTruth)
    : null;
  const curveBenchmark =
    groundTruth && activeAxis
      ? computeFitBenchmark(activeAxis, selectedChoice, groundTruth, metadata.timing.medianGapMs)
      : null;

  const payload = {
    schemaVersion: 1,
    app: 'Motion Decompiler',
    settings: {
      recordingScale: settings.recordingScale,
      slowMoFactor: settings.slowMoFactor,
      trackScale: trackingResult.trackScale,
      refFrameIndex: trackingResult.refFrameIndex,
      refBox: trackingResult.refBox,
      emptyFrameIndex: trackingResult.emptyFrameIndex,
    },
    clip: {
      fileName: metadata.fileName,
      containerFormat: metadata.containerFormat,
      codec: metadata.codec,
      displayWidth: metadata.displayWidth,
      displayHeight: metadata.displayHeight,
      rotation: metadata.rotation,
      durationSec: roundOpt(metadata.durationSec, 4),
      frameCount: metadata.frameCount,
      timing: {
        minGapMs: roundOpt(metadata.timing.minGapMs, 3),
        medianGapMs: roundOpt(metadata.timing.medianGapMs, 3),
        maxGapMs: roundOpt(metadata.timing.maxGapMs, 3),
        isVariableFrameRate: metadata.timing.isVariableFrameRate,
      },
    },
    measurements: trackingResult.points.map((pt) => ({
      frameIndex: pt.frameIndex,
      timestampSec: roundOpt(pt.timestamp, 5),
      x: roundOpt(pt.x, 3),
      y: roundOpt(pt.y, 3),
      scale: roundOpt(pt.scale, 4),
      opacity: pt.opacity === null ? null : roundOpt(pt.opacity, 4),
      confidence: roundOpt(pt.confidence, 4),
      status: pt.status,
      visibleFraction: roundOpt(pt.visibleFraction, 4),
    })),
    fit: {
      mode: motion.mode,
      isPartial: motion.isPartial,
      endNotVisible: motion.endNotVisible,
      startNotVisible: motion.startNotVisible,
      partialReason: motion.partialReason,
      unreliableReason: motion.unreliableReason,
      roundTrip: motion.roundTrip
        ? {
            turningFrameIndex: motion.roundTrip.turningFrameIndex,
            turningTimestampSec: roundOpt(motion.roundTrip.turningTimestampSec, 4),
            splitTimestampSec: roundOpt(motion.roundTrip.splitTimestampSec, 4),
            outboundT0Sec: roundOpt(motion.roundTrip.outboundT0Sec, 4),
            outboundDurationSec: roundOpt(motion.roundTrip.outboundDurationSec / settings.slowMoFactor, 4),
            holdDurationSec: roundOpt(motion.roundTrip.holdDurationSec / settings.slowMoFactor, 4),
            returnT0Sec: roundOpt(motion.roundTrip.returnT0Sec, 4),
            returnDurationSec: roundOpt(motion.roundTrip.returnDurationSec / settings.slowMoFactor, 4),
            outboundRecommendation: motion.roundTrip.outboundRecommendation,
            returnRecommendation: motion.roundTrip.returnRecommendation,
          }
        : null,
      primaryAxis: motion.primary?.axis ?? null,
      selectedAxis: activeAxis?.axis ?? null,
      selectedChoice,
      combinedCurveDiffPct: roundOpt(motion.combinedCurveDiffPct, 3),
      notes: motion.notes,
      axes: {
        x: summarizeAxis(motion.xAxis, settings.slowMoFactor),
        y: summarizeAxis(motion.yAxis, settings.slowMoFactor),
        scale: summarizeAxis(motion.scaleAxis, settings.slowMoFactor),
        opacity: summarizeAxis(motion.opacityAxis, settings.slowMoFactor),
      },
    },
    error: {
      measuredVsFit:
        activeAxis && activeFitStats
          ? {
              axis: activeAxis.axis,
              choice: selectedChoice,
              avgErrorPct: roundOpt(activeFitStats.avgErrorPct, 3),
              rmsErrorPct: roundOpt(activeFitStats.rmsErrorPct, 3),
              worstErrorPct: roundOpt(activeFitStats.worstErrorPct, 3),
              avgErrorUnit: roundOpt(activeFitStats.avgErrorPx, 4),
              worstErrorUnit: roundOpt(activeFitStats.worstErrorPx, 4),
              worstFrameIndex: activeFitStats.worstFrameIndex,
            }
          : null,
      vsGroundTruth: groundTruth
        ? {
            curve: groundTruth.curve,
            position: posTruth,
            scaleOpacity: scaleOpacityTruth,
            curveBenchmark,
          }
        : null,
    },
  };

  return JSON.stringify(payload, null, 2);
}
