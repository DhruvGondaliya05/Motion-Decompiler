import { createSeededRandom } from './curves';
import type { ElementState, TestCaseDefinition } from './types';

type Canvas2DContext = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

function traceRoundedRect(
  ctx: Canvas2DContext,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
): void {
  const r = Math.min(radius, width / 2, height / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + width - r, y);
  ctx.quadraticCurveTo(x + width, y, x + width, y + r);
  ctx.lineTo(x + width, y + height - r);
  ctx.quadraticCurveTo(x + width, y + height, x + width - r, y + height);
  ctx.lineTo(x + r, y + height);
  ctx.quadraticCurveTo(x, y + height, x, y + height - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

/**
 * Pre-renders the deterministic background once per clip so encoding stays fast
 * and every run produces identical pixels.
 */
export function createBackgroundCanvas(testCase: TestCaseDefinition): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = testCase.width;
  canvas.height = testCase.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Could not prepare a canvas for Test Lab background rendering.');
  }

  ctx.fillStyle = '#e7e9ee';
  ctx.fillRect(0, 0, testCase.width, testCase.height);

  if (testCase.background === 'clean') {
    ctx.strokeStyle = '#d3d7e0';
    ctx.lineWidth = 1;
    for (let x = 40; x < testCase.width; x += 40) {
      ctx.beginPath();
      ctx.moveTo(x + 0.5, 0);
      ctx.lineTo(x + 0.5, testCase.height);
      ctx.stroke();
    }
    for (let y = 40; y < testCase.height; y += 40) {
      ctx.beginPath();
      ctx.moveTo(0, y + 0.5);
      ctx.lineTo(testCase.width, y + 0.5);
      ctx.stroke();
    }
    return canvas;
  }

  // Deterministic textured background (subtle diagonal weave + fine grain blocks).
  const rand = createSeededRandom(testCase.seed + 997);
  const blockSize = 8;
  for (let y = 0; y < testCase.height; y += blockSize) {
    for (let x = 0; x < testCase.width; x += blockSize) {
      const shade = Math.round(206 + rand() * 34);
      const tint = Math.round(shade + 4);
      ctx.fillStyle = `rgb(${shade}, ${shade + 2}, ${tint})`;
      ctx.fillRect(x, y, blockSize, blockSize);
    }
  }

  ctx.strokeStyle = 'rgba(72, 78, 92, 0.16)';
  ctx.lineWidth = 1;
  for (let d = -testCase.height; d < testCase.width + testCase.height; d += 24) {
    ctx.beginPath();
    ctx.moveTo(d, 0);
    ctx.lineTo(d + testCase.height, testCase.height);
    ctx.stroke();
  }

  return canvas;
}

export function drawTestFrame(
  ctx: Canvas2DContext,
  backgroundCanvas: HTMLCanvasElement,
  testCase: TestCaseDefinition,
  state: ElementState,
): void {
  ctx.clearRect(0, 0, testCase.width, testCase.height);
  ctx.drawImage(backgroundCanvas, 0, 0);

  if (state.opacity <= 0.001) {
    return;
  }

  const w = testCase.elementWidth;
  const h = testCase.elementHeight;
  const isSmall = Math.max(w, h) <= 32;

  ctx.save();
  ctx.translate(state.x, state.y);
  ctx.scale(state.scale, state.scale);
  ctx.globalAlpha = state.opacity;

  // High-contrast UI card with crisp internal edges so template tracking works reliably.
  traceRoundedRect(ctx, -w / 2, -h / 2, w, h, isSmall ? 5 : 10);
  ctx.fillStyle = testCase.elementColor;
  ctx.fill();

  ctx.lineWidth = isSmall ? 1.5 : 2;
  ctx.strokeStyle = '#ffffff';
  ctx.stroke();

  if (isSmall) {
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(0, 0, 4.5, 0, Math.PI * 2);
    ctx.fill();
  } else {
    const padX = Math.round(w * 0.16);
    const barH = Math.max(6, Math.round(h * 0.14));
    ctx.fillStyle = '#ffffff';
    traceRoundedRect(ctx, -w / 2 + padX, -h / 2 + Math.round(h * 0.24), w - padX * 2, barH, 3);
    ctx.fill();

    ctx.fillStyle = 'rgba(255, 255, 255, 0.7)';
    traceRoundedRect(
      ctx,
      -w / 2 + padX,
      -h / 2 + Math.round(h * 0.54),
      Math.round((w - padX * 2) * 0.62),
      Math.max(5, Math.round(h * 0.1)),
      3,
    );
    ctx.fill();

    ctx.fillStyle = '#f2c14e';
    ctx.beginPath();
    ctx.arc(w / 2 - padX - 4, -h / 2 + Math.round(h * 0.59), 4.5, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.restore();
}
