import { describe, expect, it } from 'vitest';
import { computePositionErrorSummary } from './errorMetrics';
import {
  buildBackgroundMask,
  buildTemplatePyramid,
  detectInvisibleFrames,
  extractTemplatePatch,
  measurePatchDetail,
  type RgbFrame,
} from './image';
import { trackPositionAndScale } from './scaleOpacity';
import { DEFAULT_TRACKING_CONFIG, type TrackedPoint } from './types';
import { computeZnccAt, parabolicOffset, predictNextCenter, trackElementInFrame } from './zncc';
import type { GroundTruthManifest } from '../lab/types';

function makeFrame(width: number, height: number, fill: [number, number, number]): RgbFrame {
  const data = new Uint8Array(width * height * 3);
  for (let i = 0; i < width * height; i += 1) {
    data[i * 3] = fill[0];
    data[i * 3 + 1] = fill[1];
    data[i * 3 + 2] = fill[2];
  }
  return { width, height, data };
}

function drawPatternCard(
  frame: RgbFrame,
  topLeftX: number,
  topLeftY: number,
  w: number,
  h: number,
  cardColor: [number, number, number] = [27, 90, 138],
  innerColor: [number, number, number] = [255, 255, 255],
): void {
  // Bilinear splat for testing sub-pixel shifts cleanly.
  for (let y = 0; y < frame.height; y += 1) {
    for (let x = 0; x < frame.width; x += 1) {
      const lx = x - topLeftX;
      const ly = y - topLeftY;
      // Soft antialiased coverage along edges.
      const covX = Math.max(0, Math.min(1, Math.min(lx + 0.5, w - (lx - 0.5))));
      const covY = Math.max(0, Math.min(1, Math.min(ly + 0.5, h - (ly - 0.5))));
      const alpha = covX * covY;
      if (alpha <= 0) continue;

      const isBar = lx >= w * 0.2 && lx <= w * 0.8 && ly >= h * 0.25 && ly <= h * 0.45;
      const r = isBar ? innerColor[0] : cardColor[0];
      const g = isBar ? innerColor[1] : cardColor[1];
      const b = isBar ? innerColor[2] : cardColor[2];
      const idx = (y * frame.width + x) * 3;
      frame.data[idx] = Math.round(frame.data[idx]! * (1 - alpha) + r * alpha);
      frame.data[idx + 1] = Math.round(frame.data[idx + 1]! * (1 - alpha) + g * alpha);
      frame.data[idx + 2] = Math.round(frame.data[idx + 2]! * (1 - alpha) + b * alpha);
    }
  }
}

