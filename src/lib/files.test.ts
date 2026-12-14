import { describe, expect, it } from "vitest";

import { MAX_PDF_BYTES } from "./config";
import {
  FileValidationError,
  assertImageFile,
  assertPdfFile,
  dataUrlToBytes,
  hasPdfSignature,
  readPdfFile,
} from "./files";

const PDF_BYTES = new TextEncoder().encode("%PDF-1.7\nhello");

function makeFile(
  name: string,
  type: string,
  bytes: Uint8Array | string = "",
): File {
  return new File([bytes as BlobPart], name, { type });
}

describe("hasPdfSignature", () => {
  it("finds the header near the start of a PDF", () => {
    expect(hasPdfSignature(PDF_BYTES)).toBe(true);
  });

  it("rejects files without a PDF header", () => {
    expect(hasPdfSignature(new TextEncoder().encode("not a pdf"))).toBe(false);
  });
});

describe("assertPdfFile", () => {
  it("accepts files by MIME type or extension", () => {
    expect(() =>
      assertPdfFile(makeFile("a.pdf", "application/pdf", "x")),
    ).not.toThrow();
    expect(() =>
      assertPdfFile(makeFile("a.PDF", "application/octet-stream", "x")),
    ).not.toThrow();
  });

  it("rejects non-PDF files", () => {
    expect(() => assertPdfFile(makeFile("a.png", "image/png"))).toThrow(
      FileValidationError,
    );
  });

  it("rejects empty PDFs", () => {
    expect(() => assertPdfFile(makeFile("a.pdf", "application/pdf"))).toThrow(
      /empty/,
    );
  });

  it("rejects PDFs over the size limit", () => {
    const file = makeFile("big.pdf", "application/pdf");
    Object.defineProperty(file, "size", { value: MAX_PDF_BYTES + 1 });
    expect(() => assertPdfFile(file)).toThrow(/larger than/);
  });
});

describe("readPdfFile", () => {
  it("reads a valid PDF", async () => {
    const file = makeFile("valid.pdf", "application/pdf", PDF_BYTES);
    await expect(readPdfFile(file)).resolves.toHaveLength(PDF_BYTES.length);
  });

  it("rejects a file that lies about its type", async () => {
    const file = makeFile(
      "fake.pdf",
      "application/pdf",
      new TextEncoder().encode("hello"),
    );
    await expect(readPdfFile(file)).rejects.toThrow(/missing %PDF/);
  });
});

describe("assertImageFile", () => {
  it.each(["image/jpeg", "image/png", "image/webp"])(
    "accepts %s images",
    (type) => {
      expect(() =>
        assertImageFile(makeFile("image", type, "x")),
      ).not.toThrow();
    },
  );

  it("rejects unsupported image types", () => {
    expect(() => assertImageFile(makeFile("a.gif", "image/gif", "x"))).toThrow(
      /JPG, PNG, or WebP/,
    );
  });

  it("rejects empty images", () => {
    expect(() =>
      assertImageFile(makeFile("a.png", "image/png")),
    ).toThrow(/empty/);
  });
});

describe("dataUrlToBytes", () => {
  it("decodes base64 data URLs", () => {
    expect([...dataUrlToBytes("data:image/png;base64,aGVsbG8=")]).toEqual([
      ...new TextEncoder().encode("hello"),
    ]);
  });

  it("returns an empty array for malformed payloads", () => {
    expect(dataUrlToBytes("data:,")).toHaveLength(0);
  });
});
