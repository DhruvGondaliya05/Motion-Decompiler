export function huberLoss(residual: number, delta = 0.02): number {
  const absR = Math.abs(residual);
  if (absR <= delta) {
    return 0.5 * absR * absR;
  }
  return delta * (absR - 0.5 * delta);
}

export interface NelderMeadResult {
  readonly params: number[];
  readonly loss: number;
  readonly iterations: number;
}

/**
 * Deterministic Nelder-Mead simplex optimizer (no randomness).
 */
export function nelderMead(
  objective: (params: readonly number[]) => number,
  initial: readonly number[],
  steps: readonly number[],
  maxIterations = 450,
  tolerance = 1e-8,
): NelderMeadResult {
  const dim = initial.length;
  const alpha = 1;
  const gamma = 2;
  const rho = 0.5;
  const sigma = 0.5;

  const simplex: { x: number[]; f: number }[] = [];
  const startX = initial.slice();
  simplex.push({ x: startX, f: objective(startX) });

  for (let i = 0; i < dim; i += 1) {
    const vertex = initial.slice();
    vertex[i] = vertex[i]! + (steps[i] ?? 0.1);
    simplex.push({ x: vertex, f: objective(vertex) });
  }

  let iterations = 0;
  for (; iterations < maxIterations; iterations += 1) {
    simplex.sort((a, b) => a.f - b.f);

    const best = simplex[0]!;
    const worst = simplex[dim]!;
    const secondWorst = simplex[dim - 1]!;

    if (Math.abs(worst.f - best.f) < tolerance) {
      let maxDist = 0;
      for (let i = 1; i <= dim; i += 1) {
        let dist = 0;
        for (let j = 0; j < dim; j += 1) {
          dist = Math.max(dist, Math.abs(simplex[i]!.x[j]! - best.x[j]!));
        }
        if (dist > maxDist) maxDist = dist;
      }
      if (maxDist < 1e-5) {
        break;
      }
    }

    // Centroid of all vertices except the worst.
    const centroid = new Array<number>(dim).fill(0);
    for (let i = 0; i < dim; i += 1) {
      const vx = simplex[i]!.x;
      for (let j = 0; j < dim; j += 1) {
        centroid[j] = centroid[j]! + vx[j]!;
      }
    }
    for (let j = 0; j < dim; j += 1) {
      centroid[j] = centroid[j]! / dim;
    }

    const reflected = centroid.map((c, j) => c + alpha * (c - worst.x[j]!));
    const fReflected = objective(reflected);

    if (fReflected >= best.f && fReflected < secondWorst.f) {
      simplex[dim] = { x: reflected, f: fReflected };
      continue;
    }

    if (fReflected < best.f) {
      const expanded = centroid.map((c, j) => c + gamma * (reflected[j]! - c));
      const fExpanded = objective(expanded);
      simplex[dim] =
        fExpanded < fReflected
          ? { x: expanded, f: fExpanded }
          : { x: reflected, f: fReflected };
      continue;
    }

    if (fReflected < worst.f) {
      const contractedOut = centroid.map((c, j) => c + rho * (reflected[j]! - c));
      const fContractedOut = objective(contractedOut);
      if (fContractedOut <= fReflected) {
        simplex[dim] = { x: contractedOut, f: fContractedOut };
        continue;
      }
    } else {
      const contractedIn = centroid.map((c, j) => c - rho * (c - worst.x[j]!));
      const fContractedIn = objective(contractedIn);
      if (fContractedIn < worst.f) {
        simplex[dim] = { x: contractedIn, f: fContractedIn };
        continue;
      }
    }

    // Shrink toward the best vertex.
    for (let i = 1; i <= dim; i += 1) {
      const shrunk = best.x.map((b, j) => b + sigma * (simplex[i]!.x[j]! - b));
      simplex[i] = { x: shrunk, f: objective(shrunk) };
    }
  }

  simplex.sort((a, b) => a.f - b.f);
  return {
    params: simplex[0]!.x.slice(),
    loss: simplex[0]!.f,
    iterations,
  };
}

export function multiStartNelderMead(
  objective: (params: readonly number[]) => number,
  starts: readonly (readonly number[])[],
  steps: readonly number[],
  maxIterations = 700,
  tolerance = 1e-11,
): NelderMeadResult {
  let best: NelderMeadResult | null = null;
  for (const initial of starts) {
    const candidate = nelderMead(objective, initial, steps, maxIterations, tolerance);
    if (!best || candidate.loss < best.loss) {
      best = candidate;
    }
  }
  if (!best) {
    throw new Error('multiStartNelderMead requires at least one starting point.');
  }
  return best;
}
