import { useEffect, useRef } from 'react';
import '../styles/landing.css';
import { HeroWorkbench } from './HeroWorkbench';
import {
  AnimBentoCurve,
  AnimCopyCode,
  AnimDropClip,
  AnimFormatCycle,
  AnimGhostRace,
  AnimRealTiming,
  AnimTrackBox,
} from './landing/LandingAnimations';

const GITHUB_URL = 'https://github.com/DhruvGondaliya05/Motion-Decompiler';

export interface LandingPageProps {
  readonly onTryItOut: () => void;
  readonly onTrySample: () => void;
  readonly onOpenHowItWorks: () => void;
  readonly onOpenTestLab: () => void;
  readonly isGeneratingSample?: boolean;
}

function useScrollReveal(containerRef: React.RefObject<HTMLDivElement | null>) {
  useEffect(() => {
    const root = containerRef.current;
    if (!root) return;

    const targets = Array.from(root.querySelectorAll<HTMLElement>('[data-reveal="true"]'));
    if (targets.length === 0) return;

    const prefersReduced =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    if (prefersReduced || typeof IntersectionObserver === 'undefined') {
      for (const el of targets) {
        el.setAttribute('data-visible', 'true');
        el.classList.add('lp-is-visible');
      }
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            const el = entry.target as HTMLElement;
            el.setAttribute('data-visible', 'true');
            el.classList.add('lp-is-visible');
            observer.unobserve(el);
          }
        }
      },
      { threshold: 0.12, rootMargin: '0px 0px -40px 0px' },
    );

    for (const el of targets) {
      observer.observe(el);
    }

    return () => observer.disconnect();
  }, [containerRef]);
}

function GitHubIcon() {
  return (
    <svg
      className="lp-github-icon"
      viewBox="0 0 16 16"
      width="16"
      height="16"
      fill="currentColor"
      aria-hidden="true"
    >
      <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27s1.36.09 2 .27c1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.01 8.01 0 0 0 16 8c0-4.42-3.58-8-8-8z" />
    </svg>
  );
}

