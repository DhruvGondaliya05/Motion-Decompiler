import { expect, test, type Page } from '@playwright/test';

interface CaseSpec {
  readonly label: RegExp;
  readonly id: string;
  readonly cx: number;
  readonly cy: number;
  readonly w: number;
  readonly h: number;
  readonly isClean: boolean;
}

const POSITION_CASES: readonly CaseSpec[] = [
  { id: 'linear', label: /^Linear\b/i, cx: 500, cy: 180, w: 96, h: 68, isClean: true },
  { id: 'ease', label: /^CSS ease\b/i, cx: 500, cy: 180, w: 96, h: 68, isClean: true },
  { id: 'ease-in-out', label: /^Ease-in-out\b/i, cx: 500, cy: 180, w: 96, h: 68, isClean: true },
  { id: 'bezier-overshoot', label: /Custom bezier \(overshoot\)/i, cx: 460, cy: 180, w: 96, h: 68, isClean: true },
  { id: 'bezier-expo', label: /Custom bezier \(fast out\)/i, cx: 500, cy: 180, w: 96, h: 68, isClean: true },
  { id: 'spring-bouncy', label: /Spring \(bouncy\)/i, cx: 450, cy: 180, w: 96, h: 68, isClean: true },
  { id: 'spring-critical', label: /Spring \(critical\)/i, cx: 500, cy: 180, w: 96, h: 68, isClean: true },
  { id: 'spring-heavy', label: /Spring \(heavy\)/i, cx: 500, cy: 180, w: 96, h: 68, isClean: true },
  { id: 'fps-30', label: /30 fps recording/i, cx: 500, cy: 180, w: 96, h: 68, isClean: true },
  { id: 'uneven-timing', label: /Uneven frame timing/i, cx: 500, cy: 180, w: 96, h: 68, isClean: true },
  { id: 'small-element', label: /Small element/i, cx: 500, cy: 180, w: 24, h: 24, isClean: false },
  { id: 'textured-background', label: /Textured background/i, cx: 500, cy: 180, w: 96, h: 68, isClean: false },
  { id: 'strong-compression', label: /Strong compression/i, cx: 500, cy: 180, w: 96, h: 68, isClean: false },
];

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
  if (!box) {
    throw new Error('Could not find stage overlay SVG bounding box.');
  }
  const sx = box.width / videoW;
  const sy = box.height / videoH;
  await page.mouse.move(box.x + x1 * sx, box.y + y1 * sy);
  await page.mouse.down();
  await page.mouse.move(box.x + x2 * sx, box.y + y2 * sy, { steps: 6 });
  await page.mouse.up();
}

