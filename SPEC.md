# Motion Decompiler: product and engineering spec

## 1. What we are building

A web app that turns a short screen recording of a UI animation into code.

The user drops a 2–5 second clip, draws a box around one element, and gets:

- its measured position, scale and opacity over time
- a fitted easing curve (cubic-bezier) or spring (stiffness, damping, mass)
- code for CSS, GSAP and Motion (formerly Framer Motion)
- a visual overlay and error numbers showing how closely the result matches

Everything runs in the browser. No upload, no account, no API key, no AI model at runtime. The same input always gives the same output.

**What it is not:** it does not recreate artwork or layouts, and it cannot recover the author's original code. It estimates motion from pixels. For a live web page, browser DevTools can read the real values; this tool is for when all you have is a video (a native app, a phone recording, a design prototype).

## 2. How it differs from existing tools

Checked in December 2026. Re-check before publishing these claims.

| Tool | How it works | Our difference |
|---|---|---|
| woodlats/animation-video-to-code | Samples at 10 fps, measures optical flow, fits curves, also needs a Gemini API key | Every frame with its real timestamp; no key, no upload |
| KumarSashank/motiscope | Plugin for coding agents using Python and ffmpeg; measures timing, estimates magnitudes from frames | Standalone web page; user picks the exact element; position measured per frame |
| AnimSpec | An AI model reads the uploaded video | Deterministic math; error is shown |
| Capture Motion extension | Reads animations from a live web page | Works from video, including native apps. Theirs is better for live web pages |

Do not write "better than X" anywhere unless our own benchmark shows it on the same clips.

## 3. Technology

| Need | Choice | Reason |
|---|---|---|
| Language | TypeScript, strict mode | Catches mistakes the AI would otherwise ship |
| App | Vite + React | Static site, no server |
| Video decoding | Mediabunny (on top of WebCodecs) | Gives every frame with an accurate timestamp; a `<video>` element can skip frames |
| Heavy work | Web Worker | The interface stays responsive |
| Tracking and fitting | Our own TypeScript | Small, testable, explainable. OpenCV.js is large and more than we need |
| Charts and overlay | SVG and Canvas | No heavy chart library |
| Tests | Vitest (math), Playwright (browser flow) | |
| Hosting | GitHub Pages, deployed by GitHub Actions | Free, and the link goes on the portfolio |

No backend. No WASM in version 1: add it only if profiling shows the tracker is too slow. Install current stable versions and commit the lockfile. Check the current Mediabunny docs before using its API.

## 4. Pipeline

### 4.1 Load
- Accept MP4, MOV, WebM. Warn above 10 seconds or 1080p.
- Check `canDecode()`. If the codec is unsupported (HEVC can be), say so and suggest exporting as H.264.

### 4.2 Decode
- Read every frame with its real timestamp. Screen recordings often have a variable frame rate, so **never compute time as frameNumber / fps**.
- Respect rotation metadata.
- Do not keep all frames as full-colour images (5 s of 1080p60 is about 2.5 GB). Keep small previews, decode full frames on demand, and close every decoded sample after use.

### 4.3 Select
- The user scrubs to the frame where the element is fully visible and **at rest** (usually the end) and draws a tight box. This frame is the reference: scale = 1, opacity = 1.
- Reject a box with almost no detail (flat colour) and ask the user to include an edge.
- Optional: the user marks an "empty" frame where the element is absent, used as the background.

### 4.4 Track position
- Template matching with zero-mean normalised cross-correlation (ZNCC) against the reference patch:
  `score = Σ(T−T̄)(I−Ī) / sqrt(Σ(T−T̄)² · Σ(I−Ī)²)`
- Always compare with the original reference, never the previous frame, to avoid drift.
- Predict the next position from recent velocity, search around it, coarse-to-fine on an image pyramid. If the score is poor, search the whole frame.
- Sub-pixel position: fit a parabola through the best score and its two neighbours on each axis: `offset = (s₋₁ − s₊₁) / (2·(s₋₁ − 2s₀ + s₊₁))`.
- Track forward and backward from the reference frame.
- If there is a background frame, ignore box pixels that match the background (masked matching).
- Each frame has a confidence score. Low-confidence frames show in red. The user can drag the box to correct one and re-track from there. Never silently guess.

