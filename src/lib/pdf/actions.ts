"use client";

import { toast } from "sonner";

import {
  normalizeEditText,
  unsupportedCharacters,
} from "@/lib/edit/pdf-edit";
import { MAX_PPTX_BYTES } from "@/lib/config";
import { formatBytes, formatSizeChange, pluralize, sanitizeFileName } from "@/lib/format";
import { downloadBlob, downloadBytes, downloadZip } from "@/lib/download";
import { compressImageFile, normalizeImageFile } from "@/lib/images";
import {
  WHITE,
  encodeImageBlob,
  flattenImage,
  type OutputImageFormat,
} from "@/lib/image-background";
import type { PixelBuffer } from "@/lib/pixels";
import { parseDocx } from "@/lib/office/docx-reader";
import { buildDocx } from "@/lib/office/docx-writer";
import { parsePptx } from "@/lib/office/pptx-reader";
import {
  PPTX_MIME,
  type PptxPresentation,
  type PptxTextBody,
} from "@/lib/office/pptx-types";
import { extractWorkspaceTextLines } from "@/lib/office/pdf-extract";
import { DOCX_MIME } from "@/lib/office/types";
import { unsupportedPdfCharacters } from "@/lib/office/word-layout";
import {
  assertRenderNotCancelled,
  clearRenderCancellation,
  rasterizeWorkspacePages,
  renderPagesToImages,
} from "@/lib/pdf/pdfjs";
import { isUntouchedSingleSource, shouldKeepOriginal } from "@/lib/pdf/optimize";
import { parsePageSelection } from "@/lib/pdf/ranges";
import { MAX_SCAN_SIDE, renderScanPageToBlob } from "@/lib/scan/scan-image";
import type { PageAnchor } from "@/lib/pdf/anchors";
import type { FormValue, SourceDocument, ToolId, WorkspacePage } from "@/lib/pdf/types";
import type {
  FormValue as WorkerFormValue,
  ImagePayload,
  PageSpec,
  PageTextEdit,
  PdfJob,
  PdfOutputPayload,
  PdfResult,
  SourcePayload,
} from "@/lib/pdf/worker-protocol";
import { runPdfJob } from "@/lib/pdf/worker-client";
import { signatureToImage } from "@/lib/signatures";
import { AppError, isCancelled, toAppError } from "@/lib/errors";
import { createId } from "@/lib/id";
import { useActivityStore } from "@/lib/stores/activity-store";
import { useDocumentsStore } from "@/lib/stores/documents-store";
import type { PdfTextEdit } from "@/lib/stores/edit-store";
import { useIntakeStore } from "@/lib/stores/intake-store";
import { useProcessingStore } from "@/lib/stores/processing-store";
import { useScanStore } from "@/lib/stores/scan-store";
import type { SignatureAsset } from "@/lib/pdf/types";

interface WorkspaceSnapshot {
  sources: SourceDocument[];
  pages: WorkspacePage[];
}

function snapshot(): WorkspaceSnapshot {
  const { sources, pages } = useDocumentsStore.getState();
  return { sources, pages };
}

function requireWorkspace(): WorkspaceSnapshot {
  const workspace = snapshot();
  if (workspace.pages.length === 0) {
    throw new AppError("no-pages", "Add a PDF first.");
  }
  return workspace;
}

function copyBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

function toSourcePayload(source: SourceDocument): SourcePayload {
  return {
    id: source.id,
    name: source.name,
    bytes: copyBuffer(source.bytes),
    pageCount: source.pageCount,
  };
}

function toPageSpec(page: WorkspacePage): PageSpec {
  return {
    sourceId: page.sourceId,
    pageIndex: page.sourceIndex,
    rotation: page.rotation,
  };
}

export function defaultBaseName(sources: SourceDocument[]): string {
  const first = sources[0];
  return first ? sanitizeFileName(first.name) : "pls-fix-pdf";
}

function jobTotal(job: PdfJob): number {
  switch (job.kind) {
    case "images-to-pdf":
      return job.images.length;
    case "split":
      return job.pages.length;
    case "assemble-raster":
      return job.pages.length;
    case "docx-to-pdf":
      return job.blocks.length;
    case "pptx-to-pdf":
      return job.presentation.slides.length;
    case "fill-form":
      return job.pages.length;
    case "edit-text":
      return job.edits.length;
    default:
      return job.pages.length;
  }
}

async function execute(job: PdfJob, label: string): Promise<PdfResult> {
  const processing = useProcessingStore.getState();
  processing.start(job.id, label, jobTotal(job));

  try {
    return await runPdfJob(job, (progress) => {
      useProcessingStore.getState().update(progress);
    });
  } finally {
    useProcessingStore.getState().finish();
  }
}

