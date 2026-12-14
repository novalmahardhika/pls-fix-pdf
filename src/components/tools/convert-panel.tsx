"use client";

import { useMemo, useState } from "react";
import {
  FileImageIcon,
  ImagesIcon,
  PlusIcon,
  Trash2Icon,
  XIcon,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import { FilePickButton } from "@/components/app/file-pick-button";
import { ImageThumb } from "@/components/app/page-thumbnail";
import {
  InlineNote,
  PanelSection,
  RangeField,
  Segmented,
  SelectField,
} from "@/components/app/controls";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { BaseNameField, PageCountHint } from "./shared";
import { useBaseName } from "@/hooks/use-base-name";
import { useFileIntake } from "@/hooks/use-file-intake";
import { formatBytes, pluralize, sanitizeFileName } from "@/lib/format";
import { convertPdfToImages, imagesToPdf } from "@/lib/pdf/actions";
import { useDocumentsStore } from "@/lib/stores/documents-store";
import { useEditorStore } from "@/lib/stores/editor-store";
import { useIntakeStore } from "@/lib/stores/intake-store";
import { usePreferencesStore } from "@/lib/stores/preferences-store";
import { useProcessingStore } from "@/lib/stores/processing-store";
import { NativeSelectOption } from "@/components/ui/native-select";

const IMAGE_ACCEPT = "image/jpeg,image/png,image/webp";

export function ConvertPanel({ close }: { close?: () => void }) {
  const [tab, setTab] = useState(() => {
    const documents = useDocumentsStore.getState();
    const intake = useIntakeStore.getState();
    return documents.pages.length === 0 && intake.files.length > 0
      ? "to-pdf"
      : "to-images";
  });

  return (
    <Tabs value={tab} onValueChange={(value) => setTab(String(value))}>
      <TabsList className="w-full">
        <TabsTrigger value="to-images">
          <FileImageIcon aria-hidden="true" />
          PDF → images
        </TabsTrigger>
        <TabsTrigger value="to-pdf">
          <ImagesIcon aria-hidden="true" />
          Images → PDF
        </TabsTrigger>
      </TabsList>
      <TabsContent value="to-images" className="pt-4">
        <PdfToImages close={close} />
      </TabsContent>
      <TabsContent value="to-pdf" className="pt-4">
        <ImagesToPdf close={close} />
      </TabsContent>
    </Tabs>
  );
}

function PdfToImages({ close }: { close?: () => void }) {
  const pages = useDocumentsStore((state) => state.pages);
  const selectedPageIds = useEditorStore((state) => state.selectedPageIds);
  const processing = useProcessingStore((state) => state.active);
  const dpi = usePreferencesStore((state) => state.dpi);
  const setDpi = usePreferencesStore((state) => state.setDpi);
  const quality = usePreferencesStore((state) => state.jpegQuality);
  const setQuality = usePreferencesStore((state) => state.setJpegQuality);
  const [format, setFormat] = useState<"jpg" | "png">("jpg");
  const [scope, setScope] = useState<"all" | "selected">("all");
  const [pack, setPack] = useState<"zip" | "separate">("zip");
  const [baseName, setBaseName] = useBaseName();

  const targetIds =
    scope === "selected" ? selectedPageIds : pages.map((page) => page.id);
  const targetCount = targetIds.length;
  const canRun =
    targetCount > 0 && !(scope === "selected" && selectedPageIds.length === 0);

  return (
    <div className="flex flex-col gap-6">
      <PanelSection title="Image format">
        <Segmented
          label="Image format"
          value={format}
          onChange={setFormat}
          options={[
            { value: "jpg", label: "JPG" },
            { value: "png", label: "PNG" },
          ]}
        />
        <RangeField
          label="Resolution"
          value={dpi}
          min={72}
          max={300}
          step={6}
          format={(value) => `${value} DPI`}
          onValueChange={setDpi}
        />
        {format === "jpg" ? (
          <RangeField
            label="JPEG quality"
            value={quality}
            min={0.4}
            max={1}
            step={0.02}
            format={(value) => `${Math.round(value * 100)}%`}
            onValueChange={setQuality}
          />
        ) : null}
      </PanelSection>

      <PanelSection title="Pages">
        <Segmented
          label="Page scope"
          value={scope}
          onChange={setScope}
          options={[
            { value: "all", label: "All pages" },
            { value: "selected", label: "Selected" },
          ]}
        />
        <PageCountHint>
          {scope === "selected"
            ? selectedPageIds.length > 0
              ? `${pluralize(selectedPageIds.length, "selected page")} will be rendered.`
              : "Select pages in the grid first, or switch to all pages."
            : `All ${pluralize(pages.length, "page")} will be rendered.`}
        </PageCountHint>
        <Segmented
          label="Download packaging"
          value={pack}
          onChange={setPack}
          options={[
            { value: "zip", label: "Zip bundle" },
            { value: "separate", label: "Separate" },
          ]}
        />
      </PanelSection>

      <PanelSection title="Output">
        <BaseNameField value={baseName} onChange={setBaseName} />
        <Button
          className="w-full"
          disabled={!canRun || processing}
          onClick={() => {
            close?.();
            void convertPdfToImages({
              dpi,
              quality,
              format,
              mode: pack,
              pageIds: scope === "selected" ? selectedPageIds : undefined,
              baseName: baseName.trim() || undefined,
            });
          }}
        >
          <FileImageIcon aria-hidden="true" />
          Export {pluralize(targetCount, "image")}
        </Button>
      </PanelSection>
    </div>
  );
}

function ImagesToPdf({ close }: { close?: () => void }) {
  const files = useIntakeStore((state) => state.files);
  const removeAt = useIntakeStore((state) => state.removeAt);
  const clear = useIntakeStore((state) => state.clearFiles);
  const { addFiles: intake } = useFileIntake();
  const processing = useProcessingStore((state) => state.active);
  const pageSize = usePreferencesStore((state) => state.pageSize);
  const setPageSize = usePreferencesStore((state) => state.setPageSize);
  const margin = usePreferencesStore((state) => state.margin);
  const setMargin = usePreferencesStore((state) => state.setMargin);
  const [orientation, setOrientation] = useState<
    "auto" | "portrait" | "landscape"
  >("auto");
  const firstName = files[0]?.name;
  const defaultBaseName = firstName ? sanitizeFileName(firstName) : "images";
  const [customName, setCustomName] = useState<string | null>(null);
  const baseName = customName ?? defaultBaseName;

  const totalSize = useMemo(
    () => files.reduce((total, file) => total + file.size, 0),
    [files],
  );

  return (
    <div className="flex flex-col gap-6">
      <PanelSection
        title="Image queue"
        description="Images are added in order. The first image becomes the opening page."
      >
        {files.length === 0 ? (
          <div className="flex flex-col items-center gap-3 rounded-lg border border-dashed p-5 text-center">
            <span className="grid size-9 place-items-center rounded-full bg-brand-muted text-brand">
              <ImagesIcon className="size-4" aria-hidden="true" />
            </span>
            <p className="text-xs text-muted-foreground">
              Add JPG, PNG, or WebP images to build a PDF.
            </p>
            <FilePickButton
              variant="outline"
              size="sm"
              accept={IMAGE_ACCEPT}
              multiple
              onFiles={intake}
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
                    className="absolute top-1 right-1 grid size-5 place-items-center rounded-full bg-background/90 text-muted-foreground shadow-sm transition-colors hover:text-destructive"
                  >
                    <XIcon className="size-3" aria-hidden="true" />
                  </button>
                  <span className="absolute inset-x-0 bottom-0 truncate bg-gradient-to-t from-black/60 to-transparent px-1.5 pt-4 pb-1 text-[9px] text-white">
                    {index + 1}
                  </span>
                </div>
              ))}
              <FilePickButton
                variant="outline"
                accept={IMAGE_ACCEPT}
                multiple
                onFiles={intake}
                className="aspect-square h-auto w-full flex-col gap-1 rounded-lg border-dashed text-[10px]"
              >
                <PlusIcon className="size-4" aria-hidden="true" />
                Add
              </FilePickButton>
            </div>
            <div className="flex items-center justify-between text-[11px] text-muted-foreground">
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

      <PanelSection title="Page layout">
        <SelectField
          label="Page size"
          value={pageSize}
          onChange={(value) =>
            setPageSize(value as "fit" | "a4" | "letter")
          }
        >
          <NativeSelectOption value="fit">Fit image (Letter-ish)</NativeSelectOption>
          <NativeSelectOption value="a4">A4 · 210 × 297 mm</NativeSelectOption>
          <NativeSelectOption value="letter">US Letter · 8.5 × 11 in</NativeSelectOption>
        </SelectField>
        <SelectField
          label="Orientation"
          value={orientation}
          onChange={(value) =>
            setOrientation(value as "auto" | "portrait" | "landscape")
          }
        >
          <NativeSelectOption value="auto">Auto from image</NativeSelectOption>
          <NativeSelectOption value="portrait">Portrait</NativeSelectOption>
          <NativeSelectOption value="landscape">Landscape</NativeSelectOption>
        </SelectField>
        <RangeField
          label="Page margin"
          value={margin}
          min={0}
          max={72}
          step={2}
          format={(value) => `${Math.round((value / 72) * 25.4)} mm`}
          onValueChange={setMargin}
        />
        <InlineNote>
          WebP images are converted in your browser before being placed.
        </InlineNote>
      </PanelSection>

      <PanelSection title="Output">
        <BaseNameField value={baseName} onChange={setCustomName} />
        <Button
          className="w-full"
          disabled={files.length === 0 || processing}
          onClick={async () => {
            const ok = await imagesToPdf({
              files,
              pageSize,
              orientation,
              margin,
              baseName: baseName.trim() || undefined,
            });
            if (ok) {
              clear();
              close?.();
            }
          }}
        >
          <ImagesIcon aria-hidden="true" />
          Create PDF from {pluralize(files.length, "image")}
        </Button>
        <PageCountHint>
          {files.length > 0 ? `${intakeSizeHint(files.length, totalSize)}` : "Add images to continue."}
        </PageCountHint>
      </PanelSection>
    </div>
  );
}

function intakeSizeHint(count: number, bytes: number): string {
  return `${pluralize(count, "page")} will be created · ${formatBytes(bytes)} of source images`;
}