### 4.5 Track scale
- At each position, try the reference resized around the previous scale, then refine with the same parabola method. Allow 0.2× to 3×.
- Version 1 supports uniform scale about the element's centre. Say so in the interface.

### 4.6 Measure opacity
- Model: `observed = α·element + (1−α)·background`.
- Least squares: `α = Σ(O−B)(T−B) / Σ(T−B)²`, clamped to 0–1.
- Needs a background. Without one, show "not measured". Do not invent a value.
- When α is very low the element cannot be located. Mark those frames and hold the nearest reliable position.

### 4.7 Prepare the signal
- For each property: `progress = (value − start) / (end − start)`. Ignore properties that do not change beyond the noise level.
- Estimate noise from still frames. Detect first movement and final settle relative to that noise.
- Detect repeated frames in the middle of fast motion (a 30 fps animation recorded at 60 fps) and drop the repeats. Do not drop near-still frames at the end of a spring.
- Do not smooth the data before fitting; smoothing changes the easing.

### 4.8 Fit
The true start usually falls between two frames, so **start time t0 is a fitted value**, not the first moving frame.

**Bezier:** fit x1, y1, x2, y2, t0, duration. x1 and x2 stay in 0–1; y1 and y2 in −1 to 2.

**Spring** (mass fixed at 1, because only the ratios can be recovered from motion). With `ω₀ = √k`, `ζ = c / (2√k)`, initial velocity v₀ (0 by default):
- ζ < 1: `p = 1 − e^(−ζω₀t) [cos(ω_d t) + ((ζω₀ − v₀)/ω_d) sin(ω_d t)]`, `ω_d = ω₀√(1−ζ²)`
- ζ = 1: `p = 1 − (1 + (ω₀ − v₀)t) e^(−ω₀t)`
- ζ > 1: `p = 1 − (A e^(r₁t) + B e^(r₂t))`, `r = −ω₀(ζ ∓ √(ζ²−1))`, `A = (−v₀ − r₂)/(r₁ − r₂)`, `B = 1 − A`
- Starting guess from overshoot M: `ζ = −ln M / √(π² + ln² M)`, and time of first peak = π/ω_d.

**Method:** Nelder–Mead with several fixed starting points (deterministic), Huber loss on progress error.

**Choosing:** show both results with their errors. Recommend bezier if its error is within 10% of the spring's and there is at most one overshoot. If both errors exceed 2% of the distance (bounce, multi-step), recommend the measured curve as CSS `linear()`, simplified with Ramer–Douglas–Peucker.

Say in the interface that different settings can produce nearly identical curves.

### 4.9 Real-world units
- **Recording scale** (1×, 2×, 3×): phone and high-density screens record more pixels than CSS pixels. Divide distances by this.
- **Slow-motion factor:** if the animation was slowed while recording, correct the duration.
- If X and Y need different curves, say so and export two nested wrappers.

### 4.10 Export
- **CSS:** `@keyframes` using `translate`, `scale`, `opacity`, with `cubic-bezier()` or `linear()`.
- **GSAP:** `gsap.fromTo` with `CustomEase`.
- **Motion:** `{ type: "spring", stiffness, damping, mass: 1 }` or `{ duration, ease: [x1,y1,x2,y2] }`.
- **JSON:** raw measurements, fit, error, settings.
Every export has a copy button and a live preview. Test that exported CSS, played in a browser, matches the fitted curve.

### 4.11 Proof
- Overlay a ghost box driven by the fitted curve on the original video, on the same timestamps.
- Chart measured points against the fitted curve, plus the difference.
- Show average and worst error in pixels and in percent. No invented "match score".

## 5. Test Lab (build this before the tracker)

