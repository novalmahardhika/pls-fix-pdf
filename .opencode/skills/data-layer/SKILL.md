---
name: Pls Fix PDF data layer
description: Add or change Pls Fix PDF Zustand stores, localStorage persistence, zod schemas, guarded storage, cleanup, and local-only privacy boundaries.
---

# Data layer

Use this when adding state, persisting a preference, changing activity history,
or touching privacy/cleanup behavior.

Read `../../context/data-layer.md` for the full reference.

## Privacy gate

Before adding anything, answer:

1. Does this contain PDF bytes, image bytes, signatures, or form values? If
   yes, it stays in memory only.
2. Does it need to survive a reload? Only preferences and export metadata may.
3. Does it require a network call? Then the design is wrong for this app.

## Adding in-memory state

- Add the store under `src/lib/stores/` with `"use client"`.
- Keep actions explicit; no hidden side effects.
- Clean up dependent state when pages/sources are removed.
- Access outside React with `useStore.getState()`.
- Do not persist source bytes or derived object URLs.

## Adding persisted metadata

1. Namespace: `pfd:v1:<name>` in `src/lib/storage/keys.ts`.
2. Add a zod schema in `src/lib/storage/schemas.ts` with safe `.catch()`.
3. Use `persist` with `createJSONStorage(() => getGuardedStorage())`,
   `skipHydration: true`, `version`, and a validating `merge`.
4. Call `persist.rehydrate()` from `AppProviders` if it is a new store.
5. Add a schema unit test and confirm the privacy dialog copy is still true.

### Guarded storage expectations

- >96 KB payloads are rejected with a warning event.
- Quota errors fall back to memory and notify.
- Non-browser environments use the memory map.
- `clearLocalData()` removes every `pfd:*` key.

## Cleanup

- `removeSource` → pages removed; `destroyPdfDocument` revokes previews.
- `PageGrid` clears selections for deleted pages.
- Closing the workspace clears documents/intake.
- `clearLocalData` also clears session signatures via the UI flow.
- Worker errors reset the singleton (`resetPdfWorker`).

## Verification

```bash
pnpm test
pnpm typecheck
pnpm lint
```

Manually confirm:

- reload restores preferences/activity but not files;
- corrupt persisted JSON falls back to defaults;
- clearing local data empties the activity sheet and preferences;
- no `pfd:` key contains file bytes or names beyond activity metadata.

## Anti-patterns

- Persisting a whole store without `partialize`.
- Storing object URLs, `File`, `Blob`, `Uint8Array`, or signatures.
- Using `localStorage` directly outside `guarded-storage.ts`.
- Parsing persisted data with `as` instead of zod.
- Keeping undo history across workspace close.
