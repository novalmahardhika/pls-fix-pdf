"use client";

export type ScanFilter = "original" | "enhance" | "grayscale" | "document";

export const SCAN_FILTERS: readonly { value: ScanFilter; label: string }[] = [
  { value: "original", label: "Original" },
  { value: "enhance", label: "Enhance" },
  { value: "grayscale", label: "Grayscale" },
  { value: "document", label: "Document" },
] as const;

export interface ScanCrop {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface ScanSource {
  file: File;
  rotation: number;
  crop: ScanCrop;
  filter: ScanFilter;
}

export type CropHandle = "move" | "nw" | "ne" | "se" | "sw";

export const FULL_CROP: ScanCrop = { x: 0, y: 0, width: 1, height: 1 };
export const MIN_CROP_SIZE = 0.05;
/** Longest side used when rendering a scan into the exported PDF. */
export const MAX_SCAN_SIDE = 3000;
/** Longest side used for the large stage preview. */
export const PREVIEW_SCAN_SIDE = 1600;
/** Longest side used for page-strip thumbnails. */
export const THUMB_SCAN_SIDE = 200;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function normalizeRotation(rotation: number): 0 | 90 | 180 | 270 {
  const normalized = (((Math.round(rotation / 90) * 90) % 360) + 360) % 360;
  return normalized === 90 || normalized === 180 || normalized === 270
    ? normalized
    : 0;
}

export function rotatedSize(
  width: number,
  height: number,
  rotation: number,
): { width: number; height: number } {
  const safeWidth = Math.max(1, width);
  const safeHeight = Math.max(1, height);
  return normalizeRotation(rotation) % 180 === 0
    ? { width: safeWidth, height: safeHeight }
    : { width: safeHeight, height: safeWidth };
}

export function normalizeCrop(crop: ScanCrop): ScanCrop {
  const width = clamp(crop.width, MIN_CROP_SIZE, 1);
  const height = clamp(crop.height, MIN_CROP_SIZE, 1);
  return {
    x: clamp(crop.x, 0, 1 - width),
    y: clamp(crop.y, 0, 1 - height),
    width,
    height,
  };
}

function rotateCropOnce(crop: ScanCrop): ScanCrop {
  return normalizeCrop({
    x: 1 - (crop.y + crop.height),
    y: crop.x,
    width: crop.height,
    height: crop.width,
  });
}

/** Rotates a normalized crop rect clockwise by `delta` degrees. */
export function rotateCrop(crop: ScanCrop, delta: number): ScanCrop {
  const steps = ((Math.round(delta / 90) % 4) + 4) % 4;
  let result = normalizeCrop(crop);
  for (let step = 0; step < steps; step += 1) {
    result = rotateCropOnce(result);
  }
  return result;
}

/** Moves or resizes a normalized crop rect, keeping it inside the image. */
export function adjustCrop(
  crop: ScanCrop,
  handle: CropHandle,
  dx: number,
  dy: number,
  min = MIN_CROP_SIZE,
): ScanCrop {
  let { x, y, width, height } = normalizeCrop(crop);

  if (handle === "move") {
    return {
      x: clamp(x + dx, 0, 1 - width),
      y: clamp(y + dy, 0, 1 - height),
      width,
      height,
    };
  }

  if (handle === "nw" || handle === "sw") {
    const right = x + width;
    x = clamp(x + dx, 0, right - Math.min(min, right));
    width = right - x;
  }
  if (handle === "ne" || handle === "se") {
    width = clamp(width + dx, Math.min(min, 1 - x), 1 - x);
  }
  if (handle === "nw" || handle === "ne") {
    const bottom = y + height;
    y = clamp(y + dy, 0, bottom - Math.min(min, bottom));
    height = bottom - y;
  }
  if (handle === "sw" || handle === "se") {
    height = clamp(height + dy, Math.min(min, 1 - y), 1 - y);
  }

  return { x, y, width, height };
}

export function cropPixelRect(
  crop: ScanCrop,
  width: number,
  height: number,
): { x: number; y: number; width: number; height: number } {
  const safeWidth = Math.max(1, Math.round(width));
  const safeHeight = Math.max(1, Math.round(height));
  const normalized = normalizeCrop(crop);
  const x = Math.min(
    safeWidth - 1,
    Math.round(normalized.x * safeWidth),
  );
  const y = Math.min(
    safeHeight - 1,
    Math.round(normalized.y * safeHeight),
  );
  return {
    x,
    y,
    width: Math.max(
      1,
      Math.min(safeWidth - x, Math.round(normalized.width * safeWidth)),
    ),
    height: Math.max(
      1,
      Math.min(safeHeight - y, Math.round(normalized.height * safeHeight)),
    ),
  };
}

/** Scales a size down to `maxSide`, never up. */
export function fitSize(
  width: number,
  height: number,
  maxSide: number,
): { width: number; height: number } {
  const safeWidth = Math.max(1, width);
  const safeHeight = Math.max(1, height);
  const scale = Math.min(1, Math.max(1, maxSide) / Math.max(safeWidth, safeHeight));
  return {
    width: Math.max(1, Math.round(safeWidth * scale)),
    height: Math.max(1, Math.round(safeHeight * scale)),
  };
}

function clampByte(value: number): number {
  return value < 0 ? 0 : value > 255 ? 255 : Math.round(value);
}

/**
 * Applies a scan cleanup filter to RGBA pixels in place. Kept canvas-free so it
 * can be unit tested and reused by both previews and exports.
 */
export function applyScanFilter(
  data: Uint8ClampedArray,
  filter: ScanFilter,
): void {
  if (filter === "original") return;

  for (let offset = 0; offset < data.length; offset += 4) {
    const red = data[offset] ?? 0;
    const green = data[offset + 1] ?? 0;
    const blue = data[offset + 2] ?? 0;

    if (filter === "enhance") {
      data[offset] = clampByte((red - 128) * 1.18 + 136);
      data[offset + 1] = clampByte((green - 128) * 1.18 + 136);
      data[offset + 2] = clampByte((blue - 128) * 1.18 + 136);
      continue;
    }

    const luminance = 0.299 * red + 0.587 * green + 0.114 * blue;
    if (filter === "grayscale") {
      const value = clampByte(luminance);
      data[offset] = value;
      data[offset + 1] = value;
      data[offset + 2] = value;
      continue;
    }

    // Document: crush shadows and lift paper toward white for legible scans.
    const value = clampByte((luminance - 50) * 2.2);
    data[offset] = value;
    data[offset + 1] = value;
    data[offset + 2] = value;
  }
}

function createCanvas(width: number, height: number): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(width));
  canvas.height = Math.max(1, Math.round(height));
  return canvas;
}

