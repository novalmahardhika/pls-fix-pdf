"use client";

import {
  EllipsisIcon,
  GripVerticalIcon,
  RotateCcwIcon,
  RotateCwIcon,
  CopyIcon,
  Trash2Icon,
} from "lucide-react";
import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { cn } from "cn";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { PageThumbnail } from "@/components/app/page-thumbnail";
import { PageSignatureOverlay } from "@/components/app/page-signature-overlay";
import type { WorkspacePage } from "@/lib/pdf/types";
import { useDocumentsStore } from "@/lib/stores/documents-store";
import { useEditorStore } from "@/lib/stores/editor-store";
import { useSigningStore } from "@/lib/stores/signing-store";

interface PageCardProps {
  page: WorkspacePage;
  index: number;
}

export function PageCard({ page, index }: PageCardProps) {
  const source = useDocumentsStore((state) =>
    state.sources.find((item) => item.id === page.sourceId),
  );
  const selected = useEditorStore((state) =>
    state.selectedPageIds.includes(page.id),
  );
  const selectionEmpty = useEditorStore(
    (state) => state.selectedPageIds.length === 0,
  );
  const selectPage = useEditorStore((state) => state.selectPage);
  const rotatePages = useDocumentsStore((state) => state.rotatePages);
  const deletePages = useDocumentsStore((state) => state.deletePages);
  const duplicatePages = useDocumentsStore((state) => state.duplicatePages);

  const {
    attributes,
    listeners,
    setNodeRef,
    setActivatorNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: page.id });

  const isActivePage = useDocumentsStore(
    (state) => state.activePageId === page.id,
  );
  const hasSignaturePlacements = useSigningStore((state) =>
    state.placements.some((placement) => placement.pageId === page.id),
  );
  const highlighted = selected || (selectionEmpty && isActivePage);

  return (
    <div
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={cn(
        "group/page relative flex flex-col gap-2 rounded-xl outline-none",
        isDragging && "z-20 opacity-80",
      )}
    >
      <div
        className={cn(
          "relative flex aspect-[3/4] flex-col overflow-hidden rounded-lg border bg-white ring-1 ring-foreground/5 transition-all dark:bg-zinc-100",
          selected
            ? "border-brand ring-2 ring-brand shadow-sm"
            : highlighted
              ? "border-brand/50 ring-brand/20"
              : "group-hover/page:border-brand/40 group-hover/page:shadow-md",
        )}
      >
        <button
          type="button"
          aria-pressed={selected}
          aria-label={`Page ${index + 1}: ${source?.name ?? "document"}`}
          onClick={(event) => {
            selectPage(page.id, {
              toggle: event.metaKey || event.ctrlKey,
              range: event.shiftKey,
            });
          }}
          className="absolute inset-0 z-0 cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring/70"
        >
          <PageThumbnail
            page={page}
            width={440}
            className="pointer-events-none select-none"
          />
        </button>

        {hasSignaturePlacements ? (
          <PageSignatureOverlay page={page} />
        ) : null}

        <div className="pointer-events-none absolute inset-x-0 bottom-0 z-10 flex items-end justify-between gap-1 bg-gradient-to-t from-black/45 to-transparent p-2 pt-8">
          <Badge className="h-5 bg-white/90 px-1.5 font-mono text-[10px] text-zinc-900">
            {index + 1}
          </Badge>
          {page.rotation !== 0 ? (
            <Badge
              variant="secondary"
              className="h-5 gap-0.5 bg-white/90 px-1.5 text-[10px] text-zinc-900"
            >
              <RotateCwIcon className="size-3" aria-hidden="true" />
              {page.rotation}°
            </Badge>
          ) : null}
        </div>

        <button
          ref={setActivatorNodeRef}
          type="button"
          {...attributes}
          {...listeners}
          aria-label={`Drag page ${index + 1}`}
          className="absolute top-1.5 left-1.5 z-10 grid size-6 cursor-grab place-items-center rounded-md bg-background/90 text-muted-foreground opacity-0 shadow-sm ring-1 ring-foreground/10 backdrop-blur transition-opacity group-hover/page:opacity-100 focus-visible:opacity-100 active:cursor-grabbing"
        >
          <GripVerticalIcon className="size-3.5" aria-hidden="true" />
        </button>

        <div className="absolute top-1.5 right-1.5 z-10 opacity-0 transition-opacity group-hover/page:opacity-100 focus-within:opacity-100">
          <DropdownMenu>
            <DropdownMenuTrigger
              render={
                <Button
                  variant="secondary"
                  size="icon-xs"
                  className="bg-background/90 shadow-sm backdrop-blur"
                  aria-label={`Actions for page ${index + 1}`}
                />
              }
            >
              <EllipsisIcon aria-hidden="true" />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onClick={() => rotatePages([page.id], 90)}>
                <RotateCwIcon aria-hidden="true" />
                Rotate right
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => rotatePages([page.id], -90)}>
                <RotateCcwIcon aria-hidden="true" />
                Rotate left
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => duplicatePages([page.id])}>
                <CopyIcon aria-hidden="true" />
                Duplicate
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                variant="destructive"
                onClick={() => deletePages([page.id])}
              >
                <Trash2Icon aria-hidden="true" />
                Delete page
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>

      <div className="flex items-center justify-between gap-2 px-0.5">
        <span
          className="min-w-0 truncate text-[11px] text-muted-foreground"
          title={source?.name}
        >
          {source?.name ?? "Document"}
        </span>
        <span className="shrink-0 font-mono text-[10px] text-muted-foreground/70">
          p.{page.sourceIndex + 1}
        </span>
      </div>
    </div>
  );
}
