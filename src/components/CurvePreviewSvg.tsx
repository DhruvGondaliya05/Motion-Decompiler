import { useMemo } from 'react';
import { evaluateCurveAtTime, sampleCurvePolyline } from '../lab/curves';
import type { CurveSpec } from '../lab/types';

interface CurvePreviewSvgProps {
  readonly curve: CurveSpec;
  readonly activeDurationSec: number;
  readonly markerU: number | null;
}

const SVG_W = 280;
const SVG_H = 148;
const PAD_LEFT = 36;
const PAD_RIGHT = 14;
const PAD_TOP = 16;
const PAD_BOTTOM = 22;

export function CurvePreviewSvg({ curve, activeDurationSec, markerU }: CurvePreviewSvgProps) {
  const { pathD, mapX, mapY, pMin, pMax } = useMemo(() => {
    const samples = sampleCurvePolyline(curve, activeDurationSec, 90);
    let minVal = 0;
    let maxVal = 1;
    for (const pt of samples) {
      if (pt.p < minVal) minVal = pt.p;
      if (pt.p > maxVal) maxVal = pt.p;
    }
    const padding = maxVal > 1 || minVal < 0 ? 0.08 : 0.05;
    const low = minVal - padding;
    const high = maxVal + padding;
    const span = Math.max(0.1, high - low);

    const innerW = SVG_W - PAD_LEFT - PAD_RIGHT;
    const innerH = SVG_H - PAD_TOP - PAD_BOTTOM;

    const toX = (u: number) => PAD_LEFT + Math.min(1, Math.max(0, u)) * innerW;
    const toY = (p: number) => PAD_TOP + ((high - p) / span) * innerH;

    const d = samples
      .map((pt, idx) => `${idx === 0 ? 'M' : 'L'} ${toX(pt.u).toFixed(1)} ${toY(pt.p).toFixed(1)}`)
      .join(' ');

    return { pathD: d, mapX: toX, mapY: toY, pMin: minVal, pMax: maxVal };
  }, [curve, activeDurationSec]);

  const yZero = mapY(0);
  const yOne = mapY(1);
  const clampedMarkerU = markerU === null ? null : Math.min(1, Math.max(0, markerU));
  const markerP =
    clampedMarkerU === null
      ? null
      : evaluateCurveAtTime(curve, clampedMarkerU * activeDurationSec, 0, activeDurationSec);

  return (
    <svg
      className="curve-preview-svg"
      viewBox={`0 0 ${SVG_W} ${SVG_H}`}
      role="img"
      aria-label={`True progress curve ranging from ${pMin.toFixed(2)} to ${pMax.toFixed(2)}.`}
    >
      <line x1={PAD_LEFT} y1={yOne} x2={SVG_W - PAD_RIGHT} y2={yOne} className="curve-ref-line" />
      <line x1={PAD_LEFT} y1={yZero} x2={SVG_W - PAD_RIGHT} y2={yZero} className="curve-ref-line" />
      <line x1={PAD_LEFT} y1={PAD_TOP} x2={PAD_LEFT} y2={SVG_H - PAD_BOTTOM} className="axis-line" />

      <text x={PAD_LEFT - 6} y={yOne + 4} className="axis-label" textAnchor="end">
        1.0
      </text>
      <text x={PAD_LEFT - 6} y={yZero + 4} className="axis-label" textAnchor="end">
        0.0
      </text>
      <text x={PAD_LEFT} y={SVG_H - 6} className="axis-label" textAnchor="start">
        t0
      </text>
      <text x={SVG_W - PAD_RIGHT} y={SVG_H - 6} className="axis-label" textAnchor="end">
        {activeDurationSec.toFixed(2)} s
      </text>

      <path d={pathD} fill="none" strokeWidth="2.25" className="true-curve-path" />

      {clampedMarkerU !== null && markerP !== null ? (
        <circle
          cx={mapX(clampedMarkerU)}
          cy={mapY(markerP)}
          r="4.5"
          className="true-curve-marker"
        />
      ) : null}
    </svg>
  );
}
