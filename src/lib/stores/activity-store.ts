"use client";

import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";

import { ACTIVITY_LIMIT } from "@/lib/config";
import { createId } from "@/lib/id";
import { STORAGE_KEYS } from "@/lib/storage/keys";
import { activitySchema } from "@/lib/storage/schemas";
import { getGuardedStorage } from "@/lib/storage/guarded-storage";
import type { ActivityEntry } from "@/lib/pdf/types";

interface ActivityState {
  entries: ActivityEntry[];
  record: (entry: Omit<ActivityEntry, "id" | "at">) => void;
  clear: () => void;
}

function extractEntries(value: unknown): ActivityEntry[] | null {
  if (typeof value !== "object" || value === null || !("entries" in value)) {
    return null;
  }
  const parsed = activitySchema.safeParse(
    (value as { entries: unknown }).entries,
  );
  return parsed.success ? parsed.data : null;
}

export const useActivityStore = create<ActivityState>()(
  persist(
    (set) => ({
      entries: [],
      record: (entry) =>
        set((state) => ({
          entries: [
            {
              ...entry,
              id: createId(),
              at: Date.now(),
            },
            ...state.entries,
          ].slice(0, ACTIVITY_LIMIT),
        })),
      clear: () => set({ entries: [] }),
    }),
    {
      name: STORAGE_KEYS.activity,
      version: 1,
      storage: createJSONStorage(() => getGuardedStorage()),
      skipHydration: true,
      merge: (persisted, current) => {
        const entries = extractEntries(persisted);
        return entries ? { ...current, entries } : current;
      },
    },
  ),
);
