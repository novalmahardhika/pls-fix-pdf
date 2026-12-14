"use client";

import { FileTextIcon, PlusIcon, XIcon } from "lucide-react";

import { Button } from "@/components/ui/button";
import { FilePickButton } from "@/components/app/file-pick-button";
import { InlineNote, PanelSection } from "@/components/app/controls";
import { BaseNameField, PageCountHint } from "./shared";
import { useBaseName } from "@/hooks/use-base-name";
import { useFileIntake, useRemovePdfSource } from "@/hooks/use-file-intake";
import { formatBytes, pluralize } from "@/lib/format";
import { exportPdf } from "@/lib/pdf/actions";
import { useDocumentsStore } from "@/lib/stores/documents-store";
import { useProcessingStore } from "@/lib/stores/processing-store";

export function MergePanel({ close }: { close?: () => void }) {
  const sources = useDocumentsStore((state) => state.sources);
  const pages = useDocumentsStore((state) => state.pages);
  const processing = useProcessingStore((state) => state.active);
  const { addFiles } = useFileIntake();
  const removeSource = useRemovePdfSource();
  const [baseName, setBaseName] = useBaseName("merged");

  return (
    <div className="flex flex-col gap-6">
      <PanelSection
        title="Documents"
        description="Every PDF you add joins one workspace. Drag pages in the grid to interleave them before merging."
      >
        {sources.length === 0 ? (
          <p className="rounded-lg border border-dashed px-3 py-4 text-center text-xs text-muted-foreground">
            No PDFs added yet.
          </p>
        ) : (
          <ul className="flex flex-col gap-1.5">
            {sources.map((source) => (
              <li
                key={source.id}
                className="flex items-center gap-2 rounded-lg border bg-background px-2.5 py-2"
              >
                <span className="grid size-8 shrink-0 place-items-center rounded-md bg-brand-muted text-brand">
                  <FileTextIcon className="size-4" aria-hidden="true" />
                </span>
                <div className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate text-xs font-medium" title={source.name}>
                    {source.name}
                  </span>
                  <span className="text-[10px] text-muted-foreground">
                    {pluralize(source.pageCount, "page")} ·{" "}
                    {formatBytes(source.size)}
                  </span>
                </div>
                <Button
                  variant="ghost"
                  size="icon-xs"
                  aria-label={`Remove ${source.name}`}
                  disabled={processing}
                  onClick={() => removeSource(source.id)}
                >
                  <XIcon aria-hidden="true" />
                </Button>
              </li>
            ))}
          </ul>
        )}

        <FilePickButton
          variant="outline"
          size="sm"
          className="w-full"
          accept="application/pdf,.pdf"
          multiple
          onFiles={addFiles}
          disabled={processing}
        >
          <PlusIcon aria-hidden="true" />
          Add more PDFs
        </FilePickButton>
      </PanelSection>

      <PanelSection title="Merge">
        <BaseNameField value={baseName} onChange={setBaseName} />
        <PageCountHint>
          {pluralize(sources.length, "document")} ·{" "}
          {pluralize(pages.length, "page")} → one PDF
        </PageCountHint>
        <Button
          className="w-full"
          disabled={pages.length === 0 || processing}
          onClick={() => {
            close?.();
            void exportPdf({
              baseName: baseName.trim() || undefined,
              action: "Merged PDF",
              tool: "merge",
            });
          }}
        >
          Merge into one PDF
        </Button>
        {sources.length < 2 ? (
          <InlineNote>
            Tip: add a second PDF to combine files. With one file this simply
            exports the workspace as-is.
          </InlineNote>
        ) : null}
      </PanelSection>
    </div>
  );
}
