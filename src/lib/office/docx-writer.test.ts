import { describe, expect, it } from "vitest";
import { strFromU8, unzipSync } from "fflate";

import { buildDocx, escapeXml } from "./docx-writer";

describe("escapeXml", () => {
  it("escapes markup characters and strips invalid control characters", () => {
    expect(escapeXml(`A & B < C > "D" 'E'\u0000`)).toBe(
      "A &amp; B &lt; C &gt; &quot;D&quot; &apos;E&apos; ",
    );
  });
});

describe("buildDocx", () => {
  it("builds a valid docx package with page breaks between pages", () => {
    const bytes = buildDocx([
      [
        { text: "First page", fontSizeHalfPoints: 28 },
        { text: "Line with <xml> & stuff" },
      ],
      [{ text: "Second page" }],
    ]);
    const files = unzipSync(bytes);
    expect(Object.keys(files).sort()).toEqual(
      [
        "[Content_Types].xml",
        "_rels/.rels",
        "word/_rels/document.xml.rels",
        "word/document.xml",
        "word/styles.xml",
      ].sort(),
    );

    const documentXml = strFromU8(files["word/document.xml"] ?? new Uint8Array());
    expect(documentXml).toContain("First page");
    expect(documentXml).toContain("Line with &lt;xml&gt; &amp; stuff");
    expect(documentXml).toContain("Second page");
    expect(documentXml).toContain('<w:br w:type="page"/>');
    expect(documentXml).toContain('<w:sz w:val="28"/>');
  });

  it("includes an empty paragraph for a page with no text", () => {
    const files = unzipSync(buildDocx([[]]));
    const documentXml = strFromU8(files["word/document.xml"] ?? new Uint8Array());
    expect(documentXml).toContain("<w:p>");
    expect(documentXml).toContain('<w:t xml:space="preserve"></w:t>');
  });
});
