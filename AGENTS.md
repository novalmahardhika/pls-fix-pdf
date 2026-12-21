<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->

# Pls Fix PDF — Agent Guide

A local-first PDF toolkit. Next.js 16 (App Router, static export) + React 19 +
TypeScript strict + Tailwind CSS v4 + shadcn/ui on **Base UI** + Zustand +
`pdf-lib` + `pdfjs-dist` + Comlink.

The product promise: files never leave the browser. There is no API, database,
upload, analytics, or third-party script.

This file is always loaded. Deeper references live in `.opencode/context/` and
are pulled in by the skills in `.opencode/skills/` when a task matches.

## Commands

| Task | Command |
| --- | --- |
| Dev server | `pnpm dev` (runs `prepare:pdfjs` first) |
| Production build | `pnpm build` (static export to `out/`) |
| Serve the build locally | `pnpm preview` |
| Lint | `pnpm lint` |
| Type check | `pnpm typecheck` |
| Unit tests | `pnpm test` |
| E2E (Playwright) | `pnpm e2e` |
| Regenerate fixtures | `pnpm fixtures` |
| Copy PDF.js runtime assets | `pnpm prepare:pdfjs` |
| Full gate | `pnpm verify` |

`pnpm verify` = lint → typecheck → unit tests → build. Run `pnpm e2e` after it
for behavior changes. `pnpm-workspace.yaml` intentionally blocks native builds
for `sharp` and `unrs-resolver`.

## Non-negotiables

1. **Local-only privacy.** No API routes, route handlers, server actions,
   databases, IndexedDB, uploads, `fetch`/XHR for user files, or third-party
   scripts. PDF bytes live in memory only. `localStorage` stores metadata only,
   under `pfd:v1:*` keys.
2. **Two PDF engines, one pipeline.**
   - `pdfjs-dist` parses, previews, rasterizes, and reads form annotations on
     the main thread (`src/lib/pdf/pdfjs.ts`).
   - `pdf-lib` assembles, edits, and saves inside a Comlink Web Worker
     (`src/workers/pdf.worker.ts`).
   - UI code calls `src/lib/pdf/actions.ts`; never instantiate a worker or call
     `pdf-lib` from a component.
3. **Static export.** `next.config.ts` uses `output: "export"`,
   `trailingSlash: true`, and `images.unoptimized`. No server-only APIs. PDF.js
   runtime files are copied to `public/pdfjs/` by a script; do not hand-edit
   them or import them from `node_modules` at runtime.
4. **Type safety.** No `any`, no `as unknown as`, no non-null assertions to
   silence the compiler. Model job payloads in `worker-protocol.ts`.
5. **Base UI, not Radix.** `src/components/ui/*` is generated on the Base UI
   preset. Compose with `render={<Component />}` instead of `asChild`.
   `Select`/`Tabs`/`Dialog`/`Sheet` use `value`/`onValueChange` and
   `open`/`onOpenChange`; `Switch`/`Checkbox` use `checked`/`onCheckedChange`;
   `ToggleGroup` values are arrays. `TooltipProvider` is required (it lives in
   `AppProviders`).
6. **Design tokens only.** Use semantic utilities (`bg-background`,
   `text-muted-foreground`, `border-border`, `bg-brand`, `text-brand`, ...).
   Raw colors belong only in `src/app/globals.css` tokens. Never use Tailwind
   palette colors such as `bg-blue-500` for product UI.
7. **React 19 lint.** Synchronous `setState` inside an effect is an error.
   Prefer derived state, keyed state, event handlers, or
   `useSyncExternalStore`. Never silence the rule with an eslint-disable.
8. **Clean up.** Destroy pdf.js loading tasks (`task.destroy()`), revoke object
   URLs, terminate the worker on failure, and remove page selections that point
   at deleted pages.
9. **Errors are visible.** Throw `AppError` with a stable code; user-facing
   actions go through `toAppError` and a toast. Never let a job fail silently.
10. **Accessibility.** Icon-only controls need `aria-label`; form controls need
    labels; focus states must stay visible; dialogs/sheets must close on Escape
    and restore focus; respect `prefers-reduced-motion`.
11. **Conventional Commits.** One logical change per commit, imperative
    summary. See the `commit-conventions` skill.

## Where things live

