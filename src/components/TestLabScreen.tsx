import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CATEGORY_LABELS,
  CATEGORY_ORDER,
  TEST_CASES,
  getTestCaseById,
} from '../lab/cases';
import {
  evaluateCaseAtTime,
  formatCurveSummary,
  getDampingRatio,
  getTotalDurationSec,
} from '../lab/curves';
import { createBackgroundCanvas, drawTestFrame } from '../lab/render';
import type { GeneratedTestClip, TestCaseDefinition } from '../lab/types';
import { formatBytes } from '../video/validation';
import { CurvePreviewSvg } from './CurvePreviewSvg';

interface TestLabScreenProps {
  readonly onOpenGeneratedClip: (generated: GeneratedTestClip) => void;
}

export function TestLabScreen({ onOpenGeneratedClip }: TestLabScreenProps) {
  const [selectedId, setSelectedId] = useState<string>(TEST_CASES[0]!.id);
  const selectedCase: TestCaseDefinition =
    getTestCaseById(selectedId) ?? TEST_CASES[0]!;

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const backgroundRef = useRef<HTMLCanvasElement | null>(null);
  const [replayCounter, setReplayCounter] = useState(0);
  const [markerU, setMarkerU] = useState<number>(0);

  const [isGenerating, setIsGenerating] = useState(false);
  const [genProgress, setGenProgress] = useState(0);
  const [genDetail, setGenDetail] = useState('');
  const [genError, setGenError] = useState<string | null>(null);
  const [lastGenerated, setLastGenerated] = useState<GeneratedTestClip | null>(null);

  const totalDurationSec = getTotalDurationSec(selectedCase);

  const groupedCases = useMemo(
    () =>
      CATEGORY_ORDER.map((category) => ({
        category,
        label: CATEGORY_LABELS[category],
        items: TEST_CASES.filter((item) => item.category === category),
      })),
    [],
  );

  // Live preview of the true mathematical animation on the neutral-grey stage.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) {
      return;
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      return;
    }

    const bg = createBackgroundCanvas(selectedCase);
    backgroundRef.current = bg;
    const startWallMs = performance.now();
    let lastMarkerU = -1;
    let rafId = 0;

    const renderFrame = (nowMs: number) => {
      const elapsedSec = (nowMs - startWallMs) / 1000;
      const loopedSec = elapsedSec % totalDurationSec;
      const { state } = evaluateCaseAtTime(selectedCase, loopedSec);
      drawTestFrame(ctx, bg, selectedCase, state);

      const u =
        selectedCase.activeDurationSec > 0
          ? (loopedSec - selectedCase.leadInSec) / selectedCase.activeDurationSec
          : 0;
      const clampedU = Math.min(1, Math.max(0, u));
      if (
        Math.abs(clampedU - lastMarkerU) >= 0.015 ||
        (clampedU === 0 && lastMarkerU !== 0) ||
        (clampedU === 1 && lastMarkerU !== 1)
      ) {
        lastMarkerU = clampedU;
        setMarkerU(clampedU);
      }

      rafId = window.requestAnimationFrame(renderFrame);
    };

    rafId = window.requestAnimationFrame(renderFrame);
    return () => {
      window.cancelAnimationFrame(rafId);
    };
  }, [selectedCase, totalDurationSec, replayCounter]);

  const runGenerate = useCallback(
    async (mode: 'open' | 'video' | 'json') => {
      if (isGenerating) {
        return;
      }
      setIsGenerating(true);
      setGenError(null);
      setGenProgress(0.02);
      setGenDetail('Preparing encoder…');

      try {
        const { generateTestClip, triggerDownload } = await import('../lab/generator');
        const result = await generateTestClip(selectedCase, (fraction, detail) => {
          setGenProgress(fraction);
          setGenDetail(detail);
        });
        setLastGenerated(result);

        if (mode === 'open') {
          onOpenGeneratedClip(result);
        } else if (mode === 'video') {
          triggerDownload(result.file, result.manifest.encoded.fileName);
        } else {
          const jsonBlob = new Blob([JSON.stringify(result.manifest, null, 2)], {
            type: 'application/json',
          });
          triggerDownload(jsonBlob, `${selectedCase.id}.truth.json`);
        }
      } catch (error) {
        setGenError(
          error instanceof Error ? error.message : 'Could not encode this test clip in your browser.',
        );
      } finally {
        setIsGenerating(false);
      }
    },
    [isGenerating, onOpenGeneratedClip, selectedCase],
  );

  const currentLastMatchesSelected = lastGenerated?.manifest.caseId === selectedCase.id;
  const springZeta =
    selectedCase.curve.type === 'spring'
      ? getDampingRatio(selectedCase.curve.stiffness, selectedCase.curve.damping)
      : null;

  return (
    <main className="lab-main">
      <section className="lab-header" aria-labelledby="lab-title">
        <div>
          <p className="eyebrow">Milestone 2 · Synthetic clip generator</p>
          <h1 id="lab-title" className="lab-title">
            Test Lab
          </h1>
          <p className="lab-subtitle">
            Generate MP4 or WebM videos with known exact motion right in your browser, so every
            tracking and curve-fitting step can be graded honestly.
          </p>
        </div>
        <p className="lab-scope-note">
          Automated recovered-vs-true error comparisons switch on in Milestones 3–5.
        </p>
      </section>

      <div className="lab-grid">
        <nav className="lab-catalog" aria-label="Test Lab cases">
          {groupedCases.map((group) => (
            <section key={group.category} className="lab-group">
              <h2 className="lab-group-title">{group.label}</h2>
              <ul className="lab-case-list">
                {group.items.map((item) => {
                  const active = item.id === selectedCase.id;
                  return (
                    <li key={item.id}>
                      <button
                        type="button"
                        className="lab-case-button"
                        aria-pressed={active}
                        onClick={() => {
                          setSelectedId(item.id);
                          setGenError(null);
                        }}
                      >
                        <span className="lab-case-title">{item.title}</span>
                        <span className="lab-case-tags">
                          {item.tags.map((tag) => (
                            <span key={tag} className="lab-tag">
                              {tag}
                            </span>
                          ))}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
        </nav>

        <section className="lab-detail" aria-label={`Details for ${selectedCase.title}`}>
          <div className="lab-detail-top">
            <div>
              <h2 className="lab-case-heading">{selectedCase.title}</h2>
              <p className="lab-case-desc">{selectedCase.description}</p>
            </div>
            <button
              type="button"
              className="ghost-button"
              onClick={() => setReplayCounter((count) => count + 1)}
            >
              Replay
            </button>
          </div>

          <div className="lab-preview-row">
            <div className="lab-stage-mat">
              <canvas
                ref={canvasRef}
                width={selectedCase.width}
                height={selectedCase.height}
                className="lab-preview-canvas"
                aria-label={`Live preview of ${selectedCase.title} animation.`}
              />
            </div>

            <figure className="lab-curve-card">
              <div className="lab-curve-header">
                <span className="lab-curve-title">True progress curve</span>
                <span className="mono-meta">0 → 1</span>
              </div>
              <CurvePreviewSvg
                curve={selectedCase.curve}
                activeDurationSec={selectedCase.activeDurationSec}
                markerU={markerU}
              />
              <figcaption className="lab-curve-caption">
                {formatCurveSummary(selectedCase.curve)}
                {springZeta !== null ? ` · ζ = ${springZeta.toFixed(2)}` : ''}
              </figcaption>
            </figure>
          </div>

          {genError ? (
            <div className="alert-banner" role="alert">
              <div className="alert-content">
                <strong className="alert-title">Could not generate clip</strong>
                <p className="alert-message">{genError}</p>
              </div>
              <button type="button" className="ghost-button" onClick={() => setGenError(null)}>
                Dismiss
              </button>
            </div>
          ) : null}

          <div className="lab-actions-card">
            <div className="lab-actions-row">
              <button
                type="button"
                className="primary-button"
                disabled={isGenerating}
                onClick={() => void runGenerate('open')}
              >
                {isGenerating ? 'Encoding…' : 'Generate & open in viewer'}
              </button>
              <button
                type="button"
                className="ghost-button"
                disabled={isGenerating}
                onClick={() => void runGenerate('video')}
              >
                Download video
              </button>
              <button
                type="button"
                className="ghost-button"
                disabled={isGenerating}
                onClick={() => void runGenerate('json')}
              >
                Download truth JSON
              </button>
            </div>

            {isGenerating ? (
              <div className="lab-progress-wrap" role="status" aria-live="polite">
                <progress className="load-progress" value={genProgress} max={1} />
                <span className="loading-detail">{genDetail}</span>
              </div>
            ) : currentLastMatchesSelected && lastGenerated ? (
              <p className="lab-encoded-meta">
                Last encoded: <strong>{lastGenerated.manifest.encoded.fileName}</strong> ·{' '}
                {lastGenerated.manifest.encoded.containerFormat} (
                {lastGenerated.manifest.encoded.codec.toUpperCase()}) ·{' '}
                {formatBytes(lastGenerated.manifest.encoded.fileSizeBytes)} ·{' '}
                {lastGenerated.manifest.frames.length} frames
              </p>
            ) : (
              <p className="lab-encoded-meta">
                Encodes H.264 MP4 when your browser supports it, otherwise falls back to VP9/VP8
                WebM automatically.
              </p>
            )}
          </div>

          <dl className="truth-grid" aria-label="Known ground-truth parameters">
            <div className="truth-cell">
              <dt>Lead-in / active / lead-out</dt>
              <dd className="mono-num">
                {selectedCase.leadInSec.toFixed(1)} s / {selectedCase.activeDurationSec.toFixed(2)} s
                / {selectedCase.leadOutSec.toFixed(1)} s
              </dd>
            </div>
            <div className="truth-cell">
              <dt>Position (x, y)</dt>
              <dd className="mono-num">
                ({selectedCase.from.x}, {selectedCase.from.y}) → ({selectedCase.to.x},{' '}
                {selectedCase.to.y}) px
              </dd>
            </div>
            <div className="truth-cell">
              <dt>Scale</dt>
              <dd className="mono-num">
                {selectedCase.from.scale.toFixed(1)}× → {selectedCase.to.scale.toFixed(1)}×
              </dd>
            </div>
            <div className="truth-cell">
              <dt>Opacity</dt>
              <dd className="mono-num">
                {Math.round(selectedCase.from.opacity * 100)}% →{' '}
                {Math.round(selectedCase.to.opacity * 100)}%
              </dd>
            </div>
            <div className="truth-cell">
              <dt>Element & background</dt>
              <dd>
                {selectedCase.elementWidth} × {selectedCase.elementHeight} px ·{' '}
                {selectedCase.background}
              </dd>
            </div>
            <div className="truth-cell">
              <dt>Timing & bitrate target</dt>
              <dd className="mono-num">
                {selectedCase.timingMode === 'uneven'
                  ? `Uneven (~${selectedCase.targetFps} fps)`
                  : `${selectedCase.targetFps} fps steady`}{' '}
                · {Math.round(selectedCase.bitrate / 1000)} kbps {selectedCase.bitrateMode}
              </dd>
            </div>
          </dl>
        </section>
      </div>
    </main>
  );
}
