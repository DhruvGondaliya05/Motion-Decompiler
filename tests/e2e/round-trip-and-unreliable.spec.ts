import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, test, type BrowserContext, type Page } from '@playwright/test';

const MEDIABUNNY_BUNDLE_PATH = resolve(
  process.cwd(),
  'node_modules/mediabunny/dist/bundles/mediabunny.min.mjs',
);

async function drawBoxOnOverlay(
  page: Page,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  videoW = 640,
  videoH = 360,
) {
  const overlay = page.locator('svg.stage-overlay-svg');
  const box = await overlay.boundingBox();
  if (!box) throw new Error('Missing stage overlay SVG.');
  const sx = box.width / videoW;
  const sy = box.height / videoH;
  await page.mouse.move(box.x + x1 * sx, box.y + y1 * sy);
  await page.mouse.down();
  await page.mouse.move(box.x + x2 * sx, box.y + y2 * sy, { steps: 6 });
  await page.mouse.up();
}

async function generateSyntheticClip(
  context: BrowserContext,
  kind: 'round-trip-pos' | 'round-trip-scale' | 'rotate',
): Promise<Buffer> {
  const helper = await context.newPage();
  const bundleSource = readFileSync(MEDIABUNNY_BUNDLE_PATH, 'utf8');
  const port = kind === 'round-trip-pos' ? 49990 : kind === 'round-trip-scale' ? 49989 : 49988;
  const origin = `http://127.0.0.1:${port}`;

  await helper.route(`${origin}/**`, async (route) => {
    if (route.request().url().endsWith('/mb.mjs')) {
      await route.fulfill({
        status: 200,
        contentType: 'application/javascript',
        body: bundleSource,
      });
      return;
    }
    await route.fulfill({
      status: 200,
      contentType: 'text/html',
      body: '<!doctype html><html><body></body></html>',
    });
  });
  await helper.goto(`${origin}/index.html`);

  const bytes = await helper.evaluate(async (mode) => {
    const mod = (await import('/mb.mjs')) as {
      BufferTarget: new () => { buffer: ArrayBuffer | null };
      CanvasSource: new (
        canvas: HTMLCanvasElement,
        config: { codec: string; bitrate: number },
      ) => { add: (timestamp: number, duration: number) => Promise<void> };
      Output: new (config: { format: unknown; target: unknown }) => {
        addVideoTrack: (source: unknown) => void;
        start: () => Promise<void>;
        finalize: () => Promise<void>;
      };
      WebMOutputFormat: new () => unknown;
    };

    const easeInOut = (u: number) => {
      const c = Math.max(0, Math.min(1, u));
      return c < 0.5 ? 2 * c * c : 1 - Math.pow(-2 * c + 2, 2) / 2;
    };

    const canvas = document.createElement('canvas');
    canvas.width = 640;
    canvas.height = 360;
    const ctx = canvas.getContext('2d')!;

    const target = new mod.BufferTarget();
    const output = new mod.Output({ format: new mod.WebMOutputFormat(), target });
    const source = new mod.CanvasSource(canvas, { codec: 'vp8', bitrate: 2_400_000 });
    output.addVideoTrack(source);
    await output.start();

    const fps = 60;
    const totalFrames = 96;
    for (let i = 0; i < totalFrames; i += 1) {
      const t = i / fps;
      ctx.fillStyle = '#eaecf0';
      ctx.fillRect(0, 0, 640, 360);

      let cx = 320;
      let cy = 180;
      let scale = 1;
      let angleRad = 0;

      if (mode === 'round-trip-pos') {
        cx = 190;
        if (t >= 0.25 && t < 0.65) {
          cx = 190 + 250 * easeInOut((t - 0.25) / 0.4);
        } else if (t >= 0.65 && t < 0.95) {
          cx = 440;
        } else if (t >= 0.95 && t < 1.35) {
          cx = 440 - 250 * easeInOut((t - 0.95) / 0.4);
        }
      } else if (mode === 'round-trip-scale') {
        if (t >= 0.2 && t < 0.6) {
          scale = 1 + 0.35 * easeInOut((t - 0.2) / 0.4);
        } else if (t >= 0.6 && t < 0.85) {
          scale = 1.35;
        } else if (t >= 0.85 && t < 1.25) {
          scale = 1.35 - 0.35 * easeInOut((t - 0.85) / 0.4);
        }
      } else {
        // Pure rotation 0 -> 90 deg (unsupported in v1 -> must hide fake export code).
        if (t >= 0.3 && t < 0.95) {
          angleRad = (Math.PI / 2) * easeInOut((t - 0.3) / 0.65);
        } else if (t >= 0.95) {
          angleRad = Math.PI / 2;
        }
      }

      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(angleRad);
      ctx.scale(scale, scale);
      ctx.fillStyle = '#1b5a8a';
      ctx.beginPath();
      ctx.roundRect(-55, -38, 110, 76, 8);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(-38, -20, 62, 12);
      ctx.fillStyle = '#f2c14e';
      ctx.beginPath();
      ctx.arc(32, 14, 9, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      await source.add(t, 1 / fps);
    }

    await output.finalize();
    if (!target.buffer) throw new Error('Empty buffer.');
    return Array.from(new Uint8Array(target.buffer));
  }, kind);

  await helper.close();
  return Buffer.from(bytes);
}

test('Round-trip A->B->A exports multi-step keyframes, and rotation/untracked-scale hides fake code', async ({
  page,
  context,
}) => {
  test.setTimeout(180_000);
  const consoleErrors: string[] = [];
  const cspViolations: string[] = [];
  const externalRequests: string[] = [];

  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text());
    if (msg.text().toLowerCase().includes('content security policy')) {
      cspViolations.push(msg.text());
    }
  });
  page.on('pageerror', (err) => consoleErrors.push(err.message));
  page.on('request', (req) => {
    const url = req.url();
    if (url.startsWith('http://') || url.startsWith('https://')) {
      if (new URL(url).origin !== 'http://localhost:4173') externalRequests.push(url);
    }
  });

  // 1) Round-trip position A -> B -> A
  const rtPosWebm = await generateSyntheticClip(context, 'round-trip-pos');
  await page.goto('./#/app');
  await page.getByRole('button', { name: 'Light', exact: true }).click();
  await page.locator('input[type="file"]').setInputFiles({
    name: 'roundtrip-pos.webm',
    mimeType: 'video/webm',
    buffer: rtPosWebm,
  });
  await expect(page.getByTestId('frame-counter')).toHaveText('96 / 96', { timeout: 20_000 });
  await expect(page.getByText('Decoding frame…')).toHaveCount(0);

  await page.getByRole('button', { name: 'Draw box' }).click();
  await drawBoxOnOverlay(page, 130, 136, 250, 224);
  await page.getByRole('button', { name: 'Track position' }).click();

  await expect(page.getByTestId('round-trip-badge')).toBeVisible({ timeout: 45_000 });
  await expect(page.getByTestId('css-export-code')).toContainText('0%');
  await expect(page.getByTestId('css-export-code')).toContainText('100%');
  await expect(page.getByTestId('css-export-code')).toContainText('animation-timing-function');
  await expect(page.getByTestId('css-export-code')).toContainText(/2[45]\d(\.\d)?px/);

  await page.getByRole('tab', { name: 'GSAP' }).click();
  await expect(page.getByTestId('gsap-export-code')).toContainText('gsap.timeline()');
  await expect(page.getByTestId('gsap-export-code')).toContainText('decompiledOut');
  await expect(page.getByTestId('gsap-export-code')).toContainText('decompiledReturn');

  await page.getByRole('tab', { name: 'Motion' }).click();
  await expect(page.getByTestId('motion-export-code')).toContainText('times:');

  await page.getByRole('tab', { name: 'JSON' }).click();
  const rtJson = JSON.parse((await page.getByTestId('json-export-code').textContent()) ?? '{}') as {
    fit: { mode: string; roundTrip: { outboundDurationSec: number; returnDurationSec: number } | null };
  };
  expect(rtJson.fit.mode).toBe('round-trip');
  expect(rtJson.fit.roundTrip).not.toBeNull();

  await page.getByRole('tab', { name: 'CSS' }).click();
  await page.screenshot({ path: 'test-results/bug-round-trip-light.png', fullPage: true });

  // 2) Round-trip scale 1.0 -> 1.35 -> 1.0
  const rtScaleWebm = await generateSyntheticClip(context, 'round-trip-scale');
  await page.getByRole('button', { name: 'Open another clip' }).click();
  await page.locator('input[type="file"]').setInputFiles({
    name: 'roundtrip-scale.webm',
    mimeType: 'video/webm',
    buffer: rtScaleWebm,
  });
  await expect(page.getByTestId('frame-counter')).toHaveText('96 / 96', { timeout: 20_000 });
  await expect(page.getByText('Decoding frame…')).toHaveCount(0);
  await page.locator('summary', { hasText: 'Optional: fading or resizing?' }).click();
  await page.getByLabel('Track scale (0.2×–3×)').check();
  await page.getByRole('button', { name: 'Draw box' }).click();
  await drawBoxOnOverlay(page, 260, 136, 380, 224);
  await page.getByRole('button', { name: 'Track position' }).click();

  await expect(page.getByTestId('round-trip-badge')).toBeVisible({ timeout: 45_000 });
  await expect(page.getByTestId('css-export-code')).toContainText(/scale:\s*1\.3\d*/);

  // 3) Rotation clip -> must hide code & explain why (never emit fake small motion).
  const rotateWebm = await generateSyntheticClip(context, 'rotate');
  await page.getByRole('button', { name: 'Open another clip' }).click();
  await page.locator('input[type="file"]').setInputFiles({
    name: 'rotate-unsupported.webm',
    mimeType: 'video/webm',
    buffer: rotateWebm,
  });
  await expect(page.getByTestId('frame-counter')).toHaveText('96 / 96', { timeout: 20_000 });
  await expect(page.getByText('Decoding frame…')).toHaveCount(0);
  const scaleCheckbox = page.getByLabel('Track scale (0.2×–3×)');
  if (!(await scaleCheckbox.isVisible())) {
    await page.locator('summary', { hasText: 'Optional: fading or resizing?' }).click();
  }
  await scaleCheckbox.uncheck();
  await page.getByRole('button', { name: 'Draw box' }).click();
  // On frame 96 the card is rotated 90° so its bounding box is ~76x110 centred at (320, 180).
  await drawBoxOnOverlay(page, 278, 120, 362, 240);
  await page.getByRole('button', { name: 'Track position' }).click();

  await expect(page.getByTestId('export-hidden-reason')).toBeVisible({ timeout: 45_000 });
  await expect(page.getByTestId('css-export-code')).toHaveCount(0);
  await expect(page.getByTestId('export-hidden-reason')).toContainText(/rotation|Track scale/i);
  await page.screenshot({ path: 'test-results/bug-unreliable-light.png', fullPage: true });

  // 4) Scaling clip with Track scale OFF -> must also hide code & prompt Track scale.
  await page.getByRole('button', { name: 'Test Lab', exact: true }).click();
  await page.getByRole('button', { name: /^Scale \(0\.5×/i }).click();
  await page.getByRole('button', { name: 'Generate & open in viewer' }).click();
  await expect(page.getByTestId('ground-truth-badge')).toBeVisible({ timeout: 25_000 });
  await expect(page.getByTestId('frame-counter')).toHaveText(/^(\d+) \/ \1$/);
  await expect(page.getByText('Decoding frame…')).toHaveCount(0);
  await page.getByRole('button', { name: 'Draw box' }).click();
  await drawBoxOnOverlay(page, 256, 132, 384, 228);
  await page.getByRole('button', { name: 'Track position' }).click();

  await expect(page.getByTestId('export-hidden-reason')).toBeVisible({ timeout: 45_000 });
  await expect(page.getByTestId('css-export-code')).toHaveCount(0);
  await expect(page.getByTestId('export-hidden-reason')).toContainText(/Track scale/i);

  expect(cspViolations).toEqual([]);
  expect(externalRequests).toEqual([]);
  expect(consoleErrors).toEqual([]);
});
