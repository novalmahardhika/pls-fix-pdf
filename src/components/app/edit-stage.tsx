"use client";

import {
  useEffect,
  useRef,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
} from "react";
import {
  ChevronLeftIcon,
  ChevronRightIcon,
  FilePenLineIcon,
} from "lucide-react";
import { cn } from "cn";

import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { useEditPage } from "@/hooks/use-edit-page";
import { useElementSize } from "@/hooks/use-element-size";
import { useMediaQuery } from "@/hooks/use-media-query";
import {
  coverRectForLine,
  estimateTextWidth,
  rectToDisplayedBox,
  viewportPointToPdf,
  type DisplayedBox,
  type EditFontFamily,
  type PdfRect,
} from "@/lib/edit/pdf-edit";
import { pluralize } from "@/lib/format";
import type { PageViewportInfo } from "@/lib/pdf/pdfjs";
import { useEditStore, type PdfTextEdit } from "@/lib/stores/edit-store";
import { useEditorStore } from "@/lib/stores/editor-store";

const STAGE_PADDING = 24;

const CSS_FONT_FAMILY: Record<EditFontFamily, string> = {
  helvetica: "Helvetica, Arial, sans-serif",
  times: '"Times New Roman", Times, serif',
  courier: '"Courier New", Courier, monospace',
};

function boxStyle(box: DisplayedBox): CSSProperties {
  return {
    left: `${box.left * 100}%`,
    top: `${box.top * 100}%`,
    width: `${Math.max(box.width, 0.005) * 100}%`,
    height: `${Math.max(box.height, 0.005) * 100}%`,
  };
}

function EditPreview({
  edit,
  viewport,
  fontScale,
  selected,
  disabled,
  onSelect,
}: {
  edit: PdfTextEdit;
  viewport: PageViewportInfo;
  fontScale: number;
  selected: boolean;
  disabled?: boolean;
  onSelect: () => void;
}) {
  const { style } = edit;
  const fontSize = style.fontSize;
  const text = edit.text;

  const coverRect: PdfRect =
    edit.kind === "replace"
      ? coverRectForLine(edit.rect, fontSize)
      : {
          x: edit.x,
          y: edit.y - fontSize * 0.28,
          width: Math.max(
            estimateTextWidth(text, fontSize, style.family),
            fontSize * 0.5,
          ),
          height: fontSize * 1.3,
        };
  const textRect: PdfRect = {
    x: edit.kind === "replace" ? edit.rect.x : edit.x,
    y: edit.kind === "replace" ? edit.rect.y : edit.y - fontSize * 0.28,
    width: Math.max(
      edit.kind === "replace" ? edit.rect.width : 0,
      estimateTextWidth(text, fontSize, style.family),
    ),
    height: fontSize * 1.3,
  };

  const coverBox = rectToDisplayedBox(coverRect, viewport.transform, viewport);
  const textBox = rectToDisplayedBox(textRect, viewport.transform, viewport);
  const label =
    edit.kind === "add"
      ? `Added text: ${text}`
      : text
        ? `Edited text: ${text}`
        : `Deleted text: ${edit.originalText}`;

  const textLeft =
    coverBox.width > 0
      ? ((textBox.left - coverBox.left) / coverBox.width) * 100
      : 0;
  const textTop = 50;

  return (
    <button
      type="button"
      aria-label={label}
      aria-pressed={selected}
      disabled={disabled}
      title={label}
      onClick={(event) => {
        event.stopPropagation();
        onSelect();
      }}
      className={cn(
        "absolute cursor-text rounded-[2px] border text-left outline-none transition-shadow focus-visible:ring-2 focus-visible:ring-ring",
        selected
          ? "z-20 border-brand ring-2 ring-brand/50"
          : "z-10 border-transparent hover:border-brand/60",
      )}
      style={{
        ...boxStyle(coverBox),
        backgroundColor: style.coverColor ?? "transparent",
      }}
    >
      {text ? (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute -translate-y-1/2 whitespace-pre leading-none"
          style={{
            left: `${textLeft}%`,
            top: `${textTop}%`,
            color: style.color,
            fontFamily: CSS_FONT_FAMILY[style.family],
            fontWeight: style.bold ? 700 : 400,
            fontStyle: style.italic ? "italic" : "normal",
            fontSize: `${Math.max(4, fontSize * fontScale)}px`,
          }}
        >
          {text}
        </span>
      ) : null}
    </button>
  );
}

/**
 * Main-workspace stage for the Edit tool: a large page preview with clickable
 * text lines and pending edit previews, mirroring the Background stage.
 */
