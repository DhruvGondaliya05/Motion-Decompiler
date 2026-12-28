import { useEffect, useMemo, useRef, useState } from 'react';
import type { TrackedPoint } from '../tracking/types';
import { isIrregularGap } from '../video/frameTiming';
import type { FilmstripThumbnail, FrameEntry, TimingSummary } from '../video/types';
import { formatDeltaMs, formatTimestampMs } from '../video/validation';
import {
  IconChevron,
  IconPause,
  IconPlay,
  IconSkipEnd,
  IconSkipStart,
  IconStepBack,
  IconStepForward,
} from './Icons';

interface TimelineProps {
  readonly frames: readonly FrameEntry[];
  readonly timing: TimingSummary;
  readonly filmstrip: readonly FilmstripThumbnail[];
  readonly currentIndex: number;
  readonly isPlaying: boolean;
  readonly refFrameIndex: number | null;
  readonly emptyFrameIndex: number | null;
  readonly trackPoints: readonly TrackedPoint[];
  readonly onSelectIndex: (index: number) => void;
  readonly onTogglePlay: () => void;
  readonly onScrubStateChange?: (scrubbing: boolean) => void;
}

const TRACK_SVG_WIDTH = 1000;
const GAP_SVG_HEIGHT = 36;
const CONF_SVG_HEIGHT = 10;
const PLAYHEAD_SVG_HEIGHT = 54;

