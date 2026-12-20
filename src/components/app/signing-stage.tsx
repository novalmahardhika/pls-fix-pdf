"use client";

import {
  ChevronLeftIcon,
  ChevronRightIcon,
  PenLineIcon,
} from "lucide-react";

import { SignatureStage } from "@/components/tools/signature-stage";
import { Button } from "@/components/ui/button";
import { useElementSize } from "@/hooks/use-element-size";
import { useMediaQuery } from "@/hooks/use-media-query";
import { useSigningPage } from "@/hooks/use-signing-page";
import { pluralize } from "@/lib/format";
import { useEditorStore } from "@/lib/stores/editor-store";

const STAGE_PADDING = 24;

/**
 * Main-workspace stage for the Fill & sign Sign tab: a large page preview
 * with draggable signature placements, mirroring the Background stage.
 */
export function SigningStage() {
  const {
    pages,
    sourceById,
    currentPage,
    pageIndex,
    pageSize,
    signatures,
    selectedSignature,
    pagePlacements,
    selectedPlacementId,
    placeSignature,
    goToPage,
    selectPlacement,
    updatePlacement,
    removePlacement,
  } = useSigningPage();
  const isDesktop = useMediaQuery("(min-width: 1024px)");
  const inspectorOpen = useEditorStore((state) => state.inspectorOpen);
  const [viewportRef, viewportSize] = useElementSize<HTMLDivElement>();

  const showStage = isDesktop || !inspectorOpen;

  if (!currentPage) return null;

  const naturalWidth = pageSize?.width ?? 1;
  const naturalHeight = pageSize?.height ?? 1;
  const availableWidth = Math.max(1, viewportSize.width - STAGE_PADDING * 2);
  const availableHeight = Math.max(1, viewportSize.height - STAGE_PADDING * 2);
  const fitScale = Math.min(
    availableWidth / naturalWidth,
    availableHeight / naturalHeight,
  );
  const displayScale = Math.max(0.01, fitScale);
  const displayWidth = Math.max(1, Math.round(naturalWidth * displayScale));
  const displayHeight = Math.max(1, Math.round(naturalHeight * displayScale));

  const previousPage = pages[pageIndex - 1];
  const nextPage = pages[pageIndex + 1];
  const sourceName =
    sourceById.get(currentPage.sourceId) ?? currentPage.sourceId;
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
            <PenLineIcon className="size-4" aria-hidden="true" />
          </span>
          <div className="flex min-w-0 flex-col">
            <p className="truncate text-xs font-medium" title={sourceName}>
              {sourceName}
            </p>
            <p className="text-[10px] text-muted-foreground">
              Page {pageIndex + 1} of {pages.length}
              <span aria-hidden="true"> · </span>
              {pluralize(pagePlacements.length, "signature")} on this page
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
        {viewportSize.width > 0 && viewportSize.height > 0 && pageSize ? (
          showStage ? (
            <div
              className="flex items-center justify-center p-6"
              style={{
                minWidth: containerWidth,
                minHeight: containerHeight,
              }}
            >
              <div className="flex flex-col gap-2">
                <SignatureStage
                  variant="stage"
                  width={displayWidth}
                  height={displayHeight}
                  page={currentPage}
                  pageNumber={pageIndex + 1}
                  pageSize={pageSize}
                  placements={pagePlacements}
                  signatures={signatures}
                  selectedPlacementId={selectedPlacementId}
                  selectedSignature={selectedSignature}
                  onSelectPlacement={selectPlacement}
                  onUpdatePlacement={updatePlacement}
                  onRemovePlacement={removePlacement}
                  onAddPlacementAt={(center) => {
                    if (selectedSignature) placeSignature(selectedSignature, center);
                  }}
                />
                <p className="text-center text-[11px] leading-relaxed text-muted-foreground">
                  {selectedSignature
                    ? "Drag to move, resize with the corner handle, or click the page to place another."
                    : "Create a signature in the panel to place it on this page."}
                </p>
              </div>
            </div>
          ) : (
            <div
              className="grid place-items-center p-6 text-center text-xs text-muted-foreground"
              style={{
                minWidth: viewportSize.width,
                minHeight: viewportSize.height,
              }}
            >
              Adjust the placement in the Fill &amp; sign panel.
            </div>
          )
        ) : null}
      </div>
    </div>
  );
}
