import { useEffect, useMemo, useState } from 'react';
import { evaluateCubicBezier, evaluateSpring } from '../../lab/curves';

function usePrefersReducedMotion(): boolean {
  const [reduced, setReduced] = useState<boolean>(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return false;
    }
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  });

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return;
    }
    const query = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = (event: MediaQueryListEvent) => setReduced(event.matches);
    setReduced(query.matches);
    if (typeof query.addEventListener === 'function') {
      query.addEventListener('change', onChange);
      return () => query.removeEventListener('change', onChange);
    }
    return undefined;
  }, []);

  return reduced;
}

export function AnimDropClip() {
  return (
    <div className="lp-anim-drop" aria-hidden="true">
      <div className="lp-drop-slot">
        <svg viewBox="0 0 220 112" className="lp-drop-brackets">
          <path d="M18 32V16H34" />
          <path d="M186 16H202V32" />
          <path d="M202 80V96H186" />
          <path d="M34 96H18V80" />
        </svg>

        <div className="lp-drop-clip">
          <div className="lp-drop-clip-thumb">
            <svg viewBox="0 0 24 24" className="lp-drop-play">
              <path d="M8 6.5v11l9-5.5-9-5.5z" />
            </svg>
          </div>
          <div className="lp-drop-clip-meta">
            <span className="lp-drop-clip-bar lp-drop-clip-bar-title" />
            <span className="lp-drop-clip-bar lp-drop-clip-bar-sub" />
          </div>
          <span className="lp-drop-clip-badge">MP4</span>
        </div>
      </div>
    </div>
  );
}

export function AnimTrackBox() {
  return (
    <div className="lp-anim-track" aria-hidden="true">
      <div className="lp-track-rail" />
      <span className="lp-track-origin" />
      <span className="lp-track-target" />

      <div className="lp-track-mover">
        <div className="lp-track-card">
          <span className="lp-track-card-line" />
          <span className="lp-track-card-sub" />
          <span className="lp-track-card-dot" />
        </div>
        <div className="lp-track-box">
          <span className="lp-track-crosshair lp-track-crosshair-h" />
          <span className="lp-track-crosshair lp-track-crosshair-v" />
        </div>
      </div>
    </div>
  );
}

export function AnimCopyCode() {
  return (
    <div className="lp-anim-copy" aria-hidden="true">
      <div className="lp-copy-top">
        <svg viewBox="0 0 96 34" className="lp-copy-curve">
          <path d="M4 28 C 28 28, 34 6, 92 6" className="lp-copy-curve-path" />
        </svg>
        <span className="lp-copy-badge">Copied</span>
      </div>
      <div className="lp-copy-lines">
        <span className="lp-copy-line lp-copy-line-mid" />
        <span className="lp-copy-line lp-copy-line-accent" />
        <span className="lp-copy-line lp-copy-line-short" />
      </div>
    </div>
  );
}

const STEADY_BARS = [16, 16, 16, 16, 16, 16, 16, 16, 16, 16] as const;
const UNEVEN_BARS = [
  { size: 12, gap: false },
  { size: 34, gap: true },
  { size: 10, gap: false },
  { size: 11, gap: false },
  { size: 28, gap: true },
  { size: 13, gap: false },
  { size: 31, gap: true },
  { size: 12, gap: false },
  { size: 14, gap: false },
] as const;

export function AnimRealTiming() {
  return (
    <div className="lp-anim-timing" aria-hidden="true">
      <div className="lp-timing-row">
        <div className="lp-timing-head">
          <span className="lp-timing-label">Assumed 60 fps spacing</span>
          <span className="lp-timing-meta">16.7 ms every step</span>
        </div>
        <div className="lp-timing-track lp-timing-track-steady">
          {STEADY_BARS.map((h, idx) => (
            <span
              key={idx}
              className="lp-timing-bar lp-timing-bar-steady"
              style={{ flexGrow: h }}
            />
          ))}
          <span className="lp-timing-playhead" />
        </div>
      </div>

      <div className="lp-timing-row">
        <div className="lp-timing-head">
          <span className="lp-timing-label">Real frame timestamps</span>
          <span className="lp-timing-meta">Stutters preserved</span>
        </div>
        <div className="lp-timing-track lp-timing-track-uneven">
          {UNEVEN_BARS.map((bar, idx) => (
            <span
              key={idx}
              className={
                bar.gap
                  ? 'lp-timing-bar lp-timing-bar-uneven lp-timing-bar-gap'
                  : 'lp-timing-bar lp-timing-bar-uneven'
              }
              style={{ flexGrow: bar.size }}
            />
          ))}
          <span className="lp-timing-playhead lp-timing-playhead-uneven" />
        </div>
      </div>

      <p className="lp-timing-caption">
        Orange spans mark dropped frames. Guessing from fps stretches the curve in the wrong place.
      </p>
    </div>
  );
}

