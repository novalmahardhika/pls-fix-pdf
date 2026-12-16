import { describe, expect, it } from "vitest";
import { strToU8, zipSync } from "fflate";

import { parseDocx } from "./docx-reader";

function makeDocx(bodyXml: string): Uint8Array {
  const documentXml = [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">',
    `<w:body>${bodyXml}</w:body>`,
    "</w:document>",
  ].join("");
  return zipSync({
    "word/document.xml": strToU8(documentXml),
  });
}

describe("parseDocx", () => {
  it("parses paragraphs, formatting, alignment, headings, and lists", () => {
    const blocks = parseDocx(
      makeDocx(
        [
          '<w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>Title</w:t></w:r></w:p>',
          '<w:p><w:pPr><w:jc w:val="center"/></w:pPr>',
          "<w:r><w:rPr><w:b/><w:i/></w:rPr><w:t>Bold</w:t></w:r>",
          "<w:r><w:rPr><w:u w:val=\"single\"/></w:rPr><w:t xml:space=\"preserve\"> and underlined</w:t></w:r>",
          "</w:p>",
          '<w:p><w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr></w:pPr><w:r><w:t>Item</w:t></w:r></w:p>',
          '<w:p><w:r><w:t>A</w:t><w:tab/><w:t>B</w:t><w:br/><w:t>C</w:t></w:r></w:p>',
        ].join(""),
      ),
    );

    expect(blocks[0]).toMatchObject({
      type: "paragraph",
      heading: 1,
      runs: [{ text: "Title" }],
    });
    expect(blocks[1]).toMatchObject({
      type: "paragraph",
      alignment: "center",
      runs: [
        { text: "Bold", bold: true, italic: true },
        { text: " and underlined", underline: true },
      ],
    });
    expect(blocks[2]).toMatchObject({
      type: "paragraph",
      list: true,
      runs: [{ text: "Item" }],
    });
    const tabbed = blocks[3];
    expect(tabbed?.type).toBe("paragraph");
    if (tabbed?.type === "paragraph") {
      expect(tabbed.runs.map((run) => run.text).join("")).toBe("A\tB\nC");
    }
  });

  it("parses tables and joins cell paragraphs with newlines", () => {
    const blocks = parseDocx(
      makeDocx(
        [
          "<w:tbl>",
          "<w:tr>",
          '<w:tc><w:p><w:r><w:rPr><w:b/></w:rPr><w:t>Name</w:t></w:r></w:p></w:tc>',
          "<w:tc><w:p><w:r><w:t>Value</w:t></w:r></w:p></w:tc>",
          "</w:tr>",
          "<w:tr>",
          "<w:tc><w:p><w:r><w:t>One</w:t></w:r></w:p><w:p><w:r><w:t>Two</w:t></w:r></w:p></w:tc>",
          "<w:tc><w:p><w:r><w:t>3</w:t></w:r></w:p></w:tc>",
          "</w:tr>",
          "</w:tbl>",
        ].join(""),
      ),
    );

    expect(blocks).toHaveLength(1);
    expect(blocks[0]).toMatchObject({
      type: "table",
      rows: [
        [[{ text: "Name", bold: true }], [{ text: "Value" }]],
        [
          [{ text: "One" }, { text: "\n" }, { text: "Two" }],
          [{ text: "3" }],
        ],
      ],
    });
  });

  it("rejects invalid archives and documents without readable text", () => {
    expect(() => parseDocx(strToU8("not a zip"))).toThrow(
      /not a valid \.docx/,
    );
    expect(() =>
      parseDocx(makeDocx("<w:p><w:r><w:t>   </w:t></w:r></w:p>")),
    ).toThrow(/no readable text/);
  });
});
