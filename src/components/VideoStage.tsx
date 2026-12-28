import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { clampBoxToFrame } from '../tracking/image';
import type { BoxRect, TrackedPoint } from '../tracking/types';
import type { ClipMetadata, FrameEntry } from '../video/types';
import { formatTimestampMs } from '../video/validation';

type ZoomMode = 'fit' | '100' | '200';

interface VideoStageProps {
  readonly metadata: ClipMetadata;
  readonly videoUrl: string | null;
  readonly isPlaying: boolean;
  readonly isScrubbing: boolean;
  readonly currentFrame: FrameEntry;
  readonly bitmap: ImageBitmap | null;
  readonly isDecodingFrame: boolean;
  readonly decodeError: string | null;
  readonly isDrawingBox: boolean;
  readonly refFrameIndex: number | null;
  readonly refBox: BoxRect | null;
  readonly activeTrackPoint: TrackedPoint | null;
  readonly allTrackPoints: readonly TrackedPoint[];
  readonly ghostState: {
    readonly x: number;
    readonly y: number;
    readonly scale: number;
    readonly opacity: number;
  } | null;
  readonly showTrail: boolean;
  readonly onCommitBox: (rect: BoxRect, frameIndex: number) => void;
  readonly onManualDragCenter: (frameIndex: number, centerX: number, centerY: number) => void;
  readonly onPlaybackTime: (timeSec: number) => void;
  readonly onPlaybackEnded: () => void;
  readonly onJumpToStart: () => void;
  readonly onJumpToEnd: () => void;
  readonly frameCount: number;
}

interface DragState {
  readonly kind: 'draw' | 'move';
  readonly startX: number;
  readonly startY: number;
  readonly currentX: number;
  readonly currentY: number;
  readonly offsetX: number;
  readonly offsetY: number;
}

