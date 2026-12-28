import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, test, type BrowserContext } from '@playwright/test';

const MEDIABUNNY_BUNDLE_PATH = resolve(
  process.cwd(),
  'node_modules/mediabunny/dist/bundles/mediabunny.min.mjs',
);

const UNEVEN_TIMESTAMPS_SEC = [
  0, 0.016, 0.032, 0.088, 0.104, 0.12, 0.195, 0.211, 0.227, 0.243, 0.259, 0.275,
];

// Generates a real WebM video with known uneven timestamps inside a blank
// helper tab so no binary video file ever has to be committed to Git.
async function generateSyntheticVfrWebm(context: BrowserContext): Promise<Buffer> {
  const helperPage = await context.newPage();
  const bundleSource = readFileSync(MEDIABUNNY_BUNDLE_PATH, 'utf8');
  const fixtureOrigin = 'http://127.0.0.1:49999';

  await helperPage.route(`${fixtureOrigin}/**`, async (route) => {
    const url = route.request().url();
    if (url.endsWith('/mb.mjs')) {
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

  await helperPage.goto(`${fixtureOrigin}/index.html`);

  const bytes = await helperPage.evaluate(async (timestamps) => {
    const mod = (await import('/mb.mjs')) as {
      BufferTarget: new () => { buffer: ArrayBuffer | null };
      CanvasSource: new (
        canvas: HTMLCanvasElement,
        config: { codec: string; bitrate: number },
      ) => { add: (timestamp: number, duration: number) => Promise<void> };
      Output: new (config: {
        format: unknown;
        target: unknown;
      }) => {
        addVideoTrack: (source: unknown) => void;
        start: () => Promise<void>;
        finalize: () => Promise<void>;
      };
      WebMOutputFormat: new () => unknown;
    };

    const canvas = document.createElement('canvas');
    canvas.width = 480;
    canvas.height = 270;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Could not create 2D canvas context for synthetic WebM.');
    }

    const target = new mod.BufferTarget();
    const output = new mod.Output({
      format: new mod.WebMOutputFormat(),
      target,
    });
    const videoSource = new mod.CanvasSource(canvas, {
      codec: 'vp8',
      bitrate: 1_200_000,
    });
    output.addVideoTrack(videoSource);
    await output.start();

    for (let i = 0; i < timestamps.length; i += 1) {
      const ts = timestamps[i]!;
      const nextTs = timestamps[i + 1] ?? ts + 0.016;
      const duration = Math.max(0.008, nextTs - ts);
      const t = i / Math.max(1, timestamps.length - 1);
      const eased = 1 - Math.pow(1 - t, 3);
      const boxX = Math.round(48 + eased * 316);

      ctx.fillStyle = '#e7e9ee';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.strokeStyle = '#c8ccd6';
      ctx.lineWidth = 1;
      for (let gx = 40; gx < canvas.width; gx += 40) {
        ctx.beginPath();
        ctx.moveTo(gx, 0);
        ctx.lineTo(gx, canvas.height);
        ctx.stroke();
      }
      ctx.fillStyle = '#1b5a8a';
      ctx.fillRect(boxX, 95, 68, 68);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(boxX + 16, 111, 36, 10);
      ctx.fillStyle = '#181a1f';
      ctx.font = 'bold 14px monospace';
      ctx.fillText(`F${i + 1} · ${(ts * 1000).toFixed(0)} ms`, 16, 26);

      await videoSource.add(ts, duration);
    }

    await output.finalize();
    if (!target.buffer) {
      throw new Error('Synthetic WebM generation produced an empty buffer.');
    }
    return Array.from(new Uint8Array(target.buffer));
  }, UNEVEN_TIMESTAMPS_SEC);

  await helperPage.close();
  return Buffer.from(bytes);
}

test('Milestone 1: Start screen, invalid file guard, and frame-accurate VFR stepping', async ({
  page,
  context,
}) => {
  const consoleErrors: string[] = [];
  const externalRequests: string[] = [];

  page.on('console', (msg) => {
    if (msg.type() === 'error') {
      consoleErrors.push(msg.text());
    }
  });
  page.on('pageerror', (err) => {
    consoleErrors.push(err.message);
  });
  page.on('request', (req) => {
    const url = req.url();
    if (url.startsWith('http://') || url.startsWith('https://')) {
      const origin = new URL(url).origin;
      if (origin !== 'http://localhost:4173') {
        externalRequests.push(url);
      }
    }
  });

  await page.goto('./#/app');
  await expect(page.getByRole('heading', { name: 'Turn any UI animation video into code' })).toBeVisible();

  await page.getByRole('button', { name: 'Light', exact: true }).click();
  await page.screenshot({ path: 'test-results/m1-start-light.png', fullPage: true });

  await page.getByRole('button', { name: 'Dark', exact: true }).click();
  await expect(page.locator('.dropzone')).toHaveCSS('background-color', 'rgb(18, 20, 26)');
  await page.screenshot({ path: 'test-results/m1-start-dark.png', fullPage: true });

  // Verify the interactive 3-chamber HeroWorkbench presets & code tabs update live.
  await page.getByRole('button', { name: 'Smooth ease', exact: true }).click();
  await expect(page.getByTestId('hero-code-preview')).toContainText(
    'cubic-bezier(0.25, 0.1, 0.25, 1)',
  );
  await page.getByRole('tab', { name: 'Motion', exact: true }).click();
  await expect(page.getByTestId('hero-code-preview')).toContainText(
    'ease: [0.25, 0.1, 0.25, 1]',
  );
  await page.getByRole('button', { name: 'Bouncy spring', exact: true }).click();
  await page.getByRole('tab', { name: 'CSS', exact: true }).click();

  // Reject a non-video file with a clear plain-English error.
  const fileInput = page.locator('input[type="file"]');
  await fileInput.setInputFiles({
    name: 'notes.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from('not a video'),
  });
  await expect(page.getByRole('alert')).toContainText('MP4, MOV, or WebM');
  await page.getByRole('button', { name: 'Dismiss' }).click();

  // Generate and load a real WebM clip with uneven timestamps.
  const webmBuffer = await generateSyntheticVfrWebm(context);
  await page.getByRole('button', { name: 'Light', exact: true }).click();
  await fileInput.setInputFiles({
    name: 'vfr-synthetic.webm',
    mimeType: 'video/webm',
    buffer: webmBuffer,
  });

  // Clips now open on the last frame (usually at rest), then press Home to inspect frame 1.
  await expect(page.getByTestId('frame-counter')).toHaveText(
    `${UNEVEN_TIMESTAMPS_SEC.length} / ${UNEVEN_TIMESTAMPS_SEC.length}`,
    { timeout: 15_000 },
  );
  await expect(page.getByTestId('timing-badge')).toHaveText('Variable rate');
  await expect(page.getByText('Decoding frame…')).toHaveCount(0);
  await page.keyboard.press('Home');
  await expect(page.getByTestId('frame-counter')).toHaveText(`1 / ${UNEVEN_TIMESTAMPS_SEC.length}`);
  await expect(page.getByTestId('frame-delta')).toHaveText('first frame');

  // Wait for first frame pixels to render on the canvas.
  const canvas = page.locator('canvas.stage-canvas');
  await expect(page.getByText('Decoding…')).toHaveCount(0);
  const frame0Shot = await canvas.screenshot();
  await page.screenshot({ path: 'test-results/m1-workspace-light.png', fullPage: true });

  // Step forward with keyboard ArrowRight three times onto the first uneven jump (frame 4, Δt = 56 ms).
  await page.keyboard.press('ArrowRight');
  await expect(page.getByTestId('frame-counter')).toHaveText(`2 / ${UNEVEN_TIMESTAMPS_SEC.length}`);
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  await expect(page.getByTestId('frame-counter')).toHaveText(`4 / ${UNEVEN_TIMESTAMPS_SEC.length}`);
  await expect(page.getByTestId('frame-delta')).toHaveAttribute('data-irregular', 'true');
  await expect(page.getByText('Decoding…')).toHaveCount(0);

  const frame3Shot = await canvas.screenshot();
  expect(Buffer.compare(frame0Shot, frame3Shot)).not.toBe(0);

  // Check Dark mode on the workspace and verify mobile layout has zero horizontal overflow.
  await page.getByRole('button', { name: 'Dark', exact: true }).click();
  await page.screenshot({ path: 'test-results/m1-workspace-dark.png', fullPage: true });

  await page.setViewportSize({ width: 390, height: 844 });
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth > window.innerWidth,
  );
  expect(overflow).toBe(false);
  await page.screenshot({ path: 'test-results/m1-workspace-mobile-dark.png', fullPage: true });

  // Confirm hardware-accelerated <video> activates on Play and returns to frame-accurate canvas on Pause/end.
  const thumbCount = await page.locator('.filmstrip-thumb').count();
  expect(thumbCount).toBeGreaterThanOrEqual(3);
  expect(thumbCount).toBeLessThanOrEqual(12);
  await page.getByRole('button', { name: 'Play' }).click();
  await expect(page.getByTestId('playback-video')).toHaveAttribute('data-active', 'true');
  const pauseBtn = page.getByRole('button', { name: 'Pause' });
  if (await pauseBtn.isVisible()) {
    await pauseBtn.click();
  }
  await expect(page.getByTestId('playback-video')).toHaveAttribute('data-active', 'false');

  // Keyboard End / Home stepping and clean return to Start screen.
  await page.setViewportSize({ width: 1280, height: 820 });
  await page.keyboard.press('End');
  await expect(page.getByTestId('frame-counter')).toHaveText(
    `${UNEVEN_TIMESTAMPS_SEC.length} / ${UNEVEN_TIMESTAMPS_SEC.length}`,
  );
  await page.keyboard.press('Home');
  await expect(page.getByTestId('frame-counter')).toHaveText(`1 / ${UNEVEN_TIMESTAMPS_SEC.length}`);

  await page.getByRole('button', { name: 'Open another clip' }).click();
  await expect(page.getByRole('heading', { name: 'Turn any UI animation video into code' })).toBeVisible();

  expect(externalRequests).toEqual([]);
  expect(consoleErrors).toEqual([]);
});
