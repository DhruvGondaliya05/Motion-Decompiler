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

  return (
    <section className="tracking-panel" aria-label="Position, scale, and opacity tracking">
      <div className="tracking-header">
        <h2 className="inspector-title">Track element</h2>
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

      <p className="tracking-hint">
        Scrub to a crisp resting frame, draw a tight box around one element, then run tracking.
      </p>

      <div className="tracking-actions">
        <button
          type="button"
          className={isDrawingBox ? 'primary-button button-compact' : 'ghost-button'}
          aria-pressed={isDrawingBox}
          disabled={isTracking}
          onClick={onToggleDrawBox}
        >
          {isDrawingBox ? 'Cancel draw' : refBox ? 'Redraw box' : 'Draw box'}
        </button>

        <button
          type="button"
          className="ghost-button"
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

        {refBox ? (
          <button
            type="button"
            className="ghost-button"
            disabled={isTracking}
            onClick={onClearSelection}
          >
            Clear
          </button>
        ) : null}
      </div>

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
        Version 1 measures uniform scale about the element’s centre. Opacity needs an empty frame;
        otherwise it shows “not measured”.
      </p>

      {refBox && refFrameIndex !== null ? (
        <dl className="tracking-meta">
          <div className="tracking-meta-row">
            <dt>Reference frame</dt>
            <dd className="mono-num">
              <button
                type="button"
                className="inline-link-button"
                onClick={() => onJumpToFrame(refFrameIndex)}
              >
                Frame {refFrameIndex + 1}
              </button>
            </dd>
          </div>
          <div className="tracking-meta-row">
            <dt>Box size</dt>
            <dd className="mono-num">
              {refBox.width} × {refBox.height} px
            </dd>
          </div>
          <div className="tracking-meta-row">
            <dt>Empty background</dt>
            <dd className="mono-num">
              {emptyFrameIndex !== null ? (
                <button
                  type="button"
                  className="inline-link-button"
                  onClick={() => onJumpToFrame(emptyFrameIndex)}
                >
                  Frame {emptyFrameIndex + 1}
                </button>
              ) : (
                'none (opacity not measured)'
              )}
            </dd>
          </div>
        </dl>
      ) : null}

      <div className="tracking-run-row">
        <button
          type="button"
          className="primary-button button-full"
          disabled={!refBox || isTracking}
          onClick={onTrackPosition}
        >
          {isTracking ? 'Tracking…' : trackingResult ? 'Track again' : 'Track position'}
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
          <dl className="tracking-meta">
            <div className="tracking-meta-row">
              <dt>Current scale</dt>
              <dd className="mono-num" data-testid="current-scale-value">
                {trackingResult.trackScale && activeTrackPoint
                  ? `${activeTrackPoint.scale.toFixed(2)}×`
                  : '1.00× (scale off)'}
              </dd>
            </div>
            <div className="tracking-meta-row">
              <dt>Current opacity</dt>
              <dd className="mono-num" data-testid="current-opacity-value">
                {activeTrackPoint && activeTrackPoint.opacity !== null
                  ? `${Math.round(activeTrackPoint.opacity * 100)}%`
                  : 'not measured'}
              </dd>
            </div>
            <div className="tracking-meta-row">
              <dt>Confidence (min / med)</dt>
              <dd className="mono-num">
                {Math.round(trackingResult.minConfidence * 100)}% /{' '}
                {Math.round(trackingResult.medianConfidence * 100)}%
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
            <span>Show motion trail</span>
          </label>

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

          {trackingResult.lowConfidenceFrameIndices.length > 0 ? (
            <div className="low-conf-box">
              <p className="low-conf-title">Low-confidence frames (drag box to fix):</p>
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
        </div>
      ) : null}
    </section>
  );
}
