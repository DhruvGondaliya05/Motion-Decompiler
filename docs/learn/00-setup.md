# Milestone 0: Project setup and live placeholder

This milestone builds the empty foundation of **Motion Decompiler** so that every future feature is automatically checked and published to a real web address.

## How it works

```mermaid
flowchart LR
  Local["Your computer (commit and push)"] --> GitHub["GitHub repository (main branch)"]
  GitHub --> Build["Automated check: types, tests, build"]
  Build --> Guard["Check CSP tag and subpath exist"]
  Guard --> Pages["GitHub Pages live website"]
```

## What was built

- **Git setup on `main`:** Connected this folder to `https://github.com/DhruvGondaliya05/Motion-Decompiler.git` with repo-local author `Dhruv Gondaliya <gondaliyadhruv05@gmail.com>`.
- **Repository basics:** `.gitignore` (so video files, secrets, and installed packages are never accidentally committed), `LICENSE` (MIT License with `Copyright (c) 2026 Dhruv Gondaliya`), and an initial `README.md`.
- **Minimal web app:** React (draws the interface), Vite (the **bundler** that turns source files into browser-ready files), and **strict TypeScript** (checks data types before the app runs so simple mistakes are caught early).
- **Locked dependency versions:** `package-lock.json` pins exact package versions so GitHub builds the exact same site as your computer.
- **Automated unit tests:** Vitest checks our milestone list helper (`appMeta.ts`), theme preference logic (`theme.ts`), and Content-Security-Policy builder (`security.ts`).
- **Strict privacy rule (CSP):** A **Content-Security-Policy** tag is injected into the built site so the browser itself blocks network requests to other websites. (`blob:` is allowed strictly for local in-memory data created by your own browser tab, needed later for dropped videos and workers.)
- **Output check script:** `scripts/verify-dist.mjs` inspects the built `dist/index.html` after every build to confirm the CSP directives are intact, no unsafe script/style keywords or external URLs slipped in, asset paths use `/Motion-Decompiler/`, and `favicon.svg` exists.
- **Automated publishing:** `.github/workflows/deploy.yml` tells GitHub Actions to run checks on pushes and pull requests to `main`, and deploy to GitHub Pages on pushes to `main` with least-privilege permissions (only the `deploy` job can publish).

## Why do this before building features?

Building the plumbing first saves painful surprises later. If a change breaks type checking, fails a test, drops the privacy rule, or forgets the `/Motion-Decompiler/` subfolder path, GitHub catches it automatically instead of silently publishing a broken site.

## What can go wrong

- **GitHub Pages not enabled yet:** On a brand-new repo, the `deploy` job fails until you turn on **Settings → Pages → Build and deployment → Source: GitHub Actions** once in your browser.
- **Wrong subfolder path:** Because GitHub Pages serves this project at `/Motion-Decompiler/` instead of `/`, forgetting `base: '/Motion-Decompiler/'` in `vite.config.ts` causes a blank white page (missing script and stylesheet files).
- **CSP too loose or too strict:** Leaving out the CSP breaks our privacy guarantee; forgetting to allow local `blob:` URLs later would block users' dropped videos and background workers.
- **Dev server vs. production:** Vite's live-reload server uses inline scripts during local editing, so the strict CSP is added only during `vite build`. Always test the built site with `npm run preview`, not only `npm run dev`.

## How to check it by hand

1. On GitHub, open the repository → **Actions** tab and confirm the latest run is green.
2. Open `https://dhruvgondaliya05.github.io/Motion-Decompiler/` in your browser.
3. Click the **Theme** button in the top right and confirm the page switches cleanly between system, light, and dark neutral grey.
4. Click **Planned milestones** and confirm it expands smoothly (also try pressing `Tab` and `Enter` on your keyboard to verify the visible focus outline).
5. Open your browser's DevTools (**Network** tab), reload the page, and confirm every request goes only to `dhruvgondaliya05.github.io` (zero outside websites).

## Three questions to test understanding

1. Why do we check the site with `npm run preview` instead of only `npm run dev`?
2. What would happen on the live GitHub Pages link if `vite.config.ts` used `base: '/'` instead of `base: '/Motion-Decompiler/'`?
3. What job does the Content-Security-Policy (CSP) tag do for a user who drops a private screen recording into the app later?
