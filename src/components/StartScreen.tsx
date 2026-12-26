import { useRef, useState, type DragEvent } from 'react';
import { APP_TAGLINE } from '../appMeta';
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
    label: 'Hold still 0.5 s before and after',
    detail: 'Still start and end frames help separate real motion from compression noise.',
  },
  {
    label: 'One animation per clip',
    detail: 'Keep the recording 2–5 seconds long around a single element moving from A to B.',
  },
  {
    label: 'Do not zoom or scroll',
    detail: 'A steady background makes pixel matching and later opacity checks reliable.',
  },
  {
    label: 'Record at 60 fps if possible',
    detail: 'More frames per second give sharper timing around fast eases and spring bounces.',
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
      <section className="start-intro" aria-labelledby="start-title">
        <p className="eyebrow">Frame-accurate video viewer · Test Lab ready</p>
        <h1 id="start-title" className="start-title">
          Inspect an animation frame by frame
        </h1>
        <p className="start-subtitle">{APP_TAGLINE}</p>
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
        <span className="corner corner-tl" aria-hidden="true" />
        <span className="corner corner-tr" aria-hidden="true" />
        <span className="corner corner-bl" aria-hidden="true" />
        <span className="corner corner-br" aria-hidden="true" />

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
                ? 'Generating spring-bouncy sample clip…'
                : 'Opening video inside a background worker…'}
            </p>
            <progress
              className="load-progress"
              value={isGeneratingSample ? (sampleProgress?.fraction ?? 0.05) : (progress?.fraction ?? 0.05)}
              max={1}
              aria-label="Video loading progress"
            />
            <p className="loading-detail">
              {isGeneratingSample
                ? (sampleProgress?.detail ?? 'Preparing canvas encoder…')
                : (progress?.detail ?? 'Preparing decoder…')}
            </p>
          </div>
        ) : (
          <div className="dropzone-content">
            <svg
              className="dropzone-icon"
              width="36"
              height="36"
              viewBox="0 0 36 36"
              fill="none"
              aria-hidden="true"
            >
              <rect x="4" y="8" width="28" height="20" rx="3" stroke="currentColor" strokeWidth="1.75" />
              <path d="M12 8V28M24 8V28" stroke="currentColor" strokeWidth="1.2" opacity="0.45" />
              <circle cx="18" cy="18" r="4" stroke="currentColor" strokeWidth="1.75" />
            </svg>
            <p className="dropzone-heading">Drop a screen recording here</p>
            <p className="dropzone-hint">or try a clip generated right inside your browser</p>

            <div className="dropzone-actions">
              <button type="button" className="primary-button" onClick={openPicker}>
                Choose video file
              </button>
              <button type="button" className="secondary-button" onClick={onTrySample}>
                Try a sample
              </button>
            </div>

            <div className="format-row" aria-label="Supported formats">
              <span className="format-chip">MP4</span>
              <span className="format-chip">MOV</span>
              <span className="format-chip">WebM</span>
              <span className="privacy-chip">Stays in this browser tab</span>
            </div>
          </div>
        )}
      </div>

      <p className="sample-note">
        Want all 16 known-value test clips (curves, springs, scale, fade, uneven timing)?{' '}
        <button type="button" className="inline-link-button" onClick={onOpenTestLab}>
          Open Test Lab
        </button>
      </p>

      <section className="tips-section" aria-labelledby="tips-heading">
        <div className="tips-header">
          <h2 id="tips-heading" className="tips-heading">
            Recording guide
          </h2>
          <span className="tips-sub">For the cleanest measurements later</span>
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
