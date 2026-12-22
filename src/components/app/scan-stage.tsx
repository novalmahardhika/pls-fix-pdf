"use client";

import {
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import {
  CameraIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  PlusIcon,
  ScanLineIcon,
} from "lucide-react";
import { cn } from "cn";

import { FilePickButton } from "@/components/app/file-pick-button";
import { ScanCameraDialog } from "@/components/tools/scan-camera-dialog";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { useElementSize } from "@/hooks/use-element-size";
import { useScanFiles } from "@/hooks/use-scan-files";
import { useScanPreview } from "@/hooks/use-scan-preview";
import { pluralize } from "@/lib/format";
import {
  FULL_CROP,
  PREVIEW_SCAN_SIDE,
  THUMB_SCAN_SIDE,
  adjustCrop,
  rotatedSize,
  type CropHandle,
  type ScanCrop,
} from "@/lib/scan/scan-image";
import { useScanStore, type ScanPage } from "@/lib/stores/scan-store";

const STAGE_PADDING = 24;
const IMAGE_ACCEPT = "image/jpeg,image/png,image/webp";

const HANDLE_CLASS: Record<Exclude<CropHandle, "move">, string> = {
  nw: "left-0 top-0 cursor-nwse-resize",
  ne: "right-0 top-0 cursor-nesw-resize",
  se: "right-0 bottom-0 cursor-nwse-resize",
  sw: "left-0 bottom-0 cursor-nesw-resize",
};

interface DragState {
  pointerId: number;
  handle: CropHandle;
  startX: number;
  startY: number;
  startCrop: ScanCrop;
}

function ScanStripThumb({ page }: { page: ScanPage }) {
  const url = useScanPreview(
    {
      file: page.file,
      rotation: page.rotation,
      filter: page.filter,
      crop: page.crop,
    },
    THUMB_SCAN_SIDE,
  );
  if (!url) {
    return <Spinner className="size-3.5 text-muted-foreground" />;
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={url} alt="" className="size-full object-cover" />
  );
}

export function ScanStage() {
  const pages = useScanStore((state) => state.pages);
  const activePageId = useScanStore((state) => state.activePageId);
  const setActivePage = useScanStore((state) => state.setActivePage);
  const setCameraOpen = useScanStore((state) => state.setCameraOpen);
  const setCrop = useScanStore((state) => state.setCrop);
  const { addFiles } = useScanFiles();
  const [viewportRef, viewportSize] = useElementSize<HTMLDivElement>();
  const [drag, setDrag] = useState<DragState | null>(null);

  const index = Math.max(
    0,
    pages.findIndex((page) => page.id === activePageId),
  );
  const page = pages[index] ?? null;

  const preview = useScanPreview(
    page
      ? {
          file: page.file,
          rotation: page.rotation,
          filter: page.filter,
          crop: FULL_CROP,
        }
      : null,
    Math.min(
      PREVIEW_SCAN_SIDE,
      Math.max(320, Math.round(Math.max(viewportSize.width, viewportSize.height))),
    ),
  );

  const rotated = page
    ? rotatedSize(page.width, page.height, page.rotation)
    : { width: 1, height: 1 };
  const availableWidth = Math.max(1, viewportSize.width - STAGE_PADDING * 2);
  const availableHeight = Math.max(1, viewportSize.height - STAGE_PADDING * 2);
  const fitScale = Math.min(
    availableWidth / rotated.width,
    availableHeight / rotated.height,
  );
  const displayWidth = Math.max(1, Math.round(rotated.width * fitScale));
  const displayHeight = Math.max(1, Math.round(rotated.height * fitScale));
  const cropIsFull =
    page !== null &&
    page.crop.x === 0 &&
    page.crop.y === 0 &&
    page.crop.width === 1 &&
    page.crop.height === 1;

  const startDrag =
    (handle: CropHandle) => (event: ReactPointerEvent<HTMLElement>) => {
      if (!page) return;
      event.preventDefault();
      event.stopPropagation();
      event.currentTarget.setPointerCapture(event.pointerId);
      setDrag({
        pointerId: event.pointerId,
        handle,
        startX: event.clientX,
        startY: event.clientY,
        startCrop: page.crop,
      });
    };

  const moveDrag = (event: ReactPointerEvent<HTMLElement>) => {
    if (!page || !drag || drag.pointerId !== event.pointerId) return;
    if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
    const dx = (event.clientX - drag.startX) / Math.max(1, displayWidth);
    const dy = (event.clientY - drag.startY) / Math.max(1, displayHeight);
    setCrop(page.id, adjustCrop(drag.startCrop, drag.handle, dx, dy));
  };

  const endDrag = (event: ReactPointerEvent<HTMLElement>) => {
    if (drag?.pointerId === event.pointerId) {
      setDrag(null);
    }
  };

  const handleCropKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (!page || event.target !== event.currentTarget) return;
    const step = event.shiftKey ? 0.05 : 0.01;
    const moves: Record<string, [number, number]> = {
      ArrowLeft: [-step, 0],
      ArrowRight: [step, 0],
      ArrowUp: [0, -step],
      ArrowDown: [0, step],
    };
    const move = moves[event.key];
    if (!move) return;
    event.preventDefault();
    setCrop(
      page.id,
      adjustCrop(page.crop, event.altKey ? "se" : "move", move[0], move[1]),
    );
  };

  const previousPage = pages[index - 1];
  const nextPage = pages[index + 1];

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-2.5 sm:px-5">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-brand-muted text-brand">
            <ScanLineIcon className="size-4" aria-hidden="true" />
          </span>
          <div className="flex min-w-0 flex-col">
            <p className="text-xs font-medium">Scan</p>
            <p className="text-[10px] text-muted-foreground">
              {page
                ? `Page ${index + 1} of ${pages.length}`
                : "Photos to PDF"}
            </p>
          </div>
        </div>

        {page ? (
          <div
            role="group"
            aria-label="Scan page navigation"
            className="flex shrink-0 items-center gap-0.5"
          >
            <Button
              variant="ghost"
              size="icon-sm"
              className="size-9 sm:size-7"
              aria-label="Previous scan page"
              disabled={!previousPage}
              onClick={() => previousPage && setActivePage(previousPage.id)}
            >
              <ChevronLeftIcon aria-hidden="true" />
            </Button>
            <span className="w-14 text-center font-mono text-[11px] text-muted-foreground tabular-nums">
              {index + 1} / {pages.length}
            </span>
            <Button
              variant="ghost"
              size="icon-sm"
              className="size-9 sm:size-7"
              aria-label="Next scan page"
              disabled={!nextPage}
              onClick={() => nextPage && setActivePage(nextPage.id)}
            >
              <ChevronRightIcon aria-hidden="true" />
            </Button>
          </div>
        ) : null}
      </div>

      {page ? (
        <div
          ref={viewportRef}
          className="min-h-0 flex-1 overflow-auto bg-muted/20"
        >
          {viewportSize.width > 0 && viewportSize.height > 0 ? (
            <div
              className="flex flex-col items-center justify-center gap-3 p-6"
              style={{ minHeight: viewportSize.height }}
            >
              <div
                className="relative overflow-hidden rounded-lg bg-white shadow-sm ring-1 ring-foreground/10"
                style={{ width: displayWidth, height: displayHeight }}
              >
                {preview ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={preview}
                    alt={`Scan page ${index + 1} preview`}
                    className="pointer-events-none absolute inset-0 size-full"
                    draggable={false}
                  />
                ) : (
                  <div className="grid h-full w-full place-items-center text-muted-foreground">
                    <span className="flex items-center gap-2 text-xs">
                      <Spinner />
                      Rendering photo
                    </span>
                  </div>
                )}

                <div
                  role="group"
                  tabIndex={0}
                  aria-label={`Crop page ${index + 1}: ${Math.round(page.crop.width * 100)} by ${Math.round(page.crop.height * 100)} percent`}
                  aria-describedby="scan-crop-help"
                  onPointerDown={startDrag("move")}
                  onPointerMove={moveDrag}
                  onPointerUp={endDrag}
                  onPointerCancel={endDrag}
                  onKeyDown={handleCropKeyDown}
                  className="absolute cursor-move touch-none border-2 border-brand outline-none focus-visible:ring-4 focus-visible:ring-ring/40"
                  style={{
                    left: `${page.crop.x * 100}%`,
                    top: `${page.crop.y * 100}%`,
                    width: `${page.crop.width * 100}%`,
                    height: `${page.crop.height * 100}%`,
                    boxShadow: "0 0 0 9999px rgba(0, 0, 0, 0.45)",
                  }}
                >
                  {(
                    Object.keys(HANDLE_CLASS) as Array<
                      Exclude<CropHandle, "move">
                    >
                  ).map((handle) => (
                    <span
                      key={handle}
                      aria-hidden="true"
                      onPointerDown={startDrag(handle)}
                      onPointerMove={moveDrag}
                      onPointerUp={endDrag}
                      onPointerCancel={endDrag}
                      className={cn(
                        "absolute grid size-10 -translate-x-1/2 -translate-y-1/2 touch-none place-items-center rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring",
                        HANDLE_CLASS[handle],
                      )}
                    >
                      <span className="size-3.5 rounded-full border-2 border-brand bg-background" />
                    </span>
                  ))}
                </div>
              </div>

              <p
                id="scan-crop-help"
                className="max-w-sm text-center text-[11px] leading-relaxed text-muted-foreground"
              >
                Drag the crop box or a corner to frame the document. With the
                box focused, arrow keys move it and Alt + arrows resize it.
              </p>
              {!cropIsFull ? (
                <Button
                  variant="ghost"
                  size="xs"
                  onClick={() => useScanStore.getState().resetCrop(page.id)}
                >
                  Reset crop
                </Button>
              ) : null}
            </div>
          ) : null}
        </div>
      ) : (
        <div className="flex min-h-0 flex-1 items-center justify-center p-6">
          <div className="flex w-full max-w-md flex-col items-center gap-5 text-center">
            <span className="grid size-14 place-items-center rounded-2xl border bg-background text-brand shadow-sm">
              <ScanLineIcon className="size-6" aria-hidden="true" />
            </span>
            <div className="flex flex-col gap-1.5">
              <h2 className="font-heading text-lg font-semibold tracking-tight">
                Scan documents to PDF
              </h2>
              <p className="text-sm leading-relaxed text-muted-foreground">
                Capture photos with your camera or add existing images, then
                crop, rotate, and clean up each page before exporting one PDF.
                Everything stays in this tab.
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-2">
              <Button onClick={() => setCameraOpen(true)}>
                <CameraIcon aria-hidden="true" />
                Start camera
              </Button>
              <FilePickButton
                variant="outline"
                accept={IMAGE_ACCEPT}
                multiple
                inputLabel="Add scan photos"
                onFiles={(files) => void addFiles(files)}
              >
                <PlusIcon aria-hidden="true" />
                Add photos
              </FilePickButton>
            </div>
            <p className="text-[11px] text-muted-foreground">
              {pluralize(pages.length, "page")} in this scan. Camera access
              needs a secure connection.
            </p>
          </div>
        </div>
      )}

      {pages.length > 0 ? (
        <div className="flex items-center gap-2 border-t bg-background/95 px-2 py-2 lg:hidden">
          <div className="flex min-w-0 flex-1 gap-1.5 overflow-x-auto">
            {pages.map((item, itemIndex) => {
              const active = item.id === page?.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  aria-pressed={active}
                  aria-label={`Show scan page ${itemIndex + 1}`}
                  onClick={() => setActivePage(item.id)}
                  className={cn(
                    "relative grid size-12 shrink-0 place-items-center overflow-hidden rounded-lg border bg-muted outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    active && "border-brand ring-2 ring-brand/40",
                  )}
                >
                  <ScanStripThumb page={item} />
                  <span className="absolute right-0.5 bottom-0.5 grid min-w-4 place-items-center rounded bg-background/90 px-1 text-[9px] leading-4 font-medium text-foreground shadow-sm">
                    {itemIndex + 1}
                  </span>
                </button>
              );
            })}
          </div>
          <FilePickButton
            variant="outline"
            size="icon"
            className="size-10 shrink-0"
            accept={IMAGE_ACCEPT}
            multiple
            inputLabel="Choose more scan photos"
            onFiles={(files) => void addFiles(files)}
            aria-label="Add more scan photos"
          >
            <PlusIcon aria-hidden="true" />
          </FilePickButton>
        </div>
      ) : null}

      <ScanCameraDialog />
    </div>
  );
}
