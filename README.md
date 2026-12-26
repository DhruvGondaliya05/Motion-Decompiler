# Motion Decompiler

A browser-only tool that turns a short screen recording of a UI animation into measured motion data and code, with no uploads or API keys.

**Live site:** https://dhruvgondaliya05.github.io/Motion-Decompiler/

## Status

**Milestone 0 (project setup):** Placeholder page, strict TypeScript checks, automated tests, Content-Security-Policy, and GitHub Pages deployment pipeline.

Video loading, tracking, curve fitting, and code export come in later milestones. See [SPEC.md](./SPEC.md) for the full plan and [docs/learn/00-setup.md](./docs/learn/00-setup.md) for a plain-English walkthrough of Milestone 0.

## Run locally

```bash
npm ci
npm run dev
```

Run checks and build the production site:

```bash
npm run typecheck
npm test
npm run build
npm run preview
```

## Privacy

Everything runs locally in your browser. The production build includes a strict Content-Security-Policy that blocks network requests to other origins (`blob:` is allowed only for local in-memory files created inside your browser, such as dropped videos and background workers).

## How it was built

AI-assisted, built with Antigravity following `SPEC.md` and `AGENTS.md`.
