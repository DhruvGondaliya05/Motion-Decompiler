import { useRef, useState, type DragEvent } from 'react';
import type { LoadProgress } from '../video/workerClient';
import { HeroWorkbench } from './HeroWorkbench';
import { IconActivity, IconCode, IconCrosshair, IconSparkles, IconUpload } from './Icons';

interface StartScreenProps {
  readonly isLoading: boolean;
  readonly isGeneratingSample: boolean;
  readonly progress: LoadProgress | null;
  readonly sampleProgress: { readonly fraction: number; readonly detail: string } | null;
  readonly errorMessage: string | null;
  readonly onFileSelected: (file: File) => void;
  readonly onTrySample: () => void;
  readonly onOpenTestLab: () => void;
  readonly onDismissError: () => void;
}

const RECORDING_TIPS: readonly { readonly label: string; readonly detail: string }[] = [
  {
    label: 'Pause 0.5 s before and after',
    detail: 'Hold still briefly at start and end so the app sees clean resting positions.',
  },
  {
    label: 'One moving item per clip',
    detail: 'Keep the video 2–5 seconds focused on one button, card, or modal.',
  },
  {
    label: 'Keep the camera still',
    detail: 'Avoid scrolling, zooming, or shaking so pixel matching stays exact.',
  },
  {
    label: 'Record at 60 fps',
    detail: 'Higher frame rates capture quick snaps and spring bounces more cleanly.',
  },
];