interface DeliverOptions {
  baseName: string;
  tool: ToolId;
  action: string;
  mode?: "zip" | "separate";
  zipName?: string;
  originalSize?: number;
  keptOriginal?: boolean;
  mime?: string;
}

function deliver(
  outputs: PdfOutputPayload[],
  options: DeliverOptions,
): PdfOutputPayload[] {
  if (outputs.length === 0) {
    throw new AppError("unknown", "No output was produced.");
  }

  const zipName = options.zipName ?? `${options.baseName}.zip`;

  if (options.mode === "zip" && outputs.length > 1) {
    downloadZip(
      outputs.map((output) => ({
        fileName: output.fileName,
        bytes: output.bytes,
      })),
      zipName,
    );
  } else {
    for (const output of outputs) {
      downloadBytes(output.bytes, output.fileName, options.mime);
    }
  }

  const pageCount = outputs.reduce(
    (total, output) => total + output.pageCount,
    0,
  );
  const size = outputs.reduce((total, output) => total + output.size, 0);
  const first = outputs[0];
  const fileName =
    outputs.length === 1 && first
      ? first.fileName
      : options.mode === "zip"
        ? zipName
        : `${outputs.length} files`;

  useActivityStore.getState().record({
    fileName,
    tool: options.tool,
    action: options.action,
    pageCount,
    size,
  });

  const sizeText = options.keptOriginal
    ? `kept original (${formatBytes(size)})`
    : options.originalSize !== undefined
      ? formatSizeChange(options.originalSize, size)
      : formatBytes(size);

  toast.success(`${options.action} ready`, {
    description: `${pluralize(pageCount, "page")} · ${sizeText}`,
  });

  return outputs;
}

function reportError(error: unknown): void {
  if (isCancelled(error)) {
    toast.info("Cancelled");
    return;
  }
  const appError = toAppError(error);
  toast.error(appError.message);
}

export async function exportPdf(options?: {
  baseName?: string;
  action?: string;
  tool?: ToolId;
}): Promise<void> {
  try {
    const { sources, pages } = requireWorkspace();
    const baseName = sanitizeFileName(
      options?.baseName ?? defaultBaseName(sources),
    );
    const job: PdfJob = {
      id: createId(),
      kind: "export",
      sources: sources.map(toSourcePayload),
      pages: pages.map(toPageSpec),
      options: { baseName, title: baseName },
    };
    const result = await execute(job, "Exporting PDF");
    deliver(result.outputs, {
      baseName,
      tool: options?.tool ?? "organize",
      action: options?.action ?? "PDF export",
    });
  } catch (error) {
    reportError(error);
  }
}

export async function splitPdf(options: {
  groups: number[][];
  mode: "zip" | "separate";
  baseName?: string;
}): Promise<void> {
  try {
    const { sources, pages } = requireWorkspace();
    const baseName = sanitizeFileName(
      options.baseName ?? defaultBaseName(sources),
    );
    const groups = options.groups.map((group) =>
      group
        .map((pageNumber) => pages[pageNumber - 1])
        .filter((page): page is WorkspacePage => Boolean(page))
        .map(toPageSpec),
    );

    if (groups.length === 0 || groups.some((group) => group.length === 0)) {
      throw new AppError("no-pages", "The split ranges are empty.");
    }

    const job: PdfJob = {
      id: createId(),
      kind: "split",
      sources: sources.map(toSourcePayload),
      pages: pages.map(toPageSpec),
      groups,
      options: { baseName },
    };

    const result = await execute(job, "Splitting PDF");
    deliver(result.outputs, {
      baseName,
      tool: "split",
      action: "Split PDF",
      mode: options.mode,
      zipName: `${baseName}-split.zip`,
    });
  } catch (error) {
    reportError(error);
  }
}

