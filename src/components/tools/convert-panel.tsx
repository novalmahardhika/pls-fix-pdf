"use client";

import { useMemo, useState } from "react";
import {
  FileImageIcon,
  FileTextIcon,
  FileUpIcon,
  ImagesIcon,
  PlusIcon,
  PresentationIcon,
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
import {
  convertPdfToImages,
  convertPdfToPptx,
  convertPdfToWord,
  imagesToPdf,
  pptxToPdf,
  wordToPdf,
} from "@/lib/pdf/actions";
import { useDocumentsStore } from "@/lib/stores/documents-store";
import { useEditorStore } from "@/lib/stores/editor-store";
import { useIntakeStore } from "@/lib/stores/intake-store";
import { usePreferencesStore } from "@/lib/stores/preferences-store";
import { useProcessingStore } from "@/lib/stores/processing-store";
import { NativeSelectOption } from "@/components/ui/native-select";

const IMAGE_ACCEPT = "image/jpeg,image/png,image/webp";
const DOCX_ACCEPT =
  ".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document";
const PPTX_ACCEPT =
  ".pptx,application/vnd.openxmlformats-officedocument.presentationml.presentation";
const convertTabClass =
  "group/tab h-8 min-h-0 flex-row gap-1.5 rounded-xl border-0 bg-muted/45 px-2 text-[11px] font-medium leading-none whitespace-nowrap text-muted-foreground transition-colors hover:bg-muted/70 hover:text-foreground hover:data-active:bg-card data-active:bg-card data-active:text-foreground data-active:shadow-sm data-active:ring-1 data-active:ring-border/70 dark:bg-muted/35 dark:hover:bg-muted/50 dark:data-active:bg-card";
const convertTabIconClass =
  "size-3.5 text-muted-foreground transition-colors group-data-active/tab:text-brand";

export function ConvertPanel({ close }: { close?: () => void }) {
  const [tab, setTab] = useState(() => {
    const documents = useDocumentsStore.getState();
    const intake = useIntakeStore.getState();
    if (intake.wordFiles.length > 0) return "from-word";
    if (intake.pptxFiles.length > 0) return "from-pptx";
    return documents.pages.length === 0 && intake.files.length > 0
      ? "to-pdf"
      : "to-images";
  });

  return (
    <Tabs value={tab} onValueChange={(value) => setTab(String(value))}>
      <TabsList className="grid h-auto min-h-0 w-full grid-cols-2 gap-2 rounded-none bg-transparent p-0 group-data-horizontal/tabs:h-auto">
        <TabsTrigger value="to-images" className={convertTabClass}>
          <FileImageIcon className={convertTabIconClass} aria-hidden="true" />
          PDF → images
        </TabsTrigger>
        <TabsTrigger value="to-pdf" className={convertTabClass}>
          <ImagesIcon className={convertTabIconClass} aria-hidden="true" />
          Images → PDF
        </TabsTrigger>
        <TabsTrigger value="to-word" className={convertTabClass}>
          <FileTextIcon className={convertTabIconClass} aria-hidden="true" />
          PDF → Word
        </TabsTrigger>
        <TabsTrigger value="from-word" className={convertTabClass}>
          <FileUpIcon className={convertTabIconClass} aria-hidden="true" />
          Word → PDF
        </TabsTrigger>
        <TabsTrigger
          value="to-pptx"
          className={convertTabClass}
          aria-label="PDF to PowerPoint"
        >
          <PresentationIcon className={convertTabIconClass} aria-hidden="true" />
          PDF → PPT
        </TabsTrigger>
        <TabsTrigger
          value="from-pptx"
          className={convertTabClass}
          aria-label="PowerPoint to PDF"
        >
          <FileUpIcon className={convertTabIconClass} aria-hidden="true" />
          PPT → PDF
        </TabsTrigger>
      </TabsList>
      <TabsContent value="to-images" className="pt-4">
        <PdfToImages close={close} />
      </TabsContent>
      <TabsContent value="to-pdf" className="pt-4">
        <ImagesToPdf close={close} />
      </TabsContent>
      <TabsContent value="to-word" className="pt-4">
        <PdfToWord close={close} />
      </TabsContent>
      <TabsContent value="from-word" className="pt-4">
        <WordToPdf close={close} />
      </TabsContent>
      <TabsContent value="to-pptx" className="pt-4">
        <PdfToPptx close={close} />
      </TabsContent>
      <TabsContent value="from-pptx" className="pt-4">
        <PptxToPdf close={close} />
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
                    className="absolute top-1 right-1 grid size-5 place-items-center rounded-full bg-background/90 text-muted-foreground shadow-sm transition-colors outline-none hover:text-destructive focus-visible:ring-3 focus-visible:ring-ring/50"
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

function PdfToWord({ close }: { close?: () => void }) {
  const pages = useDocumentsStore((state) => state.pages);
  const processing = useProcessingStore((state) => state.active);
  const [baseName, setBaseName] = useBaseName();

  return (
    <div className="flex flex-col gap-6">
      <PanelSection
        title="Word document"
        description="Extract selectable text from the PDF pages in their current order."
      >
        <InlineNote tone="warning">
          Text-based export with simplified layout. Columns, images, and exact
          positioning are not preserved. Scanned pages need OCR, which is not
          supported.
        </InlineNote>
        <PageCountHint>
          {pages.length > 0
            ? `${pluralize(pages.length, "page")} will be exported to a .docx file.`
            : "Add a PDF to convert."}
        </PageCountHint>
      </PanelSection>

      <PanelSection title="Output">
        <BaseNameField value={baseName} onChange={setBaseName} suffix=".docx" />
        <Button
          className="w-full"
          disabled={pages.length === 0 || processing}
          onClick={() => {
            close?.();
            void convertPdfToWord({ baseName: baseName.trim() || undefined });
          }}
        >
          <FileTextIcon aria-hidden="true" />
          Export Word (.docx)
        </Button>
      </PanelSection>
    </div>
  );
}

function WordToPdf({ close }: { close?: () => void }) {
  const files = useIntakeStore((state) => state.wordFiles);
  const removeWordAt = useIntakeStore((state) => state.removeWordAt);
  const clearWordFiles = useIntakeStore((state) => state.clearWordFiles);
  const { addFiles } = useFileIntake();
  const processing = useProcessingStore((state) => state.active);
  const [pageSize, setPageSize] = useState<"a4" | "letter">("a4");
  const [margin, setMargin] = useState(48);

  const totalSize = useMemo(
    () => files.reduce((total, file) => total + file.size, 0),
    [files],
  );
  const onPicked = (picked: File[]) => {
    void addFiles(picked);
  };

  return (
    <div className="flex flex-col gap-6">
      <PanelSection
        title="Word queue"
        description="Each .docx file becomes its own PDF. Multiple files are bundled in a zip."
      >
        {files.length === 0 ? (
          <div className="flex flex-col items-center gap-3 rounded-lg border border-dashed p-5 text-center">
            <span className="grid size-9 place-items-center rounded-full bg-brand-muted text-brand">
              <FileTextIcon className="size-4" aria-hidden="true" />
            </span>
            <p className="text-xs text-muted-foreground">
              Add .docx documents to convert to PDF.
            </p>
            <FilePickButton
              variant="outline"
              size="sm"
              accept={DOCX_ACCEPT}
              multiple
              onFiles={onPicked}
            >
              <PlusIcon aria-hidden="true" />
              Choose Word files
            </FilePickButton>
          </div>
        ) : (
          <>
            <ul className="flex flex-col gap-2">
              {files.map((file, index) => (
                <li
                  key={`${file.name}-${file.lastModified}-${index}`}
                  className="flex items-center gap-2 rounded-lg border bg-muted/30 px-2.5 py-2"
                >
                  <FileTextIcon
                    className="size-4 shrink-0 text-brand"
                    aria-hidden="true"
                  />
                  <div className="flex min-w-0 flex-1 flex-col">
                    <span className="truncate text-xs font-medium">
                      {file.name}
                    </span>
                    <span className="text-[10px] text-muted-foreground">
                      {formatBytes(file.size)}
                    </span>
                  </div>
                  <button
                    type="button"
                    aria-label={`Remove ${file.name}`}
                    onClick={() => removeWordAt(index)}
                    className="grid size-6 shrink-0 place-items-center rounded-md text-muted-foreground transition-colors outline-none hover:bg-muted hover:text-destructive focus-visible:ring-3 focus-visible:ring-ring/50"
                  >
                    <XIcon className="size-3.5" aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>
            <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-[11px] text-muted-foreground">
              <span>
                {pluralize(files.length, "Word file")} · {formatBytes(totalSize)}
              </span>
              <div className="flex items-center gap-1">
                <FilePickButton
                  variant="ghost"
                  size="xs"
                  accept={DOCX_ACCEPT}
                  multiple
                  onFiles={onPicked}
                >
                  <PlusIcon aria-hidden="true" />
                  Add
                </FilePickButton>
                <Button variant="ghost" size="xs" onClick={clearWordFiles}>
                  <Trash2Icon aria-hidden="true" />
                  Clear
                </Button>
              </div>
            </div>
          </>
        )}
      </PanelSection>

      <PanelSection title="Page layout">
        <SelectField
          label="Page size"
          value={pageSize}
          onChange={(value) =>
            setPageSize(value === "letter" ? "letter" : "a4")
          }
        >
          <NativeSelectOption value="a4">A4 · 210 × 297 mm</NativeSelectOption>
          <NativeSelectOption value="letter">
            US Letter · 8.5 × 11 in
          </NativeSelectOption>
        </SelectField>
        <RangeField
          label="Page margin"
          value={margin}
          min={18}
          max={90}
          step={6}
          format={(value) => `${Math.round((value / 72) * 25.4)} mm`}
          onValueChange={setMargin}
        />
        <InlineNote tone="warning">
          Supports .docx paragraphs, headings, lists, and simple tables using
          built-in fonts (Latin text). Legacy .doc, embedded images, charts,
          and complex layouts are not preserved.
        </InlineNote>
      </PanelSection>

      <PanelSection title="Output">
        <Button
          className="w-full"
          disabled={files.length === 0 || processing}
          onClick={async () => {
            const ok = await wordToPdf({ files, pageSize, margin });
            if (ok) {
              clearWordFiles();
              close?.();
            }
          }}
        >
          <FileTextIcon aria-hidden="true" />
          {files.length > 0
            ? `Convert ${pluralize(files.length, "Word file")} to PDF`
            : "Convert to PDF"}
        </Button>
        <PageCountHint>
          {files.length > 0
            ? `${pluralize(files.length, "document")} queued · ${formatBytes(totalSize)}`
            : "Add .docx files to continue."}
        </PageCountHint>
      </PanelSection>
    </div>
  );
}

function PdfToPptx({ close }: { close?: () => void }) {
  const pages = useDocumentsStore((state) => state.pages);
  const processing = useProcessingStore((state) => state.active);
  const [baseName, setBaseName] = useBaseName();

  return (
    <div className="flex flex-col gap-6">
      <PanelSection
        title="PowerPoint slides"
        description="Each page becomes a full-slide image on its own slide in the current order."
      >
        <InlineNote tone="warning">
          Slides are image-based, so text and shapes are not editable in
          PowerPoint. Scanned pages work as-is. The first page sets the slide
          ratio within PowerPoint&apos;s 1–56 inch limit; other ratios are
          fitted and centered.
        </InlineNote>
        <PageCountHint>
          {pages.length > 0
            ? `${pluralize(pages.length, "page")} will be exported to a .pptx file.`
            : "Add a PDF to convert."}
        </PageCountHint>
      </PanelSection>

      <PanelSection title="Output">
        <BaseNameField value={baseName} onChange={setBaseName} suffix=".pptx" />
        <Button
          className="w-full"
          disabled={pages.length === 0 || processing}
          onClick={() => {
            close?.();
            void convertPdfToPptx({
              baseName: baseName.trim() || undefined,
            });
          }}
        >
          <PresentationIcon aria-hidden="true" />
          Export PowerPoint (.pptx)
        </Button>
      </PanelSection>
    </div>
  );
}

function PptxToPdf({ close }: { close?: () => void }) {
  const files = useIntakeStore((state) => state.pptxFiles);
  const removePptxAt = useIntakeStore((state) => state.removePptxAt);
  const clearPptxFiles = useIntakeStore((state) => state.clearPptxFiles);
  const { addFiles } = useFileIntake();
  const processing = useProcessingStore((state) => state.active);

  const totalSize = useMemo(
    () => files.reduce((total, file) => total + file.size, 0),
    [files],
  );
  const onPicked = (picked: File[]) => {
    void addFiles(picked);
  };

  return (
    <div className="flex flex-col gap-6">
      <PanelSection
        title="PowerPoint queue"
        description="Each .pptx file becomes its own PDF. Multiple files are bundled in a zip."
      >
        {files.length === 0 ? (
          <div className="flex flex-col items-center gap-3 rounded-lg border border-dashed p-5 text-center">
            <span className="grid size-9 place-items-center rounded-full bg-brand-muted text-brand">
              <PresentationIcon className="size-4" aria-hidden="true" />
            </span>
            <p className="text-xs text-muted-foreground">
              Add .pptx presentations to convert to PDF.
            </p>
            <FilePickButton
              variant="outline"
              size="sm"
              accept={PPTX_ACCEPT}
              multiple
              onFiles={onPicked}
            >
              <PlusIcon aria-hidden="true" />
              Choose PowerPoint files
            </FilePickButton>
          </div>
        ) : (
          <>
            <ul className="flex flex-col gap-2">
              {files.map((file, index) => (
                <li
                  key={`${file.name}-${file.lastModified}-${index}`}
                  className="flex items-center gap-2 rounded-lg border bg-muted/30 px-2.5 py-2"
                >
                  <PresentationIcon
                    className="size-4 shrink-0 text-brand"
                    aria-hidden="true"
                  />
                  <div className="flex min-w-0 flex-1 flex-col">
                    <span className="truncate text-xs font-medium">
                      {file.name}
                    </span>
                    <span className="text-[10px] text-muted-foreground">
                      {formatBytes(file.size)}
                    </span>
                  </div>
                  <button
                    type="button"
                    aria-label={`Remove ${file.name}`}
                    onClick={() => removePptxAt(index)}
                    className="grid size-6 shrink-0 place-items-center rounded-md text-muted-foreground transition-colors outline-none hover:bg-muted hover:text-destructive focus-visible:ring-3 focus-visible:ring-ring/50"
                  >
                    <XIcon className="size-3.5" aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>
            <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-[11px] text-muted-foreground">
              <span>
                {pluralize(files.length, "PowerPoint file")} ·{" "}
                {formatBytes(totalSize)}
              </span>
              <div className="flex items-center gap-1">
                <FilePickButton
                  variant="ghost"
                  size="xs"
                  accept={PPTX_ACCEPT}
                  multiple
                  onFiles={onPicked}
                >
                  <PlusIcon aria-hidden="true" />
                  Add
                </FilePickButton>
                <Button variant="ghost" size="xs" onClick={clearPptxFiles}>
                  <Trash2Icon aria-hidden="true" />
                  Clear
                </Button>
              </div>
            </div>
          </>
        )}
      </PanelSection>

      <PanelSection title="Supported content">
        <InlineNote tone="warning">
          Rebuilds text boxes, basic formatting, images, shapes, and simple
          tables using built-in fonts (Latin text). Animations, transitions,
          charts, SmartArt, video, advanced effects, and non-Latin characters
          are skipped or replaced.
        </InlineNote>
      </PanelSection>

      <PanelSection title="Output">
        <Button
          className="w-full"
          disabled={files.length === 0 || processing}
          onClick={async () => {
            const ok = await pptxToPdf({ files });
            if (ok) {
              clearPptxFiles();
              close?.();
            }
          }}
        >
          <PresentationIcon aria-hidden="true" />
          {files.length > 0
            ? `Convert ${pluralize(files.length, "PowerPoint file")} to PDF`
            : "Convert to PDF"}
        </Button>
        <PageCountHint>
          {files.length > 0
            ? `${pluralize(files.length, "presentation")} queued · ${formatBytes(totalSize)}`
            : "Add .pptx files to continue."}
        </PageCountHint>
      </PanelSection>
    </div>
  );
}

function intakeSizeHint(count: number, bytes: number): string {
  return `${pluralize(count, "page")} will be created · ${formatBytes(bytes)} of source images`;
}
