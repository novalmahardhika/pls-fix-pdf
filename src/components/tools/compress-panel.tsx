"use client";

import { useMemo, useState } from "react";
import {
  ImagesIcon,
  Minimize2Icon,
  PlusIcon,
  Trash2Icon,
  XIcon,
} from "lucide-react";

import { FilePickButton } from "@/components/app/file-pick-button";
import { ImageThumb } from "@/components/app/page-thumbnail";
import {
  InlineNote,
  PanelSection,
  RangeField,
  Segmented,
  SelectField,
  ToggleField,
} from "@/components/app/controls";
import { Button } from "@/components/ui/button";
import { NativeSelectOption } from "@/components/ui/native-select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { BaseNameField, PageCountHint } from "./shared";
import { useBaseName } from "@/hooks/use-base-name";
import { useFileIntake } from "@/hooks/use-file-intake";
import { formatBytes, pluralize } from "@/lib/format";
import { compressImages, optimizePdf } from "@/lib/pdf/actions";
import { useDocumentsStore } from "@/lib/stores/documents-store";
import { useIntakeStore } from "@/lib/stores/intake-store";
import { usePreferencesStore } from "@/lib/stores/preferences-store";
import { useProcessingStore } from "@/lib/stores/processing-store";

const IMAGE_ACCEPT = "image/jpeg,image/png,image/webp";

type ImageMaxDimension = "original" | "2560" | "1920" | "1280";

export function CompressPanel({ close }: { close?: () => void }) {
  const [tab, setTab] = useState(() => {
    const documents = useDocumentsStore.getState();
    const intake = useIntakeStore.getState();
    return documents.pages.length === 0 && intake.files.length > 0
      ? "images"
      : "pdf";
  });

  return (
    <Tabs
      value={tab}
      onValueChange={(value) =>
        setTab(String(value) === "images" ? "images" : "pdf")
      }
    >
      <TabsList className="w-full">
        <TabsTrigger value="pdf">PDF</TabsTrigger>
        <TabsTrigger value="images">Images</TabsTrigger>
      </TabsList>
      <TabsContent value="pdf" className="pt-4">
        <PdfCompress close={close} />
      </TabsContent>
      <TabsContent value="images" className="pt-4">
        <ImagesCompress close={close} />
      </TabsContent>
    </Tabs>
  );
}

