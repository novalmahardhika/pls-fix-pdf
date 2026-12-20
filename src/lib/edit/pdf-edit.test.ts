import { describe, expect, it } from "vitest";

import {
  clampFontSize,
  coverRectForLine,
  estimateTextWidth,
  extractEditableTextLines,
  normalizeEditText,
  rectToDisplayedBox,
  sampleBorderColor,
  unsupportedCharacters,
  viewportPointToPdf,
  type EditableTextItemLike,
} from "./pdf-edit";

function item(
  text: string,
  x: number,
  y: number,
  options: {
    width?: number;
    fontSize?: number;
    fontFamily?: string;
    transform?: number[];
  } = {},
): EditableTextItemLike {
  const fontSize = options.fontSize ?? 12;
  return {
    str: text,
    transform: options.transform ?? [fontSize, 0, 0, fontSize, x, y],
    width: options.width ?? text.length * fontSize * 0.5,
    height: fontSize,
    fontFamily: options.fontFamily,
  };
}

// Viewport transform for an unrotated page of 200×100 points (y flipped).
const PAGE_TRANSFORM = [1, 0, 0, -1, 0, 100];
const PAGE = { width: 200, height: 100 };

describe("extractEditableTextLines", () => {
  it("groups runs on the same baseline into one editable line", () => {
    const lines = extractEditableTextLines([
      item("Hello", 10, 80, { width: 30 }),
      item("world", 43, 80, { width: 30 }),
      item("Next line", 10, 60, { width: 50 }),
    ]);

    expect(lines).toHaveLength(2);
    expect(lines[0]).toMatchObject({
      id: "line-0",
      text: "Hello world",
      rect: { x: 10, y: 80, width: 63, height: 12 },
    });
    expect(lines[1]?.text).toBe("Next line");
    expect(lines[1]?.rect.y).toBe(60);
  });

  it("splits runs separated by a wide gap into separate lines", () => {
    const lines = extractEditableTextLines([
      item("Left column", 10, 80, { width: 60 }),
      item("Right column", 140, 80, { width: 55 }),
    ]);

    expect(lines.map((line) => line.text)).toEqual([
      "Left column",
      "Right column",
    ]);
  });

  it("inserts a space for visible gaps and trims surrounding whitespace", () => {
    const lines = extractEditableTextLines([
      item("  Total:", 10, 80, { width: 30 }),
      item("42", 43, 80, { width: 10 }),
    ]);

    expect(lines[0]?.text).toBe("Total: 42");
  });

  it("skips rotated, vertical, empty, and zero-width runs", () => {
    const lines = extractEditableTextLines([
      item("Vertical", 10, 80, { transform: [0, 12, -12, 0, 10, 80] }),
      item("Skewed", 10, 50, { transform: [12, 2, 0, 12, 10, 50] }),
      item("   ", 10, 40),
      item("Zero", 10, 30, { width: 0 }),
      item("Kept", 10, 20, { width: 24 }),
    ]);

    expect(lines.map((line) => line.text)).toEqual(["Kept"]);
  });

  it("infers the font family and default style from the source run", () => {
    const lines = extractEditableTextLines([
      item("Serif", 10, 80, { fontFamily: "serif" }),
      item("Mono", 10, 60, { fontFamily: "monospace" }),
      item("Sans", 10, 40, { fontFamily: "sans-serif" }),
    ]);

    expect(lines.map((line) => line.style.family)).toEqual([
      "times",
      "courier",
      "helvetica",
    ]);
    expect(lines[0]?.style).toEqual({
      family: "times",
      bold: false,
      italic: false,
      fontSize: 12,
      color: "#000000",
      coverColor: "#ffffff",
    });
  });
});

describe("edit geometry", () => {
  it("builds a padded cover rect around the baseline", () => {
    const cover = coverRectForLine(
      { x: 10, y: 80, width: 60, height: 12 },
      12,
    );

    expect(cover.x).toBeLessThan(10);
    expect(cover.y).toBeLessThan(80);
    expect(cover.x + cover.width).toBeGreaterThan(70);
    expect(cover.y + cover.height).toBeGreaterThan(92);
  });

  it("maps PDF rects to normalized displayed boxes", () => {
    const box = rectToDisplayedBox(
      { x: 20, y: 80, width: 60, height: 12 },
      PAGE_TRANSFORM,
      PAGE,
    );

    // PDF y=80 is 20 points from the top; the box extends up to y=92.
    expect(box.left).toBeCloseTo(20 / 200);
    expect(box.top).toBeCloseTo(8 / 100);
    expect(box.width).toBeCloseTo(60 / 200);
    expect(box.height).toBeCloseTo((12 + 3.6) / 100);
  });

  it("inverts the viewport transform to recover PDF coordinates", () => {
    const point = viewportPointToPdf(PAGE_TRANSFORM, { x: 50, y: 25 });
    expect(point.x).toBeCloseTo(50);
    expect(point.y).toBeCloseTo(75);

    // Rotated 90° clockwise: viewport is 100×200 with transform [0,1,1,0,0,0].
    const rotated = viewportPointToPdf([0, 1, 1, 0, 0, 0], {
      x: 30,
      y: 40,
    });
    expect(rotated.x).toBeCloseTo(40);
    expect(rotated.y).toBeCloseTo(30);
  });

  it("estimates preview widths per font family", () => {
    expect(estimateTextWidth("Hello", 20, "courier")).toBeGreaterThan(
      estimateTextWidth("Hello", 20, "times"),
    );
    expect(estimateTextWidth("Hello", 20, "helvetica")).toBeCloseTo(53);
  });
});

describe("edit text helpers", () => {
  it("clamps and rounds font sizes", () => {
    expect(clampFontSize(0)).toBe(4);
    expect(clampFontSize(500)).toBe(144);
    expect(clampFontSize(12.26)).toBe(12.5);
    expect(clampFontSize(Number.NaN)).toBe(14);
  });

  it("normalizes whitespace", () => {
    expect(normalizeEditText("  New   text \n")).toBe("New text");
  });

  it("flags characters the standard fonts cannot encode", () => {
    expect(unsupportedCharacters("Caf\u00e9 \u2014 \u20ac5")).toEqual([]);
    expect(unsupportedCharacters("Hi \u4f60\u597d \u4f60")).toEqual([
      "\u4f60",
      "\u597d",
    ]);
  });
});

describe("sampleBorderColor", () => {
  function solidImage(
    width: number,
    height: number,
    color: [number, number, number, number],
  ) {
    const pixels = new Uint8ClampedArray(width * height * 4);
    for (let offset = 0; offset < pixels.length; offset += 4) {
      pixels[offset] = color[0];
      pixels[offset + 1] = color[1];
      pixels[offset + 2] = color[2];
      pixels[offset + 3] = color[3];
    }
    return pixels;
  }

  it("returns the median color of pixels around the box", () => {
    const pixels = solidImage(100, 100, [12, 34, 56, 255]);
    const color = sampleBorderColor(pixels, 100, 100, {
      left: 0.2,
      top: 0.3,
      width: 0.4,
      height: 0.2,
    });
    expect(color).toBe("#0c2238");
  });

  it("ignores transparent pixels and falls back when nothing is sampled", () => {
    const pixels = solidImage(10, 10, [0, 0, 0, 0]);
    expect(
      sampleBorderColor(
        pixels,
        10,
        10,
        { left: 0.2, top: 0.2, width: 0.5, height: 0.5 },
        "#ffffff",
      ),
    ).toBe("#ffffff");
  });
});