type BentoPresetId = 'ease' | 'spring' | 'snappy';

interface BentoPreset {
  readonly id: BentoPresetId;
  readonly label: string;
  readonly durationSec: number;
  readonly code: string;
  readonly evaluate: (u: number) => number;
}

const BENTO_PRESETS: readonly BentoPreset[] = [
  {
    id: 'ease',
    label: 'Smooth ease',
    durationSec: 1.0,
    code: 'cubic-bezier(0.25, 0.1, 0.25, 1)',
    evaluate: (u) => evaluateCubicBezier(u, 0.25, 0.1, 0.25, 1),
  },
  {
    id: 'spring',
    label: 'Bouncy spring',
    durationSec: 1.25,
    code: 'spring(stiffness: 300, damping: 14)',
    evaluate: (u) => evaluateSpring(u * 0.92, 300, 14, 1, 0),
  },
  {
    id: 'snappy',
    label: 'Snappy',
    durationSec: 0.95,
    code: 'cubic-bezier(0.34, 1.56, 0.64, 1)',
    evaluate: (u) => evaluateCubicBezier(u, 0.34, 1.56, 0.64, 1),
  },
];

const PLOT_W = 240;
const PLOT_H = 104;
const PLOT_PAD_X = 14;
const PLOT_PAD_Y = 16;

export function AnimBentoCurve() {
  const reducedMotion = usePrefersReducedMotion();
  const [presetId, setPresetId] = useState<BentoPresetId>('spring');
  const [u, setU] = useState<number>(0.42);

  const preset = BENTO_PRESETS.find((p) => p.id === presetId) ?? BENTO_PRESETS[0]!;

  useEffect(() => {
    if (reducedMotion) {
      setU(0.45);
      return;
    }
    let rafId = 0;
    let lastNow = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - lastNow) / 1000);
      lastNow = now;
      setU((prev) => {
        const next = prev + dt / preset.durationSec;
        return next >= 1 ? next - 1 : next;
      });
      rafId = window.requestAnimationFrame(tick);
    };
    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [preset.durationSec, reducedMotion]);

  const curve = useMemo(() => {
    const innerW = PLOT_W - PLOT_PAD_X * 2;
    const innerH = PLOT_H - PLOT_PAD_Y * 2;
    const yMin = -0.08;
    const yMax = preset.id === 'snappy' ? 1.42 : preset.id === 'spring' ? 1.34 : 1.1;
    const ySpan = yMax - yMin;

    const toX = (t: number) => PLOT_PAD_X + Math.max(0, Math.min(1, t)) * innerW;
    const toY = (val: number) => PLOT_PAD_Y + ((yMax - val) / ySpan) * innerH;

    const parts: string[] = [];
    const steps = 64;
    for (let i = 0; i <= steps; i += 1) {
      const t = i / steps;
      const val = preset.evaluate(t);
      parts.push(`${i === 0 ? 'M' : 'L'} ${toX(t).toFixed(1)} ${toY(val).toFixed(1)}`);
    }

    return {
      pathD: parts.join(' '),
      toX,
      toY,
      yZero: toY(0),
      yOne: toY(1),
    };
  }, [preset]);

  const progress = preset.evaluate(u);
  const dotX = curve.toX(u);
  const dotY = curve.toY(progress);
  const cardShiftPct = Math.max(-6, Math.min(130, progress * 100));

  return (
    <div className="lp-bento-curve">
      <div className="lp-bento-curve-pills" role="group" aria-label="Curve preset">
        {BENTO_PRESETS.map((item) => (
          <button
            key={item.id}
            type="button"
            className="lp-bento-pill"
            aria-pressed={presetId === item.id}
            onClick={() => {
              setPresetId(item.id);
              if (reducedMotion) {
                setU(0.45);
              }
            }}
          >
            {item.label}
          </button>
        ))}
      </div>

      <div className="lp-bento-curve-stage">
        <div className="lp-bento-curve-track" aria-hidden="true">
          <div className="lp-bento-curve-rail" />
          <div
            className="lp-bento-curve-card"
            style={{ transform: `translateX(${cardShiftPct.toFixed(1)}%)` }}
          />
        </div>

        <div className="lp-bento-curve-plot">
          <svg
            viewBox={`0 0 ${PLOT_W} ${PLOT_H}`}
            className="lp-bento-curve-svg"
            role="img"
            aria-label={`${preset.label} curve preview`}
          >
            <line
              x1={PLOT_PAD_X}
              y1={curve.yOne}
              x2={PLOT_W - PLOT_PAD_X}
              y2={curve.yOne}
              className="lp-bento-curve-grid"
            />
            <line
              x1={PLOT_PAD_X}
              y1={curve.yZero}
              x2={PLOT_W - PLOT_PAD_X}
              y2={curve.yZero}
              className="lp-bento-curve-grid"
            />
            <path d={curve.pathD} className="lp-bento-curve-path" />
            <line
              x1={dotX}
              y1={PLOT_PAD_Y}
              x2={dotX}
              y2={PLOT_H - PLOT_PAD_Y}
              className="lp-bento-curve-needle"
            />
            <circle cx={dotX} cy={dotY} r="4" className="lp-bento-curve-dot" />
          </svg>
        </div>
      </div>

      <code className="lp-bento-curve-code">{preset.code}</code>
    </div>
  );
}

