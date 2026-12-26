# Milestone 4: Curve fitting, synced graph, ghost overlay, and CSS export (`v0.1`)

This milestone completes the core loop of Motion Decompiler: drop (or generate) a video, track an element, **fit** its easing curve or spring, **prove** the fit with a synced graph and ghost box, and copy working **CSS code**.

## How it works

```mermaid
flowchart LR
  Raw["Tracked positions (x, y, timestamps)"] --> Prep["Signal prep (no smoothing, drop fast repeats)"]
  Prep --> Bez["Multi-start Nelder-Mead: Cubic-Bezier"]
  Prep --> Spr["Multi-start Nelder-Mead: Spring (m = 1)"]
  Bez --> Pick["Pick Bezier, Spring, or CSS linear()"]
  Spr --> Pick
  Pick --> Proof["Synced curve + error chart + ghost box"]
  Pick --> Export["CSS @keyframes + live Web Animations preview"]
```

## What was built

- **Signal preparation ([signalPrep.ts](../../src/fitting/signalPrep.ts)):** turns pixel positions into `0 → 1` progress using the median of still start/end frames, skips flat no-motion axes, spots round-trip loops, drops duplicate frames only inside fast middle motion (keeping the first timestamp), and **never smooths the data** before fitting.
- **Deterministic optimizer ([nelderMead.ts](../../src/fitting/nelderMead.ts), [rdp.ts](../../src/fitting/rdp.ts), [fit.ts](../../src/fitting/fit.ts)):**
  - Fits `t0` (exact start time between video frames) alongside the curve parameters.
  - Fits both **cubic-bezier** (`x1, y1, x2, y2, t0, duration`) and **spring** (`stiffness, damping, t0`, `mass = 1`, `v0 = 0`) using **Huber loss** (softens rare glitch frames) and normalized parameters so the optimizer converges cleanly.
  - Recommends **Bezier** if its error is within 10% of the spring's and there is at most one overshoot without extra bounce; otherwise recommends **Spring**; if both exceed `2%`, recommends **CSS `linear()`** simplified with **Ramer–Douglas–Peucker**.
  - Detects when **X and Y follow different curves** and exports two nested CSS wrappers (`.motion-x` and `.motion-y`).
- **Visual proof & CSS export ([CurveGraphPanel.tsx](../../src/components/CurveGraphPanel.tsx), [ExportPanel.tsx](../../src/components/ExportPanel.tsx), [VideoStage.tsx](../../src/components/VideoStage.tsx)):**
  - Interactive **Progress curve** (blue measured dots vs orange dashed fitted line) and **Error (difference)** chart—click or drag directly on the graph to scrub the video!
  - Dashed orange **ghost box** overlaid on the original video at the exact same timestamp.
  - **Recording scale (`1× / 2× / 3×`)** and **Slow-motion (`1× / 2× / 4×`)** controls.
  - Copyable CSS `@keyframes` plus a **live CSS preview** driven by the browser's built-in **Web Animations API** (zero external scripts, zero inline `<style>` tags—stays 100% CSP safe).

## Why fit `t0` instead of picking the first moving frame?

An animation almost always begins *between* two video frames. If frame 30 is still at `0 px` and frame 31 is already at `6 px`, the true start happened somewhere between them. Solving for `t0` lets the fitted curve slide left/right between frames to hug the real acceleration curve accurately.

## What can go wrong (and honest misses)

- **Flat exponential tails hurt exact duration:** on `bezier-expo` (`cubic-bezier(0.16, 1, 0.3, 1)`), the card sits within `0.1 px` of its final spot for the last ~60 ms. The fitted *curve* matches to `0.01%`–`0.03%`, **yet** duration missed our 1-frame target by `2.09 frames` (`60 fps`) and `2.64 frames` (`30 fps`). We report those misses openly rather than loosening the target.
- **Different settings, nearly identical curves:** especially on slow, non-bouncy motions, several `(stiffness, damping)` pairs or bezier handles draw almost the same line.
- **Loops and shakes:** version 1 expects a one-way move from A to B; round-trip animations are flagged clearly instead of dividing by near-zero distance.

## How to check it by hand

1. Open `https://dhruvgondaliya05.github.io/Motion-Decompiler/` and click **Try a sample**.
2. Press **`End`**, click **Draw box**, drag a tight box around the blue card, and click **Track position**.
3. Scroll to **Progress curve**—confirm blue measured dots hug the dashed orange spring curve, click anywhere on the graph to scrub the video, and toggle **Error** to see the tiny `±0.05%` residuals.
4. Click **Play** (`Space`) and watch the dashed orange **ghost box** stay right on top of the real card.
5. In **Fit & CSS export**, verify **Spring** is recommended (`k≈300, c≈14`), toggle **Recording scale `2×`** to confirm CSS `translate` halves from `310px` to `155px`, click **Replay** to watch the live CSS preview puck bounce, and click **Copy CSS**.

## Three questions to test understanding

1. Why do we **not** smooth raw tracked measurements before fitting a curve?
2. Why can `bezier-expo` have a `0.01%` curve error and still miss the exact duration by 2 frames?
3. Why does the live CSS preview use the Web Animations API instead of injecting a `<style>` tag?
