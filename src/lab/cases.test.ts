import { describe, expect, it } from 'vitest';
import { SAMPLE_CASE_ID, TEST_CASES, getTestCaseById } from './cases';
import { evaluateCaseAtTime, getTotalDurationSec } from './curves';

describe('Test Lab cases', () => {
  it('defines all 16 unique cases with even dimensions and 0.5s still margins', () => {
    expect(TEST_CASES).toHaveLength(16);
    const ids = TEST_CASES.map((item) => item.id);
    expect(new Set(ids).size).toBe(TEST_CASES.length);
    expect(getTestCaseById(SAMPLE_CASE_ID)?.id).toBe('spring-bouncy');

    for (const item of TEST_CASES) {
      expect(item.width % 2).toBe(0);
      expect(item.height % 2).toBe(0);
      expect(item.leadInSec).toBe(0.5);
      expect(item.leadOutSec).toBe(0.5);
      expect(getTotalDurationSec(item)).toBeGreaterThan(1.5);

      const start = evaluateCaseAtTime(item, 0);
      const beforeStart = evaluateCaseAtTime(item, item.leadInSec);
      const end = evaluateCaseAtTime(item, getTotalDurationSec(item));
      expect(start.progress).toBe(0);
      expect(beforeStart.progress).toBe(0);
      expect(end.progress).toBeCloseTo(1, 1);
      expect(Number.isFinite(end.state.x)).toBe(true);
      expect(Number.isFinite(end.state.scale)).toBe(true);
      expect(Number.isFinite(end.state.opacity)).toBe(true);
    }
  });

  it('starts fade and combined cases cleanly at opacity 0 for empty background frames', () => {
    expect(getTestCaseById('fade')?.from.opacity).toBe(0);
    expect(getTestCaseById('combined')?.from.opacity).toBe(0);
    expect(getTestCaseById('uneven-timing')?.timingMode).toBe('uneven');
    expect(getTestCaseById('fps-30')?.targetFps).toBe(30);
    expect(getTestCaseById('small-element')?.elementWidth).toBe(24);
  });
});