export function EditStage() {
  const {
    pages,
    currentPage,
    pageIndex,
    source,
    viewport,
    lines,
    boxes,
    previewUrl,
    pageEdits,
    loading,
    error,
    goToPage,
  } = useEditPage();
  const selection = useEditStore((state) => state.selection);
  const placing = useEditStore((state) => state.placing);
  const selectLine = useEditStore((state) => state.selectLine);
  const selectEdit = useEditStore((state) => state.selectEdit);
  const beginAdd = useEditStore((state) => state.beginAdd);
  const clearSelection = useEditStore((state) => state.clearSelection);
  const setTool = useEditorStore((state) => state.setTool);
  const setInspectorOpen = useEditorStore((state) => state.setInspectorOpen);
  const isDesktop = useMediaQuery("(min-width: 1024px)");
  const inspectorOpen = useEditorStore((state) => state.inspectorOpen);
  const [viewportRef, viewportSize] = useElementSize<HTMLDivElement>();
  const pageRef = useRef<HTMLDivElement>(null);

  const showStage = isDesktop || !inspectorOpen;

  useEffect(() => {
    if (placing && showStage) pageRef.current?.focus();
  }, [placing, showStage]);

  useEffect(() => {
    if (!placing) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      const target = event.target;
      if (
        target instanceof HTMLElement &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.isContentEditable ||
          target.closest('[role="dialog"]'))
      ) {
        return;
      }
      event.preventDefault();
      useEditStore.getState().setPlacing(false);
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [placing]);

  if (!currentPage) {
    return (
      <div className="flex min-h-0 min-w-0 flex-1 flex-col items-center justify-center p-6">
        <div className="flex w-full max-w-md flex-col items-center gap-4 text-center">
          <span className="grid size-14 place-items-center rounded-2xl border bg-background text-brand shadow-sm">
            <FilePenLineIcon className="size-6" aria-hidden="true" />
          </span>
          <div className="flex flex-col gap-1.5">
            <h2 className="font-heading text-lg font-semibold tracking-tight">
              Edit text in a PDF
            </h2>
            <p className="text-sm leading-relaxed text-muted-foreground">
              Open a PDF to replace its text or add new text directly on the
              page. Everything stays in this tab.
            </p>
          </div>
          <Button variant="outline" onClick={() => setTool("organize")}>
            Back to PDF pages
          </Button>
        </div>
      </div>
    );
  }

  const naturalWidth = viewport?.width ?? 1;
  const naturalHeight = viewport?.height ?? 1;
  const availableWidth = Math.max(1, viewportSize.width - STAGE_PADDING * 2);
  const availableHeight = Math.max(1, viewportSize.height - STAGE_PADDING * 2);
  const fitScale = Math.min(
    availableWidth / naturalWidth,
    availableHeight / naturalHeight,
  );
  const displayScale = Math.max(0.01, fitScale);
  const displayWidth = Math.max(1, Math.round(naturalWidth * displayScale));
  const displayHeight = Math.max(1, Math.round(naturalHeight * displayScale));
  const fontScale = viewport ? displayWidth / viewport.width : 1;

  const previousPage = pages[pageIndex - 1];
  const nextPage = pages[pageIndex + 1];
  const sourceName = source?.name ?? currentPage.sourceId;
  const containerWidth = Math.max(
    viewportSize.width,
    displayWidth + STAGE_PADDING * 2,
  );
  const containerHeight = Math.max(
    viewportSize.height,
    displayHeight + STAGE_PADDING * 2,
  );

  const editedLineIds = new Set(
    pageEdits.flatMap((edit) =>
      edit.kind === "replace" ? [edit.lineId] : [],
    ),
  );

  const placeAtRatio = (xRatio: number, yRatio: number) => {
    if (!viewport) return;
    const pdfPoint = viewportPointToPdf(viewport.transform, {
      x: xRatio * viewport.width,
      y: yRatio * viewport.height,
    });
    beginAdd(currentPage.id, pdfPoint.x, pdfPoint.y);
    if (!isDesktop) setInspectorOpen(true);
  };

  const handleStageClick = (event: ReactMouseEvent<HTMLDivElement>) => {
    if (!viewport) return;
    if (!placing) {
      clearSelection();
      return;
    }
    const rect = event.currentTarget.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const xRatio = Math.min(
      0.98,
      Math.max(0.02, (event.clientX - rect.left) / rect.width),
    );
    const yRatio = Math.min(
      0.95,
      Math.max(0.05, (event.clientY - rect.top) / rect.height),
    );
    placeAtRatio(xRatio, yRatio);
  };

  const handleStageKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (!placing) return;
    if (event.target !== event.currentTarget) return;
    if (event.key !== "Enter" && event.key !== " ") return;
    event.preventDefault();
    placeAtRatio(0.5, 0.45);
  };

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-2.5 sm:px-5">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-brand-muted text-brand">
            <FilePenLineIcon className="size-4" aria-hidden="true" />
          </span>
          <div className="flex min-w-0 flex-col">
            <p className="truncate text-xs font-medium" title={sourceName}>
              {sourceName}
            </p>
            <p className="text-[10px] text-muted-foreground">
              Page {pageIndex + 1} of {pages.length}
              <span aria-hidden="true"> · </span>
              {pluralize(lines.length, "text line")}
              <span aria-hidden="true"> · </span>
              {pluralize(pageEdits.length, "edit")} on this page
            </p>
          </div>
        </div>

        <div
          role="group"
          aria-label="Page navigation"
          className="flex shrink-0 items-center gap-0.5"
        >
          <Button
            variant="ghost"
            size="icon-xs"
            aria-label="Previous page"
            disabled={!previousPage}
            onClick={() => previousPage && goToPage(previousPage.id)}
          >
            <ChevronLeftIcon aria-hidden="true" />
          </Button>
          <span className="w-14 text-center font-mono text-[11px] text-muted-foreground tabular-nums">
            {pageIndex + 1} / {pages.length}
          </span>
          <Button
            variant="ghost"
            size="icon-xs"
            aria-label="Next page"
            disabled={!nextPage}
            onClick={() => nextPage && goToPage(nextPage.id)}
          >
            <ChevronRightIcon aria-hidden="true" />
          </Button>
        </div>
      </div>

      <div
        ref={viewportRef}
        className="min-h-0 flex-1 overflow-auto bg-muted/20"
      >
        {viewportSize.width > 0 && viewportSize.height > 0 ? (
          showStage ? (
            error ? (
              <div
                role="alert"
                className="grid place-items-center p-6 text-center text-xs text-destructive"
                style={{
                  minWidth: viewportSize.width,
                  minHeight: viewportSize.height,
                }}
              >
                {error}
              </div>
            ) : loading || !viewport ? (
              <div
                className="grid place-items-center p-6 text-center text-xs text-muted-foreground"
                style={{
                  minWidth: viewportSize.width,
                  minHeight: viewportSize.height,
                }}
              >
                <span className="flex items-center gap-2">
                  <Spinner />
                  Reading page text.
                </span>
              </div>
            ) : (
              <div
                className="flex items-center justify-center p-6"
                style={{
                  minWidth: containerWidth,
                  minHeight: containerHeight,
                }}
              >
                <div className="flex flex-col gap-2">
                  <div
                    ref={pageRef}
                    role="group"
                    aria-label={`Edit preview for page ${pageIndex + 1}`}
                    tabIndex={placing ? 0 : undefined}
                    className={cn(
                      "relative overflow-hidden rounded-lg bg-white shadow-sm ring-1 ring-foreground/10 outline-none focus-visible:ring-2 focus-visible:ring-ring",
                      placing && "cursor-crosshair",
                    )}
                    style={{ width: displayWidth, height: displayHeight }}
                    onClick={handleStageClick}
                    onKeyDown={handleStageKeyDown}
                  >
                    {previewUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={previewUrl}
                        alt={`Page ${pageIndex + 1} preview`}
                        className="pointer-events-none h-full w-full object-contain"
                        draggable={false}
                      />
                    ) : (
                      <div className="grid h-full w-full place-items-center text-xs text-muted-foreground">
                        Rendering page.
                      </div>
                    )}

                    {lines.map((line) => {
                      const box = boxes[line.id];
                      if (!box || editedLineIds.has(line.id)) return null;
                      const selected =
                        selection?.kind === "line" &&
                        selection.pageId === currentPage.id &&
                        selection.lineId === line.id;
                      return (
                        <button
                          key={line.id}
                          type="button"
                          aria-label={`Edit text on page: ${line.text}`}
                          aria-pressed={selected}
                          disabled={placing}
                          title={`Edit: ${line.text}`}
                          onClick={(event) => {
                            event.stopPropagation();
                            selectLine(currentPage.id, line.id);
                          }}
                          className={cn(
                            "absolute cursor-text rounded-[3px] border border-transparent bg-transparent outline-none transition-colors hover:border-brand/70 hover:bg-brand/10 focus-visible:ring-2 focus-visible:ring-ring",
                            selected &&
                              "border-brand bg-brand/15 ring-2 ring-brand/50",
                          )}
                          style={{
                            ...boxStyle(box),
                            minWidth: 8,
                            minHeight: 8,
                          }}
                        />
                      );
                    })}

                    {pageEdits.map((edit) => (
                      <EditPreview
                        key={edit.id}
                        edit={edit}
                        viewport={viewport}
                        fontScale={fontScale}
                        selected={
                          selection?.kind === "edit" &&
                          selection.editId === edit.id
                        }
                        disabled={placing}
                        onSelect={() => selectEdit(edit.id)}
                      />
                    ))}
                  </div>
                  <p className="text-center text-[11px] leading-relaxed text-muted-foreground">
                    {placing
                      ? "Click the page where the new text should start. Press Escape to cancel."
                      : "Click a text line to edit it, or use Add text in the panel."}
                  </p>
                </div>
              </div>
            )
          ) : (
            <div
              className="grid place-items-center p-6 text-center text-xs text-muted-foreground"
              style={{
                minWidth: viewportSize.width,
                minHeight: viewportSize.height,
              }}
            >
              Edit text in the Edit panel.
            </div>
          )
        ) : null}
      </div>
    </div>
  );
}
