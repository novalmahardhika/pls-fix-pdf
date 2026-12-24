# Testing

Two layers: fast unit tests for pure logic, Playwright for real browser flows.
There is no backend to run.

## Unit tests (Vitest)

```bash
pnpm test          # one run
pnpm test:watch    # watch mode
```

- Config: `vitest.config.mts`, `environment: "jsdom"`, alias `@` → `src`.
- Files live next to the code as `src/**/*.test.ts`.
- Existing coverage:
  - `src/lib/pdf/ranges.test.ts` — parsing, grouping, serialization, errors
  - `src/lib/pdf/anchors.test.ts` — placement math and clamping
  - `src/lib/pdf/signature-placement.test.ts` — normalized signature mapping,
    rotations, clamping, and aspect handling
  - `src/lib/stores/signing-store.test.ts` — placement CRUD and session
    cleanup when pages, signatures, or the workspace are removed
  - `src/lib/files.test.ts` — PDF/image validation, header checks, data URLs
  - `src/lib/format.test.ts` — bytes, file names, pluralization
  - `src/lib/storage/schemas.test.ts` — zod defaults, fallbacks, activity caps
  - `src/lib/office/pptx-reader.test.ts`, `pptx-writer.test.ts`,
    `pptx-render.test.ts` — PowerPoint package parsing, slide-size
    normalization/packaging, layout, text, shapes, tables, images, and errors

Guidelines:

- Test behavior, not implementation details.
- Prefer table-driven cases for validation and range parsing.
- Use real `File`/`Blob`/`TextEncoder`; no network.
- When a schema falls back, assert the exact fallback value.
- Add a test whenever you add a pure helper or change error copy that users
  see.

## E2E (Playwright)

```bash
pnpm e2e
```

`pree2e` regenerates fixtures and copies PDF.js assets. The config:

- `testDir: ./e2e`, `workers: 1`, `fullyParallel: false`
- `baseURL: http://localhost:3000`
- `acceptDownloads: true`, trace on failure
- `webServer: pnpm dev` with `reuseExistingServer: true`

The dev server must allow the test origin. `next.config.ts` sets
`allowedDevOrigins: ["127.0.0.1"]`; keep baseURL on `localhost` to match.

Install the browser once:

```bash
pnpm exec playwright install chromium
```

## Fixtures

`scripts/make-fixtures.mjs` writes to `e2e/fixtures/` (gitignored):

| File | Contents |
| --- | --- |
| `sample-3p.pdf` | 3 pages, mixed portrait/landscape |
| `sample-5p.pdf` | 5 portrait pages |
| `sample-form.pdf` | text field `fullName`, checkbox `agree`, dropdown `color` |
| `sample-word.docx` | heading, paragraph, underlined run, bullet list, and table |
| `sample-deck.pptx` | two slides with theme colors, text, image crop, table, line, ellipse, shape, and skipped chart/transition |
| `nonlatin-deck.pptx` | slide with text outside standard PDF fonts |
| `broken.pptx` / `encrypted.pptx` / `legacy.ppt` | corrupt, password-protected, and legacy rejection fixtures |
| `image-a.png` | valid generated 96×64 PNG |
| `image-b.jpg` | valid 1×1 baseline JPEG |

Regenerate with `pnpm fixtures`. Fixtures must decode in Chromium — do not use
truncated base64 images.

## Writing a spec

- Use the helpers in `e2e/app.spec.ts`: `upload`, `exportPdf`,
  `readDownloadedPdf`.
- Upload through the real file input (`input[type="file"]`) with fixture paths.
- Wait for a workspace signal (`Export` button, `"3 pages"`) before acting.
- For downloads, start `page.waitForEvent("download")` before the click.
- Assert output bytes with `pdf-lib` (page count, rotation, form values) or
  `fflate` for zip entries.
- Prefer `getByRole`/`getByLabel` and accessible names over CSS selectors.
- Keep toasts from intercepting clicks: they are bottom-center by design, so
  inspector actions remain clickable. If a new toast position is introduced,
  re-check the convert/build-image specs.
- Run a spec alone (`-g "name"`) and then the full suite before committing.

## Current suite

`e2e/app.spec.ts` covers:

1. upload → rotate page 1 → export → delete/undo
2. merge two PDFs (8 pages)
3. split every 2 pages into a zip
4. optimize + rasterize
5. PDF → zip of 3 JPGs
6. images → PDF (2 pages)
7. watermark + page numbers
8. fill a form without flattening
9. drag a signature onto a rotated page and assert the exported image
   placement from the PDF content stream
10. convert PDF pages to PowerPoint and PowerPoint back to a selectable PDF
    (text, images, shapes, tables, warnings), reject corrupt/encrypted/legacy
    PowerPoint files, and keep the Convert tabs usable at 390px and 320px

## Production check

Static export is a separate risk from `next dev`. Before releasing:

```bash
pnpm build
pnpm preview
```

Then repeat at least one upload → export and one worker job (optimize or
watermark) against `http://localhost:3000` to confirm the worker bundle and
`/pdfjs/` assets resolve.

## Debugging

- `pnpm exec playwright test -g "test name" --reporter=line`
- Open `test-results/.../error-context.md` for the accessibility snapshot and
  the failing locator.
- `pnpm exec playwright show-trace test-results/.../trace.zip` for the trace.
- If the page lands back on the landing screen after upload, check the console
  for pdf.js worker or CMap errors.
- If clicks time out, inspect the snapshot for an overlay/toast intercepting
  pointer events.
