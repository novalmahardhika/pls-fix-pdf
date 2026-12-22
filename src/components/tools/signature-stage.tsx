"use client";

import {
  useMemo,
  useRef,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  type RefObject,
} from "react";
import { Maximize2Icon, XIcon } from "lucide-react";
import { cn } from "cn";

import { PageThumbnail } from "@/components/app/page-thumbnail";
import { THUMBNAIL_WIDTH } from "@/lib/config";
import {
  SIGNATURE_MAX_WIDTH_RATIO,
  SIGNATURE_MIN_WIDTH_RATIO,
  clampSignatureCenter,
} from "@/lib/pdf/signature-placement";
import type {
  SignatureAsset,
  WorkspacePage,
} from "@/lib/pdf/types";
import type { SignaturePlacementDraft } from "@/lib/stores/signing-store";

interface PageDimensions {
  width: number;
  height: number;
}

/** Render width for the page preview inside the large workspace stage. */
const STAGE_THUMBNAIL_WIDTH = THUMBNAIL_WIDTH * 5;

interface SignatureStageProps {
  page: WorkspacePage;
  pageNumber: number;
  pageSize: PageDimensions | null;
  placements: SignaturePlacementDraft[];
  signatures: SignatureAsset[];
  selectedPlacementId: string | null;
  selectedSignature: SignatureAsset | undefined;
  /**
   * "panel" keeps the compact, aspect-ratio box used inside the tool panel;
   * "stage" renders an explicit pixel size for the main workspace stage.
   */
  variant?: "panel" | "stage";
  /** Explicit stage width in pixels (stage variant only). */
  width?: number;
  /** Explicit stage height in pixels (stage variant only). */
  height?: number;
  onSelectPlacement: (id: string | null) => void;
  onUpdatePlacement: (
    id: string,
    patch: Partial<
      Pick<SignaturePlacementDraft, "xRatio" | "yRatio" | "widthRatio">
    >,
  ) => void;
  onRemovePlacement: (id: string) => void;
  onAddPlacementAt: (center: { xRatio: number; yRatio: number }) => void;
}

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.min(Math.max(value, minimum), maximum);
}

interface PlacementOverlayProps {
  placement: SignaturePlacementDraft;
  signature: SignatureAsset;
  pageNumber: number;
  pageSize: PageDimensions;
  selected: boolean;
  stageRef: RefObject<HTMLDivElement | null>;
  onSelectPlacement: (id: string | null) => void;
  onUpdatePlacement: SignatureStageProps["onUpdatePlacement"];
  onRemovePlacement: (id: string) => void;
}

