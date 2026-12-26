import { expect, test, type Page } from '@playwright/test';

interface FitCaseSpec {
  readonly id: string;
  readonly label: RegExp;
  readonly cx: number;
  readonly cy: number;
  readonly w: number;
  readonly h: number;
  readonly expectRec: 'Bezier' | 'Spring';
  readonly isSpring: boolean;
}

const FIT_CASES: readonly FitCaseSpec[] = [
  { id: 'linear', label: /^Linear\b/i, cx: 500, cy: 180, w: 96, h: 68, expectRec: 'Bezier', isSpring: false },
  { id: 'ease', label: /^CSS ease\b/i, cx: 500, cy: 180, w: 96, h: 68, expectRec: 'Bezier', isSpring: false },
  { id: 'ease-in-out', label: /^Ease-in-out\b/i, cx: 500, cy: 180, w: 96, h: 68, expectRec: 'Bezier', isSpring: false },
  { id: 'bezier-overshoot', label: /Custom bezier \(overshoot\)/i, cx: 460, cy: 180, w: 96, h: 68, expectRec: 'Bezier', isSpring: false },
  { id: 'bezier-expo', label: /Custom bezier \(fast out\)/i, cx: 500, cy: 180, w: 96, h: 68, expectRec: 'Bezier', isSpring: false },
  { id: 'spring-bouncy', label: /Spring \(bouncy\)/i, cx: 450, cy: 180, w: 96, h: 68, expectRec: 'Spring', isSpring: true },
  { id: 'spring-critical', label: /Spring \(critical\)/i, cx: 500, cy: 180, w: 96, h: 68, expectRec: 'Spring', isSpring: true },
  { id: 'spring-heavy', label: /Spring \(heavy\)/i, cx: 500, cy: 180, w: 96, h: 68, expectRec: 'Spring', isSpring: true },
  { id: 'fps-30', label: /30 fps recording/i, cx: 500, cy: 180, w: 96, h: 68, expectRec: 'Bezier', isSpring: false },
  { id: 'uneven-timing', label: /Uneven frame timing/i, cx: 500, cy: 180, w: 96, h: 68, expectRec: 'Bezier', isSpring: false },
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
  if (!box) throw new Error('Missing stage overlay SVG.');
  const sx = box.width / videoW;
  const sy = box.height / videoH;
  await page.mouse.move(box.x + x1 * sx, box.y + y1 * sy);
  await page.mouse.down();
  await page.mouse.move(box.x + x2 * sx, box.y + y2 * sy, { steps: 6 });
  await page.mouse.up();
}

