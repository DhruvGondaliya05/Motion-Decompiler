import type { LinearStop } from './types';

function perpendicularDistance(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number,
): number {
  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  if (lenSq <= 1e-12) {
    return Math.hypot(px - ax, py - ay);
  }
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lenSq));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

function rdpIndices(
  points: readonly { readonly x: number; readonly y: number }[],
  startIdx: number,
  endIdx: number,
  epsilon: number,
  keep: Set<number>,
): void {
  if (endIdx <= startIdx + 1) {
    return;
  }
  const a = points[startIdx]!;
  const b = points[endIdx]!;
  let maxDist = -1;
  let maxIdx = startIdx;

  for (let i = startIdx + 1; i < endIdx; i += 1) {
    const p = points[i]!;
    const dist = perpendicularDistance(p.x, p.y, a.x, a.y, b.x, b.y);
    if (dist > maxDist) {
      maxDist = dist;
      maxIdx = i;
    }
  }

  if (maxDist > epsilon) {
    keep.add(maxIdx);
    rdpIndices(points, startIdx, maxIdx, epsilon, keep);
    rdpIndices(points, maxIdx, endIdx, epsilon, keep);
  }
}

/**
 * Simplifies normalized (u in [0, 1], value) curve samples with Ramer-Douglas-Peucker,
 * pinning (0%, 0) and (100%, 1) with strictly increasing percentages for CSS `linear()`.
 */
export function simplifyToLinearStops(
  samples: readonly { readonly u: number; readonly p: number }[],
  epsilon = 0.004,
): LinearStop[] {
  if (samples.length === 0) {
    return [
      { pct: 0, value: 0 },
      { pct: 100, value: 1 },
    ];
  }

  const normalized = samples.map((pt) => ({
    x: Math.max(0, Math.min(1, pt.u)),
    y: pt.p,
  }));
  normalized[0] = { x: 0, y: 0 };
  normalized[normalized.length - 1] = { x: 1, y: 1 };

  const keep = new Set<number>([0, normalized.length - 1]);
  rdpIndices(normalized, 0, normalized.length - 1, epsilon, keep);

  const sortedIndices = Array.from(keep).sort((a, b) => a - b);
  const stops: LinearStop[] = [];

  for (const idx of sortedIndices) {
    const pt = normalized[idx]!;
    const pct = Number((pt.x * 100).toFixed(1));
    const value = Number(pt.y.toFixed(4));
    const prev = stops[stops.length - 1];
    if (prev && pct <= prev.pct) {
      if (idx === normalized.length - 1) {
        stops[stops.length - 1] = { pct: 100, value: 1 };
      }
      continue;
    }
    stops.push({ pct, value });
  }

  if (stops[0]?.pct !== 0) {
    stops.unshift({ pct: 0, value: 0 });
  } else {
    stops[0] = { pct: 0, value: 0 };
  }
  const last = stops[stops.length - 1];
  if (!last || last.pct !== 100) {
    stops.push({ pct: 100, value: 1 });
  } else {
    stops[stops.length - 1] = { pct: 100, value: 1 };
  }

  return stops;
}

export function formatCssLinearEasing(stops: readonly LinearStop[]): string {
  const parts = stops.map((stop, index) => {
    const val = formatShortNumber(stop.value, 4);
    if (index === 0 || index === stops.length - 1) {
      return val;
    }
    return `${val} ${formatShortNumber(stop.pct, 1)}%`;
  });
  return `linear(${parts.join(', ')})`;
}

export function evaluateLinearStops(stops: readonly LinearStop[], u: number): number {
  if (stops.length === 0) return u;
  if (u <= 0) return 0;
  if (u >= 1) return 1;
  const pct = u * 100;
  for (let i = 1; i < stops.length; i += 1) {
    const prev = stops[i - 1]!;
    const next = stops[i]!;
    if (pct <= next.pct) {
      const span = next.pct - prev.pct;
      if (span <= 1e-9) return next.value;
      const frac = (pct - prev.pct) / span;
      return prev.value + (next.value - prev.value) * frac;
    }
  }
  return stops[stops.length - 1]!.value;
}

function formatShortNumber(value: number, maxDecimals: number): string {
  const rounded = Number(value.toFixed(maxDecimals));
  return Object.is(rounded, -0) ? '0' : String(rounded);
}
