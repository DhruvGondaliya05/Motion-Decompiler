# 05 — Scale and Opacity Measurement

This guide explains how Milestone 5 measures uniform **scale** (growing or shrinking around an element's centre) and **opacity** (fading between invisible and solid), why opacity refuses to guess without an empty background frame, and what real-world limits apply.

## How it works

```mermaid
flowchart LR
  Ref["Reference box (1.0x, opaque)"] --> Resize["Bilinear template resize (0.2x - 3.0x)"]
  Resize --> Match["Cached scale hill-climb + sub-pixel ZNCC"]
  Match --> Check{"Empty frame marked?"}
  Check -- No --> NotMeasured["opacity: not measured"]
  Check -- Yes --> IRLS["Huber IRLS least-squares alpha"]
  IRLS --> Faint{"Opacity < 8% or faint low score?"}
  Faint -- Yes --> Hold["Hold last reliable x, y, scale; keep opacity"]
  Faint -- No --> Keep["Keep measured x, y, scale, opacity"]
```

## What was built

- **Uniform scale tracking (`src/tracking/scaleOpacity.ts`):** When you tick **Track scale (0.2×–3×)**, each frame resizes the original reference box patch about its centre using bilinear interpolation (always reading from the original reference frame so errors never accumulate), caches the resized search pyramids, hill-climbs around the previous frame's scale, and refines the peak with a 3-point parabola.
- **Fast blank-frame guard:** When an empty background frame is marked, a lightweight strided foreground check skips the expensive 13-scale full-frame sweep on invisible fade-in frames, keeping combined tracking fast (~5–7 seconds instead of > 60 seconds).
- **Least-squares opacity with Huber IRLS:** For each pixel inside the element (at its current sub-pixel position and scale), the app models `observed = alpha * element + (1 - alpha) * background` across RGB channels and solves for `alpha` clamped to `[0, 1]`. It uses **Huber IRLS** (iteratively reweighted least squares) so sharp resampled or compressed edge seams do not drag the estimated opacity toward zero.
- **Honest "not measured" & pose hold:** Without an empty background frame, opacity literally displays **not measured**. With an empty frame marked, frames below `8%` opacity (or below `25%` with low shape confidence `< 65%`, or score `< 45%`) are marked `low-opacity`: position and scale hold the last reliable frame while opacity is still measured for curve fitting.
- **Separate head-motion handling (`src/fitting/signalPrep.ts`):** When an element fades in mid-motion (like `combined`), skipping invisible frames leaves fast-moving frames at the start of `x`, `y`, and `scale`. Instead of taking their median (which would invent a fake midpoint start and turn earlier frames negative), `prepareAxisSignal` checks whether the start/end windows are actually still before taking a median.
- **Monotonic Bezier preference (`src/fitting/fit.ts`):** If the measured dots never genuinely overshoot past `1.0`, the fitter prefers a clean monotonic `[0, 1]` cubic-bezier unless allowing overshoot reduces fit loss by more than 15%.
- **4-axis UI & combined CSS export:** `Progress curve` shows `X`, `Y`, `Scale`, and `Opacity` tabs whenever those axes move, the orange dashed ghost box scales and fades over the video, and CSS export emits `translate:`, `scale:`, and `opacity:` together in `@keyframes` (animated in the live preview via the Web Animations API).

## Why opacity needs an empty background frame

A single translucent frame blends two unknown colours: the element and whatever sits behind it. Without seeing the clean background alone (**Mark empty frame**), the same mid-blue pixel could be a 100%-opaque light-blue card or a 50%-opaque dark-blue card over white. Guessing would violate our honesty rule, so the app shows **not measured** until you point it at an empty frame.

## What can go wrong (honest limits)

- **Invisible launch frames hide early travel:** On `combined` (`cubic-bezier(0.16, 1, 0.3, 1)` fading in from `0%`), the first ~17 ms of sliding and scaling happens while the card is still under 25% opacity. Tracking on visible frames is accurate (`0.04 px` avg / `0.15 px` worst, `0.002×` scale, `0.2%` opacity), and the **opacity** curve matches to `0.67%` worst error — but X, Y, and Scale fits only see frames after the card appears, so comparing them against the full true curve reports `14.11%` (X) and `16.48%` (Scale).
- **Flat exponential tails inflate duration error:** Just like Milestone 4's `bezier-expo`, `scale` (`cubic-bezier(0.22, 1, 0.36, 1)`) achieves `0.99%` worst curve error (`≤ 2%`) while missing duration by `148.7 ms (8.92f)` because the last ~200 ms moves less than a pixel.
- **Non-uniform stretch or rotation:** Version 1 assumes uniform scale about the element's centre and zero rotation. Elements that squash/stretch unevenly or spin are not supported yet.

## Manual check

1. Open **Test Lab** → **Fade (0 → 1 opacity)** → **Generate & open in viewer**.
2. Jump to the last frame (`End`), draw a tight box around the card, and click **Track position**. Confirm **Current opacity** reads **`not measured`**.
3. Jump to Frame 1 (`Home`), click **Mark empty frame**, and click **Track again**. Confirm **Current opacity** transitions from `0%` → `100%`, **Low-opacity held** counts the invisible frames, and the `opacity:` keyframes appear in CSS export.
4. Repeat with **Scale (0.5× → 1×)** and **Combined (slide + scale + fade)** with **Track scale (0.2×–3×)** ticked.

## 3 questions to check your understanding

1. Why does the scale tracker always resize the *original* reference frame instead of resizing the previous frame?
2. What visual symptom would appear on a curve graph if `prepareAxisSignal` took the median of the first 8 visible frames of a fade-in-mid-motion clip?
3. Why did the unweighted least-squares opacity formula pull `0.65` down to `0.59`, and how does Huber IRLS fix it?
