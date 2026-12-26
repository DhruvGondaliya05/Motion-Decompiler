import { motion, type Transition } from 'motion/react';
import type { MotionPreviewSpec, MotionTransitionSpec } from '../fitting/motionExport';

interface MotionPreviewPuckProps {
  readonly spec: MotionPreviewSpec;
  readonly replayKey: number;
}

function toMotionTransition(spec: MotionTransitionSpec): Transition {
  if ('type' in spec) {
    return {
      type: 'spring',
      stiffness: spec.stiffness,
      damping: spec.damping,
      mass: spec.mass,
    };
  }
  if (spec.ease !== 'linear') {
    return {
      duration: Math.max(0.08, spec.duration),
      ease: [spec.ease[0], spec.ease[1], spec.ease[2], spec.ease[3]],
    };
  }
  return {
    duration: Math.max(0.08, spec.duration),
    ease: 'linear',
    times: [...spec.times],
  };
}

function interpolateStops(from: number, to: number, stops: readonly number[]): number[] {
  return stops.map((p) => from + (to - from) * p);
}

export default function MotionPreviewPuck({ spec, replayKey }: MotionPreviewPuckProps) {
  const travelX = spec.distanceXCssPx !== 0 ? (spec.distanceXCssPx > 0 ? 150 : -150) : 0;
  const travelY =
    spec.distanceYCssPx !== 0 && spec.distanceXCssPx === 0
      ? spec.distanceYCssPx > 0
        ? 10
        : -10
      : 0;

  const stops = spec.keyframeProgressStops;
  const initial = {
    x: 0,
    y: 0,
    scale: spec.scaleFrom,
    opacity: spec.opacityFrom,
  };

  const animate = stops
    ? {
        x: interpolateStops(0, travelX, stops),
        y: interpolateStops(0, travelY, stops),
        scale: interpolateStops(spec.scaleFrom, spec.scaleTo, stops),
        opacity: interpolateStops(spec.opacityFrom, spec.opacityTo, stops),
      }
    : {
        x: travelX,
        y: travelY,
        scale: spec.scaleTo,
        opacity: spec.opacityTo,
      };

  const transition: Transition =
    spec.xTransition && spec.yTransition
      ? {
          x: toMotionTransition(spec.xTransition),
          y: toMotionTransition(spec.yTransition),
        }
      : spec.keyframeOffsets && spec.keyframeOffsets.length >= 2 && 'duration' in spec.transition
        ? {
            duration: Math.max(0.08, spec.transition.duration),
            ease: 'linear',
            times: [...spec.keyframeOffsets],
          }
        : toMotionTransition(spec.transition);

  return (
    <motion.div
      key={replayKey}
      className="preview-puck"
      data-testid="motion-preview-puck"
      initial={initial}
      animate={animate}
      transition={transition}
    />
  );
}
