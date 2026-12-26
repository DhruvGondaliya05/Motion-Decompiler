import { readFile } from 'node:fs/promises';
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

test('Milestone 6: GSAP, Motion (motion/react), and deterministic JSON exports with live previews', async ({
  page,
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

  await page.goto('./#/test-lab');
  await page.getByRole('button', { name: 'Light', exact: true }).click();

  // 1) Spring bouncy: verify GSAP, Motion (with slow-mo spring physics scaling), and JSON download.
  await openTestCase(page, /Spring \(bouncy\)/i);
  await page.keyboard.press('End');
  await expect(page.getByTestId('frame-counter')).toHaveText(/^(\d+) \/ \1$/);
  await expect(page.getByText('Decoding…')).toHaveCount(0);
  await page.getByRole('button', { name: 'Draw box' }).click();
  await drawBoxOnOverlay(page, 450 - 48 - 4, 180 - 34 - 4, 450 + 48 + 4, 180 + 34 + 4);
  await page.getByRole('button', { name: 'Track position' }).click();
  await expect(page.getByTestId('fit-benchmark-card')).toBeVisible({ timeout: 45_000 });

  // GSAP tab
  const exportTabs = page.getByRole('tablist', { name: 'Export format' });
  await exportTabs.getByRole('tab', { name: 'GSAP' }).click();
  const gsapCode1x = page.getByTestId('gsap-export-code');
  await expect(gsapCode1x).toContainText('gsap.registerPlugin(CustomEase)');
  await expect(gsapCode1x).toContainText('CustomEase.create("decompiledEase", "M0,0 L');
  await expect(gsapCode1x).toContainText('gsap.fromTo(');
  await expect(gsapCode1x).toContainText('x: 310');

  const gsapPuck = page.getByTestId('gsap-preview-puck');
  await expect(gsapPuck).toBeVisible({ timeout: 10_000 });
  await gsapPuck.scrollIntoViewIfNeeded();
  await page.getByRole('button', { name: 'Replay' }).click();
  await page.waitForTimeout(30);
  const gsapXStart = (await gsapPuck.boundingBox())!.x;
  await page.waitForTimeout(260);
  const gsapXMid = (await gsapPuck.boundingBox())!.x;
  expect(gsapXMid).toBeGreaterThan(gsapXStart + 35);

  // Verify recording scale 2x halves GSAP distance.
  await page.getByText('Compare curves & adjust speed/scale').click();
  await page.getByRole('group', { name: 'Recording scale' }).getByRole('button', { name: '2×' }).click();
  await expect(gsapCode1x).toContainText(/x:\s*15\d(\.\d)?,/);
  await page.getByRole('group', { name: 'Recording scale' }).getByRole('button', { name: '1×' }).click();

  await page.waitForTimeout(550);
  await page.screenshot({ path: 'test-results/m6-gsap-light.png', fullPage: true });

  // Motion tab (spring)
  await exportTabs.getByRole('tab', { name: 'Motion' }).click();
  const motionCode = page.getByTestId('motion-export-code');
  await expect(motionCode).toContainText('import { motion } from "motion/react";');
  await expect(motionCode).toContainText('type: "spring"');
  await expect(motionCode).toContainText('mass: 1');

  const motionText1x = (await motionCode.textContent()) ?? '';
  const k1Match = /stiffness:\s*([0-9.]+)/.exec(motionText1x);
  const c1Match = /damping:\s*([0-9.]+)/.exec(motionText1x);
  expect(k1Match).not.toBeNull();
  expect(c1Match).not.toBeNull();
  const k1 = Number(k1Match![1]);
  const c1 = Number(c1Match![1]);

  // Verify slow-motion 2x scales stiffness x4 and damping x2!
  await page.getByRole('group', { name: 'Slow-motion factor' }).getByRole('button', { name: '2×' }).click();
  const motionText2x = (await motionCode.textContent()) ?? '';
  const k2 = Number(/stiffness:\s*([0-9.]+)/.exec(motionText2x)![1]);
  const c2 = Number(/damping:\s*([0-9.]+)/.exec(motionText2x)![1]);
  expect(k2).toBeCloseTo(k1 * 4, 0);
  expect(c2).toBeCloseTo(c1 * 2, 0);
  await page.getByRole('group', { name: 'Slow-motion factor' }).getByRole('button', { name: '1×' }).click();

  const motionPuck = page.getByTestId('motion-preview-puck');
  await expect(motionPuck).toBeVisible({ timeout: 10_000 });
  await motionPuck.scrollIntoViewIfNeeded();
  await page.getByRole('button', { name: 'Replay' }).click();
  await page.waitForTimeout(30);
  const motionXStart = (await motionPuck.boundingBox())!.x;
  await page.waitForTimeout(260);
  const motionXMid = (await motionPuck.boundingBox())!.x;
  expect(motionXMid).toBeGreaterThan(motionXStart + 35);

  await page.getByRole('button', { name: 'Dark', exact: true }).click();
  await page.waitForTimeout(550);
  await page.screenshot({ path: 'test-results/m6-motion-dark.png', fullPage: true });
  await page.getByRole('button', { name: 'Light', exact: true }).click();

  // JSON tab + Download JSON verification
  await exportTabs.getByRole('tab', { name: 'JSON' }).click();
  const jsonCode = page.getByTestId('json-export-code');
  await expect(jsonCode).toContainText('"schemaVersion": 1');
  await expect(jsonCode).toContainText('"opacity": null');

  const downloadPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download JSON' }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toBe('spring-bouncy-motion.json');
  const dlPath = await download.path();
  expect(dlPath).not.toBeNull();
  const parsedJson = JSON.parse(await readFile(dlPath!, 'utf8')) as {
    schemaVersion: number;
    measurements: { opacity: number | null; timestampSec: number }[];
    fit: { mode: string };
    error: { vsGroundTruth: { position: { passedTarget: boolean } } };
  };
  expect(parsedJson.schemaVersion).toBe(1);
  expect(parsedJson.measurements.length).toBeGreaterThan(50);
  expect(parsedJson.measurements.every((m) => m.opacity === null)).toBe(true);
  expect(parsedJson.error.vsGroundTruth.position.passedTarget).toBe(true);

  await page.screenshot({ path: 'test-results/m6-json-light.png', fullPage: true });

  // 2) Combined (slide + scale + fade): verify bezier Motion & GSAP export all 4 properties + mobile check.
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

  await exportTabs.getByRole('tab', { name: 'GSAP' }).click();
  await expect(page.getByTestId('gsap-export-code')).toContainText('CustomEase.create("decompiledEase", "M0,0 C');
  await expect(page.getByTestId('gsap-export-code')).toContainText('scale:');
  await expect(page.getByTestId('gsap-export-code')).toContainText('opacity:');

  await exportTabs.getByRole('tab', { name: 'Motion' }).click();
  await expect(page.getByTestId('motion-export-code')).toContainText('ease: [');
  await expect(page.getByTestId('motion-export-code')).toContainText('scale:');
  await expect(page.getByTestId('motion-export-code')).toContainText('opacity:');
  await page.waitForTimeout(750);
  await page.screenshot({ path: 'test-results/m6-motion-combined-light.png', fullPage: true });

  await page.getByRole('button', { name: 'Dark', exact: true }).click();
  await page.setViewportSize({ width: 390, height: 844 });
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth > window.innerWidth,
  );
  expect(overflow).toBe(false);
  await page.screenshot({ path: 'test-results/m6-mobile-dark.png', fullPage: true });

  expect(cspViolations).toEqual([]);
  expect(externalRequests).toEqual([]);
  expect(consoleErrors).toEqual([]);
});
