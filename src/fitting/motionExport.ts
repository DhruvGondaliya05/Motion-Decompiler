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