test('Milestone 4: curve fitting benchmark, synced graph, ghost box, and CSS export preview', async ({
  page,
}) => {
  test.setTimeout(180_000);
  const consoleErrors: string[] = [];
  const externalRequests: string[] = [];

  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text());
  });
  page.on('pageerror', (err) => consoleErrors.push(err.message));
  page.on('request', (req) => {
    const url = req.url();
    if (url.startsWith('http://') || url.startsWith('https://')) {
      if (new URL(url).origin !== 'http://localhost:4173') externalRequests.push(url);
    }
  });

  await page.goto('./#/test-lab');
  await page.getByRole('button', { name: 'Light', exact: true }).click();

  const rows: string[] = [];
  for (const spec of FIT_CASES) {
    await page.getByRole('button', { name: 'Test Lab', exact: true }).click();
    await page.getByRole('button', { name: spec.label }).click();
    await page.getByRole('button', { name: 'Generate & open in viewer' }).click();
    await expect(page.getByTestId('ground-truth-badge')).toBeVisible({ timeout: 25_000 });
    await expect(page.getByText('Decoding frame…')).toHaveCount(0);

    await page.keyboard.press('End');
    await expect(page.getByTestId('frame-counter')).toHaveText(/^(\d+) \/ \1$/);
    await expect(page.getByText('Decoding…')).toHaveCount(0);

    await page.getByRole('button', { name: 'Draw box' }).click();
    const pad = 4;
    await drawBoxOnOverlay(
      page,
      spec.cx - spec.w / 2 - pad,
      spec.cy - spec.h / 2 - pad,
      spec.cx + spec.w / 2 + pad,
      spec.cy + spec.h / 2 + pad,
    );

    await page.getByRole('button', { name: 'Track position' }).click();
    await expect(page.getByTestId('fit-benchmark-card')).toBeVisible({ timeout: 45_000 });

    const rec = ((await page.getByTestId('fit-recommendation').textContent()) ?? '').replace('Rec: ', '').trim();
    const curveErr = (await page.getByTestId('bench-curve-err').textContent()) ?? '';
    const durErr = (await page.getByTestId('bench-duration-err').textContent()) ?? '';
    const springExtra = spec.isSpring
      ? ` | k=${(await page.getByTestId('bench-k-err').textContent()) ?? '?'} c=${(await page.getByTestId('bench-c-err').textContent()) ?? '?'}`
      : '';
    rows.push(`${spec.id.padEnd(18)} | rec=${rec.padEnd(6)} | curve=${curveErr.padEnd(6)} | dur=${durErr.padEnd(16)}${springExtra}`);

    // Clean curve accuracy check (≤ 2.0%) when evaluating the true curve family.
    const curveVal = Number(curveErr.replace('%', ''));
    expect(curveVal, `${spec.id} curve worst error ${curveErr}`).toBeLessThanOrEqual(2.0);

    if (spec.id === 'spring-bouncy') {
      expect(rec).toBe('Spring');
      // Verify ghost box renders and toggles cleanly.
      await expect(page.locator('rect.ghost-box')).toBeVisible();
      await page.getByLabel('Show fitted ghost box on video').uncheck();
      await expect(page.locator('rect.ghost-box')).toHaveCount(0);
      await page.getByLabel('Show fitted ghost box on video').check();
      await expect(page.locator('rect.ghost-box')).toBeVisible();

      // Verify clicking the curve graph scrubs the video frame!
      const graphSvg = page.getByTestId('curve-graph-svg');
      const graphBox = await graphSvg.boundingBox();
      if (!graphBox) throw new Error('Missing curve graph SVG.');
      await page.mouse.click(graphBox.x + graphBox.width * 0.36, graphBox.y + graphBox.height * 0.5);
      await expect(page.getByText('Decoding…')).toHaveCount(0);
      const scrubbedCounter = (await page.getByTestId('frame-counter').textContent()) ?? '';
      expect(scrubbedCounter).not.toMatch(/^121 \/ 121$/);

      // Verify recording scale 2x halves the exported CSS translate distance (310px -> ~155px).
      await page.getByText('Compare curves & adjust speed/scale').click();
      const css1x = (await page.getByTestId('css-export-code').textContent()) ?? '';
      expect(css1x).toMatch(/translate:\s*3\d\d(\.\d)?px/);
      await page.getByRole('group', { name: 'Recording scale' }).getByRole('button', { name: '2×' }).click();
      const css2x = (await page.getByTestId('css-export-code').textContent()) ?? '';
      expect(css2x).toMatch(/translate:\s*15\d(\.\d)?px/);
      await page.getByRole('group', { name: 'Recording scale' }).getByRole('button', { name: '1×' }).click();

      // Verify Web Animations API live preview actually moves the puck in the browser.
      await page.getByRole('button', { name: 'Replay' }).click();
      const puck = page.getByTestId('css-preview-puck');
      const xBefore = (await puck.boundingBox())!.x;
      await page.waitForTimeout(260);
      const xDuring = (await puck.boundingBox())!.x;
      expect(xDuring).toBeGreaterThan(xBefore + 40);

      // Save light curve, error difference, dark curve, and mobile screenshots.
      await page.screenshot({ path: 'test-results/m4-curve-light.png', fullPage: true });
      await page.getByRole('button', { name: 'Error', exact: true }).click();
      await page.screenshot({ path: 'test-results/m4-error-light.png', fullPage: true });
      await page.getByRole('button', { name: 'Curve', exact: true }).click();
      await page.getByRole('button', { name: 'Dark', exact: true }).click();
      await page.screenshot({ path: 'test-results/m4-curve-dark.png', fullPage: true });

      await page.setViewportSize({ width: 390, height: 844 });
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth,
      );
      expect(overflow).toBe(false);
      await page.screenshot({ path: 'test-results/m4-mobile-dark.png', fullPage: true });
      await page.setViewportSize({ width: 1280, height: 820 });
      await page.getByRole('button', { name: 'Light', exact: true }).click();
    }
  }

  console.log('\n=== Milestone 4 Test Lab Fit Benchmark (real video -> track -> fit) ===');
  for (const row of rows) {
    console.log(row);
  }
  console.log('====================================================================\n');

  expect(externalRequests).toEqual([]);
  expect(consoleErrors).toEqual([]);
});
