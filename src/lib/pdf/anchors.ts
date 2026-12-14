export type PageAnchor =
  | "top-left"
  | "top-center"
  | "top-right"
  | "middle-left"
  | "middle-center"
  | "middle-right"
  | "bottom-left"
  | "bottom-center"
  | "bottom-right";

export const PAGE_ANCHORS: readonly PageAnchor[] = [
  "top-left",
  "top-center",
  "top-right",
  "middle-left",
  "middle-center",
  "middle-right",
  "bottom-left",
  "bottom-center",
  "bottom-right",
] as const;

export const ANCHOR_LABELS: Record<PageAnchor, string> = {
  "top-left": "Top left",
  "top-center": "Top center",
  "top-right": "Top right",
  "middle-left": "Middle left",
  "middle-center": "Middle",
  "middle-right": "Middle right",
  "bottom-left": "Bottom left",
  "bottom-center": "Bottom center",
  "bottom-right": "Bottom right",
};

export interface Size {
  width: number;
  height: number;
}

export function anchorPoint(
  anchor: PageAnchor,
  page: Size,
  item: Size,
  margin: number,
): { x: number; y: number } {
  const [vertical, horizontal] = anchor.split("-") as [
    "top" | "middle" | "bottom",
    "left" | "center" | "right",
  ];

  const x =
    horizontal === "left"
      ? margin
      : horizontal === "right"
        ? page.width - margin - item.width
        : (page.width - item.width) / 2;

  const y =
    vertical === "top"
      ? page.height - margin - item.height
      : vertical === "bottom"
        ? margin
        : (page.height - item.height) / 2;

  return {
    x: clamp(x, 0, Math.max(0, page.width - item.width)),
    y: clamp(y, 0, Math.max(0, page.height - item.height)),
  };
}

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.min(Math.max(value, minimum), maximum);
}
