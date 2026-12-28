import { useRef, useState, type DragEvent } from 'react';
import type { LoadProgress } from '../video/workerClient';
import { HeroWorkbench } from './HeroWorkbench';
import { IconSparkles, IconUpload } from './Icons';

interface StartScreenProps {
  readonly isLoading: boolean;
  readonly isGeneratingSample: boolean;
  readonly progress: LoadProgress | null;
  readonly sampleProgress: { readonly fraction: number; readonly detail: string } | null;
  readonly errorMessage: string | null;
  readonly onFileSelected: (file: File) => void;
  readonly onTrySample: () => void;
  readonly onOpenTestLab: () => void;
  readonly onOpenHowItWorks?: () => void;
  readonly onDismissError: () => void;
}

export function StartScreen({
  isLoading,
  isGeneratingSample,
  progress,
  sampleProgress,
  errorMessage,
  onFileSelected,
  onTrySample,
  onOpenTestLab,
  onOpenHowItWorks,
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

  function openHowItWorks() {
    if (onOpenHowItWorks) {
      onOpenHowItWorks();
    } else {
      window.location.hash = '#/how-it-works';
    }
  }

  return (
    <main className="start-main">
      <section className="start-header-band" aria-labelledby="start-title">
        <div className="start-intro">
          <h1 id="start-title" className="start-title">
            Turn any UI animation video into code
          </h1>
          <p className="start-subtitle">
            Drop a short screen recording, box one moving part, and copy ready animation code. Runs
            in your browser with no upload.
          </p>
        </div>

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
                  ? 'Creating demo clip'
                  : 'Reading video frames in this tab'}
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
                  ? (sampleProgress?.detail ?? 'Preparing demo encoder')
                  : (progress?.detail ?? 'Preparing decoder')}
              </p>
            </div>
          ) : (
            <div className="dropzone-inner">
              <div className="dropzone-actions">
                <button type="button" className="primary-button button-lg" onClick={onTrySample}>
                  <IconSparkles size={15} />
                  <span>Try a sample</span>
                </button>
                <button type="button" className="secondary-button button-lg" onClick={openPicker}>
                  <IconUpload size={15} />
                  <span>Choose video file</span>
                </button>
              </div>
              <p className="dropzone-hint">MP4, MOV, or WebM</p>
              <button type="button" className="inline-link-button" onClick={onOpenTestLab}>
                Open 16 built-in test clips
              </button>
            </div>
          )}
        </div>
      </section>

      {errorMessage ? (
        <div className="alert-banner start-alert" role="alert">
          <div className="alert-content">
            <strong className="alert-title">Could not open clip</strong>
            <p className="alert-message">{errorMessage}</p>
          </div>
          <button type="button" className="ghost-button" onClick={onDismissError}>
            Dismiss
          </button>
        </div>
      ) : null}

      <HeroWorkbench />

      <section className="start-steps-strip" aria-label="Three quick steps">
        <ol className="start-steps-list">
          <li className="start-step-item">
            <span className="start-step-icon" aria-hidden="true">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                <rect x="3" y="5" width="14" height="14" rx="2.5" />
                <polygon points="17 10 22 7 22 17 17 14 17 10" />
              </svg>
            </span>
            <div className="start-step-copy">
              <strong className="start-step-title">Drop a clip</strong>
              <span className="start-step-desc">2 to 5 seconds, hold still at start and end</span>
            </div>
          </li>

          <li className="start-step-item">
            <span className="start-step-icon" aria-hidden="true">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                <rect x="5" y="5" width="14" height="14" rx="2" strokeDasharray="3 2.5" />
                <circle cx="12" cy="12" r="2.2" />
              </svg>
            </span>
            <div className="start-step-copy">
              <strong className="start-step-title">Draw a box</strong>
              <span className="start-step-desc">Pick one moving element on a clear frame</span>
            </div>
          </li>

          <li className="start-step-item">
            <span className="start-step-icon" aria-hidden="true">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                <polyline points="8 7 3 12 8 17" />
                <polyline points="16 7 21 12 16 17" />
                <line x1="14" y1="4" x2="10" y2="20" />
              </svg>
            </span>
            <div className="start-step-copy">
              <strong className="start-step-title">Copy the code</strong>
              <span className="start-step-desc">CSS, GSAP, Motion, or JSON</span>
            </div>
          </li>
        </ol>

        <div className="start-steps-footer">
          <p className="start-steps-note">
            Do not zoom or scroll while it plays. Record at 60 fps if possible.
          </p>
          <button type="button" className="inline-link-button" onClick={openHowItWorks}>
            How it works
          </button>
        </div>
      </section>
    </main>
  );
}
