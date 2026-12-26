import { useMemo } from 'react';
import {
  IconActivity,
  IconCheck,
  IconChevron,
  IconCrosshair,
  IconRefresh,
  IconTrash,
} from './Icons';
import type { GroundTruthManifest } from '../lab/types';
import {
  POSITION_TARGET_PX,
  computePositionErrorSummary,
  computeScaleOpacityErrorSummary,
} from '../tracking/errorMetrics';
import type { BoxRect, ManualAnchor, TrackedPoint, TrackingResult } from '../tracking/types';
import type { LoadProgress } from '../video/workerClient';

interface TrackingPanelProps {
  readonly currentFrameIndex: number;
  readonly activeTrackPoint: TrackedPoint | null;
  readonly refFrameIndex: number | null;
  readonly refBox: BoxRect | null;
  readonly emptyFrameIndex: number | null;
  readonly trackScale: boolean;
  readonly isDrawingBox: boolean;
  readonly isTracking: boolean;
  readonly trackingProgress: LoadProgress | null;
  readonly trackingError: string | null;
  readonly trackingResult: TrackingResult | null;
  readonly manualAnchors: readonly ManualAnchor[];
  readonly showTrail: boolean;
  readonly groundTruth: GroundTruthManifest | null;
  readonly endNotVisible: boolean;
  readonly partialReason: string | null;
  readonly onToggleDrawBox: () => void;
  readonly onClearSelection: () => void;
  readonly onToggleEmptyFrame: () => void;
  readonly onUseEmptyFrameAndRetrack: (frameIndex: number) => void;
  readonly onToggleTrackScale: () => void;
  readonly onTrackPosition: () => void;
  readonly onCancelTracking: () => void;
  readonly onRetrackFromCurrent: () => void;
  readonly onJumpToFrame: (frameIndex: number) => void;
  readonly onToggleTrail: () => void;
}

