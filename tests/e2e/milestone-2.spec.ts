import { expect, test } from '@playwright/test';

test('Milestone 2: Try a sample and Test Lab clip generator end to end', async ({ page }) => {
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
  await page.getByRole('button', { name: 'Light', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Try a sample' })).toBeVisible();
  await page.screenshot({ path: 'test-results/m2-start-light.png', fullPage: true });

  // 1. Click "Try a sample" -> encodes real spring-bouncy video & opens Frame Viewer.
  await page.getByRole('button', { name: 'Try a sample' }).click();
  await expect(page.getByTestId('ground-truth-badge')).toBeVisible({ timeout: 25_000 });
  await expect(page.getByTestId('ground-truth-badge')).toContainText('spring · k=300, c=14, m=1');
  await expect(page.getByText('Decoding frame…')).toHaveCount(0);

  // Opens on the last frame where the card rests clearly.
  await expect(page.getByTestId('frame-counter')).toHaveText(/^(\d+) \/ \1$/);
  const viewerCanvas = page.locator('canvas.stage-canvas');
  const lastFrame = await viewerCanvas.screenshot();
  await page.keyboard.press('Shift+ArrowLeft');
  await page.keyboard.press('Shift+ArrowLeft');
  await page.keyboard.press('Shift+ArrowLeft');
  await page.keyboard.press('Shift+ArrowLeft');
  await expect(page.getByText('Decoding…')).toHaveCount(0);
  const earlierFrame = await viewerCanvas.screenshot();
  expect(Buffer.compare(lastFrame, earlierFrame)).not.toBe(0);
  await page.screenshot({ path: 'test-results/m2-sample-viewer-light.png', fullPage: true });

  // 2. Navigate to Test Lab, confirm all 16 cases render, preview spring & uneven cases.
  await page.getByRole('button', { name: 'Test Lab', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Test Lab' })).toBeVisible();
  await expect(page.locator('.lab-case-button')).toHaveCount(16);

  await page.getByRole('button', { name: /Spring \(bouncy\)/i }).click();
  await expect(page.locator('.lab-curve-caption')).toContainText('ζ = 0.40');
  await page.screenshot({ path: 'test-results/m2-test-lab-light.png', fullPage: true });

  await page.getByRole('button', { name: 'Dark', exact: true }).click();
  await expect(page.locator('.lab-detail')).toHaveCSS('background-color', 'rgb(18, 20, 26)');
  await page.screenshot({ path: 'test-results/m2-test-lab-dark.png', fullPage: true });

  // Check mobile Test Lab width has zero horizontal overflow.
  await page.setViewportSize({ width: 390, height: 844 });
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth > window.innerWidth,
  );
  expect(overflow).toBe(false);
  await page.screenshot({ path: 'test-results/m2-test-lab-mobile-dark.png', fullPage: true });

  // Restore desktop and generate uneven-timing clip directly into Frame Viewer.
  await page.setViewportSize({ width: 1280, height: 820 });
  await page.getByRole('button', { name: /Uneven frame timing/i }).click();
  await page.getByRole('button', { name: 'Generate & open in viewer' }).click();

  await expect(page.getByTestId('timing-badge')).toHaveText('Variable rate', { timeout: 25_000 });
  await expect(page.getByTestId('ground-truth-badge')).toBeVisible();

  expect(externalRequests).toEqual([]);
  expect(consoleErrors).toEqual([]);
});
