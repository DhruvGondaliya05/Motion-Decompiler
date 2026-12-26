import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { formatCssLinearEasing, simplifyToLinearStops } from '../fitting/rdp';
import { evaluateCubicBezier, evaluateSpring } from '../lab/curves';
import { IconPause, IconPlay } from './Icons';

type PresetId = 'spring' | 'ease' | 'overshoot';
type CodeTab = 'css' | 'gsap' | 'motion';

interface DemoPreset {
  readonly id: PresetId;
  readonly label: string;
  readonly summary: string;
  readonly totalSec: number;
  readonly leadInSec: number;
  readonly activeSec: number;
  readonly evaluate: (localSec: number) => number;
}

const TOTAL_FRAMES = 60;
const CURVE_W = 360;
const CURVE_H = 154;
const PAD_L = 34;
const PAD_R = 14;
const PAD_T = 18;
const PAD_B = 24;

const DEMO_PRESETS: readonly DemoPreset[] = [
  {
    id: 'spring',
    label: 'Bouncy spring',
    summary: 'k: 300, c: 14, m: 1',
    totalSec: 1.5,
    leadInSec: 0.22,
    activeSec: 0.92,
    evaluate: (localSec) =>
      localSec <= 0 ? 0 : evaluateSpring(localSec, 300, 14, 1, 0),
  },
  {
    id: 'ease',
    label: 'Smooth ease',
    summary: 'cubic-bezier(0.25, 0.1, 0.25, 1)',
    totalSec: 1.2,
    leadInSec: 0.2,
    activeSec: 0.6,
    evaluate: (localSec) =>
      localSec <= 0
        ? 0
        : localSec >= 0.6
          ? 1
          : evaluateCubicBezier(localSec / 0.6, 0.25, 0.1, 0.25, 1),
  },
  {
    id: 'overshoot',
    label: 'Snappy overshoot',
    summary: 'cubic-bezier(0.34, 1.56, 0.64, 1)',
    totalSec: 1.25,
    leadInSec: 0.2,
    activeSec: 0.65,
    evaluate: (localSec) =>
      localSec <= 0
        ? 0
        : localSec >= 0.65
          ? 1
          : evaluateCubicBezier(localSec / 0.65, 0.34, 1.56, 0.64, 1),
  },
];

function buildCodeSnippet(preset: DemoPreset, tab: CodeTab): string {
  if (preset.id === 'spring') {
    if (tab === 'motion') {
      return [
        'import { motion } from "motion/react";',
        '',
        '<motion.div',
        '  initial={{ x: 0 }}',
        '  animate={{ x: 240 }}',
        '  transition={{',
        '    type: "spring",',
        '    stiffness: 300,',
        '    damping: 14,',
        '    mass: 1,',
        '  }}',
        '/>',
      ].join('\n');
    }

    const samples: { u: number; p: number }[] = [];
    for (let i = 0; i <= 48; i += 1) {
      const u = i / 48;
      samples.push({
        u,
        p: evaluateSpring(u * preset.activeSec, 300, 14, 1, 0),
      });
    }
    const stops = simplifyToLinearStops(samples, 0.014);

    if (tab === 'css') {
      const linearFn = formatCssLinearEasing(stops);
      return [
        '.card {',
        `  animation: move ${Math.round(preset.activeSec * 1000)}ms`,
        `    ${linearFn} forwards;`,
        '}',
        '',
        '@keyframes move {',
        '  from { translate: 0px 0; }',
        '  to { translate: 240px 0; }',
        '}',
      ].join('\n');
    }

    const segs = stops
      .slice(1, -1)
      .map((s) => `L${(s.pct / 100).toFixed(3)},${s.value.toFixed(3)}`)
      .join(' ');
    return [
      'gsap.registerPlugin(CustomEase);',
      'CustomEase.create(',
      '  "bounceSpring",',
      `  "M0,0 ${segs} L1,1"`,
      ');',
      '',
      'gsap.fromTo(".card",',
      '  { x: 0 },',
      `  { x: 240, duration: ${preset.activeSec.toFixed(2)},`,
      '    ease: "bounceSpring" }',
      ');',
    ].join('\n');
  }

  const bezier =
    preset.id === 'ease' ? ([0.25, 0.1, 0.25, 1] as const) : ([0.34, 1.56, 0.64, 1] as const);
  const bStr = bezier.join(', ');
  const durMs = Math.round(preset.activeSec * 1000);
  const durSec = preset.activeSec.toFixed(2);
  const easeName = preset.id === 'ease' ? 'smoothEase' : 'snappySnap';

  if (tab === 'css') {
    return [
      '.card {',
      `  animation: move ${durMs}ms`,
      `    cubic-bezier(${bStr}) forwards;`,
      '}',
      '',
      '@keyframes move {',
      '  from { translate: 0px 0; }',
      '  to { translate: 240px 0; }',
      '}',
    ].join('\n');
  }

  if (tab === 'gsap') {
    return [
      'gsap.registerPlugin(CustomEase);',
      `CustomEase.create("${easeName}",`,
      `  "M0,0 C${bezier[0]},${bezier[1]} ${bezier[2]},${bezier[3]} 1,1"`,
      ');',
      '',
      'gsap.fromTo(".card",',
      '  { x: 0 },',
      `  { x: 240, duration: ${durSec},`,
      `    ease: "${easeName}" }`,
      ');',
    ].join('\n');
  }

  return [
    'import { motion } from "motion/react";',
    '',
    '<motion.div',
    '  initial={{ x: 0 }}',
    '  animate={{ x: 240 }}',
    '  transition={{',
    `    duration: ${durSec},`,
    `    ease: [${bStr}],`,
    '  }}',
    '/>',
  ].join('\n');
}

function readReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

export function HeroWorkbench() {
  const [presetId, setPresetId] = useState<PresetId>('spring');
  const [codeTab, setCodeTab] = useState<CodeTab>('css');
  const [timeFrac, setTimeFrac] = useState(0.32);
  const [isPlaying, setIsPlaying] = useState(() => !readReducedMotion());
  const [isDragging, setIsDragging] = useState(false);

  const svgRef = useRef<SVGSVGElement | null>(null);
  const timeFracRef = useRef(timeFrac);
  timeFracRef.current = timeFrac;

  const preset = DEMO_PRESETS.find((item) => item.id === presetId) ?? DEMO_PRESETS[0]!;

  // Deterministic curve bounds & sampled dots for the focal center scope.
  const scope = useMemo(() => {
    const innerW = CURVE_W - PAD_L - PAD_R;
    const innerH = CURVE_H - PAD_T - PAD_B;
    const pLow = -0.1;
    const pHigh = preset.id === 'overshoot' ? 1.44 : preset.id === 'spring' ? 1.36 : 1.14;
    const span = pHigh - pLow;
    const toX = (f: number) => PAD_L + Math.max(0, Math.min(1, f)) * innerW;
    const toY = (p: number) => PAD_T + ((pHigh - p) / span) * innerH;

    const samples: string[] = [];
    const totalSteps = 100;
    for (let i = 0; i <= totalSteps; i += 1) {
      const f = i / totalSteps;
      const p = preset.evaluate(f * preset.totalSec - preset.leadInSec);
      samples.push(`${i === 0 ? 'M' : 'L'} ${toX(f).toFixed(1)} ${toY(p).toFixed(1)}`);
    }

    const dots: { x: number; y: number }[] = [];
    const dotCount = 26;
    for (let i = 0; i < dotCount; i += 1) {
      const f = i / (dotCount - 1);
      const p = preset.evaluate(f * preset.totalSec - preset.leadInSec);
      dots.push({ x: toX(f), y: toY(p) });
    }

    return {
      innerW,
      innerH,
      toX,
      toY,
      pathD: samples.join(' '),
      dots,
      yZero: toY(0),
      yHalf: toY(0.5),
      yOne: toY(1),
    };
  }, [preset]);

  const codeSnippet = useMemo(() => buildCodeSnippet(preset, codeTab), [preset, codeTab]);

  useEffect(() => {
    if (!isPlaying) {
      return;
    }
    let rafId = 0;
    let lastNow = performance.now();
    const tick = (now: number) => {
      const dtSec = Math.min(0.05, (now - lastNow) / 1000);
      lastNow = now;
      setTimeFrac((prev) => {
        const next = prev + dtSec / preset.totalSec;
        return next >= 1 ? next - 1 : next;
      });
      rafId = window.requestAnimationFrame(tick);
    };
    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [isPlaying, preset.totalSec]);

  function scrubAtClientX(clientX: number) {
    const svg = svgRef.current;
    if (!svg) return;
    const rect = svg.getBoundingClientRect();
    const svgX = ((clientX - rect.left) / Math.max(1, rect.width)) * CURVE_W;
    const f = Math.max(0, Math.min(1, (svgX - PAD_L) / scope.innerW));
    setTimeFrac(f);
  }

  function handlePointerDown(event: ReactPointerEvent<SVGSVGElement>) {
    if (event.button !== 0) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    setIsPlaying(false);
    setIsDragging(true);
    scrubAtClientX(event.clientX);
  }

  function handlePointerMove(event: ReactPointerEvent<SVGSVGElement>) {
    if (!isDragging) return;
    scrubAtClientX(event.clientX);
  }

  function handlePointerUp(event: ReactPointerEvent<SVGSVGElement>) {
    if (!isDragging) return;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    setIsDragging(false);
  }

  const localSec = timeFrac * preset.totalSec - preset.leadInSec;
  const progress = preset.evaluate(localSec);
  const frameNumber = Math.min(TOTAL_FRAMES, Math.max(1, Math.round(timeFrac * (TOTAL_FRAMES - 1)) + 1));
  const elapsedMs = Math.round(timeFrac * preset.totalSec * 1000);

  const playheadX = scope.toX(timeFrac);
  const playheadY = scope.toY(progress);

  // Move card inside Chamber 1 aperture (viewBox 296 x 154).
  const startX = 56;
  const travelPx = 152;
  const cardCenterX = startX + progress * travelPx;
  const ghostCenterX = startX + progress * travelPx;

  return (
    <section
      className="hero-bench"
      aria-label="Interactive demo bench comparing a moving card, its synced motion curve, and matching code"
    >
      <div className="bench-strip">
        <div className="bench-presets" role="group" aria-label="Demo curve preset">
          {DEMO_PRESETS.map((item) => (
            <button
              key={item.id}
              type="button"
              className="seg-button"
              aria-pressed={presetId === item.id}
              onClick={() => setPresetId(item.id)}
            >
              {item.label}
            </button>
          ))}
        </div>

        <div className="bench-controls-right">
          <button
            type="button"
            className="bench-play-btn"
            aria-pressed={isPlaying}
            onClick={() => setIsPlaying((p) => !p)}
          >
            {isPlaying ? <IconPause size={12} /> : <IconPlay size={12} />}
            <span>{isPlaying ? 'Pause' : 'Play'}</span>
          </button>

          <div className="bench-telemetry" aria-live="off">
            <span className="mono-num">
              Frame {String(frameNumber).padStart(2, '0')} / {TOTAL_FRAMES}
            </span>
            <span className="bench-tel-sep" aria-hidden="true" />
            <span className="mono-num">{String(elapsedMs).padStart(4, ' ')} ms</span>
          </div>
        </div>
      </div>

      <div className="bench-chambers">
        {/* Chamber 1: Video frame aperture */}
        <div className="bench-chamber bench-chamber-video">
          <div className="bench-chamber-head">
            <span className="bench-chamber-title">Video frame</span>
            <span className="bench-chamber-meta">{preset.summary}</span>
          </div>
          <div className="bench-aperture">
            <svg viewBox="0 0 296 154" className="bench-video-svg" aria-hidden="true">
              {/* Subtle optical corner marks */}
              <path d="M14 24V14H24M272 14H282V24M282 130V140H272M24 140H14V130" className="bench-corner" />
              <line x1={startX} y1="77" x2={startX + travelPx} y2="77" className="bench-rail" />
              <circle cx={startX} cy="77" r="3" className="bench-origin" />
              <circle cx={startX + travelPx} cy="77" r="3" className="bench-target" />

              {/* Dashed amber fitted ghost box */}
              <g transform={`translate(${(ghostCenterX - 38).toFixed(1)}, 49)`}>
                <rect x="-4" y="-4" width="84" height="64" rx="7" className="bench-ghost-rect" />
              </g>

              {/* Notification card + solid cobalt tracking box */}
              <g transform={`translate(${(cardCenterX - 38).toFixed(1)}, 49)`}>
                <rect x="0" y="0" width="76" height="56" rx="6" className="bench-card-bg" />
                <rect x="10" y="13" width="38" height="6" rx="2" className="bench-card-title" />
                <rect x="10" y="25" width="26" height="4" rx="2" className="bench-card-sub" />
                <rect x="10" y="34" width="52" height="4" rx="2" className="bench-card-sub" />
                <circle cx="62" cy="16" r="3.5" className="bench-card-badge" />

                <rect x="-2" y="-2" width="80" height="60" rx="7" className="bench-track-rect" />
                <line x1="38" y1="22" x2="38" y2="34" className="bench-crosshair" />
                <line x1="32" y1="28" x2="44" y2="28" className="bench-crosshair" />
              </g>
            </svg>
          </div>
          <p className="bench-chamber-caption">
            Solid cobalt marks the tracked box. Dashed amber previews the fitted curve.
          </p>
        </div>

        {/* Chamber 2: Synced motion curve (primary focal scope) */}
        <div className="bench-chamber bench-chamber-curve">
          <div className="bench-chamber-head">
            <span className="bench-chamber-title">Synced motion curve</span>
            <span className="bench-legend">
              <span className="legend-dot" aria-hidden="true" />
              Measured
              <span className="legend-dash" aria-hidden="true" />
              Fitted
            </span>
          </div>

          <div className="bench-scope-wrap">
            <svg
              ref={svgRef}
              viewBox={`0 0 ${CURVE_W} ${CURVE_H}`}
              className="bench-curve-svg"
              data-testid="hero-curve-svg"
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUp}
              onPointerCancel={handlePointerUp}
              role="img"
              aria-label={`Interactive ${preset.label} progress curve. Click or drag to scrub.`}
            >
              {/* Faint vertical quarter-time gridlines */}
              {[0.25, 0.5, 0.75].map((q) => (
                <line
                  key={q}
                  x1={PAD_L + q * scope.innerW}
                  y1={PAD_T}
                  x2={PAD_L + q * scope.innerW}
                  y2={CURVE_H - PAD_B}
                  className="bench-grid-vert"
                />
              ))}

              {/* Calibrated horizontal reference lines */}
              <line x1={PAD_L} y1={scope.yOne} x2={CURVE_W - PAD_R} y2={scope.yOne} className="curve-ref-line" />
              <line x1={PAD_L} y1={scope.yHalf} x2={CURVE_W - PAD_R} y2={scope.yHalf} className="bench-grid-half" />
              <line x1={PAD_L} y1={scope.yZero} x2={CURVE_W - PAD_R} y2={scope.yZero} className="axis-line" />
              <line x1={PAD_L} y1={PAD_T} x2={PAD_L} y2={CURVE_H - PAD_B} className="axis-line" />

              <text x={PAD_L - 7} y={scope.yOne + 3.5} className="axis-label" textAnchor="end">
                1.0
              </text>
              <text x={PAD_L - 7} y={scope.yHalf + 3.5} className="axis-label" textAnchor="end">
                0.5
              </text>
              <text x={PAD_L - 7} y={scope.yZero + 3.5} className="axis-label" textAnchor="end">
                0.0
              </text>

              <path
                d={scope.pathD}
                fill="none"
                strokeWidth="2.3"
                strokeDasharray="5 3.5"
                className="graph-fitted-line"
              />

              {scope.dots.map((dot, idx) => (
                <circle key={idx} cx={dot.x} cy={dot.y} r="2.6" className="graph-measured-dot" />
              ))}

              <line x1={playheadX} y1={PAD_T} x2={playheadX} y2={CURVE_H - PAD_B} className="bench-needle" />
              <circle cx={playheadX} cy={playheadY} r="4.5" className="graph-playhead-dot" />

              <text x={PAD_L} y={CURVE_H - 7} className="axis-label" textAnchor="start">
                0 ms
              </text>
              <text x={CURVE_W - PAD_R} y={CURVE_H - 7} className="axis-label" textAnchor="end">
                {Math.round(preset.totalSec * 1000)} ms
              </text>
            </svg>
          </div>

          <div className="bench-scrubber-row">
            <input
              type="range"
              className="bench-range"
              min={0}
              max={1000}
              step={1}
              value={Math.round(timeFrac * 1000)}
              aria-label="Scrub interactive demo"
              onChange={(event) => {
                setIsPlaying(false);
                setTimeFrac(Number(event.target.value) / 1000);
              }}
            />
            <span className="bench-scrub-hint">Drag curve or slider to scrub</span>
          </div>
        </div>

        {/* Chamber 3: Ready code output */}
        <div className="bench-chamber bench-chamber-code">
          <div className="bench-chamber-head">
            <span className="bench-chamber-title">Ready code</span>
            <div className="seg-group" role="tablist" aria-label="Demo code format">
              {(['css', 'gsap', 'motion'] as const).map((tab) => (
                <button
                  key={tab}
                  type="button"
                  role="tab"
                  className="seg-button seg-button-sm"
                  aria-selected={codeTab === tab}
                  onClick={() => setCodeTab(tab)}
                >
                  {tab === 'css' ? 'CSS' : tab === 'gsap' ? 'GSAP' : 'Motion'}
                </button>
              ))}
            </div>
          </div>

          <pre className="bench-code-well" data-testid="hero-code-preview">
            <code>{codeSnippet}</code>
          </pre>

          <p className="bench-chamber-caption">
            Updates live with each preset. Real exports also measure scale, opacity, and frame error.
          </p>
        </div>
      </div>
    </section>
  );
}