export async function optimizePdf(options: {
  mode: "optimize" | "rasterize";
  dpi: number;
  quality: number;
  keepIfLarger?: boolean;
  baseName?: string;
}): Promise<void> {
  try {
    const { sources, pages } = requireWorkspace();
    const baseName = sanitizeFileName(
      options.baseName ?? defaultBaseName(sources),
    );
    const originalSize = sources.reduce(
      (total, source) => total + source.size,
      0,
    );
    const keepIfLarger = options.keepIfLarger ?? true;

    if (options.mode === "optimize") {
      const job: PdfJob = {
        id: createId(),
        kind: "optimize",
        sources: sources.map(toSourcePayload),
        pages: pages.map(toPageSpec),
        options: {
          baseName,
          keepIfLarger,
        },
      };
      const result = await execute(job, "Optimizing PDF");
      deliver(result.outputs, {
        baseName,
        tool: "compress",
        action: "Optimized PDF",
        originalSize,
        keptOriginal: result.outputs[0]?.keptOriginal === true,
      });
      return;
    }

    const jobId = createId();
    useProcessingStore.getState().start(jobId, "Rendering pages", pages.length);
    try {
      const raster = await rasterizeWorkspacePages(
        sources,
        pages,
        { dpi: options.dpi, quality: options.quality, format: "jpg" },
        (progress) => useProcessingStore.getState().update(progress),
        jobId,
      );
      useProcessingStore.getState().start(jobId, "Assembling PDF", raster.length);
      const result = await runPdfJob(
        {
          id: jobId,
          kind: "assemble-raster",
          pages: raster,
          options: { baseName },
        },
        (progress) => useProcessingStore.getState().update(progress),
      );
      const untouched = isUntouchedSingleSource(
        sources,
        pages,
        (page) => page.sourceIndex,
      );
      const first = result.outputs[0];
      let outputs = result.outputs;
      let keptOriginal = false;
      if (
        untouched &&
        first &&
        outputs.length === 1 &&
        shouldKeepOriginal({
          keepIfLarger,
          originalBytes: untouched.bytes.byteLength,
          outputBytes: first.size,
        })
      ) {
        outputs = [
          {
            fileName: first.fileName,
            bytes: copyBuffer(untouched.bytes),
            pageCount: untouched.pageCount,
            size: untouched.bytes.byteLength,
            keptOriginal: true,
          },
        ];
        keptOriginal = true;
      }
      deliver(outputs, {
        baseName,
        tool: "compress",
        action: "Compressed PDF",
        originalSize,
        keptOriginal,
      });
    } finally {
      useProcessingStore.getState().finish();
    }
  } catch (error) {
    reportError(error);
  }
}

export interface ImagePdfLayoutOptions {
  baseName: string;
  pageSize: "fit" | "a4" | "letter";
  orientation: "auto" | "portrait" | "landscape";
  margin: number;
}

function imagePdfJob(
  jobId: string,
  images: ImagePayload[],
  options: ImagePdfLayoutOptions,
): PdfJob {
  return {
    id: jobId,
    kind: "images-to-pdf",
    images,
    options: {
      baseName: options.baseName,
      pageSize: options.pageSize,
      orientation: options.orientation,
      margin: options.margin,
    },
  };
}

export async function imagesToPdf(options: {
  files: File[];
  pageSize: "fit" | "a4" | "letter";
  orientation: "auto" | "portrait" | "landscape";
  margin: number;
  baseName?: string;
}): Promise<boolean> {
  const jobId = createId();
  try {
    if (options.files.length === 0) {
      throw new AppError("empty", "Add at least one image.");
    }

    useProcessingStore
      .getState()
      .start(jobId, "Preparing images", options.files.length);

    const images: ImagePayload[] = [];
    for (let index = 0; index < options.files.length; index += 1) {
      const file = options.files[index];
      if (!file) continue;
      const normalized = await normalizeImageFile(file);
      images.push({
        name: normalized.name,
        bytes: normalized.bytes,
        type: normalized.type,
        width: normalized.width,
        height: normalized.height,
      });
      useProcessingStore.getState().update({
        phase: "Preparing images",
        completed: index + 1,
        total: options.files.length,
      });
    }

    const baseName = sanitizeFileName(
      options.baseName ?? images[0]?.name ?? "images",
    );

    useProcessingStore.getState().start(jobId, "Building PDF", images.length);
    const result = await runPdfJob(
      imagePdfJob(jobId, images, {
        baseName,
        pageSize: options.pageSize,
        orientation: options.orientation,
        margin: options.margin,
      }),
      (progress) => useProcessingStore.getState().update(progress),
    );

    deliver(result.outputs, {
      baseName,
      tool: "convert",
      action: "Image PDF",
    });
    return true;
  } catch (error) {
    reportError(error);
    return false;
  } finally {
    useProcessingStore.getState().finish();
  }
}

export async function scanToPdf(options: {
  pageSize: "fit" | "a4" | "letter";
  orientation: "auto" | "portrait" | "landscape";
  margin: number;
  baseName?: string;
}): Promise<boolean> {
  const jobId = createId();
  try {
    const scanPages = useScanStore.getState().pages;
    if (scanPages.length === 0) {
      throw new AppError("empty", "Capture or add at least one photo.");
    }

    useProcessingStore
      .getState()
      .start(jobId, "Preparing scans", scanPages.length);

    const images: ImagePayload[] = [];
    for (let index = 0; index < scanPages.length; index += 1) {
      assertRenderNotCancelled(jobId);
      const page = scanPages[index];
      if (!page) continue;
      const rendered = await renderScanPageToBlob(page, {
        maxSide: MAX_SCAN_SIDE,
        quality: 0.92,
      });
      images.push({
        name: `scan-${index + 1}.jpg`,
        bytes: rendered.bytes,
        type: "jpg",
        width: rendered.width,
        height: rendered.height,
      });
      useProcessingStore.getState().update({
        phase: "Preparing scans",
        completed: index + 1,
        total: scanPages.length,
      });
    }

    const firstName = scanPages[0]?.name ?? "scan";
    const baseName = sanitizeFileName(
      options.baseName ?? (firstName.replace(/\.[^.]+$/, "") || "scan"),
    );

    useProcessingStore.getState().start(jobId, "Building PDF", images.length);
    const result = await runPdfJob(
      imagePdfJob(jobId, images, {
        baseName,
        pageSize: options.pageSize,
        orientation: options.orientation,
        margin: options.margin,
      }),
      (progress) => useProcessingStore.getState().update(progress),
    );

    deliver(result.outputs, {
      baseName,
      tool: "scan",
      action: "Scanned PDF",
    });
    return true;
  } catch (error) {
    reportError(error);
    return false;
  } finally {
    clearRenderCancellation(jobId);
    useProcessingStore.getState().finish();
  }
}

