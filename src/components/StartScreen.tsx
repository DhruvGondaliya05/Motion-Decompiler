import { useRef, useState, type DragEvent } from 'react';
import type { LoadProgress } from '../video/workerClient';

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
    detail: 'Hold still briefly at the start and end so the app sees clean resting positions.',
  },
  {
    label: 'One moving item per clip',
    detail: 'Keep the video 2–5 seconds long focused on a single button, card, or modal.',
  },
  {
    label: 'Keep the screen still',
    detail: 'Avoid scrolling, zooming, or shaking while recording so pixel matching stays sharp.',
  },
  {
    label: 'Use 60 fps if you can',
    detail: 'Higher frame rates capture quick snaps and subtle spring bounces more accurately.',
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
    if (!busy) {
      setIsDragging(true);
    }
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
    if (busy) {
      return;
    }
    const file = event.dataTransfer.files[0];
    if (file) {
      onFileSelected(file);
    }
  }

  function openPicker() {
    if (!busy) {
      inputRef.current?.click();
    }
  }

  return (
    <main className="start-main">
      <section className="start-hero" aria-labelledby="start-title">
        <span className="hero-pill">100% private · Runs inside your browser</span>
        <h1 id="start-title" className="start-title">
          Turn any UI animation video into code
        </h1>
        <p className="start-subtitle">
          Saw a smooth button, card, or modal move in an app or video? Drop a short clip to measure
          its exact speed and bounce, then copy ready-to-use CSS, GSAP, or React code.
        </p>
      </section>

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
            if (file) {
              onFileSelected(file);
            }
            event.target.value = '';
          }}
        />

        {busy ? (
          <div className="loading-state" role="status" aria-live="polite">
            <p className="loading-title">
              {isGeneratingSample
                ? 'Creating demo animation clip…'
                : 'Reading video frames in this tab…'}
            </p>
            <progress
              className="load-progress"
              value={isGeneratingSample ? (sampleProgress?.fraction ?? 0.05) : (progress?.fraction ?? 0.05)}
              max={1}
              aria-label="Video loading progress"
            />
            <p className="loading-detail">
              {isGeneratingSample
                ? (sampleProgress?.detail ?? 'Preparing demo encoder…')
                : (progress?.detail ?? 'Preparing video decoder…')}
            </p>
          </div>
        ) : (
          <div className="dropzone-content">
            <div className="dropzone-icon-wrap" aria-hidden="true">
              <svg width="26" height="26" viewBox="0 0 24 24" fill="none">
                <rect x="2.5" y="5" width="14" height="14" rx="2.5" stroke="currentColor" strokeWidth="1.75" />
                <path d="M16.5 9.5L21.5 7V17L16.5 14.5V9.5Z" stroke="currentColor" strokeWidth="1.75" strokeLinejoin="round" />
                <path d="M9.5 9.5L12.5 12L9.5 14.5" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </div>
            <p className="dropzone-heading">Drop a 2–5 second screen recording here</p>
            <p className="dropzone-hint">
              No upload, no account, no API key. Or click below to watch it work on a built-in demo.
            </p>

            <div className="dropzone-actions">
              <button type="button" className="primary-button button-lg" onClick={openPicker}>
                Choose video file
              </button>
              <button type="button" className="secondary-button button-lg" onClick={onTrySample}>
                Try a sample
              </button>
            </div>

            <div className="format-row" aria-label="Supported formats">
              <span className="format-chip">MP4</span>
              <span className="format-chip">MOV</span>
              <span className="format-chip">WebM</span>
              <span className="privacy-chip">Nothing leaves your device</span>
            </div>
          </div>
        )}
      </div>

      <section className="showcase-section" aria-labelledby="how-summary-heading">
        <div className="section-label-row">
          <h2 id="how-summary-heading" className="section-eyebrow">
            What happens in 3 steps
          </h2>
          <button type="button" className="inline-link-button" onClick={onOpenTestLab}>
            Browse 16 practice clips →
          </button>
        </div>

        <div className="showcase-grid">
          <article className="showcase-card">
            <div className="showcase-visual showcase-visual-video" aria-hidden="true">
              <div className="mini-grid-bg">
                <div className="mini-moving-card" />
                <span className="mini-select-frame" />
              </div>
            </div>
            <div className="showcase-copy">
              <span className="step-kicker">Step 1</span>
              <h3 className="showcase-title">Draw a box around what moved</h3>
              <p className="showcase-desc">
                Jump to a clear frame in your recording and drag a tight box around the item.
              </p>
            </div>
          </article>

          <article className="showcase-card">
            <div className="showcase-visual showcase-visual-curve" aria-hidden="true">
              <svg viewBox="0 0 220 92" className="mini-curve-svg" fill="none">
                <line x1="20" y1="74" x2="202" y2="74" className="mini-axis" />
                <line x1="20" y1="24" x2="202" y2="24" className="mini-ref" strokeDasharray="3 3" />
                <path
                  d="M20 74 L58 74 C68 74 72 8 92 10 C106 12 112 31 128 24 C144 19 158 25 202 24"
                  className="mini-curve-fit"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                />
                <circle cx="66" cy="56" r="3" className="mini-dot" />
                <circle cx="78" cy="18" r="3" className="mini-dot" />
                <circle cx="92" cy="10" r="3" className="mini-dot" />
                <circle cx="110" cy="24" r="3" className="mini-dot" />
                <circle cx="132" cy="24" r="3" className="mini-dot" />
                <circle cx="158" cy="24" r="3" className="mini-dot" />
                <circle cx="186" cy="24" r="3" className="mini-dot" />
              </svg>
            </div>
            <div className="showcase-copy">
              <span className="step-kicker">Step 2</span>
              <h3 className="showcase-title">We measure its exact curve</h3>
              <p className="showcase-desc">
                Every frame is checked at its real timestamp to find whether it’s a smooth ease or
                a bouncy spring.
              </p>
            </div>
          </article>

          <article className="showcase-card">
            <div className="showcase-visual showcase-visual-code" aria-hidden="true">
              <pre className="mini-code-snippet">
                <code>{`transition: {\n  type: "spring",\n  stiffness: 300,\n  damping: 14\n}`}</code>
              </pre>
            </div>
            <div className="showcase-copy">
              <span className="step-kicker">Step 3</span>
              <h3 className="showcase-title">Preview and copy code</h3>
              <p className="showcase-desc">
                Watch a live replay next to the curve, then copy CSS, GSAP, Motion (React), or raw
                JSON.
              </p>
            </div>
          </article>
        </div>
      </section>

      <section className="scope-grid" aria-label="When to use this tool">
        <div className="scope-card scope-card-good">
          <h2 className="scope-title">Great for</h2>
          <p className="scope-text">
            Phone screen recordings, iOS or Android apps, Figma or prototype videos, or any clip
            where you cannot inspect the source code.
          </p>
        </div>
        <div className="scope-card scope-card-alt">
          <h2 className="scope-title">Use browser DevTools instead for</h2>
          <p className="scope-text">
            Live websites you can open directly in Chrome — inspecting the page gives you the
            author’s exact original values, whereas video always gives an estimate.
          </p>
        </div>
      </section>

      <section className="tips-section" aria-labelledby="tips-heading">
        <div className="tips-header">
          <h2 id="tips-heading" className="tips-heading">
            Tips for a clean recording
          </h2>
          <span className="tips-sub">Makes measurements noticeably sharper</span>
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
