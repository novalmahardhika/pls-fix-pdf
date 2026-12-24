import path from "node:path";
import { readFile } from "node:fs/promises";

import { expect, test, type Locator, type Page } from "@playwright/test";
import { strFromU8, unzipSync } from "fflate";
import {
  PDFArray,
  PDFDocument,
  PDFRawStream,
  decodePDFRawStream,
} from "pdf-lib";

const FIXTURES = path.join(process.cwd(), "e2e", "fixtures");

type Matrix = [number, number, number, number, number, number];

const IDENTITY_MATRIX: Matrix = [1, 0, 0, 1, 0, 0];

interface ImageDrawTransform {
  center: { x: number; y: number };
  width: number;
  height: number;
  rotation: number;
}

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

function normalizeDegrees(angle: number): number {
  return ((angle % 360) + 360) % 360;
}

function pageContent(document: PDFDocument, pageIndex: number): string {
  const page = document.getPages()[pageIndex];
  if (!page) throw new Error(`Missing page ${pageIndex + 1}`);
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

function pdfText(document: PDFDocument, pageIndex: number): string {
  const content = pageContent(document, pageIndex);
  const tokens: string[] = [];
  for (const match of content.matchAll(/<([0-9A-Fa-f]+)>\s*Tj/g)) {
    const hex = match[1] ?? "";
    let text = "";
    for (let index = 0; index + 1 < hex.length; index += 2) {
      text += String.fromCharCode(
        Number.parseInt(hex.slice(index, index + 2), 16),
      );
    }
    tokens.push(text);
  }
  return tokens.join("");
}

function imageDrawTransforms(
  document: PDFDocument,
  pageIndex: number,
): ImageDrawTransform[] {
  let ctm = IDENTITY_MATRIX;
  const stack: Matrix[] = [];
  const draws: ImageDrawTransform[] = [];

  for (const rawLine of pageContent(document, pageIndex).split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;
    if (line === "q") {
      stack.push(ctm);
      continue;
    }
    if (line === "Q") {
      ctm = stack.pop() ?? IDENTITY_MATRIX;
      continue;
    }
    if (line.endsWith(" cm")) {
      const values = line
        .split(/\s+/)
        .slice(0, -1)
        .map(Number);
      if (values.length === 6 && values.every(Number.isFinite)) {
        const [a = 0, b = 0, c = 0, d = 0, e = 0, f = 0] = values;
        ctm = multiplyMatrix(ctm, [a, b, c, d, e, f]);
      }
      continue;
    }
    if (line.endsWith(" Do")) {
      const name = line.slice(0, -3).trim();
      if (!name.startsWith("/Image")) continue;
      draws.push({
        center: applyMatrix(ctm, 0.5, 0.5),
        width: Math.hypot(ctm[0], ctm[1]),
        height: Math.hypot(ctm[2], ctm[3]),
        rotation: normalizeDegrees(
          (Math.atan2(ctm[1], ctm[0]) * 180) / Math.PI,
        ),
      });
    }
  }
  return draws;
}

function hexEncoded(text: string): string {
  return Buffer.from(text, "latin1").toString("hex").toUpperCase();
}

function fixture(name: string): string {
  return path.join(FIXTURES, name);
}

async function upload(page: Page, names: string[]) {
  await page.goto("/");
  await page
    .locator('input[type="file"]')
    .first()
    .setInputFiles(names.map(fixture));
}

async function exportPdf(page: Page, buttonName: string | RegExp) {
  const downloadPromise = page.waitForEvent("download");
  await page.getByRole("button", { name: buttonName, exact: true }).click();
  const download = await downloadPromise;
  const filePath = await download.path();
  if (!filePath) throw new Error("Download had no path");
  return { download, filePath };
}

async function readDownloadedPdf(page: Page, buttonName: string | RegExp) {
  const { download, filePath } = await exportPdf(page, buttonName);
  const bytes = await readFile(filePath);
  return { document: await PDFDocument.load(bytes), download };
}

async function previewPixel(page: Page, x: number, y: number) {
  return page.getByRole("img", { name: "Background preview" }).evaluate(
    (canvas, point) => {
      const context = (canvas as HTMLCanvasElement).getContext("2d");
      if (!context) throw new Error("Missing canvas context");
      return Array.from(context.getImageData(point.x, point.y, 1, 1).data);
    },
    { x, y },
  );
}

async function previewOverlayPixel(page: Page, x: number, y: number) {
  return page.getByRole("img", { name: "Background preview" }).evaluate(
    (canvas, point) => {
      const overlay = canvas.nextElementSibling;
      if (!(overlay instanceof HTMLCanvasElement)) {
        throw new Error("Missing selection overlay canvas");
      }
      const context = overlay.getContext("2d");
      if (!context) throw new Error("Missing overlay context");
      return Array.from(
        context.getImageData(point.x, point.y, 1, 1).data,
      );
    },
    { x, y },
  );
}

async function previewOverlayAlpha(page: Page, x: number, y: number) {
  const pixel = await previewOverlayPixel(page, x, y);
  return pixel[3] ?? 0;
}

async function sampleImagePixels(
  page: Page,
  bytes: Uint8Array,
  points: Array<{ x: number; y: number }>,
) {
  const encoded = Buffer.from(bytes).toString("base64");
  return page.evaluate(
    async ({ base64, samples }) => {
      const binary = atob(base64);
      const data = new Uint8Array(binary.length);
      for (let index = 0; index < binary.length; index += 1) {
        data[index] = binary.charCodeAt(index);
      }
      const bitmap = await createImageBitmap(new Blob([data]));
      const canvas = document.createElement("canvas");
      canvas.width = bitmap.width;
      canvas.height = bitmap.height;
      const context = canvas.getContext("2d");
      if (!context) throw new Error("Missing canvas context");
      context.drawImage(bitmap, 0, 0);
      bitmap.close();
      return {
        width: canvas.width,
        height: canvas.height,
        pixels: samples.map(({ x, y }) =>
          Array.from(context.getImageData(x, y, 1, 1).data),
        ),
      };
    },
    { base64: encoded, samples: points },
  );
}

async function expectInViewport(locator: Locator, width: number) {
  await expect
    .poll(async () => {
      const box = await locator.boundingBox();
      if (!box) return false;
      return box.x >= -0.5 && box.x + box.width <= width + 0.5;
    })
    .toBe(true);
}

async function expectConvertTabsLayout(page: Page, width: number) {
  const list = page.getByRole("tablist");
  await expect(list).toBeVisible();
  await expect
    .poll(async () => {
      const listBox = await list.boundingBox();
      if (!listBox) return false;
      if (listBox.x < -0.5 || listBox.x + listBox.width > width + 0.5) {
        return false;
      }
      const tabs = page.getByRole("tab");
      const count = await tabs.count();
      for (let index = 0; index < count; index += 1) {
        const tab = tabs.nth(index);
        if (!(await tab.isVisible())) continue;
        const box = await tab.boundingBox();
        if (!box) return false;
        const contained =
          box.x >= listBox.x - 0.5 &&
          box.x + box.width <= listBox.x + listBox.width + 0.5 &&
          box.y >= listBox.y - 0.5 &&
          box.y + box.height <= listBox.y + listBox.height + 0.5;
        if (!contained) return false;
      }
      return true;
    })
    .toBe(true);
}

test.describe("landing and workspace", () => {
  test("opens a PDF, rotates and deletes pages, and exports", async ({
    page,
  }) => {
    await upload(page, ["sample-3p.pdf"]);

    await expect(page.getByText("3 pages").first()).toBeVisible();
    await expect(page.getByText("1 file").first()).toBeVisible();

    await page.getByRole("button", { name: "Actions for page 1" }).click();
    await page.getByRole("menuitem", { name: "Rotate right" }).click();

    const { document } = await readDownloadedPdf(page, "Export");
    expect(document.getPageCount()).toBe(3);
    expect(document.getPages()[0]?.getRotation().angle).toBe(90);

    await page.getByRole("button", { name: "Actions for page 2" }).click();
    await page.getByRole("menuitem", { name: "Delete page" }).click();
    await expect(page.getByText("2 pages").first()).toBeVisible();

    await page.getByRole("button", { name: "Undo" }).click();
    await expect(page.getByText("3 pages").first()).toBeVisible();
  });

  test("merges multiple PDFs into one file", async ({ page }) => {
    await upload(page, ["sample-3p.pdf", "sample-5p.pdf"]);
    await expect(page.getByText("8 pages").first()).toBeVisible();

    const { document } = await readDownloadedPdf(page, "Export");
    expect(document.getPageCount()).toBe(8);
  });

  test("splits a PDF into a zip of parts", async ({ page }) => {
    await upload(page, ["sample-5p.pdf"]);
    await page.getByRole("button", { name: "Split", exact: true }).click();
    await page.getByRole("button", { name: "One zip" }).click();

    const { download, filePath } = await exportPdf(
      page,
      "Split into 2 PDFs",
    );
    expect(download.suggestedFilename()).toContain(".zip");
    const bytes = await readFile(filePath);
    const entries = Object.keys(unzipSync(new Uint8Array(bytes)));
    expect(entries).toHaveLength(2);
  });

  test("optimizes and compresses a PDF", async ({ page }) => {
    await upload(page, ["sample-3p.pdf"]);
    await page.getByRole("button", { name: "Compress", exact: true }).click();

    const optimized = await readDownloadedPdf(page, "Optimize PDF");
    expect(optimized.document.getPageCount()).toBe(3);

    await page.getByRole("button", { name: "Rasterize" }).click();
    const rasterized = await readDownloadedPdf(page, "Compress PDF");
    expect(rasterized.document.getPageCount()).toBe(3);
  });

  test("optimizing a PDF preserves its form fields", async ({ page }) => {
    await upload(page, ["sample-form.pdf"]);
    await page.getByRole("button", { name: "Compress", exact: true }).click();

    const { document } = await readDownloadedPdf(page, "Optimize PDF");
    const fields = document
      .getForm()
      .getFields()
      .map((field) => field.getName())
      .sort();
    expect(fields).toEqual(["agree", "color", "fullName"]);
  });

  test("compresses images into a zip of JPGs", async ({ page }) => {
    await upload(page, ["image-a.png", "image-b.jpg"]);
    await page.getByRole("button", { name: "Compress", exact: true }).click();
    await expect(
      page.getByRole("heading", { name: "Image queue" }),
    ).toBeVisible();

    const { download, filePath } = await exportPdf(page, "Compress 2 images");
    expect(download.suggestedFilename()).toContain(".zip");
    const entries = unzipSync(new Uint8Array(await readFile(filePath)));
    const names = Object.keys(entries);
    expect(names).toHaveLength(2);
    expect(names.every((name) => name.endsWith(".jpg"))).toBe(true);
    for (const name of names) {
      const entry = entries[name];
      expect(entry?.[0]).toBe(0xff);
      expect(entry?.[1]).toBe(0xd8);
    }
  });

  test("converts PDF text to a Word document", async ({ page }) => {
    await upload(page, ["sample-3p.pdf"]);
    await page.getByRole("button", { name: "Convert", exact: true }).click();
    await expectConvertTabsLayout(page, 1280);
    await page.getByRole("tab", { name: /PDF → Word/ }).click();

    const { download, filePath } = await exportPdf(page, "Export Word (.docx)");
    expect(download.suggestedFilename()).toContain(".docx");
    const entries = unzipSync(new Uint8Array(await readFile(filePath)));
    const xml = strFromU8(entries["word/document.xml"] ?? new Uint8Array());
    expect(xml).toContain("Sample page 1");
    expect(xml).toContain("Sample page 3");
    expect(xml).toContain('w:type="page"');
  });

  test("converts a Word document to PDF", async ({ page }) => {
    await upload(page, ["sample-word.docx"]);
    await expect(
      page.getByRole("heading", { name: "Word queue" }),
    ).toBeVisible();

    const { download, filePath } = await exportPdf(
      page,
      "Convert 1 Word file to PDF",
    );
    expect(download.suggestedFilename()).toContain(".pdf");
    const bytes = await readFile(filePath);
    const document = await PDFDocument.load(bytes);
    expect(document.getPageCount()).toBeGreaterThanOrEqual(1);
    expect(document.getTitle()).toBe("sample-word");
  });

  test("converts PDF pages to a PowerPoint presentation", async ({ page }) => {
    await upload(page, ["sample-3p.pdf"]);
    await page.getByRole("button", { name: "Convert", exact: true }).click();
    await page.getByRole("tab", { name: "PDF to PowerPoint" }).click();
    await expect(
      page.getByText(/Each page becomes a full-slide image/),
    ).toBeVisible();

    const { download, filePath } = await exportPdf(
      page,
      "Export PowerPoint (.pptx)",
    );
    expect(download.suggestedFilename()).toBe("sample-3p.pptx");
    const entries = unzipSync(new Uint8Array(await readFile(filePath)));
    const names = Object.keys(entries);
    expect(names).toContain("[Content_Types].xml");
    expect(names).toContain("ppt/presentation.xml");
    expect(names).toContain("ppt/slides/slide1.xml");
    expect(names).toContain("ppt/slides/slide2.xml");
    expect(names).toContain("ppt/slides/slide3.xml");

    const mediaNames = names.filter((name) =>
      /^ppt\/media\/image\d+\.jpg$/.test(name),
    );
    expect(mediaNames).toHaveLength(3);
    for (const mediaName of mediaNames) {
      const data = entries[mediaName];
      expect(data?.[0]).toBe(0xff);
      expect(data?.[1]).toBe(0xd8);
      expect((data?.length ?? 0) > 1000).toBe(true);
    }

    const presentation = strFromU8(
      entries["ppt/presentation.xml"] ?? new Uint8Array(),
    );
    // The first page (595 x 842 pt) sets the slide size.
    expect(presentation).toContain('cx="7556500"');
    expect(presentation).toContain('cy="10693400"');
    expect(presentation).toContain('<p:sldId id="256" r:id="rId2"/>');
    expect(presentation).toContain('<p:sldId id="257" r:id="rId3"/>');
    expect(presentation).toContain('<p:sldId id="258" r:id="rId4"/>');

    const firstSlide = strFromU8(
      entries["ppt/slides/slide1.xml"] ?? new Uint8Array(),
    );
    expect(firstSlide).toContain("<p:pic>");
    expect(firstSlide).toContain('x="0" y="0"');
    expect(firstSlide).toContain('cx="7556500" cy="10693400"');
    expect(firstSlide).not.toContain("<a:t>");

    // The landscape second page is fitted and centered in the portrait slide.
    const secondSlide = strFromU8(
      entries["ppt/slides/slide2.xml"] ?? new Uint8Array(),
    );
    const transform =
      /<p:spPr><a:xfrm><a:off x="0" y="(\d+)"\/><a:ext cx="(\d+)" cy="(\d+)"\/>/.exec(
        secondSlide,
      );
    if (!transform) throw new Error("Missing fitted slide transform");
    expect(Number(transform[1])).toBeGreaterThan(0);
    expect(Number(transform[2])).toBe(7556500);
    expect(Number(transform[3])).toBeLessThan(10693400);

    const thirdSlide = strFromU8(
      entries["ppt/slides/slide3.xml"] ?? new Uint8Array(),
    );
    expect(thirdSlide).toContain('x="0" y="0"');
    expect(thirdSlide).toContain('cx="7556500" cy="10693400"');
  });

  test("converts a PowerPoint presentation to a selectable PDF", async ({
    page,
  }) => {
    await upload(page, ["sample-deck.pptx"]);
    await expect(
      page.getByRole("heading", { name: "Your PowerPoint files are ready" }),
    ).toBeVisible();
    await page.getByRole("button", { name: "Open PowerPoint to PDF" }).click();
    await expect(
      page.getByRole("heading", { name: "PowerPoint queue" }),
    ).toBeVisible();
    await expect(page.getByText("PowerPoint queue · 1 file").first()).toBeVisible();

    const { download, filePath } = await exportPdf(
      page,
      "Convert 1 PowerPoint file to PDF",
    );
    expect(download.suggestedFilename()).toBe("sample-deck.pdf");
    const document = await PDFDocument.load(await readFile(filePath));
    expect(document.getPageCount()).toBe(2);
    for (const pdfPage of document.getPages()) {
      expect(pdfPage.getSize()).toEqual({ width: 960, height: 540 });
    }

    const firstText = pdfText(document, 0);
    expect(firstText).toContain("Quarterly Review");
    expect(firstText).toContain("Hello from PowerPoint");
    expect(firstText).toContain("- Editable text becomes PDF text");
    expect(firstText).toContain("Built-in fonts only");
    expect(firstText).toContain("Metric");
    expect(firstText).toContain("Revenue");
    expect(firstText).toContain("42");
    expect(pdfText(document, 1)).toContain("Thank you");

    const firstImages = imageDrawTransforms(document, 0);
    expect(firstImages).toHaveLength(1);
    const chartImage = firstImages[0];
    if (!chartImage) throw new Error("Missing chart image draw");
    expect(chartImage.center.x).toBeCloseTo(604.71, 1);
    expect(chartImage.center.y).toBeCloseTo(380, 1);
    expect(chartImage.width).toBeCloseTo(211.76, 1);
    expect(chartImage.height).toBeCloseTo(120, 1);
    expect(chartImage.rotation).toBeCloseTo(0, 1);

    const secondImages = imageDrawTransforms(document, 1);
    expect(secondImages).toHaveLength(1);
    const closingImage = secondImages[0];
    if (!closingImage) throw new Error("Missing closing image draw");
    expect(closingImage.center.x).toBeCloseTo(481.45, 1);
    expect(closingImage.center.y).toBeCloseTo(318, 1);
    expect(closingImage.width).toBeCloseTo(144, 1);
    expect(closingImage.height).toBeCloseTo(144, 1);
    // The fixture rotates 15° clockwise (900000 / 60000) and flips
    // horizontally, so the effective page-space x-axis points at 165°.
    expect(closingImage.rotation).toBeCloseTo(165, 0);

    await expect(
      page.getByText("Some PowerPoint features were skipped"),
    ).toBeVisible();
    await expect(page.getByText(/Charts were skipped/)).toBeVisible();
    await expect(
      page.getByText(/Animations and transitions were skipped/),
    ).toBeVisible();
    await expect(page.getByText("PowerPoint to PDF ready")).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "PowerPoint queue" }),
    ).toHaveCount(0);
  });

  test("replaces non-Latin PowerPoint text and warns about it", async ({
    page,
  }) => {
    await upload(page, ["nonlatin-deck.pptx"]);
    await page.getByRole("button", { name: "Open PowerPoint to PDF" }).click();
    const { filePath } = await exportPdf(
      page,
      "Convert 1 PowerPoint file to PDF",
    );
    const document = await PDFDocument.load(await readFile(filePath));
    expect(document.getPageCount()).toBe(1);
    expect(pdfText(document, 0)).toContain("Hello ???");
    await expect(
      page.getByText("Some PowerPoint features were skipped"),
    ).toBeVisible();
    await expect(
      page.getByText(/Characters outside standard PDF fonts were replaced/),
    ).toBeVisible();
  });

  test("rejects corrupt PowerPoint files without downloading", async ({
    page,
  }) => {
    await upload(page, ["broken.pptx"]);
    await page.getByRole("button", { name: "Open PowerPoint to PDF" }).click();
    const downloads: string[] = [];
    page.on("download", (download) => {
      downloads.push(download.suggestedFilename());
    });
    await page
      .getByRole("button", { name: "Convert 1 PowerPoint file to PDF" })
      .click();
    await expect(
      page.getByText("That file is not a valid .pptx presentation."),
    ).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "PowerPoint queue" }),
    ).toBeVisible();
    expect(downloads).toEqual([]);
  });

  test("rejects encrypted PowerPoint files with a password message", async ({
    page,
  }) => {
    await upload(page, ["encrypted.pptx"]);
    await page.getByRole("button", { name: "Open PowerPoint to PDF" }).click();
    await page
      .getByRole("button", { name: "Convert 1 PowerPoint file to PDF" })
      .click();
    await expect(
      page.getByText(
        "Password-protected PowerPoint files aren't supported. Save the presentation as an unencrypted .pptx file.",
      ),
    ).toBeVisible();
    await expect(
      page
        .getByRole("tabpanel", { name: "PowerPoint to PDF" })
        .getByText("encrypted.pptx"),
    ).toBeVisible();
  });

  test("rejects legacy PowerPoint files during intake", async ({ page }) => {
    await upload(page, ["legacy.ppt"]);
    await expect(page.getByText(/Legacy \.ppt files aren't supported/)).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "Your PowerPoint files are ready" }),
    ).toHaveCount(0);
    await expect(
      page.getByRole("button", {
        name: "Drop PDFs, images, Word, or PowerPoint files here, or click to browse",
      }),
    ).toBeVisible();
  });

  test("converts PDF pages to a zip of images", async ({ page }) => {
    await upload(page, ["sample-3p.pdf"]);
    await page.getByRole("button", { name: "Convert", exact: true }).click();

    const { download, filePath } = await exportPdf(page, "Export 3 images");
    expect(download.suggestedFilename()).toContain(".zip");
    const bytes = await readFile(filePath);
    const entries = Object.keys(unzipSync(new Uint8Array(bytes)));
    expect(entries).toHaveLength(3);
    expect(entries.every((name) => name.endsWith(".jpg"))).toBe(true);
  });

  test("builds a PDF from images", async ({ page }) => {
    await upload(page, ["image-a.png", "image-b.jpg"]);

    await expect(
      page.getByRole("heading", { name: "Image queue" }),
    ).toBeVisible();
    const { document } = await readDownloadedPdf(
      page,
      "Create PDF from 2 images",
    );
    expect(document.getPageCount()).toBe(2);
  });

  test("stamps a watermark and page numbers", async ({ page }) => {
    await upload(page, ["sample-3p.pdf"]);

    await page.getByRole("button", { name: "Watermark", exact: true }).click();
    const watermarked = await readDownloadedPdf(page, "Apply watermark");
    expect(watermarked.document.getPageCount()).toBe(3);

    await page
      .getByRole("button", { name: "Page numbers", exact: true })
      .click();
    const numbered = await readDownloadedPdf(page, "Add page numbers");
    expect(numbered.document.getPageCount()).toBe(3);
  });

  test("drags a signature onto a rotated page and exports it at that position", async ({
    page,
  }) => {
    await upload(page, ["sample-3p.pdf"]);

    await page.getByRole("button", { name: "Actions for page 1" }).click();
    await page.getByRole("menuitem", { name: "Rotate right" }).click();

    await page
      .getByRole("button", { name: "Fill & sign", exact: true })
      .click();
    await page.getByRole("tab", { name: "Sign" }).click();
    await page.getByRole("button", { name: "New signature" }).click();
    await page.getByRole("tab", { name: "Type" }).click();
    await page.getByLabel("Name for typed signature").fill("Basel");
    await page.getByRole("button", { name: "Use typed signature" }).click();

    const stage = page.getByRole("group", {
      name: /Signature placement preview for page 1/,
    });
    const signature = page.getByRole("button", {
      name: /Signature 1 on page 1/,
    });
    await expect(signature).toBeVisible();

    const stageMetrics = await stage.evaluate((element) => {
      const rect = element.getBoundingClientRect();
      return {
        left: rect.left + element.clientLeft,
        top: rect.top + element.clientTop,
        width: element.clientWidth,
        height: element.clientHeight,
      };
    });
    const initialBox = await signature.boundingBox();
    if (!initialBox) throw new Error("Signature overlay has no bounding box");

    const targetX = stageMetrics.left + stageMetrics.width * 0.3;
    const targetY = stageMetrics.top + stageMetrics.height * 0.35;
    await page.mouse.move(
      initialBox.x + initialBox.width / 2,
      initialBox.y + initialBox.height / 2,
    );
    await page.mouse.down();
    await page.mouse.move(targetX, targetY, { steps: 8 });
    await page.mouse.up();

    const movedBox = await signature.boundingBox();
    if (!movedBox) throw new Error("Signature overlay disappeared");
    const placed = {
      xRatio:
        (movedBox.x + movedBox.width / 2 - stageMetrics.left) /
        stageMetrics.width,
      yRatio:
        (movedBox.y + movedBox.height / 2 - stageMetrics.top) /
        stageMetrics.height,
    };
    expect(placed.xRatio).toBeCloseTo(0.3, 2);
    expect(placed.yRatio).toBeCloseTo(0.35, 2);

    // The organize grid mirrors the placement on the page card.
    await page.getByRole("button", { name: "Organize", exact: true }).click();
    await expect(page.locator("[data-page-signature-overlay]")).toHaveCount(1);
    await page.getByRole("button", { name: "Fill & sign", exact: true }).click();
    await page.getByRole("tab", { name: "Sign" }).click();
    await expect(
      page.getByRole("group", { name: /Signature placement preview for page 1/ }),
    ).toBeVisible();

    const { document } = await readDownloadedPdf(page, "Place signature");
    const signedPage = document.getPages()[0];
    expect(signedPage?.getRotation().angle).toBe(90);
    const draws = imageDrawTransforms(document, 0);
    expect(draws).toHaveLength(1);
    const draw = draws[0];
    if (!draw) throw new Error("Signature image was not drawn");

    const sourceWidth = 595;
    const sourceHeight = 842;
    const displayWidth = sourceHeight;
    const displayHeight = sourceWidth;
    // /Rotate 90 maps PDF (x, y) to displayed (y, x).
    const expectedCenter = {
      x: placed.yRatio * displayHeight,
      y: placed.xRatio * displayWidth,
    };
    expect(Math.abs(draw.center.x - expectedCenter.x)).toBeLessThan(4);
    expect(Math.abs(draw.center.y - expectedCenter.y)).toBeLessThan(4);
    expect(draw.rotation).toBeCloseTo(90, 1);
    expect(draw.width).toBeCloseTo(0.28 * displayWidth, 0);
  });

  test("uploads a signature image with an auto-removed or solid background", async ({
    page,
  }) => {
    await upload(page, ["sample-3p.pdf"]);

    await page
      .getByRole("button", { name: "Fill & sign", exact: true })
      .click();
    await page.getByRole("tab", { name: "Sign" }).click();
    await page.getByRole("button", { name: "New signature" }).click();
    await page.getByRole("tab", { name: "Upload" }).click();
    await page
      .getByLabel("Signature image file")
      .setInputFiles(fixture("signature-photo.png"));

    const preview = page.getByRole("img", {
      name: "Preview of signature-photo",
    });
    await expect(preview).toBeVisible();
    const removeWhite = page.getByRole("switch", {
      name: "Remove white background",
    });
    await expect(removeWhite).toBeChecked();

    // The opaque photo keeps its 240x96 frame while the background is solid.
    await removeWhite.click();
    await expect(removeWhite).not.toBeChecked();
    await expect(preview).toHaveJSProperty("naturalWidth", 240);
    await expect(preview).toHaveJSProperty("naturalHeight", 96);

    // Auto-removal turns white paper transparent and trims to the ink.
    await removeWhite.click();
    await expect
      .poll(async () =>
        preview.evaluate(
          (image: HTMLImageElement) => image.naturalWidth / image.naturalHeight,
        ),
      )
      .toBeCloseTo(208 / 64, 1);

    await page.getByRole("button", { name: "Use image" }).click();
    await expect(
      page.getByRole("button", { name: /signature-photo on page 1/ }),
    ).toBeVisible();

    const { document } = await readDownloadedPdf(page, "Place signature");
    const draws = imageDrawTransforms(document, 0);
    expect(draws).toHaveLength(1);
    const draw = draws[0];
    if (!draw) throw new Error("Uploaded signature image was not drawn");
    expect(draw.width).toBeCloseTo(0.28 * 595, 0);
    expect(draw.width / draw.height).toBeCloseTo(208 / 64, 1);
  });

  test("uses a transparent PNG signature upload as-is", async ({ page }) => {
    await upload(page, ["sample-3p.pdf"]);

    await page
      .getByRole("button", { name: "Fill & sign", exact: true })
      .click();
    await page.getByRole("tab", { name: "Sign" }).click();
    await page.getByRole("button", { name: "New signature" }).click();
    await page.getByRole("tab", { name: "Upload" }).click();
    await page
      .getByLabel("Signature image file")
      .setInputFiles(fixture("signature.png"));

    const preview = page.getByRole("img", { name: "Preview of signature" });
    await expect(preview).toBeVisible();
    const removeWhite = page.getByRole("switch", {
      name: "Remove white background",
    });
    // Transparent PNGs default to keeping their alpha, only trimming borders.
    await expect(removeWhite).not.toBeChecked();
    await expect
      .poll(async () =>
        preview.evaluate(
          (image: HTMLImageElement) => image.naturalWidth / image.naturalHeight,
        ),
      )
      .toBeCloseTo(208 / 64, 1);

    await page.getByRole("button", { name: "Use image" }).click();
    const { document } = await readDownloadedPdf(page, "Place signature");
    const draws = imageDrawTransforms(document, 0);
    expect(draws).toHaveLength(1);
    const draw = draws[0];
    if (!draw) throw new Error("Uploaded PNG signature was not drawn");
    expect(draw.width / draw.height).toBeCloseTo(208 / 64, 1);
  });

  test("signs on the main workspace stage and moves between pages", async ({
    page,
  }) => {
    await upload(page, ["sample-3p.pdf"]);

    await page
      .getByRole("button", { name: "Fill & sign", exact: true })
      .click();
    await page.getByRole("tab", { name: "Sign" }).click();

    // The Sign tab swaps the page grid for the large signing stage, and the
    // panel keeps no second interactive preview on desktop.
    const stageOne = page.getByRole("group", {
      name: "Signature placement preview for page 1",
    });
    await expect(stageOne).toBeVisible();
    // The organize grid is gone: its page-card controls are unmounted.
    await expect(
      page.getByRole("button", { name: "Actions for page 1" }),
    ).toHaveCount(0);
    await expect(
      page.getByRole("group", { name: /Signature placement preview/ }),
    ).toHaveCount(1);

    await page.getByRole("button", { name: "New signature" }).click();
    await page.getByRole("tab", { name: "Type" }).click();
    await page.getByLabel("Name for typed signature").fill("Basel");
    await page.getByRole("button", { name: "Use typed signature" }).click();

    const signatureOne = page.getByRole("button", {
      name: /Signature 1 on page 1/,
    });
    await expect(signatureOne).toBeVisible();
    await expect(page.getByText("Page 1 of 3")).toBeVisible();

    // Page 2 starts empty; clicking the stage places the signature there.
    await page.getByRole("button", { name: "Next page" }).click();
    const stageTwo = page.getByRole("group", {
      name: "Signature placement preview for page 2",
    });
    await expect(stageTwo).toBeVisible();
    await expect(page.getByText("Page 2 of 3")).toBeVisible();
    await expect(
      page.getByRole("button", { name: /Signature 1 on page 2/ }),
    ).toHaveCount(0);

    const stageBox = await stageTwo.boundingBox();
    if (!stageBox) throw new Error("Missing signing stage box");
    await page.mouse.click(
      stageBox.x + stageBox.width * 0.3,
      stageBox.y + stageBox.height * 0.4,
    );
    const signatureTwo = page.getByRole("button", {
      name: /Signature 1 on page 2/,
    });
    await expect(signatureTwo).toBeVisible();

    // Navigating back keeps the page-1 placement intact.
    await page.getByRole("button", { name: "Previous page" }).click();
    await expect(stageOne).toBeVisible();
    await expect(signatureOne).toBeVisible();

    const { document } = await readDownloadedPdf(page, "Place 2 signatures");
    const firstDraws = imageDrawTransforms(document, 0);
    const secondDraws = imageDrawTransforms(document, 1);
    expect(firstDraws).toHaveLength(1);
    expect(secondDraws).toHaveLength(1);
    expect(firstDraws[0]?.width).toBeCloseTo(0.28 * 595, 0);
    const secondDraw = secondDraws[0];
    if (!secondDraw) throw new Error("Signature was not drawn on page 2");
    // Page 2 of the fixture is landscape and unrotated.
    const secondPage = document.getPages()[1];
    const secondSize = secondPage.getSize();
    expect(secondPage.getRotation().angle).toBe(0);
    expect(secondDraw.width).toBeCloseTo(0.28 * secondSize.width, 0);
    // The click landed at 30% / 40% of the page; PDF y grows upward. Allow
    // for sub-pixel rounding of the pointer position.
    expect(
      Math.abs(secondDraw.center.x - 0.3 * secondSize.width),
    ).toBeLessThan(4);
    expect(
      Math.abs(secondDraw.center.y - (1 - 0.4) * secondSize.height),
    ).toBeLessThan(4);
  });

  test("removes an image background and replaces it with a solid color", async ({
    page,
  }) => {
    await page.goto("/");
    const chooserPromise = page.waitForEvent("filechooser");
    await page.getByRole("button", { name: /^Background/ }).click();
    const chooser = await chooserPromise;
    await chooser.setFiles(fixture("background-photo.png"));

    await expect(
      page.getByRole("img", { name: "Background preview" }),
    ).toBeVisible();
    // Default replacement: the white paper is transparent, the subject stays.
    await expect.poll(() => previewPixel(page, 0, 0)).toEqual([0, 0, 0, 0]);
    expect(await previewPixel(page, 80, 60)).toEqual([17, 24, 39, 255]);

    await page
      .getByRole("group", { name: "Background replacement" })
      .getByRole("button", { name: "Color" })
      .click();
    await page
      .getByRole("button", { name: "Use Brand blue background" })
      .click();
    await expect
      .poll(() => previewPixel(page, 0, 0))
      .toEqual([61, 53, 224, 255]);
    expect(await previewPixel(page, 80, 60)).toEqual([17, 24, 39, 255]);

    const downloadPromise = page.waitForEvent("download");
    await page.getByRole("button", { name: "Download PNG image" }).click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toBe(
      "background-photo-background.png",
    );
    const filePath = await download.path();
    if (!filePath) throw new Error("PNG download had no path");
    const bytes = await readFile(filePath);
    expect(Array.from(bytes.subarray(0, 4))).toEqual([0x89, 0x50, 0x4e, 0x47]);
    const image = await sampleImagePixels(page, bytes, [
      { x: 0, y: 0 },
      { x: 80, y: 60 },
    ]);
    expect(image.width).toBe(160);
    expect(image.height).toBe(120);
    expect(image.pixels[0]).toEqual([61, 53, 224, 255]);
    expect(image.pixels[1]).toEqual([17, 24, 39, 255]);
  });

  test("replaces an image background with another image and exports JPG", async ({
    page,
  }) => {
    await upload(page, ["background-photo.png"]);
    await page.getByRole("button", { name: "Background", exact: true }).click();
    await expect(
      page.getByRole("img", { name: "Background preview" }),
    ).toBeVisible();

    await page
      .getByRole("group", { name: "Background replacement" })
      .getByRole("button", { name: "Image" })
      .click();
    await expect(
      page.getByRole("button", { name: "Download PNG image" }),
    ).toBeDisabled();

    const chooserPromise = page.waitForEvent("filechooser");
    await page.getByRole("button", { name: "Choose background image" }).click();
    const chooser = await chooserPromise;
    await chooser.setFiles(fixture("backdrop.png"));
    await expect
      .poll(() => previewPixel(page, 0, 0))
      .toEqual([16, 185, 129, 255]);
    expect(await previewPixel(page, 159, 0)).toEqual([59, 130, 246, 255]);
    expect(await previewPixel(page, 80, 60)).toEqual([17, 24, 39, 255]);

    await page
      .getByRole("group", { name: "Export format" })
      .getByRole("button", { name: "JPG" })
      .click();
    const downloadPromise = page.waitForEvent("download");
    await page.getByRole("button", { name: "Download JPG image" }).click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toBe(
      "background-photo-background.jpg",
    );
    const filePath = await download.path();
    if (!filePath) throw new Error("JPG download had no path");
    const bytes = await readFile(filePath);
    expect(bytes[0]).toBe(0xff);
    expect(bytes[1]).toBe(0xd8);
    const image = await sampleImagePixels(page, bytes, [
      { x: 0, y: 0 },
      { x: 80, y: 60 },
    ]);
    expect(image.width).toBe(160);
    expect(image.height).toBe(120);
    const [red, green, blue, alpha] = image.pixels[0] ?? [];
    expect(alpha).toBe(255);
    expect(Math.abs((red ?? 0) - 16)).toBeLessThan(25);
    expect(Math.abs((green ?? 0) - 185)).toBeLessThan(25);
    expect(Math.abs((blue ?? 0) - 129)).toBeLessThan(25);
    const [inkRed, inkGreen, inkBlue, inkAlpha] = image.pixels[1] ?? [];
    expect(inkAlpha).toBe(255);
    expect(Math.abs((inkRed ?? 0) - 17)).toBeLessThan(25);
    expect(Math.abs((inkGreen ?? 0) - 24)).toBeLessThan(25);
    expect(Math.abs((inkBlue ?? 0) - 39)).toBeLessThan(25);
  });

  test("exports transparent WebP and flattens transparency to white for JPG", async ({
    page,
  }) => {
    await upload(page, ["background-photo.png"]);
    await page.getByRole("button", { name: "Background", exact: true }).click();
    await expect(
      page.getByRole("img", { name: "Background preview" }),
    ).toBeVisible();
    await expect.poll(() => previewPixel(page, 0, 0)).toEqual([0, 0, 0, 0]);

    const pngPromise = page.waitForEvent("download");
    await page.getByRole("button", { name: "Download PNG image" }).click();
    const pngDownload = await pngPromise;
    const pngPath = await pngDownload.path();
    if (!pngPath) throw new Error("PNG download had no path");
    const png = await sampleImagePixels(page, await readFile(pngPath), [
      { x: 0, y: 0 },
      { x: 80, y: 60 },
    ]);
    expect(png.pixels[0]).toEqual([0, 0, 0, 0]);
    expect(png.pixels[1]).toEqual([17, 24, 39, 255]);

    await page
      .getByRole("group", { name: "Export format" })
      .getByRole("button", { name: "WebP" })
      .click();
    const webpPromise = page.waitForEvent("download");
    await page.getByRole("button", { name: "Download WebP image" }).click();
    const webpDownload = await webpPromise;
    expect(webpDownload.suggestedFilename()).toBe(
      "background-photo-background.webp",
    );
    const webpPath = await webpDownload.path();
    if (!webpPath) throw new Error("WebP download had no path");
    const webpBytes = await readFile(webpPath);
    expect(webpBytes.subarray(0, 4).toString("ascii")).toBe("RIFF");
    expect(webpBytes.subarray(8, 12).toString("ascii")).toBe("WEBP");
    const webp = await sampleImagePixels(page, webpBytes, [
      { x: 0, y: 0 },
      { x: 80, y: 60 },
    ]);
    expect(webp.pixels[0]?.[3]).toBe(0);
    const [webpRed, webpGreen, webpBlue, webpAlpha] = webp.pixels[1] ?? [];
    expect(webpAlpha).toBe(255);
    expect(Math.abs((webpRed ?? 0) - 17)).toBeLessThan(10);
    expect(Math.abs((webpGreen ?? 0) - 24)).toBeLessThan(10);
    expect(Math.abs((webpBlue ?? 0) - 39)).toBeLessThan(10);

    await page
      .getByRole("group", { name: "Export format" })
      .getByRole("button", { name: "JPG" })
      .click();
    const jpgPromise = page.waitForEvent("download");
    await page.getByRole("button", { name: "Download JPG image" }).click();
    const jpgDownload = await jpgPromise;
    const jpgPath = await jpgDownload.path();
    if (!jpgPath) throw new Error("JPG download had no path");
    const jpg = await sampleImagePixels(page, await readFile(jpgPath), [
      { x: 0, y: 0 },
      { x: 80, y: 60 },
    ]);
    expect(jpg.pixels[0]?.[3]).toBe(255);
    expect(jpg.pixels[0]?.[0]).toBeGreaterThan(240);
    expect(jpg.pixels[0]?.[1]).toBeGreaterThan(240);
    expect(jpg.pixels[0]?.[2]).toBeGreaterThan(240);
  });

  test("selects areas before applying removal or restore and exports the result", async ({
    page,
  }) => {
    await upload(page, ["background-photo.png"]);
    await page.getByRole("button", { name: "Background", exact: true }).click();
    const canvas = page.getByRole("img", { name: "Background preview" });
    await expect(canvas).toBeVisible();
    await expect.poll(() => previewPixel(page, 0, 0)).toEqual([0, 0, 0, 0]);
    expect(await previewPixel(page, 80, 60)).toEqual([17, 24, 39, 255]);

    // The editable image lives in the main stage and starts much larger than
    // the old compact panel preview, with zoom controls.
    await expect
      .poll(async () => (await canvas.boundingBox())?.width ?? 0)
      .toBeGreaterThan(400);
    const fitWidth = (await canvas.boundingBox())?.width ?? 0;
    await page.getByRole("button", { name: "Zoom in preview" }).click();
    await expect
      .poll(async () => (await canvas.boundingBox())?.width ?? 0)
      .toBeGreaterThan(fitWidth + 20);
    await page.getByRole("button", { name: "Fit", exact: true }).click();
    await expect
      .poll(async () => Math.abs(((await canvas.boundingBox())?.width ?? 0) - fitWidth))
      .toBeLessThan(2);

    const pointOnCanvas = async (x: number, y: number) => {
      const box = await canvas.boundingBox();
      if (!box) throw new Error("Missing preview canvas box");
      return { x: box.x + box.width * x, y: box.y + box.height * y };
    };

    const selectBrush = page
      .getByRole("group", { name: "Selection action" })
      .getByRole("button", { name: "Select area", exact: true });
    const deselectBrush = page
      .getByRole("group", { name: "Selection action" })
      .getByRole("button", { name: "Deselect area", exact: true });
    const removeSelected = page.getByRole("button", {
      name: "Remove selected",
      exact: true,
    });
    const restoreSelected = page.getByRole("button", {
      name: "Restore selected",
      exact: true,
    });
    const undoBrushEdit = page.getByRole("button", {
      name: "Undo selection edit",
    });
    const downloadButton = page.getByRole("button", {
      name: "Download PNG image",
    });

    // Select an area: it only highlights a pending selection, leaving pixels
    // untouched until applied, and blocks export while pending.
    const center = await pointOnCanvas(0.5, 0.5);
    await page.mouse.click(center.x, center.y);
    await expect(
      page.getByText(
        "1 selection ready. Apply below to remove or restore these areas.",
      ),
    ).toBeVisible();
    await expect.poll(() => previewOverlayAlpha(page, 80, 60)).toBeGreaterThan(50);
    const selectionTint = await previewOverlayPixel(page, 80, 60);
    expect(selectionTint[0]).toBeGreaterThan(80);
    expect(selectionTint[0]).toBeGreaterThan(selectionTint[2] ?? 0);
    expect(await previewOverlayAlpha(page, 95, 60)).toBe(0);
    expect(await previewPixel(page, 80, 60)).toEqual([17, 24, 39, 255]);
    await expect(removeSelected).toBeEnabled();
    await expect(restoreSelected).toBeEnabled();
    await expect(downloadButton).toBeDisabled();
    await expect(
      page.getByText("Apply or clear the selected area before downloading."),
    ).toBeVisible();

    // Deselect the same area to carve a hole out of the pending selection.
    await deselectBrush.click();
    await page.mouse.click(center.x, center.y);
    await expect.poll(() => previewOverlayAlpha(page, 80, 60)).toBe(0);
    expect(await previewPixel(page, 80, 60)).toEqual([17, 24, 39, 255]);

    // Select it again, then apply removal across every pending stroke at once.
    await selectBrush.click();
    await page.mouse.click(center.x, center.y);
    await expect(
      page.getByText(
        "3 selections ready. Apply below to remove or restore these areas.",
      ),
    ).toBeVisible();
    await expect.poll(() => previewOverlayAlpha(page, 80, 60)).toBeGreaterThan(50);
    await removeSelected.click();
    await expect
      .poll(() => previewPixel(page, 80, 60))
      .toEqual([0, 0, 0, 0]);
    await expect.poll(() => previewOverlayAlpha(page, 80, 60)).toBe(0);
    expect(await previewPixel(page, 95, 60)).toEqual([17, 24, 39, 255]);
    await expect(
      page.getByText("1 applied edit. Undo removes the last one."),
    ).toBeVisible();
    await expect(downloadButton).toBeEnabled();

    // Adjust the replacement color after the area was removed.
    await page
      .getByRole("group", { name: "Background replacement" })
      .getByRole("button", { name: "Color" })
      .click();
    await page
      .getByRole("button", { name: "Use Brand blue background" })
      .click();
    const brandBlue = [61, 53, 224, 255];
    await expect.poll(() => previewPixel(page, 80, 60)).toEqual(brandBlue);
    expect(await previewPixel(page, 0, 0)).toEqual(brandBlue);
    expect(await previewPixel(page, 95, 60)).toEqual([17, 24, 39, 255]);

    // Select removed backdrop by dragging, then apply Restore to recover the
    // original white pixels.
    await selectBrush.click();
    const start = await pointOnCanvas(0.1, 0.1);
    const end = await pointOnCanvas(0.3, 0.1);
    await page.mouse.move(start.x, start.y);
    await page.mouse.down();
    await page.mouse.move(end.x, end.y, { steps: 12 });
    await page.mouse.up();
    await expect.poll(() => previewOverlayAlpha(page, 32, 12)).toBeGreaterThan(50);
    expect(await previewPixel(page, 32, 12)).toEqual(brandBlue);
    await restoreSelected.click();
    await expect
      .poll(() => previewPixel(page, 32, 12))
      .toEqual([255, 255, 255, 255]);
    expect(await previewPixel(page, 60, 12)).toEqual(brandBlue);
    await expect(
      page.getByText("2 applied edits. Undo removes the last one."),
    ).toBeVisible();

    // Undo reverts the last applied edit, then the earlier removal.
    await undoBrushEdit.click();
    await expect.poll(() => previewPixel(page, 32, 12)).toEqual(brandBlue);
    await undoBrushEdit.click();
    await expect
      .poll(() => previewPixel(page, 80, 60))
      .toEqual([17, 24, 39, 255]);
    await expect(page.getByText("No manual edits yet.")).toBeVisible();

    // A pending selection stroke can be undone or cleared before applying.
    const centerAgain = await pointOnCanvas(0.5, 0.5);
    await page.mouse.click(centerAgain.x, centerAgain.y);
    await expect.poll(() => previewOverlayAlpha(page, 80, 60)).toBeGreaterThan(50);
    await undoBrushEdit.click();
    await expect.poll(() => previewOverlayAlpha(page, 80, 60)).toBe(0);
    expect(await previewPixel(page, 80, 60)).toEqual([17, 24, 39, 255]);

    const centerThird = await pointOnCanvas(0.5, 0.5);
    await page.mouse.click(centerThird.x, centerThird.y);
    await expect.poll(() => previewOverlayAlpha(page, 80, 60)).toBeGreaterThan(50);
    await page
      .getByRole("button", { name: "Clear selection", exact: true })
      .click();
    await expect.poll(() => previewOverlayAlpha(page, 80, 60)).toBe(0);
    await expect(removeSelected).toBeDisabled();

    // Re-apply removal, restore the backdrop strip, and verify full-res PNG.
    const centerFourth = await pointOnCanvas(0.5, 0.5);
    await page.mouse.click(centerFourth.x, centerFourth.y);
    await removeSelected.click();
    await expect.poll(() => previewPixel(page, 80, 60)).toEqual(brandBlue);

    const startAgain = await pointOnCanvas(0.1, 0.1);
    const endAgain = await pointOnCanvas(0.3, 0.1);
    await page.mouse.move(startAgain.x, startAgain.y);
    await page.mouse.down();
    await page.mouse.move(endAgain.x, endAgain.y, { steps: 12 });
    await page.mouse.up();
    await expect.poll(() => previewOverlayAlpha(page, 32, 12)).toBeGreaterThan(50);
    await restoreSelected.click();
    await expect
      .poll(() => previewPixel(page, 32, 12))
      .toEqual([255, 255, 255, 255]);

    const downloadPromise = page.waitForEvent("download");
    await downloadButton.click();
    const download = await downloadPromise;
    const filePath = await download.path();
    if (!filePath) throw new Error("PNG download had no path");
    const png = await sampleImagePixels(page, await readFile(filePath), [
      { x: 80, y: 60 },
      { x: 32, y: 12 },
      { x: 95, y: 60 },
    ]);
    expect(png.width).toBe(160);
    expect(png.height).toBe(120);
    expect(png.pixels[0]).toEqual(brandBlue);
    expect(png.pixels[1]).toEqual([255, 255, 255, 255]);
    expect(png.pixels[2]).toEqual([17, 24, 39, 255]);
  });

  test("selects and removes background areas with the polygonal lasso", async ({
    page,
  }) => {
    await upload(page, ["background-photo.png"]);
    await page.getByRole("button", { name: "Background", exact: true }).click();
    const canvas = page.getByRole("img", { name: "Background preview" });
    await expect(canvas).toBeVisible();
    await expect.poll(() => previewPixel(page, 0, 0)).toEqual([0, 0, 0, 0]);
    expect(await previewPixel(page, 80, 60)).toEqual([17, 24, 39, 255]);

    const pointOnCanvas = async (x: number, y: number) => {
      const box = await canvas.boundingBox();
      if (!box) throw new Error("Missing preview canvas box");
      return { x: box.x + box.width * x, y: box.y + box.height * y };
    };
    const clickPoint = async (x: number, y: number) => {
      const point = await pointOnCanvas(x, y);
      await page.mouse.click(point.x, point.y);
      return point;
    };

    const toolGroup = page.getByRole("group", { name: "Selection tool" });
    const actionGroup = page.getByRole("group", { name: "Selection action" });
    await toolGroup
      .getByRole("button", { name: "Polygonal lasso", exact: true })
      .click();
    const removeSelected = page.getByRole("button", {
      name: "Remove selected",
      exact: true,
    });
    const restoreSelected = page.getByRole("button", {
      name: "Restore selected",
      exact: true,
    });
    const downloadButton = page.getByRole("button", {
      name: "Download PNG image",
    });
    const undoSelectionEdit = page.getByRole("button", {
      name: "Undo selection edit",
    });

    // Points can be undone one by one with Backspace and the whole draft
    // cancelled with Escape without touching the image.
    await clickPoint(0.1, 0.1);
    await clickPoint(0.2, 0.1);
    await expect(
      page.getByText(
        "2 polygon points placed. Add 1 more point to form an area.",
      ),
    ).toBeVisible();
    await page.keyboard.press("Backspace");
    await expect(
      page.getByText(
        "1 polygon point placed. Add 2 more points to form an area.",
      ),
    ).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(
      page.getByText(
        "Click around an area on the preview to place polygon points.",
      ),
    ).toBeVisible();
    expect(await previewOverlayAlpha(page, 20, 12)).toBe(0);
    expect(await previewPixel(page, 80, 60)).toEqual([17, 24, 39, 255]);

    // Draw a staged polygon over the left side of the subject and close it
    // by clicking the first point.
    const first = await clickPoint(0.3, 0.3);
    await clickPoint(0.6, 0.3);
    await clickPoint(0.6, 0.7);
    await clickPoint(0.3, 0.7);
    await expect(
      page.getByText(
        "4 polygon points placed. Click the first point, press Enter, or use Finish polygon to close the selection.",
      ),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Finish polygon", exact: true }),
    ).toBeEnabled();
    await expect
      .poll(() => previewOverlayAlpha(page, 80, 60))
      .toBeGreaterThan(50);
    expect(await previewOverlayAlpha(page, 110, 60)).toBe(0);
    expect(await previewPixel(page, 80, 60)).toEqual([17, 24, 39, 255]);
    await expect(downloadButton).toBeDisabled();
    await expect(
      page.getByText("Apply or clear the selected area before downloading."),
    ).toBeVisible();

    await page.mouse.click(first.x, first.y);
    await expect(
      page.getByText(
        "1 selection ready. Apply below to remove or restore these areas.",
      ),
    ).toBeVisible();
    expect(await previewPixel(page, 80, 60)).toEqual([17, 24, 39, 255]);
    await expect
      .poll(() => previewOverlayAlpha(page, 80, 60))
      .toBeGreaterThan(50);

    await removeSelected.click();
    await expect
      .poll(() => previewPixel(page, 80, 60))
      .toEqual([0, 0, 0, 0]);
    expect(await previewPixel(page, 110, 60)).toEqual([17, 24, 39, 255]);
    await expect(
      page.getByText("1 applied edit. Undo removes the last one."),
    ).toBeVisible();
    await expect(downloadButton).toBeEnabled();

    // Adjust the replacement color after the polygon removal was applied.
    await page
      .getByRole("group", { name: "Background replacement" })
      .getByRole("button", { name: "Color" })
      .click();
    await page
      .getByRole("button", { name: "Use Brand blue background" })
      .click();
    const brandBlue = [61, 53, 224, 255];
    await expect.poll(() => previewPixel(page, 80, 60)).toEqual(brandBlue);
    expect(await previewPixel(page, 110, 60)).toEqual([17, 24, 39, 255]);

    // Draw a polygon over the removed top-left backdrop and close it with
    // Enter, then apply Restore selected to recover the original white pixels.
    await actionGroup
      .getByRole("button", { name: "Select area", exact: true })
      .click();
    await clickPoint(0.05, 0.05);
    await clickPoint(0.25, 0.05);
    await clickPoint(0.25, 0.25);
    await clickPoint(0.05, 0.25);
    await page.keyboard.press("Enter");
    await expect(
      page.getByText(
        "1 selection ready. Apply below to remove or restore these areas.",
      ),
    ).toBeVisible();
    await expect
      .poll(() => previewOverlayAlpha(page, 24, 18))
      .toBeGreaterThan(50);
    expect(await previewPixel(page, 24, 18)).toEqual(brandBlue);
    await expect(downloadButton).toBeDisabled();
    await restoreSelected.click();
    await expect
      .poll(() => previewPixel(page, 24, 18))
      .toEqual([255, 255, 255, 255]);
    expect(await previewPixel(page, 60, 18)).toEqual(brandBlue);
    await expect(
      page.getByText("2 applied edits. Undo removes the last one."),
    ).toBeVisible();

    // Close a polygon with the Finish polygon button, then undo the pending
    // selection before it is applied.
    await clickPoint(0.8, 0.2);
    await clickPoint(0.9, 0.2);
    await clickPoint(0.9, 0.3);
    await page
      .getByRole("button", { name: "Finish polygon", exact: true })
      .click();
    await expect(
      page.getByText(
        "1 selection ready. Apply below to remove or restore these areas.",
      ),
    ).toBeVisible();
    await expect
      .poll(() => previewOverlayAlpha(page, 140, 28))
      .toBeGreaterThan(50);
    await expect(downloadButton).toBeDisabled();
    await undoSelectionEdit.click();
    await expect.poll(() => previewOverlayAlpha(page, 140, 28)).toBe(0);
    await expect(downloadButton).toBeEnabled();

    // Double-click closes another polygon, and Clear selection discards it.
    await clickPoint(0.65, 0.2);
    await clickPoint(0.75, 0.2);
    const third = await pointOnCanvas(0.75, 0.3);
    await page.mouse.dblclick(third.x, third.y);
    await expect(
      page.getByText(
        "1 selection ready. Apply below to remove or restore these areas.",
      ),
    ).toBeVisible();
    await expect
      .poll(() => previewOverlayAlpha(page, 116, 28))
      .toBeGreaterThan(50);
    await page
      .getByRole("button", { name: "Clear selection", exact: true })
      .click();
    await expect.poll(() => previewOverlayAlpha(page, 116, 28)).toBe(0);

    // Full-resolution export matches the polygon removal and restore edits.
    const downloadPromise = page.waitForEvent("download");
    await downloadButton.click();
    const download = await downloadPromise;
    const filePath = await download.path();
    if (!filePath) throw new Error("PNG download had no path");
    const png = await sampleImagePixels(page, await readFile(filePath), [
      { x: 80, y: 60 },
      { x: 110, y: 60 },
      { x: 24, y: 18 },
    ]);
    expect(png.width).toBe(160);
    expect(png.height).toBe(120);
    expect(png.pixels[0]).toEqual(brandBlue);
    expect(png.pixels[1]).toEqual([17, 24, 39, 255]);
    expect(png.pixels[2]).toEqual([255, 255, 255, 255]);
  });

  test("rounds polygon lasso corners for background removal and export", async ({
    page,
  }) => {
    await upload(page, ["background-photo.png"]);
    await page.getByRole("button", { name: "Background", exact: true }).click();
    const canvas = page.getByRole("img", { name: "Background preview" });
    await expect(canvas).toBeVisible();
    await expect.poll(() => previewPixel(page, 0, 0)).toEqual([0, 0, 0, 0]);

    const clickPoint = async (x: number, y: number) => {
      const box = await canvas.boundingBox();
      if (!box) throw new Error("Missing preview canvas box");
      await page.mouse.click(box.x + box.width * x, box.y + box.height * y);
    };

    await page
      .getByRole("group", { name: "Selection tool" })
      .getByRole("button", { name: "Polygonal lasso", exact: true })
      .click();
    const roundCorners = page.getByRole("switch", {
      name: "Round corners",
    });
    await expect(roundCorners).not.toBeChecked();
    await expect(page.getByText("Corner radius", { exact: true })).toBeHidden();
    await roundCorners.click();
    await expect(roundCorners).toBeChecked();
    await expect(page.getByText("Corner radius", { exact: true })).toBeVisible();
    await expect(page.getByText("12%", { exact: true })).toBeVisible();

    // Increase the corner radius with the keyboard, then draw a polygon that
    // covers part of the subject. The rounded corner should exclude (49, 37)
    // while keeping the middle of the left edge at (52, 60) selected.
    await page.getByRole("slider").last().focus();
    await page.keyboard.press("ArrowRight");
    await expect(page.getByText("13%", { exact: true })).toBeVisible();

    await clickPoint(0.3, 0.3);
    await clickPoint(0.7, 0.3);
    await clickPoint(0.7, 0.7);
    await clickPoint(0.3, 0.7);
    await page
      .getByRole("button", { name: "Finish polygon", exact: true })
      .click();
    await expect(
      page.getByText(
        "1 selection ready. Apply below to remove or restore these areas.",
      ),
    ).toBeVisible();
    await expect
      .poll(() => previewOverlayAlpha(page, 52, 60))
      .toBeGreaterThan(50);
    expect(await previewOverlayAlpha(page, 49, 37)).toBe(0);
    expect(await previewPixel(page, 52, 60)).toEqual([17, 24, 39, 255]);
    expect(await previewPixel(page, 49, 37)).toEqual([17, 24, 39, 255]);

    await page
      .getByRole("button", { name: "Remove selected", exact: true })
      .click();
    await expect
      .poll(() => previewPixel(page, 52, 60))
      .toEqual([0, 0, 0, 0]);
    expect(await previewPixel(page, 49, 37)).toEqual([17, 24, 39, 255]);
    expect(await previewPixel(page, 115, 60)).toEqual([17, 24, 39, 255]);

    const downloadPromise = page.waitForEvent("download");
    await page.getByRole("button", { name: "Download PNG image" }).click();
    const download = await downloadPromise;
    const filePath = await download.path();
    if (!filePath) throw new Error("PNG download had no path");
    const png = await sampleImagePixels(page, await readFile(filePath), [
      { x: 52, y: 60 },
      { x: 49, y: 37 },
      { x: 115, y: 60 },
    ]);
    expect(png.width).toBe(160);
    expect(png.height).toBe(120);
    expect(png.pixels[0]).toEqual([0, 0, 0, 0]);
    expect(png.pixels[1]).toEqual([17, 24, 39, 255]);
    expect(png.pixels[2]).toEqual([17, 24, 39, 255]);
  });

  test("snaps magnetic lasso points to image edges before removal", async ({
    page,
  }) => {
    await upload(page, ["background-photo.png"]);
    await page.getByRole("button", { name: "Background", exact: true }).click();
    const canvas = page.getByRole("img", { name: "Background preview" });
    await expect(canvas).toBeVisible();
    await expect.poll(() => previewPixel(page, 0, 0)).toEqual([0, 0, 0, 0]);
    expect(await previewPixel(page, 47, 58)).toEqual([17, 24, 39, 255]);

    const clickPoint = async (x: number, y: number) => {
      const box = await canvas.boundingBox();
      if (!box) throw new Error("Missing preview canvas box");
      await page.mouse.click(box.x + box.width * x, box.y + box.height * y);
    };

    await page
      .getByRole("group", { name: "Selection tool" })
      .getByRole("button", { name: "Magnetic lasso", exact: true })
      .click();
    await expect(page.getByText("Snap radius", { exact: true })).toBeVisible();
    await expect(page.getByText("6%", { exact: true })).toBeVisible();
    await expect(
      page.getByText("Edge sensitivity", { exact: true }),
    ).toBeVisible();
    await expect(
      page.getByText(
        "Click near an edge on the preview; points snap to it automatically.",
      ),
    ).toBeVisible();

    // Click just right of the subject's left edge, just left of its right
    // edge, and just below its top edge: each point snaps onto that edge.
    await clickPoint(0.3, 0.5);
    await clickPoint(0.7, 0.5);
    await clickPoint(0.5, 0.3);
    await page.keyboard.press("Enter");
    await expect(
      page.getByText(
        "1 selection ready. Apply below to remove or restore these areas.",
      ),
    ).toBeVisible();

    // (47, 58) sits inside the snapped triangle but outside the triangle the
    // raw clicks would have drawn, so it proves the points were pulled to
    // the edges before the selection was staged.
    await expect
      .poll(() => previewOverlayAlpha(page, 47, 58))
      .toBeGreaterThan(50);
    await expect
      .poll(() => previewOverlayAlpha(page, 80, 45))
      .toBeGreaterThan(50);
    expect(await previewOverlayAlpha(page, 50, 80)).toBe(0);
    expect(await previewPixel(page, 80, 45)).toEqual([17, 24, 39, 255]);

    await page
      .getByRole("button", { name: "Remove selected", exact: true })
      .click();
    await expect.poll(() => previewPixel(page, 47, 58)).toEqual([0, 0, 0, 0]);
    await expect.poll(() => previewPixel(page, 80, 45)).toEqual([0, 0, 0, 0]);
    expect(await previewPixel(page, 50, 80)).toEqual([17, 24, 39, 255]);

    // The full-resolution export reuses the snapped geometry.
    const downloadPromise = page.waitForEvent("download");
    await page.getByRole("button", { name: "Download PNG image" }).click();
    const download = await downloadPromise;
    const filePath = await download.path();
    if (!filePath) throw new Error("PNG download had no path");
    const png = await sampleImagePixels(page, await readFile(filePath), [
      { x: 47, y: 58 },
      { x: 80, y: 45 },
      { x: 50, y: 80 },
    ]);
    expect(png.width).toBe(160);
    expect(png.height).toBe(120);
    expect(png.pixels[0]).toEqual([0, 0, 0, 0]);
    expect(png.pixels[1]).toEqual([0, 0, 0, 0]);
    expect(png.pixels[2]).toEqual([17, 24, 39, 255]);
  });

  test("fills a form without flattening", async ({ page }) => {
    await upload(page, ["sample-form.pdf"]);
    await page
      .getByRole("button", { name: "Fill & sign", exact: true })
      .click();

    await page.getByLabel("fullName").fill("Basel");
    await page.getByLabel("color").selectOption("Green");
    await page.getByText("agree", { exact: true }).click();
    await page
      .getByRole("switch", { name: "Flatten fields after filling" })
      .click();

    const { document } = await readDownloadedPdf(
      page,
      "Fill form fields",
    );
    const form = document.getForm();
    expect(form.getTextField("fullName").getText()).toBe("Basel");
    expect(form.getDropdown("color").getSelected()).toEqual(["Green"]);
    expect(form.getCheckBox("agree").isChecked()).toBe(true);
  });

  test("replaces existing text and adds new text in place", async ({
    page,
  }) => {
    await upload(page, ["sample-3p.pdf"]);
    await page.getByRole("button", { name: "Edit", exact: true }).click();

    const stage = page.getByRole("group", {
      name: "Edit preview for page 1",
    });
    await expect(stage).toBeVisible();
    await expect(page.getByText("Page 1 of 3")).toBeVisible();

    const lineButton = page.getByRole("button", {
      name: "Edit text on page: Sample page 1",
    });
    await expect(lineButton).toBeVisible();
    await lineButton.click();

    const textInput = page.getByLabel("Text", { exact: true });
    await expect(textInput).toHaveValue("Sample page 1");
    await textInput.fill("Edited invoice");
    await page.getByLabel("Font", { exact: true }).selectOption("times");
    await page.getByRole("button", { name: "Bold" }).click();
    await page.getByRole("button", { name: "Apply text" }).click();

    const preview = page.getByRole("button", {
      name: "Edited text: Edited invoice",
    });
    await expect(preview).toBeVisible();
    await expect(page.getByText("1 pending edit")).toBeVisible();

    await page
      .getByRole("button", { name: "Add text", exact: true })
      .click();
    await expect(
      page.getByText(/Click a spot on the page to place the new text/),
    ).toBeVisible();
    const box = await stage.boundingBox();
    if (!box) throw new Error("Missing edit stage box");
    await page.mouse.click(
      box.x + box.width * 0.25,
      box.y + box.height * 0.55,
    );
    await expect(
      page.getByRole("button", { name: "Place text" }),
    ).toBeVisible();
    await page.getByLabel("Text", { exact: true }).fill("Added note");
    await page.getByRole("button", { name: "Place text" }).click();
    await expect(
      page.getByRole("button", { name: "Added text: Added note" }),
    ).toBeVisible();
    await expect(page.getByText("2 pending edits")).toBeVisible();

    const { document } = await readDownloadedPdf(page, "Apply edits");
    expect(document.getPageCount()).toBe(3);
    const firstPage = pageContent(document, 0);
    expect(firstPage).toContain(hexEncoded("Edited invoice"));
    expect(firstPage).toContain(hexEncoded("Added note"));
    expect(pageContent(document, 1)).not.toContain(hexEncoded("Added note"));
  });

  test("deletes text and keeps the page rotation", async ({ page }) => {
    await upload(page, ["sample-3p.pdf"]);
    await page.getByRole("button", { name: "Actions for page 1" }).click();
    await page.getByRole("menuitem", { name: "Rotate right" }).click();
    await page.getByRole("button", { name: "Edit", exact: true }).click();

    const lineButton = page.getByRole("button", {
      name: "Edit text on page: Sample page 1",
    });
    await expect(lineButton).toBeVisible();
    await lineButton.click();
    await page.getByLabel("Text", { exact: true }).fill("");
    await page.getByRole("button", { name: "Delete text" }).click();
    await expect(
      page.getByRole("button", { name: "Deleted text: Sample page 1" }),
    ).toBeVisible();

    const { document } = await readDownloadedPdf(page, "Apply edits");
    expect(document.getPages()[0]?.getRotation().angle).toBe(90);
    const firstPage = pageContent(document, 0);
    // Deleting text paints only the cover rectangle: a filled path, no new text.
    expect(firstPage).toMatch(/^f$/m);
    expect(firstPage).not.toContain(hexEncoded("Edited invoice"));
  });

  test("undoes and redoes background edits from the top bar", async ({
    page,
  }) => {
    await upload(page, ["background-photo.png"]);
    await page.getByRole("button", { name: "Background", exact: true }).click();

    const preview = page.getByRole("img", { name: "Background preview" });
    await expect(preview).toBeVisible();
    const box = await preview.boundingBox();
    if (!box) throw new Error("Background preview has no bounding box");

    await page.mouse.move(box.x + box.width * 0.3, box.y + box.height * 0.3);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * 0.45, box.y + box.height * 0.4, {
      steps: 6,
    });
    await page.mouse.up();

    await page.getByRole("button", { name: "Remove selected" }).click();
    await expect(page.getByText(/1 applied edit/)).toBeVisible();

    await page.getByRole("button", { name: "Undo", exact: true }).click();
    await expect(page.getByText("No manual edits yet.")).toBeVisible();

    await page.getByRole("button", { name: "Redo", exact: true }).click();
    await expect(page.getByText(/1 applied edit/)).toBeVisible();
  });
});