export async function compressImages(options: {
  quality: number;
  maxDimension: number | null;
  keepIfLarger: boolean;
  mode: "zip" | "separate";
}): Promise<boolean> {
  const jobId = createId();
  try {
    const files = useIntakeStore.getState().files;
    if (files.length === 0) {
      throw new AppError("empty", "Add a JPG, PNG, or WebP image first.");
    }
    useProcessingStore
      .getState()
      .start(jobId, "Compressing images", files.length);

    const originalSize = files.reduce((total, file) => total + file.size, 0);
    const results: Array<{
      fileName: string;
      bytes: ArrayBuffer;
      size: number;
      keptOriginal: boolean;
    }> = [];

    for (let index = 0; index < files.length; index += 1) {
      assertRenderNotCancelled(jobId);
      const file = files[index];
      if (!file) continue;
      const result = await compressImageFile(file, {
        quality: options.quality,
        maxDimension: options.maxDimension,
        keepIfLarger: options.keepIfLarger,
      });
      results.push(result);
      useProcessingStore.getState().update({
        phase: "Compressing images",
        completed: index + 1,
        total: files.length,
      });
    }

    if (results.length === 0) {
      throw new AppError("unknown", "No images were compressed.");
    }

    const firstFile = files[0];
    const firstResult = results[0];
    const baseName = sanitizeFileName(
      (firstFile?.name ?? "images").replace(/\.[^.]+$/, ""),
    );
    const zipName = `${baseName}-compressed.zip`;
    const totalSize = results.reduce((total, item) => total + item.size, 0);

    if (options.mode === "zip" && results.length > 1) {
      downloadZip(
        results.map((item) => ({
          fileName: item.fileName,
          bytes: item.bytes,
        })),
        zipName,
      );
    } else {
      for (const item of results) {
        downloadBytes(item.bytes, item.fileName, "image/jpeg");
      }
    }

    const fileName =
      results.length === 1 && firstResult
        ? firstResult.fileName
        : options.mode === "zip"
          ? zipName
          : `${results.length} files`;

    useActivityStore.getState().record({
      fileName,
      tool: "compress",
      action: "Compressed images",
      pageCount: results.length,
      size: totalSize,
    });

    const keptOriginal =
      results.length === 1 && firstResult?.keptOriginal === true;
    const sizeText = keptOriginal
      ? `kept original (${formatBytes(totalSize)})`
      : formatSizeChange(originalSize, totalSize);
    toast.success("Compressed images ready", {
      description: `${pluralize(results.length, "image")} · ${sizeText}`,
    });
    return true;
  } catch (error) {
    reportError(error);
    return false;
  } finally {
    clearRenderCancellation(jobId);
    useProcessingStore.getState().finish();
  }
}

const IMAGE_EXTENSION: Record<OutputImageFormat, string> = {
  png: "png",
  jpg: "jpg",
  webp: "webp",
};

export async function exportBackgroundImage(options: {
  image: PixelBuffer;
  format: OutputImageFormat;
  quality: number;
  baseName: string;
}): Promise<boolean> {
  try {
    const baseName = sanitizeFileName(options.baseName);
    const image =
      options.format === "jpg"
        ? flattenImage(options.image, WHITE)
        : options.image;
    const blob = await encodeImageBlob(image, options.format, options.quality);
    const fileName = `${baseName}.${IMAGE_EXTENSION[options.format]}`;

    downloadBlob(blob, fileName);
    useActivityStore.getState().record({
      fileName,
      tool: "background",
      action: "Background replaced",
      pageCount: 1,
      size: blob.size,
    });
    toast.success("Image ready", {
      description: `${fileName} · ${formatBytes(blob.size)}`,
    });
    return true;
  } catch (error) {
    reportError(error);
    return false;
  }
}

