"use client";

import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";

import { STORAGE_KEYS } from "@/lib/storage/keys";
import {
  preferencesSchema,
  type PreferencesValues,
} from "@/lib/storage/schemas";
import { getGuardedStorage } from "@/lib/storage/guarded-storage";

interface PreferencesState extends PreferencesValues {
  setDpi: (dpi: number) => void;
  setJpegQuality: (quality: number) => void;
  setPageSize: (pageSize: PreferencesValues["pageSize"]) => void;
  setMargin: (margin: number) => void;
  setFlattenForms: (flatten: boolean) => void;
  setWatermarkColor: (color: string) => void;
  setPageNumberColor: (color: string) => void;
}

const defaults = preferencesSchema.parse({});

export const usePreferencesStore = create<PreferencesState>()(
  persist(
    (set) => ({
      ...defaults,

      setDpi: (dpi) => set({ dpi }),
      setJpegQuality: (jpegQuality) => set({ jpegQuality }),
      setPageSize: (pageSize) => set({ pageSize }),
      setMargin: (margin) => set({ margin }),
      setFlattenForms: (flattenForms) => set({ flattenForms }),
      setWatermarkColor: (watermarkColor) => set({ watermarkColor }),
      setPageNumberColor: (pageNumberColor) => set({ pageNumberColor }),
    }),
    {
      name: STORAGE_KEYS.preferences,
      version: 1,
      storage: createJSONStorage(() => getGuardedStorage()),
      skipHydration: true,
      partialize: (state) => ({
        dpi: state.dpi,
        jpegQuality: state.jpegQuality,
        pageSize: state.pageSize,
        margin: state.margin,
        flattenForms: state.flattenForms,
        watermarkColor: state.watermarkColor,
        pageNumberColor: state.pageNumberColor,
      }),
      merge: (persisted, current) => {
        const parsed = preferencesSchema.safeParse(persisted);
        return parsed.success ? { ...current, ...parsed.data } : current;
      },
    },
  ),
);
