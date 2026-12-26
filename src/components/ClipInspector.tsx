import { formatCurveSummary } from '../lab/curves';
import type { GroundTruthManifest } from '../lab/types';
import type { ClipMetadata } from '../video/types';
import { formatBytes, formatCodecLabel, formatSeconds } from '../video/validation';

interface ClipInspectorProps {
  readonly metadata: ClipMetadata;
  readonly groundTruth: GroundTruthManifest | null;
  readonly onOpenTestLab: () => void;
}

export function ClipInspector({ metadata, groundTruth, onOpenTestLab }: ClipInspectorProps) {
  const { timing } = metadata;
  const showsCodedSize =
    metadata.codedWidth !== metadata.displayWidth ||
    metadata.codedHeight !== metadata.displayHeight;

  return (
    <aside className="inspector" aria-label="Clip details">
      <div className="inspector-header">
        <h2 className="inspector-title">Clip inspector</h2>
        <span
          className="timing-badge"
          data-vfr={timing.isVariableFrameRate ? 'true' : 'false'}
          data-testid="timing-badge"
        >
          {timing.isVariableFrameRate ? 'Variable rate' : 'Steady rate'}
        </span>
      </div>

      {groundTruth ? (
        <div className="truth-attached-card" data-testid="ground-truth-badge">
          <p className="truth-attached-title">Test Lab · ground truth attached</p>
          <p className="truth-attached-detail">{formatCurveSummary(groundTruth.curve)}</p>
          <button type="button" className="inline-link-button" onClick={onOpenTestLab}>
            Back to Test Lab
          </button>
        </div>
      ) : null}

      {metadata.warnings.length > 0 ? (
        <div className="warnings-list" role="region" aria-label="Clip warnings">
          {metadata.warnings.map((warning) => (
            <div key={warning.code} className="warning-card" data-code={warning.code}>
              <p className="warning-title">{warning.title}</p>
              <p className="warning-detail">{warning.detail}</p>
            </div>
          ))}
        </div>
      ) : null}

      <dl className="inspector-list">
        <div className="inspector-row">
          <dt>File</dt>
          <dd className="mono-wrap" title={metadata.fileName}>
            {metadata.fileName}
          </dd>
        </div>
        <div className="inspector-row">
          <dt>Size</dt>
          <dd className="mono-num">{formatBytes(metadata.fileSizeBytes)}</dd>
        </div>
        <div className="inspector-row">
          <dt>Container</dt>
          <dd>{metadata.containerFormat}</dd>
        </div>
        <div className="inspector-row">
          <dt>Codec</dt>
          <dd className="mono-wrap">{formatCodecLabel(metadata)}</dd>
        </div>
        <div className="inspector-row">
          <dt>Dimensions</dt>
          <dd className="mono-num">
            {metadata.displayWidth} × {metadata.displayHeight} px
          </dd>
        </div>
        {showsCodedSize ? (
          <div className="inspector-row">
            <dt>Stored pixels</dt>
            <dd className="mono-num">
              {metadata.codedWidth} × {metadata.codedHeight} px
            </dd>
          </div>
        ) : null}
        <div className="inspector-row">
          <dt>Rotation</dt>
          <dd className="mono-num">{metadata.rotation}°</dd>
        </div>
        <div className="inspector-row">
          <dt>Duration</dt>
          <dd className="mono-num">{formatSeconds(metadata.durationSec)}</dd>
        </div>
        <div className="inspector-row">
          <dt>Frames</dt>
          <dd className="mono-num">{metadata.frameCount}</dd>
        </div>
        <div className="inspector-row">
          <dt>Frame gap</dt>
          <dd className="mono-num">
            {timing.minGapMs !== null && timing.medianGapMs !== null && timing.maxGapMs !== null
              ? `${timing.minGapMs.toFixed(1)} / ${timing.medianGapMs.toFixed(1)} / ${timing.maxGapMs.toFixed(1)} ms`
              : 'not measured'}
          </dd>
        </div>
        <div className="inspector-row">
          <dt>Avg rate (info)</dt>
          <dd className="mono-num">
            {timing.averageFps !== null ? `${timing.averageFps.toFixed(1)} fps` : 'not measured'}
          </dd>
        </div>
      </dl>

      <p className="inspector-note">
        Average fps is shown for reference only. Frame timing always uses each frame’s real
        timestamp from the file.
      </p>
      <p className="inspector-note">
        Full-resolution frames decode on demand in a background worker and close immediately after
        drawing to keep memory low.
      </p>
    </aside>
  );
}
