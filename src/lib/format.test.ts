import { describe, expect, it } from "vitest";

import {
  formatBytes,
  formatSizeChange,
  pluralize,
  sanitizeFileName,
  uniqueFileName,
} from "./format";

describe("formatBytes", () => {
  it("formats zero and negative sizes", () => {
    expect(formatBytes(0)).toBe("0 B");
    expect(formatBytes(-1)).toBe("0 B");
  });

  it("uses binary units", () => {
    expect(formatBytes(512)).toBe("512 B");
    expect(formatBytes(1024)).toBe("1.0 KB");
    expect(formatBytes(10 * 1024)).toBe("10 KB");
    expect(formatBytes(1024 * 1024)).toBe("1.0 MB");
  });
});

describe("formatSizeChange", () => {
  it("shows the savings percentage", () => {
    expect(formatSizeChange(1000, 750)).toBe("1000 B → 750 B (-25%)");
  });

  it("shows growth with a plus sign", () => {
    expect(formatSizeChange(1000, 1500)).toBe("1000 B → 1.5 KB (+50%)");
  });

  it("handles no change and a zero original", () => {
    expect(formatSizeChange(1000, 1000)).toBe("no change (1000 B)");
    expect(formatSizeChange(0, 512)).toBe("512 B");
  });
});

describe("sanitizeFileName", () => {
  it("strips the .pdf extension", () => {
    expect(sanitizeFileName("Report.PDF")).toBe("Report");
  });

  it("replaces characters that are invalid on disk", () => {
    expect(sanitizeFileName('a<b>c:d"e/f\\g|h?i*j')).toBe(
      "a-b-c-d-e-f-g-h-i-j",
    );
  });

  it("falls back for blank names", () => {
    expect(sanitizeFileName("   ")).toBe("document");
  });

  it("caps the length", () => {
    expect(sanitizeFileName("a".repeat(120))).toHaveLength(80);
  });
});

describe("uniqueFileName", () => {
  it("returns the first name untouched", () => {
    expect(uniqueFileName("file.pdf", new Set())).toBe("file.pdf");
  });

  it("adds an incrementing suffix", () => {
    const used = new Set(["file.pdf", "file (2).pdf"]);
    expect(uniqueFileName("file.pdf", used)).toBe("file (3).pdf");
  });
});

describe("pluralize", () => {
  it("switches between singular and plural", () => {
    expect(pluralize(1, "page")).toBe("1 page");
    expect(pluralize(2, "page")).toBe("2 pages");
    expect(pluralize(2, "PDF")).toBe("2 PDFs");
  });

  it("supports a custom plural form", () => {
    expect(pluralize(2, "page", "page(s)")).toBe("2 page(s)");
  });
});
