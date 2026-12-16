export interface PdfTextItemLike {
  str: string;
  transform: number[];
  width: number;
  height: number;
}

export interface ExtractedPdfLine {
  text: string;
  fontSizePt: number;
}

const IDENTITY: readonly number[] = [1, 0, 0, 1, 0, 0];

function multiplyTransform(
  first: readonly number[],
  second: readonly number[],
): number[] {
  const [a1 = 1, b1 = 0, c1 = 0, d1 = 1, e1 = 0, f1 = 0] = first;
  const [a2 = 1, b2 = 0, c2 = 0, d2 = 1, e2 = 0, f2 = 0] = second;
  return [
    a1 * a2 + c1 * b2,
    b1 * a2 + d1 * b2,
    a1 * c2 + c1 * d2,
    b1 * c2 + d1 * d2,
    a1 * e2 + c1 * f2 + e1,
    b1 * e2 + d1 * f2 + f1,
  ];
}

interface PositionedItem {
  text: string;
  x: number;
  y: number;
  width: number;
  fontSize: number;
}

function normalizeLineText(text: string): string {
  return text
    .replace(/\u00a0/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function extractLinesFromTextItems(
  items: readonly PdfTextItemLike[],
  viewportTransform: readonly number[] = IDENTITY,
): ExtractedPdfLine[] {
  const positioned: PositionedItem[] = [];

  for (const item of items) {
    const text = item.str;
    if (!text || !text.trim()) continue;
    const rawTransform = item.transform;
    if (rawTransform.length < 6) continue;
    const matrix = multiplyTransform(viewportTransform, rawTransform);
    const a = matrix[0] ?? 1;
    const b = matrix[1] ?? 0;
    const c = matrix[2] ?? 0;
    const d = matrix[3] ?? 1;
    const fontSize = Math.max(1, Math.hypot(c, d) || Math.hypot(a, b));
    positioned.push({
      text,
      x: matrix[4] ?? 0,
      y: matrix[5] ?? 0,
      width: Math.abs(item.width) || 0,
      fontSize,
    });
  }

  positioned.sort((left, right) => {
    if (Math.abs(left.y - right.y) > 0.5) return left.y - right.y;
    return left.x - right.x;
  });

  const lines: Array<{
    y: number;
    fontSize: number;
    items: PositionedItem[];
  }> = [];

  for (const item of positioned) {
    const current = lines.at(-1);
    if (
      current &&
      Math.abs(item.y - current.y) <= Math.max(2, current.fontSize * 0.4)
    ) {
      current.items.push(item);
      current.y = (current.y + item.y) / 2;
      current.fontSize = Math.max(current.fontSize, item.fontSize);
    } else {
      lines.push({
        y: item.y,
        fontSize: item.fontSize,
        items: [item],
      });
    }
  }

  const output: ExtractedPdfLine[] = [];
  for (const line of lines) {
    line.items.sort((left, right) => left.x - right.x);
    let text = "";
    let previousEnd: number | null = null;
    let previousFontSize = line.fontSize;
    for (const item of line.items) {
      if (previousEnd !== null) {
        const gap = item.x - previousEnd;
        const threshold = Math.max(item.fontSize, previousFontSize) * 0.18;
        if (
          gap > threshold &&
          !/\s$/.test(text) &&
          !/^\s/.test(item.text)
        ) {
          text += " ";
        }
      }
      text += item.text;
      previousEnd = item.x + item.width;
      previousFontSize = item.fontSize;
    }
    const normalized = normalizeLineText(text);
    if (!normalized) continue;
    const fontSizePt = Math.min(
      72,
      Math.max(6, Math.round(line.fontSize * 2) / 2),
    );
    output.push({ text: normalized, fontSizePt });
  }

  return output;
}
