import { strToU8, zipSync } from "fflate";

import type { DocxAlignment } from "./types";

export interface DocxWriteParagraph {
  text: string;
  fontSizeHalfPoints?: number;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  alignment?: DocxAlignment;
}

const INVALID_XML_CONTROL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g;

export function escapeXml(value: string): string {
  return value
    .replace(INVALID_XML_CONTROL, " ")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function paragraphXml(paragraph: DocxWriteParagraph): string {
  const props: string[] = [];
  if (paragraph.alignment && paragraph.alignment !== "left") {
    props.push(`<w:jc w:val="${paragraph.alignment}"/>`);
  }
  const runProps: string[] = [];
  if (paragraph.bold) runProps.push("<w:b/>");
  if (paragraph.italic) runProps.push("<w:i/>");
  if (paragraph.underline) runProps.push('<w:u w:val="single"/>');
  if (paragraph.fontSizeHalfPoints) {
    const size = Math.max(8, Math.min(144, paragraph.fontSizeHalfPoints));
    runProps.push(`<w:sz w:val="${size}"/><w:szCs w:val="${size}"/>`);
  }

  const text = escapeXml(paragraph.text);
  return [
    "<w:p>",
    props.length > 0 ? `<w:pPr>${props.join("")}</w:pPr>` : "",
    "<w:r>",
    runProps.length > 0 ? `<w:rPr>${runProps.join("")}</w:rPr>` : "",
    `<w:t xml:space="preserve">${text}</w:t>`,
    "</w:r>",
    "</w:p>",
  ].join("");
}

export function buildDocx(pages: DocxWriteParagraph[][]): Uint8Array {
  const pageBreak = '<w:p><w:r><w:br w:type="page"/></w:r></w:p>';
  const content = pages
    .map((paragraphs, pageIndex) => {
      const paragraphsXml =
        paragraphs.length > 0
          ? paragraphs.map(paragraphXml).join("")
          : paragraphXml({ text: "" });
      return `${pageIndex > 0 ? pageBreak : ""}${paragraphsXml}`;
    })
    .join("");

  const documentXml = [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">',
    "<w:body>",
    content,
    '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="708" w:footer="708" w:gutter="0"/></w:sectPr>',
    "</w:body>",
    "</w:document>",
  ].join("");

  const stylesXml = [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">',
    '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style>',
    "</w:styles>",
  ].join("");

  const contentTypes = [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">',
    '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>',
    '<Default Extension="xml" ContentType="application/xml"/>',
    '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>',
    '<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>',
    "</Types>",
  ].join("");

  const rootRels = [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">',
    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>',
    "</Relationships>",
  ].join("");

  const documentRels = [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">',
    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>',
    "</Relationships>",
  ].join("");

  return zipSync(
    {
      "[Content_Types].xml": strToU8(contentTypes),
      "_rels/.rels": strToU8(rootRels),
      "word/document.xml": strToU8(documentXml),
      "word/styles.xml": strToU8(stylesXml),
      "word/_rels/document.xml.rels": strToU8(documentRels),
    },
    { level: 6 },
  );
}
