export type EditFontFamily = "helvetica" | "times" | "courier";

export const EDIT_FONT_FAMILIES: readonly {
  value: EditFontFamily;
  label: string;
}[] = [
  { value: "helvetica", label: "Sans-serif (Helvetica)" },
  { value: "times", label: "Serif (Times)" },
  { value: "courier", label: "Monospace (Courier)" },
];

export const MIN_FONT_SIZE = 4;
export const MAX_FONT_SIZE = 144;
export const DEFAULT_ADD_FONT_SIZE = 14;
export const DEFAULT_TEXT_COLOR = "#000000";
export const DEFAULT_COVER_COLOR = "#ffffff";

/**
 * A text line box in unrotated PDF points (origin bottom-left). `y` is the
 * baseline; `height` approximates the font size.
 */
export interface PdfRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface EditStyle {
  family: EditFontFamily;
  bold: boolean;
  italic: boolean;
  fontSize: number;
  /** Hex text color, e.g. #000000. */
  color: string;
  /** Fill painted behind replaced text; null for added text. */
  coverColor: string | null;
}

export interface EditableTextLine {
  /** Stable per page: derived from the extraction order. */
  id: string;
  text: string;
  rect: PdfRect;
  style: EditStyle;
}

export interface EditableTextItemLike {
  str: string;
  transform: readonly number[];
  width: number;
  height: number;
  fontFamily?: string;
}

