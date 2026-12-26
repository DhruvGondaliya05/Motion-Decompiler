import { describe, expect, it } from 'vitest';
import { analyzeFrameTiming, buildFrameEntries } from '../video/frameTiming';
import {
  createSeededRandom,
  evaluateCubicBezier,
  evaluateCurveAtTime,
  evaluateSpring,
  generateFrameTimestamps,
  getDampingRatio,
  sampleCurvePolyline,
} from './curves';

describe('curve math', () => {
  it('evaluates cubic-bezier endpoints, linear identity, and overshoot accurately', () => {
    expect(evaluateCubicBezier(0, 0.25, 0.1, 0.25, 1)).toBe(0);
    expect(evaluateCubicBezier(1, 0.25, 0.1, 0.25, 1)).toBe(1);
    expect(evaluateCubicBezier(-0.2, 0.25, 0.1, 0.25, 1)).toBe(0);
    expect(evaluateCubicBezier(1.4, 0.25, 0.1, 0.25, 1)).toBe(1);

    for (const u of [0.1, 0.25, 0.5, 0.75, 0.9]) {
      expect(evaluateCubicBezier(u, 0, 0, 1, 1)).toBeCloseTo(u, 5);
    }

    // Back-out curve overshoots above 1.0 before landing at 1.0.
    const overshootMid = evaluateCubicBezier(0.6, 0.34, 1.56, 0.64, 1);
    expect(overshootMid).toBeGreaterThan(1);

    // Extreme x1=0, x2=1 handles stay well-behaved (bisection fallback).
    expect(evaluateCubicBezier(0.5, 0, 0.2, 1, 0.8)).toBeGreaterThan(0.4);
    expect(evaluateCubicBezier(0.5, 0, 0.2, 1, 0.8)).toBeLessThan(0.6);
  });

  it('evaluates underdamped, critical, and overdamped springs accurately and clamps t <= 0', () => {
    expect(evaluateSpring(-0.1, 300, 14)).toBe(0);
    expect(evaluateSpring(0, 300, 14)).toBe(0);

    // Bouncy spring (zeta < 1) overshoots past 1.
    const bouncySamples = Array.from({ length: 100 }, (_, i) =>
      evaluateSpring((i + 1) * 0.01, 300, 14, 1, 0),
    );
    expect(Math.max(...bouncySamples)).toBeGreaterThan(1.15);
    expect(bouncySamples[bouncySamples.length - 1]!).toBeCloseTo(1, 2);

    // Critical spring (zeta = 1) converges cleanly without overshoot.
    const k = 220;
    const cCrit = 2 * Math.sqrt(k);
    const critSamples = Array.from({ length: 100 }, (_, i) =>
      evaluateSpring((i + 1) * 0.01, k, cCrit, 1, 0),
    );
    expect(Math.max(...critSamples)).toBeLessThanOrEqual(1.0001);
    expect(critSamples[critSamples.length - 1]!).toBeCloseTo(1, 2);

    // Continuity right across the |zeta - 1| < 1e-4 branch boundary.
    const below = evaluateSpring(0.25, k, cCrit * 0.99995);
    const exact = evaluateSpring(0.25, k, cCrit);
    const above = evaluateSpring(0.25, k, cCrit * 1.00005);
    expect(below).toBeCloseTo(exact, 4);
    expect(above).toBeCloseTo(exact, 4);

    // Overdamped spring (zeta > 1) glides monotonically without overshoot.
    expect(getDampingRatio(160, 36)).toBeGreaterThan(1.4);
    let prev = 0;
    for (let i = 1; i <= 120; i += 1) {
      const value = evaluateSpring(i * 0.01, 160, 36);
      expect(value).toBeGreaterThanOrEqual(prev - 1e-9);
      expect(value).toBeLessThanOrEqual(1.0001);
      prev = value;
    }
    expect(prev).toBeGreaterThan(0.98);
  });

  it('respects t0 offset and produces repeatable seeded timestamps', () => {
    const curve = { type: 'linear' as const };
    expect(evaluateCurveAtTime(curve, 0.3, 0.5, 1.0)).toBe(0);
    expect(evaluateCurveAtTime(curve, 1.0, 0.5, 1.0)).toBeCloseTo(0.5, 6);
    expect(evaluateCurveAtTime(curve, 2.0, 0.5, 1.0)).toBe(1);

    const r1 = createSeededRandom(42);
    const r2 = createSeededRandom(42);
    expect([r1(), r1(), r1()]).toEqual([r2(), r2(), r2()]);

    const unevenA = generateFrameTimestamps(1.2, 60, 'uneven', 404);
    const unevenB = generateFrameTimestamps(1.2, 60, 'uneven', 404);
    expect(unevenA).toEqual(unevenB);

    const entries = buildFrameEntries(unevenA, unevenA[unevenA.length - 1]! + 0.016);
    expect(analyzeFrameTiming(entries).isVariableFrameRate).toBe(true);

    const polyline = sampleCurvePolyline({ type: 'cubic-bezier', x1: 0.25, y1: 0.1, x2: 0.25, y2: 1 }, 0.6, 10);
    expect(polyline).toHaveLength(11);
    expect(polyline[0]?.p).toBe(0);
    expect(polyline[10]?.p).toBe(1);
  });
});
