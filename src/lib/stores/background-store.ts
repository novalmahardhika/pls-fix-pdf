"use client";

import { create } from "zustand";

import {
  DEFAULT_TOLERANCE,
  type BackgroundEdit,
  type BackgroundReplacementKind,
  type BackgroundStroke,
  type BackgroundStrokePoint,
  type ImageFit,
  type OutputImageFormat,
} from "@/lib/image-background";
import type { PixelBuffer } from "@/lib/pixels";

export type BackgroundBrushMode = "select" | "deselect";

export interface BackgroundSource {
  file: File;
  image: PixelBuffer;
  preview: PixelBuffer;
}

const DEFAULT_BRUSH_SIZE = 10;

function createInitialState() {
  return {
    source: null as BackgroundSource | null,
    decodeError: null as { file: File; message: string } | null,

    tolerance: DEFAULT_TOLERANCE,
    feather: true,

    brushMode: "select" as BackgroundBrushMode,
    brushSize: DEFAULT_BRUSH_SIZE,
    /** Selected areas waiting for the user to remove or restore them. */
    pendingStrokes: [] as BackgroundStroke[],
    /** Applied manual selections, in order. */
    edits: [] as BackgroundEdit[],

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

  setBrushMode: (mode: BackgroundBrushMode) => void;
  setBrushSize: (size: number) => void;
  beginStroke: (point: BackgroundStrokePoint) => boolean;
  extendStroke: (point: BackgroundStrokePoint) => void;
  applySelection: (action: BackgroundEdit["action"]) => void;
  undo: () => void;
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
    pendingStrokes: [] as BackgroundStroke[],
    edits: [] as BackgroundEdit[],
    nameOverride: null as string | null,
  };
}

export const useBackgroundStore = create<BackgroundState>()((set, get) => ({
  ...createInitialState(),

  setSource: (source) =>
    set({
      source,
      decodeError: null,
      ...sourceReset(),
    }),

  setDecodeError: (decodeError) =>
    set({
      source: null,
      decodeError,
      ...sourceReset(),
    }),

  clearSource: () =>
    set({
      source: null,
      decodeError: null,
      ...sourceReset(),
    }),

  reset: () => set(createInitialState()),

  setTolerance: (tolerance) => set({ tolerance }),
  setFeather: (feather) => set({ feather }),

  setBrushMode: (brushMode) => set({ brushMode }),
  setBrushSize: (brushSize) => set({ brushSize }),

  beginStroke: (point) => {
    const { brushMode, brushSize, pendingStrokes } = get();
    if (
      brushMode === "deselect" &&
      !pendingStrokes.some((stroke) => stroke.mode === "add")
    ) {
      return false;
    }
    const stroke: BackgroundStroke = {
      mode: brushMode === "select" ? "add" : "subtract",
      size: brushSize / 100,
      points: [point],
    };
    set({ pendingStrokes: [...pendingStrokes, stroke] });
    return true;
  },

  extendStroke: (point) => {
    const current = get().pendingStrokes;
    const last = current.at(-1);
    if (!last) return;
    const tail = last.points.at(-1);
    if (tail && Math.hypot(point.x - tail.x, point.y - tail.y) < 0.0025) {
      return;
    }
    set({
      pendingStrokes: [
        ...current.slice(0, -1),
        { ...last, points: [...last.points, point] },
      ],
    });
  },

  applySelection: (action) => {
    const { pendingStrokes, edits } = get();
    if (pendingStrokes.length === 0) return;
    set({
      pendingStrokes: [],
      edits: [...edits, { action, strokes: pendingStrokes }],
    });
  },

  undo: () => {
    const { pendingStrokes, edits } = get();
    if (pendingStrokes.length > 0) {
      set({ pendingStrokes: pendingStrokes.slice(0, -1) });
    } else if (edits.length > 0) {
      set({ edits: edits.slice(0, -1) });
    }
  },

  clearPending: () => set({ pendingStrokes: [] }),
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
}));