export async function convertPdfToWord(options?: {
  baseName?: string;
}): Promise<void> {
  const jobId = createId();
  try {
    const { sources, pages } = requireWorkspace();
    const baseName = sanitizeFileName(
      options?.baseName ?? defaultBaseName(sources),
    );
    useProcessingStore.getState().start(jobId, "Extracting text", pages.length);
    try {
      const pageLines = await extractWorkspaceTextLines(sources, pages, {
        jobId,
        onProgress: (progress) =>
          useProcessingStore.getState().update(progress),
      });
      if (!pageLines.some((lines) => lines.length > 0)) {
        throw new AppError(
          "empty",
          "No selectable text found. Scanned PDFs need OCR, which isn't supported.",
        );
      }
      assertRenderNotCancelled(jobId);
      const docxBytes = buildDocx(
        pageLines.map((lines) =>
          lines.map((line) => ({
            text: line.text,
            fontSizeHalfPoints: Math.max(
              8,
              Math.min(144, Math.round(line.fontSizePt * 2)),
            ),
          })),
        ),
      );
      deliver(
        [
          {
            fileName: `${baseName}.docx`,
            bytes: copyBuffer(docxBytes),
            pageCount: pages.length,
            size: docxBytes.byteLength,
          },
        ],
        {
          baseName,
          tool: "convert",
          action: "Word document",
          mime: DOCX_MIME,
        },
      );
    } finally {
      clearRenderCancellation(jobId);
      useProcessingStore.getState().finish();
    }
  } catch (error) {
    reportError(error);
  }
}

export async function wordToPdf(options: {
  files: File[];
  pageSize: "a4" | "letter";
  margin: number;
}): Promise<boolean> {
  const jobId = createId();
  try {
    if (options.files.length === 0) {
      throw new AppError("empty", "Add a .docx file first.");
    }
    useProcessingStore
      .getState()
      .start(jobId, "Reading Word documents", options.files.length);

    const outputs: PdfOutputPayload[] = [];
    const failures: unknown[] = [];
    let completed = 0;

    for (const file of options.files) {
      assertRenderNotCancelled(jobId);
      try {
        const baseName =
          sanitizeFileName(file.name.replace(/\.docx$/i, "")) || "document";
        useProcessingStore.getState().update({
          phase: `Reading ${file.name}`,
          completed,
          total: options.files.length,
        });
        const bytes = new Uint8Array(await file.arrayBuffer());
        let blocks;
        try {
          blocks = parseDocx(bytes);
        } catch (error) {
          throw new AppError(
            "corrupt",
            error instanceof Error
              ? error.message
              : "That file is not a valid .docx document.",
            { cause: error },
          );
        }
        assertRenderNotCancelled(jobId);
        const result = await runPdfJob(
          {
            id: jobId,
            kind: "docx-to-pdf",
            blocks,
            options: {
              baseName,
              pageSize: options.pageSize,
              margin: options.margin,
              title: baseName,
            },
          },
          (progress) => useProcessingStore.getState().update(progress),
        );
        const output = result.outputs[0];
        if (output) outputs.push(output);
        completed += 1;
        useProcessingStore.getState().update({
          phase: "Converting Word documents",
          completed,
          total: options.files.length,
        });
      } catch (error) {
        if (isCancelled(error)) throw error;
        failures.push(error);
        completed += 1;
      }
    }

    if (outputs.length === 0) {
      throw failures[0] ?? new AppError("unknown", "No output was produced.");
    }

    const firstName = (options.files[0]?.name ?? "word").replace(
      /\.docx$/i,
      "",
    );
    const baseName = sanitizeFileName(firstName) || "word";
    deliver(outputs, {
      baseName,
      tool: "convert",
      action: "Word to PDF",
      mode: outputs.length > 1 ? "zip" : "separate",
      zipName: `${baseName}-word-pdfs.zip`,
    });

    if (failures.length > 0) {
      toast.warning(`${pluralize(failures.length, "file")} skipped`, {
        description: toAppError(failures[0]).message,
      });
    }
    return true;
  } catch (error) {
    reportError(error);
    return false;
  } finally {
    clearRenderCancellation(jobId);
    useProcessingStore.getState().finish();
  }
}

export async function convertPdfToPptx(options?: {
  baseName?: string;
}): Promise<void> {
  const jobId = createId();
  try {
    const { sources, pages } = requireWorkspace();
    const baseName = sanitizeFileName(
      options?.baseName ?? defaultBaseName(sources),
    );
    useProcessingStore.getState().start(jobId, "Rendering pages", pages.length);
    try {
      const rasterPages = await rasterizeWorkspacePages(
        sources,
        pages,
        { dpi: 150, quality: 0.9, format: "jpg" },
        (progress) => useProcessingStore.getState().update(progress),
        jobId,
      );
      assertRenderNotCancelled(jobId);
      const result = await runPdfJob(
        {
          id: jobId,
          kind: "pdf-to-pptx",
          pages: rasterPages,
          options: { baseName },
        },
        (progress) => useProcessingStore.getState().update(progress),
      );
      deliver(result.outputs, {
        baseName,
        tool: "convert",
        action: "PowerPoint presentation",
        mime: PPTX_MIME,
      });
    } finally {
      clearRenderCancellation(jobId);
      useProcessingStore.getState().finish();
    }
  } catch (error) {
    reportError(error);
  }
}

