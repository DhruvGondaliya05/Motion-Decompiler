# Motion Decompiler

A browser-only tool that turns a short screen recording of a UI animation into measured motion data and code, with no uploads or API keys.

**Live site:** https://dhruvgondaliya05.github.io/Motion-Decompiler/

## Status

**Milestone 3 (position tracking & manual correction):** Draw a tight box around a moving element on a resting frame, track its exact `(x, y)` centre forward and backward in a Web Worker using pure TypeScript **RGB ZNCC** (coarse-to-fine pyramid, velocity prediction, full-frame fallback, sub-pixel parabola refinement, optional background mask), inspect red low-confidence frames on the timeline, drag to lock manual anchors, and re-track.

Curve fitting, synced progress graph, ghost-box overlay, and CSS/GSAP/Motion exports come in Milestones 4–6. See [SPEC.md](./SPEC.md) and [docs/learn/](./docs/learn/03-position-tracking.md).

## Position tracking accuracy (Test Lab, synthetic H.264 MP4)

Measured automatically by Playwright (`tests/e2e/milestone-3.spec.ts`) in Chromium. Real screen recordings with blur and compression ringing are harder than synthetic clips.

| Case | Average error | Worst error | `≤ 1 px` target |
|---|---:|---:|---|
| Linear | 0.01 px | 0.05 px (F31) | PASS |
| CSS ease | 0.02 px | 0.09 px (F60) | PASS |
| Ease-in-out | 0.02 px | 0.08 px (F49) | PASS |
| Custom bezier (overshoot) | 0.02 px | 0.08 px (F63) | PASS |
| Custom bezier (fast out) | 0.03 px | 0.10 px (F32) | PASS |
| Spring (bouncy) | 0.04 px | 0.12 px (F89) | PASS |
| Spring (critical) | 0.02 px | 0.10 px (F33) | PASS |
| Spring (heavy) | 0.09 px | 0.19 px (F91) | PASS |
| 30 fps recording | 0.03 px | 0.08 px (F32) | PASS |
| Uneven frame timing (VFR) | 0.03 px | 0.07 px (F50) | PASS |
| Small element (24 px) | 0.01 px | 0.08 px (F33) | PASS |
| Textured background | 0.02 px | 0.09 px (F42) | PASS |
| Strong compression (140 kbps) | 0.04 px | 0.11 px (F41) | PASS |

*Note: `scale`, `fade`, and `combined` change element size/opacity and will be measured in Milestone 5.*

## Run locally

```bash
npm ci
npm run dev
```

Run checks, build, and browser end-to-end tests:

```bash
npm run typecheck
npm test
npm run build
npx playwright install chromium
npm run test:e2e
```

## Privacy

Everything runs locally in your browser. The production build includes a strict Content-Security-Policy that blocks network requests to other origins (`blob:` is allowed only for local in-memory files created inside your browser, such as dropped videos and background workers).

## How it was built

AI-assisted, built with Antigravity following `SPEC.md` and `AGENTS.md`.
