import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import {
  HOW_IT_WORKS_STEPS,
  buildDemoTimestampBars,
  buildSampleProgressSeries,
  buildSampleResidualDemo,
  computeGuideZnccHeatmap,
  computeOpacityBlendDemo,
  computeScaleSweepDemo,
  computeSubPixelDemo,
  sampleInteractiveBezier,
  sampleInteractiveSpring,
  type GuideGapBar,
} from '../guide/howItWorksMath';
import { evaluateCubicBezier, evaluateSpring } from '../lab/curves';
import type { AxisFitResult, MotionFitResult } from '../fitting/types';
import { isIrregularGap } from '../video/frameTiming';
import type { LoadedClipData } from '../video/types';
import { IconSparkles } from './Icons';

interface HowItWorksScreenProps {
  readonly clip: LoadedClipData | null;
  readonly motionFit: MotionFitResult | null;
  readonly activeAxisFit: AxisFitResult | null;
  readonly isGeneratingSample: boolean;
  readonly onTrySample: () => void;
  readonly onOpenWorkspace: () => void;
}

function heatCellColor(score: number): string {
  const t = Math.max(0, Math.min(1, (score + 0.1) / 1.1));
  if (t > 0.85) return 'var(--measured)';
  if (t > 0.65) return 'color-mix(in srgb, var(--measured) 68%, var(--well))';
  if (t > 0.45) return 'color-mix(in srgb, var(--measured) 40%, var(--well))';
  if (t > 0.25) return 'color-mix(in srgb, var(--measured) 18%, var(--well))';
  return 'var(--well)';
}

function StepHeader({
  number,
  title,
  body,
  sourceTag,
}: {
  readonly number: number;
  readonly title: string;
  readonly body: string;
  readonly sourceTag?: string;
}) {
  return (
    <div className="guide-step-copy">
      <div className="guide-step-kicker">
        <span className="step-circle">{number}</span>
        <h2 className="guide-step-title">{title}</h2>
        {sourceTag ? <span className="timing-badge">{sourceTag}</span> : null}
      </div>
      <p className="guide-step-body">{body}</p>
    </div>
  );
}

function Step1Timestamps({ clip }: { readonly clip: LoadedClipData | null }) {
  const hasUserClip = clip !== null && clip.frames.length > 1;
  const [mode, setMode] = useState<'clip' | 'uneven' | 'steady'>(
    hasUserClip ? 'clip' : 'uneven',
  );
  const [selectedIdx, setSelectedIdx] = useState<number | null>(null);

  useEffect(() => {
    if (hasUserClip) setMode('clip');
  }, [hasUserClip]);

  const bars: readonly GuideGapBar[] = useMemo(() => {
    if (mode === 'clip' && clip && clip.frames.length > 1) {
      const slice = clip.frames.slice(1, 37);
      return slice.map((frame) => {
        const gap = frame.deltaMs ?? 0;
        return {
          index: frame.index,
          timestampMs: Number((frame.timestamp * 1000).toFixed(1)),
          gapMs: Number(gap.toFixed(1)),
          irregular: isIrregularGap(gap, clip.metadata.timing.medianGapMs),
        };
      });
    }
    return buildDemoTimestampBars(mode === 'steady' ? 'steady' : 'uneven');
  }, [clip, mode]);

  const maxGap = Math.max(24, ...bars.map((b) => b.gapMs));
  const irregularCount = bars.filter((b) => b.irregular).length;
  const activeBar =
    bars.find((b) => b.index === selectedIdx) ??
    bars.find((b) => b.irregular) ??
    bars[0]!;
  const stepInfo = HOW_IT_WORKS_STEPS[0]!;

  return (
    <article id={`guide-${stepInfo.id}`} className="guide-row">
      <StepHeader
        number={stepInfo.number}
        title={stepInfo.title}
        body={stepInfo.body}
        sourceTag={mode === 'clip' && clip ? clip.metadata.fileName : undefined}
      />

      <div className="guide-visual">
        <div className="guide-toolbar">
          <div className="seg-group" role="group" aria-label="Timestamp strip source">
            {hasUserClip ? (
              <button
                type="button"
                className="seg-button"
                aria-pressed={mode === 'clip'}
                onClick={() => {
                  setMode('clip');
                  setSelectedIdx(null);
                }}
              >
                Your clip
              </button>
            ) : null}
            <button
              type="button"
              className="seg-button"
              aria-pressed={mode === 'uneven'}
              onClick={() => {
                setMode('uneven');
                setSelectedIdx(null);
              }}
            >
              Uneven timing
            </button>
            <button
              type="button"
              className="seg-button"
              aria-pressed={mode === 'steady'}
              onClick={() => {
                setMode('steady');
                setSelectedIdx(null);
              }}
            >
              Steady 60 fps
            </button>
          </div>
          <span className="mono-meta" data-testid="guide-step1-readout">
            {irregularCount > 0 ? `${irregularCount} uneven jump(s)` : 'Steady spacing'}
          </span>
        </div>

        <svg
          viewBox="0 0 460 120"
          className="guide-svg"
          role="img"
          aria-label="Bar chart of millisecond time gaps between consecutive video frames."
        >
          <line x1="20" y1="92" x2="444" y2="92" className="axis-line" />
          <line
            x1="20"
            y1={92 - (16.7 / maxGap) * 70}
            x2="444"
            y2={92 - (16.7 / maxGap) * 70}
            className="curve-ref-line"
          />
          {bars.map((bar, i) => {
            const slotW = 424 / Math.max(1, bars.length);
            const x = 20 + i * slotW + 2;
            const w = Math.max(4, slotW - 4);
            const h = Math.max(4, (bar.gapMs / maxGap) * 70);
            const y = 92 - h;
            const isActive = bar.index === activeBar.index;
            return (
              <rect
                key={bar.index}
                x={x}
                y={y}
                width={w}
                height={h}
                rx="2"
                className={
                  bar.irregular
                    ? isActive
                      ? 'guide-bar-warn guide-bar-active'
                      : 'guide-bar-warn'
                    : isActive
                      ? 'guide-bar-normal guide-bar-active'
                      : 'guide-bar-normal'
                }
                onClick={() => setSelectedIdx(bar.index)}
              />
            );
          })}
          <text x="20" y="110" className="axis-label">
            Click any bar to inspect gap
          </text>
          <text x="444" y="110" className="axis-label" textAnchor="end">
            F{activeBar.index + 1}: {activeBar.gapMs.toFixed(1)} ms at {activeBar.timestampMs.toFixed(0)} ms
          </text>
        </svg>
      </div>
    </article>
  );
}

