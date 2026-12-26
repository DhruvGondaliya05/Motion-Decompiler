import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { buildCssExport } from '../fitting/cssExport';
import {
  CURVE_TARGET_PCT,
  SPRING_PARAM_TARGET_PCT,
  computeFitBenchmark,
} from '../fitting/fitMetrics';
import type { AxisFitResult, CssExportSettings, FitChoice, MotionFitResult } from '../fitting/types';
import type { GroundTruthManifest } from '../lab/types';

interface ExportPanelProps {
  readonly motionFit: MotionFitResult;
  readonly activeAxis: AxisFitResult;
  readonly selectedChoice: FitChoice;
  readonly settings: CssExportSettings;
  readonly groundTruth: GroundTruthManifest | null;
  readonly medianFrameGapMs: number | null;
  readonly onSelectChoice: (choice: FitChoice) => void;
  readonly onChangeSettings: (next: CssExportSettings) => void;
}

export function ExportPanel({
  motionFit,
  activeAxis,
  selectedChoice,
  settings,
  groundTruth,
  medianFrameGapMs,
  onSelectChoice,
  onChangeSettings,
}: ExportPanelProps) {
  const [copied, setCopied] = useState(false);
  const [replayCount, setReplayCount] = useState(0);
  const previewDotRef = useRef<HTMLDivElement | null>(null);
  const animationRef = useRef<Animation | null>(null);

  const exported = useMemo(
    () => buildCssExport(motionFit, selectedChoice, settings),
    [motionFit, selectedChoice, settings],
  );

  const benchmark = useMemo(
    () =>
      groundTruth
        ? computeFitBenchmark(activeAxis, selectedChoice, groundTruth, medianFrameGapMs)
        : null,
    [activeAxis, groundTruth, medianFrameGapMs, selectedChoice],
  );

  // Run the actual exported CSS easing via the browser's Web Animations API
  // so live preview needs zero inline <style> injection (strict CSP safe).
  useEffect(() => {
    const el = previewDotRef.current;
    if (!el) return;
    animationRef.current?.cancel();

    const p = exported.preview;
    const travelX = p.distanceXCssPx !== 0 ? (p.distanceXCssPx > 0 ? 150 : -150) : 0;
    const travelY = p.distanceYCssPx !== 0 && p.distanceXCssPx === 0 ? (p.distanceYCssPx > 0 ? 32 : -32) : 0;

    try {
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
    } catch {
      animationRef.current = null;
    }

    return () => {
      animationRef.current?.cancel();
    };
  }, [exported.preview, replayCount]);

  const handleCopy = useCallback(async () => {
    try {
      await navigator.clipboard.writeText(exported.code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  }, [exported.code]);

  const { bezier, spring, linear, recommendation, recommendationReason } = activeAxis;

  return (
    <section className="export-panel" aria-label="Fitted result and CSS export">
      <div className="tracking-header">
        <h2 className="inspector-title">Fit & CSS export</h2>
        <span className="timing-badge" data-testid="fit-recommendation">
          Rec: {recommendation === 'bezier' ? 'Bezier' : recommendation === 'spring' ? 'Spring' : 'linear()'}
        </span>
      </div>

      <p className="tracking-hint">{recommendationReason}</p>

      <div className="candidate-list" role="group" aria-label="Compare curve fits">
        <button
          type="button"
          className="candidate-card"
          aria-pressed={selectedChoice === 'bezier'}
          onClick={() => onSelectChoice('bezier')}
        >
          <div className="candidate-top">
            <span className="candidate-name">
              Cubic-bezier {recommendation === 'bezier' ? '★' : ''}
            </span>
            <span className="mono-num candidate-err">
              {bezier.avgErrorPct.toFixed(2)}% avg
            </span>
          </div>
          <span className="candidate-params">
            ({bezier.x1.toFixed(2)}, {bezier.y1.toFixed(2)}, {bezier.x2.toFixed(2)},{' '}
            {bezier.y2.toFixed(2)}) · {(bezier.durationSec * 1000).toFixed(0)} ms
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
              Spring (m=1) {recommendation === 'spring' ? '★' : ''}
            </span>
            <span className="mono-num candidate-err">
              {spring.avgErrorPct.toFixed(2)}% avg
            </span>
          </div>
          <span className="candidate-params">
            k={spring.stiffness.toFixed(1)}, c={spring.damping.toFixed(1)}, ζ=
            {spring.dampingRatio.toFixed(2)} · settle {(spring.settleDurationSec * 1000).toFixed(0)} ms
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
                CSS linear() {recommendation === 'linear' ? '★' : ''}
              </span>
              <span className="mono-num candidate-err">
                {linear.avgErrorPct.toFixed(2)}% avg
              </span>
            </div>
            <span className="candidate-params">
              {linear.stops.length} simplified stops · {(linear.durationSec * 1000).toFixed(0)} ms
            </span>
          </button>
        ) : null}
      </div>

      <p className="honesty-note">
        Different settings can produce nearly identical curves.
      </p>

      <div className="unit-controls">
        <div className="unit-row">
          <span className="unit-label">Recording scale</span>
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
          <span className="unit-label">Slow-motion</span>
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

      <div className="preview-box">
        <div className="preview-box-header">
          <span className="unit-label">Live CSS preview ({exported.preview.label})</span>
          <button
            type="button"
            className="ghost-button button-compact"
            onClick={() => setReplayCount((c) => c + 1)}
          >
            Replay
          </button>
        </div>
        <div className="preview-track">
          <div
            ref={previewDotRef}
            className="preview-puck"
            data-testid="css-preview-puck"
          />
        </div>
      </div>

      <div className="code-block-wrap">
        <div className="code-block-header">
          <span className="unit-label">CSS</span>
          <button
            type="button"
            className="ghost-button button-compact"
            onClick={() => void handleCopy()}
          >
            {copied ? 'Copied!' : 'Copy CSS'}
          </button>
        </div>
        <pre className="code-block" data-testid="css-export-code">
          <code>{exported.code}</code>
        </pre>
      </div>

      {benchmark ? (
        <div
          className="accuracy-card"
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
                {benchmark.durationErrorMs.toFixed(1)} ms ({benchmark.durationErrorFrames.toFixed(2)}f)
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
