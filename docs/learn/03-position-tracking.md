# Milestone 3: Position tracking and manual correction

This milestone turns Motion Decompiler into a real measuring tool: draw a tight box around one moving element on a resting frame, and the app tracks its exact `(x, y)` centre across every frame in the clip—even between whole pixels.

## How it works

```mermaid
flowchart LR
  Box["Draw tight box on resting frame"] --> Detail["Detail check (reject flat solid box)"]
  Detail --> Pyr["Build RGB template + coarse-to-fine pyramid"]
  Pyr --> Pass["Track forward sequentially + backward in small chunks"]
  Pass --> Match["RGB ZNCC match + velocity guess + full-frame fallback"]
  Match --> Sub["Fit parabola through 3 scores for sub-pixel offset"]
  Sub --> UI["Box overlay, trail, confidence strip, red warnings"]
  UI --> Fix["Drag any wrong frame → lock anchor → re-track"]
```

## What was built

- **Pure RGB tracking math ([image.ts](../../src/tracking/image.ts), [zncc.ts](../../src/tracking/zncc.ts), [errorMetrics.ts](../../src/tracking/errorMetrics.ts)):**
  - **Zero-mean normalised cross-correlation (ZNCC)** across red, green, and blue with **separate per-channel averages** (so flat tinted walls always score zero and a red element on an equal-brightness green background still tracks cleanly).
  - **Coarse-to-fine image pyramid:** searches a shrunken version first for speed, then refines back down to full sharpness.
  - **Velocity prediction using real timestamps** (`dx / dt`), plus a **full-frame fallback** when local confidence dips below `0.72`.
  - **Sub-pixel parabola refinement:** fits an arch through the best score and its two neighbours, guarding against flat peaks and clamping the offset to `[-0.5, +0.5]` px.
  - **Optional empty background mask:** ignores box pixels matching an optional marked empty frame (useful for rounded corners over busy backgrounds).
  - **Partial edge handling:** keeps measuring when an element slides partly past the frame edge as long as at least 50% remains visible.
- **Background worker tracking ([decoder.worker.ts](../../src/video/decoder.worker.ts)):** reuses the already-open video, tracks forward one frame at a time and backward in memory-safe chunks, closes every decoded sample in `finally`, and supports **Cancel**.
- **Interactive workspace ([VideoStage.tsx](../../src/components/VideoStage.tsx), [TrackingPanel.tsx](../../src/components/TrackingPanel.tsx), [Timeline.tsx](../../src/components/Timeline.tsx)):** zoom (`Fit` / `100%` / `200%`), box drawing, motion trail toggle, thin timeline confidence strip (green = reference, blue = confident, purple = manual fix, red = low confidence `< 0.65`), click-drag manual correction + **Re-track from frame**, and automatic **Measured vs. true** error card on Test Lab clips.

## Why compare against the original reference frame?

If you matched frame 2 to frame 1, frame 3 to frame 2, and so on, tiny half-pixel mistakes would pile up until the box drifted completely off the element (**drift**). Comparing every frame directly against your original crisp reference box stops drift cold.

## What can go wrong

- **Flat featureless boxes:** a solid-colour patch has no edges to lock onto, so the app rejects it and asks you to include a border or inner detail.
- **Scale, opacity, or shape changes:** Milestone 3 tracks fixed-size position only. Elements that grow/shrink, fade to invisible, or morph will be handled in Milestone 5 (or flagged in red when confidence drops).
- **Motion blur and real phone recordings:** our Test Lab clips are clean synthetic videos (`0.05–0.19 px` worst error). Real screen recordings with heavy blur, rounded corners over changing backgrounds, or strong compression ringing will produce larger errors—watch the red confidence strip and drag any bad frame to fix it.

## How to check it by hand

1. Open `https://dhruvgondaliya05.github.io/Motion-Decompiler/` and click **Try a sample**.
2. Press **`End`** to jump to the last resting frame (`Frame 121 / 121`).
3. Click **Draw box**, drag a tight rectangle around the blue card (leave just a few pixels around its white border).
4. Click **Track position**. In under a second, watch **Measured vs. true** appear with real average and worst pixel errors (should show **`PASS (≤ 1 px)`**!).
5. Step backward with **`Home`** / **`Play`** (`Space`) and watch the blue box and motion trail hug the bouncing card.
6. Test **manual correction:** stop on any middle frame, drag the blue box slightly off the card—it turns purple (**Manual**), the error card honestly flips to **MISS**, and **Re-track from frame** appears.
7. Test **flat-box rejection:** click **Redraw box**, drag a rectangle over empty grey grid background, click **Track position**, and confirm the app asks you to include an edge.

## Three questions to test understanding

1. Why do we compare every video frame against the **original reference frame** instead of the previous frame?
2. Why does the tracker subtract separate averages for red, green, and blue instead of one combined average?
3. What job does the **sub-pixel parabola** do after we find the best whole-pixel match?