export function Timeline({
  frames,
  timing,
  filmstrip,
  currentIndex,
  isPlaying,
  refFrameIndex,
  emptyFrameIndex,
  trackPoints,
  onSelectIndex,
  onTogglePlay,
  onScrubStateChange,
}: TimelineProps) {
  const filmstripWrapRef = useRef<HTMLDivElement | null>(null);
  const [stripWidth, setStripWidth] = useState(760);

  useEffect(() => {
    const el = filmstripWrapRef.current;
    if (!el || typeof ResizeObserver === 'undefined') {
      return;
    }
    const update = () => {
      const next = Math.round(el.clientWidth);
      if (next > 0) setStripWidth(next);
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const totalFrames = frames.length;
  const currentFrame = frames[currentIndex];
  const lastIndex = Math.max(0, totalFrames - 1);
  const progressRatio = lastIndex > 0 ? currentIndex / lastIndex : 0;
  const playheadX = progressRatio * TRACK_SVG_WIDTH;
  const currentGapIrregular = isIrregularGap(currentFrame?.deltaMs ?? null, timing.medianGapMs);

  const firstTsMs = (frames[0]?.timestamp ?? 0) * 1000;
  const lastTsMs = (frames[lastIndex]?.timestamp ?? 0) * 1000;
  const midTsMs = (firstTsMs + lastTsMs) / 2;

  const thumbnailUrls = useMemo(
    () =>
      filmstrip.map((item) => ({
        key: `${item.frameIndex}-${item.timestamp}`,
        url: URL.createObjectURL(item.blob),
        frameIndex: item.frameIndex,
        aspect: item.width / Math.max(1, item.height),
      })),
    [filmstrip],
  );

  // Pick only as many thumbnails as fit cleanly without horizontal cropping/slivers.
  const visibleThumbnails = useMemo(() => {
    if (thumbnailUrls.length === 0) return [];
    const aspect = thumbnailUrls[0]!.aspect || 16 / 9;
    const targetThumbWidth = Math.max(46, Math.round(PLAYHEAD_SVG_HEIGHT * aspect));
    const maxCount = Math.max(
      3,
      Math.min(thumbnailUrls.length, Math.floor(stripWidth / targetThumbWidth)),
    );
    if (maxCount >= thumbnailUrls.length) {
      return thumbnailUrls;
    }
    const chosen: typeof thumbnailUrls = [];
    for (let i = 0; i < maxCount; i += 1) {
      const idx = Math.round((i / (maxCount - 1)) * (thumbnailUrls.length - 1));
      chosen.push(thumbnailUrls[idx]!);
    }
    return chosen;
  }, [stripWidth, thumbnailUrls]);

  const trackByFrame = useMemo(() => {
    const map = new Map<number, TrackedPoint>();
    for (const pt of trackPoints) {
      map.set(pt.frameIndex, pt);
    }
    return map;
  }, [trackPoints]);

  useEffect(() => {
    return () => {
      for (const item of thumbnailUrls) {
        URL.revokeObjectURL(item.url);
      }
    };
  }, [thumbnailUrls]);

  const maxGapForScale = Math.max(timing.maxGapMs ?? 1, (timing.medianGapMs ?? 1) * 1.4, 1);
  const hasMarkers = trackPoints.length > 0 || refFrameIndex !== null || emptyFrameIndex !== null;

  // Memoize static SVG bar lists so 60fps playback/scrub only updates the playhead line.
  const confidenceBars = useMemo(
    () =>
      frames.map((frame) => {
        const x = lastIndex > 0 ? (frame.index / lastIndex) * TRACK_SVG_WIDTH : 0;
        const segW = Math.max(2, TRACK_SVG_WIDTH / Math.max(1, totalFrames));
        const pt = trackByFrame.get(frame.index);
        let cls = 'conf-seg';
        if (frame.index === refFrameIndex) {
          cls = 'conf-seg conf-ref';
        } else if (frame.index === emptyFrameIndex) {
          cls = 'conf-seg conf-empty';
        } else if (pt?.status === 'manual') {
          cls = 'conf-seg conf-manual';
        } else if (pt?.status === 'low-opacity') {
          cls = 'conf-seg conf-opacity';
        } else if (pt?.status === 'low-confidence') {
          cls = 'conf-seg conf-low';
        } else if (pt?.status === 'partial-edge') {
          cls = 'conf-seg conf-partial';
        } else if (pt?.status === 'tracked') {
          cls = 'conf-seg conf-ok';
        }
        return (
          <rect
            key={frame.index}
            x={Math.max(0, x - segW / 2)}
            y={1}
            width={segW}
            height={CONF_SVG_HEIGHT - 2}
            className={cls}
          />
        );
      }),
    [emptyFrameIndex, frames, lastIndex, refFrameIndex, totalFrames, trackByFrame],
  );

  const gapBars = useMemo(
    () =>
      frames.slice(1).map((frame) => {
        const delta = frame.deltaMs ?? 0;
        const barHeight = Math.max(
          3,
          Math.min(GAP_SVG_HEIGHT - 2, (delta / maxGapForScale) * (GAP_SVG_HEIGHT - 6)),
        );
        const x = lastIndex > 0 ? (frame.index / lastIndex) * TRACK_SVG_WIDTH : 0;
        const barWidth = Math.max(
          2,
          Math.min(10, TRACK_SVG_WIDTH / Math.max(1, totalFrames) - 1),
        );
        const irregular = isIrregularGap(delta, timing.medianGapMs);
        return (
          <rect
            key={frame.index}
            x={Math.max(0, x - barWidth / 2)}
            y={GAP_SVG_HEIGHT - barHeight}
            width={barWidth}
            height={barHeight}
            className={irregular ? 'gap-bar gap-bar-irregular' : 'gap-bar'}
          />
        );
      }),
    [frames, lastIndex, maxGapForScale, timing.medianGapMs, totalFrames],
  );

  return (
    <section className="timeline-dock" aria-label="Frame timeline">
      <div className="timeline-toolbar">
        <div className="transport-group" role="group" aria-label="Playback and stepping">
          <button
            type="button"
            className="tool-button icon-only-btn"
            onClick={() => onSelectIndex(0)}
            disabled={currentIndex === 0}
            aria-label="First frame"
            title="First frame (Home)"
          >
            <IconSkipStart size={14} />
          </button>
          <button
            type="button"
            className="tool-button icon-only-btn"
            onClick={() => onSelectIndex(Math.max(0, currentIndex - 1))}
            disabled={currentIndex === 0}
            aria-label="Previous frame"
            title="Previous frame (Left Arrow)"
          >
            <IconStepBack size={15} />
          </button>
          <button
            type="button"
            className="tool-button tool-button-play"
            onClick={onTogglePlay}
            aria-pressed={isPlaying}
            disabled={totalFrames < 2}
          >
            {isPlaying ? <IconPause size={13} /> : <IconPlay size={13} />}
            <span>{isPlaying ? 'Pause' : 'Play'}</span>
          </button>
          <button
            type="button"
            className="tool-button icon-only-btn"
            onClick={() => onSelectIndex(Math.min(lastIndex, currentIndex + 1))}
            disabled={currentIndex >= lastIndex}
            aria-label="Next frame"
            title="Next frame (Right Arrow)"
          >
            <IconStepForward size={15} />
          </button>
          <button
            type="button"
            className="tool-button icon-only-btn"
            onClick={() => onSelectIndex(lastIndex)}
            disabled={currentIndex >= lastIndex}
            aria-label="Last frame"
            title="Last frame (End)"
          >
            <IconSkipEnd size={14} />
          </button>
        </div>

        <div className="readout-group" aria-live="off">
          <div className="readout-cell">
            <span className="readout-label">Frame</span>
            <span className="readout-value" data-testid="frame-counter">
              {currentIndex + 1} / {totalFrames}
            </span>
          </div>
          <div className="readout-cell">
            <span className="readout-label">Time</span>
            <span className="readout-value" data-testid="frame-timestamp">
              {currentFrame ? formatTimestampMs(currentFrame.timestamp) : 'not measured'}
            </span>
          </div>
          <div className="readout-cell">
            <span className="readout-label">Frame gap</span>
            <span
              className="readout-value"
              data-irregular={currentGapIrregular ? 'true' : 'false'}
              data-testid="frame-delta"
            >
              {formatDeltaMs(currentFrame?.deltaMs ?? null)}
            </span>
          </div>
        </div>

        <p className="shortcut-hint" aria-label="Keyboard shortcuts">
          <kbd>←</kbd> <kbd>→</kbd> step, <kbd>Shift</kbd> ±10, <kbd>Space</kbd> play
        </p>
      </div>

      <div className="scrubber-stack">
        <div className="time-ruler" aria-hidden="true">
          <span className="mono-num">{firstTsMs.toFixed(0)} ms</span>
          <span className="mono-num">{midTsMs.toFixed(0)} ms</span>
          <span className="mono-num">{lastTsMs.toFixed(0)} ms</span>
        </div>

        <div ref={filmstripWrapRef} className="filmstrip-wrap">
          <div className="filmstrip-row" aria-hidden="true">
            {visibleThumbnails.map((thumb) => (
              <img key={thumb.key} src={thumb.url} alt="" className="filmstrip-thumb" />
            ))}
          </div>

          <svg
            className="playhead-svg"
            viewBox={`0 0 ${TRACK_SVG_WIDTH} ${PLAYHEAD_SVG_HEIGHT}`}
            preserveAspectRatio="none"
            aria-hidden="true"
          >
            <rect x="0" y="0" width={playheadX} height={PLAYHEAD_SVG_HEIGHT} className="playhead-shade" />
            <line
              x1={playheadX}
              y1="0"
              x2={playheadX}
              y2={PLAYHEAD_SVG_HEIGHT}
              className="playhead-line"
            />
          </svg>

          <input
            type="range"
            className="scrubber-input"
            min={0}
            max={lastIndex}
            step={1}
            value={currentIndex}
            aria-label="Frame scrubber"
            onPointerDown={() => onScrubStateChange?.(true)}
            onPointerUp={() => onScrubStateChange?.(false)}
            onPointerCancel={() => onScrubStateChange?.(false)}
            onBlur={() => onScrubStateChange?.(false)}
            onChange={(event) => onSelectIndex(Number(event.target.value))}
          />
        </div>

        {hasMarkers ? (
          <>
            <svg
              className="confidence-svg"
              viewBox={`0 0 ${TRACK_SVG_WIDTH} ${CONF_SVG_HEIGHT}`}
              preserveAspectRatio="none"
              role="img"
              aria-label="Tracking confidence strip across frames."
            >
              {confidenceBars}
              <line x1={playheadX} y1="0" x2={playheadX} y2={CONF_SVG_HEIGHT} className="gap-cursor" />
            </svg>
            <div className="timeline-legend" aria-label="Confidence strip legend">
              <span className="timeline-legend-item">
                <span className="timeline-legend-swatch timeline-swatch-ref" aria-hidden="true" />
                Ref
              </span>
              <span className="timeline-legend-item">
                <span className="timeline-legend-swatch timeline-swatch-ok" aria-hidden="true" />
                Good
              </span>
              <span className="timeline-legend-item">
                <span className="timeline-legend-swatch timeline-swatch-low" aria-hidden="true" />
                Low
              </span>
              <span className="timeline-legend-item">
                <span className="timeline-legend-swatch timeline-swatch-manual" aria-hidden="true" />
                Manual
              </span>
              <span className="timeline-legend-item">
                <span className="timeline-legend-swatch timeline-swatch-held" aria-hidden="true" />
                Held
              </span>
              <span className="timeline-legend-item">
                <span className="timeline-legend-swatch timeline-swatch-empty" aria-hidden="true" />
                Empty
              </span>
            </div>
          </>
        ) : null}

        <details className="drawer" open={timing.isVariableFrameRate}>
          <summary className="drawer-summary">
            <span>
              {timing.isVariableFrameRate
                ? 'Frame spacing (uneven timing detected)'
                : 'Frame spacing (steady rate)'}
            </span>
            <IconChevron size={14} className="drawer-chevron" />
          </summary>
          <div className="drawer-body">
            <div className="gap-section">
              <div className="gap-label-row">
                <span className="gap-label">Time gap between each frame</span>
                <span className="gap-legend">
                  <span className="gap-swatch gap-swatch-normal" aria-hidden="true" />
                  Typical
                  <span className="gap-swatch gap-swatch-irregular" aria-hidden="true" />
                  Uneven jump
                </span>
              </div>
              <svg
                className="gap-svg"
                viewBox={`0 0 ${TRACK_SVG_WIDTH} ${GAP_SVG_HEIGHT}`}
                preserveAspectRatio="none"
                role="img"
                aria-label={
                  timing.isVariableFrameRate
                    ? `Frame gap chart highlighting ${timing.irregularFrameIndices.length} uneven timing jumps.`
                    : 'Frame gap chart showing steady frame spacing.'
                }
              >
                {timing.medianGapMs !== null ? (
                  <line
                    x1="0"
                    y1={GAP_SVG_HEIGHT - (timing.medianGapMs / maxGapForScale) * (GAP_SVG_HEIGHT - 6)}
                    x2={TRACK_SVG_WIDTH}
                    y2={GAP_SVG_HEIGHT - (timing.medianGapMs / maxGapForScale) * (GAP_SVG_HEIGHT - 6)}
                    className="gap-median-line"
                  />
                ) : null}
                {gapBars}
                <line x1={playheadX} y1="0" x2={playheadX} y2={GAP_SVG_HEIGHT} className="gap-cursor" />
              </svg>
            </div>
          </div>
        </details>
      </div>
    </section>
  );
}
