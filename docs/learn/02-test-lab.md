# Milestone 2: Test Lab clip generator

Before building the motion tracker, we built a **Test Lab** that creates videos whose exact motion we *already know*. That way, once we start measuring pixels in Milestones 3–5, we can grade our own math honestly instead of guessing.

## How it works

```mermaid
flowchart LR
  Case["Pick 1 of 16 presets"] --> Math["Pure curve / spring math"]
  Math --> Truth["Exact timestamps + ground-truth JSON"]
  Math --> Draw["Deterministic canvas renderer"]
  Draw --> Encode["Mediabunny VideoEncoder (MP4 or WebM)"]
  Encode --> Viewer["Open straight in Frame Viewer"]
  Encode --> Files["Download video + truth JSON"]
```

## What was built

- **Exact curve and spring math ([curves.ts](../../src/lab/curves.ts)):** pure functions for linear motion, CSS `cubic-bezier(x1, y1, x2, y2)` (handles overshoot and vertical handles safely), and all three damped spring regimes (bouncy, critical, heavy) with `t < t0` clamped to `0`.
- **16 repeatable test cases ([cases.ts](../../src/lab/cases.ts)):** linear, ease, ease-in-out, custom overshoot bezier, fast-out expo bezier, bouncy/critical/heavy springs, scale (`0.5× → 1×`), fade (`0 → 1`), combined (slide + scale + fade), tiny `24 px` element, textured background, `30 fps`, uneven frame timing (variable frame rate), and low-bitrate strong compression. Every case includes `0.5 s` still padding at both ends.
- **Deterministic canvas renderer ([render.ts](../../src/lab/render.ts)):** draws a crisp, high-contrast UI card with sharp inner details (so future tracking has edges to lock onto) over a clean or seeded textured background.
- **In-browser video encoder ([generator.ts](../../src/lab/generator.ts)):** uses Mediabunny's `CanvasSource` and `VideoEncoder` to write real `MP4` (H.264) files when the browser supports H.264 encoding, falling back automatically to `VP9` or `VP8` `WebM` otherwise.
- **Test Lab screen & "Try a sample" button ([TestLabScreen.tsx](../../src/components/TestLabScreen.tsx), [CurvePreviewSvg.tsx](../../src/components/CurvePreviewSvg.tsx), [StartScreen.tsx](../../src/components/StartScreen.tsx)):** live preview canvas, true progress curve SVG synced to the animation, Download buttons (video + ground-truth JSON), and a one-click **`Try a sample`** button (`spring-bouncy`) right on the Start screen.
- **Automated tests ([curves.test.ts](../../src/lab/curves.test.ts), [cases.test.ts](../../src/lab/cases.test.ts), [milestone-2.spec.ts](../../tests/e2e/milestone-2.spec.ts)):** unit tests verify every curve regime and determinism; Playwright tests `"Try a sample"`, all 16 Test Lab cases, Dark/Light/mobile layout, and opening a freshly generated uneven-timing video inside the Frame Viewer.

## Why build the Test Lab *before* the tracker?

When you only test on random screen recordings, you never know whether a 2-pixel wobble came from your tracking code, the screen recorder dropping frames, or compression noise. With known ground truth, we can test one problem at a time—clean first, then uneven timing, tiny elements, textured backgrounds, and heavy compression—and report real error numbers honestly.

## What can go wrong

- **Missing `VideoEncoder` in older browsers:** older Safari (before version 26) and Firefox for Android cannot encode videos in the browser. The app checks first and shows a plain-English error instead of crashing.
- **H.264 encoding missing in some environments:** automated headless Chromium builds often omit H.264 encoding, so automatic fallback to `VP9` / `VP8` WebM keeps both Test Lab and CI working.
- **Low-bitrate clamping:** some hardware encoders ignore very low bitrate requests (like `140 kbps` on the *Strong compression* case) and output a cleaner, larger file than requested. That is why the UI shows the actual output file size and format honestly.
- **Floating-point edge near critical damping (`ζ = 1`):** right at `ζ = 1`, the bouncy and heavy spring equations divide by almost zero. A tiny tolerance band (`|ζ - 1| < 1e-4`) switches cleanly to the critical formula.

## How to check it by hand

1. Open `https://dhruvgondaliya05.github.io/Motion-Decompiler/`.
2. Click **Try a sample** on the Start screen—watch it generate `spring-bouncy` right in your browser and open it in the Frame Viewer with the blue **Test Lab · ground truth attached** card on the right.
3. Step forward with `Shift + →` or press **Play** (`Space`) to watch the card overshoot and bounce back to rest.
4. Click **Test Lab** in the top navigation bar. Click through **Custom bezier (overshoot)**, **Spring (bouncy)**, **Spring (heavy)**, **Fade**, and **Uneven frame timing** to compare the live animation with the curve chart.
5. Select **Uneven frame timing** and click **Generate & open in viewer**—confirm the **Clip inspector** reads **Variable rate** and orange ticks appear on the timeline gap chart.
6. Click **Download video** and **Download truth JSON** to inspect the real encoded file and exact per-frame numbers on your computer.

## Three questions to test understanding

1. Why do we build the Test Lab *before* building the element tracker?
2. Why does the generator use a *seeded* random generator instead of `Math.random()` for textures and uneven frame timing?
3. What is the difference between a **bouncy**, **critical**, and **heavy** spring?