function drawRotated(
  bitmap: ImageBitmap,
  rotation: 0 | 90 | 180 | 270,
  maxSide: number,
): HTMLCanvasElement {
  const rotated = rotatedSize(bitmap.width, bitmap.height, rotation);
  const size = fitSize(rotated.width, rotated.height, maxSide);
  const scale = size.width / rotated.width;
  const canvas = createCanvas(size.width, size.height);
  const context = canvas.getContext("2d");
  if (!context) {
    throw new Error("Canvas is not available in this browser.");
  }

  context.imageSmoothingQuality = "high";
  context.save();
  if (rotation === 90) {
    context.translate(canvas.width, 0);
    context.rotate(Math.PI / 2);
  } else if (rotation === 180) {
    context.translate(canvas.width, canvas.height);
    context.rotate(Math.PI);
  } else if (rotation === 270) {
    context.translate(0, canvas.height);
    context.rotate((3 * Math.PI) / 2);
  }
  context.drawImage(
    bitmap,
    0,
    0,
    bitmap.width * scale,
    bitmap.height * scale,
  );
  context.restore();
  return canvas;
}

function cropCanvas(
  source: HTMLCanvasElement,
  rect: { x: number; y: number; width: number; height: number },
): HTMLCanvasElement {
  const canvas = createCanvas(rect.width, rect.height);
  const context = canvas.getContext("2d");
  if (!context) {
    throw new Error("Canvas is not available in this browser.");
  }
  context.drawImage(
    source,
    rect.x,
    rect.y,
    rect.width,
    rect.height,
    0,
    0,
    rect.width,
    rect.height,
  );
  return canvas;
}

function applyFilterToCanvas(
  canvas: HTMLCanvasElement,
  filter: ScanFilter,
): void {
  if (filter === "original") return;
  const context = canvas.getContext("2d");
  if (!context) return;
  const image = context.getImageData(0, 0, canvas.width, canvas.height);
  applyScanFilter(image.data, filter);
  context.putImageData(image, 0, 0);
}

export interface ScanRenderOptions {
  maxSide?: number;
  /** Set to false to render the full rotated image (used by the crop stage). */
  applyCrop?: boolean;
}

/** Decodes the photo, rotates it, crops it, and applies the cleanup filter. */
export async function renderScanPageToCanvas(
  source: ScanSource,
  options: ScanRenderOptions = {},
): Promise<HTMLCanvasElement> {
  const bitmap = await createImageBitmap(source.file, {
    imageOrientation: "from-image",
  });
  try {
    const full = drawRotated(
      bitmap,
      normalizeRotation(source.rotation),
      options.maxSide ?? MAX_SCAN_SIDE,
    );
    const output =
      options.applyCrop === false
        ? full
        : cropCanvas(full, cropPixelRect(source.crop, full.width, full.height));
    applyFilterToCanvas(output, source.filter);
    return output;
  } finally {
    bitmap.close();
  }
}

export async function renderScanPageToDataUrl(
  source: ScanSource,
  options: ScanRenderOptions & { quality?: number } = {},
): Promise<string> {
  const canvas = await renderScanPageToCanvas(source, options);
  return canvas.toDataURL("image/jpeg", options.quality ?? 0.82);
}

function canvasToBlob(
  canvas: HTMLCanvasElement,
  type: string,
  quality?: number,
): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) resolve(blob);
        else reject(new Error("Could not encode the scanned page."));
      },
      type,
      quality,
    );
  });
}

export interface RenderedScan {
  bytes: ArrayBuffer;
  width: number;
  height: number;
}

/** Renders one scan page to a JPEG payload for the PDF worker. */
export async function renderScanPageToBlob(
  source: ScanSource,
  options: { maxSide?: number; quality?: number } = {},
): Promise<RenderedScan> {
  const canvas = await renderScanPageToCanvas(source, {
    maxSide: options.maxSide ?? MAX_SCAN_SIDE,
    applyCrop: true,
  });
  const blob = await canvasToBlob(canvas, "image/jpeg", options.quality ?? 0.92);
  return {
    bytes: await blob.arrayBuffer(),
    width: canvas.width,
    height: canvas.height,
  };
}

/** Reads an image's natural pixel size without keeping the decoded bitmap. */
export async function readImageSize(
  file: File,
): Promise<{ width: number; height: number }> {
  const bitmap = await createImageBitmap(file, {
    imageOrientation: "from-image",
  });
  try {
    return { width: bitmap.width, height: bitmap.height };
  } finally {
    bitmap.close();
  }
}
