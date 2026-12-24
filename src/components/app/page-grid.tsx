"use client";

import { useEffect, useRef, type CSSProperties } from "react";
import {
  CheckCheckIcon,
  FileTextIcon,
  ImagesIcon,
  Minimize2Icon,
  PaletteIcon,
  PlusIcon,
  PresentationIcon,
  ZoomInIcon,
  ZoomOutIcon,
} from "lucide-react";
import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import {
  SortableContext,
  rectSortingStrategy,
  sortableKeyboardCoordinates,
} from "@dnd-kit/sortable";
import { Button } from "@/components/ui/button";
import { Dropzone } from "@/components/app/dropzone";
import { PageCard } from "@/components/app/page-card";
import { useFileIntake } from "@/hooks/use-file-intake";
import { useDocumentsStore } from "@/lib/stores/documents-store";
import { useEditorStore } from "@/lib/stores/editor-store";
import { useIntakeStore } from "@/lib/stores/intake-store";
import { pluralize } from "@/lib/format";

function AddPageTile() {
  const { addFiles } = useFileIntake();
  const inputRef = useRef<HTMLInputElement>(null);

  return (
    <div className="flex flex-col gap-2">
      <button
        type="button"
        onClick={() => inputRef.current?.click()}
        className="group flex aspect-[3/4] flex-col items-center justify-center gap-2 rounded-lg border border-dashed bg-background/40 text-muted-foreground transition-colors outline-none hover:border-brand/50 hover:bg-brand-muted/30 hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50"
      >
        <span className="grid size-9 place-items-center rounded-full border bg-background transition-transform group-hover:scale-105">
          <PlusIcon className="size-4" aria-hidden="true" />
        </span>
        <span className="text-xs font-medium">Add PDFs</span>
        <span className="text-[10px] text-muted-foreground">image, Word, PPT</span>
      </button>
      <input
        ref={inputRef}
        type="file"
        accept="application/pdf,.pdf,image/jpeg,image/png,image/webp,.docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document,.pptx,application/vnd.openxmlformats-officedocument.presentationml.presentation"
        multiple
        className="sr-only"
        tabIndex={-1}
        onChange={(event) => {
          const files = Array.from(event.target.files ?? []);
          event.target.value = "";
          if (files.length > 0) void addFiles(files);
        }}
      />
    </div>
  );
}

