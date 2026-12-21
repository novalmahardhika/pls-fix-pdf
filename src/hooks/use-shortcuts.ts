"use client";

import { useEffect } from "react";

import { exportPdf } from "@/lib/pdf/actions";
import { useDocumentsStore } from "@/lib/stores/documents-store";
import { useEditorStore } from "@/lib/stores/editor-store";
import { useActiveHistory } from "./use-active-history";

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return Boolean(
    target.closest(
      "input, textarea, select, [contenteditable='true'], [role='textbox']",
    ),
  );
}

function isSignatureOverlayTarget(target: EventTarget | null): boolean {
  return (
    target instanceof Element && Boolean(target.closest("[data-signature-overlay]"))
  );
}

export function useWorkspaceShortcuts(): void {
  const { undo: undoActive, redo: redoActive } = useActiveHistory();

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (
        isEditableTarget(event.target) ||
        isSignatureOverlayTarget(event.target)
      ) {
        return;
      }
      const mod = event.metaKey || event.ctrlKey;
      const editor = useEditorStore.getState();
      const documents = useDocumentsStore.getState();

      if (mod && event.key.toLowerCase() === "z") {
        event.preventDefault();
        if (event.shiftKey) redoActive();
        else undoActive();
        return;
      }

      if (mod && event.key.toLowerCase() === "y") {
        event.preventDefault();
        redoActive();
        return;
      }

      if (mod && event.key.toLowerCase() === "a") {
        event.preventDefault();
        editor.selectAll();
        return;
      }

      if (mod && event.key.toLowerCase() === "e") {
        event.preventDefault();
        if (documents.pages.length > 0) void exportPdf();
        return;
      }

      if (event.key === "Escape") {
        editor.clearSelection();
        return;
      }

      if (event.key === "Delete" || event.key === "Backspace") {
        if (editor.selectedPageIds.length === 0) return;
        event.preventDefault();
        documents.deletePages(editor.selectedPageIds);
        editor.clearSelection();
        return;
      }

      if (event.key.toLowerCase() === "r") {
        const ids =
          editor.selectedPageIds.length > 0
            ? editor.selectedPageIds
            : documents.activePageId
              ? [documents.activePageId]
              : [];
        if (ids.length === 0) return;
        event.preventDefault();
        documents.rotatePages(ids, event.shiftKey ? -90 : 90);
        return;
      }

      if (event.key === "+" || event.key === "=") {
        editor.setZoom(editor.zoom + 0.1);
        return;
      }
      if (event.key === "-") {
        editor.setZoom(editor.zoom - 0.1);
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [undoActive, redoActive]);
}
