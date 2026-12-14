---
name: Pls Fix PDF accessibility and performance
description: Review or improve Pls Fix PDF for keyboard access, focus, ARIA, reduced motion, large-document performance, rendering concurrency, and memory cleanup.
---

# Accessibility and performance

Use this for a UI review, a sluggish large PDF, or a memory leak.

## Accessibility checklist

- [ ] Every input has a `FieldLabel` (or visible label) and `htmlFor`.
- [ ] Every icon-only button has `aria-label`.
- [ ] Segmented controls expose `aria-pressed`; tabs use proper tab semantics.
- [ ] Focus is visible and not clipped.
- [ ] Dialogs/sheets close on Escape and restore focus to the trigger.
- [ ] Workspace keyboard shortcuts ignore inputs/textareas/editors.
- [ ] Toast/status changes are announced (Sonner provides a live region).
- [ ] Color is not the only signal.
- [ ] Touch targets are large enough on mobile (sheet controls).
- [ ] `prefers-reduced-motion` removes non-essential animation.

## Performance checklist

- [ ] Only the smallest component has `"use client"`.
- [ ] Thumbnails render lazily; the grid does not decode every page at once.
- [ ] pdf.js renders stay capped at 2 concurrent canvases.
- [ ] Previews are reused (LRU) and revoked on source removal.
- [ ] Page components are memoized where reordering/selection causes churn.
- [ ] Expensive derived lists use `useMemo` only when they re-render often.
- [ ] Large jobs stream progress and can be cancelled.
- [ ] The worker handles pdf-lib work off the main thread.
- [ ] Source bytes are shared, not copied per page/preview.
- [ ] Object URLs, tasks, and workers are cleaned up.

## Concrete patterns

- `PageThumbnail` requests its preview only when mounted/visible.
- `withRenderSlot` is the only way to render a new canvas page.
- `rasterizeWorkspacePages` renders sequentially; do not parallelize beyond the
  slot limit (memory).
- Clamp raster scale to 8192 px on the longest side.
- Avoid storing preview blobs in Zustand; store URLs and revoke them.
- Prefer `startTransition` only if a selection/filter interaction janks.

## Memory hotspots

- Large PDFs × high DPI rasterization.
- Keeping multiple preview URLs after closing the workspace.
- Undo history is capped at 50 but still holds page arrays.
- The worker keeps source buffers for the duration of a job; release after.

## Verification

- Keyboard-only pass: upload, select pages, rotate, open inspector, export.
- Screen-reader spot check on the dropzone and inspector.
- DevTools Memory: open/close a large PDF twice; confirm documents and object
  URLs drop.
- Throttle CPU 4× and reorder a 100+ page grid.
- Confirm reduced-motion mode still communicates progress.
