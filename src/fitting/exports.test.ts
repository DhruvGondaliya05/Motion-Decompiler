import { describe, expect, it } from 'vitest';
import { evaluateCubicBezier, evaluateSpring } from '../lab/curves';
import type { TrackedPoint, TrackingResult } from '../tracking/types';
import type { ClipMetadata } from '../video/types';
import { fitTrackedMotion } from './fit';
import { buildCssExport } from './cssExport';
import { buildGsapExport, buildGsapSvgPath } from './gsapExport';
import { buildJsonExport } from './jsonExport';
import { buildMotionExport, resolveMotionTransition } from './motionExport';

function makeSlidePoints(
  curveFn: (t: number) => number,
  t0 = 0.2,
  totalSec = 1.6,
  fps = 60,
  opts?: { yFn?: (t: number) => number; scaleFn?: (t: number) => number; opacityFn?: (t: number) => number | null },
): TrackedPoint[] {
  const pts: TrackedPoint[] = [];
  const count = Math.round(totalSec * fps);
  for (let i = 0; i <= count; i += 1) {
    const t = i / fps;
    const px = curveFn(t - t0);
    const py = opts?.yFn ? opts.yFn(t - t0) : 0;
    const scale = opts?.scaleFn ? opts.scaleFn(t - t0) : 1;
    const opacity = opts?.opacityFn ? opts.opacityFn(t - t0) : null;
    pts.push({
      frameIndex: i,
      timestamp: t,
      x: 100 + 200 * px,
      y: 120 + 80 * py,
      scale,
      opacity,
      confidence: 0.98,
      status: i === count ? 'reference' : 'tracked',
      usedFullFrameSearch: false,
      visibleFraction: 1,
    });
  }
  return pts;
}

const DUMMY_META: ClipMetadata = {
  fileName: 'sample.mp4',
  fileSizeBytes: 12345,
  containerFormat: 'MP4',
  codec: 'avc',
  codecParameterString: 'avc1.640c1e',
  displayWidth: 640,
  displayHeight: 360,
  codedWidth: 640,
  codedHeight: 360,
  rotation: 0,
  durationSec: 1.6,
  frameCount: 97,
  timing: {
    minGapMs: 16.6,
    medianGapMs: 16.7,
    maxGapMs: 16.8,
    isVariableFrameRate: false,
    averageFps: 60,
    irregularFrameIndices: [],
  },
  warnings: [],
};

