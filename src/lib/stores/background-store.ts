"use client";

import { create } from "zustand";

import {
  DEFAULT_TOLERANCE,
  type BackgroundEdit,
  type BackgroundPolygon,
  type BackgroundReplacementKind,
  type BackgroundSelection,
  type BackgroundStroke,
  type BackgroundStrokePoint,
  type ImageFit,
  type OutputImageFormat,
} from "@/lib/image-background";
import type { PixelBuffer } from "@/lib/pixels";

export type BackgroundBrushMode = "select" | "deselect";
export type BackgroundSelectionTool = "brush" | "lasso" | "magnetic";

function isPolygonTool(tool: BackgroundSelectionTool): boolean {
  return tool === "lasso" || tool === "magnetic";
}

export interface BackgroundSource {
  file: File;
  image: PixelBuffer;
  preview: PixelBuffer;
}

const DEFAULT_BRUSH_SIZE = 10;

export interface BackgroundSnapshot {
  draftPolygon: BackgroundStrokePoint[];
  pendingSelections: BackgroundSelection[];
  edits: BackgroundEdit[];
}

export type BackgroundUndoEntry =
  | { kind: "draft"; point: BackgroundStrokePoint }
  | { kind: "pending"; selection: BackgroundSelection }
  | { kind: "edit"; edit: BackgroundEdit };

function snapshot(state: BackgroundData): BackgroundSnapshot {
  return {
    draftPolygon: state.draftPolygon,
    pendingSelections: state.pendingSelections,
    edits: state.edits,
  };
}

function sameSnapshot(
  before: BackgroundSnapshot,
  after: BackgroundSnapshot,
): boolean {
  return (
    before.draftPolygon === after.draftPolygon &&
    before.pendingSelections === after.pendingSelections &&
    before.edits === after.edits
  );
}

function createInitialState() {
  return {
    source: null as BackgroundSource | null,
    decodeError: null as { file: File; message: string } | null,

    tolerance: DEFAULT_TOLERANCE,
    feather: true,

    selectionTool: "brush" as BackgroundSelectionTool,
    brushMode: "select" as BackgroundBrushMode,
    brushSize: DEFAULT_BRUSH_SIZE,
    lassoRoundCorners: false,
    /** Corner radius as a percentage of the image's longer side. */
    lassoCornerRadius: 12,
    /** Magnetic lasso search radius as a percentage of the image's longer side. */
    magneticRadius: 6,
    /** Magnetic lasso edge sensitivity, 0..100; higher snaps to weaker edges. */
    magneticSensitivity: 40,
    /** Selected brush strokes and closed polygons waiting to be applied. */
    pendingSelections: [] as BackgroundSelection[],
    /** Points of a polygon lasso currently being placed. */
    draftPolygon: [] as BackgroundStrokePoint[],
    /** Applied manual selections, in order. */
    edits: [] as BackgroundEdit[],
    /** Items removed by undo, newest last, ready to be redone. */
    redoStack: [] as BackgroundUndoEntry[],

    replacementKind: "transparent" as BackgroundReplacementKind,
    color: "#ffffff",
    backgroundImage: null as BackgroundSource | null,
    backgroundBusy: false,
    backgroundError: null as string | null,
    fit: "cover" as ImageFit,
    opacity: 100,
    format: "png" as OutputImageFormat,
    quality: 92,
    nameOverride: null as string | null,
    exporting: false,
  };
}

type BackgroundData = ReturnType<typeof createInitialState>;

interface BackgroundActions {
  setSource: (source: BackgroundSource) => void;
  setDecodeError: (error: { file: File; message: string }) => void;
  clearSource: () => void;
  reset: () => void;

  setTolerance: (tolerance: number) => void;
  setFeather: (feather: boolean) => void;

