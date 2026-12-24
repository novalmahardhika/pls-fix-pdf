import {
  PDFDocument,
  StandardFonts,
  clip,
  closePath,
  degrees,
  endPath,
  lineTo,
  moveTo,
  popGraphicsState,
  pushGraphicsState,
  rgb,
  rotateDegrees,
  translate,
  type Color,
  type PDFFont,
  type PDFImage,
  type PDFPage,
} from "pdf-lib";

import type {
  PptxAlignment,
  PptxBox,
  PptxElement,
  PptxFontFamily,
  PptxImageElement,
  PptxParagraph,
  PptxPresentation,
  PptxShapeElement,
  PptxTableElement,
  PptxTextBody,
  PptxTextRun,
} from "./pptx-types";
import { sanitizePdfText } from "./word-layout";

export interface PptxRenderHooks {
  assertNotCancelled: () => void;
  reportSlide: (completed: number, total: number) => void;
}

interface FontVariant {
  regular: StandardFonts;
  bold: StandardFonts;
  italic: StandardFonts;
  boldItalic: StandardFonts;
}

const FONT_VARIANTS: Record<PptxFontFamily, FontVariant> = {
  sans: {
    regular: StandardFonts.Helvetica,
    bold: StandardFonts.HelveticaBold,
    italic: StandardFonts.HelveticaOblique,
    boldItalic: StandardFonts.HelveticaBoldOblique,
  },
  serif: {
    regular: StandardFonts.TimesRoman,
    bold: StandardFonts.TimesRomanBold,
    italic: StandardFonts.TimesRomanItalic,
    boldItalic: StandardFonts.TimesRomanBoldItalic,
  },
  mono: {
    regular: StandardFonts.Courier,
    bold: StandardFonts.CourierBold,
    italic: StandardFonts.CourierOblique,
    boldItalic: StandardFonts.CourierBoldOblique,
  },
};

const FALLBACK_FONT_KEY = "sans|0|0";

function fontKeyForRun(run: PptxTextRun): string {
  const family: PptxFontFamily = run.fontFamily ?? "sans";
  return `${family}|${run.bold ? 1 : 0}|${run.italic ? 1 : 0}`;
}

function standardFontFromKey(key: string): StandardFonts {
  const [family = "sans", boldFlag = "0", italicFlag = "0"] = key.split("|");
  const variants =
    FONT_VARIANTS[
      family === "serif" || family === "mono" ? family : "sans"
    ];
  const bold = boldFlag === "1";
  const italic = italicFlag === "1";
  if (bold && italic) return variants.boldItalic;
  if (bold) return variants.bold;
  if (italic) return variants.italic;
  return variants.regular;
}

function collectFontKeys(presentation: PptxPresentation): Set<string> {
  const keys = new Set<string>([FALLBACK_FONT_KEY]);
  const visit = (body: PptxTextBody) => {
    for (const paragraph of body.paragraphs) {
      for (const run of paragraph.runs) {
        keys.add(fontKeyForRun(run));
      }
    }
  };
  for (const slide of presentation.slides) {
    for (const element of slide.elements) {
      if (element.kind === "shape" && element.text) visit(element.text);
      if (element.kind === "table") {
        for (const row of element.rows) {
          for (const cell of row.cells) {
            if (cell.text) visit(cell.text);
          }
        }
      }
    }
  }
  return keys;
}

function colorFromHex(hex: string): Color {
  const cleaned = hex.replace("#", "");
  if (!/^[0-9a-fA-F]{6}$/.test(cleaned)) return rgb(0, 0, 0);
  const value = Number.parseInt(cleaned, 16);
  return rgb(
    ((value >> 16) & 255) / 255,
    ((value >> 8) & 255) / 255,
    (value & 255) / 255,
  );
}

