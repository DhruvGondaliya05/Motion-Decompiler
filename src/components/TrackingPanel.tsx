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
  readonly onToggleDrawBox: () => void;
  readonly onClearSelection: () => void;
  readonly onToggleEmptyFrame: () => void;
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
  onToggleDrawBox,
  onClearSelection,
  onToggleEmptyFrame,
  onToggleTrackScale,
  onTrackPosition,
  onCancelTracking,
  onRetrackFromCurrent,
  onJumpToFrame,
  onToggleTrail,
}: TrackingPanelProps) {
  const currentAnchor = manualAnchors.find((item) => item.frameIndex === currentFrameIndex);
  const errorSummary =
    trackingResult && groundTruth
      ? computePositionErrorSummary(trackingResult.points, groundTruth)
      : null;
  const scaleOpacityErrors =
    trackingResult && groundTruth
      ? computeScaleOpacityErrorSummary(trackingResult.points, groundTruth)
      : null;

  const hasOpacityTruth =
    groundTruth !== null && groundTruth.from.opacity !== groundTruth.to.opacity;
  const hasScaleTruth =
    groundTruth !== null && groundTruth.from.scale !== groundTruth.to.scale;

  const step1Done = refBox !== null;
  const step2Done = trackingResult !== null;

  return (
    <section className="tracking-panel" aria-label="Position, scale, and opacity tracking">
      <div className="step-block">
        <div className="tracking-header">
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

        <div className="tracking-actions">
          <button
            type="button"
            className={
              isDrawingBox
                ? 'primary-button button-compact button-full'
                : !step1Done
                  ? 'primary-button button-compact button-full'
                  : 'ghost-button button-full'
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
              <IconTrash size={14} />
              <span>Clear</span>
            </button>
          ) : null}
        </div>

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
              Measures even growing/shrinking around the item’s centre.
            </p>
          </div>
        </details>
      </div>

      <hr className="step-divider" />

      <div className="step-block">
        <div className="tracking-header">
          <div className="step-badge-title">
            <span className={step2Done ? 'step-circle step-circle-done' : 'step-circle'}>
              {step2Done ? '✓' : '2'}
            </span>
            <h2 className="inspector-title">Measure motion</h2>
          </div>
          {trackingResult ? (
            <span
              className="timing-badge"
              data-low={trackingResult.lowConfidenceFrameIndices.length > 0 ? 'true' : 'false'}
            >
              {trackingResult.lowConfidenceFrameIndices.length > 0
                ? `${trackingResult.lowConfidenceFrameIndices.length} low`
                : 'All confident'}
            </span>
          ) : null}
        </div>

        <div className="tracking-run-row">
          <button
            type="button"
            className="primary-button button-full"
            disabled={!refBox || isTracking}
            onClick={onTrackPosition}
          >
            {trackingResult ? <IconRefresh size={15} /> : <IconActivity size={15} />}
            <span>{isTracking ? 'Measuring…' : trackingResult ? 'Track again' : 'Track position'}</span>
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
            <span className="loading-detail">{trackingProgress?.detail ?? 'Preparing tracker…'}</span>
          </div>
        ) : null}

        {trackingError ? (
          <div className="alert-banner alert-compact" role="alert">
            <p className="alert-message">{trackingError}</p>
          </div>
        ) : null}

        {trackingResult ? (
          <div className="tracking-summary">
            {trackingResult.lowConfidenceFrameIndices.length === 0 ? (
              <div className="status-banner-ok">
                <IconCheck size={15} />
                <span>Tracked cleanly across all {trackingResult.points.length} frames.</span>
              </div>
            ) : (
              <div className="low-conf-box">
                <p className="low-conf-title">
                  {trackingResult.lowConfidenceFrameIndices.length} frame(s) need a check (drag the box on the video to fix):
                </p>
                <div className="low-conf-chips">
                  {trackingResult.lowConfidenceFrameIndices.slice(0, 12).map((frameIdx) => (
                    <button
                      key={frameIdx}
                      type="button"
                      className="low-conf-chip"
                      onClick={() => onJumpToFrame(frameIdx)}
                    >
                      F{frameIdx + 1}
                    </button>
                  ))}
                  {trackingResult.lowConfidenceFrameIndices.length > 12 ? (
                    <span className="mono-meta">
                      +{trackingResult.lowConfidenceFrameIndices.length - 12} more
                    </span>
                  ) : null}
                </div>
              </div>
            )}

            <div className="quick-pills-row">
              <div className="quick-pill">
                <span className="quick-pill-label">Size (scale)</span>
                <span className="quick-pill-value" data-testid="current-scale-value">
                  {trackingResult.trackScale && activeTrackPoint
                    ? `${activeTrackPoint.scale.toFixed(2)}×`
                    : '1.00× (scale off)'}
                </span>
              </div>
              <div className="quick-pill">
                <span className="quick-pill-label">Opacity</span>
                <span className="quick-pill-value" data-testid="current-opacity-value">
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
                className="accuracy-card"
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
                        <dt>Scale avg err</dt>
                        <dd className="mono-num" data-testid="avg-scale-err">
                          {scaleOpacityErrors.avgScaleError.toFixed(3)}×
                        </dd>
                      </div>
                      <div>
                        <dt>Scale worst err</dt>
                        <dd className="mono-num" data-testid="worst-scale-err">
                          {scaleOpacityErrors.worstScaleError.toFixed(3)}×
                        </dd>
                      </div>
                    </>
                  ) : null}
                  {hasOpacityTruth && scaleOpacityErrors && scaleOpacityErrors.matchedOpacityFrames > 0 ? (
                    <>
                      <div>
                        <dt>Opacity avg err</dt>
                        <dd className="mono-num" data-testid="avg-opacity-err">
                          {(scaleOpacityErrors.avgOpacityError * 100).toFixed(1)}%
                        </dd>
                      </div>
                      <div>
                        <dt>Opacity worst err</dt>
                        <dd className="mono-num" data-testid="worst-opacity-err">
                          {(scaleOpacityErrors.worstOpacityError * 100).toFixed(1)}%
                        </dd>
                      </div>
                    </>
                  ) : null}
                </dl>
                {errorSummary.lowOpacityFrames > 0 ? (
                  <p className="accuracy-note">
                    {errorSummary.lowOpacityFrames} near-invisible frame(s) held position/scale honestly while measuring opacity.
                  </p>
                ) : null}
              </div>
            ) : null}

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
                      {refBox ? `${refBox.width} × ${refBox.height} px` : '—'}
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
          </div>
        ) : null}
      </div>
    </section>
  );
}
