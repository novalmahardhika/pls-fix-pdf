"use client";

import type {
  PDFDocumentLoadingTask,
  PDFDocumentProxy,
} from "pdfjs-dist";

import { PDFJS_BASE, PREVIEW_QUALITY } from "@/lib/config";
import {
  extractEditableTextLines,
  type EditableTextLine,
} from "@/lib/edit/pdf-edit";
import type {
  FormField,
  FormFieldKind,
  SourceDocument,
  WorkspacePage,
} from "./types";
import type { ImagePayload, ProgressUpdate, RasterPage } from "./worker-protocol";

type PdfJsModule = typeof import("pdfjs-dist");

let pdfjsPromise: Promise<PdfJsModule> | null = null;
const documents = new Map<
  string,
  { task: PDFDocumentLoadingTask; promise: Promise<PDFDocumentProxy> }
>();
const previewUrls = new Map<string, string>();
const previewOrder: string[] = [];
const MAX_PREVIEWS = 240;

const MAX_CONCURRENT_RENDERS = 2;
let activeRenders = 0;
const renderQueue: Array<() => void> = [];
const cancelledRenderJobs = new Set<string>();

export function cancelRenderJob(jobId: string): void {
  cancelledRenderJobs.add(jobId);
  window.setTimeout(() => cancelledRenderJobs.delete(jobId), 30_000);
}

export function assertRenderNotCancelled(jobId: string | undefined): void {
  if (jobId && cancelledRenderJobs.has(jobId)) {
    throw new Error("cancelled");
  }
}

export function clearRenderCancellation(jobId: string): void {
  cancelledRenderJobs.delete(jobId);
}

async function getPdfjs(): Promise<PdfJsModule> {
  if (!pdfjsPromise) {
    pdfjsPromise = import("pdfjs-dist").then((module) => {
      module.GlobalWorkerOptions.workerSrc = `${PDFJS_BASE}/pdf.worker.min.mjs`;
      return module;
    });
  }
  return pdfjsPromise;
}

export async function loadPdfDocument(
  sourceId: string,
  bytes: Uint8Array,
): Promise<PDFDocumentProxy> {
  const existing = documents.get(sourceId);
  if (existing) return existing.promise;

  const task = await getPdfjs().then((pdfjs) =>
    pdfjs.getDocument({
      data: bytes.slice(),
      cMapUrl: `${PDFJS_BASE}/cmaps/`,
      cMapPacked: true,
      standardFontDataUrl: `${PDFJS_BASE}/standard_fonts/`,
      wasmUrl: `${PDFJS_BASE}/wasm/`,
    }),
  );

  const entry = { task, promise: task.promise };
  documents.set(sourceId, entry);
  try {
    return await entry.promise;
  } catch (error) {
    documents.delete(sourceId);
    void task.destroy().catch(() => undefined);
    throw error;
  }
}

export function destroyPdfDocument(sourceId: string): void {
  const entry = documents.get(sourceId);
  documents.delete(sourceId);
  void entry?.task.destroy().catch(() => undefined);

  for (const key of [...previewUrls.keys()]) {
    if (!key.startsWith(`${sourceId}:`)) continue;
    const url = previewUrls.get(key);
    if (url) URL.revokeObjectURL(url);
    previewUrls.delete(key);
    const index = previewOrder.indexOf(key);
    if (index >= 0) previewOrder.splice(index, 1);
  }
}

export function destroyAllPdfDocuments(): void {
  for (const sourceId of [...documents.keys()]) destroyPdfDocument(sourceId);
  for (const url of previewUrls.values()) URL.revokeObjectURL(url);
  previewUrls.clear();
  previewOrder.length = 0;
}

async function withRenderSlot<T>(run: () => Promise<T>): Promise<T> {
  if (activeRenders >= MAX_CONCURRENT_RENDERS) {
    await new Promise<void>((resolve) => renderQueue.push(resolve));
  }
  activeRenders += 1;
  try {
    return await run();
  } finally {
    activeRenders -= 1;
    renderQueue.shift()?.();
  }
}

function cachePreview(key: string, url: string): void {
  const existing = previewUrls.get(key);
  if (existing) URL.revokeObjectURL(existing);
  previewUrls.set(key, url);
  const position = previewOrder.indexOf(key);
  if (position >= 0) previewOrder.splice(position, 1);
  previewOrder.push(key);

  while (previewOrder.length > MAX_PREVIEWS) {
    const oldest = previewOrder.shift();
    if (!oldest) break;
    const oldUrl = previewUrls.get(oldest);
    if (oldUrl) URL.revokeObjectURL(oldUrl);
    previewUrls.delete(oldest);
  }
}

function canvasToBlob(
  canvas: HTMLCanvasElement,
  type: string,
  quality?: number,
): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) resolve(blob);
        else reject(new Error("Could not encode the rendered page."));
      },
      type,
      quality,
    );
  });
}