function rotatePoint(
  x: number,
  y: number,
  centerX: number,
  centerY: number,
  rotationDeg: number,
): { x: number; y: number } {
  if (!rotationDeg) return { x, y };
  const radians = (-rotationDeg * Math.PI) / 180;
  const cos = Math.cos(radians);
  const sin = Math.sin(radians);
  const dx = x - centerX;
  const dy = y - centerY;
  return {
    x: centerX + dx * cos - dy * sin,
    y: centerY + dx * sin + dy * cos,
  };
}

function rotatedRectOrigin(
  box: PptxBox,
  slideHeight: number,
  rotationDeg: number,
): { x: number; y: number } {
  const centerX = box.x + box.width / 2;
  const centerY = slideHeight - box.y - box.height / 2;
  if (!rotationDeg) {
    return { x: centerX - box.width / 2, y: centerY - box.height / 2 };
  }
  const radians = (-rotationDeg * Math.PI) / 180;
  const cos = Math.cos(radians);
  const sin = Math.sin(radians);
  return {
    x: centerX - (box.width / 2) * cos + (box.height / 2) * sin,
    y: centerY - (box.width / 2) * sin - (box.height / 2) * cos,
  };
}

interface TextPiece {
  text: string;
  font: PDFFont;
  size: number;
  color: string;
  underline: boolean;
}

interface TextLine {
  pieces: TextPiece[];
  width: number;
  maxSize: number;
}

interface ParagraphLayout {
  lines: TextLine[];
  alignment: PptxAlignment;
  spaceBefore: number;
  spaceAfter: number;
  indent: number;
  lineSpacingPct?: number;
  lineSpacingPt?: number;
}

function addPiece(line: TextLine, piece: TextPiece): void {
  if (!piece.text) return;
  line.pieces.push(piece);
  line.width += piece.font.widthOfTextAtSize(piece.text, piece.size);
  if (piece.size > line.maxSize) line.maxSize = piece.size;
}

function breakLongWord(
  token: string,
  base: Omit<TextPiece, "text">,
  maxWidth: number,
): TextPiece[] {
  const pieces: TextPiece[] = [];
  let chunk = "";
  for (const char of token) {
    if (
      chunk.length > 0 &&
      base.font.widthOfTextAtSize(chunk + char, base.size) > maxWidth
    ) {
      pieces.push({ ...base, text: chunk });
      chunk = char;
    } else {
      chunk += char;
    }
  }
  if (chunk) pieces.push({ ...base, text: chunk });
  return pieces;
}

