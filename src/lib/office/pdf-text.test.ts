import { describe, expect, it } from "vitest";

import { extractLinesFromTextItems, type PdfTextItemLike } from "./pdf-text";

function item(
  str: string,
  x: number,
  y: number,
  width = 10,
  fontSize = 12,
): PdfTextItemLike {
  return {
    str,
    transform: [fontSize, 0, 0, fontSize, x, y],
    width,
    height: fontSize,
  };
}

describe("extractLinesFromTextItems", () => {
  it("groups items on the same baseline and orders top-to-bottom", () => {
    // A viewport transform like pdf.js produces flips y so it increases down.
    const viewport = [1, 0, 0, -1, 0, 200];
    const lines = extractLinesFromTextItems(
      [
        item("second", 10, 50),
        item("Hello", 10, 100, 20),
        item("world", 36, 100, 20),
      ],
      viewport,
    );

    expect(lines.map((line) => line.text)).toEqual(["Hello world", "second"]);
    expect(lines[0]?.fontSizePt).toBe(12);
  });

  it("scales font size and positions through the viewport transform", () => {
    const lines = extractLinesFromTextItems(
      [item("Scaled", 10, 100, 20, 12)],
      [2, 0, 0, -2, 0, 400],
    );
    expect(lines[0]).toEqual({ text: "Scaled", fontSizePt: 24 });
  });

  it("inserts spaces for large gaps but not small kerning gaps", () => {
    const lines = extractLinesFromTextItems([
      item("hel", 10, 100, 15),
      item("lo", 27, 100, 10),
      item("there", 60, 100, 20),
    ]);
    expect(lines[0]?.text).toBe("hello there");
  });

  it("clamps tiny or huge font sizes", () => {
    const lines = extractLinesFromTextItems([
      {
        str: "rotated",
        transform: [1, 0, 0, 1, 5, 5],
        width: 30,
        height: 1,
      },
      {
        str: "tiny",
        transform: [0.1, 0, 0, 0.1, 5, 20],
        width: 5,
        height: 0.1,
      },
      {
        str: "huge",
        transform: [80, 0, 0, 80, 5, 100],
        width: 200,
        height: 80,
      },
    ]);

    expect(lines.map((line) => line.fontSizePt)).toEqual([6, 6, 72]);
  });

  it("ignores blank items", () => {
    expect(
      extractLinesFromTextItems([item("   ", 10, 10), item("", 20, 20)]),
    ).toEqual([]);
  });
});