export function StartScreen({
  isLoading,
  isGeneratingSample,
  progress,
  sampleProgress,
  errorMessage,
  onFileSelected,
  onTrySample,
  onOpenTestLab,
  onDismissError,
}: StartScreenProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const busy = isLoading || isGeneratingSample;

  function handleDragOver(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    if (!busy) setIsDragging(true);
  }

  function handleDragLeave(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
      setIsDragging(false);
    }
  }

  function handleDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setIsDragging(false);
    if (busy) return;
    const file = event.dataTransfer.files[0];
    if (file) onFileSelected(file);
  }

  function openPicker() {
    if (!busy) inputRef.current?.click();
  }

  return (
    <main className="start-main">
      <section className="hero-split" aria-labelledby="start-title">
        <div className="hero-left">
          <span className="hero-pill">
            <IconSparkles size={13} />
            <span>100% private · Runs inside your browser</span>
          </span>
          <h1 id="start-title" className="start-title">
            Turn any UI animation video into code
          </h1>
          <p className="start-subtitle">
            Drop a 2–5 second screen recording from any app, prototype, or video. We track the
            moving element frame by frame, recover its exact speed or bounce, and hand you
            ready-to-paste CSS, GSAP, or React code.
          </p>

          {errorMessage ? (
            <div className="alert-banner" role="alert">
              <div className="alert-content">
                <strong className="alert-title">Could not open clip</strong>
                <p className="alert-message">{errorMessage}</p>
              </div>
              <button type="button" className="ghost-button" onClick={onDismissError}>
                Dismiss
              </button>
            </div>
          ) : null}

          <div
            className="dropzone"
            data-dragging={isDragging ? 'true' : 'false'}
            data-loading={busy ? 'true' : 'false'}
            onDragOver={handleDragOver}
            onDragLeave={handleDragLeave}
            onDrop={handleDrop}
          >
            <input
              ref={inputRef}
              type="file"
              className="visually-hidden"
              accept=".mp4,.mov,.webm,video/mp4,video/quicktime,video/webm"
              aria-label="Choose a video file"
              disabled={busy}
              onChange={(event) => {
                const file = event.target.files?.[0];
                if (file) onFileSelected(file);
                event.target.value = '';
              }}
            />

            {busy ? (
              <div className="loading-state" role="status" aria-live="polite">
                <p className="loading-title">
                  {isGeneratingSample
                    ? 'Creating live demo clip…'
                    : 'Reading video frames in this tab…'}
                </p>
                <progress
                  className="load-progress"
                  value={
                    isGeneratingSample
                      ? (sampleProgress?.fraction ?? 0.05)
                      : (progress?.fraction ?? 0.05)
                  }
                  max={1}
                  aria-label="Video loading progress"
                />
                <p className="loading-detail">
                  {isGeneratingSample
                    ? (sampleProgress?.detail ?? 'Preparing demo encoder…')
                    : (progress?.detail ?? 'Preparing decoder…')}
                </p>
              </div>
            ) : (
              <div className="dropzone-compact">
                <div className="dropzone-actions">
                  <button type="button" className="primary-button button-lg" onClick={openPicker}>
                    <IconUpload size={16} />
                    <span>Choose video file</span>
                  </button>
                  <button type="button" className="secondary-button button-lg" onClick={onTrySample}>
                    <IconSparkles size={15} />
                    <span>Try a sample</span>
                  </button>
                </div>
                <p className="dropzone-hint">
                  Or drag and drop an MP4, MOV, or WebM right here · Nothing leaves your device.
                </p>
              </div>
            )}
          </div>

          <p className="hero-foot-link">
            No recording handy?{' '}
            <button type="button" className="inline-link-button" onClick={onOpenTestLab}>
              Explore 16 built-in practice clips →
            </button>
          </p>
        </div>

        <div className="hero-right">
          <HeroWorkbench />
        </div>
      </section>

      <section className="steps-strip" aria-labelledby="how-summary-heading">
        <div className="section-label-row">
          <h2 id="how-summary-heading" className="section-eyebrow">
            How it works
          </h2>
          <span className="section-sub">Three deterministic steps — no AI guesswork</span>
        </div>

        <div className="steps-grid">
          <article className="step-feature-card">
            <span className="step-icon-box">
              <IconCrosshair size={18} />
            </span>
            <h3 className="step-feature-title">1 · Box what moved</h3>
            <p className="step-feature-desc">
              Jump to a sharp resting frame and draw a rectangle around one card, button, or icon.
            </p>
          </article>

          <article className="step-feature-card">
            <span className="step-icon-box step-icon-amber">
              <IconActivity size={18} />
            </span>
            <h3 className="step-feature-title">2 · Measure every frame</h3>
            <p className="step-feature-desc">
              Pixel matching tracks position, size, and fade at each frame’s real timestamp — then
              fits the exact curve or spring.
            </p>
          </article>

          <article className="step-feature-card">
            <span className="step-icon-box step-icon-green">
              <IconCode size={18} />
            </span>
            <h3 className="step-feature-title">3 · Copy verified code</h3>
            <p className="step-feature-desc">
              Compare the fitted ghost box directly over your video, replay live, and copy CSS,
              GSAP, Motion, or JSON.
            </p>
          </article>
        </div>
      </section>

      <section className="scope-grid" aria-label="When to use this tool">
        <div className="scope-card scope-card-good">
          <h2 className="scope-title">Best for</h2>
          <p className="scope-text">
            Phone screen recordings, native iOS / Android apps, Figma or Lottie prototype videos,
            or anywhere you only have a video clip.
          </p>
        </div>
        <div className="scope-card scope-card-alt">
          <h2 className="scope-title">Use Chrome DevTools instead for</h2>
          <p className="scope-text">
            Live web pages you can inspect directly — DevTools reads the exact source values,
            whereas video always estimates from pixels.
          </p>
        </div>
      </section>

      <section className="tips-section" aria-labelledby="tips-heading">
        <div className="tips-header">
          <h2 id="tips-heading" className="tips-heading">
            Tips for a clean clip
          </h2>
        </div>
        <ol className="tips-grid">
          {RECORDING_TIPS.map((tip, index) => (
            <li key={tip.label} className="tip-card">
              <span className="tip-index">0{index + 1}</span>
              <h3 className="tip-title">{tip.label}</h3>
              <p className="tip-detail">{tip.detail}</p>
            </li>
          ))}
        </ol>
      </section>
    </main>
  );
}
