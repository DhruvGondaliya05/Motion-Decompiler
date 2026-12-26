# 06 — GSAP, Motion, and JSON Export

This guide explains how Milestone 6 turns fitted motion data into copy-ready code for **GSAP**, **Motion (`motion/react`)**, and deterministic **JSON**, and how each format runs a real live preview inside the browser without breaking our strict security rules.

## How it works

```mermaid
flowchart LR
  Fit["Fitted Motion (x, y, scale, opacity + choice)"] --> Units["Apply recording scale (1x/2x/3x) & slow-mo (1x/2x/4x)"]
  Units --> CSS["CSS @keyframes (Web Animations API preview)"]
  Units --> GSAP["GSAP CustomEase SVG path (real gsap.fromTo preview)"]
  Units --> Motion["motion/react props (real motion.div preview)"]
  Units --> JSON["Deterministic JSON v1 (Copy & Download Blob)"]
```

## What was built

- **GSAP export (`src/fitting/gsapExport.ts` + `GsapPreviewPuck.tsx`):** Generates `gsap.registerPlugin(CustomEase)`, `CustomEase.create(...)`, and `gsap.fromTo(...)` animating only the properties that moved (`x`, `y`, `scale`, `opacity`).
  - **Cubic-bezier** maps directly to an exact SVG cubic path (`M0,0 C x1,y1 x2,y2 1,1`), including overshoot control points outside `0–1`.
  - **Spring** and **`linear()`** curves are sampled and simplified with Ramer–Douglas–Peucker into a smooth SVG polyline (`M0,0 L... L1,1`) so bounce oscillations play faithfully.
  - **Separate X / Y curves** emit two named `CustomEase` curves and two `gsap.fromTo` calls.
  - The preview lazily loads `gsap@3.15.1` (`30.8 kB` gzip) locally and runs the real library.
- **Motion export (`src/fitting/motionExport.ts` + `MotionPreviewPuck.tsx`):** Generates React JSX importing `{ motion } from "motion/react"` with `initial`, `animate`, and `transition`:
  - **Spring:** `{ type: "spring", stiffness, damping, mass: 1 }`. When a clip was recorded in slow motion by factor `S` (`2×` or `4×` slower), real-world speed is `S×` faster, so stiffness scales by `S²` and damping scales by `S` — preserving the exact bounce ratio (`ζ`).
  - **Cubic-bezier:** `{ duration, ease: [x1, y1, x2, y2] }`.
  - **`linear()` fallback:** Keyframe arrays paired with `ease: "linear"` and `times: [...]`.
  - **Separate X / Y curves:** Value-specific `transition={{ x: ..., y: ... }}`.
  - The preview lazily loads `motion@15.0.3` (`35.4 kB` gzip) locally and renders a real `<motion.div>`.
- **JSON export (`src/fitting/jsonExport.ts`):** Outputs a deterministic `schemaVersion: 1` JSON document (no clock timestamps or random IDs, so identical inputs produce identical bytes) with settings, clip metadata, every frame's real timestamp and measurements (`opacity: null` when unmeasured), all fitted models, and error comparisons (plus ground truth for Test Lab clips). Includes **Copy JSON** and **Download JSON** via a local browser `Blob`.

## Why bundle GSAP and Motion locally?

Our Content-Security-Policy blocks loading scripts from external CDNs. Bundling `gsap` and `motion` as lazy-loaded local chunks keeps the main viewer light, preserves zero network requests, and proves in real Chromium tests that the exported code actually plays as expected.

## License notes

- **`gsap` (`3.15.1`):** Uses the GSAP Standard "No Charge" license (free for personal and commercial use; prohibits competing no-code visual builders, which does not apply to a video-measurement tool).
- **`motion` (`15.0.3`):** MIT License.

## What can go wrong (honest limits)

- **GSAP springs use sampled paths, not a native physics spring:** GSAP tweens are duration-based, so a fitted spring is baked into a `CustomEase` SVG path matching the fitted settle duration. The original `stiffness` and `damping` numbers stay in a comment above the code.
- **Large slow-mo factors produce very stiff springs:** At `4×` slow-motion recovery, spring stiffness multiplies by `16×` (which is physically accurate if the original recording was truly slowed `4×`).
- **Separate X / Y curves on compact preview tracks:** The horizontal preview track previews the X curve on CSS/GSAP so the puck stays inside the 44 px track; the Motion preview runs both value-specific transitions.

## Manual check

1. Open the live site, click **Try a sample** (`Spring (bouncy)`), jump to the last frame (`End`), box the card, and click **Track position**.
2. Click through **CSS**, **GSAP**, **Motion**, and **JSON** tabs and hit **Replay** on each — confirm the puck animates cleanly every time.
3. Toggle **Slow-motion `2×`** on the **Motion** tab — confirm `stiffness` jumps to `4×` its `1×` value (`300 → ~1200`) and `damping` doubles (`14 → ~28`).
4. Toggle **Recording scale `2×`** on the **GSAP** tab — confirm `x:` halves (`310 → ~155`).
5. On **JSON**, click **Download JSON** and confirm the file contains `"schemaVersion": 1` and `"opacity": null`.

## 3 questions to check your understanding

1. Why does speeding up a slow-motion spring by `2×` multiply `stiffness` by `4` instead of `2`?
2. Why does the JSON export omit a `"createdAt"` clock timestamp?
3. How does `CustomEase` represent an overshoot curve versus a bouncing spring?