export function TrackingPanel({
  currentFrameIndex,
  activeTrackPoint,
  refFrameIndex,
  refBox,
  emptyFrameIndex,
  trackScale,
  isDrawingBox,
  isTracking,
  trackingProgress,
  trackingError,
  trackingResult,
  manualAnchors,
  showTrail,
  groundTruth,
  endNotVisible,
  partialReason,
  onToggleDrawBox,
  onClearSelection,
  onToggleEmptyFrame,
  onUseEmptyFrameAndRetrack,
  onToggleTrackScale,
  onTrackPosition,
  onCancelTracking,
  onRetrackFromCurrent,
  onJumpToFrame,
  onToggleTrail,
}: TrackingPanelProps) {
  const currentAnchor = manualAnchors.find((item) => item.frameIndex === currentFrameIndex);

  const errorSummary = useMemo(
    () =>
      trackingResult && groundTruth
        ? computePositionErrorSummary(trackingResult.points, groundTruth)
        : null,
    [groundTruth, trackingResult],
  );

  const scaleOpacityErrors = useMemo(
    () =>
      trackingResult && groundTruth
        ? computeScaleOpacityErrorSummary(trackingResult.points, groundTruth)
        : null,
    [groundTruth, trackingResult],
  );

  const hasOpacityTruth =
    groundTruth !== null && groundTruth.from.opacity !== groundTruth.to.opacity;
  const hasScaleTruth =
    groundTruth !== null && groundTruth.from.scale !== groundTruth.to.scale;

  const optionalDrawer = (
    <details className="drawer" open={emptyFrameIndex !== null || trackScale}>
      <summary className="drawer-summary">
        <span>Optional: fading or resizing?</span>
        <IconChevron size={14} className="drawer-chevron" />
      </summary>
      <div className="drawer-body">
        <p className="tracking-subnote">
          Only needed if the item fades in/out or changes size.
        </p>
        <button
          type="button"
          className="ghost-button button-compact"
          disabled={isTracking}
          onClick={onToggleEmptyFrame}
          aria-pressed={emptyFrameIndex === currentFrameIndex}
        >
          {emptyFrameIndex === currentFrameIndex
            ? 'Clear empty frame'
            : emptyFrameIndex !== null
              ? 'Move empty frame here'
              : 'Mark empty frame'}
        </button>
        <p className="tracking-subnote">
          {emptyFrameIndex !== null
            ? `Empty background saved on frame ${emptyFrameIndex + 1} (enables fade measurement).`
            : 'Jump to a frame where the item is absent to measure opacity. Otherwise it shows “not measured”.'}
        </p>

        <label className="checkbox-row">
          <input
            type="checkbox"
            checked={trackScale}
            disabled={isTracking}
            onChange={onToggleTrackScale}
          />
          <span>Track scale (0.2×–3×)</span>
        </label>
        <p className="tracking-subnote">
          Measures uniform growing or shrinking around the item’s centre.
        </p>
      </div>
    </details>
  );

  // Compact post-track layout so Step 3 (ExportPanel) sits right inside the main desktop viewport.
  if (trackingResult) {
    const lowCount = trackingResult.lowConfidenceFrameIndices.length;
    const invisibleFrames =
      trackingResult.emptyFrameIndex === null
        ? trackingResult.invisibleCandidateFrameIndices
        : [];
    const invisibleSet = new Set(invisibleFrames);
    const manualCheckFrames = trackingResult.lowConfidenceFrameIndices.filter(
      (idx) => !invisibleSet.has(idx),
    );
    const firstInvisible = invisibleFrames[0];
    return (
      <section className="rail-section" aria-label="Position, scale, and opacity tracking">
        <div className="rail-header">
          <div className="status-inline">
            {lowCount === 0 ? (
              <span className="status-dot-ok">
                <IconCheck size={14} />
                <span>Tracked cleanly</span>
              </span>
            ) : endNotVisible ? (
              <span className="status-dot-warn">End not visible</span>
            ) : invisibleFrames.length > 0 && manualCheckFrames.length === 0 ? (
              <span className="status-dot-warn">Empty frame needed</span>
            ) : (
              <span className="status-dot-low">{lowCount} low-confidence</span>
            )}
          </div>
          {refFrameIndex !== null ? (
            <button
              type="button"
              className="inline-link-button"
              onClick={() => onJumpToFrame(refFrameIndex)}
            >
              Frame {refFrameIndex + 1}
            </button>
          ) : null}
        </div>

        <div className="compact-action-row">
          <button
            type="button"
            className="ghost-button button-compact button-full"
            aria-pressed={isDrawingBox}
            disabled={isTracking}
            onClick={onToggleDrawBox}
          >
            <IconCrosshair size={13} />
            <span>{isDrawingBox ? 'Cancel draw' : 'Redraw box'}</span>
          </button>
          <button
            type="button"
            className="primary-button button-compact button-full"
            disabled={!refBox || isTracking}
            onClick={onTrackPosition}
          >
            <IconRefresh size={13} />
            <span>{isTracking ? 'Measuring' : 'Track again'}</span>
          </button>
          <button
            type="button"
            className="ghost-button button-compact icon-only-compact"
            disabled={isTracking}
            onClick={onClearSelection}
            aria-label="Clear"
            title="Clear box and measurements"
          >
            <IconTrash size={13} />
          </button>
        </div>

        {isTracking ? (
          <div className="lab-progress-wrap" role="status" aria-live="polite">
            <progress className="load-progress" value={trackingProgress?.fraction ?? 0.05} max={1} />
            <div className="tracking-progress-row">
              <span className="loading-detail">{trackingProgress?.detail ?? 'Preparing tracker'}</span>
              <button type="button" className="inline-link-button" onClick={onCancelTracking}>
                Cancel
              </button>
            </div>
          </div>
        ) : null}

        {trackingError ? (
          <div className="alert-banner alert-compact" role="alert">
            <p className="alert-message">{trackingError}</p>
          </div>
        ) : null}

        {invisibleFrames.length > 0 && firstInvisible !== undefined ? (
          <div className="warn-callout-box" data-testid="empty-frame-suggestion">
            <p className="warn-callout-title">
              Item looks invisible on {invisibleFrames.length} frame(s)
            </p>
            <p className="warn-callout-body">
              Mark an empty background frame (such as frame {firstInvisible + 1}) so Motion
              Decompiler can measure opacity and ignore blank frames.
            </p>
            <div className="compact-action-row">
              <button
                type="button"
                className="secondary-button button-compact button-full"
                disabled={isTracking}
                onClick={() => onUseEmptyFrameAndRetrack(firstInvisible)}
              >
                Mark frame {firstInvisible + 1} as empty &amp; track again
              </button>
              <button
                type="button"
                className="ghost-button button-compact"
                onClick={() => onJumpToFrame(firstInvisible)}
              >
                Jump to F{firstInvisible + 1}
              </button>
            </div>
          </div>
        ) : null}

        {endNotVisible && partialReason ? (
          <div className="warn-callout-box" data-testid="tracking-end-missing">
            <p className="warn-callout-title">Element left the frame while moving</p>
            <p className="warn-callout-body">{partialReason}</p>
          </div>
        ) : null}

        {manualCheckFrames.length > 0 && !endNotVisible ? (
          <div className="low-conf-box">
            <p className="low-conf-title">
              {manualCheckFrames.length} frame(s) need a check. Drag the box on the video to fix.
            </p>
            <div className="low-conf-chips">
              {manualCheckFrames.slice(0, 12).map((frameIdx) => (
                <button
                  key={frameIdx}
                  type="button"
                  className="low-conf-chip"
                  onClick={() => onJumpToFrame(frameIdx)}
                >
                  F{frameIdx + 1}
                </button>
              ))}
              {manualCheckFrames.length > 12 ? (
                <span className="mono-meta">+{manualCheckFrames.length - 12} more</span>
              ) : null}
            </div>
          </div>
        ) : null}

        <div className="quick-telemetry">
          <div className="quick-metric">
            <span className="quick-metric-label">Size (scale)</span>
            <span className="quick-metric-value mono-num" data-testid="current-scale-value">
              {trackingResult.trackScale && activeTrackPoint
                ? `${activeTrackPoint.scale.toFixed(2)}×`
                : '1.00× (scale off)'}
            </span>
          </div>
          <div className="quick-metric">
            <span className="quick-metric-label">Opacity</span>
            <span className="quick-metric-value mono-num" data-testid="current-opacity-value">
              {activeTrackPoint && activeTrackPoint.opacity !== null
                ? `${Math.round(activeTrackPoint.opacity * 100)}%`
                : 'not measured'}
            </span>
          </div>
        </div>

        {currentAnchor && currentFrameIndex !== refFrameIndex ? (
          <button
            type="button"
            className="secondary-button button-compact button-full"
            disabled={isTracking}
            onClick={onRetrackFromCurrent}
          >
            Re-track from frame {currentFrameIndex + 1}
          </button>
        ) : null}

        {errorSummary ? (
          <div
            className="accuracy-block"
            data-pass={errorSummary.passedTarget ? 'true' : 'false'}
            data-testid="position-error-card"
          >
            <div className="accuracy-header">
              <span className="accuracy-title">Measured vs. true</span>
              <span className="accuracy-verdict" data-testid="position-error-verdict">
                {errorSummary.passedTarget
                  ? `PASS (≤ ${POSITION_TARGET_PX} px)`
                  : `MISS (> ${POSITION_TARGET_PX} px)`}
              </span>
            </div>
            <dl className="accuracy-stats">
              <div>
                <dt>Average error</dt>
                <dd className="mono-num" data-testid="avg-error-px">
                  {errorSummary.avgErrorPx.toFixed(2)} px
                </dd>
              </div>
              <div>
                <dt>Worst error</dt>
                <dd className="mono-num" data-testid="worst-error-px">
                  {errorSummary.worstErrorPx.toFixed(2)} px (F{errorSummary.worstFrameIndex + 1})
                </dd>
              </div>
              {hasScaleTruth && scaleOpacityErrors ? (
                <>
                  <div>
                    <dt>Scale average error</dt>
                    <dd className="mono-num" data-testid="avg-scale-err">
                      {scaleOpacityErrors.avgScaleError.toFixed(3)}×
                    </dd>
                  </div>
                  <div>
                    <dt>Scale worst error</dt>
                    <dd className="mono-num" data-testid="worst-scale-err">
                      {scaleOpacityErrors.worstScaleError.toFixed(3)}×
                    </dd>
                  </div>
                </>
              ) : null}
              {hasOpacityTruth && scaleOpacityErrors && scaleOpacityErrors.matchedOpacityFrames > 0 ? (
                <>
                  <div>
                    <dt>Opacity average error</dt>
                    <dd className="mono-num" data-testid="avg-opacity-err">
                      {(scaleOpacityErrors.avgOpacityError * 100).toFixed(1)}%
                    </dd>
                  </div>
                  <div>
                    <dt>Opacity worst error</dt>
                    <dd className="mono-num" data-testid="worst-opacity-err">
                      {(scaleOpacityErrors.worstOpacityError * 100).toFixed(1)}%
                    </dd>
                  </div>
                </>
              ) : null}
            </dl>
            {errorSummary.lowOpacityFrames > 0 ? (
              <p className="accuracy-note">
                {errorSummary.lowOpacityFrames} near-invisible frame(s) held position and scale while measuring opacity.
              </p>
            ) : null}
          </div>
        ) : null}

        {optionalDrawer}

        <details className="drawer">
          <summary className="drawer-summary">
            <span>Tracking details</span>
            <IconChevron size={14} className="drawer-chevron" />
          </summary>
          <div className="drawer-body">
            <dl className="tracking-meta">
              <div className="tracking-meta-row">
                <dt>Confidence (min / med)</dt>
                <dd className="mono-num">
                  {Math.round(trackingResult.minConfidence * 100)}% /{' '}
                  {Math.round(trackingResult.medianConfidence * 100)}%
                </dd>
              </div>
              <div className="tracking-meta-row">
                <dt>Box size</dt>
                <dd className="mono-num">
                  {refBox ? `${refBox.width} × ${refBox.height} px` : 'not measured'}
                </dd>
              </div>
              <div className="tracking-meta-row">
                <dt>Low-opacity held</dt>
                <dd className="mono-num">{trackingResult.lowOpacityFrameIndices.length} frames</dd>
              </div>
              <div className="tracking-meta-row">
                <dt>Track time</dt>
                <dd className="mono-num">{Math.round(trackingResult.elapsedMs)} ms</dd>
              </div>
              {trackingResult.maskKeptFraction !== null ? (
                <div className="tracking-meta-row">
                  <dt>Mask kept pixels</dt>
                  <dd className="mono-num">{Math.round(trackingResult.maskKeptFraction * 100)}%</dd>
                </div>
              ) : null}
            </dl>

            <label className="checkbox-row">
              <input type="checkbox" checked={showTrail} onChange={onToggleTrail} />
              <span>Show motion path on video</span>
            </label>
          </div>
        </details>
      </section>
    );
  }

  // Setup mode (before tracking runs).
  const step1Done = refBox !== null;
  return (
    <section className="rail-section" aria-label="Position, scale, and opacity tracking">
      <div className="step-block">
        <div className="rail-header">
          <div className="step-badge-title">
            <span className={step1Done ? 'step-circle step-circle-done' : 'step-circle'}>
              {step1Done ? '✓' : '1'}
            </span>
            <h2 className="inspector-title">Pick what moved</h2>
          </div>
          {refBox && refFrameIndex !== null ? (
            <button
              type="button"
              className="inline-link-button"
              onClick={() => onJumpToFrame(refFrameIndex)}
            >
              Frame {refFrameIndex + 1}
            </button>
          ) : null}
        </div>

        <p className="tracking-hint">
          Go to a sharp resting frame, then drag a box around the moving button, card, or modal.
        </p>

        <div className="compact-action-row">
          <button
            type="button"
            className={
              isDrawingBox || !step1Done
                ? 'primary-button button-compact button-full'
                : 'ghost-button button-compact button-full'
            }
            aria-pressed={isDrawingBox}
            disabled={isTracking}
            onClick={onToggleDrawBox}
          >
            <IconCrosshair size={14} />
            <span>{isDrawingBox ? 'Cancel draw' : refBox ? 'Redraw box' : 'Draw box'}</span>
          </button>

          {refBox ? (
            <button
              type="button"
              className="ghost-button button-compact"
              disabled={isTracking}
              onClick={onClearSelection}
            >
              <IconTrash size={13} />
              <span>Clear</span>
            </button>
          ) : null}
        </div>

        {optionalDrawer}
      </div>

      <hr className="step-divider" />

      <div className="step-block">
        <div className="rail-header">
          <div className="step-badge-title">
            <span className="step-circle">2</span>
            <h2 className="inspector-title">Measure motion</h2>
          </div>
        </div>

        <div className="tracking-run-row">
          <button
            type="button"
            className="primary-button button-full"
            disabled={!refBox || isTracking}
            onClick={onTrackPosition}
          >
            <IconActivity size={15} />
            <span>{isTracking ? 'Measuring' : 'Track position'}</span>
          </button>
          {isTracking ? (
            <button type="button" className="ghost-button" onClick={onCancelTracking}>
              Cancel
            </button>
          ) : null}
        </div>

        {isTracking ? (
          <div className="lab-progress-wrap" role="status" aria-live="polite">
            <progress className="load-progress" value={trackingProgress?.fraction ?? 0.05} max={1} />
            <span className="loading-detail">{trackingProgress?.detail ?? 'Preparing tracker'}</span>
          </div>
        ) : null}

        {trackingError ? (
          <div className="alert-banner alert-compact" role="alert">
            <p className="alert-message">{trackingError}</p>
          </div>
        ) : null}
      </div>
    </section>
  );
}
