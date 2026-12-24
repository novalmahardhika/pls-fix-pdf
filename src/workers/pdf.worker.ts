import * as Comlink from "comlink";
import {
  PDFCheckBox,
  PDFDocument,
  PDFDropdown,
  PDFName,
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
import {
  clampFontSize,
  coverRectForLine,
  normalizeEditText,
  type EditStyle,
} from "../lib/edit/pdf-edit";
import { isUntouchedSingleSource, shouldKeepOriginal } from "../lib/pdf/optimize";
import { buildPptx } from "../lib/office/pptx-writer";
import { renderPptxToPdf } from "../lib/office/pptx-render";
import { sanitizePdfText, wrapText } from "../lib/office/word-layout";
import type { DocxBlock, DocxRunData } from "../lib/office/types";
import { signatureDrawRect } from "../lib/pdf/signature-placement";
import { PAGE_SIZES } from "../lib/config";
import type {
  ExportOptions,
  FormValue,
  ImagePayload,
  ImagesToPdfOptions,
  PageNumberOptions,
  PageSpec,
  PageTextEdit,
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
  keptOriginal = false,
): PdfOutputPayload {
  return {
    fileName,
    bytes: toArrayBuffer(bytes),
    pageCount,
    size: bytes.byteLength,
    ...(keptOriginal ? { keptOriginal: true } : {}),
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
    // Drop the XMP metadata stream as well, so in-place optimization does not
    // leave the original metadata behind.
    document.catalog.delete(PDFName.of("Metadata"));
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
  const untouched = isUntouchedSingleSource(
    job.sources,
    job.pages,
    (page) => page.pageIndex,
  );

  let optimized: PdfOutputPayload;

  if (untouched) {
    assertNotCancelled(job.id);
    report(onProgress, "Opening documents", 1, 1);
    // Saving the original document in place preserves form fields, links,
    // outlines, and other catalog-level data that page copying would drop.
    const document = await PDFDocument.load(untouched.bytes, {
      updateMetadata: false,
    });
    applyMetadata(document, job.options, true);
    assertNotCancelled(job.id);
    report(onProgress, "Writing PDF", job.pages.length, job.pages.length);
    optimized = await saveDocument(
      document,
      pdfName(job.options.baseName),
      job.pages.length,
    );
  } else {
    const docs = await loadSourceDocs(job.sources, job.id, onProgress);
    const output = await buildDocument(docs, job.pages, job.id, onProgress);
    applyMetadata(output, job.options, true);
    optimized = await saveDocument(
      output,
      pdfName(job.options.baseName),
      job.pages.length,
    );
  }

  if (
    untouched &&
    shouldKeepOriginal({
      keepIfLarger: job.options.keepIfLarger,
      originalBytes: untouched.bytes.byteLength,
      outputBytes: optimized.size,
    })
  ) {
    return {
      outputs: [
        makeOutput(
          new Uint8Array(untouched.bytes),
          pdfName(job.options.baseName),
          untouched.pageCount,
          true,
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

function standardFontForStyle(style: EditStyle): StandardFonts {
  if (style.family === "times") {
    if (style.bold && style.italic) return StandardFonts.TimesRomanBoldItalic;
    if (style.bold) return StandardFonts.TimesRomanBold;
    if (style.italic) return StandardFonts.TimesRomanItalic;
    return StandardFonts.TimesRoman;
  }
  if (style.family === "courier") {
    if (style.bold && style.italic) return StandardFonts.CourierBoldOblique;
    if (style.bold) return StandardFonts.CourierBold;
    if (style.italic) return StandardFonts.CourierOblique;
    return StandardFonts.Courier;
  }
  if (style.bold && style.italic) return StandardFonts.HelveticaBoldOblique;
  if (style.bold) return StandardFonts.HelveticaBold;
  if (style.italic) return StandardFonts.HelveticaOblique;
  return StandardFonts.Helvetica;
}

async function applyTextEdits(
  document: PDFDocument,
  edits: PageTextEdit[],
  jobId: string,
  onProgress?: (progress: ProgressUpdate) => void,
): Promise<void> {
  const pages = document.getPages();
  const fonts = new Map<string, PDFFont>();

  for (let position = 0; position < edits.length; position += 1) {
    assertNotCancelled(jobId);
    const edit = edits[position];
    if (!edit) continue;
    const page = pages[edit.pageIndex];
    if (!page) continue;

    const fontSize = clampFontSize(edit.style.fontSize);
    const text = normalizeEditText(edit.text);

    if (edit.kind === "replace" && edit.style.coverColor) {
      const cover = coverRectForLine(
        { x: edit.x, y: edit.y, width: edit.width, height: edit.height },
        fontSize,
      );
      page.drawRectangle({
        x: cover.x,
        y: cover.y,
        width: cover.width,
        height: cover.height,
        color: hexToRgb(edit.style.coverColor),
      });
    }

    if (text) {
      const key = `${edit.style.family}:${edit.style.bold ? "b" : ""}${edit.style.italic ? "i" : ""}`;
      let font = fonts.get(key);
      if (!font) {
        font = await document.embedFont(standardFontForStyle(edit.style));
        fonts.set(key, font);
      }
      page.drawText(text, {
        x: edit.x,
        y: edit.y,
        size: fontSize,
        font,
        color: hexToRgb(edit.style.color),
      });
    }

    report(onProgress, "Applying text edits", position + 1, edits.length);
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

interface StyledPiece {
  text: string;
  bold: boolean;
  italic: boolean;
  underline: boolean;
  whitespace: boolean;
  newline: boolean;
}

function runPiecesFromBlock(runs: DocxRunData[]): StyledPiece[] {
  const pieces: StyledPiece[] = [];
  for (const run of runs) {
    const sanitized = sanitizePdfText(run.text);
    const segments = sanitized.split("\n");
    segments.forEach((segment, segmentIndex) => {
      if (segmentIndex > 0) {
        pieces.push({
          text: "",
          bold: Boolean(run.bold),
          italic: Boolean(run.italic),
          underline: Boolean(run.underline),
          whitespace: false,
          newline: true,
        });
      }
      for (const part of segment.split(/(\s+)/)) {
        if (!part) continue;
        pieces.push({
          text: part,
          bold: Boolean(run.bold),
          italic: Boolean(run.italic),
          underline: Boolean(run.underline),
          whitespace: /^\s+$/.test(part),
          newline: false,
        });
      }
    });
  }
  return pieces;
}

async function runDocxToPdf(
  job: Extract<PdfJob, { kind: "docx-to-pdf" }>,
  onProgress?: (progress: ProgressUpdate) => void,
): Promise<PdfResult> {
  const output = await PDFDocument.create();
  const fonts = {
    regular: await output.embedFont(StandardFonts.Helvetica),
    bold: await output.embedFont(StandardFonts.HelveticaBold),
    italic: await output.embedFont(StandardFonts.HelveticaOblique),
    boldItalic: await output.embedFont(StandardFonts.HelveticaBoldOblique),
  };
  const fontFor = (style: { bold?: boolean; italic?: boolean }): PDFFont => {
    if (style.bold && style.italic) return fonts.boldItalic;
    if (style.bold) return fonts.bold;
    if (style.italic) return fonts.italic;
    return fonts.regular;
  };

  const size = PAGE_SIZES[job.options.pageSize] ?? PAGE_SIZES.a4;
  const margin = Math.max(18, Math.min(120, job.options.margin));
  const contentWidth = Math.max(72, size.width - margin * 2);
  const textColor = rgb(0.1, 0.1, 0.1);
  const gridColor = rgb(0.78, 0.78, 0.78);

  let page = output.addPage([size.width, size.height]);
  let cursorY = size.height - margin;

  const newPage = () => {
    page = output.addPage([size.width, size.height]);
    cursorY = size.height - margin;
  };
  const ensureSpace = (needed: number) => {
    if (cursorY - needed < margin) newPage();
  };

  const measurePieces = (pieces: StyledPiece[], fontSize: number): number =>
    pieces.reduce(
      (total, piece) =>
        total +
        (piece.newline
          ? 0
          : fontFor(piece).widthOfTextAtSize(piece.text, fontSize)),
      0,
    );

  const drawStyledLine = (
    pieces: StyledPiece[],
    fontSize: number,
    xStart: number,
    baselineY: number,
  ): void => {
    let x = xStart;
    for (const piece of pieces) {
      if (!piece.text) continue;
      const font = fontFor(piece);
      page.drawText(piece.text, {
        x,
        y: baselineY,
        size: fontSize,
        font,
        color: textColor,
      });
      const width = font.widthOfTextAtSize(piece.text, fontSize);
      if (piece.underline) {
        page.drawLine({
          start: { x, y: baselineY - 1.5 },
          end: { x: x + width, y: baselineY - 1.5 },
          thickness: 0.6,
          color: textColor,
        });
      }
      x += width;
    }
  };

  const drawParagraph = (
    block: Extract<DocxBlock, { type: "paragraph" }>,
  ): void => {
    const headingSize =
      block.heading === 1 ? 20 : block.heading === 2 ? 16 : 13;
    const fontSize = block.heading ? headingSize : 11;
    const lineHeight = fontSize * 1.4;
    const indent = block.list ? 16 : 0;
    const maxWidth = Math.max(24, contentWidth - indent);
    const pieces = runPiecesFromBlock(block.runs);

    if (block.heading) {
      if (cursorY < size.height - margin - 1) {
        cursorY -= block.heading === 1 ? 8 : 5;
      }
    }

    const lines: StyledPiece[][] = [];
    let line: StyledPiece[] = [];

    const flushLine = () => {
      while (line.length > 0 && line[line.length - 1]?.whitespace) {
        line.pop();
      }
      lines.push(line);
      line = [];
    };

    const pushLongWord = (piece: StyledPiece) => {
      const font = fontFor(piece);
      let chunk = "";
      for (const char of piece.text) {
        if (
          chunk.length > 0 &&
          font.widthOfTextAtSize(chunk + char, fontSize) > maxWidth
        ) {
          line.push({ ...piece, text: chunk, whitespace: false });
          flushLine();
          chunk = char;
        } else {
          chunk += char;
        }
      }
      if (chunk) line.push({ ...piece, text: chunk, whitespace: false });
    };

    for (const piece of pieces) {
      if (piece.newline) {
        flushLine();
        continue;
      }
      if (piece.whitespace) {
        if (line.length > 0) line.push(piece);
        continue;
      }
      const pieceWidth = fontFor(piece).widthOfTextAtSize(
        piece.text,
        fontSize,
      );
      const lineWidth = measurePieces(line, fontSize);
      if (line.length === 0) {
        if (pieceWidth > maxWidth) pushLongWord(piece);
        else line.push(piece);
      } else if (lineWidth + pieceWidth <= maxWidth) {
        line.push(piece);
      } else {
        flushLine();
        if (pieceWidth > maxWidth) pushLongWord(piece);
        else line.push(piece);
      }
    }
    if (line.length > 0 || lines.length === 0) flushLine();

    let firstLine = true;
    for (const currentLine of lines) {
      ensureSpace(lineHeight);
      const baseline = cursorY - fontSize;
      const lineWidth = measurePieces(currentLine, fontSize);
      let offset = 0;
      if (block.alignment === "center") {
        offset = Math.max(0, (maxWidth - lineWidth) / 2);
      } else if (block.alignment === "right") {
        offset = Math.max(0, maxWidth - lineWidth);
      }
      if (block.list && firstLine) {
        page.drawText("-", {
          x: margin + 2,
          y: baseline,
          size: fontSize,
          font: fonts.regular,
          color: textColor,
        });
      }
      drawStyledLine(
        currentLine,
        fontSize,
        margin + indent + offset,
        baseline,
      );
      cursorY -= lineHeight;
      firstLine = false;
    }

    cursorY -= block.heading ? 8 : 5;
  };

  const drawTable = (block: Extract<DocxBlock, { type: "table" }>): void => {
    const columns = block.rows.reduce(
      (count, row) => Math.max(count, row.length),
      0,
    );
    if (columns === 0) return;
    const columnWidth = contentWidth / columns;
    const padding = 5;
    const fontSize = 9.5;
    const lineHeight = 12.5;
    const cellTextWidth = Math.max(12, columnWidth - padding * 2);

    for (const row of block.rows) {
      assertNotCancelled(job.id);
      const cells: Array<{ lines: string[]; bold: boolean }> = [];
      let maxLines = 1;
      for (let column = 0; column < columns; column += 1) {
        const runs = row[column] ?? [];
        const text = runs
          .map((run) => sanitizePdfText(run.text))
          .join("");
        const bold =
          runs.length > 0 &&
          runs.every((run) => run.bold || run.text.trim().length === 0);
        const font = bold ? fonts.bold : fonts.regular;
        const lines = wrapText(text, cellTextWidth, (value) =>
          font.widthOfTextAtSize(value, fontSize),
        );
        maxLines = Math.max(maxLines, lines.length);
        cells.push({ lines, bold });
      }
      const rowHeight = Math.max(18, maxLines * lineHeight + padding * 2);
      ensureSpace(rowHeight);
      const rowTop = cursorY;

      for (let column = 0; column < columns; column += 1) {
        const cell = cells[column];
        const x = margin + column * columnWidth;
        page.drawRectangle({
          x,
          y: rowTop - rowHeight,
          width: columnWidth,
          height: rowHeight,
          borderColor: gridColor,
          borderWidth: 0.5,
        });
        if (!cell) continue;
        const font = cell.bold ? fonts.bold : fonts.regular;
        let baseline = rowTop - padding - fontSize + 1;
        for (const textLine of cell.lines) {
          if (textLine) {
            page.drawText(textLine, {
              x: x + padding,
              y: baseline,
              size: fontSize,
              font,
              color: textColor,
            });
          }
          baseline -= lineHeight;
        }
      }
      cursorY -= rowHeight;
    }
    cursorY -= 8;
  };

  for (let index = 0; index < job.blocks.length; index += 1) {
    assertNotCancelled(job.id);
    const block = job.blocks[index];
    if (!block) continue;
    if (block.type === "paragraph") drawParagraph(block);
    else drawTable(block);
    report(
      onProgress,
      "Laying out document",
      index + 1,
      job.blocks.length,
    );
  }

  applyMetadata(output, {
    ...job.options,
    title: job.options.baseName,
  });
  const file = await saveDocument(
    output,
    pdfName(job.options.baseName),
    output.getPageCount(),
  );
  return { outputs: [file] };
}

async function runPdfToPptx(
  job: Extract<PdfJob, { kind: "pdf-to-pptx" }>,
  onProgress?: (progress: ProgressUpdate) => void,
): Promise<PdfResult> {
  assertNotCancelled(job.id);
  if (job.pages.length === 0) {
    throw new Error("Add at least one page to build a PowerPoint file.");
  }
  const bytes = buildPptx(
    job.pages.map((page) => ({
      width: page.width,
      height: page.height,
      image: {
        type: page.image.type,
        bytes: page.image.bytes,
        width: page.image.width,
        height: page.image.height,
      },
    })),
  );
  report(
    onProgress,
    "Building PowerPoint",
    job.pages.length,
    job.pages.length,
  );
  const file = makeOutput(
    bytes,
    `${job.options.baseName}.pptx`,
    job.pages.length,
  );
  return { outputs: [file] };
}

async function runPptxToPdf(
  job: Extract<PdfJob, { kind: "pptx-to-pdf" }>,
  onProgress?: (progress: ProgressUpdate) => void,
): Promise<PdfResult> {
  const output = await PDFDocument.create();
  await renderPptxToPdf(output, job.presentation, {
    assertNotCancelled: () => assertNotCancelled(job.id),
    reportSlide: (completed, total) =>
      report(onProgress, "Laying out slides", completed, total),
  });
  applyMetadata(output, {
    ...job.options,
    title: job.options.baseName,
  });
  const file = await saveDocument(
    output,
    pdfName(job.options.baseName),
    output.getPageCount(),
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
      case "edit-text": {
        const docs = await loadSourceDocs(job.sources, job.id, onProgress);
        const document = await buildDocument(
          docs,
          job.pages,
          job.id,
          onProgress,
        );
        await applyTextEdits(document, job.edits, job.id, onProgress);
        applyMetadata(document, job.options);
        const file = await saveDocument(
          document,
          pdfName(job.options.baseName),
          job.pages.length,
        );
        return { outputs: [file] };
      }
      case "docx-to-pdf":
        return await runDocxToPdf(job, onProgress);
      case "pdf-to-pptx":
        return await runPdfToPptx(job, onProgress);
      case "pptx-to-pdf":
        return await runPptxToPdf(job, onProgress);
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
