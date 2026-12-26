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
      <section className="start-header-band" aria-labelledby="start-title">
        <div className="start-intro">
          <h1 id="start-title" className="start-title">
            Turn any UI animation video into code
          </h1>
          <p className="start-subtitle">
            Drop a 2–5 second screen recording of a moving button, card, or modal. Motion Decompiler
            tracks every frame on its real timestamp, fits the speed curve or spring, and gives you
            ready-to-copy CSS, GSAP, Motion, or JSON.
          </p>
          <p className="start-privacy">
            Runs locally in this browser tab. Nothing is uploaded.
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
                <button type="button" className="primary-button button-lg" onClick={openPicker}>
                  <IconUpload size={15} />
                  <span>Choose video file</span>
                </button>
                <button type="button" className="secondary-button button-lg" onClick={onTrySample}>
                  <IconSparkles size={15} />
                  <span>Try a sample</span>
                </button>
              </div>
              <p className="dropzone-hint">Drop MP4, MOV, or WebM here.</p>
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

      <section className="start-editorial" aria-label="How it works and recording tips">
        <div className="editorial-col">
          <h2 className="editorial-heading">How it works</h2>
          <ol className="editorial-steps">
            <li>
              <strong>1. Pick a sharp frame and box one moving item.</strong> Jump to where the
              element rests clearly and drag a tight box around it.
            </li>
            <li>
              <strong>2. Track every frame on its real timestamp.</strong> Pixel matching measures
              position, optional scale, and optional opacity without assuming a fixed frame rate.
            </li>
            <li>
              <strong>3. Check the ghost overlay and copy code.</strong> Scrub the curve graph to
              inspect estimated fit error in pixels and percent, then export CSS, GSAP, Motion, or JSON.
            </li>
          </ol>
        </div>

        <div className="editorial-col">
          <h2 className="editorial-heading">Recording tips</h2>
          <ul className="editorial-list">
            <li>Hold still 0.5 s before and after the animation moves.</li>
            <li>Capture one animation per clip, about 2 to 5 seconds long.</li>
            <li>Keep the screen still while recording with no scrolling or zooming.</li>
            <li>Record at 60 fps when possible for sharper snaps and bounces.</li>
          </ul>
          <p className="editorial-note">
            For live websites you can open directly, browser DevTools reads the live style values
            directly. Motion Decompiler is built for phone recordings, native apps, and prototype
            videos where all you have is a clip.
          </p>
        </div>
      </section>
    </main>
  );
}