test.describe("scan", () => {
  test("scans photos into a PDF with cleanup filters", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("button", { name: /^Scan/ }).first().click();
    await expect(
      page.getByRole("heading", { name: "Scan documents to PDF" }),
    ).toBeVisible();

    await page
      .getByLabel("Add scan photos")
      .first()
      .setInputFiles([fixture("image-a.png"), fixture("image-b.jpg")]);
    await expect(page.getByText("2 pages").first()).toBeVisible();
    await expect(page.getByText("Page 2 of 2")).toBeVisible();

    await page.getByRole("button", { name: "Grayscale" }).click();
    await page.getByRole("button", { name: "Rotate right" }).click();
    await page.getByRole("button", { name: "Rotate left" }).click();

    const { document } = await readDownloadedPdf(
      page,
      "Create PDF from 2 pages",
    );
    expect(document.getPageCount()).toBe(2);
  });

  test("captures a camera photo into a scanned PDF", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("button", { name: /^Scan/ }).first().click();
    await page.getByRole("button", { name: "Start camera" }).click();

    await expect(page.getByLabel("Camera preview")).toBeVisible();
    await page.getByRole("button", { name: "Capture photo" }).click();
    await expect(page.getByText("1 page in this scan.")).toBeVisible();
    await page.getByRole("button", { name: "Done" }).click();

    const { document } = await readDownloadedPdf(
      page,
      "Create PDF from 1 page",
    );
    expect(document.getPageCount()).toBe(1);
  });
});

