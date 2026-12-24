import { describe, expect, it } from "vitest";
import {
  PDFArray,
  PDFDocument,
  PDFRawStream,
  decodePDFRawStream,
  type PDFPage,
} from "pdf-lib";

import { renderPptxToPdf } from "./pptx-render";
import type {
  PptxElement,
  PptxPresentation,
  PptxTableElement,
  PptxTextBody,
  PptxTextRun,
} from "./pptx-types";

const PNG_BASE64 =
  "iVBORw0KGgoAAAANSUhEUgAAAGAAAABACAIAAABqVuVZAAABVElEQVR4nO2auw0CUQwEXQ+l0H8D9AASISLk9MDvc8x5Tys5Ho0mcrBxu1ybd388dzl1fkjbA/xGICF7gL8NpGUP8EPaHuCHtD3AD2l7gB/S9gA/pO0B/j6Bzlrn/ShK2wP81UDnrrMa6HB7gD8fqII9wJ8MVMQe4M8EqmMP8IcDlbIH+GOBqtkD/IFABe0Bfm+gmvYAvytQWXuAnweqbA/wk0DF7QH+r0D17QH+10AS9gC/HUjFHuA3AgnZA/xtIC17gB9/pavX+QikaA/wQ9oe4Ie0PcBvz19U7L0POp7vfVDC9z4o4XsflPC9D0r43gclfO+DEr73QQnf+6CE732Q90FrfO+DEr73QQnf+6CE731Qwvc+KOF7H5TwvQ/yPmiN733QcqDK9gDf+6CFQPXtAb73QVOBVOwBvvdBg4G07AG+90HdgRTtAb73QR2BdO0B/gssxNN2nlXzlAAAAABJRU5ErkJggg==";
const JPEG_BASE64 =
  "/9j/4AAQSkZJRgABAQEAYABgAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/2wBDAQkJCQwLDBgNDRgyIRwhMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjL/wAARCAABAAEDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwD3+iiigD//2Q==";