function Step2Matching() {
  const [framePos, setFramePos] = useState(32);
  const progress01 = framePos / 100;
  const heatmap = useMemo(() => computeGuideZnccHeatmap(progress01), [progress01]);
  const cellW = 460 / heatmap.cols;
  const cellH = 128 / heatmap.rows;
  const stepInfo = HOW_IT_WORKS_STEPS[1]!;

  return (
    <article id={`guide-${stepInfo.id}`} className="guide-row">
      <StepHeader number={stepInfo.number} title={stepInfo.title} body={stepInfo.body} />

      <div className="guide-visual">
        <div className="guide-toolbar">
          <label className="guide-slider-label" htmlFor="guide-match-slider">
            Card position along clip
          </label>
          <input
            id="guide-match-slider"
            type="range"
            className="guide-range"
            min={0}
            max={100}
            value={framePos}
            onChange={(event) => setFramePos(Number(event.target.value))}
          />
          <span className="mono-meta" data-testid="guide-step2-readout">
            Peak {heatmap.peakScore.toFixed(2)} at cell ({heatmap.peakCol + 1}, {heatmap.peakRow + 1})
          </span>
        </div>

        <svg
          viewBox="0 0 460 128"
          className="guide-svg guide-svg-heatmap"
          role="img"
          aria-label={`ZNCC similarity heat map with peak score ${heatmap.peakScore.toFixed(2)}.`}
        >
          {heatmap.scores.map((score, idx) => {
            const col = idx % heatmap.cols;
            const row = Math.floor(idx / heatmap.cols);
            return (
              <rect
                key={idx}
                x={col * cellW}
                y={row * cellH}
                width={cellW + 0.5}
                height={cellH + 0.5}
                fill={heatCellColor(score)}
              />
            );
          })}
          <circle
            cx={(heatmap.peakCol + 0.5) * cellW}
            cy={(heatmap.peakRow + 0.5) * cellH}
            r="6"
            className="guide-peak-ring"
          />
        </svg>
      </div>
    </article>
  );
}

