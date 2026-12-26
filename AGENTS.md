# Project rules: Motion Decompiler

`SPEC.md` is the source of truth. Read it before planning any work.

## The owner
The owner does not read code. Explain in plain English: what you did, why, how to check it by hand, and what is still wrong. Define any technical word the first time.

## How to work
- One milestone at a time (SPEC.md section 9). Show a plan first, wait for approval, and stop when the milestone is done.
- If the spec is wrong or impossible, say so and propose a change. Do not quietly do something else.
- Check current official docs before using a library API.

## Honesty
- Never fake, hard-code or special-case results to pass a test. Never loosen an accuracy target without asking.
- If a value cannot be measured, the app shows "not measured".
- Report failures and limits plainly. Do not say something works until you have run it.

## Code
- TypeScript strict. Keep tracking and fitting math in pure functions, separate from the interface, with unit tests.
- Heavy work runs in a Web Worker. Close every video sample after use.
- Time always comes from frame timestamps, never from frame number / fps.
- No backend, no analytics, no network requests carrying user data.
- Add as few dependencies as possible, use stable versions, commit the lockfile.

## Verifying
Before reporting a milestone as done: run type check, tests and build, then open the app in the browser and use the new feature. Include screenshots in the walkthrough.

## Git
- Commit small working steps with clear messages and push.
- Never force-push or rewrite history. Never commit secrets or personal video files.
- Ask before deleting files or running anything destructive.