function base64Bytes(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return bytes;
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

function makeBody(options: {
  paragraphs: PptxTextBody["paragraphs"];
  verticalAnchor?: PptxTextBody["verticalAnchor"];
  insetLeft?: number;
  insetTop?: number;
  insetRight?: number;
  insetBottom?: number;
  wrap?: boolean;
}): PptxTextBody {
  return {
    paragraphs: options.paragraphs,
    verticalAnchor: options.verticalAnchor ?? "top",
    insetLeft: options.insetLeft ?? 0,
    insetTop: options.insetTop ?? 0,
    insetRight: options.insetRight ?? 0,
    insetBottom: options.insetBottom ?? 0,
    wrap: options.wrap ?? true,
  };
}

function run(text: string, overrides: Partial<PptxTextRun> = {}): PptxTextRun {
  return { text, fontSize: 12, ...overrides };
}

function singleSlide(elements: PptxElement[]): PptxPresentation {
  return {
    width: 400,
    height: 300,
    slides: [{ elements }],
    media: [],
    warnings: [],
  };
}

async function renderAndLoad(presentation: PptxPresentation): Promise<{
  document: PDFDocument;
  reports: Array<[number, number]>;
  rendered: number;
}> {
  const output = await PDFDocument.create();
  const reports: Array<[number, number]> = [];
  const rendered = await renderPptxToPdf(output, presentation, {
    assertNotCancelled: () => {},
    reportSlide: (completed, total) => reports.push([completed, total]),
  });
  const bytes = await output.save();
  const document = await PDFDocument.load(bytes);
  return { document, reports, rendered };
}

function pageContent(document: PDFDocument, page: PDFPage): string {
  const contents = document.context.lookup(page.node.Contents());
  const streams: unknown[] =
    contents instanceof PDFArray
      ? contents
          .asArray()
          .map((reference) => document.context.lookup(reference))
      : [contents];
  const decoder = new TextDecoder();
  const text: string[] = [];
  for (const stream of streams) {
    if (!(stream instanceof PDFRawStream)) continue;
    text.push(decoder.decode(decodePDFRawStream(stream).decode()));
  }
  return text.join("\n");
}

function parseNumbers(line: string, suffix: string): number[] | undefined {
  if (!line.endsWith(` ${suffix}`)) return undefined;
  const values = line
    .slice(0, -(suffix.length + 1))
    .trim()
    .split(/\s+/)
    .map(Number);
  return values.every(Number.isFinite) ? values : undefined;
}

interface TextDraw {
  text: string;
  font: string;
  size: number;
  x: number;
  y: number;
  angle: number;
}

function textDraws(document: PDFDocument, page: PDFPage): TextDraw[] {
  const draws: TextDraw[] = [];
  let font = "";
  let size = 0;
  let matrix: number[] | undefined;
  for (const rawLine of pageContent(document, page).split(/\r?\n/)) {
    const line = rawLine.trim();
    const fontMatch = /^(\/\S+) ([\d.]+) Tf$/.exec(line);
    if (fontMatch) {
      font = fontMatch[1] ?? "";
      size = Number(fontMatch[2]);
      continue;
    }
    const tm = parseNumbers(line, "Tm");
    if (tm && tm.length === 6) {
      matrix = tm;
      continue;
    }
    const textMatch = /^<([0-9a-fA-F]*)> Tj$/.exec(line);
    if (!textMatch || !matrix) continue;
    const hex = textMatch[1] ?? "";
    const chars: string[] = [];
    for (let index = 0; index + 1 < hex.length; index += 2) {
      chars.push(String.fromCharCode(Number.parseInt(hex.slice(index, index + 2), 16)));
    }
    const [a = 1, b = 0, , , x = 0, y = 0] = matrix;
    draws.push({
      text: chars.join(""),
      font,
      size,
      x,
      y,
      angle: (Math.atan2(b, a) * 180) / Math.PI,
    });
  }
  return draws;
}

type Matrix = [number, number, number, number, number, number];

function multiplyMatrix(left: Matrix, right: Matrix): Matrix {
  return [
    left[0] * right[0] + left[2] * right[1],
    left[1] * right[0] + left[3] * right[1],
    left[0] * right[2] + left[2] * right[3],
    left[1] * right[2] + left[3] * right[3],
    left[0] * right[4] + left[2] * right[5] + left[4],
    left[1] * right[4] + left[3] * right[5] + left[5],
  ];
}

function applyMatrix(matrix: Matrix, x: number, y: number) {
  return {
    x: matrix[0] * x + matrix[2] * y + matrix[4],
    y: matrix[1] * x + matrix[3] * y + matrix[5],
  };
}

interface PathDraw {
  points: Array<{ x: number; y: number }>;
  curves: number;
  paint: string;
}

interface ImageDraw {
  center: { x: number; y: number };
  width: number;
  height: number;
  rotation: number;
}

interface ParsedPage {
  paths: PathDraw[];
  images: ImageDraw[];
  hasGraphicsState: boolean;
}

function parsePage(document: PDFDocument, page: PDFPage): ParsedPage {
  const identity: Matrix = [1, 0, 0, 1, 0, 0];
  let ctm = identity;
  const stack: Matrix[] = [];
  let points: Array<{ x: number; y: number }> = [];
  let curves = 0;
  const paths: PathDraw[] = [];
  const images: ImageDraw[] = [];
  let hasGraphicsState = false;

  const resetPath = () => {
    points = [];
    curves = 0;
  };

  for (const rawLine of pageContent(document, page).split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;
    if (line === "q") {
      stack.push(ctm);
      continue;
    }
    if (line === "Q") {
      ctm = stack.pop() ?? identity;
      continue;
    }
    const matrix = parseNumbers(line, "cm");
    if (matrix && matrix.length === 6) {
      const [a = 1, b = 0, c = 0, d = 1, e = 0, f = 0] = matrix;
      ctm = multiplyMatrix(ctm, [a, b, c, d, e, f]);
      continue;
    }
    if (line.endsWith(" m") || line.endsWith(" l")) {
      const values = parseNumbers(line, line.endsWith(" m") ? "m" : "l");
      if (values && values.length === 2) {
        points.push(applyMatrix(ctm, values[0] ?? 0, values[1] ?? 0));
      }
      continue;
    }
    if (line.endsWith(" c")) {
      const values = parseNumbers(line, "c");
      if (values && values.length === 6) curves += 1;
      continue;
    }
    if (line === "W" || line === "W*" || line === "h") continue;
    if (line === "n") {
      resetPath();
      continue;
    }
    if (["f", "F", "f*", "S", "s", "B", "B*", "b", "b*"].includes(line)) {
      if (points.length > 0 || curves > 0) {
        paths.push({ points, curves, paint: line });
      }
      resetPath();
      continue;
    }
    if (line.endsWith(" gs")) {
      hasGraphicsState = true;
      continue;
    }
    if (line.endsWith(" Do")) {
      const name = line.slice(0, -3).trim();
      if (!name.startsWith("/Image")) continue;
      const center = applyMatrix(ctm, 0.5, 0.5);
      const rawRotation = (Math.atan2(ctm[1], ctm[0]) * 180) / Math.PI;
      images.push({
        center,
        width: Math.hypot(ctm[0], ctm[1]),
        height: Math.hypot(ctm[2], ctm[3]),
        rotation: ((rawRotation % 360) + 360) % 360,
      });
    }
  }
  return { paths, images, hasGraphicsState };
}

function expectPointClose(
  actual: { x: number; y: number } | undefined,
  expected: { x: number; y: number },
  precision = 2,
): void {
  expect(actual).toBeDefined();
  if (!actual) return;
  expect(actual.x).toBeCloseTo(expected.x, precision);
  expect(actual.y).toBeCloseTo(expected.y, precision);
}

function pointKey(point: { x: number; y: number }): string {
  return `${point.x.toFixed(1)},${point.y.toFixed(1)}`;
}

describe("renderPptxToPdf", () => {
  it("renders slides at the presentation size and reports slide progress", async () => {
    const presentation: PptxPresentation = {
      width: 300,
      height: 200,
      slides: [
        { background: "#102030", elements: [] },
        { elements: [] },
        { background: "#FFFFFF", elements: [] },
      ],
      media: [],
      warnings: [],
    };
    const { document, reports, rendered } = await renderAndLoad(presentation);
    expect(rendered).toBe(3);
    expect(reports).toEqual([
      [1, 3],
      [2, 3],
      [3, 3],
    ]);
    expect(document.getPageCount()).toBe(3);
    for (const page of document.getPages()) {
      expect(page.getSize()).toEqual({ width: 300, height: 200 });
    }

    const firstPage = document.getPages()[0];
    if (!firstPage) throw new Error("Missing first page");
    const parsed = parsePage(document, firstPage);
    expect(parsed.paths).toHaveLength(1);
    expect(parsed.paths[0]?.paint).toBe("f");
    expect(pageContent(document, firstPage)).toContain(
      "0.06274509803921569 0.12549019607843137 0.18823529411764706 rg",
    );
  });

  it("stops rendering when cancelled", async () => {
    const presentation: PptxPresentation = {
      width: 300,
      height: 200,
      slides: [{ elements: [] }, { elements: [] }, { elements: [] }],
      media: [],
      warnings: [],
    };
    const output = await PDFDocument.create();
    let checks = 0;
    const reports: Array<[number, number]> = [];
    await expect(
      renderPptxToPdf(output, presentation, {
        assertNotCancelled: () => {
          checks += 1;
          if (checks === 3) throw new Error("cancelled");
        },
        reportSlide: (completed, total) => reports.push([completed, total]),
      }),
    ).rejects.toThrow("cancelled");
    expect(output.getPageCount()).toBe(2);
    expect(reports).toEqual([
      [1, 3],
      [2, 3],
    ]);
  });

  it("wraps, centers, styles, underlines, and sanitizes text", async () => {
    const presentation = singleSlide([
      {
        kind: "shape",
        shape: "rect",
        box: { x: 0, y: 0, width: 60, height: 200 },
        text: makeBody({
          insetLeft: 7.2,
          insetTop: 3.6,
          insetRight: 7.2,
          insetBottom: 3.6,
          paragraphs: [
            {
              alignment: "center",
              runs: [
                run("Hello world", {
                  bold: true,
                  italic: true,
                  underline: true,
                  fontFamily: "serif",
                  color: "#FF0000",
                }),
              ],
            },
          ],
        }),
      },
    ]);
    const { document } = await renderAndLoad(presentation);
    const page = document.getPages()[0];
    if (!page) throw new Error("Missing page");
    const draws = textDraws(document, page);
    expect(draws.map((draw) => draw.text)).toEqual(["Hello", "world"]);
    const first = draws[0];
    const second = draws[1];
    if (!first || !second) throw new Error("Missing wrapped text");
    expect(first.font).toMatch(/^\/Times-BoldItalic-/);
    expect(first.size).toBe(12);
    expect(first.angle).toBeCloseTo(0, 3);
    // Centered within 60pt minus 14.4pt insets; left aligned would be 7.2.
    expect(first.x).toBeGreaterThan(12);
    expect(first.y).toBeGreaterThan(second.y);
    const content = pageContent(document, page);
    expect(content).toContain("1 0 0 rg");
    expect(content).toContain("1 0 0 RG");
    const parsed = parsePage(document, page);
    expect(parsed.paths.filter((path) => path.paint === "S")).toHaveLength(2);
  });

  it("maps built-in font families, weights, italics, and unsupported characters", async () => {
    const presentation = singleSlide([
      {
        kind: "shape",
        shape: "rect",
        box: { x: 0, y: 0, width: 320, height: 260 },
        text: makeBody({
          wrap: false,
          paragraphs: [
            { runs: [run("Bold sans", { bold: true })] },
            {
              runs: [
                run("Mono italic", { fontFamily: "mono", italic: true }),
              ],
            },
            { runs: [run("Serif regular", { fontFamily: "serif" })] },
            { runs: [run("Fallback")] },
            { runs: [run("A\u2603B")] },
          ],
        }),
      },
    ]);
    const { document } = await renderAndLoad(presentation);
    const page = document.getPages()[0];
    if (!page) throw new Error("Missing page");
    const draws = textDraws(document, page);
    expect(draws.slice(0, 3).map((draw) => draw.text)).toEqual([
      "Bold",
      " ",
      "sans",
    ]);
    const fontFor = (text: string) => {
      const draw = draws.find((entry) => entry.text === text);
      if (!draw) throw new Error(`Missing text draw: ${text}`);
      return draw.font;
    };
    expect(fontFor("Bold")).toMatch(/^\/Helvetica-Bold-/);
    expect(fontFor("sans")).toMatch(/^\/Helvetica-Bold-/);
    expect(fontFor("Mono")).toMatch(/^\/Courier-Oblique-/);
    expect(fontFor("Serif")).toMatch(/^\/Times-Roman-/);
    expect(fontFor("Fallback")).toMatch(/^\/Helvetica-/);
    expect(fontFor("A?B")).toMatch(/^\/Helvetica-/);
    expect(draws.some((draw) => draw.text.includes("\u2603"))).toBe(false);
  });

  it("aligns paragraphs, adds bullets, anchors text vertically, and rotates runs", async () => {
    const presentation: PptxPresentation = {
      width: 400,
      height: 300,
      media: [],
      warnings: [],
      slides: [
        {
          elements: [
            {
              kind: "shape",
              shape: "rect",
              box: { x: 0, y: 0, width: 200, height: 180 },
              text: makeBody({
                paragraphs: [
                  { alignment: "left", runs: [run("Hi")] },
                  { alignment: "center", runs: [run("Hi")] },
                  { alignment: "right", runs: [run("Hi")] },
                  { bullet: true, runs: [run("Item")] },
                ],
              }),
            },
          ],
        },
        {
          elements: [
            {
              kind: "shape",
              shape: "rect",
              box: { x: 0, y: 0, width: 80, height: 120 },
              text: makeBody({
                verticalAnchor: "top",
                insetTop: 10,
                insetBottom: 10,
                wrap: false,
                paragraphs: [{ runs: [run("Anchor")] }],
              }),
            },
            {
              kind: "shape",
              shape: "rect",
              box: { x: 100, y: 0, width: 80, height: 120 },
              text: makeBody({
                verticalAnchor: "middle",
                insetTop: 10,
                insetBottom: 10,
                wrap: false,
                paragraphs: [{ runs: [run("Anchor")] }],
              }),
            },
            {
              kind: "shape",
              shape: "rect",
              box: { x: 200, y: 0, width: 80, height: 120 },
              text: makeBody({
                verticalAnchor: "bottom",
                insetTop: 10,
                insetBottom: 10,
                wrap: false,
                paragraphs: [{ runs: [run("Anchor")] }],
              }),
            },
          ],
        },
        {
          elements: [
            {
              kind: "shape",
              shape: "rect",
              box: { x: 40, y: 30, width: 160, height: 80 },
              rotation: 30,
              text: makeBody({
                paragraphs: [{ runs: [run("One\nTwo")] }],
              }),
            },
          ],
        },
      ],
    };
    const { document } = await renderAndLoad(presentation);

    const alignmentPage = document.getPages()[0];
    if (!alignmentPage) throw new Error("Missing alignment page");
    const alignmentDraws = textDraws(document, alignmentPage);
    const his = alignmentDraws.filter((draw) => draw.text === "Hi");
    expect(his).toHaveLength(3);
    const [left, center, right] = his;
    if (!left || !center || !right) throw new Error("Missing aligned draws");
    expect(left.x).toBeCloseTo(0, 2);
    expect(center.x).toBeGreaterThan(left.x + 50);
    expect(right.x).toBeGreaterThan(center.x + 50);
    expect(alignmentDraws.map((draw) => draw.text)).toContain("- ");
    expect(alignmentDraws.map((draw) => draw.text)).toContain("Item");

    const anchorPage = document.getPages()[1];
    if (!anchorPage) throw new Error("Missing anchor page");
    const anchors = textDraws(document, anchorPage);
    expect(anchors.map((draw) => draw.text)).toEqual([
      "Anchor",
      "Anchor",
      "Anchor",
    ]);
    const [top, middle, bottom] = anchors;
    if (!top || !middle || !bottom) throw new Error("Missing anchored text");
    expect(top.y).toBeGreaterThan(middle.y + 20);
    expect(middle.y).toBeGreaterThan(bottom.y + 20);

    const rotatedPage = document.getPages()[2];
    if (!rotatedPage) throw new Error("Missing rotated page");
    const rotated = textDraws(document, rotatedPage);
    expect(rotated.map((draw) => draw.text)).toEqual(["One", "Two"]);
    for (const draw of rotated) {
      expect(draw.angle).toBeCloseTo(-30, 2);
    }
    const [one, two] = rotated;
    if (!one || !two) throw new Error("Missing rotated lines");
    expect(one.y).toBeGreaterThan(two.y);
  });

  it("draws rotated rectangles, ellipses, and lines with fills and strokes", async () => {
    const presentation = singleSlide([
      {
        kind: "shape",
        shape: "rect",
        box: { x: 100, y: 50, width: 100, height: 20 },
        rotation: 90,
        fill: { color: "#112233" },
      },
      {
        kind: "shape",
        shape: "ellipse",
        box: { x: 60, y: 10, width: 40, height: 20 },
        rotation: 45,
        fill: { color: "#445566" },
        stroke: { color: "#778899", width: 2, opacity: 0.5 },
      },
      {
        kind: "shape",
        shape: "line",
        box: { x: 10, y: 10, width: 100, height: 0 },
        rotation: 90,
        stroke: { color: "#00AA00", width: 2 },
      },
    ]);
    const { document } = await renderAndLoad(presentation);
    const page = document.getPages()[0];
    if (!page) throw new Error("Missing page");
    const parsed = parsePage(document, page);
    expect(parsed.paths).toHaveLength(3);

    const rect = parsed.paths.find((path) => path.points.length === 4);
    if (!rect) throw new Error("Missing rectangle path");
    const corners = new Set(rect.points.map(pointKey));
    expect(corners).toEqual(
      new Set(
        [
          { x: 140, y: 190 },
          { x: 160, y: 190 },
          { x: 140, y: 290 },
          { x: 160, y: 290 },
        ].map(pointKey),
      ),
    );
    expect(rect.paint).toBe("f");

    const ellipse = parsed.paths.find((path) => path.curves > 0);
    expect(ellipse).toBeDefined();
    expect(ellipse?.paint).toBe("B");

    const line = parsed.paths.find((path) => path.paint === "S");
    if (!line) throw new Error("Missing line path");
    const uniqueLinePoints = [
      ...new Map(line.points.map((point) => [pointKey(point), point])).values(),
    ].sort((left, right) => left.y - right.y);
    expect(uniqueLinePoints).toHaveLength(2);
    expectPointClose(uniqueLinePoints[0], { x: 60, y: 240 });
    expectPointClose(uniqueLinePoints[1], { x: 60, y: 340 });
    const content = pageContent(document, page);
    expect(content).toContain("0.06666666666666667 0.13333333333333333 0.2 rg");
    expect(content).toContain("0.26666666666666666 0.3333333333333333 0.4 rg");
  });

  it("renders tables with cell fills, borders, and positioned text", async () => {
    const tableBody = (text: string, bold = false) =>
      makeBody({
        insetLeft: 7.2,
        insetTop: 3.6,
        insetRight: 7.2,
        insetBottom: 3.6,
        paragraphs: [{ runs: [run(text, { fontSize: 10, bold })] }],
      });
    const table: PptxTableElement = {
      kind: "table",
      box: { x: 10, y: 60, width: 140, height: 45 },
      columns: [60, 80],
      rows: [
        {
          height: 20,
          cells: [
            {
              text: tableBody("Alpha", true),
              fill: { color: "#EEEEEE" },
            },
            { text: tableBody("Beta") },
          ],
        },
        {
          height: 25,
          cells: [
            { text: tableBody("42") },
            { text: tableBody("Gamma") },
          ],
        },
      ],
    };
    const { document } = await renderAndLoad(singleSlide([table]));
    const page = document.getPages()[0];
    if (!page) throw new Error("Missing page");
    const draws = textDraws(document, page);
    const byText = (text: string) => {
      const draw = draws.find((entry) => entry.text === text);
      if (!draw) throw new Error(`Missing table text: ${text}`);
      return draw;
    };
    const alpha = byText("Alpha");
    const beta = byText("Beta");
    const value = byText("42");
    const gamma = byText("Gamma");
    expect(alpha.x).toBeCloseTo(17.2, 2);
    expect(beta.x).toBeCloseTo(77.2, 2);
    expect(gamma.x).toBeCloseTo(77.2, 2);
    expect(alpha.font).toMatch(/^\/Helvetica-Bold-/);
    expect(beta.font).toMatch(/^\/Helvetica-/);
    expect(alpha.y).toBeGreaterThan(gamma.y);
    expect(value.x).toBeCloseTo(17.2, 2);
    expect(value.y).toBeCloseTo(gamma.y, 3);

    const parsed = parsePage(document, page);
    expect(parsed.paths).toHaveLength(4);
    expect(parsed.paths.map((path) => path.paint).sort()).toEqual([
      "B",
      "S",
      "S",
      "S",
    ]);
    expect(pageContent(document, page)).toContain(
      "0.9333333333333333 0.9333333333333333 0.9333333333333333 rg",
    );
  });

  it("embeds and crops, flips, rotates, and fades PNG and JPEG images", async () => {
    const presentation: PptxPresentation = {
      width: 200,
      height: 100,
      warnings: [],
      media: [
        {
          id: "png",
          type: "png",
          bytes: toArrayBuffer(base64Bytes(PNG_BASE64)),
        },
        {
          id: "jpg",
          type: "jpg",
          bytes: toArrayBuffer(base64Bytes(JPEG_BASE64)),
        },
      ],
      slides: [
        {
          elements: [
            {
              kind: "image",
              mediaId: "png",
              box: { x: 20, y: 10, width: 100, height: 50 },
              rotation: 30,
              flipH: true,
              flipV: true,
              crop: { left: 0.2, top: 0.1, right: 0.1, bottom: 0.2 },
              opacity: 0.5,
            },
          ],
        },
        {
          elements: [
            {
              kind: "image",
              mediaId: "jpg",
              box: { x: 10, y: 20, width: 80, height: 60 },
            },
          ],
        },
      ],
    };
    const { document } = await renderAndLoad(presentation);
    const firstPage = document.getPages()[0];
    const secondPage = document.getPages()[1];
    if (!firstPage || !secondPage) throw new Error("Missing image pages");

    const firstParsed = parsePage(document, firstPage);
    expect(firstParsed.images).toHaveLength(1);
    const cropped = firstParsed.images[0];
    if (!cropped) throw new Error("Missing cropped image");
    const visibleWidth = 1 - 0.2 - 0.1;
    const visibleHeight = 1 - 0.1 - 0.2;
    const fullWidth = 100 / visibleWidth;
    const fullHeight = 50 / visibleHeight;
    // Mirrored full-image centre before rotation:
    const fullLeft = 20 - 0.2 * fullWidth;
    const fullBottom = 100 - (10 - 0.1 * fullHeight) - fullHeight;
    const preCenterX = 70 + (70 - (fullLeft + fullWidth / 2));
    const preCenterY = 65 + (65 - (fullBottom + fullHeight / 2));
    const radians = (-30 * Math.PI) / 180;
    const dx = preCenterX - 70;
    const dy = preCenterY - 65;
    const expectedCenter = {
      x: 70 + dx * Math.cos(radians) - dy * Math.sin(radians),
      y: 65 + dx * Math.sin(radians) + dy * Math.cos(radians),
    };
    expectPointClose(cropped.center, expectedCenter, 2);
    expect(cropped.width).toBeCloseTo(fullWidth, 2);
    expect(cropped.height).toBeCloseTo(fullHeight, 2);
    expect(cropped.rotation).toBeCloseTo(150, 1);
    expect(firstParsed.hasGraphicsState).toBe(true);

    const secondParsed = parsePage(document, secondPage);
    expect(secondParsed.images).toHaveLength(1);
    const plain = secondParsed.images[0];
    if (!plain) throw new Error("Missing plain image");
    expectPointClose(plain.center, { x: 50, y: 50 }, 2);
    expect(plain.width).toBeCloseTo(80, 2);
    expect(plain.height).toBeCloseTo(60, 2);
    expect(plain.rotation).toBeCloseTo(0, 2);
  });

  it("rejects missing and unreadable embedded images", async () => {
    const missing = singleSlide([
      {
        kind: "image",
        mediaId: "missing",
        box: { x: 0, y: 0, width: 50, height: 50 },
      },
    ]);
    await expect(renderAndLoad(missing)).rejects.toThrow(
      /missing from the file/,
    );

    const unreadable: PptxPresentation = {
      width: 200,
      height: 100,
      slides: [
        {
          elements: [
            {
              kind: "image",
              mediaId: "broken",
              box: { x: 0, y: 0, width: 50, height: 50 },
            },
          ],
        },
      ],
      media: [
        {
          id: "broken",
          type: "png",
          bytes: toArrayBuffer(new Uint8Array([1, 2, 3, 4])),
        },
      ],
      warnings: [],
    };
    await expect(renderAndLoad(unreadable)).rejects.toThrow(
      /could not be read/,
    );
  });
});
