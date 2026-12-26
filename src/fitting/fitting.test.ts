import { describe, expect, it } from 'vitest';
import { getTestCaseById } from '../lab/cases';
import { evaluateCaseAtTime, generateFrameTimestamps, getTotalDurationSec } from '../lab/curves';
import type { TrackedPoint } from '../tracking/types';
import { buildCssExport } from './cssExport';
import { fitSingleAxis, fitTrackedMotion } from './fit';
import { computeFitBenchmark } from './fitMetrics';
import { nelderMead, huberLoss } from './nelderMead';
import { simplifyToLinearStops } from './rdp';
import { prepareAxisSignal } from './signalPrep';

function synthesizeTrackedPoints(caseId: string): TrackedPoint[] {
  const testCase = getTestCaseById(caseId)!;
  const timestamps = generateFrameTimestamps(
    getTotalDurationSec(testCase),
    testCase.targetFps,
    testCase.timingMode,
    testCase.seed,
  );
  return timestamps.map((timestamp, index) => {
    const { state } = evaluateCaseAtTime(testCase, timestamp);
    return {
      frameIndex: index,
      timestamp,
      x: state.x,
      y: state.y,
      scale: state.scale,
      opacity: state.opacity,
      confidence: 0.99,
      status: 'tracked',
      usedFullFrameSearch: false,
      visibleFraction: 1,
    };
  });
}

