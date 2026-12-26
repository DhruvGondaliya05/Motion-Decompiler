import { useEffect, useRef } from 'react';
import type { ClipMetadata, FrameEntry } from '../video/types';
import { formatTimestampMs } from '../video/validation';

interface VideoStageProps {
  readonly metadata: ClipMetadata;
  readonly currentFrame: FrameEntry;
  readonly bitmap: ImageBitmap | null;
  readonly isDecodingFrame: boolean;
  readonly decodeError: string | null;
}

export function VideoStage({
  metadata,
  currentFrame,
  bitmap,
  isDecodingFrame,
  decodeError,
}: VideoStageProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !bitmap) {
      return;
    }
    if (canvas.width !== bitmap.width || canvas.height !== bitmap.height) {
      canvas.width = bitmap.width;
      canvas.height = bitmap.height;
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      return;
    }
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(bitmap, 0, 0);
  }, [bitmap]);

  return (
    <section className="stage-shell" aria-label="Video frame viewer">
      <div className="stage-mat">
        <div className="stage-frame">
          <canvas
            ref={canvasRef}
            width={metadata.displayWidth}
            height={metadata.displayHeight}
            className="stage-canvas"
            aria-label={`Frame ${currentFrame.index + 1} of ${metadata.frameCount} at ${formatTimestampMs(currentFrame.timestamp)}`}
          />
          {!bitmap && !decodeError ? (
            <div className="stage-overlay" role="status">
              Decoding frame…
            </div>
          ) : null}
          {decodeError ? (
            <div className="stage-overlay stage-overlay-error" role="alert">
              {decodeError}
            </div>
          ) : null}
        </div>
      </div>

      <div className="stage-footer">
        <span className="mono-meta">
          {metadata.displayWidth} × {metadata.displayHeight} px
          {metadata.rotation !== 0 ? ` · rotated ${metadata.rotation}°` : ''}
        </span>
        <span className="stage-state" aria-live="polite">
          {isDecodingFrame ? 'Decoding…' : `PTS ${formatTimestampMs(currentFrame.timestamp)}`}
        </span>
      </div>
    </section>
  );
}
