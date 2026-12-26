import { useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { evaluateAxisFit } from '../fitting/fit';
import type { AxisFitResult, AxisName, FitChoice, MotionFitResult } from '../fitting/types';
import { findNearestFrameIndex } from '../video/frameTiming';
import type { FrameEntry } from '../video/types';

interface CurveGraphPanelProps {
  readonly motionFit: MotionFitResult;
  readonly activeAxis: AxisFitResult;
  readonly selectedChoice: FitChoice;
  readonly frames: readonly FrameEntry[];
  readonly currentTimestamp: number;
  readonly showGhostOverlay: boolean;
  readonly onSelectAxis: (axis: AxisName) => void;
  readonly onSelectChoice: (choice: FitChoice) => void;
  readonly onToggleGhostOverlay: () => void;
  readonly onScrubToFrame: (frameIndex: number) => void;
  readonly onScrubStateChange?: (scrubbing: boolean) => void;
}

type GraphMode = 'curve' | 'error';

const SVG_W = 700;
const SVG_H = 240;
const PAD_L = 48;
const PAD_R = 16;
const PAD_T = 20;
const PAD_B = 30;

export function CurveGraphPanel({
  motionFit,
  activeAxis,
  selectedChoice,
  frames,
  currentTimestamp,
  showGhostOverlay,
  onSelectAxis,
  onSelectChoice,
  onToggleGhostOverlay,
  onScrubToFrame,
  onScrubStateChange,
}: CurveGraphPanelProps) {
  const [graphMode, setGraphMode] = useState<GraphMode>('curve');
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [isScrubbing, setIsScrubbing] = useState(false);

  const activeFitStats =
    selectedChoice === 'bezier'
      ? activeAxis.bezier
      : selectedChoice === 'spring'
        ? activeAxis.spring
        : activeAxis.linear;

  const fitT0 =
    selectedChoice === 'bezier'
      ? activeAxis.bezier.t0Sec
      : selectedChoice === 'spring'
        ? activeAxis.spring.t0Sec
        : activeAxis.linear.t0Sec;
  const fitDuration =
    selectedChoice === 'bezier'
      ? activeAxis.bezier.durationSec
      : selectedChoice === 'spring'
        ? activeAxis.spring.settleDurationSec
        : activeAxis.linear.durationSec;

  const { tMin, tMax } = useMemo(() => {
    const pts = activeAxis.prepared.points;
    const first = pts[0]?.timestamp ?? frames[0]?.timestamp ?? 0;
    const last = pts[pts.length - 1]?.timestamp ?? frames[frames.length - 1]?.timestamp ?? 1;
    return { tMin: first, tMax: Math.max(first + 0.05, last) };
  }, [activeAxis.prepared.points, frames]);

  const innerW = SVG_W - PAD_L - PAD_R;
  const innerH = SVG_H - PAD_T - PAD_B;
  const toX = (t: number) =>
    PAD_L + ((Math.max(tMin, Math.min(tMax, t)) - tMin) / (tMax - tMin)) * innerW;

  const curveGeometry = useMemo(() => {
    let pLow = 0;
    let pHigh = 1;
    for (const pt of activeAxis.prepared.points) {
      if (pt.progress < pLow) pLow = pt.progress;
      if (pt.progress > pHigh) pHigh = pt.progress;
    }
    const sampleCount = 180;
    const samples: { t: number; p: number }[] = [];
    for (let i = 0; i <= sampleCount; i += 1) {
      const t = tMin + (i / sampleCount) * (tMax - tMin);
      const p = evaluateAxisFit(activeAxis, selectedChoice, t);
      if (p < pLow) pLow = p;
      if (p > pHigh) pHigh = p;
      samples.push({ t, p });
    }
    const pad = Math.max(0.08, (pHigh - pLow) * 0.08);
    const low = pLow - pad;
    const high = pHigh + pad;
    const span = Math.max(0.1, high - low);
    const toY = (p: number) => PAD_T + ((high - p) / span) * innerH;
    const pathD = samples
      .map((s, i) => `${i === 0 ? 'M' : 'L'} ${toX(s.t).toFixed(1)} ${toY(s.p).toFixed(1)}`)
      .join(' ');
    return { toY, pathD, yZero: toY(0), yHalf: toY(0.5), yOne: toY(1) };
  }, [activeAxis, innerH, selectedChoice, tMax, tMin]);

  const errorGeometry = useMemo(() => {
    let maxAbsPct = 2.5;
    for (const r of activeFitStats.residuals) {
      const pct = Math.abs(r.diffProgress * 100);
      if (pct > maxAbsPct) maxAbsPct = pct;
    }
    const limit = Math.ceil(maxAbsPct * 1.15);
    const toY = (pct: number) => PAD_T + ((limit - pct) / (limit * 2)) * innerH;
    return { limit, toY, yMid: toY(0), yPlus2: toY(2), yMinus2: toY(-2) };
  }, [activeFitStats.residuals, innerH]);

  // Memoize dots and residual stems so scrubbing only moves the playhead needle.
  const measuredDots = useMemo(
    () =>
      activeAxis.prepared.points.map((pt) => (
        <circle
          key={pt.frameIndex}
          cx={toX(pt.timestamp)}
          cy={curveGeometry.toY(pt.progress)}
          r={pt.isRepeatDropped ? 2.5 : 3}
          className={pt.isRepeatDropped ? 'graph-dot-dropped' : 'graph-measured-dot'}
        />
      )),
    [activeAxis.prepared.points, curveGeometry, tMax, tMin],
  );

  const errorStems = useMemo(
    () =>
      activeFitStats.residuals.map((r) => {
        const x = toX(r.timestamp);
        const pct = r.diffProgress * 100;
        const y = errorGeometry.toY(pct);
        const isHigh = Math.abs(pct) > 2;
        return (
          <g key={r.frameIndex}>
            <line
              x1={x}
              y1={errorGeometry.yMid}
              x2={x}
              y2={y}
              className={isHigh ? 'error-stem error-stem-high' : 'error-stem'}
            />
            <circle
              cx={x}
              cy={y}
              r="2.5"
              className={isHigh ? 'error-dot error-dot-high' : 'error-dot'}
            />
          </g>
        );
      }),
    [activeFitStats.residuals, errorGeometry, tMax, tMin],
  );

  function scrubAtClientX(clientX: number) {
    const svg = svgRef.current;
    if (!svg || frames.length === 0) return;
    const rect = svg.getBoundingClientRect();
    const svgX = ((clientX - rect.left) / Math.max(1, rect.width)) * SVG_W;
    const frac = Math.max(0, Math.min(1, (svgX - PAD_L) / innerW));
    const targetSec = tMin + frac * (tMax - tMin);
    onScrubToFrame(findNearestFrameIndex(frames, targetSec));
  }

  function handlePointerDown(event: ReactPointerEvent<SVGSVGElement>) {
    if (event.button !== 0) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    setIsScrubbing(true);
    onScrubStateChange?.(true);
    scrubAtClientX(event.clientX);
  }

  function handlePointerMove(event: ReactPointerEvent<SVGSVGElement>) {
    if (!isScrubbing) return;
    scrubAtClientX(event.clientX);
  }

  function handlePointerUp(event: ReactPointerEvent<SVGSVGElement>) {
    if (!isScrubbing) return;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    setIsScrubbing(false);
    onScrubStateChange?.(false);
  }

  const playheadX = toX(currentTimestamp);
  const currentFittedP = evaluateAxisFit(activeAxis, selectedChoice, currentTimestamp);
  const currentCurveY = curveGeometry.toY(currentFittedP);
  const t0X = toX(fitT0);
  const tEndX = toX(fitT0 + fitDuration);

  return (
    <section className="curve-panel" aria-label="Synced motion curve graph">
      <div className="curve-panel-header">
        <div className="curve-title-group">
          <h2 className="inspector-title">Speed curve</h2>
          <span className="curve-sub-meta">Click or drag anywhere on the chart to jump to a frame</span>
        </div>

        <div className="curve-controls">
          {([
            ['x', 'X', motionFit.xAxis],
            ['y', 'Y', motionFit.yAxis],
            ['scale', 'Scale', motionFit.scaleAxis],
            ['opacity', 'Opacity', motionFit.opacityAxis],
          ] as const).filter((item) => item[2] !== null).length > 1 ? (
            <div className="seg-group" role="group" aria-label="Axis">
              {motionFit.xAxis ? (
                <button
                  type="button"
                  className="seg-button"
                  aria-pressed={activeAxis.axis === 'x'}
                  onClick={() => onSelectAxis('x')}
                >
                  X
                </button>
              ) : null}
              {motionFit.yAxis ? (
                <button
                  type="button"
                  className="seg-button"
                  aria-pressed={activeAxis.axis === 'y'}
                  onClick={() => onSelectAxis('y')}
                >
                  Y
                </button>
              ) : null}
              {motionFit.scaleAxis ? (
                <button
                  type="button"
                  className="seg-button"
                  aria-pressed={activeAxis.axis === 'scale'}
                  onClick={() => onSelectAxis('scale')}
                >
                  Scale
                </button>
              ) : null}
              {motionFit.opacityAxis ? (
                <button
                  type="button"
                  className="seg-button"
                  aria-pressed={activeAxis.axis === 'opacity'}
                  onClick={() => onSelectAxis('opacity')}
                >
                  Opacity
                </button>
              ) : null}
            </div>
          ) : null}

          <div className="seg-group" role="group" aria-label="Fitted curve model">
            {(['bezier', 'spring', 'linear'] as const).map((choice) => (
              <button
                key={choice}
                type="button"
                className="seg-button"
                aria-pressed={selectedChoice === choice}
                onClick={() => onSelectChoice(choice)}
              >
                {choice === 'bezier' ? 'Bezier' : choice === 'spring' ? 'Spring' : 'linear()'}
              </button>
            ))}
          </div>

          <div className="seg-group" role="group" aria-label="Graph view">
            <button
              type="button"
              className="seg-button"
              aria-pressed={graphMode === 'curve'}
              onClick={() => setGraphMode('curve')}
            >
              Curve
            </button>
            <button
              type="button"
              className="seg-button"
              aria-pressed={graphMode === 'error'}
              onClick={() => setGraphMode('error')}
            >
              Error
            </button>
          </div>
        </div>
      </div>

      <svg
        ref={svgRef}
        className="curve-graph-svg"
        viewBox={`0 0 ${SVG_W} ${SVG_H}`}
        data-testid="curve-graph-svg"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        role="img"
        aria-label={
          graphMode === 'curve'
            ? 'Measured frame dots compared against the dashed fitted progress curve.'
            : 'Difference chart showing measured minus fitted progress error in percent.'
        }
      >
        {[0.25, 0.5, 0.75].map((q) => (
          <line
            key={q}
            x1={PAD_L + q * innerW}
            y1={PAD_T}
            x2={PAD_L + q * innerW}
            y2={SVG_H - PAD_B}
            className="bench-grid-vert"
          />
        ))}

        {/* Fitted start (t0) and end (t0 + duration) marker ticks */}
        <line x1={t0X} y1={PAD_T} x2={t0X} y2={SVG_H - PAD_B} className="graph-bound-tick" />
        <line x1={tEndX} y1={PAD_T} x2={tEndX} y2={SVG_H - PAD_B} className="graph-bound-tick" />

        {graphMode === 'curve' ? (
          <g>
            <line x1={PAD_L} y1={curveGeometry.yOne} x2={SVG_W - PAD_R} y2={curveGeometry.yOne} className="curve-ref-line" />
            <line x1={PAD_L} y1={curveGeometry.yHalf} x2={SVG_W - PAD_R} y2={curveGeometry.yHalf} className="bench-grid-half" />
            <line x1={PAD_L} y1={curveGeometry.yZero} x2={SVG_W - PAD_R} y2={curveGeometry.yZero} className="curve-ref-line" />
            <line x1={PAD_L} y1={PAD_T} x2={PAD_L} y2={SVG_H - PAD_B} className="axis-line" />
            <line x1={PAD_L} y1={SVG_H - PAD_B} x2={SVG_W - PAD_R} y2={SVG_H - PAD_B} className="axis-line" />

            <text x={PAD_L - 8} y={curveGeometry.yOne + 4} className="axis-label" textAnchor="end">
              1.0
            </text>
            <text x={PAD_L - 8} y={curveGeometry.yHalf + 4} className="axis-label" textAnchor="end">
              0.5
            </text>
            <text x={PAD_L - 8} y={curveGeometry.yZero + 4} className="axis-label" textAnchor="end">
              0.0
            </text>

            <path
              d={curveGeometry.pathD}
              fill="none"
              strokeWidth="2.5"
              strokeDasharray="6 4"
              className="graph-fitted-line"
            />

            {measuredDots}

            <line x1={playheadX} y1={PAD_T} x2={playheadX} y2={SVG_H - PAD_B} className="graph-playhead" />
            <circle cx={playheadX} cy={currentCurveY} r="4.5" className="graph-playhead-dot" />
          </g>
        ) : (
          <g>
            <line x1={PAD_L} y1={errorGeometry.yMid} x2={SVG_W - PAD_R} y2={errorGeometry.yMid} className="axis-line" />
            <line x1={PAD_L} y1={errorGeometry.yPlus2} x2={SVG_W - PAD_R} y2={errorGeometry.yPlus2} className="curve-ref-line" />
            <line x1={PAD_L} y1={errorGeometry.yMinus2} x2={SVG_W - PAD_R} y2={errorGeometry.yMinus2} className="curve-ref-line" />
            <line x1={PAD_L} y1={PAD_T} x2={PAD_L} y2={SVG_H - PAD_B} className="axis-line" />
            <line x1={PAD_L} y1={SVG_H - PAD_B} x2={SVG_W - PAD_R} y2={SVG_H - PAD_B} className="axis-line" />

            <text x={PAD_L - 8} y={errorGeometry.yPlus2 + 4} className="axis-label" textAnchor="end">
              +2%
            </text>
            <text x={PAD_L - 8} y={errorGeometry.yMid + 4} className="axis-label" textAnchor="end">
              0%
            </text>
            <text x={PAD_L - 8} y={errorGeometry.yMinus2 + 4} className="axis-label" textAnchor="end">
              −2%
            </text>

            {errorStems}

            <line x1={playheadX} y1={PAD_T} x2={playheadX} y2={SVG_H - PAD_B} className="graph-playhead" />
          </g>
        )}

        <text x={PAD_L} y={SVG_H - 9} className="axis-label" textAnchor="start">
          {(tMin * 1000).toFixed(0)} ms
        </text>
        <text x={(PAD_L + SVG_W - PAD_R) / 2} y={SVG_H - 9} className="axis-label" textAnchor="middle">
          {activeAxis.roundTrip
            ? `out ${(activeAxis.roundTrip.outbound.bezier.durationSec * 1000).toFixed(0)} ms, hold ${(activeAxis.roundTrip.holdDurationSec * 1000).toFixed(0)} ms, back ${(activeAxis.roundTrip.returnLeg.bezier.durationSec * 1000).toFixed(0)} ms`
            : `t0 = ${(fitT0 * 1000).toFixed(1)} ms, duration = ${(fitDuration * 1000).toFixed(1)} ms`}
        </text>
        <text x={SVG_W - PAD_R} y={SVG_H - 9} className="axis-label" textAnchor="end">
          {(tMax * 1000).toFixed(0)} ms
        </text>
      </svg>

      <div className="curve-footer">
        <div className="curve-legend">
          <span className="legend-item">
            <span className="legend-dot" aria-hidden="true" />
            Measured frames
          </span>
          <span className="legend-item">
            <span className="legend-dash" aria-hidden="true" />
            Fitted ({selectedChoice})
          </span>
          <label className="checkbox-row">
            <input type="checkbox" checked={showGhostOverlay} onChange={onToggleGhostOverlay} />
            <span>Show fitted ghost box on video</span>
          </label>
        </div>

        <dl className="curve-stats" aria-label="Fit residual error">
          <div>
            <dt>Average error</dt>
            <dd className="mono-num" data-testid="fit-avg-error">
              {activeAxis.axis === 'scale'
                ? `${activeFitStats.avgErrorPct.toFixed(2)}% (${activeFitStats.avgErrorPx.toFixed(3)}×)`
                : activeAxis.axis === 'opacity'
                  ? `${activeFitStats.avgErrorPct.toFixed(2)}% (${activeFitStats.avgErrorPx.toFixed(3)} α)`
                  : `${activeFitStats.avgErrorPct.toFixed(2)}% (${activeFitStats.avgErrorPx.toFixed(2)} px)`}
            </dd>
          </div>
          <div>
            <dt>Worst error</dt>
            <dd className="mono-num" data-testid="fit-worst-error">
              {activeAxis.axis === 'scale'
                ? `${activeFitStats.worstErrorPct.toFixed(2)}% (${activeFitStats.worstErrorPx.toFixed(3)}×, F${activeFitStats.worstFrameIndex + 1})`
                : activeAxis.axis === 'opacity'
                  ? `${activeFitStats.worstErrorPct.toFixed(2)}% (${activeFitStats.worstErrorPx.toFixed(3)} α, F${activeFitStats.worstFrameIndex + 1})`
                  : `${activeFitStats.worstErrorPct.toFixed(2)}% (${activeFitStats.worstErrorPx.toFixed(2)} px, F${activeFitStats.worstFrameIndex + 1})`}
            </dd>
          </div>
        </dl>
      </div>

      {motionFit.notes.length > 0 ? (
        <ul className="fit-notes-list">
          {motionFit.notes.map((note) => (
            <li key={note}>{note}</li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}
