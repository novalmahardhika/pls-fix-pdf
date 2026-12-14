"use client";

import { useMemo, useState } from "react";
import { ImagePlusIcon, StampIcon, XIcon } from "lucide-react";

import { Button } from "@/components/ui/button";
import { FilePickButton } from "@/components/app/file-pick-button";
import { Input } from "@/components/ui/input";
import {
  AnchorPicker,
  ColorField,
  FieldLabel,
  InlineNote,
  PanelSection,
  RangeField,
  Segmented,
  ToggleField,
} from "@/components/app/controls";
import { BaseNameField } from "./shared";
import { useBaseName } from "@/hooks/use-base-name";
import type { PageAnchor } from "@/lib/pdf/anchors";
import { watermarkPdf } from "@/lib/pdf/actions";
import { parsePageSelection } from "@/lib/pdf/ranges";
import { useDocumentsStore } from "@/lib/stores/documents-store";
import { usePreferencesStore } from "@/lib/stores/preferences-store";
import { useProcessingStore } from "@/lib/stores/processing-store";

export function WatermarkPanel({ close }: { close?: () => void }) {
  const pages = useDocumentsStore((state) => state.pages);
  const processing = useProcessingStore((state) => state.active);
  const savedColor = usePreferencesStore((state) => state.watermarkColor);
  const setSavedColor = usePreferencesStore((state) => state.setWatermarkColor);
  const [baseName, setBaseName] = useBaseName();
  const [kind, setKind] = useState<"text" | "image">("text");
  const [text, setText] = useState("CONFIDENTIAL");
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [fontSize, setFontSize] = useState(54);
  const [opacity, setOpacity] = useState(20);
  const [rotation, setRotation] = useState(-30);
  const [anchor, setAnchor] = useState<PageAnchor>("middle-center");
  const [margin, setMargin] = useState(36);
  const [scale, setScale] = useState(0.4);
  const [tile, setTile] = useState(false);
  const [tileGap, setTileGap] = useState(80);
  const [range, setRange] = useState("");

  const selection = useMemo(() => {
    try {
      return {
        pages: parsePageSelection(range, pages.length),
        error: "",
      };
    } catch (error) {
      return {
        pages: [] as number[],
        error: error instanceof Error ? error.message : "Invalid page range.",
      };
    }
  }, [range, pages.length]);

  const targetCount =
    selection.pages.length > 0 ? selection.pages.length : pages.length;
  const canApply =
    pages.length > 0 &&
    !selection.error &&
    !processing &&
    (kind === "text" ? text.trim().length > 0 : Boolean(imageFile));

  return (
    <div className="flex flex-col gap-6">
      <PanelSection title="Watermark type">
        <Segmented
          label="Watermark type"
          value={kind}
          onChange={setKind}
          options={[
            { value: "text", label: "Text" },
            { value: "image", label: "Image" },
          ]}
        />
        {kind === "text" ? (
          <div className="flex flex-col gap-1.5">
            <FieldLabel htmlFor="watermark-text">Text</FieldLabel>
            <Input
              id="watermark-text"
              value={text}
              onChange={(event) => setText(event.target.value)}
              maxLength={120}
              placeholder="CONFIDENTIAL"
              className="h-8"
            />
          </div>
        ) : (
          <div className="flex flex-col gap-2">
            {imageFile ? (
              <div className="flex items-center justify-between gap-2 rounded-lg border bg-muted/30 px-2.5 py-2">
                <span className="truncate text-xs">{imageFile.name}</span>
                <Button
                  variant="ghost"
                  size="icon-xs"
                  aria-label="Remove watermark image"
                  onClick={() => setImageFile(null)}
                >
                  <XIcon aria-hidden="true" />
                </Button>
              </div>
            ) : (
              <FilePickButton
                variant="outline"
                size="sm"
                accept="image/png,image/jpeg,image/webp"
                onFiles={(files) => setImageFile(files[0] ?? null)}
              >
                <ImagePlusIcon aria-hidden="true" />
                Choose image
              </FilePickButton>
            )}
            <RangeField
              label="Width"
              value={scale}
              min={0.1}
              max={1}
              step={0.05}
              format={(value) => `${Math.round(value * 100)}% of page`}
              onValueChange={setScale}
            />
          </div>
        )}
      </PanelSection>

      <PanelSection title="Appearance">
        {kind === "text" ? (
          <RangeField
            label="Font size"
            value={fontSize}
            min={10}
            max={160}
            step={2}
            format={(value) => `${value} pt`}
            onValueChange={setFontSize}
          />
        ) : null}
        {kind === "text" ? (
          <ColorField
            label="Text color"
            value={savedColor}
            onChange={setSavedColor}
          />
        ) : null}
        <RangeField
          label="Opacity"
          value={opacity}
          min={5}
          max={100}
          step={1}
          format={(value) => `${value}%`}
          onValueChange={setOpacity}
        />
        <RangeField
          label="Rotation"
          value={rotation}
          min={-90}
          max={90}
          step={5}
          format={(value) => `${value}°`}
          onValueChange={setRotation}
        />
        <ToggleField
          label="Tile across page"
          description="Repeat the watermark in a grid. Position is ignored."
          checked={tile}
          onCheckedChange={setTile}
        />
        {tile ? (
          <RangeField
            label="Tile spacing"
            value={tileGap}
            min={20}
            max={240}
            step={4}
            format={(value) => `${value} pt`}
            onValueChange={setTileGap}
          />
        ) : (
          <div className="flex items-end justify-between gap-3">
            <AnchorPicker value={anchor} onChange={setAnchor} />
            <div className="flex flex-1 flex-col gap-2">
              <RangeField
                label="Edge margin"
                value={margin}
                min={0}
                max={160}
                step={4}
                format={(value) => `${value} pt`}
                onValueChange={setMargin}
              />
            </div>
          </div>
        )}
      </PanelSection>

      <PanelSection title="Pages">
        <div className="flex flex-col gap-1.5">
          <FieldLabel htmlFor="watermark-range" hint={`${targetCount} pages`}>
            Target pages
          </FieldLabel>
          <Input
            id="watermark-range"
            value={range}
            onChange={(event) => setRange(event.target.value)}
            placeholder="All pages — e.g. 1-3, 7"
            className="h-8 font-mono text-xs"
            spellCheck={false}
            aria-invalid={Boolean(selection.error)}
          />
          {selection.error ? (
            <p className="text-[11px] text-destructive" role="alert">
              {selection.error}
            </p>
          ) : (
            <p className="text-[11px] text-muted-foreground">
              Leave blank to stamp every page.
            </p>
          )}
        </div>
      </PanelSection>

      <PanelSection title="Output">
        <BaseNameField value={baseName} onChange={setBaseName} />
        <Button
          className="w-full"
          disabled={!canApply}
          onClick={() => {
            close?.();
            void watermarkPdf({
              kind,
              text,
              imageFile,
              fontSize,
              color: savedColor,
              opacity: opacity / 100,
              rotation,
              anchor,
              margin,
              scale,
              tile,
              tileGap,
              rangeInput: range,
              baseName: baseName.trim() || undefined,
            });
          }}
        >
          <StampIcon aria-hidden="true" />
          Apply watermark
        </Button>
        <InlineNote>
          Adds a new layer on top of existing content. Original text stays
          underneath and selectable.
        </InlineNote>
      </PanelSection>
    </div>
  );
}
