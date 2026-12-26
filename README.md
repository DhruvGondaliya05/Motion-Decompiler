# Motion Decompiler

A browser-only tool that turns a short screen recording of a UI animation into measured motion data and code, with no uploads or API keys.

**Live site:** https://dhruvgondaliya05.github.io/Motion-Decompiler/

## Status

**Milestone 6 complete:** Full browser-only decompiler measuring **position**, **uniform scale (`0.2×–3×`)**, and **least-squares opacity (with empty background frame)**—plus sub-pixel RGB ZNCC tracking, **cubic-bezier** / **spring** / **CSS `linear()`** curve fitting, synced `X | Y | Scale | Opacity` progress/error graphs, scaling/fading ghost-box proof overlay, recording-scale & slow-motion controls, and **4 export tabs with live previews**: **CSS**, **GSAP** (`gsap.fromTo` + `CustomEase`), **Motion** (`motion/react`), and deterministic **JSON** (copy + download).

The interactive "How it works" guide and final `v1.0` polish come in Milestone 7. See [SPEC.md](./SPEC.md) and [docs/learn/06-exports.md](./docs/learn/06-exports.md).

## Test Lab accuracy (real H.264 MP4 → track → fit in Chromium)

Measured automatically by Playwright (`tests/e2e/milestone-3.spec.ts`, `tests/e2e/milestone-4.spec.ts`, and `tests/e2e/milestone-5.spec.ts`). Real screen recordings with blur and phone compression are harder than synthetic clips.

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
| Uneven frame timing | Bezier | 0.02% (PASS) | 7.5 ms / 0.44f (PASS) | — |

*Why the two duration misses happen:* `cubic-bezier(0.16, 1, 0.3, 1)` sits within a tenth of a pixel of its final spot across its long flat tail, so durations ~35–88 ms apart trace almost the exact same curve (`0.01%–0.03%` difference). The `≤ 1 frame` target is kept unchanged and reported plainly.

### Scale & opacity (Milestone 5)

| Case | Position (avg / worst) | Scale err (avg / worst) | Opacity err (avg / worst) | Worst curve err | Duration err |
|---|---:|---:|---:|---:|---:|
| Scale (`0.5× → 1×`) | 0.01 / 0.08 px (PASS) | 0.002× / 0.015× | not measured (no empty frame) | 0.99% (PASS) | 148.7 ms / **8.92f (MISS)** |
| Fade (`0 → 1`) | 0.01 / 0.04 px (PASS) | — (scale off) | 0.1% / 1.1% | 0.45% (PASS) | 16.0 ms / 0.96f (PASS) |
| Combined (`slide + scale + fade`) | 0.04 / 0.15 px (PASS) | 0.002× / 0.012× | 0.2% / 0.9% | X: **14.11% (MISS)** · Opacity: 0.67% (PASS) | X: 50.9 ms / **3.05f (MISS)** · Opacity: 97.7 ms / **5.86f (MISS)** |

*Honest notes on Milestone 5 misses:* On `scale` and `combined` Opacity, the fast exponential ease-out curves flatten out near `1.0`, so curve shape fits cleanly (`0.99%` and `0.67%`) while duration is harder to pin down (`> 1 frame`). On `combined`, the first ~17 ms of sliding and scaling happen while opacity is still below 25% (held as `low-opacity`), so X, Y, and Scale fits only see frames after the card becomes visible and therefore miss the hidden launch portion against the full ground-truth curve.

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

## Dependencies & licenses

- **Mediabunny** (MPL-2.0): local frame decoding & Test Lab video encoding via WebCodecs.
- **React** / **React DOM** (MIT): interface.
- **Motion** (`motion/react`, MIT): lazy-loaded live preview on the Motion export tab.
- **GSAP** + `CustomEase` (GSAP Standard "No Charge" license): lazy-loaded live preview on the GSAP export tab. Free for personal and commercial use; prohibits competing no-code visual builders.
- **Instrument Sans** & **IBM Plex Mono** (SIL Open Font License 1.1, self-hosted via Fontsource): interface and monospace typography, bundled locally so no font requests leave the browser.

## How it was built

AI-assisted, built with Antigravity following `SPEC.md` and `AGENTS.md`.
