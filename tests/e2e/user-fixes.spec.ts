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
  videoW: number,
  videoH: number,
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
  kind: 'exit' | 'fade-scale',
): Promise<Buffer> {
  const helper = await context.newPage();
  const bundleSource = readFileSync(MEDIABUNNY_BUNDLE_PATH, 'utf8');
  const origin = kind === 'exit' ? 'http://127.0.0.1:49994' : 'http://127.0.0.1:49993';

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

    const cubic = (u: number, x1: number, y1: number, x2: number, y2: number) => {
      if (u <= 0) return 0;
      if (u >= 1) return 1;
      const bx = (t: number) => 3 * (1 - t) ** 2 * t * x1 + 3 * (1 - t) * t ** 2 * x2 + t ** 3;
      const by = (t: number) => 3 * (1 - t) ** 2 * t * y1 + 3 * (1 - t) * t ** 2 * y2 + t ** 3;
      let lo = 0;
      let hi = 1;
      for (let i = 0; i < 18; i += 1) {
        const mid = (lo + hi) / 2;
        if (bx(mid) < u) lo = mid;
        else hi = mid;
      }
      return by((lo + hi) / 2);
    };

    const canvas = document.createElement('canvas');
    canvas.width = 640;
    canvas.height = mode === 'exit' ? 360 : 480;
    const ctx = canvas.getContext('2d')!;

    const drawCard = (cx: number, cy: number, scale: number, alpha: number) => {
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.translate(cx, cy);
      ctx.scale(scale, scale);
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.roundRect(-110, -65, 220, 130, 12);
      ctx.fill();
      ctx.fillStyle = '#1f2937';
      ctx.fillRect(-86, -38, 122, 16);
      ctx.fillStyle = '#9ca3af';
      ctx.fillRect(-86, -12, 152, 8);
      ctx.fillStyle = '#d9480f';
      ctx.beginPath();
      ctx.arc(68, -28, 14, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#2563eb';
      ctx.beginPath();
      ctx.roundRect(-86, 20, 76, 24, 6);
      ctx.fill();
      ctx.restore();
    };

    const target = new mod.BufferTarget();
    const output = new mod.Output({ format: new mod.WebMOutputFormat(), target });
    const source = new mod.CanvasSource(canvas, { codec: 'vp8', bitrate: 2_400_000 });
    output.addVideoTrack(source);
    await output.start();

    const fps = 60;
    const totalFrames = 96;
    for (let i = 0; i < totalFrames; i += 1) {
      const t = i / fps;
      if (mode === 'exit') {
        ctx.fillStyle = '#eaecf0';
        ctx.fillRect(0, 0, 640, 360);
        const u = Math.max(0, Math.min(1, (t - 0.4) / 0.5));
        const p = cubic(u, 0.42, 0, 1, 1);
        drawCard(320 + p * 520, 180, 1, 1);
      } else {
        ctx.fillStyle = '#454850';
        ctx.fillRect(0, 0, 640, 480);
        const u = Math.max(0, Math.min(1, (t - 0.4) / 0.3));
        const p = cubic(u, 0, 0, 0.58, 1);
        const alpha = p;
        const scale = 0.8 + 0.2 * p;
        if (alpha > 0.001) {
          drawCard(320, 240, scale, alpha);
        }
      }
      await source.add(t, 1 / fps);
    }

    await output.finalize();
    if (!target.buffer) throw new Error('Empty buffer.');
    return Array.from(new Uint8Array(target.buffer));
  }, kind);

  await helper.close();
  return Buffer.from(bytes);
}

