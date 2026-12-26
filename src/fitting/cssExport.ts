import { evaluateSpring } from '../lab/curves';
import { formatCssLinearEasing, simplifyToLinearStops } from './rdp';
import type {
  AxisFitResult,
  CssExportResult,
  CssExportSettings,
  CssPreviewKeyframe,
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

  if (motion.mode === 'unreliable') {
    return {
      code: `/* ${motion.unreliableReason ?? 'Tracking was too unreliable to export code.'} */`,
      preview: {
        label: 'No reliable export',
        distanceXCssPx: 0,
        distanceYCssPx: 0,
        scaleFrom: 1,
        scaleTo: 1,
        opacityFrom: 1,
        opacityTo: 1,
        durationMs: 300,
        easing: 'linear',
      },
    };
  }

  if (motion.mode === 'none' || !motion.primary) {
    return {
      code: '/* No measurable motion detected yet. */',
      preview: {
        label: 'No motion',
        distanceXCssPx: 0,
        distanceYCssPx: 0,
        scaleFrom: 1,
        scaleTo: 1,
        opacityFrom: 1,
        opacityTo: 1,
        durationMs: 300,
        easing: 'linear',
      },
    };
  }

  if (motion.mode === 'round-trip' && motion.primary.roundTrip) {
    const rt = motion.primary.roundTrip;
    const outTiming = resolveCssTiming(rt.outbound, selectedChoice, slowMo);
    const retTiming = resolveCssTiming(rt.returnLeg, selectedChoice, slowMo);
    const holdSec = rt.holdDurationSec / slowMo;
    const totalSec = Math.max(0.05, outTiming.durationSec + holdSec + retTiming.durationSec);
    const outPct = Number(((outTiming.durationSec / totalSec) * 100).toFixed(1));
    const retStartPct = Number((((outTiming.durationSec + holdSec) / totalSec) * 100).toFixed(1));

    const dxPeak = (motion.xAxis?.roundTrip?.outbound.prepared.distancePx ?? 0) / scale;
    const dyPeak = (motion.yAxis?.roundTrip?.outbound.prepared.distancePx ?? 0) / scale;
    const dxEnd = motion.xAxis?.roundTrip
      ? (motion.xAxis.roundTrip.returnLeg.prepared.endValue -
          motion.xAxis.roundTrip.outbound.prepared.startValue) /
        scale
      : 0;
    const dyEnd = motion.yAxis?.roundTrip
      ? (motion.yAxis.roundTrip.returnLeg.prepared.endValue -
          motion.yAxis.roundTrip.outbound.prepared.startValue) /
        scale
      : 0;
    const sStart = motion.scaleAxis?.roundTrip?.outbound.prepared.startValue ?? 1;
    const sPeak = motion.scaleAxis?.roundTrip?.outbound.prepared.endValue ?? 1;
    const sEnd = motion.scaleAxis?.roundTrip?.returnLeg.prepared.endValue ?? sStart;
    const oStart = motion.opacityAxis?.roundTrip
      ? Math.max(0, Math.min(1, motion.opacityAxis.roundTrip.outbound.prepared.startValue))
      : 1;
    const oPeak = motion.opacityAxis?.roundTrip
      ? Math.max(0, Math.min(1, motion.opacityAxis.roundTrip.outbound.prepared.endValue))
      : 1;
    const oEnd = motion.opacityAxis?.roundTrip
      ? Math.max(0, Math.min(1, motion.opacityAxis.roundTrip.returnLeg.prepared.endValue))
      : oStart;

    const propsAt = (dx: number, dy: number, s: number, o: number, easing?: string): string[] => {
      const lines: string[] = [];
      if (motion.xAxis || motion.yAxis) {
        lines.push(`    translate: ${round(dx, 1)}px ${round(dy, 1)}px;`);
      }
      if (motion.scaleAxis) lines.push(`    scale: ${round(s, 3)};`);
      if (motion.opacityAxis) lines.push(`    opacity: ${round(o, 3)};`);
      if (easing) lines.push(`    animation-timing-function: ${easing};`);
      return lines;
    };

    const previewTx = (dx: number) => (dx === 0 ? 0 : Math.max(-150, Math.min(150, (dx / Math.max(1, Math.abs(dxPeak))) * 150)));
    const previewTy = (dy: number) =>
      motion.xAxis ? 0 : dy === 0 ? 0 : Math.max(-12, Math.min(12, (dy / Math.max(1, Math.abs(dyPeak))) * 12));

    const blocks: string[] = [
      `  0% {`,
      ...propsAt(0, 0, sStart, oStart, outTiming.easing),
      `  }`,
    ];
    const previewKeyframes: CssPreviewKeyframe[] = [
      {
        offset: 0,
        translate: '0px 0px',
        scale: round(sStart, 3),
        opacity: oStart,
        easing: outTiming.easing,
      },
    ];

    if (holdSec > 0.025 && retStartPct > outPct + 0.5) {
      blocks.push(
        `  ${outPct}% {`,
        ...propsAt(dxPeak, dyPeak, sPeak, oPeak, 'linear'),
        `  }`,
        `  ${retStartPct}% {`,
        ...propsAt(dxPeak, dyPeak, sPeak, oPeak, retTiming.easing),
        `  }`,
      );
      previewKeyframes.push(
        {
          offset: outPct / 100,
          translate: `${round(previewTx(dxPeak), 1)}px ${round(previewTy(dyPeak), 1)}px`,
          scale: round(sPeak, 3),
          opacity: oPeak,
          easing: 'linear',
        },
        {
          offset: retStartPct / 100,
          translate: `${round(previewTx(dxPeak), 1)}px ${round(previewTy(dyPeak), 1)}px`,
          scale: round(sPeak, 3),
          opacity: oPeak,
          easing: retTiming.easing,
        },
      );
    } else {
      blocks.push(
        `  ${outPct}% {`,
        ...propsAt(dxPeak, dyPeak, sPeak, oPeak, retTiming.easing),
        `  }`,
      );
      previewKeyframes.push({
        offset: outPct / 100,
        translate: `${round(previewTx(dxPeak), 1)}px ${round(previewTy(dyPeak), 1)}px`,
        scale: round(sPeak, 3),
        opacity: oPeak,
        easing: retTiming.easing,
      });
    }

    blocks.push(`  100% {`, ...propsAt(dxEnd, dyEnd, sEnd, oEnd), `  }`);
    previewKeyframes.push({
      offset: 1,
      translate: `${round(previewTx(dxEnd), 1)}px ${round(previewTy(dyEnd), 1)}px`,
      scale: round(sEnd, 3),
      opacity: oEnd,
    });

    const code = [
      `/* Round-trip motion (A -> B -> A) split at turning frame ${rt.turningFrameIndex + 1} */`,
      `/* Outbound: ${round(outTiming.durationSec * 1000, 0)}ms · Hold: ${round(holdSec * 1000, 0)}ms · Return: ${round(retTiming.durationSec * 1000, 0)}ms */`,
      `/* Recording scale: ${scale}x · Slow-motion factor: ${slowMo}x */`,
      `.motion-element {`,
      `  animation: decompiled-roundtrip ${round(totalSec * 1000, 0)}ms linear forwards;`,
      `}`,
      ``,
      `@keyframes decompiled-roundtrip {`,
      ...blocks,
      `}`,
    ].join('\n');

    return {
      code,
      preview: {
        label: `Round-trip (${selectedChoice})`,
        distanceXCssPx: dxPeak,
        distanceYCssPx: dyPeak,
        scaleFrom: sStart,
        scaleTo: sPeak,
        opacityFrom: oStart,
        opacityTo: oPeak,
        durationMs: Math.max(80, Math.round(totalSec * 1000)),
        easing: 'linear',
        keyframes: previewKeyframes,
      },
    };
  }

  const scaleFrom = motion.scaleAxis ? motion.scaleAxis.prepared.startValue : 1;
  const scaleTo = motion.scaleAxis ? motion.scaleAxis.prepared.endValue : 1;
  const opacityFrom = motion.opacityAxis ? Math.max(0, Math.min(1, motion.opacityAxis.prepared.startValue)) : 1;
  const opacityTo = motion.opacityAxis ? Math.max(0, Math.min(1, motion.opacityAxis.prepared.endValue)) : 1;
  const partialComment = motion.isPartial
    ? `/* PARTIAL ESTIMATE — ${motion.endNotVisible && motion.startNotVisible ? "start and end of motion aren't visible" : motion.endNotVisible ? "end of motion isn't visible (element lost while moving)" : "start of motion isn't visible"}. Covers visible frames only. */\n`
    : '';
  const partialPrefix = motion.isPartial ? 'Partial — ' : '';

  if (motion.mode === 'separate-xy' && motion.xAxis && motion.yAxis) {
    const dx = motion.xAxis.prepared.distancePx / scale;
    const dy = motion.yAxis.prepared.distancePx / scale;
    const tx = resolveCssTiming(motion.xAxis, motion.xAxis.recommendation, slowMo);
    const ty = resolveCssTiming(motion.yAxis, motion.yAxis.recommendation, slowMo);
    const code = partialComment + [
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
        label: `${partialPrefix}Separate X/Y (preview shows X axis)`,
        distanceXCssPx: dx,
        distanceYCssPx: 0,
        scaleFrom,
        scaleTo,
        opacityFrom,
        opacityTo,
        durationMs: Math.round(tx.durationSec * 1000),
        easing: tx.easing,
      },
    };
  }

  const dx = (motion.xAxis?.prepared.distancePx ?? 0) / scale;
  const dy = (motion.yAxis?.prepared.distancePx ?? 0) / scale;
  const timing = resolveCssTiming(motion.primary, selectedChoice, slowMo);

  const fromLines: string[] = [];
  const toLines: string[] = [];
  if (motion.xAxis || motion.yAxis) {
    fromLines.push(`    translate: 0px 0px;`);
    toLines.push(`    translate: ${round(dx, 1)}px ${round(dy, 1)}px;`);
  }
  if (motion.scaleAxis) {
    fromLines.push(`    scale: ${round(scaleFrom, 3)};`);
    toLines.push(`    scale: ${round(scaleTo, 3)};`);
  }
  if (motion.opacityAxis) {
    fromLines.push(`    opacity: ${round(opacityFrom, 3)};`);
    toLines.push(`    opacity: ${round(opacityTo, 3)};`);
  }

  const code = partialComment + [
    timing.comment,
    `/* Recording scale: ${scale}x · Slow-motion factor: ${slowMo}x */`,
    `.motion-element {`,
    `  animation: decompiled-move ${round(timing.durationSec * 1000, 0)}ms ${timing.easing} forwards;`,
    `}`,
    ``,
    `@keyframes decompiled-move {`,
    `  from {`,
    ...fromLines,
    `  }`,
    `  to {`,
    ...toLines,
    `  }`,
    `}`,
  ].join('\n');

  return {
    code,
    preview: {
      label:
        partialPrefix +
        (selectedChoice === 'bezier'
          ? 'cubic-bezier'
          : selectedChoice === 'spring'
            ? 'spring (CSS linear())'
            : 'CSS linear()'),
      distanceXCssPx: dx,
      distanceYCssPx: dy,
      scaleFrom,
      scaleTo,
      opacityFrom,
      opacityTo,
      durationMs: Math.max(50, Math.round(timing.durationSec * 1000)),
      easing: timing.easing,
    },
  };
}