export function PageGrid() {
  const pages = useDocumentsStore((state) => state.pages);
  const sources = useDocumentsStore((state) => state.sources);
  const reorderPages = useDocumentsStore((state) => state.reorderPages);
  const selectedPageIds = useEditorStore((state) => state.selectedPageIds);
  const zoom = useEditorStore((state) => state.zoom);
  const setZoom = useEditorStore((state) => state.setZoom);
  const selectAll = useEditorStore((state) => state.selectAll);
  const clearSelection = useEditorStore((state) => state.clearSelection);
  const setSelection = useEditorStore((state) => state.setSelection);
  const setTool = useEditorStore((state) => state.setTool);
  const setInspectorOpen = useEditorStore((state) => state.setInspectorOpen);
  const { addFiles } = useFileIntake();
  const intakeFiles = useIntakeStore((state) => state.files);
  const wordFiles = useIntakeStore((state) => state.wordFiles);
  const pptxFiles = useIntakeStore((state) => state.pptxFiles);
  const hasWordFiles = wordFiles.length > 0;
  const hasPptxFiles = pptxFiles.length > 0;
  const hasDocQueue = hasWordFiles || hasPptxFiles;
  const openTool = (tool: "convert" | "compress" | "background") => {
    setTool(tool);
    // Background edits on the stage; the sheet is settings only.
    if (tool !== "background") setInspectorOpen(true);
  };

  useEffect(() => {
    const ids = new Set(pages.map((page) => page.id));
    const filtered = selectedPageIds.filter((id) => ids.has(id));
    if (filtered.length !== selectedPageIds.length) {
      setSelection(filtered);
    }
  }, [pages, selectedPageIds, setSelection]);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    }),
  );

  const onDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    reorderPages(String(active.id), String(over.id));
  };

  if (pages.length === 0) {
    return (
      <div className="flex min-h-0 min-w-0 flex-1 flex-col items-center justify-center p-6">
        <div className="flex w-full max-w-lg flex-col items-center gap-5 text-center">
          <div className="flex flex-col gap-1.5">
            <h2 className="font-heading text-lg font-semibold tracking-tight">
              {hasDocQueue && intakeFiles.length > 0
                ? "Your files are ready"
                : hasWordFiles
                  ? "Your Word files are ready"
                  : hasPptxFiles
                    ? "Your PowerPoint files are ready"
                    : intakeFiles.length > 0
                      ? "Your images are ready"
                      : "No pages open yet"}
            </h2>
            <p className="max-w-sm text-sm leading-relaxed text-muted-foreground">
              {hasDocQueue && intakeFiles.length > 0
                ? "Convert your queued .docx or .pptx files, build or compress your images, or add an existing PDF to preview and edit its pages."
                : hasWordFiles && hasPptxFiles
                  ? "Convert your queued .docx or .pptx files to PDF, or add an existing PDF to preview and edit its pages."
                  : hasWordFiles
                    ? "Convert your .docx queue to PDF, or add an existing PDF to preview and edit its pages."
                    : hasPptxFiles
                      ? "Convert your .pptx queue to PDF, or add an existing PDF to preview and edit its pages."
                      : intakeFiles.length > 0
                        ? "Build a PDF from your image queue, compress them, edit their backgrounds, or add an existing PDF to preview and edit its pages."
                        : "Drop a PDF to preview its pages here. Images, Word, and PowerPoint files can be converted too."}
            </p>
          </div>

          {hasDocQueue || intakeFiles.length > 0 ? (
            <div className="flex flex-wrap items-center justify-center gap-2">
              {hasWordFiles ? (
                <Button onClick={() => openTool("convert")}>
                  <FileTextIcon aria-hidden="true" />
                  Open Word to PDF
                </Button>
              ) : null}
              {hasPptxFiles ? (
                <Button
                  variant={hasWordFiles ? "outline" : "default"}
                  onClick={() => openTool("convert")}
                >
                  <PresentationIcon aria-hidden="true" />
                  Open PowerPoint to PDF
                </Button>
              ) : null}
              {intakeFiles.length > 0 ? (
                <Button
                  variant={hasDocQueue ? "outline" : "default"}
                  onClick={() => openTool("convert")}
                >
                  <ImagesIcon aria-hidden="true" />
                  Open image to PDF
                </Button>
              ) : null}
              {intakeFiles.length > 0 ? (
                <Button
                  variant="outline"
                  onClick={() => openTool("compress")}
                >
                  <Minimize2Icon aria-hidden="true" />
                  Compress images
                </Button>
              ) : null}
              {intakeFiles.length > 0 ? (
                <Button
                  variant="outline"
                  onClick={() => openTool("background")}
                >
                  <PaletteIcon aria-hidden="true" />
                  Edit image background
                </Button>
              ) : null}
            </div>
          ) : null}

          <Dropzone onFiles={addFiles} compact className="max-w-md bg-background" />
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-2.5 sm:px-5">
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          <span className="font-medium text-foreground">
            {pluralize(pages.length, "page")}
          </span>
          <span aria-hidden="true">·</span>
          <span>{pluralize(sources.length, "file")}</span>
          {selectedPageIds.length > 0 ? (
            <>
              <span aria-hidden="true">·</span>
              <span className="text-brand">
                {selectedPageIds.length} selected
              </span>
            </>
          ) : null}
        </div>

        <div className="flex items-center gap-1">
          <Button
            variant="ghost"
            size="xs"
            onClick={selectAll}
            disabled={selectedPageIds.length === pages.length}
          >
            <CheckCheckIcon aria-hidden="true" />
            Select all
          </Button>
          <Button
            variant="ghost"
            size="xs"
            onClick={clearSelection}
            disabled={selectedPageIds.length === 0}
          >
            Clear
          </Button>
          <div className="mx-1 h-5 w-px bg-border" aria-hidden="true" />
          <Button
            variant="ghost"
            size="icon-xs"
            aria-label="Zoom out"
            onClick={() => setZoom(zoom - 0.1)}
            disabled={zoom <= 0.5}
          >
            <ZoomOutIcon aria-hidden="true" />
          </Button>
          <button
            type="button"
            onClick={() => setZoom(1)}
            className="w-10 text-center font-mono text-[11px] text-muted-foreground tabular-nums hover:text-foreground"
            aria-label="Reset zoom to 100%"
          >
            {Math.round(zoom * 100)}%
          </button>
          <Button
            variant="ghost"
            size="icon-xs"
            aria-label="Zoom in"
            onClick={() => setZoom(zoom + 0.1)}
            disabled={zoom >= 2}
          >
            <ZoomInIcon aria-hidden="true" />
          </Button>
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto">
        <DndContext
          sensors={sensors}
          collisionDetection={closestCenter}
          onDragEnd={onDragEnd}
        >
          <SortableContext
            items={pages.map((page) => page.id)}
            strategy={rectSortingStrategy}
          >
            <div
              className="mx-auto grid w-full max-w-6xl grid-cols-[repeat(auto-fill,minmax(var(--page-min),1fr))] gap-x-4 gap-y-5 p-4 sm:p-6"
              style={
                {
                  "--page-min": `${Math.round(158 * zoom)}px`,
                } as CSSProperties
              }
            >
              {pages.map((page, index) => (
                <PageCard key={page.id} page={page} index={index} />
              ))}
              <AddPageTile />
            </div>
          </SortableContext>
        </DndContext>
      </div>
    </div>
  );
}
