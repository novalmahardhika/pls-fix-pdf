# PDF pipeline

Two engines, one orchestration layer. UI code never talks to either engine
directly.

```text
component / panel
  → src/lib/pdf/actions.ts            (orchestration + downloads + activity)
      → src/lib/pdf/pdfjs.ts          (parse, preview, raster, form scan)
      → src/lib/pdf/worker-client.ts  (Comlink singleton)
          → src/workers/pdf.worker.ts (pdf-lib assembly, edits, save)
```

## pdf.js on the main thread

`src/lib/pdf/pdfjs.ts` dynamic-imports `pdfjs-dist` once and sets:

```ts
GlobalWorkerOptions.workerSrc = "/pdfjs/pdf.worker.min.mjs";
```

`loadPdfDocument` also configures `cMapUrl`, `standardFontDataUrl`, and
`wasmUrl` under `/pdfjs/` (copied by `scripts/copy-pdfjs-assets.mjs`).

Lifecycle rules:

- Documents are keyed by source id; the map stores both the loading task and
  its promise.
- pdf.js v6's `PDFDocumentProxy` has no `destroy()` — always call
  `task.destroy()`.
- `destroyPdfDocument(id)` destroys the task and revokes every preview URL for
  that source. `destroyAllPdfDocuments()` is used on full reset.

Previews:

- Key: `sourceId:pageIndex:rotation:width`.
- Rendered to an offscreen canvas, encoded as JPEG (`PREVIEW_QUALITY`), then
  cached as an object URL with an LRU cap of 240 entries.
- Rendering is throttled with `MAX_CONCURRENT_RENDERS = 2`; extra work waits in
  a FIFO queue.
- `page.render({ canvas, viewport })` is the v6 API (no canvas context).
  `page.cleanup()` runs after each render.
- Create canvases with `window.document.createElement` because modules may have
  a local `document` variable.

Rasterization:

- `renderPageToBlob` scales by `dpi / 72`, clamped so the longest side stays
  under 8192 px.
- `rasterizeWorkspacePages` and `renderPagesToImages` iterate pages and call
  the progress callback after each page.
- `cancelRenderJob(jobId)` marks a job; loops call `assertRenderNotCancelled`
  and throw `Error("cancelled")` between pages. The marker is cleared after 30
  seconds.

Form scanning:

- `getPageFormFields` reads pdf.js widget annotations, maps kinds
  (`text`, `checkbox`, `radio`, `dropdown`, `option-list`, `signature`,
  `unknown`), options, read-only state, multiline state, and page-space rects.

## pdf-lib in a Web Worker

`src/workers/pdf.worker.ts` exposes `process(job, onProgress?)` and
`cancel(jobId)` with Comlink.

- Every job carries pre-transferred `ArrayBuffer`s. `actions.ts` copies source
  bytes before posting so the in-memory `Uint8Array`s stay valid.
- The worker returns `PdfResult` through `Comlink.transfer`, transferring each
  output `ArrayBuffer`.
- `runJob` is an exhaustive switch over `PdfJob.kind`; add new kinds to
  `worker-protocol.ts` and the `never` check will flag missing cases.
- `cancel(jobId)` sets a flag; loops call `assertNotCancelled(jobId)`.
- Progress is `{ phase, completed, total }`, forwarded to
  `useProcessingStore`.

Job kinds:

| Kind | Behavior |
| --- | --- |
| `export` | Copy/reorder/rotate pages into a new PDF |
| `split` | Build one output per group, optional zip at delivery |
| `optimize` | Strip metadata and enable object streams; keep original if smaller when requested |
| `assemble-raster` | Build a PDF from pre-rendered page JPEG/PNGs |
| `images-to-pdf` | Embed images with page size, orientation, and margin |
| `watermark` | Text or image stamps, optional tiling, target page list |
| `page-numbers` | Formatted numbers with anchor, start, skip-first |
| `sign` | Stamp signature images at normalized page positions |
| `edit-text` | Cover and replace existing text lines, or draw added text, in unrotated PDF points |
| `fill-form` | Fill AcroForm fields and optionally flatten |
| `docx-to-pdf` | Rebuild a parsed Word document as PDF pages |
| `pdf-to-pptx` | Package rendered page images into a `.pptx` presentation |
| `pptx-to-pdf` | Render parsed PowerPoint slides into a PDF with `pdf-lib` |

## Actions layer

`src/lib/pdf/actions.ts` is the only place that builds jobs.

- `snapshot()` / `requireWorkspace()` read `useDocumentsStore` directly.
- `toSourcePayload` / `toPageSpec` convert domain types to transferable shapes.
- `execute(job, label)` starts processing, calls `runPdfJob`, and always
  finishes the overlay.
- `deliver(outputs, options)` downloads (single files or zip), records
  `useActivityStore`, and shows a toast.
- `reportError` maps `AppError`/cancellation to a toast. No job may fail
  silently.

Exports: `exportPdf`, `splitPdf`, `optimizePdf`, `imagesToPdf`,
`convertPdfToImages`, `watermarkPdf`, `pageNumbersPdf`, `editPdf`, `signPdf`,
`fillFormPdf`, `scanToPdf`, `convertPdfToWord`, `wordToPdf`,
`convertPdfToPptx`, `pptxToPdf`.

## Office conversion (Word and PowerPoint)

Office formats are handled as ZIP/XML packages with `fflate`; no server is
involved and no new dependency is required.

- **PDF → Word** (`.docx`): `extractWorkspaceTextLines` reads pdf.js text lines
  and `buildDocx` writes simplified paragraphs. Images and layout are skipped.
