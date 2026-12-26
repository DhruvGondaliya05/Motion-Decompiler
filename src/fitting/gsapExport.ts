import { evaluateSpring } from '../lab/curves';
import { simplifyToLinearStops } from './rdp';
import type {
  AxisFitResult,
  CssExportSettings,
  FitChoice,
  LinearStop,
  MotionFitResult,
} from './types';

function round(value: number, decimals: number): string {
  const rounded = Number(value.toFixed(decimals));
  return Object.is(rounded, -0) ? '0' : String(rounded);
}

function stopsToSvgPath(stops: readonly LinearStop[]): string {
  if (stops.length < 2) {
    return 'M0,0 L1,1';
  }
  const segments: string[] = ['M0,0'];
  for (let i = 1; i < stops.length - 1; i += 1) {
    const stop = stops[i]!;
    const u = Math.max(0.0001, Math.min(0.9999, stop.pct / 100));
    segments.push(`L${round(u, 4)},${round(stop.value, 4)}`);
  }
  segments.push('L1,1');
  return segments.join(' ');
}

export function buildGsapSvgPath(axisFit: AxisFitResult, choice: FitChoice): string {
  if (choice === 'bezier') {
    const b = axisFit.bezier;
    return `M0,0 C${round(b.x1, 3)},${round(b.y1, 3)} ${round(b.x2, 3)},${round(b.y2, 3)} 1,1`;
  }

  if (choice === 'spring') {
    const s = axisFit.spring;
    const steps = 72;
    const samples: { u: number; p: number }[] = [];
    for (let i = 0; i <= steps; i += 1) {
      const u = i / steps;
      samples.push({
        u,
        p: evaluateSpring(u * s.settleDurationSec, s.stiffness, s.damping, 1, 0),
      });
    }
    const simplified = simplifyToLinearStops(samples, 0.004);
    return stopsToSvgPath(simplified);
  }

  return stopsToSvgPath(axisFit.linear.stops);
}

function resolveGsapTiming(
  axisFit: AxisFitResult,
  choice: FitChoice,
  slowMoFactor: number,
): { durationSec: number; svgPath: string; comment: string } {
  if (choice === 'bezier') {
    const b = axisFit.bezier;
    return {
      durationSec: b.durationSec / slowMoFactor,
      svgPath: buildGsapSvgPath(axisFit, 'bezier'),
      comment: `// cubic-bezier(${round(b.x1, 3)}, ${round(b.y1, 3)}, ${round(b.x2, 3)}, ${round(b.y2, 3)}) · avg err ${round(b.avgErrorPct, 2)}%`,
    };
  }

  if (choice === 'spring') {
    const s = axisFit.spring;
    const kReal = s.stiffness * slowMoFactor * slowMoFactor;
    const cReal = s.damping * slowMoFactor;
    return {
      durationSec: s.settleDurationSec / slowMoFactor,
      svgPath: buildGsapSvgPath(axisFit, 'spring'),
      comment: `// spring(stiffness: ${round(kReal, 1)}, damping: ${round(cReal, 1)}, mass: 1) sampled as CustomEase SVG path`,
    };
  }

  const l = axisFit.linear;
  return {
    durationSec: l.durationSec / slowMoFactor,
    svgPath: buildGsapSvgPath(axisFit, 'linear'),
    comment: `// linear() fallback simplified with RDP · ${l.stops.length} stops · avg err ${round(l.avgErrorPct, 2)}%`,
  };
}

function formatObjectEntries(entries: readonly [string, string][]): string {
  return entries.map(([k, v]) => `    ${k}: ${v},`).join('\n');
}

export interface GsapPreviewSpec {
  readonly label: string;
  readonly svgPath: string;
  readonly durationSec: number;
  readonly distanceXCssPx: number;
  readonly distanceYCssPx: number;
  readonly scaleFrom: number;
  readonly scaleTo: number;
  readonly opacityFrom: number;
  readonly opacityTo: number;
}

export interface GsapExportResult {
  readonly code: string;
  readonly preview: GsapPreviewSpec;
}