  setSelectionTool: (tool: BackgroundSelectionTool) => void;
  setBrushMode: (mode: BackgroundBrushMode) => void;
  setBrushSize: (size: number) => void;
  setLassoRoundCorners: (rounded: boolean) => void;
  setLassoCornerRadius: (size: number) => void;
  setMagneticRadius: (radius: number) => void;
  setMagneticSensitivity: (sensitivity: number) => void;
  beginStroke: (point: BackgroundStrokePoint) => boolean;
  extendStroke: (point: BackgroundStrokePoint) => void;
  addPolygonPoint: (point: BackgroundStrokePoint) => boolean;
  closePolygon: () => boolean;
  cancelPolygon: () => void;
  applySelection: (action: BackgroundEdit["action"]) => void;
  undo: () => void;
  redo: () => void;
  clearPending: () => void;
  clearEdits: () => void;

  setReplacementKind: (kind: BackgroundReplacementKind) => void;
  setColor: (color: string) => void;
  setBackgroundImage: (source: BackgroundSource | null) => void;
  setBackgroundBusy: (busy: boolean) => void;
  setBackgroundError: (message: string | null) => void;
  setFit: (fit: ImageFit) => void;
  setOpacity: (opacity: number) => void;
  setFormat: (format: OutputImageFormat) => void;
  setQuality: (quality: number) => void;
  setNameOverride: (value: string | null) => void;
  setExporting: (exporting: boolean) => void;
}

type BackgroundState = BackgroundData & BackgroundActions;

function sourceReset() {
  return {
    pendingSelections: [] as BackgroundSelection[],
    draftPolygon: [] as BackgroundStrokePoint[],
    edits: [] as BackgroundEdit[],
    redoStack: [] as BackgroundUndoEntry[],
    nameOverride: null as string | null,
  };
}

type BackgroundSet = (
  partial:
    | Partial<BackgroundState>
    | ((state: BackgroundState) => Partial<BackgroundState>),
) => void;