test.describe("mobile layout", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("keeps the top bar and overflow actions usable at 320px", async ({
    page,
  }) => {
    await upload(page, ["sample-3p.pdf"]);
    await page.setViewportSize({ width: 320, height: 844 });

    for (const name of [
      "Undo",
      "Redo",
      "Add PDFs, images, Word, or PowerPoint files",
      "More actions",
      "Open tool settings",
    ]) {
      const button = page.getByRole("button", { name }).first();
      await expect(button).toBeVisible();
      await expectInViewport(button, 320);
    }
    const exportButton = page
      .locator("header")
      .getByRole("button", { name: /^(Export|PDF)$/ });
    await expect(exportButton).toBeVisible();
    await expectInViewport(exportButton, 320);

    await page.getByRole("button", { name: "More actions" }).click();
    await expect(
      page.getByRole("menuitem", { name: "Recent activity" }),
    ).toBeVisible();
    await page.getByRole("menuitem", { name: "Recent activity" }).click();
    await expect(
      page.getByRole("dialog").getByText("Recent activity"),
    ).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);

    await page.getByRole("button", { name: "More actions" }).click();
    await page.getByRole("menuitem", { name: "Dark" }).click();
    await expect(page.locator("html")).toHaveClass(/dark/);
    await page.getByRole("button", { name: "More actions" }).click();
    await page.getByRole("menuitem", { name: "Light" }).click();
    await expect(page.locator("html")).not.toHaveClass(/dark/);
  });

  test("scans photos on the main stage with a mobile page strip", async ({
    page,
  }) => {
    await page.goto("/");
    // The Next.js dev indicator floats over the bottom-left corner where the
    // mobile page strip sits; let clicks pass through it during the test.
    await page.addStyleTag({
      content: "nextjs-portal { pointer-events: none !important; }",
    });
    await page.getByRole("button", { name: /^Scan/ }).first().click();
    await page
      .getByLabel("Add scan photos")
      .first()
      .setInputFiles([fixture("image-a.png"), fixture("image-b.jpg")]);

    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(page.getByText("Page 2 of 2")).toBeVisible();
    await expect(page.getByRole("img", { name: "Scan page 2 preview" })).toBeVisible();

    for (const width of [390, 320]) {
      await page.setViewportSize({ width, height: 844 });
      const stripPage = page.getByRole("button", { name: "Show scan page 1" });
      await expect(stripPage).toBeVisible();
      await expectInViewport(stripPage, width);
      const addMore = page.getByRole("button", { name: "Add more scan photos" });
      await expect(addMore).toBeVisible();
      await expectInViewport(addMore, width);
    }

    await page.getByRole("button", { name: "Show scan page 1" }).click();
    await expect(page.getByText("Page 1 of 2")).toBeVisible();

    await page.getByRole("button", { name: "Open tool settings" }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await expectInViewport(dialog, 320);
    await dialog.getByRole("button", { name: "Grayscale" }).click();
    await dialog.getByRole("button", { name: "Rotate right" }).click();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(page.getByRole("img", { name: "Scan page 1 preview" })).toBeVisible();

    await page.getByRole("button", { name: "Open tool settings" }).click();
    const { document } = await readDownloadedPdf(
      page,
      "Create PDF from 2 pages",
    );
    expect(document.getPageCount()).toBe(2);
  });

  test("keeps the new convert and compress panels usable", async ({ page }) => {
    await upload(page, ["image-a.png", "sample-word.docx"]);
    await expect(
      page.getByRole("heading", { name: "Your files are ready" }),
    ).toBeVisible();

    await page.getByRole("button", { name: "Compress images" }).click();
    await expect(
      page.getByRole("heading", { name: "Image queue" }),
    ).toBeVisible();

    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: "Convert", exact: true }).click();
    await expect(
      page.getByRole("heading", { name: "Word queue" }),
    ).toBeVisible();

    for (const width of [390, 320]) {
      await page.setViewportSize({ width, height: 844 });
      const dialog = page.getByRole("dialog");
      await expectInViewport(dialog, width);
      await expectConvertTabsLayout(page, width);
      for (const name of [
        /PDF → images/,
        /Images → PDF/,
        /PDF → Word/,
        /Word → PDF/,
        /^PDF to PowerPoint$/,
        /^PowerPoint to PDF$/,
      ]) {
        const tab = page.getByRole("tab", { name });
        await expect(tab).toBeVisible();
        await expectInViewport(tab, width);
      }
    }

    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: "Compress", exact: true }).click();
    await expect(
      page.getByRole("heading", { name: "Image queue" }),
    ).toBeVisible();
    const compressButton = page.getByRole("button", {
      name: "Compress 1 image",
    });
    await expect(compressButton).toBeVisible();
    await expectInViewport(compressButton, 320);
  });

  test("edits an image background on the main stage in the mobile layout", async ({
    page,
  }) => {
    await upload(page, ["background-photo.png"]);
    await page.getByRole("button", { name: "Edit image background" }).click();

    // The sheet stays closed; the editable canvas is the main surface.
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(
      page.getByRole("img", { name: "Background preview" }),
    ).toBeVisible();
    await expect.poll(() => previewPixel(page, 0, 0)).toEqual([0, 0, 0, 0]);

    await page.getByRole("button", { name: "Open tool settings" }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await expect(
      dialog.getByRole("img", { name: "Background preview" }),
    ).toHaveCount(0);
    await page
      .getByRole("group", { name: "Background replacement" })
      .getByRole("button", { name: "Color" })
      .click();
    await page.keyboard.press("Escape");
    await expect
      .poll(() => previewPixel(page, 0, 0))
      .toEqual([255, 255, 255, 255]);

    for (const width of [390, 320]) {
      await page.setViewportSize({ width, height: 844 });
      await page.getByRole("button", { name: "Open tool settings" }).click();
      const sheet = page.getByRole("dialog");
      await expectInViewport(sheet, width);
      const download = page.getByRole("button", {
        name: "Download PNG image",
      });
      await download.scrollIntoViewIfNeeded();
      await expect(download).toBeVisible();
      await expectInViewport(download, width);
      await page.keyboard.press("Escape");
    }
  });

  test("places signatures on the main stage with settings in the sheet", async ({
    page,
  }) => {
    await upload(page, ["sample-3p.pdf"]);
    await page
      .getByRole("button", { name: "Fill & sign", exact: true })
      .click();
    await expect(page.getByRole("dialog")).toBeVisible();

    // Switching to Sign hands the sheet's canvas space back to the main stage.
    await page.getByRole("tab", { name: "Sign" }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(
      page.getByRole("group", {
        name: "Signature placement preview for page 1",
      }),
    ).toBeVisible();

    // Creating a signature stays in the settings sheet.
    await page.getByRole("button", { name: "Open tool settings" }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await dialog.getByRole("button", { name: "New signature" }).click();
    await page.getByRole("tab", { name: "Type" }).click();
    await page.getByLabel("Name for typed signature").fill("Basel");
    await page.getByRole("button", { name: "Use typed signature" }).click();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);

    await expect(
      page.getByRole("button", { name: /Signature 1 on page 1/ }),
    ).toBeVisible();
  });

  test("edits text on the main stage with the sheet for formatting", async ({
    page,
  }) => {
    await upload(page, ["sample-3p.pdf"]);
    await page.getByRole("button", { name: "Edit", exact: true }).click();

    // Edit is stage-first now: picking it no longer opens the sheet.
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(
      page.getByRole("group", { name: "Edit preview for page 1" }),
    ).toBeVisible();

    await page
      .getByRole("button", { name: "Edit text on page: Sample page 1" })
      .click();

    await page.getByRole("button", { name: "Open tool settings" }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await dialog.getByLabel("Text", { exact: true }).fill("Mobile edit");
    await dialog.getByRole("button", { name: "Apply text" }).click();
    await expect(dialog.getByText("1 pending edit")).toBeVisible();

    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(
      page.getByRole("button", { name: "Edited text: Mobile edit" }),
    ).toBeVisible();

    await page.getByRole("button", { name: "Open tool settings" }).click();
    await expect(page.getByRole("dialog")).toBeVisible();
    const { document } = await readDownloadedPdf(page, "Apply edits");
    expect(pageContent(document, 0)).toContain(hexEncoded("Mobile edit"));
  });
});
