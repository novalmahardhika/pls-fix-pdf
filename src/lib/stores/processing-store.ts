"use client";

import { create } from "zustand";

import type { ProgressUpdate } from "@/lib/pdf/worker-protocol";

interface ProcessingState {
  active: boolean;
  jobId: string | null;
  label: string;
  completed: number;
  total: number;
  start: (jobId: string, label: string, total: number) => void;
  update: (progress: ProgressUpdate) => void;
  finish: () => void;
}

export const useProcessingStore = create<ProcessingState>()((set) => ({
  active: false,
  jobId: null,
  label: "",
  completed: 0,
  total: 0,
  start: (jobId, label, total) =>
    set({
      active: true,
      jobId,
      label,
      completed: 0,
      total: Math.max(1, total),
    }),
  update: (progress) =>
    set({
      label: progress.phase,
      completed: progress.completed,
      total: Math.max(1, progress.total),
    }),
  finish: () =>
    set({
      active: false,
      jobId: null,
      label: "",
      completed: 0,
      total: 0,
    }),
}));
