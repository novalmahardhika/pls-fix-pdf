# Data layer, state, and local-first rules

There is no server. “Data layer” here means in-memory Zustand state plus a
small, validated `localStorage` slice.

## Privacy boundary

Allowed in `localStorage`:

- preferences (`dpi`, `jpegQuality`, `pageSize`, `margin`, `flattenForms`,
  watermark/page-number colors)
- export history metadata (file name, tool, action, page count, size,
  timestamp)

Never persisted:

- PDF bytes, image bytes, form values, signatures and signature placements,
  page previews, object URLs, file handles, or workspace page order.

Forbidden in the codebase: API routes, route handlers, server actions,
databases, IndexedDB, `fetch`/XHR for user files, upload widgets, analytics, and
third-party scripts. If a change seems to need a server, the design is wrong.

## Stores

| Store | Responsibility | Persisted |
| --- | --- | --- |
| `documents-store` | Sources, pages, active page, 50-step undo/redo | No |
| `editor-store` | Tool, selection, last selected, zoom, view mode, inspector | No |
| `intake-store` | Image queue (`File[]`) | No |
| `signatures-store` | Session signature assets | No |
| `signing-store` | Session signature placements (normalized coordinates) | No |
| `processing-store` | Active job, label, completed/total | No |
| `preferences-store` | Tool defaults | Yes |
| `activity-store` | Last 20 exports | Yes |

Access stores with selectors in components and `getState()` outside React
(actions, event handlers).

## Persistence

Keys are namespaced and versioned in `src/lib/storage/keys.ts`:

```ts
export const STORAGE_KEYS = {
  preferences: "pfd:v1:preferences",
  activity: "pfd:v1:activity",
} as const;
```

Both persisted stores use:

```ts
persist(..., {
  name: STORAGE_KEYS.x,
  version: 1,
  storage: createJSONStorage(() => getGuardedStorage()),
  skipHydration: true,
  merge: (persisted, current) => /* zod validate, fall back to current */,
})
```

- `skipHydration: true` avoids SSR/client mismatches. `AppProviders` calls
  `persist.rehydrate()` after mount.
- `merge` validates persisted data with zod and falls back to defaults.
  `preferencesSchema` uses `.catch()` per field; `activitySchema` catches to
  `[]`.
- Activity is capped at `ACTIVITY_LIMIT` (20) on record and on parse.
- `partialize` persists only the data fields, never actions.

## Guarded storage

`src/lib/storage/guarded-storage.ts` wraps `localStorage`:

- rejects payloads over `STORAGE_LIMIT_BYTES` (96 KB)
- falls back to an in-memory map on quota errors and notifies the UI through
  the `pfd:storage-error` event
- falls back to memory when `localStorage` is unavailable (private mode)
- `readStorageUsage()` reports bytes/percent for the privacy/activity UI
- `clearLocalData()` removes every `pfd:*` key and resets the fallback

`AppProviders` listens for `STORAGE_ERROR_EVENT` and shows a warning toast.

## Adding persisted state

1. Add the field to the zod schema in `src/lib/storage/schemas.ts` with a safe
   `.catch(default)`.
2. Add it to the store state, actions, and `partialize`.
3. Bump the `version` only if the persisted shape changes incompatibly; keep
   the `merge` fallback working for older payloads.
4. Add a unit test in `schemas.test.ts`.
5. Confirm the privacy panel copies still describe what is stored.

## Intake and cleanup

- `useFileIntake` is the only entry point for files. It validates, loads,
  updates stores, and reports failures.
- Removing a PDF source removes its pages and destroys its pdf.js document.
- `PageGrid` drops selections that point at deleted pages.
- Closing the workspace clears documents and image intake, and terminates
  transient state.
- Signatures are cleared with `clearSignatures()` when local data is cleared;
  they are never written to storage.

## Error model

- `AppError` carries a stable `code` and a user-facing `message`.
- `toAppError` maps unknown/pdf.js errors to friendly messages.
- Cancellation is a first-class path (`isCancelled`) and shows an info toast.
- Every action catches, reports, and returns control to the UI. No empty
  `catch` blocks that hide failures.
