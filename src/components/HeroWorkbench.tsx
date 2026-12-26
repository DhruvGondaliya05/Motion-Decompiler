import { useEffect, useMemo, useState } from 'react';
import { evaluateSpring } from '../lab/curves';

const DURATION_SEC = 1.9;
const LEAD_IN_SEC = 0.35;
const SPRING_K = 300;
const SPRING_C = 14;
const ACTIVE_SPAN_SEC = 0.95;

const CURVE_W = 340;
const CURVE_H = 104;
const PAD_L = 16;
const PAD_R = 16;
const PAD_T = 16;
const PAD_B = 18;

export function HeroWorkbench() {
  const [progress, setProgress] = useState(() => evaluateSpring(0.18, SPRING_K, SPRING_C, 1, 0));
  const [timeFrac, setTimeFrac] = useState(0.32);

  const curvePath = useMemo(() => {
    const pts: string[] = [];
    const innerW = CURVE_W - PAD_L - PAD_R;
    const innerH = CURVE_H - PAD_T - PAD_B;
    const mapY = (p: number) => PAD_T + ((1.36 - p) / 1.46) * innerH;
    const steps = 90;
    for (let i = 0; i <= steps; i += 1) {
      const f = i / steps;
      const t = f * DURATION_SEC - LEAD_IN_SEC;
      const p = t <= 0 ? 0 : evaluateSpring(t, SPRING_K, SPRING_C, 1, 0);
      const x = PAD_L + f * innerW;
      const y = mapY(p);
      pts.push(`${i === 0 ? 'M' : 'L'} ${x.toFixed(1)} ${y.toFixed(1)}`);
    }
    return pts.join(' ');
  }, []);

  const measuredDots = useMemo(() => {
    const innerW = CURVE_W - PAD_L - PAD_R;
    const innerH = CURVE_H - PAD_T - PAD_B;
    const mapY = (p: number) => PAD_T + ((1.36 - p) / 1.46) * innerH;
    const dots: { x: number; y: number }[] = [];
    for (let i = 0; i <= 22; i += 1) {
      const f = i / 22;
      const t = f * DURATION_SEC - LEAD_IN_SEC;
      const p = t <= 0 ? 0 : evaluateSpring(t, SPRING_K, SPRING_C, 1, 0);
      dots.push({ x: PAD_L + f * innerW, y: mapY(p) });
    }
    return dots;
  }, []);

  useEffect(() => {
    const prefersReduced =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (prefersReduced) {
      return;
    }

    let rafId = 0;
    const startMs = performance.now();
    const tick = (nowMs: number) => {
      const looped = ((nowMs - startMs) / 1000) % DURATION_SEC;
      const localT = looped - LEAD_IN_SEC;
      const p = localT <= 0 ? 0 : evaluateSpring(localT, SPRING_K, SPRING_C, 1, 0);
      setProgress(p);
      setTimeFrac(looped / DURATION_SEC);
      rafId = window.requestAnimationFrame(tick);
    };
    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, []);

  const innerW = CURVE_W - PAD_L - PAD_R;
  const innerH = CURVE_H - PAD_T - PAD_B;
  const yZero = PAD_T + ((1.36 - 0) / 1.46) * innerH;
  const yOne = PAD_T + ((1.36 - 1) / 1.46) * innerH;
  const dotX = PAD_L + timeFrac * innerW;
  const dotY = PAD_T + ((1.36 - progress) / 1.46) * innerH;

  // Map spring progress [0 -> 1.25] inside the demo track (viewBox 340 x 96).
  const cardCenterX = 76 + progress * 176;
  const displayMs = Math.round(
    Math.max(0, Math.min(ACTIVE_SPAN_SEC, timeFrac * DURATION_SEC - LEAD_IN_SEC)) * 1000,
  );

  return (
    <div className="hero-workbench" aria-label="Live example showing a moving card, its measured spring curve, and matching code">
      <div className="hw-chrome">
        <span className="hw-dots" aria-hidden="true">
          <i />
          <i />
          <i />
        </span>
        <span className="hw-title">spring-demo.mp4</span>
        <span className="hw-pill">60 fps · live</span>
      </div>

      <div className="hw-stage">
        <svg viewBox="0 0 340 96" className="hw-stage-svg" aria-hidden="true">
          <line x1="76" y1="48" x2={cardCenterX} y2="48" className="hw-trail" strokeDasharray="3 4" />
          <circle cx="76" cy="48" r="3.5" className="hw-origin-dot" />
          <g transform={`translate(${(cardCenterX - 36).toFixed(1)}, 23)`}>
            <rect x="-5" y="-5" width="82" height="60" rx="11" className="hw-track-box" strokeDasharray="4 3" />
            <rect x="0" y="0" width="72" height="50" rx="9" className="hw-card" />
            <rect x="11" y="13" width="38" height="5" rx="2.5" className="hw-card-bar-hi" />
            <rect x="11" y="24" width="26" height="4" rx="2" className="hw-card-bar" />
            <circle cx="56" cy="34" r="4" className="hw-card-dot" />
          </g>
        </svg>
        <div className="hw-stage-hud">
          <span>Tracked box</span>
          <span className="mono-num">t = {displayMs} ms</span>
        </div>
      </div>

      <div className="hw-curve">
        <div className="hw-section-label">
          <span>Measured dots vs. fitted spring</span>
          <span className="hw-legend-inline">
            <span className="hw-dot-sample" /> measured
            <span className="hw-line-sample" /> fitted
          </span>
        </div>
        <svg viewBox={`0 0 ${CURVE_W} ${CURVE_H}`} className="hw-curve-svg" aria-hidden="true">
          <line x1={PAD_L} y1={yOne} x2={CURVE_W - PAD_R} y2={yOne} className="hw-grid-line" strokeDasharray="3 3" />
          <line x1={PAD_L} y1={yZero} x2={CURVE_W - PAD_R} y2={yZero} className="hw-grid-line" />
          <path d={curvePath} fill="none" strokeWidth="2.2" className="hw-fit-path" />
          {measuredDots.map((d, idx) => (
            <circle key={idx} cx={d.x} cy={d.y} r="2.2" className="hw-measured-dot" />
          ))}
          <line x1={dotX} y1={PAD_T} x2={dotX} y2={CURVE_H - PAD_B} className="hw-cursor" />
          <circle cx={dotX} cy={dotY} r="4.5" className="hw-cursor-dot" />
        </svg>
      </div>

      <div className="hw-code">
        <span className="hw-code-tag">motion/react</span>
        <code className="hw-code-line">
          {'{ type: "spring", stiffness: 300, damping: 14, mass: 1 }'}
        </code>
      </div>
    </div>
  );
}
