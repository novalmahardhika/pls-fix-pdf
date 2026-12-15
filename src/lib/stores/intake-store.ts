"use client";

import { create } from "zustand";

interface IntakeState {
  files: File[];
  wordFiles: File[];
  addFiles: (files: File[]) => void;
  removeAt: (index: number) => void;
  clearFiles: () => void;
  takeFiles: () => File[];
  addWordFiles: (files: File[]) => void;
  removeWordAt: (index: number) => void;
  clearWordFiles: () => void;
  takeWordFiles: () => File[];
}

export const useIntakeStore = create<IntakeState>()((set, get) => ({
  files: [],
  wordFiles: [],
  addFiles: (files) => set({ files: [...get().files, ...files] }),
  removeAt: (index) =>
    set({ files: get().files.filter((_, position) => position !== index) }),
  clearFiles: () => set({ files: [] }),
  takeFiles: () => {
    const files = get().files;
    if (files.length > 0) set({ files: [] });
    return files;
  },
  addWordFiles: (wordFiles) =>
    set({ wordFiles: [...get().wordFiles, ...wordFiles] }),
  removeWordAt: (index) =>
    set({
      wordFiles: get().wordFiles.filter((_, position) => position !== index),
    }),
  clearWordFiles: () => set({ wordFiles: [] }),
  takeWordFiles: () => {
    const wordFiles = get().wordFiles;
    if (wordFiles.length > 0) set({ wordFiles: [] });
    return wordFiles;
  },
}));
