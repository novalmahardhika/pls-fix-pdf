"use client";

import { toast } from "sonner";

import { sanitizeFileName } from "@/lib/format";
import { formatBytes, pluralize } from "@/lib/format";
import { downloadBytes, downloadZip } from "@/lib/download";
import { normalizeImageFile } from "@/lib/images";
import { rasterizeWorkspacePages, renderPagesToImages } from "@/lib/pdf/pdfjs";
import { parsePageSelection } from "@/lib/pdf/ranges";
import type { PageAnchor } from "@/lib/pdf/anchors";
import type { FormValue, SourceDocument, ToolId, WorkspacePage } from "@/lib/pdf/types";
import type {
  FormValue as WorkerFormValue,
  ImagePayload,
  PageSpec,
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
import { useProcessingStore } from "@/lib/stores/processing-store";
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
    case "fill-form":
      return job.pages.length;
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
      downloadBytes(output.bytes, output.fileName);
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

  toast.success(`${options.action} ready`, {
    description: `${pluralize(pageCount, "page")} · ${formatBytes(size)}`,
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

    if (options.mode === "optimize") {
      const job: PdfJob = {
        id: createId(),
        kind: "optimize",
        sources: sources.map(toSourcePayload),
        pages: pages.map(toPageSpec),
        options: {
          baseName,
          keepIfLarger: options.keepIfLarger ?? true,
        },
      };
      const result = await execute(job, "Optimizing PDF");
      deliver(result.outputs, {
        baseName,
        tool: "compress",
        action: "Optimized PDF",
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
      deliver(result.outputs, {
        baseName,
        tool: "compress",
        action: "Compressed PDF",
      });
    } finally {
      useProcessingStore.getState().finish();
    }
  } catch (error) {
    reportError(error);
  }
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
      {
        id: jobId,
        kind: "images-to-pdf",
        images,
        options: {
          baseName,
          pageSize: options.pageSize,
          orientation: options.orientation,
          margin: options.margin,
        },
      },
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
  widthRatio: number;
  anchor: PageAnchor;
  margin: number;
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
          widthRatio: request.widthRatio,
          anchor: request.anchor,
          margin: request.margin,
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