describe('GSAP, Motion, and JSON exporters', () => {
  it('builds GSAP CustomEase SVG paths for overshoot bezier, spring, and separate X/Y curves', () => {
    const overshootPts = makeSlidePoints((dt) => evaluateCubicBezier(dt / 0.6, 0.34, 1.56, 0.64, 1));
    const overshootFit = fitTrackedMotion(overshootPts);
    const bezierPath = buildGsapSvgPath(overshootFit.primary!, 'bezier');
    expect(bezierPath).toMatch(/^M0,0 C[0-9.-]+,[0-9.-]+ [0-9.-]+,[0-9.-]+ 1,1$/);
    const gsapBezier = buildGsapExport(overshootFit, 'bezier', { recordingScale: 2, slowMoFactor: 2 });
    expect(gsapBezier.code).toContain('gsap.registerPlugin(CustomEase)');
    expect(gsapBezier.code).toContain('CustomEase.create("decompiledEase"');
    expect(gsapBezier.code).toContain('x: 100');
    expect(gsapBezier.preview.durationSec).toBeCloseTo(0.3, 1);

    const springPts = makeSlidePoints((dt) => evaluateSpring(dt, 300, 14, 1, 0), 0.2, 1.8);
    const springFit = fitTrackedMotion(springPts);
    const springPath = buildGsapSvgPath(springFit.primary!, 'spring');
    expect(springPath).toMatch(/^M0,0 L.+ L1,1$/);
    const gsapSpring = buildGsapExport(springFit, 'spring', { recordingScale: 1, slowMoFactor: 1 });
    expect(gsapSpring.code).toContain('spring(stiffness:');

    const splitPts = makeSlidePoints(
      (dt) => evaluateCubicBezier(dt / 0.6, 0.25, 0.1, 0.25, 1),
      0.2,
      1.6,
      60,
      { yFn: (dt) => evaluateCubicBezier(dt / 0.6, 0.42, 0, 1, 1) },
    );
    const splitFit = fitTrackedMotion(splitPts);
    expect(splitFit.mode).toBe('separate-xy');
    const gsapSplit = buildGsapExport(splitFit, 'bezier', { recordingScale: 1, slowMoFactor: 1 });
    expect(gsapSplit.code).toContain('decompiledX');
    expect(gsapSplit.code).toContain('decompiledY');
  });

  it('scales Motion spring stiffness by S^2 and damping by S under slow-motion, preserving damping ratio', () => {
    const springPts = makeSlidePoints((dt) => evaluateSpring(dt, 300, 14, 1, 0), 0.2, 1.8);
    const springFit = fitTrackedMotion(springPts);
    const t1 = resolveMotionTransition(springFit.primary!, 'spring', 1);
    const t2 = resolveMotionTransition(springFit.primary!, 'spring', 2);
    expect('type' in t1 && 'type' in t2).toBe(true);
    if ('type' in t1 && 'type' in t2) {
      expect(t2.stiffness).toBeCloseTo(t1.stiffness * 4, 0);
      expect(t2.damping).toBeCloseTo(t1.damping * 2, 0);
      const zeta1 = t1.damping / (2 * Math.sqrt(t1.stiffness));
      const zeta2 = t2.damping / (2 * Math.sqrt(t2.stiffness));
      expect(zeta2).toBeCloseTo(zeta1, 3);
    }

    const motionLinear = buildMotionExport(springFit, 'linear', { recordingScale: 1, slowMoFactor: 1 });
    expect(motionLinear.code).toContain('ease: "linear", times:');
    expect(motionLinear.preview.isKeyframeLinear).toBe(true);
    expect(motionLinear.preview.keyframeProgressStops?.length).toBeGreaterThanOrEqual(2);

    const splitPts = makeSlidePoints(
      (dt) => evaluateCubicBezier(dt / 0.6, 0.25, 0.1, 0.25, 1),
      0.2,
      1.6,
      60,
      { yFn: (dt) => evaluateCubicBezier(dt / 0.6, 0.42, 0, 1, 1) },
    );
    const splitFit = fitTrackedMotion(splitPts);
    const motionSplit = buildMotionExport(splitFit, 'bezier', { recordingScale: 1, slowMoFactor: 1 });
    expect(motionSplit.code).toContain('x: {');
    expect(motionSplit.code).toContain('y: {');
    expect(motionSplit.code).toContain('import { motion } from "motion/react";');
  });

  it('produces deterministic JSON with honest null opacity when no empty frame is marked', () => {
    const pts = makeSlidePoints((dt) => evaluateCubicBezier(dt / 0.6, 0.25, 0.1, 0.25, 1));
    const motion = fitTrackedMotion(pts);
    const trackingResult: TrackingResult = {
      refFrameIndex: pts.length - 1,
      refBox: { x: 252, y: 86, width: 96, height: 68 },
      emptyFrameIndex: null,
      trackScale: false,
      maskKeptFraction: null,
      points: pts,
      elapsedMs: 120,
      minConfidence: 0.98,
      medianConfidence: 0.98,
      lowConfidenceFrameIndices: [],
      lowOpacityFrameIndices: [],
      invisibleCandidateFrameIndices: [],
      fullFrameFallbackCount: 0,
    };

    const jsonA = buildJsonExport({
      metadata: DUMMY_META,
      trackingResult,
      motion,
      activeAxis: motion.primary!,
      selectedChoice: 'bezier',
      settings: { recordingScale: 1, slowMoFactor: 1 },
      groundTruth: null,
    });
    const jsonB = buildJsonExport({
      metadata: DUMMY_META,
      trackingResult,
      motion,
      activeAxis: motion.primary!,
      selectedChoice: 'bezier',
      settings: { recordingScale: 1, slowMoFactor: 1 },
      groundTruth: null,
    });

    expect(jsonA).toBe(jsonB);
    const parsed = JSON.parse(jsonA) as {
      schemaVersion: number;
      measurements: { opacity: number | null }[];
      error: { vsGroundTruth: null };
    };
    expect(parsed.schemaVersion).toBe(1);
    expect(parsed.measurements).toHaveLength(pts.length);
    expect(parsed.measurements.every((m) => m.opacity === null)).toBe(true);
    expect(parsed.error.vsGroundTruth).toBeNull();
  });

  it('labels CSS, GSAP, Motion, and JSON exports as PARTIAL when motion ends off screen', () => {
    const exitPts: TrackedPoint[] = Array.from({ length: 80 }, (_, i) => {
      const t = i / 60;
      const u = Math.max(0, Math.min(1, (t - 0.4) / 0.5));
      const p = evaluateCubicBezier(u, 0.42, 0, 1, 1);
      const isLost = i >= 48;
      const isPartialEdge = i >= 42 && i < 48;
      return {
        frameIndex: i,
        timestamp: t,
        x: isLost ? 550 : Math.min(628, 320 + p * 520),
        y: 180,
        scale: 1,
        opacity: null,
        confidence: isLost ? 0.1 : 0.99,
        status: isLost ? 'low-confidence' : isPartialEdge ? 'partial-edge' : 'tracked',
        usedFullFrameSearch: false,
        visibleFraction: isLost ? 0.8 : isPartialEdge ? 0.7 : 1,
      };
    });

    const motion = fitTrackedMotion(exitPts);
    const settings = { recordingScale: 1 as const, slowMoFactor: 1 as const };
    const css = buildCssExport(motion, 'bezier', settings);
    const gsap = buildGsapExport(motion, 'bezier', settings);
    const mot = buildMotionExport(motion, 'bezier', settings);
    const trackingResult: TrackingResult = {
      refFrameIndex: 0,
      refBox: { x: 208, y: 113, width: 224, height: 134 },
      emptyFrameIndex: null,
      trackScale: false,
      maskKeptFraction: null,
      points: exitPts,
      elapsedMs: 100,
      minConfidence: 0.1,
      medianConfidence: 0.99,
      lowConfidenceFrameIndices: exitPts.filter((p) => p.status === 'low-confidence').map((p) => p.frameIndex),
      lowOpacityFrameIndices: [],
      invisibleCandidateFrameIndices: [],
      fullFrameFallbackCount: 0,
    };
    const json = JSON.parse(
      buildJsonExport({
        metadata: DUMMY_META,
        trackingResult,
        motion,
        activeAxis: motion.primary!,
        selectedChoice: 'bezier',
        settings,
        groundTruth: null,
      }),
    ) as { fit: { isPartial?: boolean; endNotVisible?: boolean; partialReason?: string | null } };

    expect(css.code).toContain('PARTIAL');
    expect(css.preview.label).toContain('Partial');
    expect(gsap.code).toContain('PARTIAL');
    expect(gsap.preview.label).toContain('Partial');
    expect(mot.code).toContain('PARTIAL');
    expect(mot.preview.label).toContain('Partial');
    expect(json.fit.isPartial).toBe(true);
    expect(json.fit.endNotVisible).toBe(true);
    expect(typeof json.fit.partialReason).toBe('string');
  });

  it('exports multi-step keyframes for round-trip A->B->A motion across CSS, GSAP, Motion, and JSON', () => {
    const rtPts: TrackedPoint[] = Array.from({ length: 97 }, (_, i) => {
      const t = i / 60;
      let x = 140;
      let scale = 1.0;
      if (t >= 0.25 && t < 0.65) {
        const p = evaluateCubicBezier((t - 0.25) / 0.4, 0, 0, 0.58, 1);
        x = 140 + 240 * p;
        scale = 1.0 + 0.2 * p;
      } else if (t >= 0.65 && t < 0.95) {
        x = 380;
        scale = 1.2;
      } else if (t >= 0.95 && t < 1.35) {
        const p = evaluateCubicBezier((t - 0.95) / 0.4, 0.42, 0, 1, 1);
        x = 380 - 240 * p;
        scale = 1.2 - 0.2 * p;
      }
      return {
        frameIndex: i,
        timestamp: t,
        x,
        y: 180,
        scale,
        opacity: null,
        confidence: 0.99,
        status: i === 96 ? 'reference' : 'tracked',
        usedFullFrameSearch: false,
        visibleFraction: 1,
      };
    });

    const motion = fitTrackedMotion(rtPts);
    expect(motion.mode).toBe('round-trip');
    const settings = { recordingScale: 1 as const, slowMoFactor: 1 as const };

    const css = buildCssExport(motion, 'bezier', settings);
    expect(css.code).toContain('0%');
    expect(css.code).toContain('100%');
    expect(css.code).toContain('240px');
    expect(css.code).toContain('1.2');
    expect(css.code).toContain('animation-timing-function');
    expect(css.preview.keyframes?.length).toBeGreaterThanOrEqual(3);

    const gsap = buildGsapExport(motion, 'bezier', settings);
    expect(gsap.code).toContain('gsap.timeline()');
    expect(gsap.code).toContain('decompiledOut');
    expect(gsap.code).toContain('decompiledReturn');

    const mot = buildMotionExport(motion, 'bezier', settings);
    expect(mot.code).toContain('times:');
    expect(mot.code).toMatch(/x:\s*\[0,\s*240/);
    expect(mot.preview.keyframeOffsets?.length).toBeGreaterThanOrEqual(3);

    const trackingResult: TrackingResult = {
      refFrameIndex: rtPts.length - 1,
      refBox: { x: 92, y: 146, width: 96, height: 68 },
      emptyFrameIndex: null,
      trackScale: true,
      maskKeptFraction: null,
      points: rtPts,
      elapsedMs: 90,
      minConfidence: 0.99,
      medianConfidence: 0.99,
      lowConfidenceFrameIndices: [],
      lowOpacityFrameIndices: [],
      invisibleCandidateFrameIndices: [],
      fullFrameFallbackCount: 0,
    };
    const json = JSON.parse(
      buildJsonExport({
        metadata: DUMMY_META,
        trackingResult,
        motion,
        activeAxis: motion.primary,
        selectedChoice: 'bezier',
        settings,
        groundTruth: null,
      }),
    ) as { fit: { mode: string; roundTrip?: { outboundDurationSec: number; returnDurationSec: number } | null } };
    expect(json.fit.mode).toBe('round-trip');
    expect(json.fit.roundTrip).not.toBeNull();
    expect(json.fit.roundTrip!.outboundDurationSec).toBeGreaterThan(0.3);
    expect(json.fit.roundTrip!.returnDurationSec).toBeGreaterThan(0.3);
  });
});