function PlacementOverlay({
  placement,
  signature,
  pageNumber,
  pageSize,
  selected,
  stageRef,
  onSelectPlacement,
  onUpdatePlacement,
  onRemovePlacement,
}: PlacementOverlayProps) {
  const focusRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    originX: number;
    originY: number;
    rect: DOMRect;
  } | null>(null);
  const resizeRef = useRef<{
    pointerId: number;
    startX: number;
    startWidthRatio: number;
    originX: number;
    originY: number;
    rect: DOMRect;
  } | null>(null);

  const center = clampSignatureCenter({
    xRatio: placement.xRatio,
    yRatio: placement.yRatio,
    widthRatio: placement.widthRatio,
    page: pageSize,
    image: { width: signature.width, height: signature.height },
  });

  const handleDragStart = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.pointerType === "mouse" && event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    onSelectPlacement(placement.id);
    focusRef.current?.focus({ preventScroll: true });

    const stage = stageRef.current;
    if (!stage) return;
    const rect = stage.getBoundingClientRect();
    if (!(rect.width > 0) || !(rect.height > 0)) return;

    event.currentTarget.setPointerCapture(event.pointerId);
    dragRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      originX: center.xRatio,
      originY: center.yRatio,
      rect,
    };
  };

  const handleDragMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const next = clampSignatureCenter({
      xRatio: drag.originX + (event.clientX - drag.startX) / drag.rect.width,
      yRatio: drag.originY + (event.clientY - drag.startY) / drag.rect.height,
      widthRatio: placement.widthRatio,
      page: pageSize,
      image: { width: signature.width, height: signature.height },
    });
    onUpdatePlacement(placement.id, next);
  };

  const handleDragEnd = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (dragRef.current?.pointerId !== event.pointerId) return;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    dragRef.current = null;
  };

  const handleResizeStart = (event: ReactPointerEvent<HTMLButtonElement>) => {
    if (event.pointerType === "mouse" && event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    const stage = stageRef.current;
    if (!stage) return;
    const rect = stage.getBoundingClientRect();
    if (!(rect.width > 0) || !(rect.height > 0)) return;

    event.currentTarget.setPointerCapture(event.pointerId);
    resizeRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startWidthRatio: placement.widthRatio,
      originX: center.xRatio,
      originY: center.yRatio,
      rect,
    };
  };

  const handleResizeMove = (event: ReactPointerEvent<HTMLButtonElement>) => {
    const resize = resizeRef.current;
    if (!resize || resize.pointerId !== event.pointerId) return;
    const nextWidth = clamp(
      resize.startWidthRatio +
        ((event.clientX - resize.startX) / resize.rect.width) * 2,
      SIGNATURE_MIN_WIDTH_RATIO,
      SIGNATURE_MAX_WIDTH_RATIO,
    );
    const nextCenter = clampSignatureCenter({
      xRatio: resize.originX,
      yRatio: resize.originY,
      widthRatio: nextWidth,
      page: pageSize,
      image: { width: signature.width, height: signature.height },
    });
    onUpdatePlacement(placement.id, {
      widthRatio: nextWidth,
      xRatio: nextCenter.xRatio,
      yRatio: nextCenter.yRatio,
    });
  };

  const handleResizeEnd = (event: ReactPointerEvent<HTMLButtonElement>) => {
    if (resizeRef.current?.pointerId !== event.pointerId) return;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    resizeRef.current = null;
  };

  const handleKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Delete" || event.key === "Backspace") {
      event.preventDefault();
      event.stopPropagation();
      onRemovePlacement(placement.id);
      return;
    }
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      onSelectPlacement(null);
      event.currentTarget.blur();
      return;
    }

    const step = event.shiftKey ? 0.05 : 0.01;
    let dx = 0;
    let dy = 0;
    if (event.key === "ArrowLeft") dx = -step;
    else if (event.key === "ArrowRight") dx = step;
    else if (event.key === "ArrowUp") dy = -step;
    else if (event.key === "ArrowDown") dy = step;
    else return;

    event.preventDefault();
    event.stopPropagation();
    const next = clampSignatureCenter({
      xRatio: center.xRatio + dx,
      yRatio: center.yRatio + dy,
      widthRatio: placement.widthRatio,
      page: pageSize,
      image: { width: signature.width, height: signature.height },
    });
    onUpdatePlacement(placement.id, next);
  };

  return (
    <div
      data-signature-overlay="true"
      className="absolute z-10 -translate-x-1/2 -translate-y-1/2 touch-none select-none"
      style={{
        left: `${center.xRatio * 100}%`,
        top: `${center.yRatio * 100}%`,
        width: `${placement.widthRatio * 100}%`,
      }}
      onPointerDown={handleDragStart}
      onPointerMove={handleDragMove}
      onPointerUp={handleDragEnd}
      onPointerCancel={handleDragEnd}
    >
      <div
        ref={focusRef}
        tabIndex={0}
        role="button"
        aria-pressed={selected}
        aria-label={`${signature.name} on page ${pageNumber}. Drag or use arrow keys to move. Press Delete to remove.`}
        onFocus={() => onSelectPlacement(placement.id)}
        onClick={(event) => {
          event.stopPropagation();
          onSelectPlacement(placement.id);
        }}
        onKeyDown={handleKeyDown}
        className={cn(
          "relative block w-full cursor-grab rounded-sm outline-none active:cursor-grabbing focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-background",
          selected && "ring-2 ring-brand ring-offset-1 ring-offset-background",
        )}
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={signature.dataUrl}
          alt=""
          aria-hidden="true"
          draggable={false}
          className="pointer-events-none block h-auto w-full select-none"
          style={{ opacity: placement.opacity }}
        />
      </div>

      {selected ? (
        <>
          <button
            type="button"
            aria-label={`Remove ${signature.name} from page ${pageNumber}`}
            onPointerDown={(event) => event.stopPropagation()}
            onClick={(event) => {
              event.stopPropagation();
              onRemovePlacement(placement.id);
            }}
            className="absolute -top-4 -right-4 grid size-10 place-items-center touch-none rounded-full text-muted-foreground outline-none hover:text-destructive focus-visible:ring-2 focus-visible:ring-ring"
          >
            <span className="grid size-5 place-items-center rounded-full border bg-background shadow-sm">
              <XIcon className="size-3" aria-hidden="true" />
            </span>
          </button>
          <button
            type="button"
            aria-label="Resize signature"
            onPointerDown={handleResizeStart}
            onPointerMove={handleResizeMove}
            onPointerUp={handleResizeEnd}
            onPointerCancel={handleResizeEnd}
            onClick={(event) => event.stopPropagation()}
            className="absolute -right-4 -bottom-4 grid size-10 cursor-nwse-resize touch-none place-items-center rounded-full text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
          >
            <span className="grid size-5 place-items-center rounded-full border bg-background shadow-sm">
              <Maximize2Icon className="size-2.5" aria-hidden="true" />
            </span>
          </button>
        </>
      ) : null}
    </div>
  );
}