function Step3SubPixel() {
  const [offsetHundredths, setOffsetHundredths] = useState(25);
  const trueOffset = offsetHundredths / 100;
  const demo = useMemo(() => computeSubPixelDemo(trueOffset), [trueOffset]);

  // Fit parabola y = a*x^2 + b*x + c through (-1, sMinus), (0, sZero), (1, sPlus).
  const curveInfo = useMemo(() => {
    const a = (demo.sMinus + demo.sPlus) / 2 - demo.sZero;
    const b = (demo.sPlus - demo.sMinus) / 2;
    const c = demo.sZero;
    const evalP = (x: number) => a * x * x + b * x + c;
    const minY = Math.min(demo.sMinus, demo.sPlus, demo.sZero) - 0.015;
    const maxY = Math.max(demo.sZero, evalP(demo.estimatedOffset)) + 0.015;
    const span = Math.max(0.02, maxY - minY);
    const toX = (x: number) => 60 + ((x + 1.15) / 2.3) * 340;
    const toY = (y: number) => 18 + ((maxY - y) / span) * 86;

    const pts: string[] = [];
    for (let i = 0; i <= 48; i += 1) {
      const x = -1.1 + (i / 48) * 2.2;
      pts.push(`${i === 0 ? 'M' : 'L'} ${toX(x).toFixed(1)} ${toY(evalP(x)).toFixed(1)}`);
    }
    return {
      pathD: pts.join(' '),
      toX,
      toY,
      peakY: evalP(demo.estimatedOffset),
    };
  }, [demo]);

  const stepInfo = HOW_IT_WORKS_STEPS[2]!;

  return (
    <article id={`guide-${stepInfo.id}`} className="guide-row">
      <StepHeader number={stepInfo.number} title={stepInfo.title} body={stepInfo.body} />

      <div className="guide-visual">
        <div className="guide-toolbar">
          <label className="guide-slider-label" htmlFor="guide-subpixel-slider">
            Sub-pixel shift
          </label>
          <input
            id="guide-subpixel-slider"
            type="range"
            className="guide-range"
            min={-45}
            max={45}
            value={offsetHundredths}
            onChange={(event) => setOffsetHundredths(Number(event.target.value))}
          />
          <span className="mono-meta" data-testid="guide-step3-readout">
            Est {demo.estimatedOffset >= 0 ? '+' : ''}
            {demo.estimatedOffset.toFixed(2)} px (err {demo.errorPx.toFixed(2)} px)
          </span>
        </div>

        <svg
          viewBox="0 0 460 128"
          className="guide-svg"
          role="img"
          aria-label="Three pixel scores with a parabola fitted through them to estimate sub-pixel offset."
        >
          <line x1="60" y1="104" x2="400" y2="104" className="axis-line" />
          <line x1={curveInfo.toX(0)} y1="16" x2={curveInfo.toX(0)} y2="104" className="curve-ref-line" />
          <path d={curveInfo.pathD} fill="none" strokeWidth="2.2" className="graph-fitted-line" />

          {[
            { x: -1, y: demo.sMinus, label: '−1 px' },
            { x: 0, y: demo.sZero, label: '0 px' },
            { x: 1, y: demo.sPlus, label: '+1 px' },
          ].map((pt) => (
            <g key={pt.label}>
              <circle cx={curveInfo.toX(pt.x)} cy={curveInfo.toY(pt.y)} r="4.5" className="graph-measured-dot" />
              <text x={curveInfo.toX(pt.x)} y="119" className="axis-label" textAnchor="middle">
                {pt.label}
              </text>
            </g>
          ))}

          <line
            x1={curveInfo.toX(demo.estimatedOffset)}
            y1={curveInfo.toY(curveInfo.peakY)}
            x2={curveInfo.toX(demo.estimatedOffset)}
            y2="104"
            className="guide-peak-drop"
          />
          <circle
            cx={curveInfo.toX(demo.estimatedOffset)}
            cy={curveInfo.toY(curveInfo.peakY)}
            r="5"
            className="graph-playhead-dot"
          />
        </svg>
      </div>
    </article>
  );
}

function Step4Scale({
  activeAxisFit,
}: {
  readonly activeAxisFit: AxisFitResult | null;
}) {
  const initialScalePct =
    activeAxisFit && activeAxisFit.axis === 'scale'
      ? Math.round(Math.max(50, Math.min(150, activeAxisFit.prepared.startValue * 100)))
      : 80;
  const [scalePct, setScalePct] = useState(initialScalePct);
  const sweep = useMemo(() => computeScaleSweepDemo(scalePct / 100), [scalePct]);
  const stepInfo = HOW_IT_WORKS_STEPS[3]!;

  return (
    <article id={`guide-${stepInfo.id}`} className="guide-row">
      <StepHeader number={stepInfo.number} title={stepInfo.title} body={stepInfo.body} />

      <div className="guide-visual">
        <div className="guide-toolbar">
          <label className="guide-slider-label" htmlFor="guide-scale-slider">
            Test item size
          </label>
          <input
            id="guide-scale-slider"
            type="range"
            className="guide-range"
            min={50}
            max={150}
            value={scalePct}
            onChange={(event) => setScalePct(Number(event.target.value))}
          />
          <span className="mono-meta" data-testid="guide-step4-readout">
            Target {(scalePct / 100).toFixed(2)}×, winner {sweep.winnerScale.toFixed(2)}×
          </span>
        </div>

        <svg
          viewBox="0 0 460 128"
          className="guide-svg"
          role="img"
          aria-label="Bar chart showing match scores for each candidate scale."
        >
          <line x1="28" y1="98" x2="438" y2="98" className="axis-line" />
          {sweep.bars.map((bar, i) => {
            const slotW = 410 / sweep.bars.length;
            const w = Math.max(18, slotW - 14);
            const x = 28 + i * slotW + 7;
            const h = Math.max(4, bar.score * 74);
            const y = 98 - h;
            return (
              <g key={bar.scale}>
                <rect
                  x={x}
                  y={y}
                  width={w}
                  height={h}
                  rx="3"
                  className={bar.isWinner ? 'guide-bar-winner' : 'guide-bar-normal'}
                />
                <text x={x + w / 2} y={y - 5} className="axis-label" textAnchor="middle">
                  {(bar.score * 100).toFixed(0)}%
                </text>
                <text x={x + w / 2} y="114" className="axis-label" textAnchor="middle">
                  {bar.scale.toFixed(2)}×
                </text>
              </g>
            );
          })}
        </svg>
      </div>
    </article>
  );
}

