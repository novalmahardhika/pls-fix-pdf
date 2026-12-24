# Architecture

## Product shape

Two surfaces share the single route `/`:

- **Landing** — marketing/entry screen with the dropzone, tool cards, privacy
  notes, and activity/privacy dialogs.
- **Workspace** — the editor: top bar, tool rail, page grid, inspector.

`src/components/app/pdf-app.tsx` switches on state:

```ts
hasSources = useDocumentsStore(sources.length > 0)
hasImages  = useIntakeStore(files.length > 0)
render hasSources || hasImages ? <Workspace /> : <Landing />
```

There is no separate `/workspace` route. Closing the workspace clears both
stores and returns to the landing screen.

## Rendering model

- `src/app/layout.tsx` is a server component. It loads Geist via `next/font`,
  exports metadata/viewport, and wraps the app in `AppProviders`.
- `AppProviders` is the client boundary: `ThemeProvider` (class strategy,
  system default), `TooltipProvider`, a local-data bootstrapper that rehydrates
  persisted stores after mount, and the Sonner `Toaster`.
- `src/app/page.tsx` stays thin and renders `<PdfApp />`.
- Static export (`output: "export"`, `trailingSlash: true`) means no route
  handlers, server actions, or request-time data. Everything is client-side.

## Workspace composition

```text
Workspace
  TopBar        file summary, undo/redo, add files, activity, theme, export
                (activity and theme collapse into a More menu on phones)
  ToolRail      active tool + status + privacy
  Main area     PageGrid by default; BackgroundStage for image backgrounds,
                EditStage for Edit, ScanStage for Scan, and SigningStage for Fill & sign → Sign
                when pages exist
  Inspector     desktop aside / mobile sheet with the active tool panel
  ProcessingOverlay   progress + cancel
```

- The main area routes on `activeTool` (plus `fillSignTab` for Fill & sign) in
  `workspace.tsx`. Background, Edit, Scan, and Signing stages fit their preview
  to the viewport. Stage-first tools keep the sheet closed when picked on a
  phone; the sheet is settings only and opens on demand. Scan adds a compact
  thumbnail strip under the stage on phones, and canvas handles keep 40px
  invisible touch targets around their small visual dots.

- `src/components/app/inspector.tsx` renders `InspectorAside` on large screens
  and `InspectorSheet` on small screens; only one is mounted per breakpoint via
  `useMediaQuery`.
- `src/components/app/tool-panel.tsx` maps `ToolId` to its panel component.
- `PageGrid` uses `@dnd-kit` for reordering and cleans stale selections when
  pages are deleted.
- `PageThumbnail` requests previews lazily through `usePagePreview` and the
  cached `pdfjs.ts` helpers.
- `ProcessingOverlay` reads `useProcessingStore`; `cancelPdfJob` and
  `cancelRenderJob` stop long jobs.

## Intake flow

```text
Dropzone / FilePickButton
  → useFileIntake(files)
      PDFs:  readPdfFile (size + %PDF check) → loadPdfDocument → addSource
      Images: assertImageFile → useIntakeStore.addFiles → setTool("convert")
      Word/PowerPoint: validate size → useIntakeStore.addWordFiles/addPptxFiles
                      → setTool("convert")
  → toast summary (errors are listed per file)
```

- PDFs are validated by MIME/extension, size (`MAX_PDF_BYTES`), and header
  signature before parsing.
- Encrypted PDFs surface the pdf.js password error as a toast; there is no
  password prompt.
- Adding Word or PowerPoint files alone opens the workspace on the Convert
  queue tab (`from-word` or `from-pptx`); adding images alone opens the
  Convert → Images → PDF tab. Legacy `.doc`/`.ppt` files and oversized
  `.docx`/`.pptx` files are rejected during intake with per-file errors.
- Removing a source calls `destroyPdfDocument` through `useSourceCleanup` in
  `workspace.tsx`.

## State ownership

| State | Store | Persisted |
| --- | --- | --- |
| Source docs + page order/history | `useDocumentsStore` | No |
| Active tool, selection, zoom, view mode, inspector, Fill & sign tab | `useEditorStore` | No |
| Image intake queue | `useIntakeStore` | No |
| Image background selection, edits, undo/redo | `useBackgroundStore` | No |
| Session signatures | `useSignaturesStore` | No |
| Session signature placements + selected signature/placement | `useSigningStore` | No |
| Session pending text edits + selection/placement mode | `useEditStore` | No |
| Session scan pages + camera dialog + active page | `useScanStore` | No |
| Job progress | `useProcessingStore` | No |
| Preferences | `usePreferencesStore` | Yes (`pfd:v1:preferences`) |
| Export history | `useActivityStore` | Yes (`pfd:v1:activity`) |

`useDocumentsStore` keeps 50 undo/redo snapshots. History contains page
metadata only; source bytes are shared by reference.

## Downloads and activity

`src/lib/pdf/actions.ts` is the only entry point for output jobs. It:

1. snapshots `sources`/`pages`,
2. builds a `PdfJob`,
3. starts `useProcessingStore`,
4. delegates to `runPdfJob` (Comlink) or a pdf.js render,
5. delivers bytes with `downloadBytes`/`downloadZip`,
6. records an activity entry and shows a toast.

Activity entries are metadata only: file name, tool, action, page count, size,
timestamp.

## Keyboard and responsive behavior

- `useWorkspaceShortcuts` handles Ctrl/Cmd+Z, Shift+Z, Y, A, E, Escape, Delete,
  R/Shift+R, and +/-; it ignores editable targets. Undo/redo follows the active
  tool: Background edits use `useBackgroundStore`, everything else uses the PDF
  page history.
- Desktop is a three-column layout (`lg:flex-row`). Below `lg`, the rail and
  grid stack and the inspector becomes a sheet.
- The landing page is desktop-first but collapses to one column on mobile.

## Cleanup rules

- `destroyPdfDocument(id)` destroys the loading task and revokes that source's
  preview URLs.
- Preview URLs are LRU-capped (`MAX_PREVIEWS = 240`).
- The worker singleton is reset on worker errors (`resetPdfWorker`).
- `clearLocalData()` removes every `pfd:*` key and the in-memory fallback.
