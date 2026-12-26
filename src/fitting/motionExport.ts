import type {
  AxisFitResult,
  CssExportSettings,
  FitChoice,
  MotionFitResult,
} from './types';

function roundNum(value: number, decimals: number): number {
  const rounded = Number(value.toFixed(decimals));
  return Object.is(rounded, -0) ? 0 : rounded;
}

export type MotionTransitionSpec =
  | {
      readonly type: 'spring';
      readonly stiffness: number;
      readonly damping: number;
      readonly mass: 1;
    }
  | {
      readonly duration: number;
      readonly ease: readonly [number, number, number, number];
    }
  | {
      readonly duration: number;
      readonly ease: 'linear';
      readonly times: readonly number[];
    };

export interface MotionPreviewSpec {
  readonly label: string;
  readonly isKeyframeLinear: boolean;
  readonly distanceXCssPx: number;
  readonly distanceYCssPx: number;
  readonly scaleFrom: number;
  readonly scaleTo: number;
  readonly opacityFrom: number;
  readonly opacityTo: number;
  readonly transition: MotionTransitionSpec;
  readonly xTransition: MotionTransitionSpec | null;
  readonly yTransition: MotionTransitionSpec | null;
  readonly keyframeProgressStops: readonly number[] | null;
  readonly keyframeOffsets?: readonly number[] | null;
}

export interface MotionExportResult {
  readonly code: string;
  readonly preview: MotionPreviewSpec;
}

/**
 * Converts a fitted axis + slow-motion factor into an honest Motion transition object.
 * Spring physics invariant: speeding playback up by factor S multiplies ω₀ by S,
 * so stiffness k scales by S² and damping c scales by S (damping ratio ζ stays identical).
 */
export function resolveMotionTransition(
  axisFit: AxisFitResult,
  choice: FitChoice,
  slowMoFactor: number,
): MotionTransitionSpec {
  if (choice === 'spring') {
    const s = axisFit.spring;
    return {
      type: 'spring',
      stiffness: roundNum(s.stiffness * slowMoFactor * slowMoFactor, 1),
      damping: roundNum(s.damping * slowMoFactor, 1),
      mass: 1,
    };
  }

  if (choice === 'bezier') {
    const b = axisFit.bezier;
    return {
      duration: roundNum(b.durationSec / slowMoFactor, 3),
      ease: [
        roundNum(b.x1, 3),
        roundNum(b.y1, 3),
        roundNum(b.x2, 3),
        roundNum(b.y2, 3),
      ],
    };
  }

  const l = axisFit.linear;
  const times = l.stops.map((stop, idx) => {
    if (idx === 0) return 0;
    if (idx === l.stops.length - 1) return 1;
    return roundNum(stop.pct / 100, 4);
  });
  return {
    duration: roundNum(l.durationSec / slowMoFactor, 3),
    ease: 'linear',
    times,
  };
}

function formatTransitionJsx(t: MotionTransitionSpec): string {
  if ('type' in t) {
    return `{ type: "spring", stiffness: ${t.stiffness}, damping: ${t.damping}, mass: ${t.mass} }`;
  }
  if (t.ease !== 'linear') {
    return `{ duration: ${t.duration}, ease: [${t.ease.join(', ')}] }`;
  }
  return `{ duration: ${t.duration}, ease: "linear", times: [${t.times.join(', ')}] }`;
}

function interpolateKeyframes(from: number, to: number, progressStops: readonly number[]): number[] {
  return progressStops.map((p) => roundNum(from + (to - from) * p, 3));
}