function Step5Opacity() {
  const [alphaPct, setAlphaPct] = useState(55);
  const demo = useMemo(() => computeOpacityBlendDemo(alphaPct / 100), [alphaPct]);
  const [r, g, b] = demo.observedRgb;
  const stepInfo = HOW_IT_WORKS_STEPS[4]!;

  return (
    <article id={`guide-${stepInfo.id}`} className="guide-row">
      <StepHeader number={stepInfo.number} title={stepInfo.title} body={stepInfo.body} />

      <div className="guide-visual">
        <div className="guide-toolbar">
          <label className="guide-slider-label" htmlFor="guide-opacity-slider">
            Blend opacity
          </label>
          <input
            id="guide-opacity-slider"
            type="range"
            className="guide-range"
            min={0}
            max={100}
            value={alphaPct}
            onChange={(event) => setAlphaPct(Number(event.target.value))}
          />
          <span className="mono-meta" data-testid="guide-step5-readout">
            Measured {demo.measuredAlpha !== null ? `${Math.round(demo.measuredAlpha * 100)}%` : 'not measured'}
          </span>
        </div>

        <svg
          viewBox="0 0 460 120"
          className="guide-svg"
          role="img"
          aria-label="Visual comparison of item colour, empty background, and blended result."
        >
          <rect x="28" y="20" width="96" height="62" rx="6" fill="rgb(27, 90, 138)" className="guide-swatch-frame" />
          <text x="76" y="100" className="axis-label" textAnchor="middle">
            Item (α = 1)
          </text>

          <text x="150" y="56" className="guide-math-op" textAnchor="middle">
            +
          </text>

          <rect x="176" y="20" width="96" height="62" rx="6" fill="rgb(226, 230, 236)" className="guide-swatch-frame" />
          <text x="224" y="100" className="axis-label" textAnchor="middle">
            Empty frame
          </text>

          <text x="298" y="56" className="guide-math-op" textAnchor="middle">
            =
          </text>

          <rect x="324" y="20" width="108" height="62" rx="6" fill={`rgb(${r}, ${g}, ${b})`} className="guide-swatch-frame" />
          <text x="378" y="100" className="axis-label" textAnchor="middle">
            Observed ({alphaPct}%)
          </text>
        </svg>
      </div>
    </article>
  );
}

