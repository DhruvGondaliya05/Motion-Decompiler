import { expect, test } from '@playwright/test';

test('Milestone 7: interactive 8-step How it works page with light, dark, and mobile checks', async ({
  page,
}) => {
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

  await page.goto('./');
  await page.getByRole('button', { name: 'Light', exact: true }).click();
  await page
    .getByRole('navigation', { name: 'Primary navigation' })
    .getByRole('button', { name: 'How it works', exact: true })
    .click();
  await expect(page).toHaveURL(/#\/how-it-works$/);
  await expect(page.getByRole('heading', { name: 'How it works', level: 1 })).toBeVisible();
  await expect(page.locator('.guide-row')).toHaveCount(8);

  // Step 1: uneven vs steady toggle
  await expect(page.getByTestId('guide-step1-readout')).toContainText('uneven jump');
  await page.getByRole('button', { name: 'Steady 60 fps' }).click();
  await expect(page.getByTestId('guide-step1-readout')).toHaveText('Steady spacing');
  await page.getByRole('button', { name: 'Uneven timing' }).click();

  // Step 2: heatmap slider moves peak
  const peakBefore = await page.getByTestId('guide-step2-readout').textContent();
  await page.locator('#guide-match-slider').fill('88');
  const peakAfter = await page.getByTestId('guide-step2-readout').textContent();
  expect(peakAfter).not.toBe(peakBefore);

  // Step 3: sub-pixel shift slider flips estimated offset sign
  await page.locator('#guide-subpixel-slider').fill('-35');
  await expect(page.getByTestId('guide-step3-readout')).toContainText('Est -');

  // Step 4: scale sweep winner updates
  await page.locator('#guide-scale-slider').fill('130');
  await expect(page.getByTestId('guide-step4-readout')).toContainText('winner 1.30×');

  // Step 5: opacity blend slider updates least-squares readout
  await page.locator('#guide-opacity-slider').fill('25');
  await expect(page.getByTestId('guide-step5-readout')).toContainText(/Measured 2[456]%/);

  // Step 6: raw vs normalized toggle
  await expect(page.getByTestId('guide-step6-readout')).toContainText('Normalized 0 → 1');
  await page.getByRole('button', { name: 'Raw values' }).click();
  await expect(page.getByTestId('guide-step6-readout')).toContainText('px');

  // Step 7: spring damping slider + bezier handle toggle
  await page.locator('#guide-c-slider').fill('34');
  await expect(page.getByTestId('guide-step7-readout')).toContainText('c=34');
  await page.getByRole('button', { name: 'Bezier', exact: true }).click();
  const handle1 = page.getByTestId('guide-bezier-handle-1');
  await expect(handle1).toBeVisible();
  const hb = await handle1.boundingBox();
  if (hb) {
    await page.mouse.move(hb.x + hb.width / 2, hb.y + hb.height / 2);
    await page.mouse.down();
    await page.mouse.move(hb.x + hb.width / 2 - 22, hb.y + hb.height / 2 + 18, { steps: 4 });
    await page.mouse.up();
  }
  await expect(page.getByTestId('guide-step7-readout')).toContainText('cubic-bezier(');
  await page.getByRole('button', { name: 'Spring', exact: true }).click();

  // Step 8: Curve vs Error view toggle
  await expect(page.getByTestId('guide-step8-readout')).toContainText('Avg');
  await page.getByRole('button', { name: 'Curve', exact: true }).click();
  await page.getByRole('button', { name: 'Error', exact: true }).click();

  await page.screenshot({ path: 'test-results/m7-how-it-works-light.png', fullPage: true });

  await page.getByRole('button', { name: 'Dark', exact: true }).click();
  await page.screenshot({ path: 'test-results/m7-how-it-works-dark.png', fullPage: true });

  await page.setViewportSize({ width: 390, height: 844 });
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth > window.innerWidth,
  );
  expect(overflow).toBe(false);
  await page.screenshot({ path: 'test-results/m7-how-it-works-mobile-dark.png', fullPage: true });

  expect(cspViolations).toEqual([]);
  expect(externalRequests).toEqual([]);
  expect(consoleErrors).toEqual([]);
});