test('Milestone 3: position tracking benchmark, flat-box rejection, and manual correction', async ({
  page,
}) => {
  test.setTimeout(180_000);
  const consoleErrors: string[] = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text());
  });
  page.on('pageerror', (err) => consoleErrors.push(err.message));

  await page.goto('./#/test-lab');
  await page.getByRole('button', { name: 'Light', exact: true }).click();

  // 1. Flat-box rejection test on `linear`.
  await page.getByRole('button', { name: /^Linear\b/i }).click();
  await page.getByRole('button', { name: 'Generate & open in viewer' }).click();
  await expect(page.getByTestId('ground-truth-badge')).toBeVisible({ timeout: 25_000 });
  await expect(page.getByText('Decoding frame…')).toHaveCount(0);

  await page.getByRole('button', { name: 'Draw box' }).click();
  await drawBoxOnOverlay(page, 20, 20, 120, 110);
  await page.getByRole('button', { name: 'Track position' }).click();
  await expect(page.getByRole('alert')).toContainText('flat colour');

  // 2. Real Test Lab benchmark across all 13 fixed-scale position cases.
  const results: string[] = [];
  for (const spec of POSITION_CASES) {
    await page.getByRole('button', { name: 'Test Lab', exact: true }).click();
    await page.getByRole('button', { name: spec.label }).click();
    await page.getByRole('button', { name: 'Generate & open in viewer' }).click();
    await expect(page.getByTestId('ground-truth-badge')).toBeVisible({ timeout: 25_000 });
    await expect(page.getByText('Decoding frame…')).toHaveCount(0);

    // Jump to resting final frame (`End`), wait until Frame N / N is active, then draw box.
    await page.keyboard.press('End');
    await expect(page.getByTestId('frame-counter')).toHaveText(/^(\d+) \/ \1$/);
    await expect(page.getByText('Decoding…')).toHaveCount(0);
    await page.getByRole('button', { name: 'Redraw box' }).or(page.getByRole('button', { name: 'Draw box' })).click();

    const pad = 4;
    await drawBoxOnOverlay(
      page,
      spec.cx - spec.w / 2 - pad,
      spec.cy - spec.h / 2 - pad,
      spec.cx + spec.w / 2 + pad,
      spec.cy + spec.h / 2 + pad,
    );

    await page.getByRole('button', { name: 'Track position' }).click();
    await expect(page.getByTestId('position-error-card')).toBeVisible({ timeout: 45_000 });

    const avgText = (await page.getByTestId('avg-error-px').textContent()) ?? '';
    const worstText = (await page.getByTestId('worst-error-px').textContent()) ?? '';
    const verdict = (await page.getByTestId('position-error-verdict').textContent()) ?? '';
    results.push(`${spec.id.padEnd(20)} | avg=${avgText.padEnd(8)} | worst=${worstText.padEnd(14)} | ${verdict}`);

    if (spec.id === 'spring-bouncy') {
      // Capture crisp tracked workspace screenshots with visible motion trail.
      await page.keyboard.press('Home');
      await page.keyboard.press('Shift+ArrowRight');
      await page.keyboard.press('Shift+ArrowRight');
      await page.keyboard.press('Shift+ArrowRight');
      await page.keyboard.press('Shift+ArrowRight');
      await expect(page.getByText('Decoding…')).toHaveCount(0);
      await page.screenshot({ path: 'test-results/m3-tracked-light.png', fullPage: true });

      await page.getByRole('button', { name: 'Dark', exact: true }).click();
      await page.screenshot({ path: 'test-results/m3-tracked-dark.png', fullPage: true });

      // 3. Test manual correction drag + re-track from frame 41.
      const overlay = page.locator('svg.stage-overlay-svg');
      const rectEl = page.locator('rect.track-box');
      const overlayBounds = await overlay.boundingBox();
      const boxBounds = await rectEl.boundingBox();
      if (!overlayBounds || !boxBounds) {
        throw new Error('Missing overlay or tracked box bounds.');
      }
      await page.mouse.move(boxBounds.x + boxBounds.width / 2, boxBounds.y + boxBounds.height / 2);
      await page.mouse.down();
      await page.mouse.move(
        boxBounds.x + boxBounds.width / 2 + 18,
        boxBounds.y + boxBounds.height / 2 + 10,
        { steps: 5 },
      );
      await page.mouse.up();
      await expect(page.locator('text.track-box-label', { hasText: 'Manual' })).toBeVisible();
      await expect(page.getByRole('button', { name: /Re-track from frame/i })).toBeVisible();
      await page.getByRole('button', { name: /Re-track from frame/i }).click();
      await expect(page.locator('text.track-box-label', { hasText: 'Manual' })).toBeVisible({ timeout: 30_000 });

      await page.setViewportSize({ width: 390, height: 844 });
      await page.screenshot({ path: 'test-results/m3-tracked-mobile-dark.png', fullPage: true });
      await page.setViewportSize({ width: 1280, height: 820 });
      await page.getByRole('button', { name: 'Light', exact: true }).click();
    }

    if (spec.isClean) {
      const worstMatch = worstText.match(/([\d.]+)\s*px/);
      const worstPx = worstMatch ? Number(worstMatch[1]) : 999;
      expect(worstPx, `${spec.id} worst error ${worstText}`).toBeLessThanOrEqual(1.0);
    }
  }

  console.log('\n=== Milestone 3 Test Lab Position Benchmark ===');
  for (const row of results) {
    console.log(row);
  }
  console.log('=============================================\n');

  expect(consoleErrors).toEqual([]);
});