export const useBackgroundStore = create<BackgroundState>()((rawSet, get) => {
  const set: BackgroundSet = (partial) => {
    const before = snapshot(get());
    rawSet(partial);
    const after = snapshot(get());
    if (sameSnapshot(before, after)) return;
    if (get().redoStack.length > 0) rawSet({ redoStack: [] });
  };

  return {
    ...createInitialState(),

    setSource: (source) =>
      rawSet({
        source,
        decodeError: null,
        ...sourceReset(),
      }),

    setDecodeError: (decodeError) =>
      rawSet({
        source: null,
        decodeError,
        ...sourceReset(),
      }),

    clearSource: () =>
      rawSet({
        source: null,
        decodeError: null,
        ...sourceReset(),
      }),

    reset: () => rawSet(createInitialState()),

    setTolerance: (tolerance) => set({ tolerance }),
    setFeather: (feather) => set({ feather }),

    setSelectionTool: (selectionTool) => {
      if (get().selectionTool === selectionTool) return;
      rawSet({ selectionTool, draftPolygon: [] });
    },

    setBrushMode: (brushMode) => {
      if (get().brushMode === brushMode) return;
      rawSet({ brushMode, draftPolygon: [] });
    },

    setBrushSize: (brushSize) => set({ brushSize }),
    setLassoRoundCorners: (lassoRoundCorners) => set({ lassoRoundCorners }),
    setLassoCornerRadius: (lassoCornerRadius) => set({ lassoCornerRadius }),
    setMagneticRadius: (magneticRadius) => set({ magneticRadius }),
    setMagneticSensitivity: (magneticSensitivity) =>
      set({ magneticSensitivity }),

    beginStroke: (point) => {
      const { selectionTool, brushMode, brushSize, pendingSelections } = get();
      if (selectionTool !== "brush") return false;
      if (
        brushMode === "deselect" &&
        !pendingSelections.some((selection) => selection.mode === "add")
      ) {
        return false;
      }
      const stroke: BackgroundStroke = {
        kind: "stroke",
        mode: brushMode === "select" ? "add" : "subtract",
        size: brushSize / 100,
        points: [point],
      };
      set({ pendingSelections: [...pendingSelections, stroke] });
      return true;
    },

    extendStroke: (point) => {
      const current = get().pendingSelections;
      const last = current.at(-1);
      if (!last || last.kind !== "stroke") return;
      const tail = last.points.at(-1);
      if (tail && Math.hypot(point.x - tail.x, point.y - tail.y) < 0.0025) {
        return;
      }
      const next: BackgroundStroke = {
        ...last,
        points: [...last.points, point],
      };
      // One history entry per stroke: extending must not flood the undo stack.
      rawSet({
        pendingSelections: [...current.slice(0, -1), next],
      });
    },

    addPolygonPoint: (point) => {
      const { selectionTool, draftPolygon } = get();
      if (!isPolygonTool(selectionTool)) return false;
      const last = draftPolygon.at(-1);
      if (last && Math.hypot(point.x - last.x, point.y - last.y) < 0.001) {
        return false;
      }
      set({ draftPolygon: [...draftPolygon, point] });
      return true;
    },

    closePolygon: () => {
      const {
        selectionTool,
        brushMode,
        draftPolygon,
        pendingSelections,
        lassoRoundCorners,
        lassoCornerRadius,
      } = get();
      if (!isPolygonTool(selectionTool) || draftPolygon.length < 3) {
        return false;
      }
      if (
        brushMode === "deselect" &&
        !pendingSelections.some((selection) => selection.mode === "add")
      ) {
        set({ draftPolygon: [] });
        return false;
      }
      const polygon: BackgroundPolygon = {
        kind: "polygon",
        mode: brushMode === "select" ? "add" : "subtract",
        points: draftPolygon,
        cornerRadius: lassoRoundCorners ? lassoCornerRadius / 100 : 0,
      };
      set({
        pendingSelections: [...pendingSelections, polygon],
        draftPolygon: [],
      });
      return true;
    },

    cancelPolygon: () => set({ draftPolygon: [] }),

    applySelection: (action) => {
      const { pendingSelections, edits } = get();
      if (pendingSelections.length === 0) return;
      set({
        pendingSelections: [],
        edits: [...edits, { action, selections: pendingSelections }],
      });
    },

    undo: () => {
      const { draftPolygon, pendingSelections, edits } = get();
      if (draftPolygon.length > 0) {
        const point = draftPolygon.at(-1);
        if (!point) return;
        rawSet((state) => ({
          draftPolygon: state.draftPolygon.slice(0, -1),
          redoStack: [...state.redoStack, { kind: "draft", point }],
        }));
      } else if (pendingSelections.length > 0) {
        const selection = pendingSelections.at(-1);
        if (!selection) return;
        rawSet((state) => ({
          pendingSelections: state.pendingSelections.slice(0, -1),
          redoStack: [...state.redoStack, { kind: "pending", selection }],
        }));
      } else if (edits.length > 0) {
        const edit = edits.at(-1);
        if (!edit) return;
        rawSet((state) => ({
          edits: state.edits.slice(0, -1),
          redoStack: [...state.redoStack, { kind: "edit", edit }],
        }));
      }
    },

    redo: () => {
      const entry = get().redoStack.at(-1);
      if (!entry) return;
      rawSet((state) => {
        const redoStack = state.redoStack.slice(0, -1);
        if (entry.kind === "draft") {
          return {
            draftPolygon: [...state.draftPolygon, entry.point],
            redoStack,
          };
        }
        if (entry.kind === "pending") {
          return {
            pendingSelections: [...state.pendingSelections, entry.selection],
            redoStack,
          };
        }
        return { edits: [...state.edits, entry.edit], redoStack };
      });
    },

    clearPending: () => set({ pendingSelections: [], draftPolygon: [] }),
    clearEdits: () => set({ edits: [] }),

    setReplacementKind: (replacementKind) => set({ replacementKind }),
    setColor: (color) => set({ color }),
    setBackgroundImage: (backgroundImage) => set({ backgroundImage }),
    setBackgroundBusy: (backgroundBusy) => set({ backgroundBusy }),
    setBackgroundError: (backgroundError) => set({ backgroundError }),
    setFit: (fit) => set({ fit }),
    setOpacity: (opacity) => set({ opacity }),
    setFormat: (format) => set({ format }),
    setQuality: (quality) => set({ quality }),
    setNameOverride: (nameOverride) => set({ nameOverride }),
    setExporting: (exporting) => set({ exporting }),
  };
});