A page that draws animations with **known** values on a canvas, encodes them to video in the browser with exact timestamps, runs them through the full pipeline and compares recovered with true values.

Cases: linear, ease, ease-in-out, custom beziers, springs (bouncy, critical, heavy), scale, fade, combined, small element, textured background, 30 and 60 fps, uneven frame timing, strong compression.

Targets for clean clips (targets, not promises):
- position error ≤ 1 px
- duration within one frame
- fitted curve within 2% of the true curve
- spring stiffness and damping within 10%

Never loosen a target, special-case a test or hard-code a value to make it pass. Report the real numbers, including failures. Also keep a few real screen recordings and report them separately, because synthetic clips are easier.

## 6. Screens

1. **Start:** drop zone, a "try a sample" button (generated in the browser), and a short recording guide: hold still for half a second before and after, one animation per clip, do not zoom or scroll while it plays, record at 60 fps if possible.
2. **Workspace:** video stage with the box, frame-accurate timeline, curve graph synced to the scrubber, result and code panel.
3. **How it works:** see section 7.
4. **Test Lab:** section 5.

Design: a calm measuring instrument. Neutral grey around the video so its colours read correctly. One colour for measured data, another for fitted, also distinguished by line style. The synced curve graph is the memorable element. Light and dark themes, keyboard frame stepping, visible focus, plain sentence-case labels. No marketing hero, no decorative gradients.

## 7. Making the mechanics understandable

The owner does not read code and wants to understand every mechanism.

**In the app, "How it works"** uses the user's own clip (or the sample). Each step has a picture, one control to play with, and under 80 words of plain English:

1. Frames and timestamps: a strip showing uneven gaps
2. Matching: a heat map of where the element most likely is
3. Sub-pixel: the three scores and the parabola
4. Scale: a bar for each size tried
5. Opacity: a slider blending element and background
6. Progress curve: positions turning into a 0–1 graph
7. Spring and bezier: sliders that move a dot
8. Error: overlay and difference chart

**In the repo, `docs/learn/`:** one short page per milestone with a Mermaid diagram, what was built, why, what can go wrong, how the owner can check it by hand, and three questions to test understanding.

## 8. Privacy

The video never leaves the device. No analytics. Add a Content-Security-Policy that blocks requests to other origins, so the claim can be verified.

## 9. Milestones

Each one ends with: tests passing, `docs/learn/` page written, commit, push, a short plain-English report, then **stop and wait for approval**.

| # | Deliverable | Done when |
|---|---|---|
| 0 | Project, CI, deploy | A placeholder page is live on GitHub Pages |
| 1 | Load and frame viewer | Every frame and real timestamp can be stepped through |
| 2 | Test Lab clip generator | Known-value clips can be generated and loaded |
| 3 | Position tracking and manual correction | Position target met in the Test Lab |
| 4 | Fitting, graph, overlay, CSS export | A full run works end to end. Release v0.1 |
| 5 | Scale and opacity | Test Lab cases pass or failures are documented |
| 6 | GSAP, Motion, JSON export | Each export plays correctly |
| 7 | How it works page, README, accuracy table | A stranger can use it without help. Release v1.0 |

Later, not now: rotation, several elements and stagger, non-uniform scale, width and corner radius.

## 10. GitHub

- Small commits with clear messages (`feat:`, `fix:`, `test:`, `docs:`), pushed after each working step.
- MIT license, `.gitignore`, no secrets, no personal or third-party recordings in the repo.
- README: one-line description, live link, demo GIF, how to use, how it works (diagram), accuracy table with real results, comparison table, honest limits, how it was built (AI-assisted, with Antigravity).

## 11. Known limits to state openly

Only one element at a time. Fails or weakens with: flat featureless elements, elements that change shape or content while moving, rotation, heavy blur, very small or nearly invisible elements, scrolling or moving backgrounds, very fast animations with few frames. Screen recorders add timing jitter and compression noise, so results are estimates.
