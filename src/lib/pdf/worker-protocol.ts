import type { EditStyle } from "../edit/pdf-edit";
import type { PptxPresentation } from "../office/pptx-types";
import type { DocxBlock } from "../office/types";
import type { PageAnchor } from "./anchors";

export interface SourcePayload {
  id: string;
  name: string;
  bytes: ArrayBuffer;
  pageCount: number;
}

export interface PageSpec {
  sourceId: string;
  pageIndex: number;
  rotation: number;
}

export type ImageKind = "jpg" | "png";

export interface ImagePayload {
  name: string;
  bytes: ArrayBuffer;
  type: ImageKind;
  width: number;
  height: number;
}

export interface PdfOutputPayload {
  fileName: string;
  bytes: ArrayBuffer;
  pageCount: number;
  size: number;
  keptOriginal?: boolean;
}

export interface PdfResult {
  outputs: PdfOutputPayload[];
}

export interface ProgressUpdate {
  phase: string;
  completed: number;
  total: number;
}

export interface ExportOptions {
  baseName: string;
  title?: string;
  stripMetadata?: boolean;
}

export interface RasterPage {
  width: number;
  height: number;
  image: ImagePayload;
}

export interface ImagesToPdfOptions {
  baseName: string;
  pageSize: "fit" | "a4" | "letter";
  orientation: "auto" | "portrait" | "landscape";
  margin: number;
}

export interface WatermarkOptions {
  kind: "text" | "image";
  text: string;
  image?: ImagePayload;
  fontSize: number;
  color: string;
  opacity: number;
  rotation: number;
  anchor: PageAnchor;
  margin: number;
  scale: number;
  tile: boolean;
  tileGap: number;
  targetPages: number[];
}

export interface DocxToPdfOptions extends ExportOptions {
  pageSize: "a4" | "letter";
  margin: number;
}

export interface PdfToPptxOptions {
  baseName: string;
}

export interface PageNumberOptions {
  format: string;
  startAt: number;
  anchor: PageAnchor;
  margin: number;
  fontSize: number;
  color: string;
  targetPages: number[];
  skipFirst: boolean;
}

export interface SignaturePlacement {
  pageIndex: number;
  image: ImagePayload;
  /** Signature centre as a fraction of the displayed page width (0..1). */
  xRatio: number;
  /** Signature centre as a fraction of the displayed page height (0..1). */
  yRatio: number;
  /** Signature width as a fraction of the displayed page width. */
  widthRatio: number;
  opacity: number;
}

export interface PageTextEdit {
  /** Index in the assembled workspace page list. */
  pageIndex: number;
  kind: "replace" | "add";
  text: string;
  /** PDF user-space point: replacement baseline or new-text baseline start. */
  x: number;
  y: number;
  /** Original line box for replacements; 0 for added text. */
  width: number;
  height: number;
  style: EditStyle;
}

export type FormValue = string | boolean | string[];

export type PdfJob =
  | {
      id: string;
      kind: "export";
      sources: SourcePayload[];
      pages: PageSpec[];
      options: ExportOptions;
    }
  | {
      id: string;
      kind: "split";
      sources: SourcePayload[];
      pages: PageSpec[];
      groups: PageSpec[][];
      options: ExportOptions;
    }
  | {
      id: string;
      kind: "optimize";
      sources: SourcePayload[];
      pages: PageSpec[];
      options: ExportOptions & { keepIfLarger: boolean };
    }
  | {
      id: string;
      kind: "assemble-raster";
      pages: RasterPage[];
      options: ExportOptions;
    }
  | {
      id: string;
      kind: "images-to-pdf";
      images: ImagePayload[];
      options: ImagesToPdfOptions;
    }
  | {
      id: string;
      kind: "watermark";
      sources: SourcePayload[];
      pages: PageSpec[];
      options: WatermarkOptions & ExportOptions;
    }
  | {
      id: string;
      kind: "page-numbers";
      sources: SourcePayload[];
      pages: PageSpec[];
      options: PageNumberOptions & ExportOptions;
    }
  | {
      id: string;
      kind: "sign";
      sources: SourcePayload[];
      pages: PageSpec[];
      signatures: SignaturePlacement[];
      options: ExportOptions;
    }
  | {
      id: string;
      kind: "docx-to-pdf";
      blocks: DocxBlock[];
      options: DocxToPdfOptions;
    }
  | {
      id: string;
      kind: "pdf-to-pptx";
      pages: RasterPage[];
      options: PdfToPptxOptions;
    }
  | {
      id: string;
      kind: "pptx-to-pdf";
      presentation: PptxPresentation;
      options: ExportOptions;
    }
  | {
      id: string;
      kind: "edit-text";
      sources: SourcePayload[];
      pages: PageSpec[];
      edits: PageTextEdit[];
      options: ExportOptions;
    }
  | {
      id: string;
      kind: "fill-form";
      source: SourcePayload;
      pages: PageSpec[];
      values: Record<string, FormValue>;
      flatten: boolean;
      options: ExportOptions;
    };

export interface PdfWorkerApi {
  process(
    job: PdfJob,
    onProgress?: (progress: ProgressUpdate) => void,
  ): Promise<PdfResult>;
  cancel(jobId: string): void;
}