export function LandingPage({
  onTryItOut,
  onTrySample,
  onOpenHowItWorks,
  onOpenTestLab,
  isGeneratingSample = false,
}: LandingPageProps) {
  const pageRef = useRef<HTMLDivElement>(null);
  useScrollReveal(pageRef);

  return (
    <div ref={pageRef} className="lp-page">
      {/* 1. Hero */}
      <section className="lp-hero">
        <div className="lp-hero-grid" aria-hidden="true" />
        <div className="lp-hero-glow" aria-hidden="true" />

        <div className="lp-hero-inner">
          <h1 className="lp-hero-title">
            Turn any video into
            <br />
            motion code
          </h1>
          <p className="lp-hero-sub">
            Record a UI animation, draw one box, and copy CSS, GSAP, or Motion code. Runs locally
            in your browser.
          </p>

          <div className="lp-hero-ctas">
            <button type="button" className="lp-btn-primary" onClick={onTryItOut}>
              Try it out
            </button>
            <button
              type="button"
              className="lp-btn-secondary"
              disabled={isGeneratingSample}
              onClick={onTrySample}
            >
              {isGeneratingSample ? 'Generating sample...' : 'Try a sample'}
            </button>
          </div>

          <ul className="lp-hero-meta" aria-label="Key facts">
            <li className="lp-meta-pill">No upload</li>
            <li className="lp-meta-pill">No API key</li>
            <li className="lp-meta-pill">CSS, GSAP, Motion</li>
          </ul>
        </div>

        <div className="lp-hero-frame">
          <div className="lp-hero-frame-rim" aria-hidden="true" />
          <HeroWorkbench />
        </div>
      </section>

      {/* Arc divider: Hero to 3-Step Showcase */}
      <div className="lp-arc-divider lp-arc-hero-to-steps" aria-hidden="true">
        <svg className="lp-arc-svg" viewBox="0 0 1440 72" preserveAspectRatio="none" aria-hidden="true">
          <path className="lp-arc-fill-surface-2" d="M0,72 L0,36 Q720,-24 1440,36 L1440,72 Z" />
          <path className="lp-arc-edge" d="M0,36 Q720,-24 1440,36" />
        </svg>
      </div>

      {/* 2. Three-step animated showcase */}
      <section className="lp-steps" aria-labelledby="lp-steps-heading">
        <div className="lp-section-inner">
          <h2
            id="lp-steps-heading"
            className="lp-section-title lp-reveal"
            data-reveal="true"
            data-visible="false"
          >
            Three steps from video to code
          </h2>

          <div className="lp-steps-grid">
            <article
              className="lp-step-card lp-reveal"
              data-reveal="true"
              data-visible="false"
              style={{ ['--lp-reveal-delay' as string]: '0ms' }}
            >
              <div className="lp-step-visual">
                <AnimDropClip />
              </div>
              <span className="lp-step-num">01</span>
              <h3 className="lp-step-title">Drop a clip</h3>
              <p className="lp-step-desc">2 to 5 seconds, MP4, MOV, or WebM.</p>
            </article>

            <article
              className="lp-step-card lp-reveal"
              data-reveal="true"
              data-visible="false"
              style={{ ['--lp-reveal-delay' as string]: '90ms' }}
            >
              <div className="lp-step-visual">
                <AnimTrackBox />
              </div>
              <span className="lp-step-num">02</span>
              <h3 className="lp-step-title">Draw one box</h3>
              <p className="lp-step-desc">Pick the moving part on a clear frame.</p>
            </article>

            <article
              className="lp-step-card lp-reveal"
              data-reveal="true"
              data-visible="false"
              style={{ ['--lp-reveal-delay' as string]: '180ms' }}
            >
              <div className="lp-step-visual">
                <AnimCopyCode />
              </div>
              <span className="lp-step-num">03</span>
              <h3 className="lp-step-title">Copy the code</h3>
              <p className="lp-step-desc">Paste straight into CSS, GSAP, or Motion.</p>
            </article>
          </div>
        </div>
      </section>

      {/* Arc divider: 3-Step Showcase to Cobalt Band */}
      <div className="lp-arc-divider lp-arc-steps-to-cobalt" aria-hidden="true">
        <svg className="lp-arc-svg" viewBox="0 0 1440 72" preserveAspectRatio="none" aria-hidden="true">
          <path className="lp-arc-fill-cobalt-deep" d="M0,72 L0,52 Q720,-20 1440,52 L1440,72 Z" />
          <path className="lp-arc-edge-cobalt" d="M0,52 Q720,-20 1440,52" />
        </svg>
      </div>

      {/* 3. Curved-horizon cobalt band */}
      <section className="lp-cobalt-band" aria-labelledby="lp-cobalt-heading">
        <div className="lp-cobalt-curve" aria-hidden="true" />
        <div className="lp-cobalt-inner">
          <div className="lp-cobalt-copy lp-reveal" data-reveal="true" data-visible="false">
            <h2 id="lp-cobalt-heading" className="lp-cobalt-title">
              Every frame, real timing
            </h2>
            <p className="lp-cobalt-desc">
              Screen recordings often stutter. Motion Decompiler reads each frame timestamp instead
              of guessing from frames per second.
            </p>
            <button type="button" className="lp-btn-ghost-light" onClick={onOpenHowItWorks}>
              See all 8 animated demos
            </button>
          </div>
          <div
            className="lp-cobalt-visual lp-reveal"
            data-reveal="true"
            data-visible="false"
            style={{ ['--lp-reveal-delay' as string]: '120ms' }}
          >
            <AnimRealTiming />
          </div>
        </div>
      </section>

      {/* Arc divider: Cobalt Band to Bento Grid */}
      <div className="lp-arc-divider lp-arc-cobalt-to-bento" aria-hidden="true">
        <svg className="lp-arc-svg" viewBox="0 0 1440 72" preserveAspectRatio="none" aria-hidden="true">
          <path className="lp-arc-fill-bg" d="M0,72 L0,20 Q720,88 1440,20 L1440,72 Z" />
          <path className="lp-arc-edge-cobalt" d="M0,20 Q720,88 1440,20" />
        </svg>
      </div>

      {/* 4. Asymmetric bento feature grid */}
      <section className="lp-bento" aria-labelledby="lp-bento-heading">
        <div className="lp-section-inner">
          <h2
            id="lp-bento-heading"
            className="lp-section-title lp-reveal"
            data-reveal="true"
            data-visible="false"
          >
            Built for clean handoff
          </h2>

          <div className="lp-bento-row-top">
            <article
              className="lp-bento-card lp-bento-card-wide lp-reveal"
              data-reveal="true"
              data-visible="false"
              style={{ ['--lp-reveal-delay' as string]: '0ms' }}
            >
              <div className="lp-bento-head">
                <h3 className="lp-bento-title">Interactive curve playground</h3>
                <p className="lp-bento-desc">
                  Switch between presets to see how curve shape changes the motion and code.
                </p>
              </div>
              <AnimBentoCurve />
            </article>

            <article
              className="lp-bento-card lp-bento-card-narrow lp-reveal"
              data-reveal="true"
              data-visible="false"
              style={{ ['--lp-reveal-delay' as string]: '90ms' }}
            >
              <div className="lp-bento-head">
                <h3 className="lp-bento-title">Side-by-side proof</h3>
                <p className="lp-bento-desc">
                  Compare the tracked card against its dashed fitted replay before copying.
                </p>
              </div>
              <AnimGhostRace />
            </article>
          </div>

          <div className="lp-bento-row-bottom">
            <article
              className="lp-bento-card lp-reveal"
              data-reveal="true"
              data-visible="false"
              style={{ ['--lp-reveal-delay' as string]: '0ms' }}
            >
              <div className="lp-bento-icon" aria-hidden="true">
                <svg viewBox="0 0 24 24" className="lp-bento-svg">
                  <path d="M12 3l7 3v5c0 4.6-2.9 8.7-7 10-4.1-1.3-7-5.4-7-10V6l7-3z" />
                  <path d="M9.5 12.2l1.8 1.8 3.6-3.8" />
                </svg>
              </div>
              <h3 className="lp-bento-title">Private by default</h3>
              <p className="lp-bento-desc">
                Videos stay on your device. No upload, no account, no trackers.
              </p>
            </article>

            <article
              className="lp-bento-card lp-reveal"
              data-reveal="true"
              data-visible="false"
              style={{ ['--lp-reveal-delay' as string]: '80ms' }}
            >
              <h3 className="lp-bento-title">16 built-in test clips</h3>
              <p className="lp-bento-desc">
                Try curves, springs, fades, and uneven frame rates with known answers.
              </p>
              <div className="lp-bento-action">
                <button type="button" className="lp-btn-secondary" onClick={onOpenTestLab}>
                  Open Test Lab
                </button>
              </div>
            </article>

            <article
              className="lp-bento-card lp-reveal"
              data-reveal="true"
              data-visible="false"
              style={{ ['--lp-reveal-delay' as string]: '160ms' }}
            >
              <h3 className="lp-bento-title">Three code formats</h3>
              <p className="lp-bento-desc">
                Copy clean snippets for your stack or export raw JSON measurements.
              </p>
              <AnimFormatCycle />
            </article>
          </div>
        </div>
      </section>

      {/* Arc divider: Bento Grid to Final CTA */}
      <div className="lp-arc-divider lp-arc-bento-to-final" aria-hidden="true">
        <svg className="lp-arc-svg" viewBox="0 0 1440 72" preserveAspectRatio="none" aria-hidden="true">
          <path className="lp-arc-fill-surface" d="M0,72 L0,40 Q720,-20 1440,40 L1440,72 Z" />
          <path className="lp-arc-edge" d="M0,40 Q720,-20 1440,40" />
        </svg>
      </div>

      {/* 5. Final CTA & monumental wordmark */}
      <section className="lp-final" aria-labelledby="lp-final-heading">
        <div className="lp-final-inner lp-reveal" data-reveal="true" data-visible="false">
          <h2 id="lp-final-heading" className="lp-final-title">
            Ready to inspect a clip?
          </h2>
          <div className="lp-final-ctas">
            <button type="button" className="lp-btn-primary" onClick={onTryItOut}>
              Try it out
            </button>
            <button type="button" className="lp-btn-secondary" onClick={onOpenHowItWorks}>
              How it works
            </button>
            <a
              href={GITHUB_URL}
              target="_blank"
              rel="noreferrer"
              className="lp-btn-secondary lp-github-link"
            >
              <GitHubIcon />
              <span>View on GitHub</span>
            </a>
          </div>
        </div>
        <div className="lp-wordmark" aria-hidden="true">
          MOTION DECOMPILER
        </div>
      </section>
    </div>
  );
}
