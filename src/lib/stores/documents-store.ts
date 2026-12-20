"use client";

import { create } from "zustand";

import { createId } from "@/lib/id";
import type { SourceDocument, WorkspacePage } from "@/lib/pdf/types";
import { useEditStore } from "@/lib/stores/edit-store";
import { useSigningStore } from "@/lib/stores/signing-store";

const HISTORY_LIMIT = 50;

interface Snapshot {
  pages: WorkspacePage[];
  activePageId: string | null;
}

interface DocumentsState {
  sources: SourceDocument[];
  pages: WorkspacePage[];
  activePageId: string | null;
  past: Snapshot[];
  future: Snapshot[];
  addSource: (source: SourceDocument) => void;
  removeSource: (sourceId: string) => void;
  clearWorkspace: () => void;
  setActivePage: (pageId: string) => void;
  reorderPages: (activeId: string, overId: string) => void;
  rotatePages: (pageIds: string[], delta: number) => void;
  deletePages: (pageIds: string[]) => void;
  duplicatePages: (pageIds: string[]) => void;
  undo: () => void;
  redo: () => void;
}

function snapshot(state: DocumentsState): Snapshot {
  return { pages: state.pages, activePageId: state.activePageId };
}

function withHistory(
  state: DocumentsState,
  patch: Partial<Pick<DocumentsState, "pages" | "activePageId" | "sources">>,
): Partial<DocumentsState> {
  return {
    ...patch,
    past: [...state.past.slice(-(HISTORY_LIMIT - 1)), snapshot(state)],
    future: [],
  };
}

function pagesForSource(source: SourceDocument): WorkspacePage[] {
  return Array.from({ length: source.pageCount }, (_, sourceIndex) => ({
    id: createId(),
    sourceId: source.id,
    sourceIndex,
    rotation: 0,
  }));
}

export const useDocumentsStore = create<DocumentsState>()((set, get) => ({
  sources: [],
  pages: [],
  activePageId: null,
  past: [],
  future: [],

  addSource: (source) =>
    set((state) => {
      const pages = pagesForSource(source);
      return withHistory(state, {
        sources: [...state.sources, source],
        pages: [...state.pages, ...pages],
        activePageId: state.activePageId ?? pages[0]?.id ?? null,
      });
    }),

  removeSource: (sourceId) => {
    set((state) => {
      const nextPages = state.pages.filter((page) => page.sourceId !== sourceId);
      const activeRemoved =
        state.activePageId !== null &&
        !nextPages.some((page) => page.id === state.activePageId);
      return withHistory(state, {
        sources: state.sources.filter((source) => source.id !== sourceId),
        pages: nextPages,
        activePageId: activeRemoved
          ? (nextPages[0]?.id ?? null)
          : state.activePageId,
      });
    });
    useSigningStore
      .getState()
      .keepPlacementsForPages(get().pages.map((page) => page.id));
    useEditStore
      .getState()
      .keepEditsForPages(get().pages.map((page) => page.id));
  },

  clearWorkspace: () => {
    useSigningStore.getState().clearPlacements();
    useEditStore.getState().clearEdits();
    set({
      sources: [],
      pages: [],
      activePageId: null,
      past: [],
      future: [],
    });
  },

  setActivePage: (pageId) => set({ activePageId: pageId }),

  reorderPages: (activeId, overId) =>
    set((state) => {
      if (activeId === overId) return state;
      const from = state.pages.findIndex((page) => page.id === activeId);
      const to = state.pages.findIndex((page) => page.id === overId);
      if (from < 0 || to < 0) return state;

      const next = [...state.pages];
      const [moved] = next.splice(from, 1);
      if (!moved) return state;
      next.splice(to, 0, moved);
      return withHistory(state, { pages: next });
    }),

  rotatePages: (pageIds, delta) =>
    set((state) => {
      if (pageIds.length === 0) return state;
      const ids = new Set(pageIds);
      return withHistory(state, {
        pages: state.pages.map((page) =>
          ids.has(page.id)
            ? { ...page, rotation: (page.rotation + delta + 360) % 360 }
            : page,
        ),
      });
    }),

  deletePages: (pageIds) => {
    set((state) => {
      if (pageIds.length === 0) return state;
      const ids = new Set(pageIds);
      const next = state.pages.filter((page) => !ids.has(page.id));
      const activeRemoved =
        state.activePageId !== null && ids.has(state.activePageId);
      return withHistory(state, {
        pages: next,
        activePageId: activeRemoved
          ? (next[0]?.id ?? null)
          : state.activePageId,
      });
    });
    useSigningStore
      .getState()
      .keepPlacementsForPages(get().pages.map((page) => page.id));
    useEditStore
      .getState()
      .keepEditsForPages(get().pages.map((page) => page.id));
  },

  duplicatePages: (pageIds) =>
    set((state) => {
      if (pageIds.length === 0) return state;
      const ids = new Set(pageIds);
      const next: WorkspacePage[] = [];
      for (const page of state.pages) {
        next.push(page);
        if (ids.has(page.id)) {
          next.push({ ...page, id: createId() });
        }
      }
      return withHistory(state, { pages: next });
    }),

  undo: () => {
    set((state) => {
      const previous = state.past.at(-1);
      if (!previous) return state;
      return {
        pages: previous.pages,
        activePageId: previous.activePageId,
        past: state.past.slice(0, -1),
        future: [snapshot(state), ...state.future].slice(0, HISTORY_LIMIT),
      };
    });
    useSigningStore
      .getState()
      .keepPlacementsForPages(get().pages.map((page) => page.id));
    useEditStore
      .getState()
      .keepEditsForPages(get().pages.map((page) => page.id));
  },

  redo: () => {
    set((state) => {
      const next = state.future[0];
      if (!next) return state;
      return {
        pages: next.pages,
        activePageId: next.activePageId,
        past: [...state.past, snapshot(state)].slice(-HISTORY_LIMIT),
        future: state.future.slice(1),
      };
    });
    useSigningStore
      .getState()
      .keepPlacementsForPages(get().pages.map((page) => page.id));
    useEditStore
      .getState()
      .keepEditsForPages(get().pages.map((page) => page.id));
  },
}));

export function getPageLabel(
  page: WorkspacePage,
  sources: SourceDocument[],
): string {
  const source = sources.find((item) => item.id === page.sourceId);
  return source ? `${source.name} · page ${page.sourceIndex + 1}` : "Page";
}

export function getActivePage(): WorkspacePage | undefined {
  const { pages, activePageId } = useDocumentsStore.getState();
  return pages.find((page) => page.id === activePageId) ?? pages[0];
}

export function getSourceById(sourceId: string): SourceDocument | undefined {
  return useDocumentsStore
    .getState()
    .sources.find((source) => source.id === sourceId);
}
