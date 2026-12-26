# Motion Decompiler

A browser-only tool that turns a short screen recording of a UI animation into measured motion data and code, with no uploads or API keys.

**Live site:** https://dhruvgondaliya05.github.io/Motion-Decompiler/

## Status

**Milestone 1 (load and frame viewer):** Drop an MP4, MOV, or WebM recording to decode frames inside a Web Worker with Mediabunny/WebCodecs, view exact presentation timestamps, detect uneven frame gaps (variable frame rate), respect rotation metadata, and step through every frame by mouse or keyboard.

Sample clip generation (Test Lab), element tracking, curve fitting, and code export come in Milestones 2–7. See [SPEC.md](./SPEC.md) and [docs/learn/01-frames-and-timestamps.md](./docs/learn/01-frames-and-timestamps.md).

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
