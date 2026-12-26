import { describe, expect, it } from 'vitest';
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
} from './howItWorksMath';

describe('howItWorksMath', () => {
  it('defines all 8 plain-English steps strictly under 80 words without "exact"/"verify"', () => {
    expect(HOW_IT_WORKS_STEPS).toHaveLength(8);
    expect(HOW_IT_WORKS_STEPS.map((s) => s.number)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    for (const step of HOW_IT_WORKS_STEPS) {
      const words = step.body.trim().split(/\s+/);
      expect(words.length, `Step ${step.number} has ${words.length} words`).toBeLessThan(80);
      expect(step.body).not.toMatch(/\bexact\w*|\bverif\w*/i);
    }
  });

  it('builds steady vs uneven timestamp strips highlighting jumps', () => {
    const uneven = buildDemoTimestampBars('uneven');
    const steady = buildDemoTimestampBars('steady');
    expect(uneven.some((b) => b.irregular)).toBe(true);
    expect(steady.every((b) => !b.irregular)).toBe(true);
  });

  it('computes real ZNCC heatmap peaks that move with card progress', () => {
    const startMap = computeGuideZnccHeatmap(0.05);
    const endMap = computeGuideZnccHeatmap(0.95);
    expect(startMap.peakScore).toBeGreaterThan(0.9);
    expect(endMap.peakScore).toBeGreaterThan(0.9);
    expect(endMap.peakCol).toBeGreaterThan(startMap.peakCol);
  });

  it('recovers sub-pixel offset from three real ZNCC scores via parabola fit', () => {
    for (const trueOffset of [-0.35, 0, 0.28]) {
      const res = computeSubPixelDemo(trueOffset);
      expect(res.sZero).toBeGreaterThanOrEqual(res.sMinus);
      expect(res.sZero).toBeGreaterThanOrEqual(res.sPlus);
      expect(Math.abs(res.estimatedOffset - trueOffset)).toBeLessThan(0.18);
    }
  });

  it('picks the closest candidate size in the real scale sweep', () => {
    const small = computeScaleSweepDemo(0.65);
    const full = computeScaleSweepDemo(1.0);
    const big = computeScaleSweepDemo(1.3);
    expect(small.winnerScale).toBe(0.65);
    expect(full.winnerScale).toBe(1.0);
    expect(big.winnerScale).toBe(1.3);
  });

  it('recovers opacity via least squares across 0% to 100%', () => {
    for (const alpha of [0, 0.35, 0.72, 1]) {
      const res = computeOpacityBlendDemo(alpha);
      expect(res.measuredAlpha).not.toBeNull();
      expect(res.errorPct).toBeLessThan(1.5);
    }
  });

  it('builds progress, spring, bezier, and residual samples deterministically', () => {
    const prog = buildSampleProgressSeries();
    expect(prog[0]?.progress).toBe(0);
    expect(Math.max(...prog.map((p) => p.progress))).toBeGreaterThan(1.1);

    const spring = sampleInteractiveSpring(300, 14);
    expect(spring.zeta).toBeCloseTo(14 / (2 * Math.sqrt(300)), 4);
    expect(spring.points.length).toBeGreaterThan(50);

    const bez = sampleInteractiveBezier(0.34, 1.56, 0.64, 1);
    expect(Math.max(...bez.map((p) => p.p))).toBeGreaterThan(1.05);

    const resid = buildSampleResidualDemo();
    expect(resid.points.length).toBe(24);
    expect(resid.worstErrorPct).toBeGreaterThan(resid.avgErrorPct);
    expect(resid.worstErrorPct).toBeLessThan(4);
  });
});