function Step6Progress({
  motionFit,
}: {
  readonly motionFit: MotionFitResult | null;
}) {
  const [view, setView] = useState<'progress' | 'raw'>('progress');
  const fallback = useMemo(() => buildSampleProgressSeries(), []);
  const userAxis = motionFit?.primary ?? null;
  const usingUser = userAxis !== null && userAxis.prepared.points.length >= 4;

  const series = useMemo(() => {
    if (usingUser && userAxis) {
      return userAxis.prepared.points.map((pt, i) => ({
        index: i,
        timestampSec: pt.timestamp,
        rawValue: pt.value,
        progress: pt.progress,
      }));
    }
    return fallback;
  }, [fallback, userAxis, usingUser]);

  const values = series.map((pt) => (view === 'progress' ? pt.progress : pt.rawValue));
  const minT = series[0]?.timestampSec ?? 0;
  const maxT = Math.max(minT + 0.05, series[series.length - 1]?.timestampSec ?? 1);
  const rawLow = Math.min(...values);
  const rawHigh = Math.max(...values);
  const pad = Math.max(view === 'progress' ? 0.1 : 1, (rawHigh - rawLow) * 0.12);
  const low = view === 'progress' ? Math.min(-0.08, rawLow - pad) : rawLow - pad;
  const high = view === 'progress' ? Math.max(1.08, rawHigh + pad) : rawHigh + pad;
  const span = Math.max(0.05, high - low);

  const toX = (t: number) => 52 + ((t - minT) / (maxT - minT)) * 392;
  const toY = (v: number) => 18 + ((high - v) / span) * 86;

  const unitSuffix = usingUser && userAxis
    ? userAxis.axis === 'scale'
      ? '×'
      : userAxis.axis === 'opacity'
        ? ''
        : ' px'
    : ' px';
  const stepInfo = HOW_IT_WORKS_STEPS[5]!;

  return (
    <article id={`guide-${stepInfo.id}`} className="guide-row">
      <StepHeader
        number={stepInfo.number}
        title={stepInfo.title}
        body={stepInfo.body}
        sourceTag={usingUser ? 'Using your clip' : undefined}
      />

      <div className="guide-visual">
        <div className="guide-toolbar">
          <div className="seg-group" role="group" aria-label="Progress curve scale">
            <button
              type="button"
              className="seg-button"
              aria-pressed={view === 'raw'}
              onClick={() => setView('raw')}
            >
              Raw values
            </button>
            <button
              type="button"
              className="seg-button"
              aria-pressed={view === 'progress'}
              onClick={() => setView('progress')}
            >
              0–1 progress
            </button>
          </div>
          <span className="mono-meta" data-testid="guide-step6-readout">
            {view === 'progress'
              ? 'Normalized 0 → 1'
              : `${rawLow.toFixed(usingUser && userAxis?.axis === 'scale' ? 2 : 0)}${unitSuffix} → ${rawHigh.toFixed(usingUser && userAxis?.axis === 'scale' ? 2 : 0)}${unitSuffix}`}
          </span>
        </div>

        <svg
          viewBox="0 0 460 128"
          className="guide-svg"
          role="img"
          aria-label="Measured positions converted into normalized progress from 0 to 1."
        >
          <line x1="52" y1="104" x2="444" y2="104" className="axis-line" />
          <line x1="52" y1="18" x2="52" y2="104" className="axis-line" />
          {view === 'progress' ? (
            <>
              <line x1="52" y1={toY(1)} x2="444" y2={toY(1)} className="curve-ref-line" />
              <line x1="52" y1={toY(0)} x2="444" y2={toY(0)} className="curve-ref-line" />
              <text x="44" y={toY(1) + 4} className="axis-label" textAnchor="end">
                1.0
              </text>
              <text x="44" y={toY(0) + 4} className="axis-label" textAnchor="end">
                0.0
              </text>
            </>
          ) : (
            <>
              <text x="44" y={toY(rawHigh) + 4} className="axis-label" textAnchor="end">
                {rawHigh.toFixed(usingUser && userAxis?.axis === 'scale' ? 2 : 0)}
              </text>
              <text x="44" y={toY(rawLow) + 4} className="axis-label" textAnchor="end">
                {rawLow.toFixed(usingUser && userAxis?.axis === 'scale' ? 2 : 0)}
              </text>
            </>
          )}

          {series.map((pt) => {
            const val = view === 'progress' ? pt.progress : pt.rawValue;
            return (
              <circle
                key={pt.index}
                cx={toX(pt.timestampSec)}
                cy={toY(val)}
                r="3.1"
                className="graph-measured-dot"
              />
            );
          })}
          <text x="52" y="119" className="axis-label">
            {(minT * 1000).toFixed(0)} ms
          </text>
          <text x="444" y="119" className="axis-label" textAnchor="end">
            {(maxT * 1000).toFixed(0)} ms
          </text>
        </svg>
      </div>
    </article>
  );
}

