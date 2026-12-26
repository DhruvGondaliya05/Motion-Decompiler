import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  IconCheck,
  IconChevron,
  IconCopy,
  IconDownload,
  IconRefresh,
} from './Icons';
import { buildCssExport } from '../fitting/cssExport';
import {
  CURVE_TARGET_PCT,
  SPRING_PARAM_TARGET_PCT,
  computeFitBenchmark,
} from '../fitting/fitMetrics';
import { buildGsapExport } from '../fitting/gsapExport';
import { buildJsonExport } from '../fitting/jsonExport';
import { buildMotionExport } from '../fitting/motionExport';
import type {
  AxisFitResult,
  CssExportSettings,
  FitChoice,
  MotionFitResult,
} from '../fitting/types';
import type { GroundTruthManifest } from '../lab/types';
import type { TrackingResult } from '../tracking/types';
import type { ClipMetadata } from '../video/types';

type ExportFormat = 'css' | 'gsap' | 'motion' | 'json';

const EXPORT_TABS: readonly { readonly id: ExportFormat; readonly label: string }[] = [
  { id: 'css', label: 'CSS' },
  { id: 'gsap', label: 'GSAP' },
  { id: 'motion', label: 'Motion' },
  { id: 'json', label: 'JSON' },
];

const LazyGsapPreviewPuck = lazy(() => import('./GsapPreviewPuck'));
const LazyMotionPreviewPuck = lazy(() => import('./MotionPreviewPuck'));

interface ExportPanelProps {
  readonly metadata: ClipMetadata;
  readonly trackingResult: TrackingResult;
  readonly motionFit: MotionFitResult;
  readonly activeAxis: AxisFitResult | null;
  readonly selectedChoice: FitChoice;
  readonly settings: CssExportSettings;
  readonly groundTruth: GroundTruthManifest | null;
  readonly medianFrameGapMs: number | null;
  readonly onSelectChoice: (choice: FitChoice) => void;
  readonly onChangeSettings: (next: CssExportSettings) => void;
}

function buildDownloadFileName(clipFileName: string): string {
  const base = clipFileName.replace(/\.[^.]+$/, '').replace(/[^a-zA-Z0-9_-]+/g, '-');
  return `${base || 'clip'}-motion.json`;
}