function layoutTextBody(
  body: PptxTextBody,
  boxWidth: number,
  fontForRun: (run: PptxTextRun) => PDFFont,
  fallbackFont: PDFFont,
): ParagraphLayout[] {
  const scale = body.fontScale ?? 1;
  const contentWidth = Math.max(8, boxWidth - body.insetLeft - body.insetRight);
  const fallbackSize = Math.max(1, 18 * scale);
  const paragraphs: ParagraphLayout[] = [];

  for (const paragraph of body.paragraphs) {
    const indent = Math.max(0, paragraph.level ?? 0) * 14;
    const maxWidth = body.wrap
      ? Math.max(8, contentWidth - indent)
      : Number.POSITIVE_INFINITY;
    const paragraphFallbackSize = Math.max(
      1,
      (paragraph.runs[0]?.fontSize ?? 18) * scale,
    );

    const lines: TextLine[] = [];
    let current: TextLine = { pieces: [], width: 0, maxSize: 0 };
    let pendingSpace: TextPiece | undefined;

    const flush = (force = false) => {
      if (current.pieces.length > 0 || force) {
        if (current.maxSize <= 0) current.maxSize = paragraphFallbackSize;
        lines.push(current);
      }
      current = { pieces: [], width: 0, maxSize: 0 };
      pendingSpace = undefined;
    };

    if (paragraph.bullet) {
      const firstRun = paragraph.runs[0];
      const size = Math.max(1, (firstRun?.fontSize ?? 18) * scale);
      addPiece(current, {
        text: "- ",
        font: firstRun ? fontForRun(firstRun) : fallbackFont,
        size,
        color: firstRun?.color ?? "#000000",
        underline: false,
      });
    }

    if (paragraph.runs.every((run) => !run.text)) {
      if (current.pieces.length === 0) {
        current.maxSize = paragraphFallbackSize;
        lines.push(current);
      } else {
        lines.push(current);
      }
    } else {
      for (const run of paragraph.runs) {
        const text = sanitizePdfText(run.text);
        if (!text) continue;
        const font = fontForRun(run);
        const size = Math.max(1, (run.fontSize ?? 18) * scale);
        const color = run.color ?? "#000000";
        const underline = run.underline === true;
        const base: Omit<TextPiece, "text"> = {
          font,
          size,
          color,
          underline,
        };

        const segments = text.split("\n");
        segments.forEach((segment, segmentIndex) => {
          if (segmentIndex > 0) flush(true);
          if (!segment) return;
          const tokens = segment.match(/[ \t]+|[^ \t]+/g) ?? [];
          for (const token of tokens) {
            if (/^[ \t]+$/.test(token)) {
              if (current.pieces.length > 0) {
                pendingSpace = { ...base, text: " ", underline: false };
              }
              continue;
            }
            const wordWidth = font.widthOfTextAtSize(token, size);
            const spaceWidth = pendingSpace
              ? pendingSpace.font.widthOfTextAtSize(" ", pendingSpace.size)
              : 0;
            if (
              current.pieces.length > 0 &&
              current.width + spaceWidth + wordWidth > maxWidth
            ) {
              flush();
            }
            if (pendingSpace && current.pieces.length > 0) {
              addPiece(current, pendingSpace);
            }
            pendingSpace = undefined;
            if (wordWidth > maxWidth) {
              for (const piece of breakLongWord(token, base, maxWidth)) {
                const pieceWidth = piece.font.widthOfTextAtSize(
                  piece.text,
                  piece.size,
                );
                if (
                  current.pieces.length > 0 &&
                  current.width + pieceWidth > maxWidth
                ) {
                  flush();
                }
                addPiece(current, piece);
              }
            } else {
              addPiece(current, { ...base, text: token });
            }
          }
        });
      }
      if (current.pieces.length > 0 || lines.length === 0) {
        flush(lines.length === 0);
      }
      if (lines.length === 0) {
        lines.push({
          pieces: [],
          width: 0,
          maxSize: fallbackSize,
        });
      }
    }

    paragraphs.push({
      lines,
      alignment: paragraph.alignment ?? "left",
      spaceBefore: paragraph.spaceBeforePt ?? 0,
      spaceAfter: paragraph.spaceAfterPt ?? 0,
      indent,
      ...(paragraph.lineSpacingPct !== undefined
        ? { lineSpacingPct: paragraph.lineSpacingPct }
        : {}),
      ...(paragraph.lineSpacingPt !== undefined
        ? { lineSpacingPt: paragraph.lineSpacingPt }
        : {}),
    });
  }

  return paragraphs;
}

function lineHeightFor(
  line: TextLine,
  paragraph: PptxParagraph,
): number {
  const size = line.maxSize > 0 ? line.maxSize : 18;
  if (paragraph.lineSpacingPt !== undefined) {
    return Math.max(size, paragraph.lineSpacingPt);
  }
  const pct =
    paragraph.lineSpacingPct !== undefined
      ? Math.max(20, paragraph.lineSpacingPct) / 100
      : 1;
  return size * 1.2 * pct;
}

