import path from "node:path";
import { readFile } from "node:fs/promises";

import { expect, test, type Page } from "@playwright/test";
import { unzipSync } from "fflate";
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
    await expect(page.locator("[data-page-signature-overlay]")).toHaveCount(1);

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
});
