import path from "node:path";
import { readFile } from "node:fs/promises";

import { expect, test, type Locator, type Page } from "@playwright/test";
import { strFromU8, unzipSync } from "fflate";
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

test.describe("mobile layout", () => {
  test.use({ viewport: { width: 390, height: 844 } });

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
});
