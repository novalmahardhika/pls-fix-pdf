"use client";

import { useBackgroundStore } from "@/lib/stores/background-store";
import { useDocumentsStore } from "@/lib/stores/documents-store";
import { useEditorStore } from "@/lib/stores/editor-store";

export interface ActiveHistory {
  scope: "background" | "document";
  canUndo: boolean;
  canRedo: boolean;
  undo: () => void;
  redo: () => void;
}

/**
 * Undo/redo for whatever surface is active: image background edits have their
 * own history, everything else uses the PDF page history.
 */
export function useActiveHistory(): ActiveHistory {
  const activeTool = useEditorStore((state) => state.activeTool);
  const documentPast = useDocumentsStore((state) => state.past.length);
  const documentFuture = useDocumentsStore((state) => state.future.length);
  const documentUndo = useDocumentsStore((state) => state.undo);
  const documentRedo = useDocumentsStore((state) => state.redo);
  const backgroundPast = useBackgroundStore(
    (state) =>
      state.draftPolygon.length +
      state.pendingSelections.length +
      state.edits.length,
  );
  const backgroundFuture = useBackgroundStore(
    (state) => state.redoStack.length,
  );
  const backgroundUndo = useBackgroundStore((state) => state.undo);
  const backgroundRedo = useBackgroundStore((state) => state.redo);

  if (activeTool === "background") {
    return {
      scope: "background",
      canUndo: backgroundPast > 0,
      canRedo: backgroundFuture > 0,
      undo: backgroundUndo,
      redo: backgroundRedo,
    };
  }

  return {
    scope: "document",
    canUndo: documentPast > 0,
    canRedo: documentFuture > 0,
    undo: documentUndo,
    redo: documentRedo,
  };
}