```text
src/app/
  layout.tsx                  fonts, metadata, providers
  page.tsx                    landing ↔ workspace switch
  globals.css                 Tailwind v4 tokens + brand utilities
src/components/
  app/                        shell: TopBar, ToolRail, PageGrid, Inspector,
                              Dropzone, ActivitySheet, PrivacyDialog, Landing
  tools/                      one panel per tool (organize, merge, split,
                              compress, convert, watermark, page numbers, edit,
                              fill & sign) + signature pad/dialog
  ui/                         shadcn Base UI primitives
  brand/                      logo
src/hooks/                    intake, previews, media query, shortcuts, base name
src/lib/
  config.ts                   limits, sizes, storage budget
  files.ts / images.ts        validation and image normalization
  format.ts / download.ts     labels, file names, downloads, zip
  errors.ts / id.ts           AppError and ids
  tools.ts                    tool metadata + icons
  pdf/
    types.ts                  domain types (sources, pages, form fields)
    worker-protocol.ts        job payloads + worker API
    worker-client.ts          Comlink singleton
    actions.ts                user-facing job orchestration
    pdfjs.ts                  parsing, previews, rasterization, form scan
    ranges.ts / anchors.ts    page ranges and placement math
  storage/                    guarded localStorage + zod schemas + keys
  stores/                     Zustand stores (see data-layer context)
src/workers/pdf.worker.ts     pdf-lib job runner
scripts/                      asset + fixture generators
e2e/                          Playwright spec + generated fixtures
```

## State ownership

| State | Owner | Persisted? |
| --- | --- | --- |
| Source bytes, workspace pages, undo/redo | `useDocumentsStore` | No |
| Active tool, selection, zoom, view mode | `useEditorStore` | No |
| Image intake queue | `useIntakeStore` | No |
| Signatures (session) | `useSignaturesStore` | No |
| Pending text edits (session) | `useEditStore` | No |
| Image background selection, edits, undo/redo | `useBackgroundStore` | No |
| Scan pages (photos, crop, rotation, filter) | `useScanStore` | No |
| Job progress | `useProcessingStore` | No |
| DPI, quality, page size, margin, flatten, colors | `usePreferencesStore` | Yes |
| Export history (max 20) | `useActivityStore` | Yes |

Preferences and activity are persisted through `getGuardedStorage()` with zod
validation and `skipHydration: true`; `AppProviders` rehydrates them after
mount.

## Definition of done

- `pnpm lint`, `pnpm typecheck`, `pnpm test`, and `pnpm build` pass.
- Behavior changes are covered by a unit test or a Playwright spec.
- No PDF bytes, signatures, or file names leak into persistent storage.
- No network request is introduced for user files.
- Light and dark mode both look right; keyboard paths still work.
- The commit follows Conventional Commits.

## Context map

| Read | When |
| --- | --- |
| `.opencode/context/architecture.md` | Shell, routing, intake, workspace, responsive behavior |
| `.opencode/context/pdf-pipeline.md` | pdf.js/worker changes, new jobs, compression, forms |
| `.opencode/context/data-layer.md` | Stores, persistence, privacy boundaries |
| `.opencode/context/design-system.md` | New UI, tokens, Base UI composition |
| `.opencode/context/testing.md` | Unit tests, Playwright, fixtures, debugging |

## Skill map

| Skill | Use for |
| --- | --- |
| `feature-development` | End-to-end feature or tool change |
| `pdf-pipeline` | pdf.js, pdf-lib worker, new job types |
| `data-layer` | Stores, localStorage, cleanup, privacy |
| `design-system` | UI consistency, Base UI, dark mode |
| `accessibility-and-performance` | A11y and large-document performance |
| `e2e-testing` | Playwright coverage and flake debugging |
| `code-review` | Pre-commit review |
| `commit-conventions` | Commit messages |

## Known constraints (do not “fix” by adding a server)

- Password-protected PDFs are rejected with a clear message; there is no
  decryption path.
- Fill & sign edits one active source document at a time. Copying/reordering
  pages requires flattening the form first.
- Signatures are drawn/typed in-session and never written to storage.
- Edit replaces horizontal text lines with standard PDF fonts (Latin only) by
  painting a cover behind the line and drawing new text on top; original glyphs
  remain in the content stream underneath and rotated runs are skipped.
- `out/` is generated; `tsconfig.json` excludes it along with `.next/`.
- Toasts are bottom-center so they do not cover the inspector's primary action.