export async function renderPptxToPdf(
  document: PDFDocument,
  presentation: PptxPresentation,
  hooks: PptxRenderHooks,
): Promise<number> {
  const fonts = new Map<string, PDFFont>();
  for (const key of collectFontKeys(presentation)) {
    fonts.set(key, await document.embedFont(standardFontFromKey(key)));
  }
  const fallbackFont = fonts.get(FALLBACK_FONT_KEY);
  if (!fallbackFont) throw new Error("Could not prepare PDF fonts.");
  const fontForRun = (run: PptxTextRun): PDFFont =>
    fonts.get(fontKeyForRun(run)) ?? fallbackFont;

  const mediaById = new Map(
    presentation.media.map((media) => [media.id, media]),
  );
  const images = new Map<string, PDFImage>();
  const colorCache = new Map<string, Color>();
  const color = (hex: string): Color => {
    let value = colorCache.get(hex);
    if (!value) {
      value = colorFromHex(hex);
      colorCache.set(hex, value);
    }
    return value;
  };

  const embedMedia = async (mediaId: string): Promise<PDFImage> => {
    const cached = images.get(mediaId);
    if (cached) return cached;
    const media = mediaById.get(mediaId);
    if (!media) throw new Error("A PowerPoint image is missing from the file.");
    let embedded: PDFImage;
    try {
      embedded =
        media.type === "jpg"
          ? await document.embedJpg(media.bytes)
          : await document.embedPng(media.bytes);
    } catch (error) {
      throw new Error("An embedded PowerPoint image could not be read.", {
        cause: error,
      });
    }
    images.set(mediaId, embedded);
    return embedded;
  };

  const slideWidth = presentation.width;
  const slideHeight = presentation.height;
  const total = presentation.slides.length;

  const drawTextBodyOnPage = (
    page: PDFPage,
    body: PptxTextBody,
    box: PptxBox,
    rotationDeg: number,
  ) => {
    if (body.paragraphs.length === 0) return;
    const layouts = layoutTextBody(body, box.width, fontForRun, fallbackFont);
    const paragraphStyles = body.paragraphs;
    let totalHeight = 0;
    layouts.forEach((layout, index) => {
      const paragraph = paragraphStyles[index];
      if (!paragraph) return;
      totalHeight += layout.spaceBefore + layout.spaceAfter;
      for (const line of layout.lines) {
        totalHeight += lineHeightFor(line, paragraph);
      }
    });

    const availableHeight = Math.max(
      0,
      box.height - body.insetTop - body.insetBottom,
    );
    const availableWidth = Math.max(
      8,
      box.width - body.insetLeft - body.insetRight,
    );
    let offset = 0;
    if (body.verticalAnchor === "middle") {
      offset = Math.max(0, (availableHeight - totalHeight) / 2);
    } else if (body.verticalAnchor === "bottom") {
      offset = Math.max(0, availableHeight - totalHeight);
    }

    const centerX = box.x + box.width / 2;
    const centerY = slideHeight - box.y - box.height / 2;
    const boxLeft = box.x + body.insetLeft;
    let cursorTop =
      slideHeight - box.y - body.insetTop - offset;

    layouts.forEach((layout, index) => {
      const paragraph = paragraphStyles[index];
      if (!paragraph) return;
      cursorTop -= layout.spaceBefore;
      const maxContentWidth = Math.max(8, availableWidth - layout.indent);
      for (const line of layout.lines) {
        const lineHeight = lineHeightFor(line, paragraph);
        const maxSize = line.maxSize > 0 ? line.maxSize : 18;
        const baselineY =
          cursorTop -
          lineHeight +
          Math.max(0, (lineHeight - maxSize) / 2) +
          maxSize * 0.2;
        let startX = boxLeft + layout.indent;
        if (layout.alignment === "center") {
          startX += Math.max(0, (maxContentWidth - line.width) / 2);
        } else if (layout.alignment === "right") {
          startX += Math.max(0, maxContentWidth - line.width);
        }
        let x = startX;
        for (const piece of line.pieces) {
          const width = piece.font.widthOfTextAtSize(piece.text, piece.size);
          if (piece.text.length > 0) {
            const anchor = rotatePoint(
              x,
              baselineY,
              centerX,
              centerY,
              rotationDeg,
            );
            page.drawText(piece.text, {
              x: anchor.x,
              y: anchor.y,
              size: piece.size,
              font: piece.font,
              color: color(piece.color),
              ...(rotationDeg ? { rotate: degrees(-rotationDeg) } : {}),
            });
            if (piece.underline) {
              const underlineY = baselineY - Math.max(1, piece.size * 0.1);
              const start = rotatePoint(
                x,
                underlineY,
                centerX,
                centerY,
                rotationDeg,
              );
              const end = rotatePoint(
                x + width,
                underlineY,
                centerX,
                centerY,
                rotationDeg,
              );
              page.drawLine({
                start,
                end,
                thickness: Math.max(0.5, piece.size / 18),
                color: color(piece.color),
              });
            }
          }
          x += width;
        }
        cursorTop -= lineHeight;
      }
      cursorTop -= layout.spaceAfter;
    });
  };

  const drawLineShape = (page: PDFPage, shape: PptxShapeElement) => {
    const stroke = shape.stroke;
    if (!stroke) return;
    const { box } = shape;
    const rotation = shape.rotation ?? 0;
    const startTop = {
      x: box.x + (shape.flipH ? box.width : 0),
      y: box.y + (shape.flipV ? box.height : 0),
    };
    const endTop = {
      x: box.x + (shape.flipH ? 0 : box.width),
      y: box.y + (shape.flipV ? 0 : box.height),
    };
    const centerX = box.x + box.width / 2;
    const centerY = slideHeight - box.y - box.height / 2;
    const start = rotatePoint(
      startTop.x,
      slideHeight - startTop.y,
      centerX,
      centerY,
      rotation,
    );
    const end = rotatePoint(
      endTop.x,
      slideHeight - endTop.y,
      centerX,
      centerY,
      rotation,
    );
    page.drawLine({
      start,
      end,
      thickness: Math.max(0.25, stroke.width),
      color: color(stroke.color),
      opacity: stroke.opacity ?? 1,
    });
  };

  const drawShape = (page: PDFPage, shape: PptxShapeElement) => {
    const { box } = shape;
    const rotation = shape.rotation ?? 0;
    if (shape.shape === "line") {
      drawLineShape(page, shape);
    } else if (shape.fill || shape.stroke) {
      const fill = shape.fill;
      const stroke = shape.stroke;
      const options = {
        ...(fill ? { color: color(fill.color), opacity: fill.opacity ?? 1 } : {}),
        ...(stroke
          ? {
              borderColor: color(stroke.color),
              borderWidth: Math.max(0.25, stroke.width),
              borderOpacity: stroke.opacity ?? 1,
            }
          : {}),
      };
      if (shape.shape === "ellipse") {
        page.drawEllipse({
          x: box.x + box.width / 2,
          y: slideHeight - box.y - box.height / 2,
          xScale: Math.max(0, box.width / 2),
          yScale: Math.max(0, box.height / 2),
          ...(rotation ? { rotate: degrees(-rotation) } : {}),
          ...options,
        });
      } else {
        const origin = rotatedRectOrigin(box, slideHeight, rotation);
        page.drawRectangle({
          x: origin.x,
          y: origin.y,
          width: Math.max(0, box.width),
          height: Math.max(0, box.height),
          ...(rotation ? { rotate: degrees(-rotation) } : {}),
          ...options,
        });
      }
    }
    if (shape.text) {
      drawTextBodyOnPage(page, shape.text, box, rotation);
    }
  };

  const drawImageElement = async (
    page: PDFPage,
    element: PptxImageElement,
  ) => {
    if (element.box.width <= 0 || element.box.height <= 0) return;
    const image = await embedMedia(element.mediaId);
    const { box } = element;
    const rotation = element.rotation ?? 0;
    const centerX = box.x + box.width / 2;
    const centerY = slideHeight - box.y - box.height / 2;
    const clipLeft = box.x;
    const clipBottom = slideHeight - box.y - box.height;

    page.pushOperators(pushGraphicsState());
    if (rotation) {
      page.pushOperators(
        translate(centerX, centerY),
        rotateDegrees(-rotation),
        translate(-centerX, -centerY),
      );
    }
    page.pushOperators(
      moveTo(clipLeft, clipBottom),
      lineTo(clipLeft + box.width, clipBottom),
      lineTo(clipLeft + box.width, clipBottom + box.height),
      lineTo(clipLeft, clipBottom + box.height),
      closePath(),
      clip(),
      endPath(),
    );

    const crop = element.crop;
    const visibleWidth = Math.max(
      0.001,
      1 - (crop?.left ?? 0) - (crop?.right ?? 0),
    );
    const visibleHeight = Math.max(
      0.001,
      1 - (crop?.top ?? 0) - (crop?.bottom ?? 0),
    );
    const fullWidth = box.width / visibleWidth;
    const fullHeight = box.height / visibleHeight;
    const fullLeft = box.x - (crop?.left ?? 0) * fullWidth;
    const fullTop = box.y - (crop?.top ?? 0) * fullHeight;
    const fullBottom = slideHeight - fullTop - fullHeight;

    // Flips are applied around the shape centre, matching PowerPoint.xfrm.
    const drawX = element.flipH ? 2 * centerX - fullLeft : fullLeft;
    const drawY = element.flipV ? 2 * centerY - fullBottom : fullBottom;
    const drawWidth = element.flipH ? -fullWidth : fullWidth;
    const drawHeight = element.flipV ? -fullHeight : fullHeight;

    page.drawImage(image, {
      x: drawX,
      y: drawY,
      width: drawWidth,
      height: drawHeight,
      opacity: element.opacity ?? 1,
    });
    page.pushOperators(popGraphicsState());
  };

  const drawTable = (page: PDFPage, table: PptxTableElement) => {
    const { box } = table;
    const gridColor = rgb(0.72, 0.72, 0.72);
    let rowTop = box.y;
    const rows = table.rows;
    for (let rowIndex = 0; rowIndex < rows.length; rowIndex += 1) {
      const row = rows[rowIndex];
      if (!row) continue;
      let columnLeft = box.x;
      for (let columnIndex = 0; columnIndex < table.columns.length; columnIndex += 1) {
        const columnWidth = table.columns[columnIndex] ?? 0;
        const cell = row.cells[columnIndex];
        const cellBox: PptxBox = {
          x: columnLeft,
          y: rowTop,
          width: columnWidth,
          height: row.height,
        };
        if (columnWidth > 0 && row.height > 0) {
          page.drawRectangle({
            x: cellBox.x,
            y: slideHeight - cellBox.y - cellBox.height,
            width: cellBox.width,
            height: cellBox.height,
            ...(cell?.fill
              ? {
                  color: color(cell.fill.color),
                  opacity: cell.fill.opacity ?? 1,
                }
              : {}),
            borderColor: gridColor,
            borderWidth: 0.5,
          });
          if (cell?.text) {
            drawTextBodyOnPage(page, cell.text, cellBox, 0);
          }
        }
        columnLeft += columnWidth;
      }
      rowTop += row.height;
    }
  };

  const drawElement = async (page: PDFPage, element: PptxElement) => {
    if (element.kind === "shape") {
      drawShape(page, element);
    } else if (element.kind === "image") {
      await drawImageElement(page, element);
    } else {
      drawTable(page, element);
    }
  };

  for (let index = 0; index < presentation.slides.length; index += 1) {
    hooks.assertNotCancelled();
    const slide = presentation.slides[index];
    if (!slide) continue;
    const page = document.addPage([slideWidth, slideHeight]);
    if (slide.background) {
      page.drawRectangle({
        x: 0,
        y: 0,
        width: slideWidth,
        height: slideHeight,
        color: color(slide.background),
      });
    }
    for (const element of slide.elements) {
      hooks.assertNotCancelled();
      await drawElement(page, element);
    }
    hooks.reportSlide(index + 1, total);
  }

  return total;
}
