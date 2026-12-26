# 07 — Interactive “How It Works” Guide & v1.0 Release

This final learning guide explains how Milestone 7 pulls everything together into an interactive **How it works** walkthrough, updates the repository documentation with measured benchmarks and honest limits, and prepares the `v1.0.0` release.

## The full pipeline

```mermaid
flowchart LR
  Load["1. Load MP4/MOV/WebM"] --> Decode["2. Decode every frame with real timestamps"]
  Decode --> Select["3. Draw box on resting frame (+ optional empty frame)"]
  Select --> Track["4. Track position (ZNCC + parabola), scale, & opacity"]
  Track --> Prep["5. Prepare 0–1 progress curve (no smoothing)"]
  Prep --> Fit["6. Fit cubic-bezier, spring, & linear()"]
  Fit --> Proof["7. Overlay ghost box & show error chart"]
  Proof --> Export["8. Copy CSS, GSAP, Motion, or JSON"]
```

## What was built across Milestones 0–7

- **Milestone 0 — Setup & privacy:** TypeScript strict mode, Vite + React, strict Content-Security-Policy (`script-src 'self'`, `font-src 'self'`, zero external requests), GitHub Actions build + deploy to GitHub Pages.
- **Milestone 1 — Frames & timestamps:** Local WebCodecs decoding in a Web Worker via Mediabunny, uneven-frame-rate detection, keyboard frame stepping, and instant hardware-accelerated scrubbing/playback.
- **Milestone 2 — Test Lab:** 16 deterministic synthetic animations with known motion values encoded right inside the browser, so every improvement is measured against real video files.
- **Milestone 3 — Position tracking:** Per-channel RGB zero-mean normalised cross-correlation (ZNCC) with parabolic sub-pixel precision, image pyramid search, forward/backward passes, manual drag correction, and partial-exit warnings.
- **Milestone 4 — Curve fitting & CSS export:** Multi-start Nelder–Mead with Huber loss fitting cubic-bezier, damped spring (mass fixed at 1), and CSS `linear()` fallback (simplified with Ramer–Douglas–Peucker), plus a synced progress/error graph and ghost-box overlay.
- **Milestone 5 — Scale & opacity:** Uniform scale tracking (`0.2×–3×`) with coarse-to-fine locking at `1.000×`, Huber IRLS least-squares opacity (showing “not measured” without an empty background frame), low-opacity pose holds, invisible-frame prompts, and synced hidden fade-in recovery.
- **Milestone 6 — Exports:** Live-previewed **CSS**, **GSAP (`CustomEase`)**, **Motion (`motion/react`)**, and deterministic **JSON v1** exports with recording-scale (`1×/2×/3×`) and slow-motion (`1×/2×/4×`) recovery.
- **Milestone 7 — Interactive guide & `v1.0.0`:** An 8-step interactive **How it works** page (`#/how-it-works`) reusing real tracking, parabola, scale, opacity, and curve math, updated README with a demo GIF, comparison table, latest accuracy table, honest limits, and release `v1.0.0`.

## Why real math drives the guide

Instead of static drawings, the **How it works** page calls the same pure functions used by the workspace:

- Moving the card slider in Step 2 computes real ZNCC scores across the grid.
- Shifting the sub-pixel slider in Step 3 feeds three real neighbour scores into the parabola estimator.
- Adjusting size in Step 4 runs real resized template matches.
- Dragging opacity in Step 5 blends real colour arrays and runs least-squares opacity recovery back on them.

That way, what a visitor sees in the guide matches what the app actually does to their video.

## What can still go wrong

- **Heavy motion blur or shape changes:** Template matching assumes the item keeps roughly the same shape and internal pattern as the reference frame.
- **Exits or clipped frames:** If the element leaves the screen while still moving, the end of the motion is missing. The app flags these clips as **Partial** estimates rather than inventing the hidden tail.
- **Flat-tail easing durations:** Fast exponential ease-out curves flatten out to a tenth of a pixel across their last frames, so curve shape stays accurate (`< 1%`) while total duration can differ by a few frames.
- **Real phone recordings:** Variable frame timing, compression noise, and screen glare make real recordings noisier than synthetic Test Lab clips. Treat exported values as starting estimates and inspect the ghost box overlay.

## How to check it by hand

1. Open the live site and click **How it works** in the top bar.
2. Walk through Steps 1–8 and play with each control:
   - Toggle **Uneven timing** vs. **Steady 60 fps** (Step 1) and click a tall amber bar.
   - Drag the sliders in Steps 2–5 and confirm the peak dot, parabola curve, winning size bar, and measured opacity percentage all update immediately.
   - Switch **Raw values** / **0–1 progress** (Step 6).
   - Switch **Spring** / **Bezier** (Step 7) and drag either blue Bezier handle.
   - Toggle **Curve** / **Error** (Step 8).
3. Switch **Light** / **Dark** in the top right and narrow your browser window to phone width (`390 px`) — confirm nothing overflows horizontally.
4. Click **Try a sample clip**, track the card, then return to **How it works** — Steps 1, 6, and 8 now show your own clip.

## 3 questions to check your understanding

1. Why does the **Opacity** step require an empty background frame before it can measure transparency?
2. Why does the **Progress curve** step rescale raw pixel distances to `0 → 1` before comparing bezier and spring curves?
3. When a clip exits off the right side of the screen while still accelerating, why should exported code be labeled as a **Partial** estimate instead of guessing the final distance?
