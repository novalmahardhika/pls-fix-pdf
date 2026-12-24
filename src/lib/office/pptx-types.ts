export const PPTX_MIME =
  "application/vnd.openxmlformats-officedocument.presentationml.presentation";

export type PptxFontFamily = "sans" | "serif" | "mono";
export type PptxAlignment = "left" | "center" | "right";
export type PptxVerticalAnchor = "top" | "middle" | "bottom";

export interface PptxBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface PptxTransform {
  /** Clockwise degrees around the box centre. */
  rotation?: number;
  flipH?: boolean;
  flipV?: boolean;
}

export interface PptxFill {
  color: string;
  opacity?: number;
}

export interface PptxStroke {
  color: string;
  width: number;
  opacity?: number;
}

export interface PptxTextRun {
  text: string;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  fontSize?: number;
  color?: string;
  fontFamily?: PptxFontFamily;
}

export interface PptxParagraph {
  runs: PptxTextRun[];
  alignment?: PptxAlignment;
  bullet?: boolean;
  level?: number;
  /** Percentage where 100 is single line spacing. */
  lineSpacingPct?: number;
  lineSpacingPt?: number;
  spaceBeforePt?: number;
  spaceAfterPt?: number;
}

export interface PptxTextBody {
  paragraphs: PptxParagraph[];
  verticalAnchor?: PptxVerticalAnchor;
  insetLeft: number;
  insetTop: number;
  insetRight: number;
  insetBottom: number;
  wrap: boolean;
  /** Text scaling from normAutofit, where 1 is 100%. */
  fontScale?: number;
}

export interface PptxCrop {
  /** Fractions (0..1) removed from each edge of the source image. */
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export interface PptxShapeElement extends PptxTransform {
  kind: "shape";
  shape: "rect" | "ellipse" | "line";
  box: PptxBox;
  fill?: PptxFill;
  stroke?: PptxStroke;
  text?: PptxTextBody;
}

export interface PptxImageElement extends PptxTransform {
  kind: "image";
  box: PptxBox;
  mediaId: string;
  crop?: PptxCrop;
  opacity?: number;
}

export interface PptxTableCell {
  text?: PptxTextBody;
  fill?: PptxFill;
}

export interface PptxTableRow {
  height: number;
  cells: PptxTableCell[];
}

export interface PptxTableElement {
  kind: "table";
  box: PptxBox;
  columns: number[];
  rows: PptxTableRow[];
}

export type PptxElement =
  | PptxShapeElement
  | PptxImageElement
  | PptxTableElement;

export interface PptxMedia {
  id: string;
  type: "jpg" | "png";
  bytes: ArrayBuffer;
}

export interface PptxSlide {
  background?: string;
  elements: PptxElement[];
}

export interface PptxPresentation {
  /** Slide size in PDF points. */
  width: number;
  height: number;
  slides: PptxSlide[];
  media: PptxMedia[];
  /** User-facing notes about content that was simplified or skipped. */
  warnings: string[];
}
