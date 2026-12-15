export interface DocxRunData {
  text: string;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
}

export type DocxAlignment = "left" | "center" | "right";

export interface DocxParagraphBlock {
  type: "paragraph";
  runs: DocxRunData[];
  heading?: 1 | 2 | 3;
  alignment?: DocxAlignment;
  list?: boolean;
}

export interface DocxTableBlock {
  type: "table";
  rows: DocxRunData[][][];
}

export type DocxBlock = DocxParagraphBlock | DocxTableBlock;

export const DOCX_MIME =
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
