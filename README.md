# Motion Decompiler

A browser-only tool that turns a short screen recording of a UI animation into measured motion data and code, with no uploads or API keys.

**Live site:** https://dhruvgondaliya05.github.io/Motion-Decompiler/

## Status

**Release v0.1 (Milestone 4 complete):** Full end-to-end pipeline working in the browser—load video (or click **Try a sample** / open **Test Lab**), draw a box, track position with sub-pixel RGB ZNCC, fit **cubic-bezier** / **spring** / **CSS `linear()`** with deterministic multi-start Nelder–Mead and Huber loss, verify with a synced progress + error graph and dashed ghost-box overlay, adjust recording scale & slow-motion, preview live, and copy clean CSS `@keyframes`.

Scale & opacity tracking, GSAP/Motion/JSON exports, and the interactive "How it works" guide come in Milestones 5–7. See [SPEC.md](./SPEC.md) and [docs/learn/04-fitting-and-export.md](./docs/learn/04-fitting-and-export.md).

## Test Lab accuracy (real H.264 MP4 → track → fit in Chromium)

Measured automatically by Playwright (`tests/e2e/milestone-3.spec.ts` and `tests/e2e/milestone-4.spec.ts`). Real screen recordings with blur and phone compression are harder than synthetic clips.

### Position tracking (Milestone 3, target `≤ 1 px`)

| Case | Avg error | Worst error | `≤ 1 px` target |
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

### Curve fitting (Milestone 4, targets: curve `≤ 2%`, duration `≤ 1 frame`, spring `k`/`c` `≤ 10%`)

| Case | Recommended | Worst curve err | Duration err | Spring `k` / `c` err |
|---|---|---:|---:|---|
| Linear | Bezier | 0.01% (PASS) | 0.1 ms / 0.00f (PASS) | — |
| CSS ease | Bezier | 0.01% (PASS) | 6.2 ms / 0.37f (PASS) | — |
| Ease-in-out | Bezier | 0.01% (PASS) | 8.9 ms / 0.53f (PASS) | — |
| Custom bezier (overshoot) | Bezier | 0.02% (PASS) | 7.5 ms / 0.45f (PASS) | — |
| Custom bezier (fast out) | Bezier | 0.01% (PASS) | 34.9 ms / **2.09f (MISS)** | — |
| Spring (bouncy) | Spring | 0.01% (PASS) | 0.0 ms / 0.00f (PASS) | 0.0% / 0.0% (PASS) |
| Spring (critical) | Spring | 0.01% (PASS) | 0.0 ms / 0.00f (PASS) | 0.0% / 0.0% (PASS) |
| Spring (heavy) | Spring | 0.03% (PASS) | 0.0 ms / 0.00f (PASS) | 0.7% / 0.7% (PASS) |
| 30 fps recording (`expo`) | Bezier | 0.03% (PASS) | 88.0 ms / **2.64f (MISS)** | — |
| Uneven frame timing | Bezier | 0.02% (PASS) | 4.6 ms / 0.27f (PASS) | — |

*Why the two duration misses happen:* `cubic-bezier(0.16, 1, 0.3, 1)` sits within a tenth of a pixel of its final spot across its long flat tail, so durations ~35–88 ms apart trace almost the exact same curve (`0.01%–0.03%` difference). The `≤ 1 frame` target is kept unchanged and reported plainly.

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