test('User-test fixes: partial exit warning, invisible empty-frame hint, fade-scale accuracy, and offset-invariant scoring', async ({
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

  // 1. Exit-off-screen clip: must warn end isn't visible and mark code as PARTIAL across formats.
  const exitWebm = await generateSyntheticClip(context, 'exit');
  await page.goto('./#/app');
  await page.getByRole('button', { name: 'Light', exact: true }).click();
  await page.locator('input[type="file"]').setInputFiles({
    name: 'synthetic-exit.webm',
    mimeType: 'video/webm',
    buffer: exitWebm,
  });
  await expect(page.getByTestId('frame-counter')).toHaveText('96 / 96', { timeout: 20_000 });
  await page.keyboard.press('Home');
  await expect(page.getByTestId('frame-counter')).toHaveText('1 / 96');
  await expect(page.getByText('Decoding…')).toHaveCount(0);

  await page.getByRole('button', { name: 'Draw box' }).click();
  await drawBoxOnOverlay(page, 208, 113, 432, 247, 640, 360);
  await page.getByRole('button', { name: 'Track position' }).click();

  await expect(page.getByTestId('partial-motion-warning')).toBeVisible({ timeout: 45_000 });
  await expect(page.getByTestId('partial-export-badge')).toHaveText('Partial');
  await expect(page.getByText('Partial CSS snippet')).toBeVisible();
  await expect(page.getByTestId('css-export-code')).toContainText('PARTIAL ESTIMATE');

  await page.getByRole('tab', { name: 'GSAP' }).click();
  await expect(page.getByTestId('gsap-export-code')).toContainText('PARTIAL ESTIMATE');
  await page.getByRole('tab', { name: 'Motion' }).click();
  await expect(page.getByTestId('motion-export-code')).toContainText('PARTIAL ESTIMATE');
  await page.getByRole('tab', { name: 'JSON' }).click();
  const exitJson = JSON.parse((await page.getByTestId('json-export-code').textContent()) ?? '{}') as {
    fit: { isPartial: boolean; endNotVisible: boolean };
  };
  expect(exitJson.fit.isPartial).toBe(true);
  expect(exitJson.fit.endNotVisible).toBe(true);

  await page.getByRole('tab', { name: 'CSS' }).click();
  await page.screenshot({ path: 'test-results/fix-exit-light.png', fullPage: true });

  // 2. Fade + scale clip: first without empty frame -> suggests empty frame; 1-click retrack -> ~0.8 -> 1.0, ~300ms.
  const fadeScaleWebm = await generateSyntheticClip(context, 'fade-scale');
  await page.getByRole('button', { name: 'Open another clip' }).click();
  await page.locator('input[type="file"]').setInputFiles({
    name: 'synthetic-fade-scale.webm',
    mimeType: 'video/webm',
    buffer: fadeScaleWebm,
  });
  await expect(page.getByTestId('frame-counter')).toHaveText('96 / 96', { timeout: 20_000 });
  await expect(page.getByText('Decoding frame…')).toHaveCount(0);

  await page.getByRole('button', { name: 'Draw box' }).click();
  await drawBoxOnOverlay(page, 208, 173, 432, 307, 640, 480);
  await page.getByRole('button', { name: 'Track position' }).click();

  await expect(page.getByTestId('empty-frame-suggestion')).toBeVisible({ timeout: 45_000 });
  await page.screenshot({ path: 'test-results/fix-invisible-hint-light.png', fullPage: true });

  await page.locator('summary', { hasText: 'Optional: fading or resizing?' }).click();
  await page.getByLabel('Track scale (0.2×–3×)').check();
  await page.getByRole('button', { name: /Mark frame 1 as empty & track again/i }).click();
  await expect(page.getByTestId('empty-frame-suggestion')).toHaveCount(0, { timeout: 60_000 });
  await expect(page.getByTestId('css-export-code')).toBeVisible({ timeout: 60_000 });

  await page.getByRole('tab', { name: 'JSON' }).click();
  const fsJson = JSON.parse((await page.getByTestId('json-export-code').textContent()) ?? '{}') as {
    fit: {
      axes: {
        scale: { startValue: number; endValue: number; bezier: { durationSec: number } };
        opacity: { startValue: number; endValue: number; bezier: { durationSec: number } };
      };
    };
  };
  expect(fsJson.fit.axes.scale.endValue).toBeGreaterThanOrEqual(0.995);
  expect(fsJson.fit.axes.scale.startValue).toBeCloseTo(0.8, 1);
  expect(Math.abs(fsJson.fit.axes.opacity.bezier.durationSec * 1000 - 300)).toBeLessThanOrEqual(17);

  await page.getByRole('tab', { name: 'CSS' }).click();
  const fsCss = (await page.getByTestId('css-export-code').textContent()) ?? '';
  const fsDurMatch = /animation:\s*decompiled-move\s+(\d+)ms/.exec(fsCss);
  expect(fsDurMatch).not.toBeNull();
  expect(Math.abs(Number(fsDurMatch![1]) - 300)).toBeLessThanOrEqual(17);
  await page.screenshot({ path: 'test-results/fix-fade-scale-light.png', fullPage: true });

  // 3. Practice scoring compares movement, not box-draw offset (+14, -9 px off-center box still passes ≤ 1 px).
  await page.getByRole('button', { name: 'Test Lab', exact: true }).click();
  await page.getByRole('button', { name: /^Linear\b/i }).click();
  await page.getByRole('button', { name: 'Generate & open in viewer' }).click();
  await expect(page.getByTestId('ground-truth-badge')).toBeVisible({ timeout: 25_000 });
  await expect(page.getByTestId('frame-counter')).toHaveText(/^(\d+) \/ \1$/);
  await expect(page.getByText('Decoding frame…')).toHaveCount(0);

  await page.getByRole('button', { name: 'Draw box' }).click();
  // Intentionally draw an asymmetric off-center box around the card at (500, 180) sized 96x68.
  await drawBoxOnOverlay(page, 444, 134, 576, 212, 640, 360);
  await page.getByRole('button', { name: 'Track position' }).click();
  await expect(page.getByTestId('position-error-card')).toBeVisible({ timeout: 45_000 });
  await expect(page.getByTestId('position-error-verdict')).toContainText('PASS (≤ 1 px)');

  expect(cspViolations).toEqual([]);
  expect(externalRequests).toEqual([]);
  expect(consoleErrors).toEqual([]);
});
