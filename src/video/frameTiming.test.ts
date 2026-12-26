import { describe, expect, it } from 'vitest';
import {
  analyzeFrameTiming,
  buildFrameEntries,
  chooseFilmstripIndices,
  findNearestFrameIndex,
  isIrregularGap,
  stepFrameIndex,
} from './frameTiming';

describe('frame timing math', () => {
  it('sorts out-of-order B-frame timestamps and removes duplicates', () => {
    const frames = buildFrameEntries([0.05, 0, 0.016, 0.033, 0.016, Number.NaN], 0.067);
    expect(frames.map((f) => f.timestamp)).toEqual([0, 0.016, 0.033, 0.05]);
    expect(frames[0]?.deltaMs).toBeNull();
    expect(frames[1]?.deltaMs).toBeCloseTo(16, 5);
    expect(frames[2]?.deltaMs).toBeCloseTo(17, 5);
    expect(frames[3]?.duration).toBeCloseTo(0.017, 5);
  });

  it('distinguishes constant 60 fps rounding from real variable frame rate', () => {
    const cfr = buildFrameEntries([0, 0.016, 0.033, 0.05, 0.066, 0.083], 0.1);
    const cfrSummary = analyzeFrameTiming(cfr);
    expect(cfrSummary.isVariableFrameRate).toBe(false);
    expect(cfrSummary.irregularFrameIndices).toEqual([]);
    expect(cfrSummary.averageFps).toBeCloseTo(60.24, 1);

    const vfr = buildFrameEntries([0, 0.0167, 0.0334, 0.085, 0.1017, 0.1184], 0.135);
    const vfrSummary = analyzeFrameTiming(vfr);
    expect(vfrSummary.isVariableFrameRate).toBe(true);
    expect(vfrSummary.irregularFrameIndices).toEqual([3]);
    expect(vfrSummary.maxGapMs).toBeCloseTo(51.6, 1);
    expect(isIrregularGap(vfr[3]!.deltaMs, vfrSummary.medianGapMs)).toBe(true);
    expect(isIrregularGap(vfr[1]!.deltaMs, vfrSummary.medianGapMs)).toBe(false);
  });

  it('finds the nearest frame by real timestamp and clamps stepping safely', () => {
    const frames = buildFrameEntries([0, 0.02, 0.09, 0.11], 0.13);
    expect(findNearestFrameIndex(frames, -1)).toBe(0);
    expect(findNearestFrameIndex(frames, 0.015)).toBe(1);
    expect(findNearestFrameIndex(frames, 0.04)).toBe(1);
    expect(findNearestFrameIndex(frames, 0.07)).toBe(2);
    expect(findNearestFrameIndex(frames, 5)).toBe(3);

    expect(stepFrameIndex(0, -1, 4)).toBe(0);
    expect(stepFrameIndex(1, 10, 4)).toBe(3);
    expect(stepFrameIndex(2, -1, 4)).toBe(1);
    expect(stepFrameIndex(0, 5, 0)).toBe(0);
  });

  it('chooses evenly spaced filmstrip thumbnail indices', () => {
    expect(chooseFilmstripIndices(0, 12)).toEqual([]);
    expect(chooseFilmstripIndices(4, 12)).toEqual([0, 1, 2, 3]);
    const indices = chooseFilmstripIndices(100, 6);
    expect(indices).toEqual([0, 20, 40, 59, 79, 99]);
  });
});
