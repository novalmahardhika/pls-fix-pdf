export type QuarterTurn = 0 | 90 | 180 | 270;

export interface Size {
  width: number;
  height: number;
}

export interface PlacementCenterInput {
  xRatio: number;
  yRatio: number;
  widthRatio: number;
  page: Size;
  image: Size;
}

export interface SignatureDrawInput {
  pageWidth: number;
  pageHeight: number;
  rotation: number;
  xRatio: number;
  yRatio: number;
  widthRatio: number;
  imageWidth: number;
  imageHeight: number;
}

export interface SignatureDrawRect {
  x: number;
  y: number;
  width: number;
  height: number;
  rotation: QuarterTurn;
}

export const SIGNATURE_MIN_WIDTH_RATIO = 0.1;
export const SIGNATURE_MAX_WIDTH_RATIO = 0.7;

export function normalizePageRotation(rotation: number): QuarterTurn {
  const normalized = ((Math.round(rotation / 90) * 90) % 360 + 360) % 360;
  if (normalized === 90) return 90;
  if (normalized === 180) return 180;
  if (normalized === 270) return 270;
  return 0;
}

export function displayedPageSize(
  pageWidth: number,
  pageHeight: number,
  rotation: number,
): Size {
  const quarter = normalizePageRotation(rotation);
  return quarter === 90 || quarter === 270
    ? { width: pageHeight, height: pageWidth }
    : { width: pageWidth, height: pageHeight };
}

function imageAspectRatio(image: Size): number {
  if (!(image.width > 0) || !(image.height > 0)) return 1;
  return image.width / image.height;
}

export function signatureHeightRatio(
  widthRatio: number,
  page: Size,
  image: Size,
): number {
  if (!(page.width > 0) || !(page.height > 0)) return 0;
  return (widthRatio * page.width) / imageAspectRatio(image) / page.height;
}

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.min(Math.max(value, minimum), maximum);
}

function clampCenter(value: number, extentRatio: number): number {
  const half = Math.min(0.5, Math.max(0, extentRatio) / 2);
  return clamp(value, half, 1 - half);
}

export function clampSignatureCenter(
  input: PlacementCenterInput,
): { xRatio: number; yRatio: number } {
  const heightRatio = signatureHeightRatio(
    input.widthRatio,
    input.page,
    input.image,
  );
  return {
    xRatio: clampCenter(input.xRatio, input.widthRatio),
    yRatio: clampCenter(input.yRatio, heightRatio),
  };
}

export function signatureDrawRect(
  input: SignatureDrawInput,
): SignatureDrawRect {
  const rotation = normalizePageRotation(input.rotation);
  const display = displayedPageSize(
    input.pageWidth,
    input.pageHeight,
    rotation,
  );
  const center = clampSignatureCenter({
    xRatio: input.xRatio,
    yRatio: input.yRatio,
    widthRatio: input.widthRatio,
    page: display,
    image: { width: input.imageWidth, height: input.imageHeight },
  });
  const width = Math.max(0, input.widthRatio) * display.width;
  const aspect = imageAspectRatio({
    width: input.imageWidth,
    height: input.imageHeight,
  });
  const height = width / aspect;
  const centerX = center.xRatio * display.width;
  const centerY = center.yRatio * display.height;

  switch (rotation) {
    case 90:
      return {
        x: centerY + height / 2,
        y: centerX - width / 2,
        width,
        height,
        rotation,
      };
    case 180:
      return {
        x: input.pageWidth - centerX + width / 2,
        y: centerY + height / 2,
        width,
        height,
        rotation,
      };
    case 270:
      return {
        x: input.pageWidth - centerY - height / 2,
        y: input.pageHeight - centerX + width / 2,
        width,
        height,
        rotation,
      };
    case 0:
    default:
      return {
        x: centerX - width / 2,
        y: input.pageHeight - centerY - height / 2,
        width,
        height,
        rotation: 0,
      };
  }
}