export function VideoStage({
  metadata,
  videoUrl,
  isPlaying,
  isScrubbing,
  currentFrame,
  bitmap,
  isDecodingFrame,
  decodeError,
  isDrawingBox,
  refFrameIndex,
  refBox,
  activeTrackPoint,
  allTrackPoints,
  ghostState,
  showTrail,
  onCommitBox,
  onManualDragCenter,
  onPlaybackTime,
  onPlaybackEnded,
  onJumpToStart,
  onJumpToEnd,
  frameCount,
}: VideoStageProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [zoom, setZoom] = useState<ZoomMode>('fit');
  const [drag, setDrag] = useState<DragState | null>(null);

  const useHardwareVideo = Boolean((isPlaying || isScrubbing) && videoUrl);

  useEffect(() => {
    const video = videoRef.current;
    if (!video || !videoUrl) {
      return;
    }

    if (!isPlaying) {
      video.pause();
      return;
    }

    // Start native hardware-accelerated playback from the active frame's real timestamp.
    if (video.currentTime >= metadata.durationSec - 0.04 || Math.abs(video.currentTime - currentFrame.timestamp) > 0.08) {
      video.currentTime = currentFrame.timestamp >= metadata.durationSec - 0.04 ? 0 : currentFrame.timestamp;
    }

    const playPromise = video.play();
    if (playPromise) {
      playPromise.catch(() => {
        onPlaybackEnded();
      });
    }

    let cancelled = false;
    let rafId = 0;
    let rvfcId = 0;

    type VideoWithRvfc = HTMLVideoElement & {
      requestVideoFrameCallback?: (cb: (now: number, meta: { mediaTime: number }) => void) => number;
      cancelVideoFrameCallback?: (id: number) => void;
    };
    const v = video as VideoWithRvfc;

    const handleEnded = () => {
      if (!cancelled) onPlaybackEnded();
    };
    video.addEventListener('ended', handleEnded);

    if (typeof v.requestVideoFrameCallback === 'function') {
      const onFrame = (_now: number, meta: { mediaTime: number }) => {
        if (cancelled) return;
        onPlaybackTime(meta.mediaTime);
        rvfcId = v.requestVideoFrameCallback!(onFrame);
      };
      rvfcId = v.requestVideoFrameCallback(onFrame);
    } else {
      const tick = () => {
        if (cancelled) return;
        onPlaybackTime(video.currentTime);
        rafId = window.requestAnimationFrame(tick);
      };
      rafId = window.requestAnimationFrame(tick);
    }

    return () => {
      cancelled = true;
      video.removeEventListener('ended', handleEnded);
      video.pause();
      if (rvfcId && typeof v.cancelVideoFrameCallback === 'function') {
        v.cancelVideoFrameCallback(rvfcId);
      }
      if (rafId) {
        window.cancelAnimationFrame(rafId);
      }
    };
    // Intentionally re-run only when play state or clip URL toggles.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isPlaying, videoUrl]);

  // Smooth hardware-decoded <video> seek while dragging timeline or curve playhead.
  useEffect(() => {
    if (!isScrubbing || isPlaying || !videoUrl) {
      return;
    }
    const video = videoRef.current;
    if (!video || video.readyState < 1) {
      return;
    }
    if (Math.abs(video.currentTime - currentFrame.timestamp) <= 0.004) {
      return;
    }
    const rafId = window.requestAnimationFrame(() => {
      if (video.readyState >= 1) {
        video.currentTime = currentFrame.timestamp;
      }
    });
    return () => window.cancelAnimationFrame(rafId);
  }, [currentFrame.timestamp, isPlaying, isScrubbing, videoUrl]);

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

  function toVideoCoords(clientX: number, clientY: number): { x: number; y: number } {
    const svg = svgRef.current;
    if (!svg) {
      return { x: 0, y: 0 };
    }
    const rect = svg.getBoundingClientRect();
    const scaleX = rect.width > 0 ? metadata.displayWidth / rect.width : 1;
    const scaleY = rect.height > 0 ? metadata.displayHeight / rect.height : 1;
    return {
      x: Math.max(0, Math.min(metadata.displayWidth, (clientX - rect.left) * scaleX)),
      y: Math.max(0, Math.min(metadata.displayHeight, (clientY - rect.top) * scaleY)),
    };
  }

  const displayedBox: BoxRect | null = (() => {
    if (drag?.kind === 'draw') {
      const x = Math.min(drag.startX, drag.currentX);
      const y = Math.min(drag.startY, drag.currentY);
      return {
        x,
        y,
        width: Math.max(1, Math.abs(drag.currentX - drag.startX)),
        height: Math.max(1, Math.abs(drag.currentY - drag.startY)),
      };
    }
    if (drag?.kind === 'move' && refBox) {
      const s = activeTrackPoint?.scale ?? 1;
      const bw = refBox.width * s;
      const bh = refBox.height * s;
      const cx = drag.currentX - drag.offsetX;
      const cy = drag.currentY - drag.offsetY;
      return {
        x: cx - bw / 2,
        y: cy - bh / 2,
        width: bw,
        height: bh,
      };
    }
    if (activeTrackPoint && refBox) {
      const bw = refBox.width * activeTrackPoint.scale;
      const bh = refBox.height * activeTrackPoint.scale;
      return {
        x: activeTrackPoint.x - bw / 2,
        y: activeTrackPoint.y - bh / 2,
        width: bw,
        height: bh,
      };
    }
    if (refBox && refFrameIndex === currentFrame.index) {
      return refBox;
    }
    return null;
  })();

  const canDragToCorrect =
    !isDrawingBox &&
    refBox !== null &&
    activeTrackPoint !== null &&
    currentFrame.index !== refFrameIndex;

  function handlePointerDown(event: ReactPointerEvent<SVGSVGElement>) {
    if (event.button !== 0) {
      return;
    }
    const pos = toVideoCoords(event.clientX, event.clientY);

    if (isDrawingBox) {
      event.currentTarget.setPointerCapture(event.pointerId);
      setDrag({
        kind: 'draw',
        startX: pos.x,
        startY: pos.y,
        currentX: pos.x,
        currentY: pos.y,
        offsetX: 0,
        offsetY: 0,
      });
      return;
    }

    if (canDragToCorrect && displayedBox && activeTrackPoint) {
      const insideBox =
        pos.x >= displayedBox.x - 10 &&
        pos.x <= displayedBox.x + displayedBox.width + 10 &&
        pos.y >= displayedBox.y - 10 &&
        pos.y <= displayedBox.y + displayedBox.height + 10;
      if (insideBox) {
        event.currentTarget.setPointerCapture(event.pointerId);
        setDrag({
          kind: 'move',
          startX: pos.x,
          startY: pos.y,
          currentX: pos.x,
          currentY: pos.y,
          offsetX: pos.x - activeTrackPoint.x,
          offsetY: pos.y - activeTrackPoint.y,
        });
      }
    }
  }

  function handlePointerMove(event: ReactPointerEvent<SVGSVGElement>) {
    if (!drag) {
      return;
    }
    const pos = toVideoCoords(event.clientX, event.clientY);
    setDrag((prev) => (prev ? { ...prev, currentX: pos.x, currentY: pos.y } : null));
  }

  function handlePointerUp(event: ReactPointerEvent<SVGSVGElement>) {
    if (!drag) {
      return;
    }
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    const finished = drag;
    setDrag(null);

    if (finished.kind === 'draw') {
      const raw: BoxRect = {
        x: Math.min(finished.startX, finished.currentX),
        y: Math.min(finished.startY, finished.currentY),
        width: Math.abs(finished.currentX - finished.startX),
        height: Math.abs(finished.currentY - finished.startY),
      };
      if (raw.width >= 6 && raw.height >= 6) {
        const clamped = clampBoxToFrame(raw, metadata.displayWidth, metadata.displayHeight);
        onCommitBox(clamped, currentFrame.index);
      }
      return;
    }

    if (finished.kind === 'move' && refBox) {
      const cx = Math.max(0, Math.min(metadata.displayWidth, finished.currentX - finished.offsetX));
      const cy = Math.max(0, Math.min(metadata.displayHeight, finished.currentY - finished.offsetY));
      onManualDragCenter(currentFrame.index, cx, cy);
    }
  }

  const boxClass = (() => {
    if (drag?.kind === 'draw') return 'track-box track-box-drawing';
    if (drag?.kind === 'move') return 'track-box track-box-manual';
    if (!activeTrackPoint && refFrameIndex === currentFrame.index) {
      return 'track-box track-box-reference';
    }
    if (activeTrackPoint?.status === 'reference') return 'track-box track-box-reference';
    if (activeTrackPoint?.status === 'manual') return 'track-box track-box-manual';
    if (activeTrackPoint?.status === 'low-opacity') return 'track-box track-box-opacity';
    if (activeTrackPoint?.status === 'low-confidence') return 'track-box track-box-low';
    if (activeTrackPoint?.status === 'partial-edge') return 'track-box track-box-partial';
    return 'track-box';
  })();

  const trailPolyline =
    showTrail && allTrackPoints.length > 1
      ? allTrackPoints
          .slice()
          .sort((a, b) => a.frameIndex - b.frameIndex)
          .map((pt) => `${pt.x.toFixed(1)},${pt.y.toFixed(1)}`)
          .join(' ')
      : '';

  const canvasClass =
    zoom === '200'
      ? 'stage-canvas stage-canvas-200'
      : zoom === '100'
        ? 'stage-canvas stage-canvas-100'
        : 'stage-canvas';

  const stageLabel = isDrawingBox
    ? 'Drag a tight box around the moving element'
    : canDragToCorrect
      ? 'Drag inside the box to correct this frame'
      : `Frame ${currentFrame.index + 1} of ${metadata.frameCount} at ${formatTimestampMs(currentFrame.timestamp)}`;

  const guide = isDrawingBox
    ? { step: 'Draw', text: 'Drag a tight box around the moving item.' }
    : allTrackPoints.length > 0
      ? {
          step: 'Tracked',
          text: 'Drag the box to fix this frame, then re-track.',
        }
      : refBox
        ? {
            step: 'Step 2',
            text: 'Click Track position to measure every frame.',
          }
        : {
            step: 'Step 1',
            text: 'Click Draw box and drag around the moving item.',
          };

  return (
    <section className="stage-shell" aria-label="Video frame viewer">
      <div className="stage-guide-bar">
        <span className="stage-guide-text">
          <span className="stage-guide-step">{guide.step}</span>
          {guide.text}
        </span>
        {!refBox && !isDrawingBox && frameCount > 1 ? (
          currentFrame.index < frameCount - 1 ? (
            <button
              type="button"
              className="ghost-button button-compact"
              onClick={onJumpToEnd}
            >
              Jump to last frame
            </button>
          ) : (
            <button
              type="button"
              className="ghost-button button-compact"
              onClick={onJumpToStart}
            >
              Jump to first frame
            </button>
          )
        ) : null}
      </div>
      <div className="stage-mat" data-zoom={zoom}>
        <div className="stage-frame">
          <canvas
            ref={canvasRef}
            width={metadata.displayWidth}
            height={metadata.displayHeight}
            className={canvasClass}
            aria-label={stageLabel}
          />
          {videoUrl ? (
            <video
              ref={videoRef}
              src={videoUrl}
              muted
              playsInline
              preload="auto"
              data-active={useHardwareVideo ? 'true' : 'false'}
              data-testid="playback-video"
              className="stage-video"
              aria-hidden="true"
            />
          ) : null}

          <svg
            ref={svgRef}
            className="stage-overlay-svg"
            viewBox={`0 0 ${metadata.displayWidth} ${metadata.displayHeight}`}
            data-mode={isDrawingBox ? 'draw' : canDragToCorrect ? 'correct' : 'view'}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerUp}
            role="img"
            aria-label={stageLabel}
          >
            {trailPolyline ? (
              <g aria-hidden="true">
                <polyline points={trailPolyline} fill="none" className="motion-trail-line" />
                {allTrackPoints.map((pt) => (
                  <circle
                    key={pt.frameIndex}
                    cx={pt.x}
                    cy={pt.y}
                    r={
                      pt.frameIndex === currentFrame.index
                        ? 4.2
                        : pt.status === 'low-confidence' || pt.status === 'manual'
                          ? 3.2
                          : 1.8
                    }
                    className={
                      pt.status === 'low-confidence'
                        ? 'trail-dot trail-dot-low'
                        : pt.status === 'manual'
                          ? 'trail-dot trail-dot-manual'
                          : pt.status === 'reference'
                            ? 'trail-dot trail-dot-ref'
                            : 'trail-dot'
                    }
                  />
                ))}
              </g>
            ) : null}

            {ghostState && refBox ? (
              <g aria-hidden="true">
                <rect
                  x={ghostState.x - (refBox.width * ghostState.scale) / 2}
                  y={ghostState.y - (refBox.height * ghostState.scale) / 2}
                  width={refBox.width * ghostState.scale}
                  height={refBox.height * ghostState.scale}
                  opacity={Math.max(0.2, ghostState.opacity)}
                  className="ghost-box"
                />
                <circle
                  cx={ghostState.x}
                  cy={ghostState.y}
                  r="3.5"
                  opacity={Math.max(0.3, ghostState.opacity)}
                  className="ghost-center-dot"
                />
              </g>
            ) : null}

            {displayedBox ? (
              <g aria-hidden="true">
                <rect
                  x={displayedBox.x}
                  y={displayedBox.y}
                  width={displayedBox.width}
                  height={displayedBox.height}
                  className={boxClass}
                />
                <circle
                  cx={displayedBox.x + displayedBox.width / 2}
                  cy={displayedBox.y + displayedBox.height / 2}
                  r="3"
                  className="track-center-dot"
                />
                <text
                  x={Math.max(4, Math.min(metadata.displayWidth - 88, displayedBox.x))}
                  y={
                    displayedBox.y > 18
                      ? displayedBox.y - 6
                      : Math.min(metadata.displayHeight - 6, displayedBox.y + displayedBox.height + 14)
                  }
                  className="track-box-label"
                >
                  {drag?.kind === 'draw'
                    ? `${Math.round(displayedBox.width)} × ${Math.round(displayedBox.height)} px`
                    : activeTrackPoint?.status === 'manual'
                      ? 'Manual'
                      : activeTrackPoint?.status === 'low-opacity'
                      ? `Held ${activeTrackPoint.opacity !== null ? `${Math.round(activeTrackPoint.opacity * 100)}%` : ''}`
                    : activeTrackPoint?.status === 'low-confidence'
                        ? `Low ${Math.round(activeTrackPoint.confidence * 100)}%`
                        : activeTrackPoint?.status === 'reference' ||
                            (!activeTrackPoint && refFrameIndex === currentFrame.index)
                          ? 'Ref'
                          : activeTrackPoint
                            ? `${Math.round(activeTrackPoint.confidence * 100)}%`
                            : ''}
                </text>
              </g>
            ) : null}
          </svg>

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
        <div className="stage-legend" aria-label="Overlay legend">
          <span className="stage-legend-item">
            <span className="stage-legend-swatch stage-legend-solid" aria-hidden="true" />
            Tracked
          </span>
          <span className="stage-legend-item">
            <span className="stage-legend-swatch stage-legend-dashed" aria-hidden="true" />
            Fitted preview
          </span>
          <span className="stage-legend-item">
            <span className="stage-legend-swatch stage-legend-manual" aria-hidden="true" />
            Manual fix
          </span>
          <span className="stage-legend-item">
            <span className="stage-legend-swatch stage-legend-low" aria-hidden="true" />
            Low match
          </span>
        </div>

        <div className="stage-footer-right">
          <span className="mono-meta">
            {metadata.displayWidth} × {metadata.displayHeight} px
            {metadata.rotation !== 0 ? `, rotated ${metadata.rotation}°` : ''}
          </span>
          <div className="zoom-control" role="group" aria-label="Zoom level">
            {(['fit', '100', '200'] as const).map((level) => (
              <button
                key={level}
                type="button"
                className="zoom-button"
                aria-pressed={zoom === level}
                onClick={() => setZoom(level)}
              >
                {level === 'fit' ? 'Fit' : `${level}%`}
              </button>
            ))}
          </div>
          <span className="stage-state" aria-live="polite">
            {isDecodingFrame ? 'Decoding…' : `Time ${formatTimestampMs(currentFrame.timestamp)}`}
          </span>
        </div>
      </div>
    </section>
  );
}
