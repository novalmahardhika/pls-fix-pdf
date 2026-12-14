"use client";

import {
  ArrowDownToLineIcon,
  CheckCheckIcon,
  CopyIcon,
  RotateCcwIcon,
  RotateCwIcon,
  Trash2Icon,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  PanelSection,
  InlineNote,
} from "@/components/app/controls";
import { BaseNameField, Kbd, PageCountHint } from "./shared";
import { useBaseName } from "@/hooks/use-base-name";
import { exportPdf } from "@/lib/pdf/actions";
import { useDocumentsStore } from "@/lib/stores/documents-store";
import { useEditorStore } from "@/lib/stores/editor-store";
import { useProcessingStore } from "@/lib/stores/processing-store";

export function OrganizePanel({ close }: { close?: () => void }) {
  const pages = useDocumentsStore((state) => state.pages);
  const activePageId = useDocumentsStore((state) => state.activePageId);
  const rotatePages = useDocumentsStore((state) => state.rotatePages);
  const deletePages = useDocumentsStore((state) => state.deletePages);
  const duplicatePages = useDocumentsStore((state) => state.duplicatePages);
  const selectedPageIds = useEditorStore((state) => state.selectedPageIds);
  const selectAll = useEditorStore((state) => state.selectAll);
  const clearSelection = useEditorStore((state) => state.clearSelection);
  const processing = useProcessingStore((state) => state.active);
  const [baseName, setBaseName] = useBaseName();

  const targetIds =
    selectedPageIds.length > 0
      ? selectedPageIds
      : activePageId
        ? [activePageId]
        : [];
  const hasTargets = targetIds.length > 0;

  return (
    <div className="flex flex-col gap-6">
      <PanelSection
        title="Selected pages"
        description="Drag cards to reorder. Click a page to select it, Ctrl/⌘-click to add, Shift-click for a range."
      >
        <div className="flex items-center justify-between gap-2 rounded-lg border bg-muted/30 px-3 py-2 text-xs">
          <span>
            {selectedPageIds.length > 0
              ? `${selectedPageIds.length} of ${pages.length} selected`
              : hasTargets
                ? "Using the focused page"
                : "No pages"}
          </span>
          {selectedPageIds.length === pages.length && pages.length > 0 ? (
            <Button variant="ghost" size="xs" onClick={clearSelection}>
              Clear
            </Button>
          ) : (
            <Button
              variant="ghost"
              size="xs"
              onClick={selectAll}
              disabled={pages.length === 0}
            >
              <CheckCheckIcon aria-hidden="true" />
              Select all
            </Button>
          )}
        </div>

        <div className="grid grid-cols-2 gap-2">
          <Button
            variant="outline"
            size="sm"
            disabled={!hasTargets}
            onClick={() => rotatePages(targetIds, -90)}
          >
            <RotateCcwIcon aria-hidden="true" />
            Rotate left
          </Button>
          <Button
            variant="outline"
            size="sm"
            disabled={!hasTargets}
            onClick={() => rotatePages(targetIds, 90)}
          >
            <RotateCwIcon aria-hidden="true" />
            Rotate right
          </Button>
          <Button
            variant="outline"
            size="sm"
            disabled={!hasTargets}
            onClick={() => duplicatePages(targetIds)}
          >
            <CopyIcon aria-hidden="true" />
            Duplicate
          </Button>
          <Button
            variant="destructive"
            size="sm"
            disabled={!hasTargets}
            onClick={() => {
              deletePages(targetIds);
              clearSelection();
            }}
          >
            <Trash2Icon aria-hidden="true" />
            Delete
          </Button>
        </div>
      </PanelSection>

      <PanelSection title="Export">
        <BaseNameField value={baseName} onChange={setBaseName} />
        <PageCountHint>
          Exports {pages.length} {pages.length === 1 ? "page" : "pages"} in the
          order shown above, with your rotations applied.
        </PageCountHint>
        <Button
          className="w-full"
          disabled={pages.length === 0 || processing}
          onClick={() => {
            close?.();
            void exportPdf({ baseName: baseName.trim() || undefined });
          }}
        >
          <ArrowDownToLineIcon aria-hidden="true" />
          Export PDF
        </Button>
      </PanelSection>

      <PanelSection title="Shortcuts">
        <div className="grid grid-cols-2 gap-x-3 gap-y-2 text-[11px] text-muted-foreground">
          <span className="flex items-center justify-between gap-2">
            Undo <Kbd>Ctrl Z</Kbd>
          </span>
          <span className="flex items-center justify-between gap-2">
            Redo <Kbd>Ctrl ⇧ Z</Kbd>
          </span>
          <span className="flex items-center justify-between gap-2">
            Select all <Kbd>Ctrl A</Kbd>
          </span>
          <span className="flex items-center justify-between gap-2">
            Export <Kbd>Ctrl E</Kbd>
          </span>
          <span className="flex items-center justify-between gap-2">
            Rotate <Kbd>R</Kbd>
          </span>
          <span className="flex items-center justify-between gap-2">
            Delete <Kbd>Del</Kbd>
          </span>
        </div>
        <InlineNote>
          Shortcuts are ignored while you are typing in a field.
        </InlineNote>
      </PanelSection>
    </div>
  );
}