describe('curve fitting pipeline', () => {
  it('minimizes a simple 2D quadratic with Nelder-Mead and softens outliers with Huber loss', () => {
    const result = nelderMead(
      (p) => (p[0]! - 2.5) ** 2 + (p[1]! + 1.25) ** 2,
      [0, 0],
      [0.5, 0.5],
    );
    expect(result.params[0]).toBeCloseTo(2.5, 3);
    expect(result.params[1]).toBeCloseTo(-1.25, 3);

    expect(huberLoss(0.01, 0.02)).toBeCloseTo(0.00005, 7);
    expect(huberLoss(0.5, 0.02)).toBeLessThan(0.5 * 0.5);
  });

  it('simplifies curves with Ramer-Douglas-Peucker keeping pinned endpoints', () => {
    const lineSamples = Array.from({ length: 20 }, (_, i) => ({ u: i / 19, p: i / 19 }));
    const simplified = simplifyToLinearStops(lineSamples, 0.005);
    expect(simplified).toEqual([
      { pct: 0, value: 0 },
      { pct: 100, value: 1 },
    ]);
  });

  it('prepares signals without smoothing, drops fast middle repeats, and spots round-trips', () => {
    // 30 fps animation captured at 60 fps (every second frame repeats during fast motion).
    const pts: TrackedPoint[] = [];
    for (let i = 0; i < 40; i += 1) {
      const t = i / 60;
      const moveIdx = i < 8 ? 0 : i > 28 ? 10 : Math.floor((i - 8) / 2);
      const x = 100 + (moveIdx / 10) * 300;
      pts.push({
        frameIndex: i,
        timestamp: t,
        x,
        y: 100,
        scale: 1,
        opacity: null,
        confidence: 0.99,
        status: 'tracked',
        usedFullFrameSearch: false,
        visibleFraction: 1,
      });
    }
    const prepared = prepareAxisSignal(pts, 'x');
    expect(prepared.hasMotion).toBe(true);
    expect(prepared.droppedRepeatCount).toBeGreaterThan(2);

    // Round-trip (pulse out and back to start).
    const pulse: TrackedPoint[] = Array.from({ length: 30 }, (_, i) => ({
      frameIndex: i,
      timestamp: i / 60,
      x: 100 + Math.sin((i / 29) * Math.PI) * 80,
      y: 100,
      scale: 1,
      opacity: null,
      confidence: 0.99,
      status: 'tracked',
      usedFullFrameSearch: false,
      visibleFraction: 1,
    }));
    const pulsePrep = prepareAxisSignal(pulse, 'x');
    expect(pulsePrep.hasMotion).toBe(false);
    expect(pulsePrep.isRoundTrip).toBe(true);
  });

  it('recovers bezier and bouncy spring curves within 2% and detects separate X/Y curves', () => {
    for (const id of ['linear', 'ease', 'ease-in-out', 'bezier-overshoot', 'bezier-expo']) {
      const testCase = getTestCaseById(id)!;
      const fit = fitSingleAxis(synthesizeTrackedPoints(id), 'x');
      expect(fit.recommendation).toBe('bezier');
      const bench = computeFitBenchmark(fit, fit.recommendation, {
        schemaVersion: 1,
        caseId: testCase.id,
        title: testCase.title,
        category: testCase.category,
        curve: testCase.curve,
        t0Sec: testCase.leadInSec,
        activeDurationSec: testCase.activeDurationSec,
        totalDurationSec: getTotalDurationSec(testCase),
        leadInSec: testCase.leadInSec,
        leadOutSec: testCase.leadOutSec,
        from: testCase.from,
        to: testCase.to,
        elementWidth: testCase.elementWidth,
        elementHeight: testCase.elementHeight,
        background: testCase.background,
        timingMode: testCase.timingMode,
        targetFps: testCase.targetFps,
        emptyBackgroundFrameIndex: null,
        encoded: {
          fileName: 't.mp4',
          containerFormat: 'MP4',
          mimeType: 'video/mp4',
          codec: 'avc',
          width: 640,
          height: 360,
          fileSizeBytes: 1,
          targetBitrate: 1,
        },
        frames: [],
      }, 1000 / 60);
      expect(bench.worstCurveErrorPct).toBeLessThanOrEqual(2.0);
      expect(bench.durationErrorFrames).toBeLessThanOrEqual(1.0);
    }

    const bouncyCase = getTestCaseById('spring-bouncy')!;
    const bouncyFit = fitSingleAxis(synthesizeTrackedPoints('spring-bouncy'), 'x');
    expect(bouncyFit.recommendation).toBe('spring');
    expect(Math.abs(bouncyFit.spring.stiffness - 300) / 300).toBeLessThanOrEqual(0.1);
    expect(Math.abs(bouncyFit.spring.damping - 14) / 14).toBeLessThanOrEqual(0.1);
    const css = buildCssExport(
      {
        mode: 'single',
        primary: bouncyFit,
        xAxis: bouncyFit,
        yAxis: null,
        scaleAxis: null,
        opacityAxis: null,
        combinedCurveDiffPct: null,
        notes: [],
      },
      'spring',
      { recordingScale: 2, slowMoFactor: 2 },
    );
    expect(css.code).toContain('linear(');
    expect(css.code).toContain('155px'); // (450 - 140) / 2
    expect(bouncyCase.id).toBe('spring-bouncy');

    // Separate X and Y curves (linear X vs expo-out Y) -> nested CSS wrappers.
    const xyPoints: TrackedPoint[] = Array.from({ length: 60 }, (_, i) => {
      const t = i / 60;
      const u = Math.max(0, Math.min(1, (t - 0.2) / 0.6));
      return {
        frameIndex: i,
        timestamp: t,
        x: 100 + u * 200,
        y: 100 + (1 - Math.pow(1 - u, 4)) * 160,
        scale: 1,
        opacity: null,
        confidence: 0.99,
        status: 'tracked',
        usedFullFrameSearch: false,
        visibleFraction: 1,
      };
    });
    const xyFit = fitTrackedMotion(xyPoints);
    expect(xyFit.mode).toBe('separate-xy');
    const xyCss = buildCssExport(xyFit, 'bezier', { recordingScale: 1, slowMoFactor: 1 });
    expect(xyCss.code).toContain('.motion-x');
    expect(xyCss.code).toContain('.motion-y');
  });
});
