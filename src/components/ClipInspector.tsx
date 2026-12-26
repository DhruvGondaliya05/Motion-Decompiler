import { IconChevron } from './Icons';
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
    <aside className="rail-section rail-section-last" aria-label="Clip details">
      <div className="rail-header">
        <h2 className="inspector-title">Video file</h2>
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
          <p className="truth-attached-title">Practice clip (known answer attached)</p>
          <p className="truth-attached-detail">{formatCurveSummary(groundTruth.curve)}</p>
          <button type="button" className="inline-link-button" onClick={onOpenTestLab}>
            Browse practice clips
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

      <details className="drawer">
        <summary className="drawer-summary">
          <span>
            {metadata.displayWidth} × {metadata.displayHeight}, {formatSeconds(metadata.durationSec)},{' '}
            {metadata.frameCount} frames
          </span>
          <IconChevron size={14} className="drawer-chevron" />
        </summary>
        <div className="drawer-body">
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
              <dt>Format</dt>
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
              <dt>Frame gap</dt>
              <dd className="mono-num">
                {timing.minGapMs !== null && timing.medianGapMs !== null && timing.maxGapMs !== null
                  ? `${timing.minGapMs.toFixed(1)} / ${timing.medianGapMs.toFixed(1)} / ${timing.maxGapMs.toFixed(1)} ms`
                  : 'not measured'}
              </dd>
            </div>
            <div className="inspector-row">
              <dt>Avg rate</dt>
              <dd className="mono-num">
                {timing.averageFps !== null ? `${timing.averageFps.toFixed(1)} fps` : 'not measured'}
              </dd>
            </div>
          </dl>

          <p className="inspector-note">
            Motion timing always uses each frame’s real timestamp from the file rather than an
            assumed constant frame rate.
          </p>
        </div>
      </details>
    </aside>
  );
}