export async function getPagePreviewUrl(
  sourceId: string,
  bytes: Uint8Array,
  pageIndex: number,
  rotation: number,
  width: number,
): Promise<string> {
  const key = `${sourceId}:${pageIndex}:${rotation}:${width}`;
  const cached = previewUrls.get(key);
  if (cached) {
    const position = previewOrder.indexOf(key);
    if (position >= 0) {
      previewOrder.splice(position, 1);
      previewOrder.push(key);
    }
    return cached;
  }

  return withRenderSlot(async () => {
    const pdf = await loadPdfDocument(sourceId, bytes);
    const page = await pdf.getPage(pageIndex + 1);
    const rotationAngle = (page.rotate + rotation) % 360;
    const baseViewport = page.getViewport({ scale: 1, rotation: rotationAngle });
    const scale = Math.max(0.05, width / baseViewport.width);
    const viewport = page.getViewport({ scale, rotation: rotationAngle });

    const canvas = window.document.createElement("canvas");
    canvas.width = Math.max(1, Math.floor(viewport.width));
    canvas.height = Math.max(1, Math.floor(viewport.height));
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Canvas is not available in this browser.");

    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    await page.render({ canvas, viewport }).promise;
    page.cleanup();

    const blob = await canvasToBlob(canvas, "image/jpeg", PREVIEW_QUALITY);
    const url = URL.createObjectURL(blob);
    cachePreview(key, url);
    return url;
  });
}

export async function getPageSize(
  sourceId: string,
  bytes: Uint8Array,
  pageIndex: number,
  rotation: number,
): Promise<{ width: number; height: number }> {
  const pdf = await loadPdfDocument(sourceId, bytes);
  const page = await pdf.getPage(pageIndex + 1);
  const viewport = page.getViewport({
    scale: 1,
    rotation: (page.rotate + rotation) % 360,
  });
  return { width: viewport.width, height: viewport.height };
}

export interface PageViewportInfo {
  width: number;
  height: number;
  /** pdf.js viewport transform (PDF user space to displayed page space). */
  transform: number[];
}

export async function getPageViewportInfo(
  sourceId: string,
  bytes: Uint8Array,
  pageIndex: number,
  rotation: number,
): Promise<PageViewportInfo> {
  const pdf = await loadPdfDocument(sourceId, bytes);
  const page = await pdf.getPage(pageIndex + 1);
  const viewport = page.getViewport({
    scale: 1,
    rotation: (page.rotate + rotation) % 360,
  });
  return {
    width: viewport.width,
    height: viewport.height,
    transform: viewport.transform,
  };
}

/**
 * Extracts editable text lines in unrotated PDF points. The page is read at
 * rotation 0 so edits stay glued to the page content if it is rotated later.
 */
export async function getEditableTextLines(
  sourceId: string,
  bytes: Uint8Array,
  pageIndex: number,
): Promise<EditableTextLine[]> {
  const pdf = await loadPdfDocument(sourceId, bytes);
  const page = await pdf.getPage(pageIndex + 1);
  const content = await page.getTextContent();
  const styles: Record<string, { fontFamily?: string }> = content.styles;
  const items = content.items.flatMap((item) =>
    "str" in item
      ? [
          {
            str: item.str,
            transform: item.transform,
            width: item.width,
            height: item.height,
            fontFamily: styles[item.fontName]?.fontFamily,
          },
        ]
      : [],
  );
  page.cleanup();
  return extractEditableTextLines(items);
}

export interface RenderedPage {
  blob: Blob;
  width: number;
  height: number;
}

export async function renderPageToBlob(
  sourceId: string,
  bytes: Uint8Array,
  pageIndex: number,
  rotation: number,
  dpi: number,
  format: "jpg" | "png",
  quality: number,
): Promise<RenderedPage> {
  return withRenderSlot(async () => {
    const pdf = await loadPdfDocument(sourceId, bytes);
    const page = await pdf.getPage(pageIndex + 1);
    const rotationAngle = (page.rotate + rotation) % 360;
    const baseViewport = page.getViewport({ scale: 1, rotation: rotationAngle });
    const desiredScale = dpi / 72;
    const maxScale = 8192 / Math.max(baseViewport.width, baseViewport.height);
    const scale = Math.max(0.05, Math.min(desiredScale, maxScale));
    const viewport = page.getViewport({ scale, rotation: rotationAngle });

    const canvas = window.document.createElement("canvas");
    canvas.width = Math.max(1, Math.floor(viewport.width));
    canvas.height = Math.max(1, Math.floor(viewport.height));
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Canvas is not available in this browser.");

    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    await page.render({ canvas, viewport }).promise;
    page.cleanup();

    const blob = await canvasToBlob(
      canvas,
      format === "png" ? "image/png" : "image/jpeg",
      quality,
    );

    return {
      blob,
      width: baseViewport.width,
      height: baseViewport.height,
    };
  });
}

