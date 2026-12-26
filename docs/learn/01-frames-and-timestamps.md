# Milestone 1: Frames and real timestamps

This milestone replaces the setup placeholder with the first real tool: drop an `MP4`, `MOV`, or `WebM` screen recording and step through **every single frame** using its real timestamp from the file.

## How it works

```mermaid
flowchart LR
  Drop["Drop MP4 / MOV / WebM"] --> Worker["Background Web Worker"]
  Worker --> Check["Check codec with track.canDecode()"]
  Check --> Packets["Read every real frame timestamp (sorted)"]
  Packets --> Strip["Extract ~24 tiny preview thumbnails"]
  Packets --> Gap["Highlight uneven frame gaps on timeline"]
  Strip --> Stage["Decode 1 full frame on demand and close sample"]
  Stage --> UI["Neutral-grey stage + keyboard stepping"]
```

## What was built

- **Pure timing math ([frameTiming.ts](../../src/video/frameTiming.ts)):** sorts frame timestamps, removes duplicates, calculates exact gaps (`Δt` in milliseconds), detects **variable frame rate** (uneven spacing), and jumps to frames with binary search—never `frameNumber / fps`.
- **Validation & clear messages ([validation.ts](../../src/video/validation.ts)):** checks file types, warns above 10 seconds or above `1920 × 1080` total pixels (so vertical `1080 × 1920` phone clips do not get a false warning), and explains unsupported codecs such as **HEVC** with a clear fix (export as H.264 MP4).
- **Background video decoder ([decoder.worker.ts](../../src/video/decoder.worker.ts)):** uses **Mediabunny** on top of **WebCodecs** inside a Web Worker so the page stays responsive. It builds a small filmstrip (~24 tiny thumbnails), decodes full-resolution frames only on demand, respects rotation metadata, transfers the image to the screen, and closes every video sample inside a `finally` block so memory does not leak.
- **Start screen & Workspace ([StartScreen.tsx](../../src/components/StartScreen.tsx), [VideoStage.tsx](../../src/components/VideoStage.tsx), [Timeline.tsx](../../src/components/Timeline.tsx), [ClipInspector.tsx](../../src/components/ClipInspector.tsx)):** calm neutral-grey viewing mat, tabular numeric readouts, filmstrip scrubber, uneven-gap tick chart, clip inspector, keyboard stepping (`←` `→`, `Shift` ±10, `Home` `End`, `Space`), and real-timestamp playback.
- **Automated browser test ([milestone-1.spec.ts](../../tests/e2e/milestone-1.spec.ts)):** Playwright generates a real WebM clip with uneven frame timestamps inside the test browser, drops it into the built site (with strict CSP active), steps through frames, and checks console errors, network requests, layout, and pixel changes.

## Why real timestamps matter

Real screen recorders almost never produce perfectly even spacing. When your computer is busy, a 60 fps recording can jump from `16.7 ms` to `50 ms` between two frames. If an app assumed every frame was `frameNumber / 60`, measured speeds and easing curves would silently be wrong. Reading the file's real presentation timestamps—and highlighting uneven jumps on the timeline—keeps every measurement honest.

## What can go wrong

- **Unsupported codec (especially HEVC):** iPhone `.mov` files often use HEVC (H.265). Some browsers and laptops cannot decode it in WebCodecs; the app detects this via `videoTrack.canDecode()` and suggests exporting as H.264 MP4.
- **Out-of-order video packets (B-frames):** Compressed H.264 files often store packets in *decode* order instead of *display* order. Sorting timestamps puts them back in the order you see them.
- **Forgetting to close decoded frames:** Each decoded video sample uses real GPU/system memory. Calling `sample.close()` in a `finally` block and `bitmap.close()` when replacing a frame prevents tabs from crashing.
- **Sparse keyframes:** If a screen recorder only writes a full reference image every few seconds, jumping backward frame by frame can feel slower because the browser must decode from the previous keyframe first.
- **HDR / colour shifts:** Some phone clips use 10-bit HDR colour that browsers tone-map differently than your phone screen.

## How to check it by hand

1. Open `https://dhruvgondaliya05.github.io/Motion-Decompiler/`.
2. Drop any non-video file (like a `.txt` or `.png`) and confirm you see a clear error message saying to choose an MP4, MOV, or WebM.
3. Drop a short 2–5 second `.mp4`, `.mov`, or `.webm` screen recording.
4. Confirm the video appears upright inside the neutral-grey viewing mat, and check the **Clip inspector** on the right for container, codec, dimensions, rotation, duration, frame count, and gap summary.
5. Step through frames using **Next / Previous**, `ArrowRight` / `ArrowLeft`, `Shift+Arrow`, `Home`, `End`, and **Play / Pause** (`Space`). Watch the **Timestamp** and **Gap (Δt)** numbers update cleanly without shifting sideways.
6. Check the **Frame timing gaps** bar chart below the filmstrip: uneven jumps light up in orange.
7. Click **Open another clip** to confirm the app returns cleanly to the Start screen without keeping the old video stuck on screen.

## Three questions to test understanding

1. Why does the app never calculate a frame's time as `frameNumber / fps`?
2. Why do we keep only ~24 tiny preview thumbnails in memory instead of storing every full-resolution frame?
3. What happens if a video app forgets to call `sample.close()` after drawing a decoded frame?
