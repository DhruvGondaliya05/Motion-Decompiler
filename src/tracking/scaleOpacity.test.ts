import { describe, expect, it } from 'vitest';
import { buildBackgroundMask, type RgbFrame } from './image';
import {
  measureOpacityAt,
  resizeTemplateBilinear,
  trackPositionAndScale,
} from './scaleOpacity';
import { DEFAULT_TRACKING_CONFIG } from './types';

function makeSolidFrame(
  width: number,
  height: number,
  fill: [number, number, number],
  textured = false,
): RgbFrame {
  const data = new Uint8Array(width * height * 3);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const i = (y * width + x) * 3;
      const stripe = textured ? ((x + y) % 16 < 8 ? -18 : 12) : 0;
      data[i] = Math.max(0, Math.min(255, fill[0] + stripe));
      data[i + 1] = Math.max(0, Math.min(255, fill[1] + stripe));
      data[i + 2] = Math.max(0, Math.min(255, fill[2] + stripe));
    }
  }
  return { width, height, data };
}

function drawScaledCard(
  frame: RgbFrame,
  cx: number,
  cy: number,
  baseW: number,
  baseH: number,
  scale: number,
  opacity: number,
): void {
  const hw = (baseW * scale) / 2;
  const hh = (baseH * scale) / 2;
  for (let y = 0; y < frame.height; y += 1) {
    for (let x = 0; x < frame.width; x += 1) {
      const dx = x + 0.5 - cx;
      const dy = y + 0.5 - cy;
      if (Math.abs(dx) > hw || Math.abs(dy) > hh) continue;

      const u = dx / (baseW * scale);
      const v = dy / (baseH * scale);
      const isBorder = Math.abs(u) > 0.42 || Math.abs(v) > 0.4;
      const isBar = Math.abs(u) < 0.3 && v > -0.2 && v < 0.05;
      const r = isBorder || isBar ? 255 : 27;
      const g = isBorder || isBar ? 255 : 90;
      const b = isBorder || isBar ? 255 : 138;

      const i = (y * frame.width + x) * 3;
      frame.data[i] = Math.round(frame.data[i]! * (1 - opacity) + r * opacity);
      frame.data[i + 1] = Math.round(frame.data[i + 1]! * (1 - opacity) + g * opacity);
      frame.data[i + 2] = Math.round(frame.data[i + 2]! * (1 - opacity) + b * opacity);
    }
  }
}

describe('scale and opacity measurement', () => {
  it('resizes reference templates cleanly around the centre', () => {
    const ref = makeSolidFrame(180, 140, [231, 233, 238]);
    drawScaledCard(ref, 90, 70, 60, 44, 1, 1);
    const half = resizeTemplateBilinear(ref, { x: 60, y: 48, width: 60, height: 44 }, 0.5);
    expect(half.width).toBe(30);
    expect(half.height).toBe(22);

    const grown = resizeTemplateBilinear(ref, { x: 60, y: 48, width: 60, height: 44 }, 1.5);
    expect(grown.width).toBe(90);
    expect(grown.height).toBe(66);
  });

  it('recovers uniform scale and position jointly for both shrinking and growing cards', () => {
    const ref = makeSolidFrame(220, 160, [231, 233, 238]);
    drawScaledCard(ref, 110, 80, 64, 48, 1, 1);
    const refBox = { x: 76, y: 54, width: 68, height: 52 };

    const smallFrame = makeSolidFrame(220, 160, [231, 233, 238]);
    drawScaledCard(smallFrame, 110, 80, 64, 48, 0.55, 1);
    const smallMatch = trackPositionAndScale(
      smallFrame,
      ref,
      refBox,
      null,
      110,
      80,
      0.6,
      DEFAULT_TRACKING_CONFIG,
    );
    expect(Math.abs(smallMatch.scale - 0.55)).toBeLessThan(0.05);
    expect(Math.abs(smallMatch.centerX - 110)).toBeLessThan(1.0);

    const bigFrame = makeSolidFrame(220, 160, [231, 233, 238]);
    drawScaledCard(bigFrame, 124, 86, 64, 48, 1.35, 1);
    const bigMatch = trackPositionAndScale(
      bigFrame,
      ref,
      refBox,
      null,
      120,
      84,
      1.25,
      DEFAULT_TRACKING_CONFIG,
    );
    expect(Math.abs(bigMatch.scale - 1.35)).toBeLessThan(0.05);
    expect(Math.abs(bigMatch.centerX - 124)).toBeLessThan(1.0);
  });

  it('measures least-squares opacity accurately when moving and scaling over textured backgrounds', () => {
    const empty = makeSolidFrame(220, 160, [215, 220, 228], true);
    const ref = makeSolidFrame(220, 160, [215, 220, 228], true);
    drawScaledCard(ref, 140, 80, 60, 44, 1, 1);
    const refBox = { x: 110, y: 58, width: 60, height: 44 };

    for (const trueAlpha of [0, 0.25, 0.65, 1.0]) {
      const obs = makeSolidFrame(220, 160, [215, 220, 228], true);
      drawScaledCard(obs, 78, 92, 60, 44, 0.75, trueAlpha);
      const measured = measureOpacityAt(obs, empty, ref, refBox, 78, 92, 0.75, null);
      expect(measured).not.toBeNull();
      expect(
        Math.abs(measured! - trueAlpha),
        `trueAlpha=${trueAlpha}, measured=${measured?.toFixed(4)}`,
      ).toBeLessThan(0.04);
    }

    // Identical reference and background -> unmeasurable -> returns null (never NaN).
    expect(measureOpacityAt(empty, empty, empty, refBox, 140, 80, 1, null)).toBeNull();
  });

  it('locks onto scale 1.000 without shrinking bias on a masked bright card over dark background', () => {
    const empty = makeSolidFrame(320, 220, [69, 72, 80]);
    const ref = makeSolidFrame(320, 220, [69, 72, 80]);
    drawScaledCard(ref, 160, 110, 220, 130, 1, 1);
    const refBox = { x: 48, y: 43, width: 224, height: 134 };
    const { mask } = buildBackgroundMask(ref, empty, refBox, DEFAULT_TRACKING_CONFIG.maskColorThreshold);

    const restMatch = trackPositionAndScale(
      ref,
      ref,
      refBox,
      mask,
      160,
      110,
      0.985,
      DEFAULT_TRACKING_CONFIG,
      { emptyFrame: empty },
    );
    expect(Math.abs(restMatch.scale - 1.0)).toBeLessThanOrEqual(0.003);
    expect(restMatch.score).toBeGreaterThanOrEqual(0.995);

    const shrunk = makeSolidFrame(320, 220, [69, 72, 80]);
    drawScaledCard(shrunk, 160, 110, 220, 130, 0.85, 1);
    const shrunkMatch = trackPositionAndScale(
      shrunk,
      ref,
      refBox,
      mask,
      160,
      110,
      0.9,
      DEFAULT_TRACKING_CONFIG,
      { emptyFrame: empty },
    );
    expect(Math.abs(shrunkMatch.scale - 0.85)).toBeLessThanOrEqual(0.01);
  });
});