export function AnimGhostRace() {
  return (
    <div className="lp-anim-ghost" aria-hidden="true">
      <div className="lp-ghost-track">
        <div className="lp-ghost-rail" />
        <span className="lp-ghost-outline" />
        <span className="lp-ghost-solid" />
      </div>
      <div className="lp-ghost-legend">
        <span className="lp-ghost-key">
          <span className="lp-ghost-swatch lp-ghost-swatch-solid" />
          Measured
        </span>
        <span className="lp-ghost-key">
          <span className="lp-ghost-swatch lp-ghost-swatch-dashed" />
          Fitted
        </span>
      </div>
    </div>
  );
}

interface FormatSample {
  readonly id: 'css' | 'gsap' | 'motion' | 'json';
  readonly label: string;
  readonly snippet: string;
}

const FORMAT_SAMPLES: readonly FormatSample[] = [
  {
    id: 'css',
    label: 'CSS',
    snippet: 'animation: slide 620ms cubic-bezier(0.25, 0.1, 0.25, 1);',
  },
  {
    id: 'gsap',
    label: 'GSAP',
    snippet: 'gsap.to(".card", { x: 240, duration: 0.62, ease: "fit" });',
  },
  {
    id: 'motion',
    label: 'Motion',
    snippet: 'transition={{ type: "spring", stiffness: 300, damping: 14 }}',
  },
  {
    id: 'json',
    label: 'JSON',
    snippet: '{ "durationMs": 620, "bezier": [0.25, 0.1, 0.25, 1] }',
  },
];

export function AnimFormatCycle() {
  const reducedMotion = usePrefersReducedMotion();
  const [activeIndex, setActiveIndex] = useState(0);
  const [userLocked, setUserLocked] = useState(false);

  useEffect(() => {
    if (reducedMotion || userLocked) {
      return;
    }
    const id = window.setInterval(() => {
      setActiveIndex((prev) => (prev + 1) % FORMAT_SAMPLES.length);
    }, 2200);
    return () => window.clearInterval(id);
  }, [reducedMotion, userLocked]);

  const current = FORMAT_SAMPLES[activeIndex] ?? FORMAT_SAMPLES[0]!;

  return (
    <div className="lp-anim-formats">
      <div className="lp-format-pills" role="group" aria-label="Output code format">
        {FORMAT_SAMPLES.map((item, idx) => (
          <button
            key={item.id}
            type="button"
            className="lp-format-pill"
            aria-pressed={idx === activeIndex}
            onClick={() => {
              setUserLocked(true);
              setActiveIndex(idx);
            }}
          >
            {item.label}
          </button>
        ))}
      </div>
      <div className="lp-format-preview">
        <code className="lp-format-code">{current.snippet}</code>
      </div>
    </div>
  );
}
