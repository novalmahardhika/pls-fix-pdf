"use client";

import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { cn } from "cn";

import {
  buildRoundedPolygonPoints,
  composeBackground,
  createBackgroundReplacement,
  snapPointToEdge,
  type BackgroundPolygon,
  type BackgroundReplacement,
  type BackgroundSelection,
  type BackgroundStroke,
  type BackgroundStrokePoint,
} from "@/lib/image-background";
import type { PixelBuffer } from "@/lib/pixels";
import { useBackgroundStore } from "@/lib/stores/background-store";

/** Composes the current preview buffer from auto removal, applied edits, and replacement. */
export function useBackgroundPreview(): PixelBuffer | null {
  const source = useBackgroundStore((state) => state.source);
  const tolerance = useBackgroundStore((state) => state.tolerance);
  const feather = useBackgroundStore((state) => state.feather);
  const edits = useBackgroundStore((state) => state.edits);
  const replacementKind = useBackgroundStore(
    (state) => state.replacementKind,
  );
  const color = useBackgroundStore((state) => state.color);
  const backgroundImage = useBackgroundStore((state) => state.backgroundImage);
  const fit = useBackgroundStore((state) => state.fit);
  const opacity = useBackgroundStore((state) => state.opacity);

  const replacement = useMemo<BackgroundReplacement>(
    () =>
      createBackgroundReplacement(replacementKind, {
        color,
        image: backgroundImage?.preview ?? null,
        fit,
        opacity: opacity / 100,
      }),
    [replacementKind, color, backgroundImage, fit, opacity],
  );

  return useMemo(() => {
    if (!source) return null;
    return composeBackground(source.preview, {
      tolerance,
      feather,
      edits,
      replacement,
    });
  }, [source, tolerance, feather, edits, replacement]);
}

function tracePolygon(
  context: CanvasRenderingContext2D,
  width: number,
  height: number,
  points: readonly BackgroundStrokePoint[],
  cornerRadius: number,
): boolean {
  const rounded = buildRoundedPolygonPoints(
    points,
    width,
    height,
    cornerRadius,
  );
  const first = rounded[0];
  if (!first) return false;
  context.beginPath();
  context.moveTo(first.x * width, first.y * height);
  for (const point of rounded.slice(1)) {
    context.lineTo(point.x * width, point.y * height);
  }
  context.closePath();
  return true;
}

/** Draws staged selection shapes into a mask canvas using normalized coordinates. */
function drawSelectionShapes(
  context: CanvasRenderingContext2D,
  width: number,
  height: number,
  selections: readonly BackgroundSelection[],
  color: string,
): void {
  const longest = Math.max(width, height);
  context.strokeStyle = color;
  context.fillStyle = color;
  context.lineCap = "round";
  context.lineJoin = "round";

  for (const selection of selections) {
    context.globalCompositeOperation =
      selection.mode === "subtract" ? "destination-out" : "source-over";

    if (selection.kind === "stroke") {
      const stroke: BackgroundStroke = selection;
      const first = stroke.points[0];
      if (!first) continue;
      const lineWidth = Math.max(1, stroke.size * longest);
      context.lineWidth = lineWidth;

      if (stroke.points.length === 1) {
        context.beginPath();
        context.arc(
          first.x * width,
          first.y * height,
          lineWidth / 2,
          0,
          Math.PI * 2,
        );
        context.fill();
        continue;
      }

      context.beginPath();
      context.moveTo(first.x * width, first.y * height);
      for (const point of stroke.points.slice(1)) {
        context.lineTo(point.x * width, point.y * height);
      }
      context.stroke();
      continue;
    }

    if (
      tracePolygon(
        context,
        width,
        height,
        selection.points,
        selection.cornerRadius,
      )
    ) {
      context.fill();
    }
  }
  context.globalCompositeOperation = "source-over";
}

function normalizedPoint(
  element: HTMLElement,
  clientX: number,
  clientY: number,
): BackgroundStrokePoint {
  const rect = element.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return { x: 0, y: 0 };
  return {
    x: Math.min(1, Math.max(0, (clientX - rect.left) / rect.width)),
    y: Math.min(1, Math.max(0, (clientY - rect.top) / rect.height)),
  };
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return Boolean(
    target.closest(
      "input, textarea, select, [contenteditable='true'], [role='textbox']",
    ),
  );
}

