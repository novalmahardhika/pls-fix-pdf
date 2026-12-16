import { strFromU8, unzipSync } from "fflate";

import type {
  DocxAlignment,
  DocxBlock,
  DocxParagraphBlock,
  DocxRunData,
  DocxTableBlock,
} from "./types";

const MAX_DOCUMENT_XML_BYTES = 50 * 1024 * 1024;

function localName(element: Element): string {
  return element.localName || element.nodeName.replace(/^.*:/, "");
}

function childElements(parent: Element, name?: string): Element[] {
  const result: Element[] = [];
  for (const child of Array.from(parent.children)) {
    if (!name || localName(child) === name) result.push(child);
  }
  return result;
}

function firstChild(parent: Element, name: string): Element | undefined {
  return childElements(parent, name)[0];
}

function attributeValue(element: Element, local: string): string | undefined {
  const direct = element.getAttribute(`w:${local}`);
  if (direct !== null) return direct;
  const withoutNamespace = element.getAttribute(local);
  if (withoutNamespace !== null) return withoutNamespace;
  for (const attribute of Array.from(element.attributes)) {
    if (attribute.localName === local || attribute.name.endsWith(`:${local}`)) {
      return attribute.value;
    }
  }
  return undefined;
}

function isEnabledToggle(element: Element | undefined): boolean {
  if (!element) return false;
  const value = attributeValue(element, "val");
  return value !== "0" && value !== "false" && value !== "off";
}

function parseRun(run: Element): DocxRunData {
  const props = firstChild(run, "rPr");
  let bold = false;
  let italic = false;
  let underline = false;
  if (props) {
    bold = isEnabledToggle(firstChild(props, "b"));
    italic = isEnabledToggle(firstChild(props, "i"));
    const underlineElement = firstChild(props, "u");
    if (underlineElement) {
      const value = attributeValue(underlineElement, "val");
      underline = value !== "none";
    }
  }

  const chunks: string[] = [];
  for (const child of Array.from(run.children)) {
    const name = localName(child);
    if (name === "t") {
      chunks.push(child.textContent ?? "");
    } else if (name === "tab") {
      chunks.push("\t");
    } else if (name === "br" || name === "cr") {
      chunks.push("\n");
    } else if (name === "noBreakHyphen") {
      chunks.push("-");
    } else if (name === "softHyphen") {
      // Ignore optional hyphenation points.
    }
  }

  return {
    text: chunks.join(""),
    ...(bold ? { bold: true } : {}),
    ...(italic ? { italic: true } : {}),
    ...(underline ? { underline: true } : {}),
  };
}

function collectRuns(node: Element, runs: DocxRunData[]): void {
  for (const child of Array.from(node.children)) {
    const name = localName(child);
    if (name === "pPr" || name === "rPr") continue;
    if (name === "r") {
      const run = parseRun(child);
      if (run.text.length > 0) runs.push(run);
      continue;
    }
    collectRuns(child, runs);
  }
}

function parseAlignment(paragraph: Element): DocxAlignment | undefined {
  const props = firstChild(paragraph, "pPr");
  const jc = props ? firstChild(props, "jc") : undefined;
  const value = jc ? attributeValue(jc, "val") : undefined;
  if (value === "center") return "center";
  if (value === "right" || value === "end") return "right";
  if (value === "left" || value === "start" || value === "both") return "left";
  return undefined;
}

function parseHeading(paragraph: Element): 1 | 2 | 3 | undefined {
  const props = firstChild(paragraph, "pPr");
  const style = props ? firstChild(props, "pStyle") : undefined;
  const value = (style ? attributeValue(style, "val") : undefined)?.toLowerCase();
  if (!value) return undefined;
  if (value === "heading1" || value === "title") return 1;
  if (value === "heading2") return 2;
  if (value === "heading3" || value === "subtitle") return 3;
  return undefined;
}

function paragraphHasList(paragraph: Element): boolean {
  const props = firstChild(paragraph, "pPr");
  return Boolean(props && firstChild(props, "numPr"));
}

function parseParagraph(paragraph: Element): DocxParagraphBlock {
  const runs: DocxRunData[] = [];
  collectRuns(paragraph, runs);
  const heading = parseHeading(paragraph);
  const alignment = parseAlignment(paragraph);
  const list = !heading && paragraphHasList(paragraph);
  return {
    type: "paragraph",
    runs,
    ...(heading ? { heading } : {}),
    ...(alignment && alignment !== "left" ? { alignment } : {}),
    ...(list ? { list: true } : {}),
  };
}

function cellRuns(cell: Element): DocxRunData[] {
  const runs: DocxRunData[] = [];
  const paragraphs = childElements(cell, "p");
  paragraphs.forEach((paragraph, index) => {
    const paragraphRuns: DocxRunData[] = [];
    collectRuns(paragraph, paragraphRuns);
    if (index > 0 && runs.length > 0 && paragraphRuns.length > 0) {
      runs.push({ text: "\n" });
    }
    runs.push(...paragraphRuns);
  });
  return runs;
}

function parseTable(table: Element): DocxTableBlock {
  const rows: DocxRunData[][][] = [];
  for (const row of childElements(table, "tr")) {
    const cells: DocxRunData[][] = [];
    for (const cell of childElements(row, "tc")) {
      cells.push(cellRuns(cell));
    }
    if (cells.length > 0) rows.push(cells);
  }
  return { type: "table", rows };
}

function blocksHaveContent(blocks: DocxBlock[]): boolean {
  return blocks.some((block) => {
    if (block.type === "table") {
      return block.rows.some((row) =>
        row.some((cell) => cell.some((run) => run.text.trim().length > 0)),
      );
    }
    return block.runs.some((run) => run.text.trim().length > 0);
  });
}

export function parseDocx(bytes: Uint8Array): DocxBlock[] {
  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(new Uint8Array(bytes), {
      filter: (file) => {
        if (file.name !== "word/document.xml") return false;
        if (file.originalSize > MAX_DOCUMENT_XML_BYTES) {
          throw new Error("That Word document is too large to process.");
        }
        return true;
      },
    });
  } catch (error) {
    if (
      error instanceof Error &&
      error.message.includes("too large to process")
    ) {
      throw error;
    }
    throw new Error("That file is not a valid .docx document.");
  }

  const xmlBytes = files["word/document.xml"];
  if (!xmlBytes) {
    throw new Error("That file is not a valid .docx document.");
  }

  const xml = strFromU8(xmlBytes);
  const parsed = new DOMParser().parseFromString(xml, "application/xml");
  if (parsed.getElementsByTagName("parsererror").length > 0) {
    throw new Error("That file is not a valid .docx document.");
  }

  const documentElement = parsed.documentElement;
  const body = firstChild(documentElement, "body");
  if (!body) {
    throw new Error("That .docx document has no body content.");
  }

  const blocks: DocxBlock[] = [];
  for (const child of childElements(body)) {
    const name = localName(child);
    if (name === "p") {
      blocks.push(parseParagraph(child));
    } else if (name === "tbl") {
      blocks.push(parseTable(child));
    }
  }

  if (!blocksHaveContent(blocks)) {
    throw new Error("That Word document has no readable text.");
  }
  return blocks;
}
