"use client";

import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type DragEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import {
  DownloadIcon,
  EraserIcon,
  ImagePlusIcon,
  ImageUpIcon,
  RefreshCwIcon,
  RotateCcwIcon,
  Trash2Icon,
  Undo2Icon,
  XIcon,
} from "lucide-react";
import { toast } from "sonner";
import { cn } from "cn";

import { FilePickButton } from "@/components/app/file-pick-button";
import {
  ColorField,
  InlineNote,
  PanelSection,
  RangeField,
  Segmented,
  ToggleField,
} from "@/components/app/controls";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { useFileIntake } from "@/hooks/use-file-intake";
import { toAppError } from "@/lib/errors";
import { assertImageFile } from "@/lib/files";
import { formatBytes, pluralize, sanitizeFileName } from "@/lib/format";
import {
  DEFAULT_TOLERANCE,
  MAX_BACKGROUND_IMAGE_SIDE,
  MAX_BACKGROUND_SOURCE_SIDE,
  PREVIEW_IMAGE_SIDE,
  applyBackgroundStrokes,
  buildAlphaMask,
  compositeBackground,
  decodeImageFile,
  detectBackgroundMask,
  scalePixelBuffer,
  type BackgroundReplacement,
  type BackgroundStroke,
  type BackgroundStrokePoint,
  type ImageFit,
  type OutputImageFormat,
} from "@/lib/image-background";
import type { PixelBuffer } from "@/lib/pixels";
import { exportBackgroundImage } from "@/lib/pdf/actions";
import { useIntakeStore } from "@/lib/stores/intake-store";
import { useProcessingStore } from "@/lib/stores/processing-store";
import { BaseNameField, PageCountHint } from "./shared";

const IMAGE_ACCEPT = "image/jpeg,image/png,image/webp";

const FORMAT_LABEL: Record<OutputImageFormat, string> = {
  png: "PNG",
  jpg: "JPG",
  webp: "WebP",
};

const FORMAT_SUFFIX: Record<OutputImageFormat, string> = {
  png: ".png",
  jpg: ".jpg",
  webp: ".webp",
};

type ReplacementKind = "transparent" | "color" | "image";
type BrushMode = "remove" | "restore";

const DEFAULT_BRUSH_SIZE = 10;
const EMPTY_STROKES: BackgroundStroke[] = [];

const COLOR_PRESETS = [
  { label: "White", value: "#ffffff" },
  { label: "Ink", value: "#1b1640" },
  { label: "Brand blue", value: "#3d35e0" },
  { label: "Tomato", value: "#ff5a47" },
] as const;

interface DecodedSource {
  file: File;
  image: PixelBuffer;
  preview: PixelBuffer;
}

interface BackgroundSource {
  file: File;
  image: PixelBuffer;
  preview: PixelBuffer;
}

function PreviewCanvas({
  image,
  onStrokeStart,
  onStrokePoint,
}: {
  image: PixelBuffer;
  onStrokeStart?: (point: BackgroundStrokePoint) => void;
  onStrokePoint?: (point: BackgroundStrokePoint) => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const pointerIdRef = useRef<number | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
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

  const pointFromPointer = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return { x: 0, y: 0 };
    return {
      x: Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width)),
      y: Math.min(1, Math.max(0, (event.clientY - rect.top) / rect.height)),
    };
  };

  const finishPointer = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    if (pointerIdRef.current !== event.pointerId) return;
    pointerIdRef.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  };

  return (
    <canvas
      ref={canvasRef}
      width={image.width}
      height={image.height}
      role="img"
      aria-label="Background preview"
      title={
        onStrokeStart
          ? "Drag on the image to remove an area or restore original pixels."
          : undefined
      }
      onPointerDown={(event) => {
        if (!onStrokeStart || event.button !== 0 || pointerIdRef.current !== null) {
          return;
        }
        pointerIdRef.current = event.pointerId;
        event.currentTarget.setPointerCapture(event.pointerId);
        onStrokeStart(pointFromPointer(event));
      }}
      onPointerMove={(event) => {
        if (!onStrokePoint || pointerIdRef.current !== event.pointerId) return;
        onStrokePoint(pointFromPointer(event));
      }}
      onPointerUp={finishPointer}
      onPointerCancel={finishPointer}
      className={cn(
        "h-auto max-h-[220px] w-auto max-w-full rounded-md",
        onStrokeStart && "cursor-crosshair touch-none select-none",
      )}
    />
  );
}