describe('RGB ZNCC tracking math', () => {
  it('recovers integer and sub-pixel shifts accurately', () => {
    const ref = makeFrame(180, 120, [231, 233, 238]);
    drawPatternCard(ref, 30, 30, 44, 34);
    const tpl = extractTemplatePatch(ref, { x: 30, y: 30, width: 44, height: 34 });
    expect(measurePatchDetail(tpl, DEFAULT_TRACKING_CONFIG.minPatchStdDev).ok).toBe(true);
    const pyramid = buildTemplatePyramid(
      tpl,
      DEFAULT_TRACKING_CONFIG.pyramidMinDim,
      DEFAULT_TRACKING_CONFIG.maxPyramidLevel,
    );

    const shiftedInt = makeFrame(180, 120, [231, 233, 238]);
    drawPatternCard(shiftedInt, 88, 42, 44, 34);
    const matchInt = trackElementInFrame(shiftedInt, pyramid, 84, 58, DEFAULT_TRACKING_CONFIG);
    expect(matchInt.centerX).toBeCloseTo(88 + 22, 1);
    expect(matchInt.centerY).toBeCloseTo(42 + 17, 1);
    expect(matchInt.score).toBeGreaterThan(0.99);

    const shiftedSub = makeFrame(180, 120, [231, 233, 238]);
    drawPatternCard(shiftedSub, 67.35, 39.25, 44, 34);
    const matchSub = trackElementInFrame(shiftedSub, pyramid, 89, 56, DEFAULT_TRACKING_CONFIG);
    expect(Math.abs(matchSub.centerX - (67.35 + 22))).toBeLessThan(0.35);
    expect(Math.abs(matchSub.centerY - (39.25 + 17))).toBeLessThan(0.35);
  });

  it('tracks RGB hue differences even when background and card have similar brightness', () => {
    // Red (200, 40, 40) vs green (40, 118, 40) have similar Rec.601 luminance (~87).
    const ref = makeFrame(140, 100, [40, 118, 40]);
    drawPatternCard(ref, 20, 30, 36, 36, [200, 40, 40], [200, 40, 40]);
    const tpl = extractTemplatePatch(ref, { x: 16, y: 26, width: 44, height: 44 });
    const pyramid = buildTemplatePyramid(tpl, 10, 2);

    const next = makeFrame(140, 100, [40, 118, 40]);
    drawPatternCard(next, 72, 34, 36, 36, [200, 40, 40], [200, 40, 40]);
    const match = trackElementInFrame(next, pyramid, 88, 52, DEFAULT_TRACKING_CONFIG);
    expect(Math.abs(match.centerX - (72 + 18))).toBeLessThan(0.5);
    expect(Math.abs(match.centerY - (34 + 18))).toBeLessThan(0.5);
  });

  it('rejects flat solid-colour boxes and guards zero-variance candidate patches', () => {
    const flat = makeFrame(100, 100, [120, 125, 130]);
    const flatTpl = extractTemplatePatch(flat, { x: 20, y: 20, width: 32, height: 32 });
    const detail = measurePatchDetail(flatTpl, DEFAULT_TRACKING_CONFIG.minPatchStdDev);
    expect(detail.ok).toBe(false);
    expect(detail.reason).toContain('flat colour');

    const textured = makeFrame(100, 100, [220, 220, 220]);
    drawPatternCard(textured, 20, 20, 32, 32);
    const tpl = extractTemplatePatch(textured, { x: 20, y: 20, width: 32, height: 32 });
    const score = computeZnccAt(flat, tpl, 10, 10);
    expect(score.score).toBe(0);
    expect(Number.isNaN(score.score)).toBe(false);
  });

  it('guards parabolic sub-pixel offset sign, flat peaks, and clamping', () => {
    // Peak at +0.25: f(x) = -(x - 0.25)^2
    expect(parabolicOffset(-1.5625, -0.0625, -0.5625)).toBeCloseTo(0.25, 5);
    // Flat peak and upward parabola return 0 safely.
    expect(parabolicOffset(0.8, 0.8, 0.8)).toBe(0);
    expect(parabolicOffset(0.9, 0.5, 0.9)).toBe(0);
    // Extreme offset clamps to [-0.5, 0.5].
    expect(parabolicOffset(0, 0.5, 0.499)).toBeLessThanOrEqual(0.5);
    expect(parabolicOffset(0.499, 0.5, 0)).toBeGreaterThanOrEqual(-0.5);
  });

  it('builds a background mask that ignores unchanged pixels around the element', () => {
    const empty = makeFrame(120, 90, [200, 200, 200]);
    // Add high-contrast background stripe right through the box corner area.
    for (let y = 0; y < 90; y += 1) {
      empty.data[(y * 120 + 22) * 3] = 30;
    }
    const ref = makeFrame(120, 90, [200, 200, 200]);
    ref.data.set(empty.data);
    drawPatternCard(ref, 28, 24, 34, 30);

    const rect = { x: 20, y: 18, width: 50, height: 42 };
    const maskInfo = buildBackgroundMask(ref, empty, rect, 18);
    expect(maskInfo.keptFraction).toBeGreaterThan(0.35);
    expect(maskInfo.keptFraction).toBeLessThan(0.75);

    const tpl = extractTemplatePatch(ref, rect, maskInfo.mask);
    const moved = makeFrame(120, 90, [200, 200, 200]);
    drawPatternCard(moved, 66, 28, 34, 30);
    const match = trackElementInFrame(moved, buildTemplatePyramid(tpl, 10, 2), 82, 42, DEFAULT_TRACKING_CONFIG);
    expect(Math.abs(match.centerX - (66 + 17))).toBeLessThan(0.5);
    expect(Math.abs(match.centerY - (28 + 15))).toBeLessThan(0.5);
  });

  it('supports partial frame edges, timestamp-based velocity prediction, and error metrics', () => {
    const ref = makeFrame(120, 80, [235, 235, 235]);
    drawPatternCard(ref, 40, 22, 40, 36);
    const tpl = extractTemplatePatch(ref, { x: 40, y: 22, width: 40, height: 36 });
    const edgeFrame = makeFrame(120, 80, [235, 235, 235]);
    // 12px clipped off the left edge -> 28/40 = 70% visible.
    drawPatternCard(edgeFrame, -12, 22, 40, 36);
    const match = trackElementInFrame(edgeFrame, buildTemplatePyramid(tpl, 10, 2), 8, 40, DEFAULT_TRACKING_CONFIG);
    expect(match.visibleFraction).toBeGreaterThan(0.6);
    expect(match.visibleFraction).toBeLessThan(0.95);
    expect(match.score).toBeGreaterThan(0.9);

    // Uneven timestamp velocity prediction: 10px in 0.02s => 500 px/s => +25px in next 0.05s.
    const predicted = predictNextCenter(
      [
        { timestamp: 0.0, x: 100, y: 50, status: 'tracked' },
        { timestamp: 0.02, x: 110, y: 50, status: 'tracked' },
      ],
      0.07,
    );
    expect(predicted.x).toBeCloseTo(135, 5);
    expect(predicted.y).toBeCloseTo(50, 5);

    const points: TrackedPoint[] = [
      {
        frameIndex: 0,
        timestamp: 0,
        x: 100.3,
        y: 50.4,
        scale: 1,
        opacity: null,
        confidence: 0.99,
        status: 'tracked',
        usedFullFrameSearch: false,
        visibleFraction: 1,
      },
      {
        frameIndex: 1,
        timestamp: 0.02,
        x: 110.6,
        y: 50,
        scale: 1,
        opacity: null,
        confidence: 0.98,
        status: 'tracked',
        usedFullFrameSearch: false,
        visibleFraction: 1,
      },
    ];
    const manifest: GroundTruthManifest = {
      schemaVersion: 1,
      caseId: 'test',
      title: 'Test',
      category: 'curves',
      curve: { type: 'linear' },
      t0Sec: 0,
      activeDurationSec: 0.1,
      totalDurationSec: 0.1,
      leadInSec: 0,
      leadOutSec: 0,
      from: { x: 100, y: 50, scale: 1, opacity: 1 },
      to: { x: 150, y: 50, scale: 1, opacity: 1 },
      elementWidth: 40,
      elementHeight: 36,
      background: 'clean',
      timingMode: 'constant',
      targetFps: 60,
      emptyBackgroundFrameIndex: null,
      encoded: {
        fileName: 't.mp4',
        containerFormat: 'MP4',
        mimeType: 'video/mp4',
        codec: 'avc',
        width: 120,
        height: 80,
        fileSizeBytes: 100,
        targetBitrate: 1000,
      },
      frames: [
        { index: 0, timestamp: 0, x: 100, y: 50, scale: 1, opacity: 1, progress: 0 },
        { index: 1, timestamp: 0.02, x: 110, y: 50, scale: 1, opacity: 1, progress: 0.2 },
      ],
    };
    const summary = computePositionErrorSummary(points, manifest)!;
    expect(summary.matchedFrames).toBe(2);
    // Movement-relative scoring removes frame 0's (+0.3, +0.4) box offset -> frame 0 = 0.0, frame 1 = 0.50.
    expect(summary.avgErrorPx).toBeCloseTo(0.25, 2);
    expect(summary.worstErrorPx).toBeCloseTo(0.5, 2);
    expect(summary.passedTarget).toBe(true);
  });

  it('detects invisible frames for fade-in clips without an empty frame and ignores screen exits', () => {
    const fadeInPts: TrackedPoint[] = Array.from({ length: 40 }, (_, i) => ({
      frameIndex: i,
      timestamp: i / 60,
      x: 320,
      y: 240,
      scale: 1,
      opacity: null,
      confidence: i < 25 ? 0.1 : 0.98,
      status: i === 39 ? 'reference' : i < 25 ? 'low-confidence' : 'tracked',
      usedFullFrameSearch: false,
      visibleFraction: 1,
    }));
    const fadeRatios = new Map<number, number>();
    for (let i = 0; i < 25; i += 1) fadeRatios.set(i, 0.03);

    expect(detectInvisibleFrames(fadeInPts, fadeRatios, null)).toEqual(
      Array.from({ length: 25 }, (_, i) => i),
    );
    expect(detectInvisibleFrames(fadeInPts, fadeRatios, 0)).toEqual([]);

    const exitPts: TrackedPoint[] = Array.from({ length: 60 }, (_, i) => ({
      frameIndex: i,
      timestamp: i / 60,
      x: i < 30 ? 320 + i * 10 : 552,
      y: 180,
      scale: 1,
      opacity: null,
      confidence: i >= 35 ? 0.12 : 0.98,
      status: i === 0 ? 'reference' : i >= 35 ? 'low-confidence' : i >= 30 ? 'partial-edge' : 'tracked',
      usedFullFrameSearch: false,
      visibleFraction: i >= 30 && i < 35 ? 0.65 : 1,
    }));
    const exitRatios = new Map<number, number>();
    for (let i = 35; i < 60; i += 1) exitRatios.set(i, 0.02);
    expect(detectInvisibleFrames(exitPts, exitRatios, null)).toEqual([]);
  });

  it('tracks 1920x1080 frames accurately using 4-level pyramid speedup', () => {
    const ref = makeFrame(1920, 1080, [231, 233, 238]);
    drawPatternCard(ref, 1240, 450, 280, 180);
    const refBox = { x: 1236, y: 446, width: 288, height: 188 };
    const tpl = extractTemplatePatch(ref, refBox);
    const pyr = buildTemplatePyramid(
      tpl,
      DEFAULT_TRACKING_CONFIG.pyramidMinDim,
      DEFAULT_TRACKING_CONFIG.maxPyramidLevel,
    );
    expect(pyr.length).toBe(5);

    const moved = makeFrame(1920, 1080, [231, 233, 238]);
    drawPatternCard(moved, 1240 - 42, 450 + 18, 280, 180);

    // Warm up JIT before comparing level-4 vs level-2 pyramid speed.
    trackElementInFrame(moved, pyr, 1380, 540, DEFAULT_TRACKING_CONFIG);

    const cfgLevel2 = { ...DEFAULT_TRACKING_CONFIG, maxPyramidLevel: 2 };
    const pyrLevel2 = buildTemplatePyramid(tpl, cfgLevel2.pyramidMinDim, cfgLevel2.maxPyramidLevel);
    const tBase0 = performance.now();
    trackElementInFrame(moved, pyrLevel2, 1380, 540, cfgLevel2);
    const elapsedLevel2 = performance.now() - tBase0;

    const t0 = performance.now();
    const posMatch = trackElementInFrame(moved, pyr, 1380, 540, DEFAULT_TRACKING_CONFIG);
    const posElapsed = performance.now() - t0;

    expect(Math.hypot(posMatch.centerX - (1380 - 42), posMatch.centerY - (540 + 18))).toBeLessThanOrEqual(0.25);
    expect(posMatch.usedFullFrameSearch).toBe(false);
    expect(posElapsed).toBeLessThan(elapsedLevel2);
    expect(posElapsed).toBeLessThan(1500);

    const t1 = performance.now();
    const scaleMatch = trackPositionAndScale(moved, ref, refBox, null, 1380, 540, 1.0, DEFAULT_TRACKING_CONFIG);
    const scaleElapsed = performance.now() - t1;

    expect(Math.hypot(scaleMatch.centerX - (1380 - 42), scaleMatch.centerY - (540 + 18))).toBeLessThanOrEqual(0.25);
    expect(Math.abs(scaleMatch.scale - 1.0)).toBeLessThanOrEqual(0.005);
    expect(scaleElapsed).toBeLessThan(1500);
  });

  it('scores practice clips by movement rather than box-draw offset while still catching real drift', () => {
    const manifest: GroundTruthManifest = {
      schemaVersion: 1,
      caseId: 'offset-test',
      title: 'Offset Test',
      category: 'curves',
      curve: { type: 'linear' },
      t0Sec: 0,
      activeDurationSec: 0.4,
      totalDurationSec: 0.4,
      leadInSec: 0,
      leadOutSec: 0,
      from: { x: 100, y: 120, scale: 0.5, opacity: 1 },
      to: { x: 300, y: 180, scale: 1.0, opacity: 1 },
      elementWidth: 80,
      elementHeight: 60,
      background: 'clean',
      timingMode: 'constant',
      targetFps: 60,
      emptyBackgroundFrameIndex: null,
      encoded: {
        fileName: 't.mp4',
        containerFormat: 'MP4',
        mimeType: 'video/mp4',
        codec: 'avc',
        width: 640,
        height: 360,
        fileSizeBytes: 100,
        targetBitrate: 1000,
      },
      frames: Array.from({ length: 11 }, (_, i) => {
        const u = i / 10;
        return {
          index: i,
          timestamp: u * 0.4,
          x: 100 + 200 * u,
          y: 120 + 60 * u,
          scale: 0.5 + 0.5 * u,
          opacity: 1,
          progress: u,
        };
      }),
    };

    // Constant box-draw offset (+14, -9) at reference frame (index 10, scale 1.0), scaled cleanly over motion.
    const offsetPts: TrackedPoint[] = manifest.frames.map((f, i) => ({
      frameIndex: i,
      timestamp: f.timestamp,
      x: f.x + 14 * (f.scale / 1.0) + (i % 2 === 0 ? 0.04 : -0.04),
      y: f.y - 9 * (f.scale / 1.0),
      scale: f.scale,
      opacity: null,
      confidence: 0.99,
      status: i === 10 ? 'reference' : 'tracked',
      usedFullFrameSearch: false,
      visibleFraction: 1,
    }));
    const offsetSummary = computePositionErrorSummary(offsetPts, manifest)!;
    expect(offsetSummary.worstErrorPx).toBeLessThanOrEqual(0.15);
    expect(offsetSummary.passedTarget).toBe(true);

    // Real 1.5 px tracking drift must STILL fail against the unchanged 1.0 px target.
    const driftedPts: TrackedPoint[] = offsetPts.map((pt, i) =>
      i === 4 ? { ...pt, x: pt.x + 1.5 } : pt,
    );
    const driftSummary = computePositionErrorSummary(driftedPts, manifest)!;
    expect(driftSummary.passedTarget).toBe(false);
    expect(driftSummary.worstErrorPx).toBeGreaterThan(1.0);
  });
});