export function ExportPanel({
  metadata,
  trackingResult,
  motionFit,
  activeAxis,
  selectedChoice,
  settings,
  groundTruth,
  medianFrameGapMs,
  onSelectChoice,
  onChangeSettings,
}: ExportPanelProps) {
  const [format, setFormat] = useState<ExportFormat>('css');
  const [copied, setCopied] = useState(false);
  const [replayCount, setReplayCount] = useState(0);
  const previewDotRef = useRef<HTMLDivElement | null>(null);
  const animationRef = useRef<Animation | null>(null);

  const cssExport = useMemo(
    () => buildCssExport(motionFit, selectedChoice, settings),
    [motionFit, selectedChoice, settings],
  );

  const gsapExport = useMemo(
    () => buildGsapExport(motionFit, selectedChoice, settings),
    [motionFit, selectedChoice, settings],
  );

  const motionExport = useMemo(
    () => buildMotionExport(motionFit, selectedChoice, settings),
    [motionFit, selectedChoice, settings],
  );

  const jsonCode = useMemo(
    () =>
      format === 'json'
        ? buildJsonExport({
            metadata,
            trackingResult,
            motion: motionFit,
            activeAxis,
            selectedChoice,
            settings,
            groundTruth,
          })
        : '',
    [activeAxis, format, groundTruth, metadata, motionFit, selectedChoice, settings, trackingResult],
  );

  const activeCode =
    format === 'css'
      ? cssExport.code
      : format === 'gsap'
        ? gsapExport.code
        : format === 'motion'
          ? motionExport.code
          : jsonCode;

  const previewLabel =
    format === 'css'
      ? cssExport.preview.label
      : format === 'gsap'
        ? gsapExport.preview.label
        : format === 'motion'
          ? motionExport.preview.label
          : 'Fitted curve preview';

  const benchmark = useMemo(
    () =>
      groundTruth && activeAxis
        ? computeFitBenchmark(activeAxis, selectedChoice, groundTruth, medianFrameGapMs)
        : null,
    [activeAxis, groundTruth, medianFrameGapMs, selectedChoice],
  );

  useEffect(() => {
    if (!activeAxis || (format !== 'css' && format !== 'json')) {
      animationRef.current?.cancel();
      return;
    }

    const el = previewDotRef.current;
    if (!el) return;
    animationRef.current?.cancel();

    const p = cssExport.preview;
    const travelX = p.distanceXCssPx !== 0 ? (p.distanceXCssPx > 0 ? 150 : -150) : 0;
    const travelY =
      p.distanceYCssPx !== 0 && p.distanceXCssPx === 0 ? (p.distanceYCssPx > 0 ? 10 : -10) : 0;

    try {
      if (p.keyframes && p.keyframes.length >= 2) {
        animationRef.current = el.animate(
          p.keyframes.map((kf) => ({
            offset: kf.offset,
            translate: kf.translate,
            scale: kf.scale,
            opacity: kf.opacity,
            ...(kf.easing ? { easing: kf.easing } : {}),
          })),
          {
            duration: Math.max(80, p.durationMs),
            easing: 'linear',
            fill: 'forwards',
          },
        );
      } else {
        animationRef.current = el.animate(
          [
            {
              translate: '0px 0px',
              scale: String(p.scaleFrom),
              opacity: p.opacityFrom,
            },
            {
              translate: `${travelX}px ${travelY}px`,
              scale: String(p.scaleTo),
              opacity: p.opacityTo,
            },
          ],
          {
            duration: Math.max(80, p.durationMs),
            easing: p.easing,
            fill: 'forwards',
          },
        );
      }
    } catch {
      animationRef.current = null;
    }

    return () => {
      animationRef.current?.cancel();
    };
  }, [activeAxis, cssExport.preview, format, replayCount]);

  useEffect(() => {
    setCopied(false);
  }, [format, activeCode]);

  const handleCopy = useCallback(async () => {
    try {
      await navigator.clipboard.writeText(activeCode);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  }, [activeCode]);

  const handleDownloadJson = useCallback(() => {
    const content =
      jsonCode ||
      buildJsonExport({
        metadata,
        trackingResult,
        motion: motionFit,
        activeAxis,
        selectedChoice,
        settings,
        groundTruth,
      });
    const blob = new Blob([content], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = buildDownloadFileName(metadata.fileName);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }, [
    activeAxis,
    groundTruth,
    jsonCode,
    metadata,
    motionFit,
    selectedChoice,
    settings,
    trackingResult,
  ]);

  // Never leave the export panel silently empty when no code can be generated reliably.
  if (!activeAxis || motionFit.mode === 'unreliable' || motionFit.mode === 'none') {
    const isUnreliable = motionFit.mode === 'unreliable';
    const explanation = isUnreliable
      ? motionFit.unreliableReason ??
        'Tracking lost the element on too many frames and only saw tiny jitter, so code export is hidden.'
      : 'No movement, resizing, or fade change beyond tracking noise was detected across the clip.';

    return (
      <section className="rail-section" aria-label="Code export unavailable">
        <div className="rail-header">
          <div className="step-badge-title">
            <span className="step-circle">3</span>
            <h2 className="inspector-title">Copy your code</h2>
          </div>
          <span
            className="timing-badge"
            data-vfr={isUnreliable ? 'true' : 'false'}
            data-testid="export-hidden-badge"
          >
            {isUnreliable ? 'Hidden' : 'No motion'}
          </span>
        </div>

        <div
          className={isUnreliable ? 'warn-callout-box' : 'accuracy-block'}
          role="note"
          data-testid="export-hidden-reason"
        >
          <p className={isUnreliable ? 'warn-callout-title' : 'accuracy-title'}>
            {isUnreliable ? 'Code hidden — tracking unreliable' : 'No exportable motion found'}
          </p>
          <p className={isUnreliable ? 'warn-callout-body' : 'tracking-subnote'}>{explanation}</p>
        </div>

        {motionFit.notes.filter((n) => n !== explanation).length > 0 ? (
          <ul className="fit-notes-list">
            {motionFit.notes
              .filter((n) => n !== explanation)
              .map((note) => (
                <li key={note}>{note}</li>
              ))}
          </ul>
        ) : null}
      </section>
    );
  }

  const { bezier, spring, linear, recommendation, recommendationReason } = activeAxis;
  const activeTabLabel = EXPORT_TABS.find((t) => t.id === format)?.label ?? 'CSS';
  const measuredAxesLabel = [
    motionFit.xAxis ? 'X' : null,
    motionFit.yAxis ? 'Y' : null,
    motionFit.scaleAxis ? 'Scale' : null,
    motionFit.opacityAxis ? 'Opacity' : null,
  ]
    .filter((item): item is string => item !== null)
    .join(', ');

  return (
    <section className="rail-section" aria-label="Fitted result and code export">
      <div className="rail-header">
        <div className="step-badge-title">
          <span className="step-circle">3</span>
          <h2 className="inspector-title">Copy your code</h2>
        </div>
        <div className="export-header-badges">
          {motionFit.mode === 'round-trip' ? (
            <span className="timing-badge" data-testid="round-trip-badge">
              Round-trip
            </span>
          ) : null}
          {motionFit.isPartial ? (
            <span className="timing-badge" data-vfr="true" data-testid="partial-export-badge">
              Partial
            </span>
          ) : null}
          <span className="timing-badge" data-testid="fit-recommendation">
            Rec:{' '}
            {recommendation === 'bezier'
              ? 'Bezier'
              : recommendation === 'spring'
                ? 'Spring'
                : 'linear()'}
          </span>
        </div>
      </div>

      {motionFit.isPartial && motionFit.partialReason ? (
        <div className="warn-callout-box" role="note" data-testid="partial-motion-warning">
          <p className="warn-callout-title">Partial estimate</p>
          <p className="warn-callout-body">{motionFit.partialReason}</p>
        </div>
      ) : null}

      <p className="tracking-hint">{recommendationReason}</p>

      <div className="export-tabs" role="tablist" aria-label="Export format">
        {EXPORT_TABS.map((tab) => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            className="export-tab"
            aria-selected={format === tab.id}
            onClick={() => {
              setFormat(tab.id);
              setReplayCount((c) => c + 1);
            }}
          >
            {tab.label}
          </button>
        ))}
      </div>

      <div className="preview-box">
        <div className="preview-box-header">
          <span className="unit-label">Live preview ({previewLabel})</span>
          <button
            type="button"
            className="ghost-button button-compact"
            onClick={() => setReplayCount((c) => c + 1)}
          >
            <IconRefresh size={13} />
            <span>Replay</span>
          </button>
        </div>
        <div className="preview-track">
          {format === 'gsap' ? (
            <Suspense
              fallback={<div className="preview-puck preview-puck-loading" aria-label="Loading GSAP" />}
            >
              <LazyGsapPreviewPuck spec={gsapExport.preview} replayKey={replayCount} />
            </Suspense>
          ) : format === 'motion' ? (
            <Suspense
              fallback={
                <div className="preview-puck preview-puck-loading" aria-label="Loading Motion" />
              }
            >
              <LazyMotionPreviewPuck spec={motionExport.preview} replayKey={replayCount} />
            </Suspense>
          ) : (
            <div
              ref={previewDotRef}
              className="preview-puck"
              data-testid={format === 'css' ? 'css-preview-puck' : 'json-preview-puck'}
            />
          )}
        </div>
        {format === 'json' ? (
          <p className="export-subnote">
            {trackingResult.points.length} frames, axes: {measuredAxesLabel || 'none'}, opacity:{' '}
            {trackingResult.emptyFrameIndex !== null ? 'measured' : 'null (not measured)'}
          </p>
        ) : format === 'gsap' ? (
          <p className="export-subnote">
            Runs GSAP + CustomEase locally (GSAP Standard No-Charge license).
          </p>
        ) : format === 'motion' ? (
          <p className="export-subnote">
            Runs motion/react locally (MIT license).
          </p>
        ) : null}
      </div>

      <div className="code-block-wrap">
        <div className="code-block-header">
          <span className="unit-label">
            {motionFit.isPartial ? `Partial ${activeTabLabel} snippet` : `${activeTabLabel} snippet`}
          </span>
          <div className="code-block-actions">
            {format === 'json' ? (
              <button
                type="button"
                className="ghost-button button-compact"
                onClick={handleDownloadJson}
              >
                <IconDownload size={13} />
                <span>Download JSON</span>
              </button>
            ) : null}
            <button
              type="button"
              className="ghost-button button-compact"
              onClick={() => void handleCopy()}
            >
              {copied ? <IconCheck size={13} /> : <IconCopy size={13} />}
              <span>{copied ? 'Copied!' : `Copy ${activeTabLabel}`}</span>
            </button>
          </div>
        </div>
        <pre
          className="code-block"
          data-testid={format === 'css' ? 'css-export-code' : `${format}-export-code`}
        >
          <code>{activeCode}</code>
        </pre>
      </div>

      <details className="drawer">
        <summary className="drawer-summary">
          <span>Compare curves &amp; adjust speed/scale</span>
          <IconChevron size={14} className="drawer-chevron" />
        </summary>
        <div className="drawer-body">
          <div className="candidate-list" role="group" aria-label="Compare curve fits">
            <button
              type="button"
              className="candidate-card"
              aria-pressed={selectedChoice === 'bezier'}
              onClick={() => onSelectChoice('bezier')}
            >
              <div className="candidate-top">
                <span className="candidate-name">
                  Smooth curve (bezier){recommendation === 'bezier' ? ' — best fit' : ''}
                </span>
                <span className="mono-num candidate-err">
                  {bezier.avgErrorPct.toFixed(2)}% err
                </span>
              </div>
              <span className="candidate-params">
                ({bezier.x1.toFixed(2)}, {bezier.y1.toFixed(2)}, {bezier.x2.toFixed(2)},{' '}
                {bezier.y2.toFixed(2)}), {(bezier.durationSec * 1000).toFixed(0)} ms
              </span>
            </button>

            <button
              type="button"
              className="candidate-card"
              aria-pressed={selectedChoice === 'spring'}
              onClick={() => onSelectChoice('spring')}
            >
              <div className="candidate-top">
                <span className="candidate-name">
                  Spring (physics){recommendation === 'spring' ? ' — best fit' : ''}
                </span>
                <span className="mono-num candidate-err">
                  {spring.avgErrorPct.toFixed(2)}% err
                </span>
              </div>
              <span className="candidate-params">
                stiffness {spring.stiffness.toFixed(1)}, damping {spring.damping.toFixed(1)}, mass 1,{' '}
                {(spring.settleDurationSec * 1000).toFixed(0)} ms
              </span>
            </button>

            {recommendation === 'linear' || selectedChoice === 'linear' ? (
              <button
                type="button"
                className="candidate-card"
                aria-pressed={selectedChoice === 'linear'}
                onClick={() => onSelectChoice('linear')}
              >
                <div className="candidate-top">
                  <span className="candidate-name">
                    Measured path (linear()){recommendation === 'linear' ? ' — best fit' : ''}
                  </span>
                  <span className="mono-num candidate-err">
                    {linear.avgErrorPct.toFixed(2)}% err
                  </span>
                </div>
                <span className="candidate-params">
                  {linear.stops.length} simplified stops, {(linear.durationSec * 1000).toFixed(0)} ms
                </span>
              </button>
            ) : null}
          </div>

          <p className="honesty-note">
            Higher stiffness feels snappier; lower damping feels bouncier. Different settings can
            trace nearly identical curves.
          </p>

          <div className="unit-controls">
            <div className="unit-row">
              <span className="unit-label">Screen scale (Retina / phone)</span>
              <div className="zoom-control" role="group" aria-label="Recording scale">
                {([1, 2, 3] as const).map((s) => (
                  <button
                    key={s}
                    type="button"
                    className="zoom-button"
                    aria-pressed={settings.recordingScale === s}
                    onClick={() => onChangeSettings({ ...settings, recordingScale: s })}
                  >
                    {s}×
                  </button>
                ))}
              </div>
            </div>
            <div className="unit-row">
              <span className="unit-label">Recorded in slow-mo</span>
              <div className="zoom-control" role="group" aria-label="Slow-motion factor">
                {([1, 2, 4] as const).map((f) => (
                  <button
                    key={f}
                    type="button"
                    className="zoom-button"
                    aria-pressed={settings.slowMoFactor === f}
                    onClick={() => onChangeSettings({ ...settings, slowMoFactor: f })}
                  >
                    {f}×
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      </details>

      <details className="drawer">
        <summary className="drawer-summary">
          <span>How this clip was solved</span>
          <IconChevron size={14} className="drawer-chevron" />
        </summary>
        <div className="drawer-body">
          <ol className="how-solved-list">
            <li>
              <strong>1. Read real frame times:</strong> Scanned {metadata.frameCount} frames using
              their measured timestamps ({metadata.timing.isVariableFrameRate ? 'variable' : 'steady'}{' '}
              rate).
            </li>
            <li>
              <strong>2. Matched your box:</strong> Tracked pixels against your reference box across
              every frame (median confidence {Math.round(trackingResult.medianConfidence * 100)}%).
            </li>
            <li>
              <strong>3. Fitted the simplest curve:</strong> Tested smooth bezier, damped spring,
              and measured path models and highlighted{' '}
              {recommendation === 'bezier'
                ? 'smooth bezier'
                : recommendation === 'spring'
                  ? 'damped spring'
                  : 'measured linear() path'}
              .
            </li>
          </ol>
        </div>
      </details>

      {benchmark ? (
        <div
          className="accuracy-block"
          data-pass={
            benchmark.passedCurveTarget &&
            benchmark.passedDurationTarget &&
            (benchmark.passedSpringTarget ?? true)
              ? 'true'
              : 'false'
          }
          data-testid="fit-benchmark-card"
        >
          <div className="accuracy-header">
            <span className="accuracy-title">Fit vs. true curve</span>
            <span className="accuracy-verdict" data-testid="fit-benchmark-verdict">
              {benchmark.passedCurveTarget && benchmark.passedDurationTarget
                ? `≤ ${CURVE_TARGET_PCT}% / ≤ 1f`
                : 'See misses'}
            </span>
          </div>
          <dl className="accuracy-stats">
            <div>
              <dt>Curve worst err</dt>
              <dd className="mono-num" data-testid="bench-curve-err">
                {benchmark.worstCurveErrorPct.toFixed(2)}%
              </dd>
            </div>
            <div>
              <dt>Duration err</dt>
              <dd className="mono-num" data-testid="bench-duration-err">
                {benchmark.durationErrorMs.toFixed(1)} ms ({benchmark.durationErrorFrames.toFixed(2)}
                f)
              </dd>
            </div>
            {benchmark.stiffnessErrorPct !== null && benchmark.dampingErrorPct !== null ? (
              <>
                <div>
                  <dt>Stiffness err (≤{SPRING_PARAM_TARGET_PCT}%)</dt>
                  <dd className="mono-num" data-testid="bench-k-err">
                    {benchmark.stiffnessErrorPct.toFixed(1)}%
                  </dd>
                </div>
                <div>
                  <dt>Damping err (≤{SPRING_PARAM_TARGET_PCT}%)</dt>
                  <dd className="mono-num" data-testid="bench-c-err">
                    {benchmark.dampingErrorPct.toFixed(1)}%
                  </dd>
                </div>
              </>
            ) : null}
          </dl>
        </div>
      ) : null}
    </section>
  );
}
