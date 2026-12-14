---
name: Pls Fix PDF pipeline
description: Work on the pdf.js and pdf-lib pipeline in Pls Fix PDF - previews, rasterization, Comlink worker jobs, transfers, cancellation, compression, forms, and errors.
---

# PDF pipeline

Use this for any change to `src/lib/pdf/pdfjs.ts`, `src/lib/pdf/actions.ts`,
`src/workers/pdf.worker.ts`, or `worker-protocol.ts`.

Read `../../context/pdf-pipeline.md` for the full reference.

## Invariants

- pdf.js runs on the main thread; pdf-lib runs in the Comlink worker.
- UI code calls `actions.ts` only.
- Source bytes stay in `useDocumentsStore` as `Uint8Array`; jobs receive copied
  `ArrayBuffer`s.
- Outputs are transferred back with `Comlink.transfer`.
- Every job reports progress and can be cancelled between pages.
- pdf.js documents are destroyed through their loading task, not
  `PDFDocumentProxy.destroy` (does not exist in v6).

## Checklist

### pdf.js

- [ ] Reuse `loadPdfDocument` (keyed by source id) instead of calling
      `getDocument` directly.
- [ ] Configure `cMapUrl`, `standardFontDataUrl`, and `wasmUrl` from
      `PDFJS_BASE`.
- [ ] Use `page.render({ canvas, viewport })` and `page.cleanup()`.
- [ ] Create canvases with `window.document.createElement`.
- [ ] Render through `withRenderSlot` so concurrency stays at 2.
- [ ] Revoke object URLs when a source is destroyed.
- [ ] Check `assertRenderNotCancelled(jobId)` inside loops.

### Worker

- [ ] Add the job kind to the union and the exhaustive switch.
- [ ] Copy input buffers before posting (`copyBuffer` in `actions.ts`).
- [ ] Report `{ phase, completed, total }` after each unit of work.
- [ ] Check `assertNotCancelled` inside loops.
- [ ] Apply metadata and use `saveDocument` for consistent naming/size.
- [ ] Return `PdfResult` and let `process` transfer output buffers.

### Actions

- [ ] Snapshot the workspace, validate non-empty selections, build the job.
- [ ] Start/finish `useProcessingStore` in `try/finally`.
- [ ] Deliver through `deliver` (download, activity, toast).
- [ ] Map errors with `reportError`; treat cancellation as info.

## Edge cases

- Encrypted PDFs: surface a clear message; do not add a decryption path.
- Oversized canvases: clamp DPI scale to the 8192 px longest side.
- Rotated pages: always combine `page.rotate` with workspace rotation.
- Form fill: one source only; flatten when pages are copied/reordered.
- Signature fields: cannot be filled as text; stamp an image instead.
- Optimize: keep the original if the re-save is larger and the option is set.
- Rasterize: loses text; say so in the UI.

## Verification

```bash
pnpm test
pnpm typecheck
pnpm e2e
pnpm build
pnpm preview   # run one upload → export and one worker job
```

The production check matters: the static export serves a worker chunk and
`/pdfjs/` assets that `next dev` does not exercise the same way.
