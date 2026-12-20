"use client";

import { create } from "zustand";

import type { EditStyle, PdfRect } from "@/lib/edit/pdf-edit";
import { createId } from "@/lib/id";

export interface ReplaceTextEdit {
  id: string;
  pageId: string;
  kind: "replace";
  /** Id of the extracted text line being replaced. */
  lineId: string;
  /** Original line box in unrotated PDF points (y is the baseline). */
  rect: PdfRect;
  originalText: string;
  text: string;
  style: EditStyle;
}

export interface AddTextEdit {
  id: string;
  pageId: string;
  kind: "add";
  /** Baseline start in unrotated PDF points. */
  x: number;
  y: number;
  text: string;
  style: EditStyle;
}

export type PdfTextEdit = ReplaceTextEdit | AddTextEdit;

export type EditSelection =
  | { kind: "line"; pageId: string; lineId: string }
  | { kind: "edit"; pageId: string; editId: string }
  | { kind: "add"; pageId: string; x: number; y: number };

interface EditState {
  edits: PdfTextEdit[];
  selection: EditSelection | null;
  /** True while the user is picking a spot on the page for new text. */
  placing: boolean;
  selectLine: (pageId: string, lineId: string) => void;
  selectEdit: (editId: string) => void;
  beginAdd: (pageId: string, x: number, y: number) => void;
  setPlacing: (placing: boolean) => void;
  clearSelection: () => void;
  applyLineEdit: (input: {
    pageId: string;
    lineId: string;
    rect: PdfRect;
    originalText: string;
    text: string;
    style: EditStyle;
  }) => string;
  addEdit: (input: {
    pageId: string;
    x: number;
    y: number;
    text: string;
    style: EditStyle;
  }) => string;
  updateEdit: (id: string, patch: { text?: string; style?: EditStyle }) => void;
  removeEdit: (id: string) => void;
  keepEditsForPages: (pageIds: Iterable<string>) => void;
  clearEdits: () => void;
}

export const useEditStore = create<EditState>()((set) => ({
  edits: [],
  selection: null,
  placing: false,

  selectLine: (pageId, lineId) =>
    set((state) => {
      const existing = state.edits.find(
        (edit) =>
          edit.kind === "replace" &&
          edit.pageId === pageId &&
          edit.lineId === lineId,
      );
      return {
        placing: false,
        selection: existing
          ? { kind: "edit", pageId, editId: existing.id }
          : { kind: "line", pageId, lineId },
      };
    }),

  selectEdit: (editId) =>
    set((state) => {
      const edit = state.edits.find((item) => item.id === editId);
      if (!edit) return state;
      return {
        placing: false,
        selection: { kind: "edit", pageId: edit.pageId, editId: edit.id },
      };
    }),

  beginAdd: (pageId, x, y) =>
    set({
      placing: false,
      selection: { kind: "add", pageId, x, y },
    }),

  setPlacing: (placing) =>
    set(placing ? { placing: true, selection: null } : { placing: false }),

  clearSelection: () => set({ selection: null, placing: false }),

  applyLineEdit: (input) => {
    let id = createId();
    set((state) => {
      const existing = state.edits.find(
        (edit): edit is ReplaceTextEdit =>
          edit.kind === "replace" &&
          edit.pageId === input.pageId &&
          edit.lineId === input.lineId,
      );
      if (existing) {
        id = existing.id;
        return {
          edits: state.edits.map((edit) =>
            edit.id === existing.id
              ? { ...existing, text: input.text, style: input.style }
              : edit,
          ),
          selection: {
            kind: "edit",
            pageId: input.pageId,
            editId: existing.id,
          },
          placing: false,
        };
      }
      const created: ReplaceTextEdit = {
        id,
        pageId: input.pageId,
        kind: "replace",
        lineId: input.lineId,
        rect: input.rect,
        originalText: input.originalText,
        text: input.text,
        style: input.style,
      };
      return {
        edits: [...state.edits, created],
        selection: { kind: "edit", pageId: input.pageId, editId: id },
        placing: false,
      };
    });
    return id;
  },

  addEdit: (input) => {
    const id = createId();
    const created: AddTextEdit = {
      id,
      pageId: input.pageId,
      kind: "add",
      x: input.x,
      y: input.y,
      text: input.text,
      style: input.style,
    };
    set((state) => ({
      edits: [...state.edits, created],
      placing: false,
      selection: { kind: "edit", pageId: input.pageId, editId: id },
    }));
    return id;
  },

  updateEdit: (id, patch) =>
    set((state) => {
      if (!state.edits.some((edit) => edit.id === id)) return state;
      return {
        edits: state.edits.map((edit) =>
          edit.id === id ? { ...edit, ...patch } : edit,
        ),
      };
    }),

  removeEdit: (id) =>
    set((state) => {
      const edits = state.edits.filter((edit) => edit.id !== id);
      if (edits.length === state.edits.length) return state;
      const selection =
        state.selection?.kind === "edit" && state.selection.editId === id
          ? null
          : state.selection;
      return { edits, selection };
    }),

  keepEditsForPages: (pageIds) =>
    set((state) => {
      const allowed = new Set(pageIds);
      const edits = state.edits.filter((edit) => allowed.has(edit.pageId));
      const selection =
        state.selection && allowed.has(state.selection.pageId)
          ? state.selection
          : null;
      if (edits.length === state.edits.length && selection === state.selection) {
        return state;
      }
      return { edits, selection };
    }),

  clearEdits: () => set({ edits: [], selection: null, placing: false }),
}));
