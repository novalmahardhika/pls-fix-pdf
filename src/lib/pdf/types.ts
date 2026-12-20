export type { FormValue } from "./worker-protocol";

export type ToolId =
  | "organize"
  | "merge"
  | "split"
  | "compress"
  | "convert"
  | "watermark"
  | "page-numbers"
  | "edit"
  | "fill-sign"
  | "background"
  | "scan";

export interface SourceDocument {
  id: string;
  name: string;
  size: number;
  pageCount: number;
  bytes: Uint8Array;
  addedAt: number;
}

export interface WorkspacePage {
  id: string;
  sourceId: string;
  sourceIndex: number;
  rotation: number;
}

export interface PdfOutputFile {
  fileName: string;
  bytes: ArrayBuffer;
  pageCount: number;
  size: number;
}

export interface FormFieldOption {
  value: string;
  label: string;
}

export type FormFieldKind =
  | "text"
  | "checkbox"
  | "radio"
  | "dropdown"
  | "option-list"
  | "signature"
  | "unknown";

export interface FormField {
  name: string;
  kind: FormFieldKind;
  value: string;
  options: FormFieldOption[];
  readOnly: boolean;
  multiline: boolean;
  rect: { x: number; y: number; width: number; height: number };
}

export interface SignatureAsset {
  id: string;
  name: string;
  dataUrl: string;
  width: number;
  height: number;
  createdAt: number;
}

export interface ActivityEntry {
  id: string;
  fileName: string;
  tool: ToolId;
  action: string;
  pageCount: number;
  size: number;
  at: number;
}
