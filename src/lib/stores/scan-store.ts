"use client";

import { create } from "zustand";

import { createId } from "@/lib/id";
import {
  FULL_CROP,
  normalizeCrop,
  normalizeRotation,
  rotateCrop,
  type ScanCrop,
  type ScanFilter,
} from "@/lib/scan/scan-image";

export interface ScanPage {
  id: string;
  name: string;
  file: File;
  /** Natural pixel size of the photo before rotation. */
  width: number;
  height: number;
  rotation: 0 | 90 | 180 | 270;
  /** Normalized crop in the rotated image's space. */
  crop: ScanCrop;
  filter: ScanFilter;
}

export interface ScanPageInput {
  file: File;
  width: number;
  height: number;
}

interface ScanState {
  /** True once the Scan tool has been opened from the landing page. */
  sessionOpen: boolean;
  cameraOpen: boolean;
  pages: ScanPage[];
  activePageId: string | null;
  defaultFilter: ScanFilter;
  openSession: () => void;
  closeSession: () => void;
  setCameraOpen: (open: boolean) => void;
  addPages: (items: ScanPageInput[]) => number;
  removePage: (pageId: string) => void;
  movePage: (pageId: string, delta: number) => void;
  rotatePage: (pageId: string, delta: number) => void;
  setCrop: (pageId: string, crop: ScanCrop) => void;
  resetCrop: (pageId: string) => void;
  setFilter: (pageId: string, filter: ScanFilter) => void;
  setDefaultFilter: (filter: ScanFilter) => void;
  setActivePage: (pageId: string) => void;
  clearPages: () => void;
}

function createInitialState() {
  return {
    sessionOpen: false,
    cameraOpen: false,
    pages: [] as ScanPage[],
    activePageId: null as string | null,
    defaultFilter: "document" as ScanFilter,
  };
}

function updatePage(
  pages: ScanPage[],
  pageId: string,
  update: (page: ScanPage) => ScanPage,
): ScanPage[] {
  return pages.map((page) => (page.id === pageId ? update(page) : page));
}

export const useScanStore = create<ScanState>()((set, get) => ({
  ...createInitialState(),

  openSession: () => set({ sessionOpen: true }),

  closeSession: () => set(createInitialState()),

  setCameraOpen: (cameraOpen) => set({ cameraOpen }),

  addPages: (items) => {
    if (items.length === 0) return 0;
    const filter = get().defaultFilter;
    const added: ScanPage[] = items.map((item) => ({
      id: createId(),
      name: item.file.name,
      file: item.file,
      width: Math.max(1, item.width),
      height: Math.max(1, item.height),
      rotation: 0,
      crop: FULL_CROP,
      filter,
    }));
    set((state) => ({
      sessionOpen: true,
      pages: [...state.pages, ...added],
      activePageId: added.at(-1)?.id ?? state.activePageId,
    }));
    return added.length;
  },

  removePage: (pageId) =>
    set((state) => {
      const index = state.pages.findIndex((page) => page.id === pageId);
      if (index < 0) return state;
      const pages = state.pages.filter((page) => page.id !== pageId);
      const activePageId =
        state.activePageId === pageId
          ? (pages[Math.min(index, pages.length - 1)]?.id ?? null)
          : state.activePageId;
      return { pages, activePageId };
    }),

  movePage: (pageId, delta) =>
    set((state) => {
      const index = state.pages.findIndex((page) => page.id === pageId);
      const target = index + delta;
      if (index < 0 || target < 0 || target >= state.pages.length) {
        return state;
      }
      const pages = [...state.pages];
      const [moved] = pages.splice(index, 1);
      if (!moved) return state;
      pages.splice(target, 0, moved);
      return { pages };
    }),

  rotatePage: (pageId, delta) =>
    set((state) => ({
      pages: updatePage(state.pages, pageId, (page) => ({
        ...page,
        rotation: normalizeRotation(page.rotation + delta),
        crop: rotateCrop(page.crop, delta),
      })),
    })),

  setCrop: (pageId, crop) =>
    set((state) => ({
      pages: updatePage(state.pages, pageId, (page) => ({
        ...page,
        crop: normalizeCrop(crop),
      })),
    })),

  resetCrop: (pageId) =>
    set((state) => ({
      pages: updatePage(state.pages, pageId, (page) => ({
        ...page,
        crop: FULL_CROP,
      })),
    })),

  setFilter: (pageId, filter) =>
    set((state) => ({
      pages: updatePage(state.pages, pageId, (page) => ({
        ...page,
        filter,
      })),
    })),

  setDefaultFilter: (defaultFilter) => set({ defaultFilter }),

  setActivePage: (activePageId) => set({ activePageId }),

  clearPages: () => set({ pages: [], activePageId: null }),
}));