export function buildGsapExport(
  motion: MotionFitResult,
  selectedChoice: FitChoice,
  settings: CssExportSettings,
): GsapExportResult {
  const recScale = settings.recordingScale;
  const slowMo = settings.slowMoFactor;

  if (motion.mode === 'unreliable') {
    return {
      code: `// ${motion.unreliableReason ?? 'Tracking was too unreliable to export code.'}`,
      preview: {
        label: 'No reliable export',
        svgPath: 'M0,0 L1,1',
        durationSec: 0.3,
        distanceXCssPx: 0,
        distanceYCssPx: 0,
        scaleFrom: 1,
        scaleTo: 1,
        opacityFrom: 1,
        opacityTo: 1,
      },
    };
  }

  if (motion.mode === 'none' || !motion.primary) {
    return {
      code: '// No measurable motion detected yet.',
      preview: {
        label: 'No motion',
        svgPath: 'M0,0 L1,1',
        durationSec: 0.3,
        distanceXCssPx: 0,
        distanceYCssPx: 0,
        scaleFrom: 1,
        scaleTo: 1,
        opacityFrom: 1,
        opacityTo: 1,
      },
    };
  }

  if (motion.mode === 'round-trip' && motion.primary.roundTrip) {
    const rt = motion.primary.roundTrip;
    const outTiming = resolveGsapTiming(rt.outbound, selectedChoice, slowMo);
    const retTiming = resolveGsapTiming(rt.returnLeg, selectedChoice, slowMo);
    const holdSec = rt.holdDurationSec / slowMo;

    const dxPeak = (motion.xAxis?.roundTrip?.outbound.prepared.distancePx ?? 0) / recScale;
    const dyPeak = (motion.yAxis?.roundTrip?.outbound.prepared.distancePx ?? 0) / recScale;
    const dxEnd = motion.xAxis?.roundTrip
      ? (motion.xAxis.roundTrip.returnLeg.prepared.endValue -
          motion.xAxis.roundTrip.outbound.prepared.startValue) /
        recScale
      : 0;
    const dyEnd = motion.yAxis?.roundTrip
      ? (motion.yAxis.roundTrip.returnLeg.prepared.endValue -
          motion.yAxis.roundTrip.outbound.prepared.startValue) /
        recScale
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

    const props = (dx: number, dy: number, s: number, o: number): string => {
      const list: string[] = [];
      if (motion.xAxis) list.push(`x: ${round(dx, 1)}`);
      if (motion.yAxis) list.push(`y: ${round(dy, 1)}`);
      if (motion.scaleAxis) list.push(`scale: ${round(s, 3)}`);
      if (motion.opacityAxis) list.push(`opacity: ${round(o, 3)}`);
      return list.join(', ');
    };

    const delayPart = holdSec > 0.025 ? `, ">+=${round(holdSec, 3)}"` : '';
    const code = [
      `import { gsap } from "gsap";`,
      `import { CustomEase } from "gsap/CustomEase";`,
      ``,
      `gsap.registerPlugin(CustomEase);`,
      ``,
      `// Round-trip motion (A -> B -> A) split at turning frame ${rt.turningFrameIndex + 1}`,
      `// Recording scale: ${recScale}x · Slow-motion factor: ${slowMo}x`,
      `CustomEase.create("decompiledOut", "${outTiming.svgPath}");`,
      `CustomEase.create("decompiledReturn", "${retTiming.svgPath}");`,
      ``,
      `const tl = gsap.timeline();`,
      `tl.fromTo(".motion-element", { ${props(0, 0, sStart, oStart)} }, { ${props(dxPeak, dyPeak, sPeak, oPeak)}, duration: ${round(outTiming.durationSec, 3)}, ease: "decompiledOut" });`,
      `tl.to(".motion-element", { ${props(dxEnd, dyEnd, sEnd, oEnd)}, duration: ${round(retTiming.durationSec, 3)}, ease: "decompiledReturn" }${delayPart});`,
    ].join('\n');

    return {
      code,
      preview: {
        label: `Round-trip GSAP (${selectedChoice})`,
        svgPath: outTiming.svgPath,
        durationSec: Math.max(0.05, outTiming.durationSec),
        distanceXCssPx: dxPeak,
        distanceYCssPx: dyPeak,
        scaleFrom: sStart,
        scaleTo: sPeak,
        opacityFrom: oStart,
        opacityTo: oPeak,
      },
    };
  }

  const scaleFrom = motion.scaleAxis ? motion.scaleAxis.prepared.startValue : 1;
  const scaleTo = motion.scaleAxis ? motion.scaleAxis.prepared.endValue : 1;
  const opacityFrom = motion.opacityAxis
    ? Math.max(0, Math.min(1, motion.opacityAxis.prepared.startValue))
    : 1;
  const opacityTo = motion.opacityAxis
    ? Math.max(0, Math.min(1, motion.opacityAxis.prepared.endValue))
    : 1;
  const partialComment = motion.isPartial
    ? `// PARTIAL ESTIMATE — ${motion.endNotVisible && motion.startNotVisible ? "start and end of motion aren't visible" : motion.endNotVisible ? "end of motion isn't visible (element lost while moving)" : "start of motion isn't visible"}. Covers visible frames only.\n`
    : '';
  const partialPrefix = motion.isPartial ? 'Partial — ' : '';

  if (motion.mode === 'separate-xy' && motion.xAxis && motion.yAxis) {
    const dx = motion.xAxis.prepared.distancePx / recScale;
    const dy = motion.yAxis.prepared.distancePx / recScale;
    const tx = resolveGsapTiming(motion.xAxis, motion.xAxis.recommendation, slowMo);
    const ty = resolveGsapTiming(motion.yAxis, motion.yAxis.recommendation, slowMo);

    const extraFrom: [string, string][] = [];
    const extraTo: [string, string][] = [];
    if (motion.scaleAxis) {
      extraFrom.push(['scale', round(scaleFrom, 3)]);
      extraTo.push(['scale', round(scaleTo, 3)]);
    }
    if (motion.opacityAxis) {
      extraFrom.push(['opacity', round(opacityFrom, 3)]);
      extraTo.push(['opacity', round(opacityTo, 3)]);
    }

    const code = partialComment + [
      `import { gsap } from "gsap";`,
      `import { CustomEase } from "gsap/CustomEase";`,
      ``,
      `gsap.registerPlugin(CustomEase);`,
      ``,
      `// X and Y use different curves (scale ${recScale}x, slow-mo ${slowMo}x)`,
      tx.comment,
      `CustomEase.create("decompiledX", "${tx.svgPath}");`,
      `gsap.fromTo(`,
      `  ".motion-element",`,
      `  { x: 0 },`,
      `  { x: ${round(dx, 1)}, duration: ${round(tx.durationSec, 3)}, ease: "decompiledX" }`,
      `);`,
      ``,
      ty.comment,
      `CustomEase.create("decompiledY", "${ty.svgPath}");`,
      `gsap.fromTo(`,
      `  ".motion-element",`,
      `  {`,
      formatObjectEntries([['y', '0'], ...extraFrom]),
      `  },`,
      `  {`,
      formatObjectEntries([
        ['y', round(dy, 1)],
        ...extraTo,
        ['duration', round(ty.durationSec, 3)],
        ['ease', '"decompiledY"'],
      ]),
      `  }`,
      `);`,
    ].join('\n');

    return {
      code,
      preview: {
        label: `${partialPrefix}Separate X/Y (preview shows X curve)`,
        svgPath: tx.svgPath,
        durationSec: Math.max(0.05, tx.durationSec),
        distanceXCssPx: dx,
        distanceYCssPx: 0,
        scaleFrom,
        scaleTo,
        opacityFrom,
        opacityTo,
      },
    };
  }

  const dx = (motion.xAxis?.prepared.distancePx ?? 0) / recScale;
  const dy = (motion.yAxis?.prepared.distancePx ?? 0) / recScale;
  const timing = resolveGsapTiming(motion.primary, selectedChoice, slowMo);

  const fromEntries: [string, string][] = [];
  const toEntries: [string, string][] = [];
  if (motion.xAxis) {
    fromEntries.push(['x', '0']);
    toEntries.push(['x', round(dx, 1)]);
  }
  if (motion.yAxis) {
    fromEntries.push(['y', '0']);
    toEntries.push(['y', round(dy, 1)]);
  }
  if (motion.scaleAxis) {
    fromEntries.push(['scale', round(scaleFrom, 3)]);
    toEntries.push(['scale', round(scaleTo, 3)]);
  }
  if (motion.opacityAxis) {
    fromEntries.push(['opacity', round(opacityFrom, 3)]);
    toEntries.push(['opacity', round(opacityTo, 3)]);
  }

  toEntries.push(['duration', round(timing.durationSec, 3)]);
  toEntries.push(['ease', '"decompiledEase"']);

  const code = partialComment + [
    `import { gsap } from "gsap";`,
    `import { CustomEase } from "gsap/CustomEase";`,
    ``,
    `gsap.registerPlugin(CustomEase);`,
    ``,
    timing.comment,
    `// Recording scale: ${recScale}x · Slow-motion factor: ${slowMo}x`,
    `CustomEase.create("decompiledEase", "${timing.svgPath}");`,
    ``,
    `gsap.fromTo(`,
    `  ".motion-element",`,
    `  {`,
    formatObjectEntries(fromEntries),
    `  },`,
    `  {`,
    formatObjectEntries(toEntries),
    `  }`,
    `);`,
  ].join('\n');

  return {
    code,
    preview: {
      label:
        partialPrefix +
        (selectedChoice === 'bezier'
          ? 'GSAP CustomEase (bezier)'
          : selectedChoice === 'spring'
            ? 'GSAP CustomEase (spring)'
            : 'GSAP CustomEase (linear)'),
      svgPath: timing.svgPath,
      durationSec: Math.max(0.05, timing.durationSec),
      distanceXCssPx: dx,
      distanceYCssPx: dy,
      scaleFrom,
      scaleTo,
      opacityFrom,
      opacityTo,
    },
  };
}
