# Motion Decompiler

A browser-only tool that turns a short screen recording of a UI animation into measured motion data and code, with no uploads or API keys.

**Live site:** https://dhruvgondaliya05.github.io/Motion-Decompiler/

## Status

**Milestone 2 (Test Lab clip generator):** Generate 16 known-value animation videos right in your browser (easing curves, bouncy/critical/heavy springs, scale, fade, combined, small element, textured background, 30 fps, uneven frame timing, and strong compression), download the video or ground-truth JSON, or open straight into the Milestone 1 frame-accurate viewer. Also adds the **Try a sample** button on the Start screen.

Element tracking, curve fitting, code export, and automated recovered-vs-true error tables come in Milestones 3–7. See [SPEC.md](./SPEC.md), [docs/learn/01-frames-and-timestamps.md](./docs/learn/01-frames-and-timestamps.md), and [docs/learn/02-test-lab.md](./docs/learn/02-test-lab.md).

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