function presentationHasUnsupportedCharacters(
  presentation: PptxPresentation,
): boolean {
  let found = false;
  const visitBody = (body: PptxTextBody | undefined): void => {
    if (!body || found) return;
    for (const paragraph of body.paragraphs) {
      for (const run of paragraph.runs) {
        if (unsupportedPdfCharacters(run.text).length > 0) {
          found = true;
          return;
        }
      }
    }
  };

  for (const slide of presentation.slides) {
    for (const element of slide.elements) {
      if (element.kind === "shape") {
        visitBody(element.text);
      } else if (element.kind === "table") {
        for (const row of element.rows) {
          for (const cell of row.cells) visitBody(cell.text);
        }
      }
      if (found) return true;
    }
  }
  return false;
}

export async function pptxToPdf(options: {
  files: File[];
}): Promise<boolean> {
  const jobId = createId();
  try {
    if (options.files.length === 0) {
      throw new AppError("empty", "Add a .pptx file first.");
    }
    useProcessingStore
      .getState()
      .start(jobId, "Reading PowerPoint files", options.files.length);

    const outputs: PdfOutputPayload[] = [];
    const failures: unknown[] = [];
    const warnings = new Set<string>();
    let completed = 0;

    for (const file of options.files) {
      assertRenderNotCancelled(jobId);
      try {
        const baseName =
          sanitizeFileName(file.name.replace(/\.pptx$/i, "")) || "presentation";
        useProcessingStore.getState().update({
          phase: `Reading ${file.name}`,
          completed,
          total: options.files.length,
        });
        if (file.size > MAX_PPTX_BYTES) {
          throw new AppError(
            "too-large",
            "That PowerPoint presentation is larger than 50 MB.",
          );
        }
        const bytes = new Uint8Array(await file.arrayBuffer());
        let presentation: PptxPresentation;
        try {
          presentation = parsePptx(bytes);
        } catch (error) {
          throw new AppError(
            "corrupt",
            error instanceof Error
              ? error.message
              : "That file is not a valid .pptx presentation.",
            { cause: error },
          );
        }
        for (const warning of presentation.warnings) warnings.add(warning);
        if (presentationHasUnsupportedCharacters(presentation)) {
          warnings.add(
            "Characters outside standard PDF fonts were replaced with '?'.",
          );
        }
        assertRenderNotCancelled(jobId);
        const result = await runPdfJob(
          {
            id: jobId,
            kind: "pptx-to-pdf",
            presentation,
            options: { baseName, title: baseName },
          },
          (progress) => useProcessingStore.getState().update(progress),
        );
        const output = result.outputs[0];
        if (output) outputs.push(output);
        completed += 1;
        useProcessingStore.getState().update({
          phase: "Converting PowerPoint files",
          completed,
          total: options.files.length,
        });
      } catch (error) {
        if (isCancelled(error)) throw error;
        failures.push(error);
        completed += 1;
        useProcessingStore.getState().update({
          phase: "Converting PowerPoint files",
          completed,
          total: options.files.length,
        });
      }
    }

    if (outputs.length === 0) {
      throw failures[0] ?? new AppError("unknown", "No output was produced.");
    }

    const firstName = (options.files[0]?.name ?? "presentation").replace(
      /\.pptx$/i,
      "",
    );
    const baseName = sanitizeFileName(firstName) || "presentation";
    deliver(outputs, {
      baseName,
      tool: "convert",
      action: "PowerPoint to PDF",
      mode: outputs.length > 1 ? "zip" : "separate",
      zipName: `${baseName}-powerpoint-pdfs.zip`,
    });

    if (failures.length > 0) {
      toast.warning(`${pluralize(failures.length, "file")} skipped`, {
        description: toAppError(failures[0]).message,
      });
    }
    if (warnings.size > 0) {
      toast.warning("Some PowerPoint features were skipped", {
        description: [...warnings].join(" "),
      });
    }
    return true;
  } catch (error) {
    reportError(error);
    return false;
  } finally {
    clearRenderCancellation(jobId);
    useProcessingStore.getState().finish();
  }
}

