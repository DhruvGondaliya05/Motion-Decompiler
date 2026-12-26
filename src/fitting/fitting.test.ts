import { describe, expect, it } from 'vitest';
import { getTestCaseById } from '../lab/cases';
import {
  evaluateCaseAtTime,
  evaluateCubicBezier,
  generateFrameTimestamps,
  getTotalDurationSec,
} from '../lab/curves';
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
        isPartial: false,
        endNotVisible: false,
        startNotVisible: false,
        partialReason: null,
        roundTrip: null,
        unreliableReason: null,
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

  it('flags exit-off-screen tracks as partial with endNotVisible and leaves settled tracks complete', () => {
    // Matches test-exit.webm: x moves 320 -> 628 over F25..F48 (partial-edge F43..F48), then lost F49..F96.
    const exitPoints: TrackedPoint[] = Array.from({ length: 96 }, (_, i) => {
      const t = i / 60;
      const u = Math.max(0, Math.min(1, (t - 0.4) / 0.5));
      const p = evaluateCubicBezier(u, 0.42, 0, 1, 1);
      const rawX = 320 + p * 520;
      const isLost = i >= 48;
      const isPartialEdge = i >= 42 && i < 48;
      return {
        frameIndex: i,
        timestamp: t,
        x: isLost ? 552 : Math.min(628, rawX),
        y: 180,
        scale: 1,
        opacity: null,
        confidence: isLost ? 0.15 : isPartialEdge ? 0.96 : 0.998,
        status: isLost ? 'low-confidence' : isPartialEdge ? 'partial-edge' : 'tracked',
        usedFullFrameSearch: false,
        visibleFraction: isLost ? 0.89 : isPartialEdge ? 0.93 - (i - 42) * 0.075 : 1,
      };
    });

    const exitFit = fitTrackedMotion(exitPoints);
    expect(exitFit.endNotVisible).toBe(true);
    expect(exitFit.isPartial).toBe(true);
    expect(exitFit.partialReason).toMatch(/end.*(not|isn't) visible|lost while still moving/i);

    // Control clip: settles cleanly at rest inside frame for 15 frames before disappearing.
    const settledPoints: TrackedPoint[] = Array.from({ length: 80 }, (_, i) => {
      const t = i / 60;
      const u = Math.max(0, Math.min(1, (t - 0.2) / 0.4));
      const p = evaluateCubicBezier(u, 0.25, 0.1, 0.25, 1);
      const isLost = i >= 55;
      return {
        frameIndex: i,
        timestamp: t,
        x: isLost ? 120 : 140 + p * 300,
        y: 180,
        scale: 1,
        opacity: null,
        confidence: isLost ? 0.1 : 0.998,
        status: isLost ? 'low-confidence' : 'tracked',
        usedFullFrameSearch: false,
        visibleFraction: 1,
      };
    });

    const settledFit = fitTrackedMotion(settledPoints);
    expect(settledFit.endNotVisible).toBe(false);
    expect(settledFit.isPartial).toBe(false);
  });

  it('recovers hidden fade-in start scale and duration from synced opacity curve', () => {
    // Matches test-fade-scale.webm: scale 0.8 -> 1, opacity 0 -> 1, t0 = 0.4s, dur = 0.3s, bezier(0,0,0.58,1).
    const pts: TrackedPoint[] = Array.from({ length: 96 }, (_, i) => {
      const t = i / 60;
      const u = Math.max(0, Math.min(1, (t - 0.4) / 0.3));
      const p = evaluateCubicBezier(u, 0, 0, 0.58, 1);
      const opacity = p;
      const scale = 0.8 + 0.2 * p;
      const hidden = i < 25;
      return {
        frameIndex: i,
        timestamp: t,
        x: 320,
        y: 240,
        scale: hidden ? 0.84 : scale,
        opacity: hidden ? 0 : opacity,
        confidence: hidden ? 0 : 0.995,
        status: i === 95 ? 'reference' : hidden ? 'low-opacity' : 'tracked',
        usedFullFrameSearch: false,
        visibleFraction: 1,
      };
    });

    const fit = fitTrackedMotion(pts);
    expect(fit.scaleAxis).not.toBeNull();
    expect(fit.opacityAxis).not.toBeNull();
    expect(Math.abs(fit.scaleAxis!.prepared.startValue - 0.8)).toBeLessThanOrEqual(0.01);
    expect(Math.abs(fit.scaleAxis!.prepared.endValue - 1.0)).toBeLessThanOrEqual(0.005);
    expect(Math.abs(fit.scaleAxis!.bezier.durationSec * 1000 - 300)).toBeLessThanOrEqual(16.7);
  });

  it('splits round-trip position motion (A->B->A) at the turning point and fits both legs', () => {
    // 0..0.25s rest at 140, 0.25..0.65s ease-out to 420, 0.65..0.95s hold at 420, 0.95..1.35s ease-in back to 140, 1.35..1.6s rest.
    const pts: TrackedPoint[] = Array.from({ length: 97 }, (_, i) => {
      const t = i / 60;
      let x = 140;
      if (t >= 0.25 && t < 0.65) {
        x = 140 + 280 * evaluateCubicBezier((t - 0.25) / 0.4, 0, 0, 0.58, 1);
      } else if (t >= 0.65 && t < 0.95) {
        x = 420;
      } else if (t >= 0.95 && t < 1.35) {
        x = 420 - 280 * evaluateCubicBezier((t - 0.95) / 0.4, 0.42, 0, 1, 1);
      }
      return {
        frameIndex: i,
        timestamp: t,
        x,
        y: 180,
        scale: 1,
        opacity: null,
        confidence: 0.995,
        status: i === 96 ? 'reference' : 'tracked',
        usedFullFrameSearch: false,
        visibleFraction: 1,
      };
    });

    const fit = fitTrackedMotion(pts);
    expect(fit.mode).toBe('round-trip');
    expect(fit.xAxis).not.toBeNull();
    expect(fit.primary).not.toBeNull();
    expect(fit.roundTrip).not.toBeNull();
    expect(Math.abs(fit.xAxis!.prepared.startValue - 140)).toBeLessThanOrEqual(1);
    expect(Math.abs(fit.xAxis!.prepared.endValue - 420)).toBeLessThanOrEqual(1);
    expect(Math.abs(fit.roundTrip!.outboundDurationSec * 1000 - 400)).toBeLessThanOrEqual(30);
    expect(Math.abs(fit.roundTrip!.holdDurationSec * 1000 - 300)).toBeLessThanOrEqual(45);
    expect(Math.abs(fit.roundTrip!.returnDurationSec * 1000 - 400)).toBeLessThanOrEqual(30);
    expect(fit.xAxis!.bezier.worstErrorPct).toBeLessThanOrEqual(2.5);
  });

  it('splits round-trip scale motion (1.0->1.35->1.0) at the turning point without a hold', () => {
    const pts: TrackedPoint[] = Array.from({ length: 85 }, (_, i) => {
      const t = i / 60;
      let scale = 1.0;
      if (t >= 0.2 && t < 0.6) {
        scale = 1.0 + 0.35 * evaluateCubicBezier((t - 0.2) / 0.4, 0.25, 0.1, 0.25, 1);
      } else if (t >= 0.6 && t < 1.0) {
        scale = 1.35 - 0.35 * evaluateCubicBezier((t - 0.6) / 0.4, 0.25, 0.1, 0.25, 1);
      }
      return {
        frameIndex: i,
        timestamp: t,
        x: 320,
        y: 180,
        scale,
        opacity: null,
        confidence: 0.99,
        status: i === 84 ? 'reference' : 'tracked',
        usedFullFrameSearch: false,
        visibleFraction: 1,
      };
    });

    const fit = fitTrackedMotion(pts);
    expect(fit.mode).toBe('round-trip');
    expect(fit.scaleAxis).not.toBeNull();
    expect(fit.primary).not.toBeNull();
    expect(Math.abs(fit.scaleAxis!.prepared.startValue - 1.0)).toBeLessThanOrEqual(0.01);
    expect(Math.abs(fit.scaleAxis!.prepared.endValue - 1.35)).toBeLessThanOrEqual(0.01);
    expect(fit.roundTrip).not.toBeNull();
    expect(fit.roundTrip!.holdDurationSec).toBeLessThanOrEqual(0.08);
  });

  it('suppresses fake small motion when many frames are low-confidence (rotation or scale off) but keeps exits and clean nudges', () => {
    // Rotating card or scaling card with trackScale off: 45/96 frames low-confidence, remaining frames jitter ~7 px.
    const rotatePts: TrackedPoint[] = Array.from({ length: 96 }, (_, i) => {
      const lowConf = i >= 18 && i < 63;
      const fakeShift = i < 18 ? 0 : 7;
      return {
        frameIndex: i,
        timestamp: i / 60,
        x: 320 + fakeShift + (i % 3 === 0 ? 0.6 : 0),
        y: 180 - (i >= 18 ? 3 : 0),
        scale: 1,
        opacity: null,
        confidence: lowConf ? 0.35 : 0.92,
        status: i === 95 ? 'reference' : lowConf ? 'low-confidence' : 'tracked',
        usedFullFrameSearch: lowConf,
        visibleFraction: 1,
      };
    });

    const rotFit = fitTrackedMotion(rotatePts, {
      refBox: { x: 260, y: 140, width: 120, height: 80 },
      trackScale: false,
      emptyFrameIndex: null,
    });
    expect(rotFit.mode).toBe('unreliable');
    expect(rotFit.primary).toBeNull();
    expect(rotFit.unreliableReason).toMatch(/rotation|track scale|low-confidence/i);

    // Clean small 10 px nudge (0 low-confidence frames) must still export normally.
    const nudgePts: TrackedPoint[] = Array.from({ length: 60 }, (_, i) => {
      const t = i / 60;
      const u = Math.max(0, Math.min(1, (t - 0.2) / 0.3));
      return {
        frameIndex: i,
        timestamp: t,
        x: 320 + 10 * evaluateCubicBezier(u, 0.25, 0.1, 0.25, 1),
        y: 180,
        scale: 1,
        opacity: null,
        confidence: 0.995,
        status: i === 59 ? 'reference' : 'tracked',
        usedFullFrameSearch: false,
        visibleFraction: 1,
      };
    });
    const nudgeFit = fitTrackedMotion(nudgePts, {
      refBox: { x: 260, y: 140, width: 120, height: 80 },
      trackScale: false,
      emptyFrameIndex: null,
    });
    expect(nudgeFit.mode).toBe('single');
    expect(nudgeFit.primary).not.toBeNull();
  });
});