interface BackgroundLiveCanvasProps {
  variant: "stage" | "compact";
  frameWidth: number;
  frameHeight: number;
}

/**
 * Interactive preview canvas with the current composed result, staged brush
 * and polygon lasso selections, and tool-specific cursors.
 */
export function BackgroundLiveCanvas({
  variant,
  frameWidth,
  frameHeight,
}: BackgroundLiveCanvasProps) {
  const image = useBackgroundPreview();
  const source = useBackgroundStore((state) => state.source);
  const pendingSelections = useBackgroundStore(
    (state) => state.pendingSelections,
  );
  const draftPolygon = useBackgroundStore((state) => state.draftPolygon);
  const selectionTool = useBackgroundStore((state) => state.selectionTool);
  const brushMode = useBackgroundStore((state) => state.brushMode);
  const brushSize = useBackgroundStore((state) => state.brushSize);
  const lassoRoundCorners = useBackgroundStore(
    (state) => state.lassoRoundCorners,
  );
  const lassoCornerRadius = useBackgroundStore(
    (state) => state.lassoCornerRadius,
  );
  const magneticRadius = useBackgroundStore((state) => state.magneticRadius);
  const magneticSensitivity = useBackgroundStore(
    (state) => state.magneticSensitivity,
  );
  const beginStroke = useBackgroundStore((state) => state.beginStroke);
  const extendStroke = useBackgroundStore((state) => state.extendStroke);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const overlayRef = useRef<HTMLCanvasElement>(null);
  const maskRef = useRef<HTMLCanvasElement | null>(null);
  const ringRef = useRef<HTMLDivElement>(null);
  const snapRingRef = useRef<HTMLDivElement>(null);
  const pointerIdRef = useRef<number | null>(null);
  const [hoverPoint, setHoverPoint] = useState<BackgroundStrokePoint | null>(
    null,
  );

  /** The draft preview point; magnetic lasso snaps it to a nearby edge. */
  const previewPoint = useMemo(() => {
    if (!hoverPoint) return null;
    if (selectionTool !== "magnetic" || !source) return hoverPoint;
    return snapPointToEdge(source.preview, hoverPoint, {
      radius: magneticRadius / 100,
      sensitivity: magneticSensitivity / 100,
    });
  }, [
    hoverPoint,
    selectionTool,
    source,
    magneticRadius,
    magneticSensitivity,
  ]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !image) return;
    const context = canvas.getContext("2d");
    if (!context) return;
    context.clearRect(0, 0, image.width, image.height);
    context.putImageData(
      new ImageData(
        new Uint8ClampedArray(image.data),
        image.width,
        image.height,
      ),
      0,
      0,
    );
  }, [image]);

  useEffect(() => {
    const overlay = overlayRef.current;
    if (!overlay) return;
    const context = overlay.getContext("2d");
    if (!context) return;
    context.clearRect(0, 0, overlay.width, overlay.height);
    if (pendingSelections.length === 0 && draftPolygon.length === 0) return;

    let mask = maskRef.current;
    if (!mask) {
      mask = document.createElement("canvas");
      maskRef.current = mask;
    }
    mask.width = overlay.width;
    mask.height = overlay.height;
    const maskContext = mask.getContext("2d");
    if (!maskContext) return;

    const color = getComputedStyle(overlay).color;
    drawSelectionShapes(
      maskContext,
      mask.width,
      mask.height,
      pendingSelections,
      color,
    );

    const draftCornerRadius = lassoRoundCorners
      ? lassoCornerRadius / 100
      : 0;
    const previewPoints =
      previewPoint && draftPolygon.length > 0
        ? [...draftPolygon, previewPoint]
        : draftPolygon;
    if (previewPoints.length > 0) {
      const draft: BackgroundPolygon = {
        kind: "polygon",
        mode: brushMode === "select" ? "add" : "subtract",
        points: previewPoints,
        cornerRadius: draftCornerRadius,
      };
      drawSelectionShapes(maskContext, mask.width, mask.height, [draft], color);
    }

    context.save();
    context.globalAlpha = 0.45;
    context.drawImage(mask, 0, 0);
    context.restore();

    if (draftPolygon.length > 0) {
      const longest = Math.max(overlay.width, overlay.height);
      const lineWidth = Math.max(1.5, longest * 0.003);
      context.save();
      context.strokeStyle = color;
      context.fillStyle = color;
      context.lineWidth = lineWidth;
      context.lineCap = "round";
      context.lineJoin = "round";
      context.setLineDash([lineWidth * 3, lineWidth * 2]);

      const outlinePoints = buildRoundedPolygonPoints(
        previewPoints,
        overlay.width,
        overlay.height,
        draftCornerRadius,
      );
      const first = outlinePoints[0];
      if (first) {
        context.beginPath();
        context.moveTo(first.x * overlay.width, first.y * overlay.height);
        for (const point of outlinePoints.slice(1)) {
          context.lineTo(point.x * overlay.width, point.y * overlay.height);
        }
        if (previewPoints.length >= 3) context.closePath();
        context.stroke();
      }
      context.setLineDash([]);

      const radius = Math.max(3, longest * 0.006);
      draftPolygon.forEach((point, index) => {
        const closable = index === 0 && draftPolygon.length >= 3;
        context.beginPath();
        context.arc(
          point.x * overlay.width,
          point.y * overlay.height,
          closable ? radius * 1.35 : radius,
          0,
          Math.PI * 2,
        );
        context.fill();
      });
      context.restore();
    }
  }, [
    pendingSelections,
    draftPolygon,
    previewPoint,
    brushMode,
    lassoRoundCorners,
    lassoCornerRadius,
  ]);

  useEffect(() => {
    if (draftPolygon.length === 0) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (isEditableTarget(event.target)) return;
      const state = useBackgroundStore.getState();
      if (state.draftPolygon.length === 0) return;
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        state.cancelPolygon();
        setHoverPoint(null);
        return;
      }
      if (event.key === "Enter") {
        if (state.draftPolygon.length < 3) return;
        event.preventDefault();
        event.stopPropagation();
        state.closePolygon();
        setHoverPoint(null);
        return;
      }
      if (event.key === "Backspace" || event.key === "Delete") {
        event.preventDefault();
        event.stopPropagation();
        state.undo();
        setHoverPoint(null);
      }
    };
    window.addEventListener("keydown", handleKeyDown, true);
    return () => window.removeEventListener("keydown", handleKeyDown, true);
  }, [draftPolygon.length]);

  if (!image) return null;

  const pointFromEvent = (
    event: ReactPointerEvent<HTMLCanvasElement>,
  ): BackgroundStrokePoint =>
    normalizedPoint(event.currentTarget, event.clientX, event.clientY);

  const updateRing = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    if (selectionTool !== "brush") return;
    const ring = ringRef.current;
    if (!ring) return;
    const rect = event.currentTarget.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const x = Math.min(rect.width, Math.max(0, event.clientX - rect.left));
    const y = Math.min(rect.height, Math.max(0, event.clientY - rect.top));
    const diameter = Math.max(
      4,
      (brushSize / 100) * Math.max(rect.width, rect.height),
    );
    ring.style.width = `${diameter}px`;
    ring.style.height = `${diameter}px`;
    ring.style.transform = `translate(${x - diameter / 2}px, ${y - diameter / 2}px)`;
    ring.style.opacity = "1";
  };

  const hideRing = () => {
    if (ringRef.current) ringRef.current.style.opacity = "0";
  };

  const updateSnapRing = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    const ring = snapRingRef.current;
    if (!ring || selectionTool !== "magnetic") return;
    const rect = event.currentTarget.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const x = Math.min(rect.width, Math.max(0, event.clientX - rect.left));
    const y = Math.min(rect.height, Math.max(0, event.clientY - rect.top));
    const radius = Math.max(
      8,
      (magneticRadius / 100) * Math.max(rect.width, rect.height),
    );
    ring.style.width = `${radius * 2}px`;
    ring.style.height = `${radius * 2}px`;
    ring.style.transform = `translate(${x - radius}px, ${y - radius}px)`;
    ring.style.opacity = "1";
  };

  const hideSnapRing = () => {
    if (snapRingRef.current) snapRingRef.current.style.opacity = "0";
  };

  const finishPointer = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    if (pointerIdRef.current !== event.pointerId) return;
    pointerIdRef.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  };

  const handleLassoClick = (event: ReactMouseEvent<HTMLCanvasElement>) => {
    if (
      (selectionTool !== "lasso" && selectionTool !== "magnetic") ||
      event.detail > 1
    ) {
      return;
    }
    const rect = event.currentTarget.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const state = useBackgroundStore.getState();
    const first = state.draftPolygon[0];
    if (first) {
      const firstX = rect.left + first.x * rect.width;
      const firstY = rect.top + first.y * rect.height;
      if (Math.hypot(event.clientX - firstX, event.clientY - firstY) <= 12) {
        if (state.draftPolygon.length >= 3) {
          state.closePolygon();
          setHoverPoint(null);
        }
        return;
      }
    }
    const raw = normalizedPoint(event.currentTarget, event.clientX, event.clientY);
    const point =
      selectionTool === "magnetic" && source
        ? snapPointToEdge(source.preview, raw, {
            radius: magneticRadius / 100,
            sensitivity: magneticSensitivity / 100,
          })
        : raw;
    state.addPolygonPoint(point);
    // Keep the hover preview (and snap ring) alive after a magnetic click.
    setHoverPoint(selectionTool === "magnetic" ? raw : null);
  };

  return (
    <div
      className={cn(
        "relative shrink-0 overflow-hidden bg-checkerboard ring-1 ring-foreground/10",
        variant === "stage" ? "rounded-xl shadow-2xl" : "rounded-lg",
      )}
      style={{ width: frameWidth, height: frameHeight }}
    >
      <canvas
        ref={canvasRef}
        width={image.width}
        height={image.height}
        role="img"
        aria-label="Background preview"
        title={
          selectionTool === "magnetic"
            ? "Click near an edge to place points that snap to it. Click the first point, double-click, or press Enter to close. Backspace removes the last point and Escape cancels."
            : selectionTool === "lasso"
              ? "Click to place polygon points. Click the first point, double-click, or press Enter to close. Backspace removes the last point and Escape cancels."
              : "Drag to select areas to remove or restore. Nothing changes until you apply the selection."
        }
        onPointerDown={(event) => {
          if (selectionTool !== "brush") return;
          if (event.button !== 0 || pointerIdRef.current !== null) return;
          if (!beginStroke(pointFromEvent(event))) return;
          pointerIdRef.current = event.pointerId;
          event.currentTarget.setPointerCapture(event.pointerId);
          updateRing(event);
        }}
        onPointerMove={(event) => {
          if (selectionTool === "brush") {
            updateRing(event);
            if (pointerIdRef.current !== event.pointerId) return;
            extendStroke(pointFromEvent(event));
            return;
          }
          if (selectionTool === "magnetic") {
            updateSnapRing(event);
          }
          if (draftPolygon.length > 0) {
            setHoverPoint(pointFromEvent(event));
          }
        }}
        onPointerUp={(event) => {
          if (selectionTool !== "brush") return;
          updateRing(event);
          finishPointer(event);
        }}
        onPointerCancel={finishPointer}
        onPointerEnter={(event) => {
          if (selectionTool === "brush") updateRing(event);
          if (selectionTool === "magnetic") updateSnapRing(event);
        }}
        onPointerLeave={() => {
          hideRing();
          hideSnapRing();
          if (selectionTool !== "brush" && draftPolygon.length > 0) {
            setHoverPoint(null);
          }
        }}
        onClick={handleLassoClick}
        onDoubleClick={(event) => {
          if (selectionTool !== "lasso" && selectionTool !== "magnetic") return;
          const state = useBackgroundStore.getState();
          if (state.draftPolygon.length >= 3) {
            event.preventDefault();
            state.closePolygon();
            setHoverPoint(null);
          }
        }}
        className="block size-full cursor-crosshair touch-none select-none"
      />
      <canvas
        ref={overlayRef}
        width={image.width}
        height={image.height}
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 block size-full text-brand"
      />
      {selectionTool === "brush" ? (
        <div
          ref={ringRef}
          aria-hidden="true"
          className="pointer-events-none absolute top-0 left-0 rounded-full border-2 border-brand bg-brand/10"
          style={{ width: 0, height: 0, opacity: 0 }}
        />
      ) : null}
      {selectionTool === "magnetic" ? (
        <div
          ref={snapRingRef}
          aria-hidden="true"
          className={cn(
            "pointer-events-none absolute top-0 left-0 rounded-full border-2",
            previewPoint
              ? "border-brand bg-brand/10"
              : "border-muted-foreground/60 bg-muted-foreground/5",
          )}
          style={{ width: 0, height: 0, opacity: 0 }}
        />
      ) : null}
    </div>
  );
}
