<p align="center">
  <img src="public/brand/logo-full.svg" alt="Pls Fix PDF" width="520" />
</p>

# Pls Fix PDF

A local-first PDF toolkit. Merge, organize, split, compress, convert,
watermark, number, fill, and sign PDFs — all inside your browser.

**Files never leave the tab.** There is no API, database, upload, analytics, or
third-party script. PDF bytes stay in memory; only preferences and a capped
export history are written to `localStorage`.

## Preview

| Desktop | Mobile |
| --- | --- |
| <img src="docs/preview/desktop.png" alt="Pls Fix PDF desktop workspace showing five pages and the Convert panel" width="720" /> | <img src="docs/preview/mobile.png" alt="Pls Fix PDF mobile workspace showing the Convert panel" width="240" /> |

## Features

| Tool | What it does |
| --- | --- |
| Organize | Drag pages, rotate, duplicate, delete, undo/redo, export |
| Merge | Combine PDFs and images into one page order |
| Split | Extract ranges or split every N pages; separate files or a zip |
| Compress | Optimize metadata/object streams, rasterize PDF pages, or compress JPG/PNG/WebP images |
| Convert | PDF → JPG/PNG, images → PDF, PDF → Word (.docx), and Word (.docx) → PDF |
| Watermark | Text or image stamps with opacity, angle, tiling, page ranges |
| Page numbers | Custom formats, anchors, starts, skip-first, page ranges |
| Fill & sign | Fill AcroForm fields, flatten, and stamp drawn/typed signatures |

Also included: encrypted-PDF detection, 5,000-page guard, 100 MB default file
limit, dark mode, keyboard shortcuts (undo/redo, delete, rotate, select all,
export), and a privacy panel that can clear all local data.

## Stack

- Next.js 16 (App Router, static export) + React 19 + TypeScript strict
- Tailwind CSS v4 + shadcn/ui on the **Base UI** preset
- Zustand for in-memory workspace state and persisted metadata
- `pdfjs-dist` for parsing, previews, rasterization, and form annotations
- `pdf-lib` inside a Comlink Web Worker for assembly and edits
- Vitest for unit tests, Playwright for end-to-end tests

## Getting started

```bash
pnpm install
pnpm dev
```

Open <http://localhost:3000>. PDF.js runtime assets are copied to
`public/pdfjs/` automatically before `dev` and `build`.

### Scripts

| Command | Purpose |
| --- | --- |
| `pnpm dev` | Development server (copies PDF.js assets first) |
| `pnpm build` | Optimized static export to `out/` |
| `pnpm preview` | Serve the static export locally |
| `pnpm lint` | ESLint |
| `pnpm typecheck` | `tsc --noEmit` |
| `pnpm test` | Vitest unit tests |
| `pnpm e2e` | Playwright suite (regenerates fixtures + assets) |
| `pnpm verify` | lint + typecheck + unit tests + build |
| `pnpm fixtures` | Regenerate PDF/image fixtures in `e2e/fixtures/` |
| `pnpm prepare:pdfjs` | Copy PDF.js worker, cmaps, fonts, and wasm to `public/` |

E2E runs against `next dev` on port 3000 and reuses an existing server. Install
the browser once with `pnpm exec playwright install chromium`.

## How it works

```text
File input
  → useFileIntake (validate, load with pdf.js)
  → useDocumentsStore (bytes + page order, memory only)
  → tool panel
  → src/lib/pdf/actions.ts
      ├─ pdf.js on the main thread (preview/raster/form scan)
      └─ Comlink → src/workers/pdf.worker.ts (pdf-lib assembly)
  → Blob download
```

- The worker receives transferred `ArrayBuffer`s, builds the output with
  `pdf-lib`, and transfers the result back.
- Compression has two modes: **Optimize** (strip metadata, object streams) and
  **Rasterize** (render pages with pdf.js, encode JPEG, rebuild the PDF).
- Activity metadata is stored under `pfd:v1:*`, capped at 20 entries, and
  validated with zod. PDF bytes are never persisted.

## Static export

`next.config.ts` sets `output: "export"` and `trailingSlash: true`, so the app
can be hosted on any static file server.

```bash
pnpm build
pnpm preview
```

## Limitations

- Password-protected PDFs are rejected; there is no decryption path.
- Fill & sign works on one active source document. Reordering or copying pages
  requires flattening the form first.
- PDF → Word exports selectable text with simplified layout; scanned PDFs need
  OCR, which isn’t supported.
- Word → PDF supports `.docx` text, headings, lists, and simple tables with
  built-in Latin fonts. Legacy `.doc`, embedded images/charts, and complex
  layouts are not preserved.
- Signatures exist for the current session only.
- Very large or complex PDFs depend on browser memory and canvas limits.

## Project docs

- `AGENTS.md` — always-on engineering rules
- `.opencode/context/` — architecture, PDF pipeline, data layer, design system,
  and testing references
- `.opencode/skills/` — task workflows for features, PDF work, UI, testing,
  review, and commits
