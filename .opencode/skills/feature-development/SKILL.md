---
name: Pls Fix PDF feature development
description: Implement or change a Pls Fix PDF feature end-to-end - store state, tool panel, PDF job, worker job, downloads, activity, accessibility, and tests.
---

# Feature development

Use this when adding a tool capability, changing a panel, or extending the
workspace. The goal is a complete vertical slice that keeps the local-only
guarantee.

## Before writing code

1. Read `../../context/architecture.md` and
   `../../context/pdf-pipeline.md` (or `design-system.md` for UI-only work).
2. Find the closest existing flow and copy its structure:
   - simple export/edit → `organize` / `watermark`
   - multi-output → `split`
   - raster → `compress`
   - two-way conversion → `convert`
   - form/signature → `fill-sign`
3. Decide where state belongs:
   - source bytes/pages → `useDocumentsStore`
   - tool UI → local `useState` or `useEditorStore`
   - persisted default → `usePreferencesStore`
   - progress → `useProcessingStore`
4. Sketch the empty, ready, processing, success, and error states.

## Workflow

### 1. Domain and protocol

- Add or extend types in `src/lib/pdf/types.ts` if the workspace needs them.
- Add the job payload and union member in `src/lib/pdf/worker-protocol.ts`.
- Keep payloads transferable: `ArrayBuffer` for bytes, plain JSON otherwise.

### 2. Worker

- Implement the runner in `src/workers/pdf.worker.ts`.
- Wire it into the exhaustive `runJob` switch.
- Report progress with `{ phase, completed, total }`.
- Call `assertNotCancelled(job.id)` inside loops.
- Use `saveDocument`/`applyMetadata` so output naming and size reporting stay
  consistent.

### 3. Action

- Add the orchestration function in `src/lib/pdf/actions.ts`.
- `requireWorkspace()` → build job → `execute(...)` → `deliver(...)`.
- `deliver` handles download, activity, toast, and returns outputs.
- Catch with `reportError`; never swallow.

### 4. UI

- Put the panel in `src/components/tools/<tool>-panel.tsx`.
- Compose with `PanelSection`, `Segmented`, `SelectField`, `RangeField`,
  `BaseNameField`, and `PageCountHint`.
- Use `useBaseName` for output names and `useProcessingStore` to disable while
  busy.
- Call `close?.()` after starting a job when the inspector should dismiss on
  mobile.
- Add the tool to `TOOLS` / `ToolPanel` only if it is genuinely new.

### 5. Tests

- Unit-test pure helpers (ranges, anchors, formatting, payload mapping).
- Add a Playwright case that uploads a fixture and asserts the output with
  `pdf-lib` or `fflate`.
- Verify it passes alone and in the full suite.

### 6. Finish

```bash
pnpm lint
pnpm typecheck
pnpm test
pnpm build
pnpm e2e
```

## Checklist

- [ ] No network, upload, database, or IndexedDB introduced.
- [ ] No PDF/image bytes written to `localStorage`.
- [ ] Worker payloads are transferable and copied before posting.
- [ ] Progress and cancellation work.
- [ ] Errors surface as toasts with actionable copy.
- [ ] Empty state disables the primary action.
- [ ] Keyboard and screen-reader paths work.
- [ ] Light and dark mode look right.
- [ ] Test coverage added.