function Step7Curves({
  activeAxisFit,
}: {
  readonly activeAxisFit: AxisFitResult | null;
}) {
  const [model, setModel] = useState<'spring' | 'bezier'>('spring');
  const [stiffness, setStiffness] = useState(() =>
    activeAxisFit ? Math.round(Math.max(80, Math.min(550, activeAxisFit.spring.stiffness))) : 300,
  );
  const [damping, setDamping] = useState(() =>
    activeAxisFit ? Math.round(Math.max(6, Math.min(48, activeAxisFit.spring.damping))) : 14,
  );
  const [bez, setBez] = useState<[number, number, number, number]>([0.34, 1.56, 0.64, 1]);
  const [dragHandle, setDragHandle] = useState<1 | 2 | null>(null);
  const [dotFrac, setDotFrac] = useState(0);
  const svgRef = useRef<SVGSVGElement | null>(null);

  useEffect(() => {
    const prefersReduced =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (prefersReduced) {
      setDotFrac(0.5);
      return;
    }
    let rafId = 0;
    let start = performance.now();
    const tick = (now: number) => {
      const elapsed = (now - start) / 1000;
      const cycle = (elapsed % 1.4) / 1.4;
      setDotFrac(cycle);
      rafId = window.requestAnimationFrame(tick);
    };
    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [model, stiffness, damping, bez]);

  const springData = useMemo(
    () => sampleInteractiveSpring(stiffness, damping, 70),
    [damping, stiffness],
  );
  const bezierSamples = useMemo(
    () => sampleInteractiveBezier(bez[0], bez[1], bez[2], bez[3], 70),
    [bez],
  );
  const activeSamples = model === 'spring' ? springData.points : bezierSamples;

  const pLow = model === 'bezier' ? -0.35 : -0.08;
  const pHigh = model === 'bezier' ? 1.65 : 1.42;
  const span = pHigh - pLow;
  const padL = 44;
  const innerW = 396;
  const padT = 16;
  const innerH = 88;
  const toX = (u: number) => padL + Math.max(0, Math.min(1, u)) * innerW;
  const toY = (p: number) => padT + ((pHigh - p) / span) * innerH;

  const pathD = activeSamples
    .map((pt, idx) => `${idx === 0 ? 'M' : 'L'} ${toX(pt.u).toFixed(1)} ${toY(pt.p).toFixed(1)}`)
    .join(' ');

  const currentP =
    model === 'spring'
      ? evaluateSpring(dotFrac * 1.1, stiffness, damping, 1, 0)
      : evaluateCubicBezier(dotFrac, bez[0], bez[1], bez[2], bez[3]);

  function updateHandle(clientX: number, clientY: number, which: 1 | 2) {
    const svg = svgRef.current;
    if (!svg) return;
    const rect = svg.getBoundingClientRect();
    const sx = ((clientX - rect.left) / Math.max(1, rect.width)) * 460;
    const sy = ((clientY - rect.top) / Math.max(1, rect.height)) * 128;
    const u = Math.max(0, Math.min(1, (sx - padL) / innerW));
    const p = Math.max(-0.3, Math.min(1.6, pHigh - ((sy - padT) / innerH) * span));
    setBez((prev) =>
      which === 1
        ? [Number(u.toFixed(2)), Number(p.toFixed(2)), prev[2], prev[3]]
        : [prev[0], prev[1], Number(u.toFixed(2)), Number(p.toFixed(2))],
    );
  }

  function handlePointerMove(event: ReactPointerEvent<SVGSVGElement>) {
    if (!dragHandle) return;
    updateHandle(event.clientX, event.clientY, dragHandle);
  }

  function handlePointerUp() {
    setDragHandle(null);
  }

  const stepInfo = HOW_IT_WORKS_STEPS[6]!;

  return (
    <article id={`guide-${stepInfo.id}`} className="guide-row">
      <StepHeader number={stepInfo.number} title={stepInfo.title} body={stepInfo.body} />

      <div className="guide-visual">
        <div className="guide-toolbar">
          <div className="seg-group" role="group" aria-label="Interactive curve model">
            <button
              type="button"
              className="seg-button"
              aria-pressed={model === 'spring'}
              onClick={() => setModel('spring')}
            >
              Spring
            </button>
            <button
              type="button"
              className="seg-button"
              aria-pressed={model === 'bezier'}
              onClick={() => setModel('bezier')}
            >
              Bezier
            </button>
          </div>
          <span className="mono-meta" data-testid="guide-step7-readout">
            {model === 'spring'
              ? `k=${stiffness}, c=${damping}, ζ=${springData.zeta.toFixed(2)}`
              : `cubic-bezier(${bez.map((v) => v.toFixed(2)).join(', ')})`}
          </span>
        </div>

        <svg
          ref={svgRef}
          viewBox="0 0 460 128"
          className="guide-svg guide-svg-interactive"
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          onPointerLeave={handlePointerUp}
          role="img"
          aria-label="Interactive spring and bezier curve playground with a moving dot."
        >
          <line x1={padL} y1={toY(1)} x2={padL + innerW} y2={toY(1)} className="curve-ref-line" />
          <line x1={padL} y1={toY(0)} x2={padL + innerW} y2={toY(0)} className="axis-line" />
          <line x1={padL} y1={padT} x2={padL} y2={padT + innerH} className="axis-line" />
          <text x={padL - 6} y={toY(1) + 4} className="axis-label" textAnchor="end">
            1.0
          </text>
          <text x={padL - 6} y={toY(0) + 4} className="axis-label" textAnchor="end">
            0.0
          </text>

          <path d={pathD} fill="none" strokeWidth="2.4" className="graph-fitted-line" />

          {model === 'bezier' ? (
            <g>
              <line x1={toX(0)} y1={toY(0)} x2={toX(bez[0])} y2={toY(bez[1])} className="guide-handle-arm" />
              <line x1={toX(1)} y1={toY(1)} x2={toX(bez[2])} y2={toY(bez[3])} className="guide-handle-arm" />
              <circle
                cx={toX(bez[0])}
                cy={toY(bez[1])}
                r="7"
                className="guide-handle-dot"
                data-testid="guide-bezier-handle-1"
                onPointerDown={(e) => {
                  e.currentTarget.ownerSVGElement?.setPointerCapture(e.pointerId);
                  setDragHandle(1);
                }}
              />
              <circle
                cx={toX(bez[2])}
                cy={toY(bez[3])}
                r="7"
                className="guide-handle-dot"
                data-testid="guide-bezier-handle-2"
                onPointerDown={(e) => {
                  e.currentTarget.ownerSVGElement?.setPointerCapture(e.pointerId);
                  setDragHandle(2);
                }}
              />
            </g>
          ) : null}

          <circle cx={toX(dotFrac)} cy={toY(currentP)} r="5" className="graph-playhead-dot" />
          <text x={padL} y="120" className="axis-label">
            {model === 'bezier' ? 'Drag either blue handle to bend the curve' : 'Adjust stiffness or damping below'}
          </text>
        </svg>

        {model === 'spring' ? (
          <div className="guide-dual-sliders">
            <label className="guide-slider-pair" htmlFor="guide-k-slider">
              <span className="guide-slider-label">Stiffness (k)</span>
              <input
                id="guide-k-slider"
                type="range"
                className="guide-range"
                min={80}
                max={550}
                value={stiffness}
                onChange={(e) => setStiffness(Number(e.target.value))}
              />
            </label>
            <label className="guide-slider-pair" htmlFor="guide-c-slider">
              <span className="guide-slider-label">Damping (c)</span>
              <input
                id="guide-c-slider"
                type="range"
                className="guide-range"
                min={6}
                max={48}
                value={damping}
                onChange={(e) => setDamping(Number(e.target.value))}
              />
            </label>
          </div>
        ) : null}
      </div>
    </article>
  );
}

function Step8Error({
  activeAxisFit,
}: {
  readonly activeAxisFit: AxisFitResult | null;
}) {
  const [view, setView] = useState<'curve' | 'error'>('error');
  const fallback = useMemo(() => buildSampleResidualDemo(), []);
  const usingUser = activeAxisFit !== null && activeAxisFit.bezier.residuals.length >= 4;

  const data = useMemo(() => {
    if (usingUser && activeAxisFit) {
      const stats =
        activeAxisFit.recommendation === 'bezier'
          ? activeAxisFit.bezier
          : activeAxisFit.recommendation === 'spring'
            ? activeAxisFit.spring
            : activeAxisFit.linear;
      return {
        points: stats.residuals.map((r) => ({
          frameIndex: r.frameIndex,
          timestampSec: r.timestamp,
          measuredProgress: r.measuredProgress,
          fittedProgress: r.fittedProgress,
          diffPct: r.diffProgress * 100,
        })),
        avgErrorPct: stats.avgErrorPct,
        worstErrorPct: stats.worstErrorPct,
      };
    }
    return fallback;
  }, [activeAxisFit, fallback, usingUser]);

  const minT = data.points[0]?.timestampSec ?? 0;
  const maxT = Math.max(minT + 0.05, data.points[data.points.length - 1]?.timestampSec ?? 1);
  const toX = (t: number) => 48 + ((t - minT) / (maxT - minT)) * 396;
  const limitPct = Math.max(2.8, Math.ceil(data.worstErrorPct * 1.25));
  const toErrY = (pct: number) => 18 + ((limitPct - pct) / (limitPct * 2)) * 86;
  const toCurveY = (p: number) => 18 + ((1.15 - p) / 1.3) * 86;

  const fitLineD = data.points
    .map((pt, i) => `${i === 0 ? 'M' : 'L'} ${toX(pt.timestampSec).toFixed(1)} ${toCurveY(pt.fittedProgress).toFixed(1)}`)
    .join(' ');
  const stepInfo = HOW_IT_WORKS_STEPS[7]!;

  return (
    <article id={`guide-${stepInfo.id}`} className="guide-row guide-row-last">
      <StepHeader
        number={stepInfo.number}
        title={stepInfo.title}
        body={stepInfo.body}
        sourceTag={usingUser ? 'Using your clip' : undefined}
      />

      <div className="guide-visual">
        <div className="guide-toolbar">
          <div className="seg-group" role="group" aria-label="Proof chart mode">
            <button
              type="button"
              className="seg-button"
              aria-pressed={view === 'curve'}
              onClick={() => setView('curve')}
            >
              Curve
            </button>
            <button
              type="button"
              className="seg-button"
              aria-pressed={view === 'error'}
              onClick={() => setView('error')}
            >
              Error
            </button>
          </div>
          <span className="mono-meta" data-testid="guide-step8-readout">
            Avg {data.avgErrorPct.toFixed(2)}%, worst {data.worstErrorPct.toFixed(2)}%
          </span>
        </div>

        <svg
          viewBox="0 0 460 128"
          className="guide-svg"
          role="img"
          aria-label={
            view === 'error'
              ? 'Difference chart showing measured minus fitted error in percent.'
              : 'Measured dots plotted against the dashed fitted curve.'
          }
        >
          <line x1="48" y1="18" x2="48" y2="104" className="axis-line" />
          <line x1="48" y1="104" x2="444" y2="104" className="axis-line" />

          {view === 'error' ? (
            <g>
              <line x1="48" y1={toErrY(0)} x2="444" y2={toErrY(0)} className="axis-line" />
              <line x1="48" y1={toErrY(2)} x2="444" y2={toErrY(2)} className="curve-ref-line" />
              <line x1="48" y1={toErrY(-2)} x2="444" y2={toErrY(-2)} className="curve-ref-line" />
              <text x="40" y={toErrY(2) + 4} className="axis-label" textAnchor="end">
                +2%
              </text>
              <text x="40" y={toErrY(0) + 4} className="axis-label" textAnchor="end">
                0%
              </text>
              <text x="40" y={toErrY(-2) + 4} className="axis-label" textAnchor="end">
                −2%
              </text>
              {data.points.map((pt) => {
                const x = toX(pt.timestampSec);
                const y = toErrY(pt.diffPct);
                const isHigh = Math.abs(pt.diffPct) > 2;
                return (
                  <g key={pt.frameIndex}>
                    <line
                      x1={x}
                      y1={toErrY(0)}
                      x2={x}
                      y2={y}
                      className={isHigh ? 'error-stem error-stem-high' : 'error-stem'}
                    />
                    <circle
                      cx={x}
                      cy={y}
                      r="2.6"
                      className={isHigh ? 'error-dot error-dot-high' : 'error-dot'}
                    />
                  </g>
                );
              })}
            </g>
          ) : (
            <g>
              <line x1="48" y1={toCurveY(1)} x2="444" y2={toCurveY(1)} className="curve-ref-line" />
              <line x1="48" y1={toCurveY(0)} x2="444" y2={toCurveY(0)} className="curve-ref-line" />
              <text x="40" y={toCurveY(1) + 4} className="axis-label" textAnchor="end">
                1.0
              </text>
              <text x="40" y={toCurveY(0) + 4} className="axis-label" textAnchor="end">
                0.0
              </text>
              <path
                d={fitLineD}
                fill="none"
                strokeWidth="2.2"
                strokeDasharray="6 4"
                className="graph-fitted-line"
              />
              {data.points.map((pt) => (
                <circle
                  key={pt.frameIndex}
                  cx={toX(pt.timestampSec)}
                  cy={toCurveY(pt.measuredProgress)}
                  r="3"
                  className="graph-measured-dot"
                />
              ))}
            </g>
          )}
          <text x="48" y="119" className="axis-label">
            {(minT * 1000).toFixed(0)} ms
          </text>
          <text x="444" y="119" className="axis-label" textAnchor="end">
            {(maxT * 1000).toFixed(0)} ms
          </text>
        </svg>
      </div>
    </article>
  );
}

export function HowItWorksScreen({
  clip,
  motionFit,
  activeAxisFit,
  isGeneratingSample,
  onTrySample,
  onOpenWorkspace,
}: HowItWorksScreenProps) {
  return (
    <main className="guide-main">
      <section className="lab-header" aria-labelledby="guide-title">
        <div>
          <h1 id="guide-title" className="lab-title">
            How it works
          </h1>
          <p className="lab-subtitle">
            Eight interactive steps showing how Motion Decompiler turns video pixels into estimated
            curves and code, running locally with deterministic math.
          </p>
        </div>

        <div className="guide-header-actions">
          {clip ? (
            <button type="button" className="primary-button" onClick={onOpenWorkspace}>
              Back to {clip.metadata.fileName}
            </button>
          ) : (
            <button
              type="button"
              className="primary-button"
              disabled={isGeneratingSample}
              onClick={onTrySample}
            >
              <IconSparkles size={15} />
              <span>{isGeneratingSample ? 'Creating sample…' : 'Try a sample clip'}</span>
            </button>
          )}
        </div>
      </section>

      <div className="guide-index" aria-label="Jump to step">
        {HOW_IT_WORKS_STEPS.map((step) => (
          <a key={step.id} href={`#guide-${step.id}`} className="guide-jump-link">
            <span className="mono-num">{step.number}.</span> {step.title}
          </a>
        ))}
      </div>

      <div className="guide-list">
        <Step1Timestamps clip={clip} />
        <Step2Matching />
        <Step3SubPixel />
        <Step4Scale activeAxisFit={activeAxisFit} />
        <Step5Opacity />
        <Step6Progress motionFit={motionFit} />
        <Step7Curves activeAxisFit={activeAxisFit} />
        <Step8Error activeAxisFit={activeAxisFit} />
      </div>
    </main>
  );
}