function PdfCompress({ close }: { close?: () => void }) {
  const pages = useDocumentsStore((state) => state.pages);
  const sources = useDocumentsStore((state) => state.sources);
  const processing = useProcessingStore((state) => state.active);
  const dpi = usePreferencesStore((state) => state.dpi);
  const setDpi = usePreferencesStore((state) => state.setDpi);
  const quality = usePreferencesStore((state) => state.jpegQuality);
  const setQuality = usePreferencesStore((state) => state.setJpegQuality);
  const [mode, setMode] = useState<"optimize" | "rasterize">("optimize");
  const [keepIfLarger, setKeepIfLarger] = useState(true);
  const [baseName, setBaseName] = useBaseName();

  const originalSize = useMemo(
    () => sources.reduce((total, source) => total + source.size, 0),
    [sources],
  );

  return (
    <div className="flex flex-col gap-6">
      <PanelSection title="Compression mode">
        <Segmented
          label="Compression mode"
          value={mode}
          onChange={setMode}
          options={[
            { value: "optimize", label: "Optimize" },
            { value: "rasterize", label: "Rasterize" },
          ]}
        />
        {mode === "optimize" ? (
          <InlineNote>
            Rebuilds the file, strips hidden metadata, and enables object
            streams. Text, links, and form fields stay intact. Savings vary by
            document.
          </InlineNote>
        ) : (
          <InlineNote tone="warning">
            Renders every page to a JPEG image and rebuilds the PDF. Strong
            savings on scanned or image-heavy files, but text stops being
            selectable and links are lost.
          </InlineNote>
        )}
      </PanelSection>

      <PanelSection title="Safety">
        <ToggleField
          label="Keep the original if it is smaller"
          description="If the new PDF is not smaller, export your original bytes unchanged instead. Applies when the source PDF is unedited."
          checked={keepIfLarger}
          onCheckedChange={setKeepIfLarger}
        />
      </PanelSection>

      {mode === "rasterize" ? (
        <PanelSection title="Raster settings">
          <RangeField
            label="Resolution"
            value={dpi}
            min={72}
            max={300}
            step={6}
            format={(value) => `${value} DPI`}
            onValueChange={setDpi}
          />
          <RangeField
            label="JPEG quality"
            value={quality}
            min={0.4}
            max={1}
            step={0.02}
            format={(value) => `${Math.round(value * 100)}%`}
            onValueChange={setQuality}
          />
          <PageCountHint>
            Lower DPI and quality shrink files more, at the cost of clarity.
            150 DPI is a good screen/document balance.
          </PageCountHint>
        </PanelSection>
      ) : null}

      <PanelSection title="Output">
        <div className="flex items-center justify-between rounded-lg border bg-muted/30 px-3 py-2 text-xs">
          <span className="text-muted-foreground">Current size</span>
          <span className="font-mono font-medium tabular-nums">
            {formatBytes(originalSize)}
          </span>
        </div>
        <PageCountHint>
          {pluralize(pages.length, "page")} will be written to a new PDF. Your
          originals are never modified.
        </PageCountHint>
        <BaseNameField value={baseName} onChange={setBaseName} />
        <Button
          className="w-full"
          disabled={pages.length === 0 || processing}
          onClick={() => {
            close?.();
            void optimizePdf({
              mode,
              dpi,
              quality,
              keepIfLarger,
              baseName: baseName.trim() || undefined,
            });
          }}
        >
          <Minimize2Icon aria-hidden="true" />
          {mode === "optimize" ? "Optimize PDF" : "Compress PDF"}
        </Button>
      </PanelSection>
    </div>
  );
}

