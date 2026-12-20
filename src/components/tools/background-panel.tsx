"use client";

import { useRef, useState, type DragEvent, type ReactNode } from "react";
import {
  BrushIcon,
  CheckIcon,
  DownloadIcon,
  EraserIcon,
  ImagePlusIcon,
  ImageUpIcon,
  LassoSelectIcon,
  MagnetIcon,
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
import { BackgroundLiveCanvas } from "@/components/tools/background-preview";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import {
  useBackgroundSourceState,
} from "@/hooks/use-background-source";
import { useElementSize } from "@/hooks/use-element-size";
import { useFileIntake } from "@/hooks/use-file-intake";
import { useMediaQuery } from "@/hooks/use-media-query";
import { toAppError } from "@/lib/errors";
import { assertImageFile } from "@/lib/files";
import { formatBytes, pluralize, sanitizeFileName } from "@/lib/format";
import {
  MAX_BACKGROUND_SOURCE_SIDE,
  PREVIEW_IMAGE_SIDE,
  composeBackground,
  createBackgroundReplacement,
  decodeImageFile,
  scalePixelBuffer,
  type BackgroundReplacementKind,
  type OutputImageFormat,
} from "@/lib/image-background";
import { exportBackgroundImage } from "@/lib/pdf/actions";
import {
  useBackgroundStore,
  type BackgroundBrushMode,
  type BackgroundSelectionTool,
} from "@/lib/stores/background-store";
import { useEditorStore } from "@/lib/stores/editor-store";
import { useIntakeStore } from "@/lib/stores/intake-store";
import { useProcessingStore } from "@/lib/stores/processing-store";
import { BaseNameField, PageCountHint } from "./shared";

const IMAGE_ACCEPT = "image/jpeg,image/png,image/webp";
const COMPACT_PREVIEW_MAX_HEIGHT = 240;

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

const COLOR_PRESETS = [
  { label: "White", value: "#ffffff" },
  { label: "Ink", value: "#1b1640" },
  { label: "Brand blue", value: "#3d35e0" },
  { label: "Tomato", value: "#ff5a47" },
] as const;

export function BackgroundPanel({ close }: { close?: () => void }) {
  const files = useIntakeStore((state) => state.files);
  const processing = useProcessingStore((state) => state.active);
  const { addFiles } = useFileIntake();
  const activeFile = files.at(-1) ?? null;
  const {
    source: sourceLoaded,
    error: sourceError,
    loading: loadingSource,
  } = useBackgroundSourceState();
  const background = useBackgroundStore();
  const inputRef = useRef<HTMLInputElement>(null);
  const isDesktop = useMediaQuery("(min-width: 1024px)");
  const inspectorOpen = useEditorStore((state) => state.inspectorOpen);
  const [dragging, setDragging] = useState(false);
  const [previewBoxRef, previewBoxSize] = useElementSize<HTMLDivElement>();

  const showCompactPreview = !isDesktop && inspectorOpen;
  const compactNaturalWidth = sourceLoaded?.preview.width ?? 1;
  const compactNaturalHeight = sourceLoaded?.preview.height ?? 1;
  const compactScale =
    previewBoxSize.width > 0
      ? Math.min(
          previewBoxSize.width / compactNaturalWidth,
          COMPACT_PREVIEW_MAX_HEIGHT / compactNaturalHeight,
        )
      : 0;
  const compactWidth = Math.max(
    1,
    Math.round(compactNaturalWidth * compactScale),
  );
  const compactHeight = Math.max(
    1,
    Math.round(compactNaturalHeight * compactScale),
  );
  const showCompactCanvas =
    showCompactPreview &&
    sourceLoaded !== null &&
    previewBoxSize.width > 0;

  const defaultBaseName = activeFile
    ? `${sanitizeFileName(activeFile.name.replace(/\.[^.]+$/, ""))}-background`
    : "image-background";
  const baseName = background.nameOverride ?? defaultBaseName;

  const pendingCount = background.pendingSelections.length;
  const draftPointCount = background.draftPolygon.length;
  const editCount = background.edits.length;
  const hasPendingSelection = pendingCount > 0 || draftPointCount > 0;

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
    background.setBackgroundBusy(true);
    background.setBackgroundError(null);
    try {
      assertImageFile(file);
      const image = await decodeImageFile(file, MAX_BACKGROUND_SOURCE_SIDE);
      background.setBackgroundImage({
        file,
        image,
        preview: scalePixelBuffer(image, PREVIEW_IMAGE_SIDE),
      });
      background.setReplacementKind("image");
    } catch (error) {
      const message = toAppError(error).message;
      background.setBackgroundError(message);
      toast.error(message);
    } finally {
      background.setBackgroundBusy(false);
    }
  };

  const handleExport = async () => {
    if (!sourceLoaded || pendingCount > 0 || draftPointCount > 0) return;
    const state = useBackgroundStore.getState();
    state.setExporting(true);
    let ok = false;
    try {
      const replacement = createBackgroundReplacement(state.replacementKind, {
        color: state.color,
        image: state.backgroundImage?.image ?? null,
        fit: state.fit,
        opacity: state.opacity / 100,
      });
      const result = composeBackground(sourceLoaded.image, {
        tolerance: state.tolerance,
        feather: state.feather,
        edits: state.edits,
        replacement,
      });
      const fallbackBaseName = `${sanitizeFileName(
        sourceLoaded.file.name.replace(/\.[^.]+$/, ""),
      )}-background`;
      ok = await exportBackgroundImage({
        image: result,
        format: state.format,
        quality: state.quality / 100,
        baseName: (state.nameOverride ?? "").trim() || fallbackBaseName,
      });
    } finally {
      useBackgroundStore.getState().setExporting(false);
    }
    if (ok) close?.();
  };

  const canExport =
    activeFile !== null &&
    sourceLoaded !== null &&
    !processing &&
    !background.exporting &&
    !background.backgroundBusy &&
    pendingCount === 0 &&
    draftPointCount === 0 &&
    !(background.replacementKind === "image" && !background.backgroundImage);

  const selectionToolOptions: readonly {
    value: BackgroundSelectionTool;
    label: string;
    icon: ReactNode;
  }[] = [
    {
      value: "brush",
      label: "Brush",
      icon: <BrushIcon className="size-3.5" aria-hidden="true" />,
    },
    {
      value: "lasso",
      label: "Polygonal lasso",
      icon: <LassoSelectIcon className="size-3.5" aria-hidden="true" />,
    },
    {
      value: "magnetic",
      label: "Magnetic lasso",
      icon: <MagnetIcon className="size-3.5" aria-hidden="true" />,
    },
  ];

  const brushModeOptions: readonly {
    value: BackgroundBrushMode;
    label: string;
    icon: ReactNode;
  }[] = [
    {
      value: "select",
      label: "Select area",
      icon: <BrushIcon className="size-3.5" aria-hidden="true" />,
    },
    {
      value: "deselect",
      label: "Deselect area",
      icon: <EraserIcon className="size-3.5" aria-hidden="true" />,
    },
  ];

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

            {sourceError ? (
              <p
                role="alert"
                className="rounded-lg border border-destructive/30 bg-destructive/5 px-2.5 py-2 text-xs text-destructive"
              >
                {sourceError}
              </p>
            ) : null}

            {showCompactPreview ? (
              <div
                ref={previewBoxRef}
                className="grid min-h-[180px] place-items-center overflow-hidden rounded-xl border bg-checkerboard p-3"
              >
                {showCompactCanvas ? (
                  <BackgroundLiveCanvas
                    variant="compact"
                    frameWidth={compactWidth}
                    frameHeight={compactHeight}
                  />
                ) : loadingSource ? (
                  <div className="flex flex-col items-center gap-2 text-muted-foreground">
                    <Spinner className="size-5" aria-hidden="true" />
                    <span className="text-[11px]">Reading image…</span>
                  </div>
                ) : null}
              </div>
            ) : null}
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
              value={background.tolerance}
              min={0}
              max={100}
              step={1}
              format={(value) => `${value}%`}
              onValueChange={background.setTolerance}
            />
            <ToggleField
              label="Soften edges"
              description="Fades subject pixels that touch the background for smoother cutouts."
              checked={background.feather}
              onCheckedChange={background.setFeather}
            />
            <InlineNote>
              Works best on solid or near-solid backgrounds. Images that already
              have transparent edges keep their existing cutout.
            </InlineNote>
          </PanelSection>

          <PanelSection
            title="Manual selection"
            description="Select areas with the brush, polygonal lasso, or magnetic lasso, then apply them as removal or restore. Nothing changes until you apply."
          >
            <Segmented
              label="Selection tool"
              value={background.selectionTool}
              onChange={background.setSelectionTool}
              options={selectionToolOptions}
            />
            <Segmented
              label="Selection action"
              value={background.brushMode}
              onChange={background.setBrushMode}
              options={brushModeOptions}
            />
            {background.selectionTool === "brush" ? (
              <RangeField
                label="Brush size"
                value={background.brushSize}
                min={2}
                max={30}
                step={1}
                format={(value) => `${value}%`}
                onValueChange={background.setBrushSize}
              />
            ) : (
              <div className="flex flex-col gap-3">
                {background.selectionTool === "magnetic" ? (
                  <>
                    <RangeField
                      label="Snap radius"
                      value={background.magneticRadius}
                      min={2}
                      max={15}
                      step={1}
                      format={(value) => `${value}%`}
                      onValueChange={background.setMagneticRadius}
                    />
                    <RangeField
                      label="Edge sensitivity"
                      value={background.magneticSensitivity}
                      min={10}
                      max={100}
                      step={5}
                      format={(value) => `${value}%`}
                      onValueChange={background.setMagneticSensitivity}
                    />
                    <InlineNote>
                      Clicks snap to the strongest nearby edge inside the snap
                      radius. Raise the sensitivity to catch fainter edges.
                    </InlineNote>
                  </>
                ) : null}
                <ToggleField
                  label="Round corners"
                  description="Smooth lasso corners into rounded curves."
                  checked={background.lassoRoundCorners}
                  onCheckedChange={background.setLassoRoundCorners}
                />
                {background.lassoRoundCorners ? (
                  <RangeField
                    label="Corner radius"
                    value={background.lassoCornerRadius}
                    min={2}
                    max={40}
                    step={1}
                    format={(value) => `${value}%`}
                    onValueChange={background.setLassoCornerRadius}
                  />
                ) : null}
                <p className="text-[11px] leading-relaxed text-muted-foreground">
                  {draftPointCount > 0
                    ? draftPointCount >= 3
                      ? `${pluralize(draftPointCount, "polygon point")} placed. Click the first point, press Enter, or use Finish polygon to close the selection.`
                      : `${pluralize(draftPointCount, "polygon point")} placed. Add ${3 - draftPointCount} more ${3 - draftPointCount === 1 ? "point" : "points"} to form an area.`
                    : background.selectionTool === "magnetic"
                      ? "Click near an edge on the preview; points snap to it automatically."
                      : "Click around an area on the preview to place polygon points."}
                </p>
                <div className="grid grid-cols-2 gap-1.5">
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={draftPointCount < 3}
                    onClick={() => background.closePolygon()}
                  >
                    <CheckIcon aria-hidden="true" />
                    Finish polygon
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={draftPointCount === 0}
                    onClick={background.cancelPolygon}
                  >
                    <XIcon aria-hidden="true" />
                    Cancel polygon
                  </Button>
                </div>
                <InlineNote>
                  Click the first point, double-click, or press Enter to close.
                  Backspace removes the last point; Escape cancels.
                </InlineNote>
              </div>
            )}
            <p className="text-[11px] leading-relaxed text-muted-foreground">
              {pendingCount > 0
                ? `${pluralize(pendingCount, "selection")} ready. Apply below to remove or restore these areas.`
                : editCount > 0
                  ? `${pluralize(editCount, "applied edit")}. Undo removes the last one.`
                  : "No manual edits yet."}
            </p>
            <div className="grid grid-cols-2 gap-1.5">
              <Button
                variant="outline"
                size="sm"
                disabled={pendingCount === 0}
                onClick={() => background.applySelection("remove")}
              >
                <EraserIcon aria-hidden="true" />
                Remove selected
              </Button>
              <Button
                variant="outline"
                size="sm"
                disabled={pendingCount === 0}
                onClick={() => background.applySelection("restore")}
              >
                <RotateCcwIcon aria-hidden="true" />
                Restore selected
              </Button>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <Button
                variant="outline"
                size="xs"
                aria-label="Undo selection edit"
                disabled={
                  pendingCount === 0 && draftPointCount === 0 && editCount === 0
                }
                onClick={background.undo}
              >
                <Undo2Icon aria-hidden="true" />
                Undo
              </Button>
              <Button
                variant="ghost"
                size="xs"
                disabled={pendingCount === 0 && draftPointCount === 0}
                onClick={background.clearPending}
              >
                <Trash2Icon aria-hidden="true" />
                Clear selection
              </Button>
              <Button
                variant="ghost"
                size="xs"
                disabled={editCount === 0}
                onClick={background.clearEdits}
              >
                <Trash2Icon aria-hidden="true" />
                Reset edits
              </Button>
            </div>
            <InlineNote>
              After removing an area, adjust the replacement color or image in
              Replace background below.
            </InlineNote>
          </PanelSection>

          <PanelSection title="Replace background">
            <Segmented
              label="Background replacement"
              value={background.replacementKind}
              onChange={(value: BackgroundReplacementKind) =>
                background.setReplacementKind(value)
              }
              options={[
                { value: "transparent", label: "Transparent" },
                { value: "color", label: "Color" },
                { value: "image", label: "Image" },
              ]}
            />

            {background.replacementKind === "transparent" ? (
              <InlineNote>
                Transparent exports as PNG or WebP. JPG exports flatten
                transparency onto white.
              </InlineNote>
            ) : null}

            {background.replacementKind === "color" ? (
              <div className="flex flex-col gap-2.5">
                <ColorField
                  label="Background color"
                  value={background.color}
                  onChange={background.setColor}
                />
                <div
                  role="group"
                  aria-label="Background color presets"
                  className="flex flex-wrap items-center gap-1.5"
                >
                  {COLOR_PRESETS.map((preset) => {
                    const active =
                      background.color.toLowerCase() === preset.value;
                    return (
                      <button
                        key={preset.value}
                        type="button"
                        aria-label={`Use ${preset.label} background`}
                        aria-pressed={active}
                        onClick={() => background.setColor(preset.value)}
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

            {background.replacementKind === "image" ? (
              <div className="flex flex-col gap-3">
                {background.backgroundImage ? (
                  <div className="flex items-center justify-between gap-2 rounded-lg border bg-muted/30 px-2.5 py-2">
                    <span
                      className="min-w-0 truncate text-xs"
                      title={background.backgroundImage.file.name}
                    >
                      {background.backgroundImage.file.name}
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
                        onClick={() => background.setBackgroundImage(null)}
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
                    disabled={background.backgroundBusy}
                    onFiles={(picked) => void handleBackgroundFile(picked[0])}
                  >
                    <ImagePlusIcon aria-hidden="true" />
                    {background.backgroundBusy
                      ? "Reading image…"
                      : "Choose background image"}
                  </FilePickButton>
                )}
                {background.backgroundError ? (
                  <p role="alert" className="text-[11px] text-destructive">
                    {background.backgroundError}
                  </p>
                ) : null}
                <Segmented
                  label="Background image fit"
                  value={background.fit}
                  onChange={background.setFit}
                  options={[
                    { value: "cover", label: "Cover" },
                    { value: "contain", label: "Contain" },
                  ]}
                />
                <RangeField
                  label="Background opacity"
                  value={background.opacity}
                  min={0}
                  max={100}
                  step={1}
                  format={(value) => `${value}%`}
                  onValueChange={background.setOpacity}
                />
                {background.backgroundImage ? null : (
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
              value={background.format}
              onChange={background.setFormat}
              options={[
                { value: "png", label: "PNG" },
                { value: "jpg", label: "JPG" },
                { value: "webp", label: "WebP" },
              ]}
            />
            {background.format !== "png" ? (
              <RangeField
                label="Image quality"
                value={background.quality}
                min={40}
                max={100}
                step={1}
                format={(value) => `${value}%`}
                onValueChange={background.setQuality}
              />
            ) : null}
            {background.format === "jpg" ? (
              <InlineNote>
                JPG cannot store transparency, so transparent areas are filled
                with white.
              </InlineNote>
            ) : null}
            {hasPendingSelection ? (
              <InlineNote tone="warning">
                Apply or clear the selected area before downloading.
              </InlineNote>
            ) : null}
            <BaseNameField
              value={baseName}
              onChange={(value) => background.setNameOverride(value)}
              suffix={FORMAT_SUFFIX[background.format]}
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
              {background.exporting
                ? "Preparing image…"
                : `Download ${FORMAT_LABEL[background.format]} image`}
            </Button>
          </PanelSection>
        </>
      ) : null}
    </div>
  );
}
