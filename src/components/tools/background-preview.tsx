"use client";

import {
  useEffect,
  useMemo,
  useRef,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { cn } from "cn";

import {
  composeBackground,
  createBackgroundReplacement,
  type BackgroundReplacement,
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

function drawSelectionStrokes(
  context: CanvasRenderingContext2D,
  width: number,
  height: number,
  strokes: readonly BackgroundStroke[],
  color: string,
): void {
  const longest = Math.max(width, height);
  context.strokeStyle = color;
  context.fillStyle = color;
  context.lineCap = "round";
  context.lineJoin = "round";

  for (const stroke of strokes) {
    const first = stroke.points[0];
    if (!first) continue;
    const lineWidth = Math.max(1, stroke.size * longest);
    context.lineWidth = lineWidth;
    context.globalCompositeOperation =
      stroke.mode === "subtract" ? "destination-out" : "source-over";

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
  }
  context.globalCompositeOperation = "source-over";
}

interface BackgroundLiveCanvasProps {
  variant: "stage" | "compact";
  frameWidth: number;
  frameHeight: number;
}

/**
 * Interactive preview canvas with the current composed result, a selection
 * overlay for unapplied strokes, and a proportional brush cursor.
 */
export function BackgroundLiveCanvas({
  variant,
  frameWidth,
  frameHeight,
}: BackgroundLiveCanvasProps) {
  const image = useBackgroundPreview();
  const pendingStrokes = useBackgroundStore((state) => state.pendingStrokes);
  const brushSize = useBackgroundStore((state) => state.brushSize);
  const beginStroke = useBackgroundStore((state) => state.beginStroke);
  const extendStroke = useBackgroundStore((state) => state.extendStroke);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const overlayRef = useRef<HTMLCanvasElement>(null);
  const maskRef = useRef<HTMLCanvasElement | null>(null);
  const ringRef = useRef<HTMLDivElement>(null);
  const pointerIdRef = useRef<number | null>(null);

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
    if (pendingStrokes.length === 0) return;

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
    drawSelectionStrokes(
      maskContext,
      mask.width,
      mask.height,
      pendingStrokes,
      color,
    );
    context.save();
    context.globalAlpha = 0.45;
    context.drawImage(mask, 0, 0);
    context.restore();
  }, [pendingStrokes]);

  if (!image) return null;

  const pointFromEvent = (
    event: ReactPointerEvent<HTMLCanvasElement>,
  ): BackgroundStrokePoint => {
    const rect = event.currentTarget.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return { x: 0, y: 0 };
    return {
      x: Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width)),
      y: Math.min(1, Math.max(0, (event.clientY - rect.top) / rect.height)),
    };
  };

  const updateRing = (event: ReactPointerEvent<HTMLCanvasElement>) => {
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

  const finishPointer = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    if (pointerIdRef.current !== event.pointerId) return;
    pointerIdRef.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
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
        title="Drag to select areas to remove or restore. Nothing changes until you apply the selection."
        onPointerDown={(event) => {
          if (event.button !== 0 || pointerIdRef.current !== null) return;
          if (!beginStroke(pointFromEvent(event))) return;
          pointerIdRef.current = event.pointerId;
          event.currentTarget.setPointerCapture(event.pointerId);
          updateRing(event);
        }}
        onPointerMove={(event) => {
          updateRing(event);
          if (pointerIdRef.current !== event.pointerId) return;
          extendStroke(pointFromEvent(event));
        }}
        onPointerUp={(event) => {
          updateRing(event);
          finishPointer(event);
        }}
        onPointerCancel={finishPointer}
        onPointerEnter={updateRing}
        onPointerLeave={hideRing}
        className="block size-full cursor-crosshair touch-none select-none"
      />
      <canvas
        ref={overlayRef}
        width={image.width}
        height={image.height}
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 block size-full text-brand"
      />
      <div
        ref={ringRef}
        aria-hidden="true"
        className="pointer-events-none absolute top-0 left-0 rounded-full border-2 border-brand bg-brand/10"
        style={{ width: 0, height: 0, opacity: 0 }}
      />
    </div>
  );
}
