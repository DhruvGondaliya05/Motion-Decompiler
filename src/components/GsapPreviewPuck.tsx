import { useEffect, useRef } from 'react';
import { gsap } from 'gsap';
import { CustomEase } from 'gsap/CustomEase';
import type { GsapPreviewSpec } from '../fitting/gsapExport';

gsap.registerPlugin(CustomEase);

interface GsapPreviewPuckProps {
  readonly spec: GsapPreviewSpec;
  readonly replayKey: number;
}

export default function GsapPreviewPuck({ spec, replayKey }: GsapPreviewPuckProps) {
  const puckRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const el = puckRef.current;
    if (!el) return;

    const travelX = spec.distanceXCssPx !== 0 ? (spec.distanceXCssPx > 0 ? 150 : -150) : 0;
    const travelY =
      spec.distanceYCssPx !== 0 && spec.distanceXCssPx === 0
        ? spec.distanceYCssPx > 0
          ? 10
          : -10
        : 0;

    let tween: gsap.core.Tween | null = null;
    try {
      CustomEase.create('mdPreviewEase', spec.svgPath);
      const fromVars: gsap.TweenVars = {
        x: 0,
        y: 0,
        scale: spec.scaleFrom,
        opacity: spec.opacityFrom,
      };
      const toVars: gsap.TweenVars = {
        x: travelX,
        y: travelY,
        scale: spec.scaleTo,
        opacity: spec.opacityTo,
        duration: Math.max(0.08, spec.durationSec),
        ease: 'mdPreviewEase',
        overwrite: 'auto',
      };
      tween = gsap.fromTo(el, fromVars, toVars);
    } catch {
      tween = null;
    }

    return () => {
      tween?.kill();
    };
  }, [replayKey, spec]);

  return <div ref={puckRef} className="preview-puck" data-testid="gsap-preview-puck" />;
}