export function BackgroundPanel({ close }: { close?: () => void }) {
  const files = useIntakeStore((state) => state.files);
  const processing = useProcessingStore((state) => state.active);
  const { addFiles } = useFileIntake();
  const activeFile = files.at(-1) ?? null;
  const inputRef = useRef<HTMLInputElement>(null);

  const [dragging, setDragging] = useState(false);
  const [decoded, setDecoded] = useState<DecodedSource | null>(null);
  const [decodeError, setDecodeError] = useState<{
    file: File;
    message: string;
  } | null>(null);

  const [tolerance, setTolerance] = useState(DEFAULT_TOLERANCE);
  const [feather, setFeather] = useState(true);
  const [replacementKind, setReplacementKind] =
    useState<ReplacementKind>("transparent");
  const [color, setColor] = useState("#ffffff");
  const [backgroundImage, setBackgroundImage] =
    useState<BackgroundSource | null>(null);
  const [backgroundBusy, setBackgroundBusy] = useState(false);
  const [backgroundError, setBackgroundError] = useState<string | null>(null);
  const [fit, setFit] = useState<ImageFit>("cover");
  const [opacity, setOpacity] = useState(100);
  const [format, setFormat] = useState<OutputImageFormat>("png");
  const [quality, setQuality] = useState(92);
  const [nameOverride, setNameOverride] = useState<{
    file: File;
    value: string;
  } | null>(null);
  const [exporting, setExporting] = useState(false);
  const [brushMode, setBrushMode] = useState<BrushMode>("remove");
  const [brushSize, setBrushSize] = useState(DEFAULT_BRUSH_SIZE);
  const [strokesState, setStrokesState] = useState<{
    file: File;
    items: BackgroundStroke[];
  } | null>(null);

  useEffect(() => {
    if (!activeFile) return;
    let active = true;
    decodeImageFile(activeFile, MAX_BACKGROUND_IMAGE_SIDE)
      .then((image) => {
        if (!active) return;
        setDecoded({
          file: activeFile,
          image,
          preview: scalePixelBuffer(image, PREVIEW_IMAGE_SIDE),
        });
      })
      .catch((error) => {
        if (!active) return;
        const message = toAppError(error).message;
        setDecodeError({ file: activeFile, message });
        toast.error(message);
      });
    return () => {
      active = false;
    };
  }, [activeFile]);

  const sourceLoaded =
    activeFile !== null && decoded?.file === activeFile ? decoded : null;
  const sourceError =
    activeFile !== null && decodeError?.file === activeFile
      ? decodeError.message
      : null;
  const loadingSource =
    activeFile !== null && !sourceLoaded && !sourceError;

  const activeStrokes =
    activeFile && strokesState?.file === activeFile
      ? strokesState.items
      : EMPTY_STROKES;

  const previewBaseMask = useMemo(() => {
    if (!sourceLoaded) return null;
    return detectBackgroundMask(sourceLoaded.preview, { tolerance });
  }, [sourceLoaded, tolerance]);

  const preview = useMemo(() => {
    if (!sourceLoaded || !previewBaseMask) return null;
    const source = sourceLoaded.preview;
    const mask = previewBaseMask.slice();
    applyBackgroundStrokes(mask, source.width, source.height, activeStrokes);
    const alpha = buildAlphaMask(source, mask, feather);
    let replacement: BackgroundReplacement;
    if (replacementKind === "color") {
      replacement = { kind: "color", color };
    } else if (replacementKind === "image" && backgroundImage) {
      replacement = {
        kind: "image",
        image: backgroundImage.preview,
        fit,
        opacity: opacity / 100,
      };
    } else {
      replacement = { kind: "transparent" };
    }
    return compositeBackground(source, alpha, replacement);
  }, [
    sourceLoaded,
    previewBaseMask,
    activeStrokes,
    feather,
    replacementKind,
    color,
    backgroundImage,
    fit,
    opacity,
  ]);

  const defaultBaseName = activeFile
    ? `${sanitizeFileName(activeFile.name.replace(/\.[^.]+$/, ""))}-background`
    : "image-background";
  const baseName =
    activeFile && nameOverride?.file === activeFile
      ? nameOverride.value
      : defaultBaseName;

  const openPicker = () => inputRef.current?.click();

  const handlePicked = async (picked: File[]) => {
    const images: File[] = [];
    for (const file of picked) {
      try {
        assertImageFile(file);
        images.push(file);
      } catch (error) {
        toast.error(toAppError(error).message);
      }
    }
    if (images.length === 0) return;
    await addFiles(images, { preserveTool: true });
  };

  const handleDrop = (event: DragEvent<HTMLElement>) => {
    event.preventDefault();
    setDragging(false);
    void handlePicked(Array.from(event.dataTransfer.files));
  };

  const handleBackgroundFile = async (file: File | undefined) => {
    if (!file) return;
    setBackgroundBusy(true);
    setBackgroundError(null);
    try {
      assertImageFile(file);
      const image = await decodeImageFile(file, MAX_BACKGROUND_SOURCE_SIDE);
      setBackgroundImage({
        file,
        image,
        preview: scalePixelBuffer(image, PREVIEW_IMAGE_SIDE),
      });
      setReplacementKind("image");
    } catch (error) {
      const message = toAppError(error).message;
      setBackgroundError(message);
      toast.error(message);
    } finally {
      setBackgroundBusy(false);
    }
  };

  const handleStrokeStart = (point: BackgroundStrokePoint) => {
    if (!activeFile) return;
    const stroke: BackgroundStroke = {
      mode: brushMode,
      size: brushSize / 100,
      points: [point],
    };
    setStrokesState((previous) => {
      const items = previous?.file === activeFile ? previous.items : [];
      return { file: activeFile, items: [...items, stroke] };
    });
  };

  const handleStrokePoint = (point: BackgroundStrokePoint) => {
    if (!activeFile) return;
    setStrokesState((previous) => {
      const items = previous?.file === activeFile ? previous.items : [];
      const last = items.at(-1);
      if (!last) return previous;
      const tail = last.points.at(-1);
      if (tail && Math.hypot(point.x - tail.x, point.y - tail.y) < 0.0025) {
        return previous;
      }
      return {
        file: activeFile,
        items: [
          ...items.slice(0, -1),
          { ...last, points: [...last.points, point] },
        ],
      };
    });
  };

  const handleUndoStroke = () => {
    if (!activeFile) return;
    setStrokesState((previous) => {
      if (
        !previous ||
        previous.file !== activeFile ||
        previous.items.length === 0
      ) {
        return previous;
      }
      return { file: activeFile, items: previous.items.slice(0, -1) };
    });
  };

  const handleClearStrokes = () => {
    if (!activeFile) return;
    setStrokesState({ file: activeFile, items: [] });
  };

  const handleExport = async () => {
    if (!sourceLoaded) return;
    setExporting(true);
    let ok = false;
    try {
      const { image } = sourceLoaded;
      const mask = detectBackgroundMask(image, { tolerance });
      applyBackgroundStrokes(mask, image.width, image.height, activeStrokes);
      const alpha = buildAlphaMask(image, mask, feather);
      let replacement: BackgroundReplacement;
      if (replacementKind === "color") {
        replacement = { kind: "color", color };
      } else if (replacementKind === "image" && backgroundImage) {
        replacement = {
          kind: "image",
          image: backgroundImage.image,
          fit,
          opacity: opacity / 100,
        };
      } else {
        replacement = { kind: "transparent" };
      }
      const result = compositeBackground(image, alpha, replacement);
      ok = await exportBackgroundImage({
        image: result,
        format,
        quality: quality / 100,
        baseName: baseName.trim() || defaultBaseName,
      });
    } finally {
      setExporting(false);
    }
    if (ok) close?.();
  };

  const canExport =
    sourceLoaded !== null &&
    preview !== null &&
    !processing &&
    !exporting &&
    !backgroundBusy &&
    !(replacementKind === "image" && !backgroundImage);

  return (
    <div className="flex flex-col gap-6">
      <input
        ref={inputRef}
        type="file"
        accept={IMAGE_ACCEPT}
        className="sr-only"
        aria-label="Source image file"
        tabIndex={-1}
        onChange={(event) => {
          const picked = Array.from(event.target.files ?? []);
          event.target.value = "";
          void handlePicked(picked);
        }}
      />

      <PanelSection title="Source image">
        {activeFile === null ? (
          <button
            type="button"
            onClick={openPicker}
            onDragOver={(event) => {
              event.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={handleDrop}
            aria-label="Choose an image to edit"
            className={cn(
              "flex min-h-[164px] flex-col items-center justify-center gap-2 rounded-xl border border-dashed px-4 py-6 text-center outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring",
              dragging
                ? "border-brand bg-brand-muted/40"
                : "border-border bg-muted/20 hover:border-brand/50 hover:bg-muted/40",
            )}
          >
            <span className="grid size-9 place-items-center rounded-full bg-background text-muted-foreground ring-1 ring-foreground/10">
              <ImageUpIcon className="size-4" aria-hidden="true" />
            </span>
            <span className="text-xs font-medium">Choose an image</span>
            <span className="text-[11px] leading-relaxed text-muted-foreground">
              PNG, JPG, or WebP · drop it here or click to browse
            </span>
          </button>
        ) : (
          <div className="flex flex-col gap-3">
            <div className="flex items-center justify-between gap-2 rounded-lg border bg-muted/30 px-2.5 py-2">
              <div className="min-w-0">
                <p className="truncate text-xs font-medium" title={activeFile.name}>
                  {activeFile.name}
                </p>
                <p className="text-[10px] text-muted-foreground">
                  {sourceLoaded
                    ? `${sourceLoaded.image.width} × ${sourceLoaded.image.height} px`
                    : loadingSource
                      ? "Reading image…"
                      : "Could not read image"}
                  {" · "}
                  {formatBytes(activeFile.size)}
                </p>
              </div>
              <Button
                variant="ghost"
                size="xs"
                onClick={openPicker}
                disabled={loadingSource}
              >
                <RefreshCwIcon aria-hidden="true" />
                Change
              </Button>
            </div>

            <div
              onDragOver={(event) => {
                event.preventDefault();
                setDragging(true);
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={handleDrop}
              className={cn(
                "grid min-h-[180px] place-items-center overflow-hidden rounded-xl border bg-checkerboard p-3 transition-colors",
                dragging && "border-brand ring-2 ring-brand/30",
              )}
            >
              {sourceError ? (
                <div
                  role="alert"
                  className="flex max-w-[240px] flex-col items-center gap-2 text-center"
                >
                  <p className="text-xs text-destructive">{sourceError}</p>
                  <Button variant="outline" size="sm" onClick={openPicker}>
                    Choose another image
                  </Button>
                </div>
              ) : loadingSource ? (
                <div className="flex flex-col items-center gap-2 text-muted-foreground">
                  <Spinner className="size-5" aria-hidden="true" />
                  <span className="text-[11px]">Reading image…</span>
                </div>
              ) : preview ? (
                <PreviewCanvas
                  image={preview}
                  onStrokeStart={handleStrokeStart}
                  onStrokePoint={handleStrokePoint}
                />
              ) : null}
            </div>
          </div>
        )}
      </PanelSection>

      {sourceLoaded ? (
        <>
          <PanelSection
            title="Automatic background removal"
            description="Starts automatically: floods from the frame edge using a color tolerance, like a magic wand on the backdrop."
          >
            <RangeField
              label="Tolerance"
              value={tolerance}
              min={0}
              max={100}
              step={1}
              format={(value) => `${value}%`}
              onValueChange={setTolerance}
            />
            <ToggleField
              label="Soften edges"
              description="Fades subject pixels that touch the background for smoother cutouts."
              checked={feather}
              onCheckedChange={setFeather}
            />
            <InlineNote>
              Works best on solid or near-solid backgrounds. Images that already
              have transparent edges keep their existing cutout.
            </InlineNote>
          </PanelSection>

          <PanelSection
            title="Manual touch-up"
            description="Drag on the preview above to mark extra areas to remove, or switch to restore to bring original pixels back."
          >
            <Segmented
              label="Brush action"
              value={brushMode}
              onChange={setBrushMode}
              options={[
                {
                  value: "remove",
                  label: "Remove area",
                  icon: <EraserIcon className="size-3.5" aria-hidden="true" />,
                },
                {
                  value: "restore",
                  label: "Restore area",
                  icon: (
                    <RotateCcwIcon className="size-3.5" aria-hidden="true" />
                  ),
                },
              ]}
            />
            <RangeField
              label="Brush size"
              value={brushSize}
              min={2}
              max={30}
              step={1}
              format={(value) => `${value}%`}
              onValueChange={setBrushSize}
            />
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] text-muted-foreground">
                {activeStrokes.length === 0
                  ? "No brush edits yet."
                  : `${pluralize(activeStrokes.length, "brush stroke")} applied.`}
              </span>
              <div className="flex items-center gap-1.5">
                <Button
                  variant="outline"
                  size="xs"
                  disabled={activeStrokes.length === 0}
                  onClick={handleUndoStroke}
                >
                  <Undo2Icon aria-hidden="true" />
                  Undo
                </Button>
                <Button
                  variant="ghost"
                  size="xs"
                  disabled={activeStrokes.length === 0}
                  onClick={handleClearStrokes}
                >
                  <Trash2Icon aria-hidden="true" />
                  Clear
                </Button>
              </div>
            </div>
          </PanelSection>

          <PanelSection title="Replace background">
            <Segmented
              label="Background replacement"
              value={replacementKind}
              onChange={setReplacementKind}
              options={[
                { value: "transparent", label: "Transparent" },
                { value: "color", label: "Color" },
                { value: "image", label: "Image" },
              ]}
            />

            {replacementKind === "transparent" ? (
              <InlineNote>
                Transparent exports as PNG or WebP. JPG exports flatten
                transparency onto white.
              </InlineNote>
            ) : null}

            {replacementKind === "color" ? (
              <div className="flex flex-col gap-2.5">
                <ColorField
                  label="Background color"
                  value={color}
                  onChange={setColor}
                />
                <div
                  role="group"
                  aria-label="Background color presets"
                  className="flex flex-wrap items-center gap-1.5"
                >
                  {COLOR_PRESETS.map((preset) => {
                    const active = color.toLowerCase() === preset.value;
                    return (
                      <button
                        key={preset.value}
                        type="button"
                        aria-label={`Use ${preset.label} background`}
                        aria-pressed={active}
                        onClick={() => setColor(preset.value)}
                        className={cn(
                          "size-7 rounded-md outline-none ring-1 ring-foreground/15 transition-shadow focus-visible:ring-2 focus-visible:ring-ring",
                          active &&
                            "ring-2 ring-brand ring-offset-1 ring-offset-background",
                        )}
                        style={{ backgroundColor: preset.value }}
                      />
                    );
                  })}
                </div>
              </div>
            ) : null}

            {replacementKind === "image" ? (
              <div className="flex flex-col gap-3">
                {backgroundImage ? (
                  <div className="flex items-center justify-between gap-2 rounded-lg border bg-muted/30 px-2.5 py-2">
                    <span
                      className="min-w-0 truncate text-xs"
                      title={backgroundImage.file.name}
                    >
                      {backgroundImage.file.name}
                    </span>
                    <div className="flex items-center gap-1">
                      <FilePickButton
                        variant="ghost"
                        size="xs"
                        accept={IMAGE_ACCEPT}
                        onFiles={(picked) =>
                          void handleBackgroundFile(picked[0])
                        }
                      >
                        Change
                      </FilePickButton>
                      <Button
                        variant="ghost"
                        size="icon-xs"
                        aria-label="Remove background image"
                        onClick={() => setBackgroundImage(null)}
                      >
                        <XIcon aria-hidden="true" />
                      </Button>
                    </div>
                  </div>
                ) : (
                  <FilePickButton
                    variant="outline"
                    size="sm"
                    accept={IMAGE_ACCEPT}
                    disabled={backgroundBusy}
                    onFiles={(picked) => void handleBackgroundFile(picked[0])}
                  >
                    <ImagePlusIcon aria-hidden="true" />
                    {backgroundBusy
                      ? "Reading image…"
                      : "Choose background image"}
                  </FilePickButton>
                )}
                {backgroundError ? (
                  <p role="alert" className="text-[11px] text-destructive">
                    {backgroundError}
                  </p>
                ) : null}
                <Segmented
                  label="Background image fit"
                  value={fit}
                  onChange={setFit}
                  options={[
                    { value: "cover", label: "Cover" },
                    { value: "contain", label: "Contain" },
                  ]}
                />
                <RangeField
                  label="Background opacity"
                  value={opacity}
                  min={0}
                  max={100}
                  step={1}
                  format={(value) => `${value}%`}
                  onValueChange={setOpacity}
                />
                {backgroundImage ? null : (
                  <InlineNote>
                    Choose an image to place behind your subject.
                  </InlineNote>
                )}
              </div>
            ) : null}
          </PanelSection>

          <PanelSection title="Export">
            <Segmented
              label="Export format"
              value={format}
              onChange={setFormat}
              options={[
                { value: "png", label: "PNG" },
                { value: "jpg", label: "JPG" },
                { value: "webp", label: "WebP" },
              ]}
            />
            {format !== "png" ? (
              <RangeField
                label="Image quality"
                value={quality}
                min={40}
                max={100}
                step={1}
                format={(value) => `${value}%`}
                onValueChange={setQuality}
              />
            ) : null}
            {format === "jpg" ? (
              <InlineNote>
                JPG cannot store transparency, so transparent areas are filled
                with white.
              </InlineNote>
            ) : null}
            <BaseNameField
              value={baseName}
              onChange={(value) => {
                if (activeFile) setNameOverride({ file: activeFile, value });
              }}
              suffix={FORMAT_SUFFIX[format]}
            />
            <PageCountHint>
              {`${sourceLoaded.image.width} × ${sourceLoaded.image.height} px`}{" "}
              · processed in this tab, nothing uploaded.
            </PageCountHint>
            <Button
              className="w-full"
              disabled={!canExport}
              onClick={() => void handleExport()}
            >
              <DownloadIcon aria-hidden="true" />
              {exporting
                ? "Preparing image…"
                : `Download ${FORMAT_LABEL[format]} image`}
            </Button>
          </PanelSection>
        </>
      ) : null}
    </div>
  );
}
