import { evaluateSpring } from '../lab/curves';
import { formatCssLinearEasing, simplifyToLinearStops } from './rdp';
import type {
  AxisFitResult,
  CssExportResult,
  CssExportSettings,
  FitChoice,
  MotionFitResult,
} from './types';

function round(value: number, decimals: number): string {
  const rounded = Number(value.toFixed(decimals));
  return Object.is(rounded, -0) ? '0' : String(rounded);
}

function resolveCssTiming(
  axisFit: AxisFitResult,
  choice: FitChoice,
  slowMoFactor: number,
): { durationSec: number; easing: string; comment: string } {
  if (choice === 'bezier') {
    const b = axisFit.bezier;
    const durationSec = b.durationSec / slowMoFactor;
    const easing = `cubic-bezier(${round(b.x1, 3)}, ${round(b.y1, 3)}, ${round(b.x2, 3)}, ${round(b.y2, 3)})`;
    return {
      durationSec,
      easing,
      comment: `/* cubic-bezier · t0 ${round(b.t0Sec, 3)}s · avg err ${round(b.avgErrorPct, 2)}% */`,
    };
  }

  if (choice === 'spring') {
    const s = axisFit.spring;
    const durationSec = s.settleDurationSec / slowMoFactor;
    const samples: { u: number; p: number }[] = [];
    const steps = 90;
    for (let i = 0; i <= steps; i += 1) {
      const u = i / steps;
      samples.push({
        u,
        p: evaluateSpring(u * s.settleDurationSec, s.stiffness, s.damping, 1, 0),
      });
    }
    const stops = simplifyToLinearStops(samples, 0.004);
    return {
      durationSec,
      easing: formatCssLinearEasing(stops),
      comment: `/* spring(stiffness: ${round(s.stiffness, 1)}, damping: ${round(s.damping, 1)}, mass: 1) · settle ${round(durationSec * 1000, 0)}ms */`,
    };
  }

  const l = axisFit.linear;
  const durationSec = l.durationSec / slowMoFactor;
  return {
    durationSec,
    easing: l.cssEasing,
    comment: `/* linear() simplified with Ramer-Douglas-Peucker · avg err ${round(l.avgErrorPct, 2)}% */`,
  };
}

export function buildCssExport(
  motion: MotionFitResult,
  selectedChoice: FitChoice,
  settings: CssExportSettings,
): CssExportResult {
  const scale = settings.recordingScale;
  const slowMo = settings.slowMoFactor;

  if (motion.mode === 'none' || !motion.primary) {
    return {
      code: '/* No measurable motion detected yet. */',
      preview: {
        label: 'No motion',
        distanceXCssPx: 0,
        distanceYCssPx: 0,
        durationMs: 300,
        easing: 'linear',
      },
    };
  }

  if (motion.mode === 'separate-xy' && motion.xAxis && motion.yAxis) {
    const dx = motion.xAxis.prepared.distancePx / scale;
    const dy = motion.yAxis.prepared.distancePx / scale;
    const tx = resolveCssTiming(motion.xAxis, motion.xAxis.recommendation, slowMo);
    const ty = resolveCssTiming(motion.yAxis, motion.yAxis.recommendation, slowMo);
    const code = [
      `/* X and Y use different curves -> two nested wrappers (scale ${scale}x, slow-mo ${slowMo}x) */`,
      tx.comment,
      `.motion-x {`,
      `  animation: move-x ${round(tx.durationSec * 1000, 0)}ms ${tx.easing} forwards;`,
      `}`,
      `@keyframes move-x {`,
      `  from { translate: 0px 0; }`,
      `  to { translate: ${round(dx, 1)}px 0; }`,
      `}`,
      ``,
      ty.comment,
      `.motion-y {`,
      `  animation: move-y ${round(ty.durationSec * 1000, 0)}ms ${ty.easing} forwards;`,
      `}`,
      `@keyframes move-y {`,
      `  from { translate: 0 0px; }`,
      `  to { translate: 0 ${round(dy, 1)}px; }`,
      `}`,
    ].join('\n');

    return {
      code,
      preview: {
        label: 'Separate X/Y (preview shows X axis)',
        distanceXCssPx: dx,
        distanceYCssPx: 0,
        durationMs: Math.round(tx.durationSec * 1000),
        easing: tx.easing,
      },
    };
  }

  const dx = (motion.xAxis?.prepared.distancePx ?? 0) / scale;
  const dy = (motion.yAxis?.prepared.distancePx ?? 0) / scale;
  const timing = resolveCssTiming(motion.primary, selectedChoice, slowMo);

  const code = [
    timing.comment,
    `/* Recording scale: ${scale}x · Slow-motion factor: ${slowMo}x */`,
    `.motion-element {`,
    `  animation: decompiled-move ${round(timing.durationSec * 1000, 0)}ms ${timing.easing} forwards;`,
    `}`,
    ``,
    `@keyframes decompiled-move {`,
    `  from {`,
    `    translate: 0px 0px;`,
    `  }`,
    `  to {`,
    `    translate: ${round(dx, 1)}px ${round(dy, 1)}px;`,
    `  }`,
    `}`,
  ].join('\n');

  return {
    code,
    preview: {
      label: selectedChoice === 'bezier' ? 'cubic-bezier' : selectedChoice === 'spring' ? 'spring (CSS linear())' : 'CSS linear()',
      distanceXCssPx: dx,
      distanceYCssPx: dy,
      durationMs: Math.max(50, Math.round(timing.durationSec * 1000)),
      easing: timing.easing,
    },
  };
}