- **Word → PDF** (`.docx`): `parseDocx` runs on the main thread, and
  `docx-to-pdf` rebuilds headings, lists, and simple tables with built-in PDF
  fonts.
- **PDF → PowerPoint** (`.pptx`): `convertPdfToPptx` rasterizes workspace pages
  at 150 DPI JPEG, then `pdf-to-pptx` calls `buildPptx`. Each slide is one
  full-slide image; `normalizeSlideSize` preserves the first page aspect ratio
  and keeps slide dimensions within PowerPoint’s 1–56 inch limit
  (72–4032 pt). Pages with other aspect ratios are fitted and centered.
- **PowerPoint → PDF** (`.pptx`): `parsePptx` runs on the main thread and
  extracts slide size, backgrounds, placeholders, text runs/paragraphs,
  images (with crop/flip/rotation), shapes, lines, and basic tables. The
  `pptx-to-pdf` job calls `renderPptxToPdf` in the worker to draw them with
  `pdf-lib` standard fonts.
- PowerPoint limitations are surfaced in the UI and warnings: legacy `.ppt`,
  encrypted/corrupt files, animations/transitions, charts, SmartArt, video,
  advanced effects, and unsupported image formats are skipped or rejected.
  Text outside standard PDF font encoding is replaced with `?`, with a
  post-conversion warning.

## Placement math

- `src/lib/pdf/ranges.ts` parses user ranges (`"1-3, 5"`), returns ordered
  de-duplicated selections, groups split ranges, and serializes selections.
  It throws `PageRangeError` with actionable messages.
- `src/lib/pdf/anchors.ts` maps anchors (top-left … middle-center … etc.) to
  pdf-lib coordinates with margins and clamping.
- `src/lib/pdf/signature-placement.ts` maps normalized signature placements
  (`xRatio`/`yRatio` center, `widthRatio` against the displayed page width)
  to pdf-lib draw rectangles for page rotations `0`, `90`, `180`, and `270`,
  clamping centers so signatures stay on the page. The worker uses the same
  helper for preview/export parity and draws the image upright.

## Compression modes

- **Optimize** — `pdf-lib` re-save with metadata stripped and object streams
  enabled. Fast and lossless; may not shrink much.
- **Rasterize** — pdf.js renders each page to JPEG at the chosen DPI/quality,
  then `assemble-raster` rebuilds the PDF. Stronger savings, loses text
  selectability.

Both modes report the final size and record activity.

## Edit text rules

- `getEditableTextLines` reads `page.getTextContent()` in unrotated PDF user
  space and groups horizontal runs into baseline lines. Rotated/vertical runs
  and zero-width items are skipped.
- Pending edits live in `useEditStore` for the session only. Replacements store
  the original line rect and text; additions store the clicked baseline point.
  Edits are cleared when their page or workspace is removed.
- The Edit stage maps PDF rects to displayed space with the pdf.js viewport
  transform and inverts it to place new text, so rotated pages and mixed page
  sizes stay aligned. `edit-text` draws on the assembled page without rotating
  content, so the page rotation is preserved.
- Replacements paint a padded cover rectangle behind the original line (cover
  color defaults to the sampled page background) and draw the new text on top
  with pdf-lib `StandardFonts`. Clearing the text deletes it by drawing only
  the cover; the original glyphs remain in the content stream underneath.
- Standard fonts use WinAnsi encoding; unsupported characters are flagged in the
  panel and rejected by `editPdf` with an `AppError`.

## Scan rules

- Photos live in `useScanStore` for the session only: the original `File`,
  natural size, rotation, a normalized crop in the rotated image's space, and
  a cleanup filter. Nothing is persisted, and `closeSession()` discards
  everything.
- Crops are transformed with the page when it rotates
  (`rotateCrop`), so the visible region stays the same.
- Previews and exports share `renderScanPageToCanvas`: decode with
  `createImageBitmap`, draw rotated, crop, then apply the pixel filter
  (`original`, `enhance`, `grayscale`, `document`). The stage preview renders
  the uncropped image and overlays the crop box; thumbnails render the crop.
- `scanToPdf` re-encodes each page as JPEG (longest side capped at
  `MAX_SCAN_SIDE`) and reuses the `images-to-pdf` worker job, so no scan bytes
  leave memory and no new worker job kind is needed.
- Camera capture uses `getUserMedia` in a dialog; tracks are stopped when the
  dialog closes or the captured stream is replaced.

## Fill & sign rules

- Fill works on one active source document. Page copying/reordering would
  detach widget annotations, so the UI requires flattening first.
- Signature fields are not filled programmatically; the UI explains this and
  stamps an image instead.
- Signatures are drawn/typed in-session (`useSignaturesStore`) and converted to
  `ImagePayload` by `signatureToImage`. They are never persisted.
- Signed placements live in `useSigningStore` for the session only, use
  normalized page coordinates (center plus width ratio), and are cleared when
  their page or signature is removed or the workspace closes. The preview
  supports dragging, corner resizing, arrow-key nudging, multiple placements,
  and read-only overlays on workspace page cards.
- Flattening applies form values and removes interactivity.

## Adding a job

1. Add the payload type and union member in `worker-protocol.ts`.
2. Implement the runner in `pdf.worker.ts` and wire it into `runJob`.
3. Add an orchestration function in `actions.ts` (snapshot → job → execute →
   deliver).
4. Add the UI in the relevant tool panel; use existing controls.
5. Add a unit test for pure math/ranges and a Playwright assertion for the
   output (page count, form value, rotation, etc.).
6. Verify the worker still type-checks the exhaustive switch.
