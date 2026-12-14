import path from "node:path";
import { readFile } from "node:fs/promises";

import { expect, test, type Page } from "@playwright/test";
import { unzipSync } from "fflate";
import { PDFDocument } from "pdf-lib";

const FIXTURES = path.join(process.cwd(), "e2e", "fixtures");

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