export async function rasterizeWorkspacePages(
  sources: SourceDocument[],
  pages: WorkspacePage[],
  options: { dpi: number; quality: number; format: "jpg" | "png" },
  onProgress?: (progress: ProgressUpdate) => void,
  jobId?: string,
): Promise<RasterPage[]> {
  const byId = new Map(sources.map((source) => [source.id, source]));
  const rendered: RasterPage[] = [];

  try {
    for (let index = 0; index < pages.length; index += 1) {
      assertRenderNotCancelled(jobId);
      const page = pages[index];
      if (!page) continue;
      const source = byId.get(page.sourceId);
      if (!source) throw new Error("Missing source document.");

      const result = await renderPageToBlob(
        source.id,
        source.bytes,
        page.sourceIndex,
        page.rotation,
        options.dpi,
        options.format,
        options.quality,
      );

      const image: ImagePayload = {
        name: `${source.name}-${page.sourceIndex + 1}`,
        bytes: await result.blob.arrayBuffer(),
        type: options.format,
        width: result.width,
        height: result.height,
      };

      rendered.push({
        width: result.width,
        height: result.height,
        image,
      });

      onProgress?.({
        phase: "Rendering pages",
        completed: index + 1,
        total: pages.length,
      });
    }
  } finally {
    if (jobId) cancelledRenderJobs.delete(jobId);
  }

  return rendered;
}

export async function renderPagesToImages(
  sources: SourceDocument[],
  pages: WorkspacePage[],
  options: { dpi: number; quality: number; format: "jpg" | "png" },
  onProgress?: (progress: ProgressUpdate) => void,
  jobId?: string,
): Promise<Array<{ fileName: string; bytes: ArrayBuffer }>> {
  const byId = new Map(sources.map((source) => [source.id, source]));
  const outputs: Array<{ fileName: string; bytes: ArrayBuffer }> = [];

  try {
    for (let index = 0; index < pages.length; index += 1) {
      assertRenderNotCancelled(jobId);
      const page = pages[index];
      if (!page) continue;
      const source = byId.get(page.sourceId);
      if (!source) throw new Error("Missing source document.");

      const rendered = await renderPageToBlob(
        source.id,
        source.bytes,
        page.sourceIndex,
        page.rotation,
        options.dpi,
        options.format,
        options.quality,
      );

      const baseName = source.name.replace(/\.pdf$/i, "");
      outputs.push({
        fileName: `${baseName}-page-${page.sourceIndex + 1}.${options.format}`,
        bytes: await rendered.blob.arrayBuffer(),
      });

      onProgress?.({
        phase: "Rendering images",
        completed: index + 1,
        total: pages.length,
      });
    }
  } finally {
    if (jobId) cancelledRenderJobs.delete(jobId);
  }

  return outputs;
}

function annotationKind(annotation: Record<string, unknown>): FormFieldKind {
  if (annotation.fieldType === "Tx") return "text";
  if (annotation.fieldType === "Ch") {
    return annotation.combo === true ? "dropdown" : "option-list";
  }
  if (annotation.fieldType === "Btn") {
    return annotation.radioButton === true ? "radio" : "checkbox";
  }
  if (annotation.fieldType === "Sig") return "signature";
  return "unknown";
}

export async function getPageFormFields(
  sourceId: string,
  bytes: Uint8Array,
  pageIndex: number,
): Promise<FormField[]> {
  const pdf = await loadPdfDocument(sourceId, bytes);
  const page = await pdf.getPage(pageIndex + 1);
  const annotations = await page.getAnnotations({ intent: "display" });
  const viewport = page.getViewport({ scale: 1 });
  const fields: FormField[] = [];

  for (const item of annotations) {
    const annotation = item as Record<string, unknown>;
    if (annotation.subtype !== "Widget") continue;
    if (typeof annotation.fieldName !== "string" || !annotation.fieldName) {
      continue;
    }
    const rect = annotation.rect;
    if (!Array.isArray(rect) || rect.length !== 4) continue;
    if (rect.some((value) => typeof value !== "number")) continue;

    const [x1, y1] = viewport.convertToViewportPoint(
      rect[0] as number,
      rect[1] as number,
    );
    const [x2, y2] = viewport.convertToViewportPoint(
      rect[2] as number,
      rect[3] as number,
    );
    const x = Math.min(x1, x2) / viewport.width;
    const y = Math.min(y1, y2) / viewport.height;
    const width = Math.abs(x2 - x1) / viewport.width;
    const height = Math.abs(y2 - y1) / viewport.height;
    const kind = annotationKind(annotation);

    const rawOptions = Array.isArray(annotation.options)
      ? annotation.options
      : [];
    const options = rawOptions.flatMap((option) => {
      if (typeof option !== "object" || option === null) return [];
      const record = option as Record<string, unknown>;
      const value =
        typeof record.exportValue === "string"
          ? record.exportValue
          : typeof record.displayValue === "string"
            ? record.displayValue
            : "";
      if (!value) return [];
      return [
        {
          value,
          label:
            typeof record.displayValue === "string"
              ? record.displayValue
              : value,
        },
      ];
    });

    const rawValue =
      typeof annotation.fieldValue === "string"
        ? annotation.fieldValue
        : Array.isArray(annotation.fieldValue)
          ? annotation.fieldValue.join(", ")
          : "";

    fields.push({
      name: annotation.fieldName,
      kind,
      value: kind === "checkbox" ? (annotation.checked === true ? "true" : "") : rawValue,
      options,
      readOnly: annotation.readOnly === true,
      multiline: annotation.multiLine === true,
      rect: { x, y, width, height },
    });
  }

  return fields;
}