export async function convertPdfToImages(options: {
  dpi: number;
  quality: number;
  format: "jpg" | "png";
  mode: "zip" | "separate";
  pageIds?: string[];
  baseName?: string;
}): Promise<void> {
  try {
    const { sources, pages: allPages } = requireWorkspace();
    const selected = options.pageIds?.length
      ? allPages.filter((page) => options.pageIds?.includes(page.id))
      : allPages;
    if (selected.length === 0) {
      throw new AppError("no-pages", "Select at least one page.");
    }

    const baseName = sanitizeFileName(
      options.baseName ?? defaultBaseName(sources),
    );
    const jobId = createId();
    useProcessingStore.getState().start(jobId, "Rendering images", selected.length);
    try {
      const files = await renderPagesToImages(
        sources,
        selected,
        { dpi: options.dpi, quality: options.quality, format: options.format },
        (progress) => useProcessingStore.getState().update(progress),
        jobId,
      );

      if (files.length === 0) {
        throw new AppError("unknown", "No images were produced.");
      }

      if (options.mode === "zip" && files.length > 1) {
        downloadZip(files, `${baseName}-images.zip`);
      } else {
        const mime = options.format === "png" ? "image/png" : "image/jpeg";
        for (const file of files) {
          downloadBytes(file.bytes, file.fileName, mime);
        }
      }

      const totalSize = files.reduce(
        (total, file) => total + file.bytes.byteLength,
        0,
      );
      useActivityStore.getState().record({
        fileName:
          files.length === 1 && files[0]
            ? files[0].fileName
            : `${baseName}-images.zip`,
        tool: "convert",
        action: "PDF to images",
        pageCount: files.length,
        size: totalSize,
      });
      toast.success("Images ready", {
        description: `${pluralize(files.length, "image")} · ${formatBytes(totalSize)}`,
      });
    } finally {
      useProcessingStore.getState().finish();
    }
  } catch (error) {
    reportError(error);
  }
}

export interface WatermarkInput {
  kind: "text" | "image";
  text: string;
  imageFile?: File | null;
  fontSize: number;
  color: string;
  opacity: number;
  rotation: number;
  anchor: PageAnchor;
  margin: number;
  scale: number;
  tile: boolean;
  tileGap: number;
  rangeInput: string;
  baseName?: string;
}

export async function watermarkPdf(input: WatermarkInput): Promise<void> {
  try {
    const { sources, pages } = requireWorkspace();
    const baseName = sanitizeFileName(
      input.baseName ?? defaultBaseName(sources),
    );

    let image: ImagePayload | undefined;
    if (input.kind === "image") {
      if (!input.imageFile) {
        throw new AppError("empty", "Choose a PNG or JPG watermark image.");
      }
      const normalized = await normalizeImageFile(input.imageFile);
      image = {
        name: normalized.name,
        bytes: normalized.bytes,
        type: normalized.type,
        width: normalized.width,
        height: normalized.height,
      };
    }

    const selected = parsePageSelection(input.rangeInput, pages.length);
    const targetPages = selected.map((page) => page - 1);

    const job: PdfJob = {
      id: createId(),
      kind: "watermark",
      sources: sources.map(toSourcePayload),
      pages: pages.map(toPageSpec),
      options: {
        baseName,
        kind: input.kind,
        text: input.text,
        image,
        fontSize: input.fontSize,
        color: input.color,
        opacity: input.opacity,
        rotation: input.rotation,
        anchor: input.anchor,
        margin: input.margin,
        scale: input.scale,
        tile: input.tile,
        tileGap: input.tileGap,
        targetPages,
      },
    };

    const result = await execute(job, "Applying watermark");
    deliver(result.outputs, {
      baseName,
      tool: "watermark",
      action: "Watermarked PDF",
    });
  } catch (error) {
    reportError(error);
  }
}

export interface PageNumberInput {
  format: string;
  startAt: number;
  anchor: PageAnchor;
  margin: number;
  fontSize: number;
  color: string;
  rangeInput: string;
  skipFirst: boolean;
  baseName?: string;
}

export async function pageNumbersPdf(input: PageNumberInput): Promise<void> {
  try {
    const { sources, pages } = requireWorkspace();
    const baseName = sanitizeFileName(
      input.baseName ?? defaultBaseName(sources),
    );
    const selected = parsePageSelection(input.rangeInput, pages.length);

    const job: PdfJob = {
      id: createId(),
      kind: "page-numbers",
      sources: sources.map(toSourcePayload),
      pages: pages.map(toPageSpec),
      options: {
        baseName,
        format: input.format,
        startAt: input.startAt,
        anchor: input.anchor,
        margin: input.margin,
        fontSize: input.fontSize,
        color: input.color,
        targetPages: selected.map((page) => page - 1),
        skipFirst: input.skipFirst,
      },
    };

    const result = await execute(job, "Adding page numbers");
    deliver(result.outputs, {
      baseName,
      tool: "page-numbers",
      action: "Numbered PDF",
    });
  } catch (error) {
    reportError(error);
  }
}