function ImagesCompress({ close }: { close?: () => void }) {
  const files = useIntakeStore((state) => state.files);
  const removeAt = useIntakeStore((state) => state.removeAt);
  const clear = useIntakeStore((state) => state.clearFiles);
  const { addFiles } = useFileIntake();
  const processing = useProcessingStore((state) => state.active);
  const quality = usePreferencesStore((state) => state.jpegQuality);
  const setQuality = usePreferencesStore((state) => state.setJpegQuality);
  const [maxDimension, setMaxDimension] =
    useState<ImageMaxDimension>("original");
  const [keepIfLarger, setKeepIfLarger] = useState(true);
  const [mode, setMode] = useState<"zip" | "separate">("zip");

  const totalSize = useMemo(
    () => files.reduce((total, file) => total + file.size, 0),
    [files],
  );

  const onPicked = (picked: File[]) => {
    void addFiles(picked, { preserveTool: true });
  };

  return (
    <div className="flex flex-col gap-6">
      <PanelSection
        title="Image queue"
        description="Compress JPG, PNG, or WebP images into lighter JPG files."
      >
        {files.length === 0 ? (
          <div className="flex flex-col items-center gap-3 rounded-lg border border-dashed p-5 text-center">
            <span className="grid size-9 place-items-center rounded-full bg-brand-muted text-brand">
              <ImagesIcon className="size-4" aria-hidden="true" />
            </span>
            <p className="text-xs text-muted-foreground">
              Add JPG, PNG, or WebP images to compress.
            </p>
            <FilePickButton
              variant="outline"
              size="sm"
              accept={IMAGE_ACCEPT}
              multiple
              onFiles={onPicked}
            >
              <PlusIcon aria-hidden="true" />
              Choose images
            </FilePickButton>
          </div>
        ) : (
          <>
            <div className="grid grid-cols-3 gap-2">
              {files.map((file, index) => (
                <div
                  key={`${file.name}-${file.lastModified}-${index}`}
                  className="group relative aspect-square overflow-hidden rounded-lg border bg-muted"
                >
                  <ImageThumb file={file} />
                  <button
                    type="button"
                    aria-label={`Remove ${file.name}`}
                    onClick={() => removeAt(index)}
                    className="absolute top-1 right-1 grid size-5 place-items-center rounded-full bg-background/90 text-muted-foreground shadow-sm transition-colors outline-none hover:text-destructive focus-visible:ring-3 focus-visible:ring-ring/50"
                  >
                    <XIcon className="size-3" aria-hidden="true" />
                  </button>
                  <span className="absolute inset-x-0 bottom-0 truncate bg-gradient-to-t from-black/60 to-transparent px-1.5 pt-4 pb-1 text-[9px] text-white">
                    {formatBytes(file.size)}
                  </span>
                </div>
              ))}
              <FilePickButton
                variant="outline"
                accept={IMAGE_ACCEPT}
                multiple
                onFiles={onPicked}
                className="aspect-square h-auto w-full flex-col gap-1 rounded-lg border-dashed text-[10px]"
              >
                <PlusIcon className="size-4" aria-hidden="true" />
                Add
              </FilePickButton>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-[11px] text-muted-foreground">
              <span>
                {pluralize(files.length, "image")} · {formatBytes(totalSize)}
              </span>
              <Button variant="ghost" size="xs" onClick={clear}>
                <Trash2Icon aria-hidden="true" />
                Clear
              </Button>
            </div>
          </>
        )}
      </PanelSection>

      <PanelSection title="Compression settings">
        <RangeField
          label="JPEG quality"
          value={quality}
          min={0.4}
          max={1}
          step={0.02}
          format={(value) => `${Math.round(value * 100)}%`}
          onValueChange={setQuality}
        />
        <SelectField
          label="Max dimension"
          value={maxDimension}
          onChange={(value) =>
            setMaxDimension(
              value === "2560" || value === "1920" || value === "1280"
                ? value
                : "original",
            )
          }
        >
          <NativeSelectOption value="original">
            Keep original dimensions
          </NativeSelectOption>
          <NativeSelectOption value="2560">Up to 2560 px</NativeSelectOption>
          <NativeSelectOption value="1920">Up to 1920 px</NativeSelectOption>
          <NativeSelectOption value="1280">Up to 1280 px</NativeSelectOption>
        </SelectField>
        <ToggleField
          label="Keep the original if it is smaller"
          description="For JPG/JPEG files, keep the original bytes when re-encoding would not reduce the size."
          checked={keepIfLarger}
          onCheckedChange={setKeepIfLarger}
        />
        <InlineNote>
          PNG and WebP images are flattened onto a white background and saved
          as JPG.
        </InlineNote>
      </PanelSection>

      <PanelSection title="Download">
        <Segmented
          label="Download packaging"
          value={mode}
          onChange={setMode}
          options={[
            { value: "zip", label: "Zip bundle" },
            { value: "separate", label: "Separate" },
          ]}
        />
        <PageCountHint>
          {files.length > 0
            ? `${pluralize(files.length, "image")} will be re-encoded locally. Your originals are never modified.`
            : "Add images to continue."}
        </PageCountHint>
        <Button
          className="w-full"
          disabled={files.length === 0 || processing}
          onClick={async () => {
            const ok = await compressImages({
              quality,
              maxDimension:
                maxDimension === "original" ? null : Number(maxDimension),
              keepIfLarger,
              mode,
            });
            if (ok) close?.();
          }}
        >
          <Minimize2Icon aria-hidden="true" />
          {files.length > 0
            ? `Compress ${pluralize(files.length, "image")}`
            : "Compress images"}
        </Button>
      </PanelSection>
    </div>
  );
}
