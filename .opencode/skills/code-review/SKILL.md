---
name: Pls Fix PDF code review
description: Review a Pls Fix PDF diff before commit - local-only privacy, PDF pipeline, state, Base UI, design tokens, accessibility, tests, and build.
---

# Code review

Review the diff, not just the happy path.

## Run

```bash
pnpm lint
pnpm typecheck
pnpm test
pnpm build
pnpm e2e          # for behavior changes
```

Do not approve with known failures.

## Blocking checks

- [ ] `pnpm verify` passes; `pnpm e2e` passes for behavior changes.
- [ ] No API route, server action, database, IndexedDB, upload, or network call
      for user files.
- [ ] No PDF/image bytes, signatures, or preview URLs in `localStorage`.
- [ ] No `any`, `as unknown as`, or non-null assertions to silence types.
- [ ] Worker protocol updated with the job; the exhaustive switch compiles.
- [ ] Input buffers are copied/transferred correctly.
- [ ] Cancellation and progress still work.
- [ ] Cleanup: tasks destroyed, object URLs revoked, selections pruned.
- [ ] Base UI composition is correct (`render`, controlled props).
- [ ] Design tokens only; no raw colors or palette classes in product UI.
- [ ] Toasts do not cover the inspector action.
- [ ] Empty/processing/error states handled.
- [ ] Accessibility: labels, focus, Escape, aria-pressed, reduced motion.
- [ ] Tests added or the manual check is explained.
- [ ] Commit follows Conventional Commits.

## PDF-specific review

- Does the job handle rotated pages and mixed page sizes?
- Are encrypted PDFs rejected with a clear message?
- Does rasterization clamp DPI/canvas size?
- Does optimize keep the original when the result is larger?
- Does form fill refuse multi-source/flatten cases correctly?
- Are output names sanitized and unique?

## Privacy-specific review

- Grep for `fetch(`, `XMLHttpRequest`, `indexedDB`, `localStorage`, `FormData`,
  and `navigator.sendBeacon` in the diff. Each hit must be justified and must
  not carry user files.
- Confirm new persisted fields have a zod schema and a safe fallback.
- Confirm the privacy dialog copy still matches reality.

## Test review

- Is the behavior covered by a unit test or a Playwright spec?
- Does the spec assert the produced bytes, not just a download event?
- Are fixtures valid and regenerated?
- Does the spec pass alone and in the suite?

## Non-blocking notes

Leave pre-existing drift out of the diff unless the task is to fix it. Point it
out in review instead of expanding scope.
