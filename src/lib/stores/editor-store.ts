"use client";

import { create } from "zustand";

import type { ToolId } from "@/lib/pdf/types";
import { useDocumentsStore } from "./documents-store";

interface SelectOptions {
  toggle?: boolean;
  range?: boolean;
}

export type FillSignTab = "form" | "sign";

interface EditorState {
  activeTool: ToolId;
  selectedPageIds: string[];
  lastSelectedId: string | null;
  zoom: number;
  viewMode: "grid" | "single";
  inspectorOpen: boolean;
  /** Active tab of the Fill & sign panel; the Sign tab drives the main stage. */
  fillSignTab: FillSignTab;
  setTool: (tool: ToolId) => void;
  setFillSignTab: (tab: FillSignTab) => void;
  selectPage: (pageId: string, options?: SelectOptions) => void;
  setSelection: (pageIds: string[]) => void;
  clearSelection: () => void;
  selectAll: () => void;
  setZoom: (zoom: number) => void;
  setViewMode: (mode: "grid" | "single") => void;
  setInspectorOpen: (open: boolean) => void;
}

function clampZoom(zoom: number): number {
  return Math.min(2, Math.max(0.5, Math.round(zoom * 100) / 100));
}

export const useEditorStore = create<EditorState>()((set) => ({
  activeTool: "organize",
  selectedPageIds: [],
  lastSelectedId: null,
  zoom: 1,
  viewMode: "grid",
  inspectorOpen: false,
  fillSignTab: "form",

  setTool: (activeTool) =>
    set((state) => {
      if (state.activeTool === activeTool) return state;
      // Leaving Fill & sign resets its panel tab, like an unmount would.
      return { activeTool, fillSignTab: "form" };
    }),

  setFillSignTab: (fillSignTab) => set({ fillSignTab }),

  selectPage: (pageId, options = {}) => {
    useDocumentsStore.getState().setActivePage(pageId);
    set((state) => {
      if (options.range && state.lastSelectedId) {
        const pages = useDocumentsStore.getState().pages;
        const from = pages.findIndex((page) => page.id === state.lastSelectedId);
        const to = pages.findIndex((page) => page.id === pageId);
        if (from >= 0 && to >= 0) {
          const [start, end] = from < to ? [from, to] : [to, from];
          return {
            selectedPageIds: pages
              .slice(start, end + 1)
              .map((page) => page.id),
            lastSelectedId: pageId,
          };
        }
      }

      if (options.toggle) {
        const selected = state.selectedPageIds.includes(pageId);
        return {
          selectedPageIds: selected
            ? state.selectedPageIds.filter((id) => id !== pageId)
            : [...state.selectedPageIds, pageId],
          lastSelectedId: pageId,
        };
      }

      return {
        selectedPageIds: [pageId],
        lastSelectedId: pageId,
      };
    });
  },

  setSelection: (selectedPageIds) => {
    const last = selectedPageIds.at(-1);
    if (last) useDocumentsStore.getState().setActivePage(last);
    set({ selectedPageIds, lastSelectedId: last ?? null });
  },

  clearSelection: () => set({ selectedPageIds: [], lastSelectedId: null }),

  selectAll: () =>
    set({
      selectedPageIds: useDocumentsStore.getState().pages.map((page) => page.id),
      lastSelectedId: null,
    }),

  setZoom: (zoom) => set({ zoom: clampZoom(zoom) }),
  setViewMode: (viewMode) => set({ viewMode }),
  setInspectorOpen: (inspectorOpen) => set({ inspectorOpen }),
}));
