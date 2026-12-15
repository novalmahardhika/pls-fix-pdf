import * as Comlink from "comlink";
import {
  PDFCheckBox,
  PDFDocument,
  PDFDropdown,
  PDFOptionList,
  PDFRadioGroup,
  PDFTextField,
  StandardFonts,
  degrees,
  rgb,
  type PDFFont,
  type PDFImage,
} from "pdf-lib";

import { anchorPoint } from "../lib/pdf/anchors";
import { signatureDrawRect } from "../lib/pdf/signature-placement";
import { PAGE_SIZES } from "../lib/config";
import type {
  ExportOptions,
  FormValue,
  ImagePayload,
  ImagesToPdfOptions,
  PageNumberOptions,
  PageSpec,
  PdfJob,
  PdfOutputPayload,
  PdfResult,
  PdfWorkerApi,
  ProgressUpdate,
  SignaturePlacement,
  SourcePayload,
  WatermarkOptions,
} from "../lib/pdf/worker-protocol";

const cancelled = new Set<string>();

function assertNotCancelled(jobId: string): void {
  if (cancelled.has(jobId)) throw new Error("cancelled");
}

function report(
  callback: ((progress: ProgressUpdate) => void) | undefined,
  phase: string,
  completed: number,
  total: number,
): void {
  callback?.({ phase, completed, total });
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

function makeOutput(
  bytes: Uint8Array,
  fileName: string,
  pageCount: number,
): PdfOutputPayload {
  return {
    fileName,
    bytes: toArrayBuffer(bytes),
    pageCount,
    size: bytes.byteLength,
  };
}

function hexToRgb(hex: string) {
  const value = Number.parseInt(hex.replace("#", ""), 16);
  if (!Number.isFinite(value)) return rgb(0.4, 0.4, 0.4);
  return rgb(
    ((value >> 16) & 255) / 255,
    ((value >> 8) & 255) / 255,
    (value & 255) / 255,
  );
}

async function loadSourceDocs(
  sources: SourcePayload[],
  jobId: string,
  onProgress?: (progress: ProgressUpdate) => void,
): Promise<Map<string, PDFDocument>> {
  const docs = new Map<string, PDFDocument>();
  for (let index = 0; index < sources.length; index += 1) {
    assertNotCancelled(jobId);
    const source = sources[index];
    if (!source) continue;
    docs.set(
      source.id,
      await PDFDocument.load(source.bytes, { updateMetadata: false }),
    );
    report(onProgress, "Opening documents", index + 1, sources.length);
  }
  return docs;
}

async function buildDocument(
  sourceDocs: Map<string, PDFDocument>,
  pages: PageSpec[],
  jobId: string,
  onProgress?: (progress: ProgressUpdate) => void,
): Promise<PDFDocument> {
  const output = await PDFDocument.create();
  const copied = new Map<string, ReturnType<PDFDocument["getPages"]>>();

  for (let index = 0; index < pages.length; index += 1) {
    assertNotCancelled(jobId);
    const spec = pages[index];
    if (!spec) continue;

    const source = sourceDocs.get(spec.sourceId);
    if (!source) throw new Error(`Missing source document ${spec.sourceId}`);

    let sourcePages = copied.get(spec.sourceId);
    if (!sourcePages) {
      sourcePages = await output.copyPages(source, source.getPageIndices());
      copied.set(spec.sourceId, sourcePages);
    }

    const page = sourcePages[spec.pageIndex];
    if (!page) throw new Error(`Missing page ${spec.pageIndex + 1}`);

    if (spec.rotation !== 0) {
      page.setRotation(
        degrees((page.getRotation().angle + spec.rotation + 360) % 360),
      );
    }

    output.addPage(page);
    if (index % 8 === 0 || index === pages.length - 1) {
      report(onProgress, "Building pages", index + 1, pages.length);
    }
  }

  return output;
}

function applyMetadata(
  document: PDFDocument,
  options: ExportOptions,
  stripMetadata = false,
): void {
  document.setProducer("Pls Fix PDF");
  document.setCreator("Pls Fix PDF");
  document.setModificationDate(new Date());

  if (stripMetadata) {
    document.setAuthor("");
    document.setSubject("");
    document.setKeywords([]);
    document.setTitle(options.title ?? "");
    return;
  }

  if (options.title) document.setTitle(options.title);
}

async function saveDocument(
  document: PDFDocument,
  fileName: string,
  pageCount: number,
): Promise<PdfOutputPayload> {
  const bytes = await document.save({
    useObjectStreams: true,
    addDefaultPage: false,
  });
  return makeOutput(bytes, fileName, pageCount);
}

function pdfName(baseName: string, suffix = ""): string {
  return `${baseName}${suffix}.pdf`;
}

async function embedImage(
  document: PDFDocument,
  image: ImagePayload,
): Promise<PDFImage> {
  return image.type === "jpg"
    ? document.embedJpg(image.bytes)
    : document.embedPng(image.bytes);
}

function resolveTargets(targets: number[], total: number): number[] {
  if (targets.length === 0) {
    return Array.from({ length: total }, (_, index) => index);
  }
  return targets.filter((index) => index >= 0 && index < total);
}

async function runExport(
  job: Extract<PdfJob, { kind: "export" }>,
  onProgress?: (progress: ProgressUpdate) => void,
): Promise<PdfResult> {
  const docs = await loadSourceDocs(job.sources, job.id, onProgress);
  const output = await buildDocument(docs, job.pages, job.id, onProgress);
  applyMetadata(output, job.options);
  report(onProgress, "Writing PDF", job.pages.length, job.pages.length);
  const file = await saveDocument(
    output,
    pdfName(job.options.baseName),
    job.pages.length,
  );
  return { outputs: [file] };
}

async function runSplit(
  job: Extract<PdfJob, { kind: "split" }>,
  onProgress?: (progress: ProgressUpdate) => void,
): Promise<PdfResult> {
  const docs = await loadSourceDocs(job.sources, job.id, onProgress);
  const outputs: PdfOutputPayload[] = [];

  for (let index = 0; index < job.groups.length; index += 1) {
    assertNotCancelled(job.id);
    const group = job.groups[index];
    if (!group) continue;
    const output = await buildDocument(docs, group, job.id, undefined);
    applyMetadata(output, job.options);
    const file = await saveDocument(
      output,
      pdfName(job.options.baseName, `-part-${index + 1}`),
      group.length,
    );
    outputs.push(file);
    report(onProgress, "Splitting document", index + 1, job.groups.length);
  }

  return { outputs };
}

async function runOptimize(
  job: Extract<PdfJob, { kind: "optimize" }>,
  onProgress?: (progress: ProgressUpdate) => void,
): Promise<PdfResult> {
  const docs = await loadSourceDocs(job.sources, job.id, onProgress);
  const output = await buildDocument(docs, job.pages, job.id, onProgress);
  applyMetadata(output, job.options, true);
  const optimized = await saveDocument(
    output,
    pdfName(job.options.baseName),
    job.pages.length,
  );

  const onlySource = job.sources[0];
  const untouched =
    job.sources.length === 1 &&
    onlySource !== undefined &&
    job.pages.length === onlySource.pageCount &&
    job.pages.every(
      (page, index) =>
        page.sourceId === onlySource.id &&
        page.pageIndex === index &&
        page.rotation === 0,
    );

  if (
    job.options.keepIfLarger &&
    untouched &&
    onlySource &&
    optimized.size >= onlySource.bytes.byteLength
  ) {
    return {
      outputs: [
        makeOutput(
          new Uint8Array(onlySource.bytes),
          pdfName(job.options.baseName),
          onlySource.pageCount,
        ),
      ],
    };
  }

  return { outputs: [optimized] };
}

async function runAssembleRaster(
  job: Extract<PdfJob, { kind: "assemble-raster" }>,
  onProgress?: (progress: ProgressUpdate) => void,
): Promise<PdfResult> {
  const output = await PDFDocument.create();

  for (let index = 0; index < job.pages.length; index += 1) {
    assertNotCancelled(job.id);
    const pageData = job.pages[index];
    if (!pageData) continue;
    const page = output.addPage([pageData.width, pageData.height]);
    const image = await embedImage(output, pageData.image);
    page.drawImage(image, {
      x: 0,
      y: 0,
      width: pageData.width,
      height: pageData.height,
    });
    report(onProgress, "Assembling PDF", index + 1, job.pages.length);
  }

  applyMetadata(output, job.options, true);
  const file = await saveDocument(
    output,
    pdfName(job.options.baseName),
    job.pages.length,
  );
  return { outputs: [file] };
}

async function runImagesToPdf(
  job: Extract<PdfJob, { kind: "images-to-pdf" }>,
  onProgress?: (progress: ProgressUpdate) => void,
): Promise<PdfResult> {
  const output = await PDFDocument.create();
  const options = job.options;

  for (let index = 0; index < job.images.length; index += 1) {
    assertNotCancelled(job.id);
    const imageData = job.images[index];
    if (!imageData) continue;

    const image = await embedImage(output, imageData);
    const { width, height } = pageDimensions(imageData, options);
    const page = output.addPage([width, height]);

    page.drawRectangle({
      x: 0,
      y: 0,
      width,
      height,
      color: rgb(1, 1, 1),
    });

    const contentWidth = Math.max(1, width - options.margin * 2);
    const contentHeight = Math.max(1, height - options.margin * 2);
    const scale = Math.min(
      contentWidth / image.width,
      contentHeight / image.height,
    );
    const drawWidth = image.width * scale;
    const drawHeight = image.height * scale;

    page.drawImage(image, {
      x: (width - drawWidth) / 2,
      y: (height - drawHeight) / 2,
      width: drawWidth,
      height: drawHeight,
    });

    report(onProgress, "Building PDF", index + 1, job.images.length);
  }

  applyMetadata(output, { baseName: options.baseName });
  const file = await saveDocument(
    output,
    pdfName(options.baseName),
    job.images.length,
  );
  return { outputs: [file] };
}

function pageDimensions(
  image: ImagePayload,
  options: ImagesToPdfOptions,
): { width: number; height: number } {
  const landscape =
    options.orientation === "landscape" ||
    (options.orientation === "auto" && image.width > image.height);

  if (options.pageSize === "fit") {
    const longSide = 792;
    const shortSide = 612;
    const width = landscape ? longSide : shortSide;
    const height = landscape ? shortSide : longSide;
    return { width, height };
  }

  const base = PAGE_SIZES[options.pageSize];
  return landscape
    ? { width: base.height, height: base.width }
    : { width: base.width, height: base.height };
}

async function applyWatermark(
  document: PDFDocument,
  options: WatermarkOptions,
  jobId: string,
  onProgress?: (progress: ProgressUpdate) => void,
): Promise<void> {
  const pages = document.getPages();
  const targets = resolveTargets(options.targetPages, pages.length);
  const color = hexToRgb(options.color);
  let font: PDFFont | null = null;
  let image: PDFImage | null = null;

  if (options.kind === "text") {
    font = await document.embedFont(StandardFonts.HelveticaBold);
  } else if (options.image) {
    image = await embedImage(document, options.image);
  }

  for (let position = 0; position < targets.length; position += 1) {
    assertNotCancelled(jobId);
    const index = targets[position];
    if (index === undefined) continue;
    const page = pages[index];
    if (!page) continue;
    const { width, height } = page.getSize();

    if (options.kind === "text" && font && options.text.trim()) {
      const text = options.text.trim();
      const textWidth = font.widthOfTextAtSize(text, options.fontSize);
      const textHeight = font.heightAtSize(options.fontSize);

      if (options.tile) {
        const stepX = Math.max(textWidth + options.tileGap, 40);
        const stepY = Math.max(textHeight + options.tileGap, 40);
        let lines = 0;
        for (
          let y = options.margin;
          y <= height - options.margin && lines < 60;
          y += stepY
        ) {
          lines += 1;
          for (
            let x = options.margin;
            x <= width - options.margin && x < width;
            x += stepX
          ) {
            page.drawText(text, {
              x,
              y,
              size: options.fontSize,
              font,
              color,
              opacity: options.opacity,
              rotate: degrees(options.rotation),
            });
          }
        }
      } else {
        const point = anchorPoint(
          options.anchor,
          { width, height },
          { width: textWidth, height: textHeight },
          options.margin,
        );
        page.drawText(text, {
          x: point.x,
          y: point.y,
          size: options.fontSize,
          font,
          color,
          opacity: options.opacity,
          rotate: degrees(options.rotation),
        });
      }
    } else if (image) {
      const imageWidth = width * options.scale;
      const imageHeight = (image.height / image.width) * imageWidth;
      const point = anchorPoint(
        options.anchor,
        { width, height },
        { width: imageWidth, height: imageHeight },
        options.margin,
      );
      page.drawImage(image, {
        x: point.x,
        y: point.y,
        width: imageWidth,
        height: imageHeight,
        opacity: options.opacity,
      });
    }

    report(onProgress, "Applying watermark", position + 1, targets.length);
  }
}

async function applyPageNumbers(
  document: PDFDocument,
  options: PageNumberOptions,
  jobId: string,
  onProgress?: (progress: ProgressUpdate) => void,
): Promise<void> {
  const pages = document.getPages();
  const resolvedTargets = resolveTargets(options.targetPages, pages.length);
  const targets = options.skipFirst
    ? resolvedTargets.slice(1)
    : resolvedTargets;
  const font = await document.embedFont(StandardFonts.Helvetica);
  const color = hexToRgb(options.color);
  const total = pages.length;

  for (let position = 0; position < targets.length; position += 1) {
    assertNotCancelled(jobId);
    const index = targets[position];
    if (index === undefined) continue;
    const page = pages[index];
    if (!page) continue;

    const number = options.startAt + position;
    const text = options.format
      .replaceAll("{n}", String(number))
      .replaceAll("{total}", String(total));
    if (!text.trim()) continue;

    const width = font.widthOfTextAtSize(text, options.fontSize);
    const height = font.heightAtSize(options.fontSize);
    const { width: pageWidth, height: pageHeight } = page.getSize();
    const point = anchorPoint(
      options.anchor,
      { width: pageWidth, height: pageHeight },
      { width, height },
      options.margin,
    );

    page.drawText(text, {
      x: point.x,
      y: point.y,
      size: options.fontSize,
      font,
      color,
    });

    report(onProgress, "Adding page numbers", position + 1, targets.length);
  }
}

async function applySignatures(
  document: PDFDocument,
  signatures: SignaturePlacement[],
  jobId: string,
  onProgress?: (progress: ProgressUpdate) => void,
): Promise<void> {
  const pages = document.getPages();
  const embedded = new Map<string, PDFImage>();

  for (let position = 0; position < signatures.length; position += 1) {
    assertNotCancelled(jobId);
    const placement = signatures[position];
    if (!placement) continue;
    const page = pages[placement.pageIndex];
    if (!page) continue;

    let image = embedded.get(placement.image.name);
    if (!image) {
      image = await embedImage(document, placement.image);
      embedded.set(placement.image.name, image);
    }

    const { width, height } = page.getSize();
    const rect = signatureDrawRect({
      pageWidth: width,
      pageHeight: height,
      rotation: page.getRotation().angle,
      xRatio: placement.xRatio,
      yRatio: placement.yRatio,
      widthRatio: placement.widthRatio,
      imageWidth: image.width,
      imageHeight: image.height,
    });

    page.drawImage(image, {
      x: rect.x,
      y: rect.y,
      width: rect.width,
      height: rect.height,
      rotate: degrees(rect.rotation),
      opacity: placement.opacity,
    });

    report(onProgress, "Placing signatures", position + 1, signatures.length);
  }
}

function applyFormValues(
  document: PDFDocument,
  values: Record<string, FormValue>,
): number {
  const form = document.getForm();
  let filled = 0;

  for (const [name, value] of Object.entries(values)) {
    const field = form.getFieldMaybe(name);
    if (!field) continue;

    if (field instanceof PDFTextField) {
      field.setText(typeof value === "string" ? value : String(value));
      filled += 1;
    } else if (field instanceof PDFCheckBox) {
      if (value === true || value === "true") field.check();
      else field.uncheck();
      filled += 1;
    } else if (field instanceof PDFRadioGroup) {
      if (typeof value === "string" && value) {
        field.select(value);
        filled += 1;
      }
    } else if (field instanceof PDFDropdown) {
      const selected = (Array.isArray(value) ? value : [String(value)]).filter(
        Boolean,
      );
      if (selected.length > 0) {
        field.select(selected);
        filled += 1;
      }
    } else if (field instanceof PDFOptionList) {
      const selected = (Array.isArray(value) ? value : [String(value)]).filter(
        Boolean,
      );
      if (selected.length > 0) {
        field.select(selected);
        filled += 1;
      }
    }
  }

  return filled;
}

async function runFillForm(
  job: Extract<PdfJob, { kind: "fill-form" }>,
  onProgress?: (progress: ProgressUpdate) => void,
): Promise<PdfResult> {
  const document = await PDFDocument.load(job.source.bytes, {
    updateMetadata: false,
  });
  const filled = applyFormValues(document, job.values);
  report(onProgress, "Filling form fields", filled, filled);

  const form = document.getForm();
  if (job.flatten) {
    form.flatten({ updateFieldAppearances: true });
  }

  const preservesOrder =
    job.pages.length === document.getPageCount() &&
    job.pages.every(
      (page, index) =>
        page.sourceId === job.source.id &&
        page.pageIndex === index &&
        page.rotation === 0,
    );

  if (!job.flatten && !preservesOrder) {
    throw new Error(
      "Enable flatten to change page order while filling a form.",
    );
  }

  applyMetadata(document, job.options);

  if (job.flatten) {
    const docs = new Map<string, PDFDocument>([[job.source.id, document]]);
    const output = await buildDocument(docs, job.pages, job.id, onProgress);
    applyMetadata(output, job.options);
    const file = await saveDocument(
      output,
      pdfName(job.options.baseName),
      job.pages.length,
    );
    return { outputs: [file] };
  }

  const file = await saveDocument(
    document,
    pdfName(job.options.baseName),
    document.getPageCount(),
  );
  return { outputs: [file] };
}

async function runJob(
  job: PdfJob,
  onProgress?: (progress: ProgressUpdate) => void,
): Promise<PdfResult> {
  cancelled.delete(job.id);

  try {
    switch (job.kind) {
      case "export":
        return await runExport(job, onProgress);
      case "split":
        return await runSplit(job, onProgress);
      case "optimize":
        return await runOptimize(job, onProgress);
      case "assemble-raster":
        return await runAssembleRaster(job, onProgress);
      case "images-to-pdf":
        return await runImagesToPdf(job, onProgress);
      case "watermark": {
        const docs = await loadSourceDocs(job.sources, job.id, onProgress);
        const document = await buildDocument(
          docs,
          job.pages,
          job.id,
          onProgress,
        );
        await applyWatermark(document, job.options, job.id, onProgress);
        applyMetadata(document, job.options);
        const file = await saveDocument(
          document,
          pdfName(job.options.baseName),
          job.pages.length,
        );
        return { outputs: [file] };
      }
      case "page-numbers": {
        const docs = await loadSourceDocs(job.sources, job.id, onProgress);
        const document = await buildDocument(
          docs,
          job.pages,
          job.id,
          onProgress,
        );
        await applyPageNumbers(document, job.options, job.id, onProgress);
        applyMetadata(document, job.options);
        const file = await saveDocument(
          document,
          pdfName(job.options.baseName),
          job.pages.length,
        );
        return { outputs: [file] };
      }
      case "sign": {
        const docs = await loadSourceDocs(job.sources, job.id, onProgress);
        const document = await buildDocument(
          docs,
          job.pages,
          job.id,
          onProgress,
        );
        await applySignatures(document, job.signatures, job.id, onProgress);
        applyMetadata(document, job.options);
        const file = await saveDocument(
          document,
          pdfName(job.options.baseName),
          job.pages.length,
        );
        return { outputs: [file] };
      }
      case "fill-form":
        return await runFillForm(job, onProgress);
      default: {
        const exhaustive: never = job;
        throw new Error(`Unsupported job: ${String(exhaustive)}`);
      }
    }
  } finally {
    cancelled.delete(job.id);
  }
}

const api: PdfWorkerApi = {
  async process(job, onProgress) {
    const result = await runJob(job, onProgress);
    return Comlink.transfer(
      result,
      result.outputs.map((output) => output.bytes),
    );
  },
  cancel(jobId) {
    cancelled.add(jobId);
  },
};

Comlink.expose(api);
