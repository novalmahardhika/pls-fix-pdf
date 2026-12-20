"use client";

import { useState } from "react";
import {
  ImageUpIcon,
  PaletteIcon,
  ZoomInIcon,
  ZoomOutIcon,
} from "lucide-react";

import { FilePickButton } from "@/components/app/file-pick-button";
import { BackgroundLiveCanvas } from "@/components/tools/background-preview";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import {
  useBackgroundDecode,
  useBackgroundSourceState,
} from "@/hooks/use-background-source";
import { useElementSize } from "@/hooks/use-element-size";
import { useFileIntake } from "@/hooks/use-file-intake";
import { useMediaQuery } from "@/hooks/use-media-query";
import { pluralize } from "@/lib/format";
import { useBackgroundStore } from "@/lib/stores/background-store";
import { useDocumentsStore } from "@/lib/stores/documents-store";
import { useEditorStore } from "@/lib/stores/editor-store";

const IMAGE_ACCEPT = "image/jpeg,image/png,image/webp";
const STAGE_PADDING = 24;
const MIN_ZOOM = 0.5;
const MAX_ZOOM = 3;
const ZOOM_STEP = 0.25;

function clampZoom(value: number): number {
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, Math.round(value * 100) / 100));
}

export function BackgroundStage() {
  useBackgroundDecode();
  const { activeFile, source, error, loading } = useBackgroundSourceState();
  const pendingCount = useBackgroundStore(
    (state) => state.pendingSelections.length,
  );
  const draftPointCount = useBackgroundStore(
    (state) => state.draftPolygon.length,
  );
  const editCount = useBackgroundStore((state) => state.edits.length);
  const pages = useDocumentsStore((state) => state.pages.length);
  const setTool = useEditorStore((state) => state.setTool);
  const isDesktop = useMediaQuery("(min-width: 1024px)");
  const inspectorOpen = useEditorStore((state) => state.inspectorOpen);
  const { addFiles } = useFileIntake();
  const [viewportRef, viewportSize] = useElementSize<HTMLDivElement>();
  const [zoomState, setZoomState] = useState<{
    file: File;
    value: number;
  } | null>(null);

  const zoom = source && zoomState?.file === source.file ? zoomState.value : 1;
  const setZoom = (value: number) => {
    if (!source) return;
    setZoomState({ file: source.file, value: clampZoom(value) });
  };

  const showStageCanvas = isDesktop || !inspectorOpen;

  const naturalWidth = source?.preview.width ?? 1;
  const naturalHeight = source?.preview.height ?? 1;
  const availableWidth = Math.max(
    1,
    viewportSize.width - STAGE_PADDING * 2,
  );
  const availableHeight = Math.max(
    1,
    viewportSize.height - STAGE_PADDING * 2,
  );
  const fitScale = Math.min(
    availableWidth / naturalWidth,
    availableHeight / naturalHeight,
  );
  const displayScale = Math.max(0.01, fitScale) * zoom;
  const displayWidth = Math.max(1, Math.round(naturalWidth * displayScale));
  const displayHeight = Math.max(1, Math.round(naturalHeight * displayScale));

  if (activeFile === null) {
    return (
      <div className="flex min-h-0 min-w-0 flex-1 flex-col items-center justify-center p-6">
        <div className="flex w-full max-w-md flex-col items-center gap-5 text-center">
          <span className="grid size-14 place-items-center rounded-2xl border bg-background text-brand shadow-sm">
            <ImageUpIcon className="size-6" aria-hidden="true" />
          </span>
          <div className="flex flex-col gap-1.5">
            <h2 className="font-heading text-lg font-semibold tracking-tight">
              Edit an image background
            </h2>
            <p className="text-sm leading-relaxed text-muted-foreground">
              Choose a PNG, JPG, or WebP image. Automatic removal runs locally,
              then drag with the brush or click lasso points — polygonal or
              magnetic — on the large preview to select areas to remove or
              restore. Nothing is uploaded.
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2">
            <FilePickButton
              accept={IMAGE_ACCEPT}
              onFiles={(files) => void addFiles(files, { preserveTool: true })}
            >
              <ImageUpIcon aria-hidden="true" />
              Choose an image
            </FilePickButton>
            {pages > 0 ? (
              <Button variant="outline" onClick={() => setTool("organize")}>
                <PaletteIcon aria-hidden="true" />
                Back to PDF pages
              </Button>
            ) : null}
          </div>
          {pages > 0 ? (
            <p className="text-[11px] text-muted-foreground">
              Background edits standalone images only. Your {pluralize(pages, "PDF page")} stay untouched.
            </p>
          ) : null}
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="flex min-h-0 min-w-0 flex-1 flex-col items-center justify-center p-6">
        <div
          role="alert"
          className="flex w-full max-w-md flex-col items-center gap-3 text-center"
        >
          <span className="grid size-12 place-items-center rounded-2xl border bg-background text-destructive shadow-sm">
            <PaletteIcon className="size-5" aria-hidden="true" />
          </span>
          <div className="flex flex-col gap-1">
            <h2 className="font-heading text-lg font-semibold tracking-tight">
              Could not open that image
            </h2>
            <p className="text-xs text-muted-foreground" title={activeFile.name}>
              {activeFile.name}
            </p>
            <p className="text-sm leading-relaxed text-destructive">{error}</p>
          </div>
          <FilePickButton
            variant="outline"
            accept={IMAGE_ACCEPT}
            onFiles={(files) => void addFiles(files, { preserveTool: true })}
          >
            <ImageUpIcon aria-hidden="true" />
            Choose another image
          </FilePickButton>
        </div>
      </div>
    );
  }

  if (loading || !source) {
    return (
      <div className="flex min-h-0 min-w-0 flex-1 flex-col items-center justify-center gap-2 p-6 text-center text-muted-foreground">
        <Spinner className="size-5" aria-hidden="true" />
        <p className="text-xs">Reading {activeFile.name}…</p>
      </div>
    );
  }

  const statusText =
    draftPointCount > 0
      ? draftPointCount >= 3
        ? `${pluralize(draftPointCount, "polygon point")} placed — close or cancel the lasso in the panel`
        : `${pluralize(draftPointCount, "polygon point")} placed — add more points on the image`
      : pendingCount > 0
        ? `${pluralize(pendingCount, "selection")} ready — apply Remove or Restore in the panel`
        : editCount > 0
          ? `${pluralize(editCount, "manual edit")} applied`
          : "Drag to brush or click lasso points to select areas. Nothing changes until you apply.";

  const containerWidth = Math.max(
    viewportSize.width,
    displayWidth + STAGE_PADDING * 2,
  );
  const containerHeight = Math.max(
    viewportSize.height,
    displayHeight + STAGE_PADDING * 2,
  );

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-2.5 sm:px-5">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-brand-muted text-brand">
            <PaletteIcon className="size-4" aria-hidden="true" />
          </span>
          <div className="flex min-w-0 flex-col">
            <p
              className="truncate text-xs font-medium"
              title={source.file.name}
            >
              {source.file.name}
            </p>
            <p className="text-[10px] text-muted-foreground">
              {source.image.width} × {source.image.height} px
              <span aria-hidden="true"> · </span>
              {statusText}
            </p>
          </div>
        </div>

        <div
          role="group"
          aria-label="Preview zoom"
          className="flex shrink-0 items-center gap-0.5"
        >
          <Button
            variant="ghost"
            size="icon-xs"
            aria-label="Zoom out preview"
            disabled={zoom <= MIN_ZOOM}
            onClick={() => setZoom(zoom - ZOOM_STEP)}
          >
            <ZoomOutIcon aria-hidden="true" />
          </Button>
          <button
            type="button"
            onClick={() => setZoom(1)}
            aria-label="Reset zoom to fit"
            title="Reset zoom to fit"
            className="w-10 rounded-md text-center font-mono text-[11px] text-muted-foreground tabular-nums transition-colors outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50"
          >
            {Math.round(zoom * 100)}%
          </button>
          <Button
            variant="ghost"
            size="icon-xs"
            aria-label="Zoom in preview"
            disabled={zoom >= MAX_ZOOM}
            onClick={() => setZoom(zoom + ZOOM_STEP)}
          >
            <ZoomInIcon aria-hidden="true" />
          </Button>
          <Button
            variant="ghost"
            size="xs"
            disabled={zoom === 1}
            onClick={() => setZoom(1)}
          >
            Fit
          </Button>
        </div>
      </div>

      <div
        ref={viewportRef}
        className="min-h-0 flex-1 overflow-auto bg-muted/20"
      >
        {viewportSize.width > 0 && viewportSize.height > 0 ? (
          showStageCanvas ? (
            <div
              className="flex items-center justify-center p-6"
              style={{
                minWidth: containerWidth,
                minHeight: containerHeight,
              }}
            >
              <BackgroundLiveCanvas
                variant="stage"
                frameWidth={displayWidth}
                frameHeight={displayHeight}
              />
            </div>
          ) : (
            <div
              className="grid place-items-center p-6 text-center text-xs text-muted-foreground"
              style={{
                minWidth: viewportSize.width,
                minHeight: viewportSize.height,
              }}
            >
              Adjust the selection in the Background panel.
            </div>
          )
        ) : null}
      </div>
    </div>
  );
}