export interface SignatureRequest {
  pageId: string;
  signature: SignatureAsset;
  xRatio: number;
  yRatio: number;
  widthRatio: number;
  opacity: number;
}

export async function signPdf(options: {
  requests: SignatureRequest[];
  baseName?: string;
}): Promise<void> {
  try {
    const { sources, pages } = requireWorkspace();
    if (options.requests.length === 0) {
      throw new AppError("empty", "Add a signature first.");
    }
    const baseName = sanitizeFileName(
      options.baseName ?? defaultBaseName(sources),
    );
    const pageIndex = new Map(pages.map((page, index) => [page.id, index]));

    const signatures = options.requests.flatMap((request) => {
      const index = pageIndex.get(request.pageId);
      if (index === undefined) return [];
      return [
        {
          pageIndex: index,
          image: signatureToImage(request.signature),
          xRatio: request.xRatio,
          yRatio: request.yRatio,
          widthRatio: request.widthRatio,
          opacity: request.opacity,
        },
      ];
    });

    if (signatures.length === 0) {
      throw new AppError("no-pages", "Select a page for the signature.");
    }

    const job: PdfJob = {
      id: createId(),
      kind: "sign",
      sources: sources.map(toSourcePayload),
      pages: pages.map(toPageSpec),
      signatures,
      options: { baseName },
    };

    const result = await execute(job, "Placing signatures");
    deliver(result.outputs, {
      baseName,
      tool: "fill-sign",
      action: "Signed PDF",
    });
  } catch (error) {
    reportError(error);
  }
}

export async function editPdf(options: {
  edits: PdfTextEdit[];
  baseName?: string;
}): Promise<void> {
  try {
    const { sources, pages } = requireWorkspace();
    if (options.edits.length === 0) {
      throw new AppError("empty", "Change or add text first.");
    }
    const baseName = sanitizeFileName(
      options.baseName ?? defaultBaseName(sources),
    );
    const pageIndex = new Map(pages.map((page, index) => [page.id, index]));
    const edits: PageTextEdit[] = [];

    for (const edit of options.edits) {
      const index = pageIndex.get(edit.pageId);
      if (index === undefined) continue;
      const text = normalizeEditText(edit.text);
      if (edit.kind === "add" && !text) {
        throw new AppError("empty", "Added text cannot be empty.");
      }
      const unsupported = unsupportedCharacters(text);
      if (unsupported.length > 0) {
        throw new AppError(
          "unsupported-font",
          `Standard PDF fonts can't render: ${unsupported.join(" ")}`,
        );
      }
      if (edit.kind === "replace") {
        edits.push({
          pageIndex: index,
          kind: "replace",
          text,
          x: edit.rect.x,
          y: edit.rect.y,
          width: edit.rect.width,
          height: edit.rect.height,
          style: edit.style,
        });
      } else {
        edits.push({
          pageIndex: index,
          kind: "add",
          text,
          x: edit.x,
          y: edit.y,
          width: 0,
          height: 0,
          style: edit.style,
        });
      }
    }

    if (edits.length === 0) {
      throw new AppError("no-pages", "The edited pages were removed.");
    }

    const job: PdfJob = {
      id: createId(),
      kind: "edit-text",
      sources: sources.map(toSourcePayload),
      pages: pages.map(toPageSpec),
      edits,
      options: { baseName },
    };

    const result = await execute(job, "Applying text edits");
    deliver(result.outputs, {
      baseName,
      tool: "edit",
      action: "Edited PDF",
    });
  } catch (error) {
    reportError(error);
  }
}

export async function fillFormPdf(options: {
  sourceId: string;
  values: Record<string, FormValue>;
  flatten: boolean;
  baseName?: string;
}): Promise<void> {
  try {
    const { sources, pages } = requireWorkspace();
    const source = sources.find((item) => item.id === options.sourceId);
    if (!source) throw new AppError("unknown", "Choose a document to fill.");

    const sourcePages = pages.filter((page) => page.sourceId === source.id);
    if (sourcePages.length === 0) {
      throw new AppError("no-pages", "That document has no pages.");
    }

    const baseName = sanitizeFileName(
      options.baseName ?? defaultBaseName([source]),
    );
    const values: Record<string, WorkerFormValue> = options.values;

    const job: PdfJob = {
      id: createId(),
      kind: "fill-form",
      source: toSourcePayload(source),
      pages: sourcePages.map(toPageSpec),
      values,
      flatten: options.flatten,
      options: { baseName },
    };

    const result = await execute(job, "Filling form");
    deliver(result.outputs, {
      baseName,
      tool: "fill-sign",
      action: "Filled PDF",
    });
  } catch (error) {
    reportError(error);
  }
}
