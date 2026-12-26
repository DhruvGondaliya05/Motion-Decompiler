import { expect, test, type Page } from '@playwright/test';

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

async function openTestCase(page: Page, label: RegExp) {
  await page.getByRole('button', { name: 'Test Lab', exact: true }).click();
  await page.getByRole('button', { name: label }).click();
  await page.getByRole('button', { name: 'Generate & open in viewer' }).click();
  await expect(page.getByTestId('ground-truth-badge')).toBeVisible({ timeout: 25_000 });
  await expect(page.getByText('Decoding frame…')).toHaveCount(0);
}

test('Milestone 5: scale, opacity (with/without empty frame), and combined tracking + fitting', async ({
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

  const reportLines: string[] = [];

  // 1) Scale (0.5x -> 1.0x)
  await openTestCase(page, /^Scale \(0\.5×/i);
  await page.keyboard.press('End');
  await expect(page.getByTestId('frame-counter')).toHaveText(/^(\d+) \/ \1$/);
  await expect(page.getByText('Decoding…')).toHaveCount(0);
  await page.getByText('Optional: fading or resizing?').click();
  await page.getByLabel('Track scale (0.2×–3×)').check();

  await page.getByRole('button', { name: 'Draw box' }).click();
  await drawBoxOnOverlay(page, 320 - 60 - 4, 180 - 44 - 4, 320 + 60 + 4, 180 + 44 + 4);
  await page.getByRole('button', { name: 'Track position' }).click();
  await expect(page.getByTestId('fit-benchmark-card')).toBeVisible({ timeout: 60_000 });

  await expect(page.getByTestId('current-opacity-value')).toHaveText('not measured');
  const scaleAtEnd = (await page.getByTestId('current-scale-value').textContent()) ?? '';
  expect(Number(scaleAtEnd.replace('×', ''))).toBeCloseTo(1.0, 1);

  const scaleCss = (await page.getByTestId('css-export-code').textContent()) ?? '';
  expect(scaleCss).toMatch(/scale:\s*0\.4\d*|scale:\s*0\.5\d*/);

  const scalePosAvg = (await page.getByTestId('avg-error-px').textContent()) ?? '';
  const scalePosWorst = (await page.getByTestId('worst-error-px').textContent()) ?? '';
  const scaleAvgErr = (await page.getByTestId('avg-scale-err').textContent()) ?? '';
  const scaleWorstErr = (await page.getByTestId('worst-scale-err').textContent()) ?? '';
  const scaleCurveErr = (await page.getByTestId('bench-curve-err').textContent()) ?? '';
  const scaleDurErr = (await page.getByTestId('bench-duration-err').textContent()) ?? '';
  reportLines.push(
    `scale    | pos=${scalePosAvg} / ${scalePosWorst} | scaleErr=${scaleAvgErr} / ${scaleWorstErr} | curve=${scaleCurveErr} | dur=${scaleDurErr}`,
  );

  // Check frame 1 reads ~0.5x cleanly.
  await page.keyboard.press('Home');
  await expect(page.getByTestId('frame-counter')).toHaveText(/^1 \//);
  await expect(page.getByText('Decoding…')).toHaveCount(0);
  const scaleAtStart = Number(
    ((await page.getByTestId('current-scale-value').textContent()) ?? '0').replace('×', ''),
  );
  expect(scaleAtStart).toBeGreaterThan(0.42);
  expect(scaleAtStart).toBeLessThan(0.58);

  await page.screenshot({ path: 'test-results/m5-scale-light.png', fullPage: true });

  // 2) Fade (0 -> 1 opacity): first without empty frame, then with empty frame.
  await openTestCase(page, /^Fade \(0 → 1/i);
  await page.keyboard.press('End');
  await expect(page.getByTestId('frame-counter')).toHaveText(/^(\d+) \/ \1$/);
  await expect(page.getByText('Decoding…')).toHaveCount(0);
  await page.getByLabel('Track scale (0.2×–3×)').uncheck();

  await page.getByRole('button', { name: 'Draw box' }).click();
  await drawBoxOnOverlay(page, 320 - 60 - 4, 180 - 44 - 4, 320 + 60 + 4, 180 + 44 + 4);
  await page.getByRole('button', { name: 'Track position' }).click();
  await expect(page.getByTestId('position-error-card')).toBeVisible({ timeout: 45_000 });
  await expect(page.getByTestId('current-opacity-value')).toHaveText('not measured');

  // Now mark Frame 1 as empty background and re-track.
  await page.keyboard.press('Home');
  await expect(page.getByTestId('frame-counter')).toHaveText(/^1 \//);
  await expect(page.getByText('Decoding…')).toHaveCount(0);
  const optDrawer = page.locator('details.drawer', { hasText: 'Optional: fading or resizing?' });
  if ((await optDrawer.getAttribute('open')) === null) {
    await optDrawer.locator('summary').click();
  }
  await page.getByRole('button', { name: 'Mark empty frame' }).click();
  await expect(page.getByRole('button', { name: 'Clear empty frame' })).toBeVisible();

  await page.getByRole('button', { name: 'Track again', exact: true }).click();
  await expect(page.getByTestId('fit-benchmark-card')).toBeVisible({ timeout: 45_000 });

  const opacityAtStart = Number(
    ((await page.getByTestId('current-opacity-value').textContent()) ?? '100').replace('%', ''),
  );
  expect(opacityAtStart).toBeLessThanOrEqual(5);

  await page.keyboard.press('End');
  await expect(page.getByTestId('frame-counter')).toHaveText(/^(\d+) \/ \1$/);
  await expect(page.getByText('Decoding…')).toHaveCount(0);
  const opacityAtEnd = Number(
    ((await page.getByTestId('current-opacity-value').textContent()) ?? '0').replace('%', ''),
  );
  expect(opacityAtEnd).toBeGreaterThanOrEqual(95);

  const fadeCss = (await page.getByTestId('css-export-code').textContent()) ?? '';
  expect(fadeCss).toMatch(/opacity:\s*0(\.\d+)?;/);
  expect(fadeCss).toMatch(/opacity:\s*1(\.0+)?;/);

  const fadeOpAvg = (await page.getByTestId('avg-opacity-err').textContent()) ?? '';
  const fadeOpWorst = (await page.getByTestId('worst-opacity-err').textContent()) ?? '';
  const fadeCurveErr = (await page.getByTestId('bench-curve-err').textContent()) ?? '';
  const fadeDurErr = (await page.getByTestId('bench-duration-err').textContent()) ?? '';
  reportLines.push(
    `fade     | opErr=${fadeOpAvg} / ${fadeOpWorst} | curve=${fadeCurveErr} | dur=${fadeDurErr}`,
  );

  // Move playhead into mid-fade so screenshot shows translucent card + ghost box + curve dots.
  const graphSvg = page.getByTestId('curve-graph-svg');
  await graphSvg.scrollIntoViewIfNeeded();
  const gBox = await graphSvg.boundingBox();
  if (gBox) {
    await graphSvg.click({ position: { x: gBox.width * 0.52, y: gBox.height * 0.5 } });
    await expect(page.getByTestId('frame-counter')).not.toHaveText(/^100 \/ 100$/);
    await expect(page.getByText('Decoding…')).toHaveCount(0);
  }
  await page.screenshot({ path: 'test-results/m5-fade-light.png', fullPage: true });

  // 3) Combined (slide + scale 0.7 -> 1 + fade 0 -> 1)
  await openTestCase(page, /^Combined \(slide \+ scale \+ fade\)/i);
  await page.keyboard.press('Home');
  await expect(page.getByTestId('frame-counter')).toHaveText(/^1 \//);
  await expect(page.getByText('Decoding…')).toHaveCount(0);
  await page.getByText('Optional: fading or resizing?').click();
  await page.getByRole('button', { name: 'Mark empty frame' }).click();

  await page.keyboard.press('End');
  await expect(page.getByTestId('frame-counter')).toHaveText(/^(\d+) \/ \1$/);
  await expect(page.getByText('Decoding…')).toHaveCount(0);
  await page.getByLabel('Track scale (0.2×–3×)').check();
  await page.getByRole('button', { name: 'Draw box' }).click();
  await drawBoxOnOverlay(page, 460 - 56 - 4, 150 - 40 - 4, 460 + 56 + 4, 150 + 40 + 4);
  await page.getByRole('button', { name: 'Track position' }).click();
  await expect(page.getByTestId('fit-benchmark-card')).toBeVisible({ timeout: 60_000 });

  const axisGroup = page.getByRole('group', { name: 'Axis' });
  await expect(axisGroup.getByRole('button', { name: 'X', exact: true })).toBeVisible();
  await expect(axisGroup.getByRole('button', { name: 'Y', exact: true })).toBeVisible();
  await expect(axisGroup.getByRole('button', { name: 'Scale', exact: true })).toBeVisible();
  await expect(axisGroup.getByRole('button', { name: 'Opacity', exact: true })).toBeVisible();

  const combCss = (await page.getByTestId('css-export-code').textContent()) ?? '';
  expect(combCss).toMatch(/translate:/);
  expect(combCss).toMatch(/scale:/);
  expect(combCss).toMatch(/opacity:/);

  const combPosAvg = (await page.getByTestId('avg-error-px').textContent()) ?? '';
  const combPosWorst = (await page.getByTestId('worst-error-px').textContent()) ?? '';
  const combScaleAvg = (await page.getByTestId('avg-scale-err').textContent()) ?? '';
  const combScaleWorst = (await page.getByTestId('worst-scale-err').textContent()) ?? '';
  const combOpAvg = (await page.getByTestId('avg-opacity-err').textContent()) ?? '';
  const combOpWorst = (await page.getByTestId('worst-opacity-err').textContent()) ?? '';
  const combCurveErr = (await page.getByTestId('bench-curve-err').textContent()) ?? '';
  const combDurErr = (await page.getByTestId('bench-duration-err').textContent()) ?? '';
  reportLines.push(
    `combined | pos=${combPosAvg} / ${combPosWorst} | scaleErr=${combScaleAvg} / ${combScaleWorst} | opErr=${combOpAvg} / ${combOpWorst} | curve=${combCurveErr} | dur=${combDurErr}`,
  );

  // Switch to Scale tab & scrub slightly into motion for visually informative screenshots.
  await axisGroup.getByRole('button', { name: 'Scale', exact: true }).click();
  const cGraph = page.getByTestId('curve-graph-svg');
  await cGraph.scrollIntoViewIfNeeded();
  const cBox = await cGraph.boundingBox();
  if (cBox) {
    await cGraph.click({ position: { x: cBox.width * 0.42, y: cBox.height * 0.5 } });
    await expect(page.getByText('Decoding…')).toHaveCount(0);
  }
  await expect(page.locator('rect.ghost-box')).toBeVisible();
  await page.screenshot({ path: 'test-results/m5-combined-light.png', fullPage: true });

  await page.getByRole('button', { name: 'Dark', exact: true }).click();
  await axisGroup.getByRole('button', { name: 'Opacity', exact: true }).click();
  await page.screenshot({ path: 'test-results/m5-combined-dark.png', fullPage: true });

  await page.setViewportSize({ width: 390, height: 844 });
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth > window.innerWidth,
  );
  expect(overflow).toBe(false);
  await page.screenshot({ path: 'test-results/m5-combined-mobile-dark.png', fullPage: true });

  console.log('\n=== Milestone 5 Test Lab Scale/Opacity/Combined Benchmark ===');
  for (const line of reportLines) {
    console.log(line);
  }
  console.log('===========================================================\n');

  expect(externalRequests).toEqual([]);
  expect(consoleErrors).toEqual([]);
});
