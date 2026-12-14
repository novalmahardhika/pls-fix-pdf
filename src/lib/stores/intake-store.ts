"use client";

import { create } from "zustand";

interface IntakeState {
  files: File[];
  addFiles: (files: File[]) => void;
  removeAt: (index: number) => void;
  clearFiles: () => void;
  takeFiles: () => File[];
}

export const useIntakeStore = create<IntakeState>()((set, get) => ({
  files: [],
  addFiles: (files) => set({ files: [...get().files, ...files] }),
  removeAt: (index) =>
    set({ files: get().files.filter((_, position) => position !== index) }),
  clearFiles: () => set({ files: [] }),
  takeFiles: () => {
    const files = get().files;
    if (files.length > 0) set({ files: [] });
    return files;
  },
}));