/** Normalized box in displayed page space (0..1, origin top-left). */
export interface DisplayedBox {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface PageDimensions {
  width: number;
  height: number;
}

const WIN_ANSI_EXTRA =
  "\u20AC\u201A\u0192\u201E\u2026\u2020\u2021\u02C6\u2030\u0160\u2039\u0152\u017D\u2018\u2019\u201C\u201D\u2022\u2013\u2014\u02DC\u2122\u0161\u203A\u0153\u017E\u0178";

export function isEditFontFamily(value: string): value is EditFontFamily {
  return value === "helvetica" || value === "times" || value === "courier";
}

export function clampFontSize(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_ADD_FONT_SIZE;
  const clamped = Math.min(MAX_FONT_SIZE, Math.max(MIN_FONT_SIZE, value));
  return Math.round(clamped * 2) / 2;
}

export function normalizeEditText(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

/**
 * Characters the standard PDF fonts (WinAnsi encoding) cannot draw. Returns
 * unique unsupported characters in order of appearance.
 */
export function unsupportedCharacters(text: string): string[] {
  const unsupported = new Set<string>();
  for (const character of text) {
    const code = character.codePointAt(0) ?? 0;
    const allowed =
      code === 0x09 ||
      code === 0x0a ||
      (code >= 0x20 && code <= 0x7e) ||
      (code >= 0xa0 && code <= 0xff) ||
      WIN_ANSI_EXTRA.includes(character);
    if (!allowed) unsupported.add(character);
  }
  return [...unsupported];
}

function inferFamily(fontFamily: string | undefined): EditFontFamily {
  const value = (fontFamily ?? "").toLowerCase();
  if (value.includes("mono") || value.includes("courier")) return "courier";
  if (
    value.includes("times") ||
    value.includes("georgia") ||
    (value.includes("serif") && !value.includes("sans"))
  ) {
    return "times";
  }
  return "helvetica";
}

interface PositionedText {
  text: string;
  x: number;
  y: number;
  width: number;
  fontSize: number;
  family: EditFontFamily;
}

function applyTransform(
  transform: readonly number[],
  x: number,
  y: number,
): { x: number; y: number } {
  const [a = 1, b = 0, c = 0, d = 1, e = 0, f = 0] = transform;
  return {
    x: a * x + c * y + e,
    y: b * x + d * y + f,
  };
}

/**
 * Groups pdf.js text items into editable lines in PDF user space. Items are
 * expected with their raw (unrotated) text-space transforms; rotated or
 * vertical runs are skipped because replacement text is drawn horizontally.
 */
export function extractEditableTextLines(
  items: readonly EditableTextItemLike[],
): EditableTextLine[] {
  const positioned: PositionedText[] = [];

  for (const item of items) {
    const text = item.str.replace(/\u00a0/g, " ");
    if (!text.trim()) continue;
    if (item.transform.length < 6) continue;
    const [a = 1, b = 0, c = 0, d = 1, e = 0, f = 0] = item.transform;
    const fontSize = Math.hypot(c, d) || Math.abs(a) || 12;
    const horizontalScale = Math.max(Math.abs(a), 0.01);
    const verticalScale = Math.max(Math.abs(d), 0.01);
    if (Math.abs(b) > horizontalScale * 0.01 || Math.abs(c) > verticalScale * 0.01) {
      continue;
    }
    const width = Math.abs(item.width);
    if (!(width > 0)) continue;
    positioned.push({
      text,
      x: e,
      y: f,
      width,
      fontSize,
      family: inferFamily(item.fontFamily),
    });
  }

  // Top to bottom, then left to right.
  positioned.sort((left, right) => {
    if (Math.abs(left.y - right.y) > 0.5) return right.y - left.y;
    return left.x - right.x;
  });

  const groups: PositionedText[][] = [];
  for (const item of positioned) {
    const current = groups.at(-1);
    const last = current?.at(-1);
    if (current && last) {
      const size = Math.max(item.fontSize, last.fontSize);
      const sameBaseline = Math.abs(item.y - last.y) <= Math.max(1.5, size * 0.35);
      const gap = item.x - (last.x + last.width);
      if (sameBaseline && gap <= size * 2 && gap >= -size * 0.5) {
        current.push(item);
        continue;
      }
    }
    groups.push([item]);
  }

  const lines: EditableTextLine[] = [];
  for (const group of groups) {
    group.sort((left, right) => left.x - right.x);
    let text = "";
    let previousEnd: number | null = null;
    let previousSize = group[0]?.fontSize ?? 12;
    for (const item of group) {
      if (previousEnd !== null) {
        const gap = item.x - previousEnd;
        if (
          gap > Math.max(item.fontSize, previousSize) * 0.18 &&
          !/\s$/.test(text) &&
          !/^\s/.test(item.text)
        ) {
          text += " ";
        }
      }
      text += item.text;
      previousEnd = item.x + item.width;
      previousSize = item.fontSize;
    }
    const normalized = normalizeEditText(text);
    const first = group[0];
    if (!normalized || !first) continue;
    const left = Math.min(...group.map((item) => item.x));
    const right = Math.max(...group.map((item) => item.x + item.width));
    const fontSize = clampFontSize(
      Math.max(...group.map((item) => item.fontSize)),
    );
    lines.push({
      id: `line-${lines.length}`,
      text: normalized,
      rect: {
        x: left,
        y: first.y,
        width: Math.max(0.5, right - left),
        height: fontSize,
      },
      style: {
        family: first.family,
        bold: false,
        italic: false,
        fontSize,
        color: DEFAULT_TEXT_COLOR,
        coverColor: DEFAULT_COVER_COLOR,
      },
    });
  }

  return lines;
}

/**
 * Cover rectangle that hides the original glyphs: padded horizontally and
 * extended from just below the baseline to above the ascenders.
 */
export function coverRectForLine(
  rect: PdfRect,
  fontSize: number,
): { x: number; y: number; width: number; height: number } {
  const size = Math.max(rect.height, fontSize, 1);
  const padX = Math.max(0.5, size * 0.12);
  const descent = size * 0.28;
  const ascent = size * 1.02;
  return {
    x: rect.x - padX,
    y: rect.y - descent,
    width: rect.width + padX * 2,
    height: descent + ascent,
  };
}

/** Rough advance width used only to size the on-screen preview box. */
export function estimateTextWidth(
  text: string,
  fontSize: number,
  family: EditFontFamily,
): number {
  const factor = family === "courier" ? 0.6 : family === "times" ? 0.46 : 0.53;
  const length = Math.max(1, normalizeEditText(text).length);
  return length * fontSize * factor;
}

/** Maps a PDF-space line rect to a normalized displayed-space box. */
export function rectToDisplayedBox(
  rect: PdfRect,
  viewportTransform: readonly number[],
  viewport: PageDimensions,
): DisplayedBox {
  const top = rect.y + rect.height;
  const bottom = rect.y - rect.height * 0.3;
  const first = applyTransform(viewportTransform, rect.x, top);
  const second = applyTransform(
    viewportTransform,
    rect.x + rect.width,
    bottom,
  );
  const width = Math.max(1, viewport.width);
  const height = Math.max(1, viewport.height);
  const left = Math.min(first.x, second.x) / width;
  const topRatio = Math.min(first.y, second.y) / height;
  return {
    left,
    top: topRatio,
    width: Math.abs(second.x - first.x) / width,
    height: Math.abs(second.y - first.y) / height,
  };
}

/** Inverse of the pdf.js viewport transform: viewport point to PDF point. */
export function viewportPointToPdf(
  viewportTransform: readonly number[],
  point: { x: number; y: number },
): { x: number; y: number } {
  const [a = 1, b = 0, c = 0, d = 1, e = 0, f = 0] = viewportTransform;
  const determinant = a * d - b * c;
  if (Math.abs(determinant) < 1e-9) return { x: point.x, y: point.y };
  const dx = point.x - e;
  const dy = point.y - f;
  return {
    x: (d * dx - c * dy) / determinant,
    y: (-b * dx + a * dy) / determinant,
  };
}

function toHex(value: number): string {
  return Math.max(0, Math.min(255, Math.round(value)))
    .toString(16)
    .padStart(2, "0");
}

/**
 * Picks the median color of pixels just outside a normalized box, so a
 * replacement cover matches the page background behind the original text.
 */
export function sampleBorderColor(
  pixels: Uint8ClampedArray | readonly number[],
  imageWidth: number,
  imageHeight: number,
  box: DisplayedBox,
  fallback = DEFAULT_COVER_COLOR,
): string {
  if (!(imageWidth > 0) || !(imageHeight > 0)) return fallback;
  const margin = Math.max(2, Math.round(Math.min(imageWidth, imageHeight) * 0.012));
  const left = Math.min(
    imageWidth - 1,
    Math.max(0, Math.round(box.left * imageWidth)),
  );
  const top = Math.min(
    imageHeight - 1,
    Math.max(0, Math.round(box.top * imageHeight)),
  );
  const right = Math.min(
    imageWidth - 1,
    Math.max(0, Math.round((box.left + box.width) * imageWidth)),
  );
  const bottom = Math.min(
    imageHeight - 1,
    Math.max(0, Math.round((box.top + box.height) * imageHeight)),
  );
  const middleX = Math.round((left + right) / 2);
  const middleY = Math.round((top + bottom) / 2);

  const candidates: Array<[number, number]> = [
    [middleX, top - margin],
    [middleX, bottom + margin],
    [left - margin, middleY],
    [right + margin, middleY],
    [left + Math.round((right - left) / 4), top - margin],
    [left + Math.round((right - left) * 0.75), top - margin],
    [left + Math.round((right - left) / 4), bottom + margin],
    [left + Math.round((right - left) * 0.75), bottom + margin],
  ];

  const reds: number[] = [];
  const greens: number[] = [];
  const blues: number[] = [];
  for (const [x, y] of candidates) {
    if (x < 0 || y < 0 || x >= imageWidth || y >= imageHeight) continue;
    const offset = (y * imageWidth + x) * 4;
    const red = pixels[offset];
    const green = pixels[offset + 1];
    const blue = pixels[offset + 2];
    const alpha = pixels[offset + 3];
    if (
      red === undefined ||
      green === undefined ||
      blue === undefined ||
      alpha === undefined ||
      alpha < 128
    ) {
      continue;
    }
    reds.push(red);
    greens.push(green);
    blues.push(blue);
  }
  if (reds.length === 0) return fallback;

  const median = (values: number[]): number => {
    const sorted = [...values].sort((left, right) => left - right);
    const middle = Math.floor(sorted.length / 2);
    const value = sorted[middle];
    if (value === undefined) return 255;
    return sorted.length % 2 === 0
      ? ((value + (sorted[middle - 1] ?? value)) / 2)
      : value;
  };

  return `#${toHex(median(reds))}${toHex(median(greens))}${toHex(median(blues))}`;
}