export function SignatureStage({
  page,
  pageNumber,
  pageSize,
  placements,
  signatures,
  selectedPlacementId,
  selectedSignature,
  variant = "panel",
  width,
  height,
  onSelectPlacement,
  onUpdatePlacement,
  onRemovePlacement,
  onAddPlacementAt,
}: SignatureStageProps) {
  const stageRef = useRef<HTMLDivElement>(null);
  const isStage = variant === "stage";
  const sizedStage = isStage && Boolean(width) && Boolean(height);
  const signatureById = useMemo(
    () => new Map(signatures.map((signature) => [signature.id, signature])),
    [signatures],
  );

  const handleStageClick = (event: ReactMouseEvent<HTMLDivElement>) => {
    if (!pageSize || !selectedSignature) return;
    if (event.target !== event.currentTarget) return;
    const rect = event.currentTarget.getBoundingClientRect();
    if (!(rect.width > 0) || !(rect.height > 0)) return;
    onAddPlacementAt({
      xRatio: (event.clientX - rect.left) / rect.width,
      yRatio: (event.clientY - rect.top) / rect.height,
    });
  };

  return (
    <div className="flex flex-col gap-2">
      <div
        ref={stageRef}
        role="group"
        aria-label={`Signature placement preview for page ${pageNumber}`}
        onClick={handleStageClick}
        className={cn(
          "relative rounded-lg border bg-muted/20 shadow-inner",
          !sizedStage && "mx-auto w-full max-w-sm",
          pageSize && selectedSignature && "cursor-crosshair",
        )}
        style={
          sizedStage
            ? { width, height }
            : {
                aspectRatio: pageSize
                  ? `${pageSize.width} / ${pageSize.height}`
                  : "3 / 4",
              }
        }
      >
        <div className="pointer-events-none absolute inset-0 overflow-hidden rounded-lg">
          <PageThumbnail
            page={page}
            width={isStage ? STAGE_THUMBNAIL_WIDTH : THUMBNAIL_WIDTH * 4}
            className="pointer-events-none absolute inset-0 select-none"
          />
        </div>

        {pageSize
          ? placements.map((placement) => {
              const signature = signatureById.get(placement.signatureId);
              if (!signature) return null;
              return (
                <PlacementOverlay
                  key={placement.id}
                  placement={placement}
                  signature={signature}
                  pageNumber={pageNumber}
                  pageSize={pageSize}
                  selected={placement.id === selectedPlacementId}
                  stageRef={stageRef}
                  onSelectPlacement={onSelectPlacement}
                  onUpdatePlacement={onUpdatePlacement}
                  onRemovePlacement={onRemovePlacement}
                />
              );
            })
          : null}

        {pageSize && placements.length === 0 ? (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center p-4">
            <span className="rounded-md bg-background/85 px-2.5 py-1.5 text-center text-[11px] leading-relaxed text-muted-foreground shadow-sm backdrop-blur">
              {selectedSignature
                ? "Click anywhere on the page to place the signature, or use Add to page."
                : "Create a signature to place it on the page."}
            </span>
          </div>
        ) : null}
      </div>
      {isStage ? null : (
        <p className="text-[11px] leading-relaxed text-muted-foreground">
          Drag to move, use the corner handle to resize, or focus a signature and
          nudge it with the arrow keys.
        </p>
      )}
    </div>
  );
}