export function buildMotionExport(
  motion: MotionFitResult,
  selectedChoice: FitChoice,
  settings: CssExportSettings,
): MotionExportResult {
  const recScale = settings.recordingScale;
  const slowMo = settings.slowMoFactor;

  if (motion.mode === 'unreliable') {
    const fallback: MotionTransitionSpec = { duration: 0.3, ease: [0, 0, 1, 1] };
    return {
      code: `// ${motion.unreliableReason ?? 'Tracking was too unreliable to export code.'}`,
      preview: {
        label: 'No reliable export',
        isKeyframeLinear: false,
        distanceXCssPx: 0,
        distanceYCssPx: 0,
        scaleFrom: 1,
        scaleTo: 1,
        opacityFrom: 1,
        opacityTo: 1,
        transition: fallback,
        xTransition: null,
        yTransition: null,
        keyframeProgressStops: null,
      },
    };
  }

  if (motion.mode === 'none' || !motion.primary) {
    const fallback: MotionTransitionSpec = { duration: 0.3, ease: [0, 0, 1, 1] };
    return {
      code: '// No measurable motion detected yet.',
      preview: {
        label: 'No motion',
        isKeyframeLinear: false,
        distanceXCssPx: 0,
        distanceYCssPx: 0,
        scaleFrom: 1,
        scaleTo: 1,
        opacityFrom: 1,
        opacityTo: 1,
        transition: fallback,
        xTransition: null,
        yTransition: null,
        keyframeProgressStops: null,
      },
    };
  }

  if (motion.mode === 'round-trip' && motion.primary.roundTrip) {
    const rt = motion.primary.roundTrip;
    const outDur =
      (selectedChoice === 'bezier'
        ? rt.outbound.bezier.durationSec
        : selectedChoice === 'spring'
          ? rt.outbound.spring.settleDurationSec
          : rt.outbound.linear.durationSec) / slowMo;
    const retDur =
      (selectedChoice === 'bezier'
        ? rt.returnLeg.bezier.durationSec
        : selectedChoice === 'spring'
          ? rt.returnLeg.spring.settleDurationSec
          : rt.returnLeg.linear.durationSec) / slowMo;
    const holdSec = rt.holdDurationSec / slowMo;
    const totalSec = Math.max(0.05, outDur + holdSec + retDur);
    const hasHold = holdSec > 0.025;
    const outFrac = roundNum(outDur / totalSec, 3);
    const retStartFrac = roundNum((outDur + holdSec) / totalSec, 3);
    const times = hasHold ? [0, outFrac, retStartFrac, 1] : [0, outFrac, 1];

    const outEase: readonly [number, number, number, number] = [
      roundNum(rt.outbound.bezier.x1, 3),
      roundNum(rt.outbound.bezier.y1, 3),
      roundNum(rt.outbound.bezier.x2, 3),
      roundNum(rt.outbound.bezier.y2, 3),
    ];
    const retEase: readonly [number, number, number, number] = [
      roundNum(rt.returnLeg.bezier.x1, 3),
      roundNum(rt.returnLeg.bezier.y1, 3),
      roundNum(rt.returnLeg.bezier.x2, 3),
      roundNum(rt.returnLeg.bezier.y2, 3),
    ];
    const easeArr = hasHold
      ? `[[${outEase.join(', ')}], "linear", [${retEase.join(', ')}]]`
      : `[[${outEase.join(', ')}], [${retEase.join(', ')}]]`;

    const dxPeak = roundNum((motion.xAxis?.roundTrip?.outbound.prepared.distancePx ?? 0) / recScale, 1);
    const dyPeak = roundNum((motion.yAxis?.roundTrip?.outbound.prepared.distancePx ?? 0) / recScale, 1);
    const dxEnd = motion.xAxis?.roundTrip
      ? roundNum(
          (motion.xAxis.roundTrip.returnLeg.prepared.endValue -
            motion.xAxis.roundTrip.outbound.prepared.startValue) /
            recScale,
          1,
        )
      : 0;
    const dyEnd = motion.yAxis?.roundTrip
      ? roundNum(
          (motion.yAxis.roundTrip.returnLeg.prepared.endValue -
            motion.yAxis.roundTrip.outbound.prepared.startValue) /
            recScale,
          1,
        )
      : 0;
    const sStart = roundNum(motion.scaleAxis?.roundTrip?.outbound.prepared.startValue ?? 1, 3);
    const sPeak = roundNum(motion.scaleAxis?.roundTrip?.outbound.prepared.endValue ?? 1, 3);
    const sEnd = roundNum(motion.scaleAxis?.roundTrip?.returnLeg.prepared.endValue ?? sStart, 3);
    const oStart = motion.opacityAxis?.roundTrip
      ? roundNum(Math.max(0, Math.min(1, motion.opacityAxis.roundTrip.outbound.prepared.startValue)), 3)
      : 1;
    const oPeak = motion.opacityAxis?.roundTrip
      ? roundNum(Math.max(0, Math.min(1, motion.opacityAxis.roundTrip.outbound.prepared.endValue)), 3)
      : 1;
    const oEnd = motion.opacityAxis?.roundTrip
      ? roundNum(Math.max(0, Math.min(1, motion.opacityAxis.roundTrip.returnLeg.prepared.endValue)), 3)
      : oStart;

    const seq = (start: number, peak: number, end: number) =>
      hasHold ? `[${start}, ${peak}, ${peak}, ${end}]` : `[${start}, ${peak}, ${end}]`;
    const initFields: string[] = [];
    const animFields: string[] = [];
    if (motion.xAxis) {
      initFields.push('x: 0');
      animFields.push(`x: ${seq(0, dxPeak, dxEnd)}`);
    }
    if (motion.yAxis) {
      initFields.push('y: 0');
      animFields.push(`y: ${seq(0, dyPeak, dyEnd)}`);
    }
    if (motion.scaleAxis) {
      initFields.push(`scale: ${sStart}`);
      animFields.push(`scale: ${seq(sStart, sPeak, sEnd)}`);
    }
    if (motion.opacityAxis) {
      initFields.push(`opacity: ${oStart}`);
      animFields.push(`opacity: ${seq(oStart, oPeak, oEnd)}`);
    }

    const code = [
      `import { motion } from "motion/react";`,
      ``,
      `// Round-trip motion (A -> B -> A) split at turning frame ${rt.turningFrameIndex + 1}`,
      `// Recording scale: ${recScale}x · Slow-motion factor: ${slowMo}x`,
      `<motion.div`,
      `  initial={{ ${initFields.join(', ')} }}`,
      `  animate={{ ${animFields.join(', ')} }}`,
      `  transition={{ duration: ${roundNum(totalSec, 3)}, times: [${times.join(', ')}], ease: ${easeArr} }}`,
      `/>`,
    ].join('\n');

    return {
      code,
      preview: {
        label: `Round-trip Motion (${selectedChoice})`,
        isKeyframeLinear: true,
        distanceXCssPx: dxPeak,
        distanceYCssPx: dyPeak,
        scaleFrom: sStart,
        scaleTo: sPeak,
        opacityFrom: oStart,
        opacityTo: oPeak,
        transition: { duration: roundNum(totalSec, 3), ease: 'linear', times },
        xTransition: null,
        yTransition: null,
        keyframeProgressStops: hasHold ? [0, 1, 1, 0] : [0, 1, 0],
        keyframeOffsets: times,
      },
    };
  }

  const scaleFrom = motion.scaleAxis ? roundNum(motion.scaleAxis.prepared.startValue, 3) : 1;
  const scaleTo = motion.scaleAxis ? roundNum(motion.scaleAxis.prepared.endValue, 3) : 1;
  const opacityFrom = motion.opacityAxis
    ? roundNum(Math.max(0, Math.min(1, motion.opacityAxis.prepared.startValue)), 3)
    : 1;
  const opacityTo = motion.opacityAxis
    ? roundNum(Math.max(0, Math.min(1, motion.opacityAxis.prepared.endValue)), 3)
    : 1;
  const partialComment = motion.isPartial
    ? `// PARTIAL ESTIMATE — ${motion.endNotVisible && motion.startNotVisible ? "start and end of motion aren't visible" : motion.endNotVisible ? "end of motion isn't visible (element lost while moving)" : "start of motion isn't visible"}. Covers visible frames only.\n`
    : '';
  const partialPrefix = motion.isPartial ? 'Partial — ' : '';

  if (motion.mode === 'separate-xy' && motion.xAxis && motion.yAxis) {
    const dx = roundNum(motion.xAxis.prepared.distancePx / recScale, 1);
    const dy = roundNum(motion.yAxis.prepared.distancePx / recScale, 1);
    const tx = resolveMotionTransition(motion.xAxis, motion.xAxis.recommendation, slowMo);
    const ty = resolveMotionTransition(motion.yAxis, motion.yAxis.recommendation, slowMo);

    const initFields: string[] = ['x: 0', 'y: 0'];
    const animFields: string[] = [`x: ${dx}`, `y: ${dy}`];
    const transFields: string[] = [
      `    x: ${formatTransitionJsx(tx)},`,
      `    y: ${formatTransitionJsx(ty)},`,
    ];

    if (motion.scaleAxis) {
      initFields.push(`scale: ${scaleFrom}`);
      animFields.push(`scale: ${scaleTo}`);
      transFields.push(
        `    scale: ${formatTransitionJsx(resolveMotionTransition(motion.scaleAxis, motion.scaleAxis.recommendation, slowMo))},`,
      );
    }
    if (motion.opacityAxis) {
      initFields.push(`opacity: ${opacityFrom}`);
      animFields.push(`opacity: ${opacityTo}`);
      transFields.push(
        `    opacity: ${formatTransitionJsx(resolveMotionTransition(motion.opacityAxis, motion.opacityAxis.recommendation, slowMo))},`,
      );
    }

    const code = partialComment + [
      `import { motion } from "motion/react";`,
      ``,
      `// X and Y use different curves -> value-specific transitions`,
      `// Recording scale: ${recScale}x · Slow-motion factor: ${slowMo}x`,
      `<motion.div`,
      `  initial={{ ${initFields.join(', ')} }}`,
      `  animate={{ ${animFields.join(', ')} }}`,
      `  transition={{`,
      ...transFields,
      `  }}`,
      `/>`,
    ].join('\n');

    return {
      code,
      preview: {
        label: `${partialPrefix}Motion (separate X/Y transitions)`,
        isKeyframeLinear: false,
        distanceXCssPx: dx,
        distanceYCssPx: dy,
        scaleFrom,
        scaleTo,
        opacityFrom,
        opacityTo,
        transition: tx,
        xTransition: tx,
        yTransition: ty,
        keyframeProgressStops: null,
      },
    };
  }

  const dx = roundNum((motion.xAxis?.prepared.distancePx ?? 0) / recScale, 1);
  const dy = roundNum((motion.yAxis?.prepared.distancePx ?? 0) / recScale, 1);
  const transition = resolveMotionTransition(motion.primary, selectedChoice, slowMo);
  const isKeyframeLinear = selectedChoice === 'linear';
  const stops = isKeyframeLinear
    ? motion.primary.linear.stops.map((s) => s.value)
    : null;

  const initFields: string[] = [];
  const animFields: string[] = [];
  if (motion.xAxis) {
    initFields.push('x: 0');
    animFields.push(
      stops ? `x: [${interpolateKeyframes(0, dx, stops).join(', ')}]` : `x: ${dx}`,
    );
  }
  if (motion.yAxis) {
    initFields.push('y: 0');
    animFields.push(
      stops ? `y: [${interpolateKeyframes(0, dy, stops).join(', ')}]` : `y: ${dy}`,
    );
  }
  if (motion.scaleAxis) {
    initFields.push(`scale: ${scaleFrom}`);
    animFields.push(
      stops
        ? `scale: [${interpolateKeyframes(scaleFrom, scaleTo, stops).join(', ')}]`
        : `scale: ${scaleTo}`,
    );
  }
  if (motion.opacityAxis) {
    initFields.push(`opacity: ${opacityFrom}`);
    animFields.push(
      stops
        ? `opacity: [${interpolateKeyframes(opacityFrom, opacityTo, stops).join(', ')}]`
        : `opacity: ${opacityTo}`,
    );
  }

  const note =
    selectedChoice === 'spring'
      ? `// mass fixed at 1 (only ratios are recoverable from video)${slowMo > 1 ? ` · slow-mo ${slowMo}x scales stiffness ×${slowMo * slowMo}, damping ×${slowMo}` : ''}`
      : selectedChoice === 'bezier'
        ? `// cubic-bezier array matching CSS easing`
        : `// linear() fallback mapped to Motion keyframes + times`;

  const code = partialComment + [
    `import { motion } from "motion/react";`,
    ``,
    note,
    `// Recording scale: ${recScale}x · Slow-motion factor: ${slowMo}x`,
    `<motion.div`,
    `  initial={{ ${initFields.join(', ')} }}`,
    `  animate={{ ${animFields.join(', ')} }}`,
    `  transition={${formatTransitionJsx(transition)}}`,
    `/>`,
  ].join('\n');

  return {
    code,
    preview: {
      label:
        partialPrefix +
        (selectedChoice === 'spring'
          ? 'Motion (spring)'
          : selectedChoice === 'bezier'
            ? 'Motion (cubic-bezier)'
            : 'Motion (linear keyframes)'),
      isKeyframeLinear,
      distanceXCssPx: dx,
      distanceYCssPx: dy,
      scaleFrom,
      scaleTo,
      opacityFrom,
      opacityTo,
      transition,
      xTransition: null,
      yTransition: null,
      keyframeProgressStops: stops,
    },
  };
}
