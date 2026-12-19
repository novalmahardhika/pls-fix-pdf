"use client";

import { FileValidationError, assertImageFile } from "./files";

export interface PixelBuffer {
  data: Uint8ClampedArray;
  width: number;
  height: number;
}

export interface SignatureImageResult {
  dataUrl: string;
  width: number;
  height: number;
}

export interface CapturedSignature extends SignatureImageResult {
  /** Suggested asset name; uploaded files provide their own. */
  name?: string;
}

export interface PrepareSignatureImageOptions {
  removeWhiteBackground: boolean;
}

/** Longest side kept for an uploaded signature image, in pixels. */
export const MAX_SIGNATURE_IMAGE_SIDE = 1600;

/** Pixels at or above this luminance are treated as background paper. */
const WHITE_THRESHOLD = 242;
/** Soft ramp below the threshold so ink edges stay anti-aliased. */
const WHITE_RAMP = 26;
/** Alpha at or below this value counts as empty when trimming borders. */
const ALPHA_CUTOFF = 8;

function alphaAt(data: Uint8ClampedArray, offset: number): number {
  return data[offset + 3] ?? 0;
}

export function hasTransparentPixel(image: PixelBuffer): boolean {
  for (let offset = 3; offset < image.data.length; offset += 4) {
    if ((image.data[offset] ?? 255) < 255) return true;
  }
  return false;
}

/**
 * Turns near-white pixels transparent so a photographed or scanned signature
 * drops its paper background. Returns a new buffer, leaving the input intact.
 */
export function removeWhiteBackground(
  image: PixelBuffer,
  threshold = WHITE_THRESHOLD,
): PixelBuffer {
  const data = new Uint8ClampedArray(image.data);
  const rampStart = threshold - WHITE_RAMP;

  for (let offset = 0; offset < data.length; offset += 4) {
    const alpha = alphaAt(data, offset);
    if (alpha === 0) continue;

    const red = data[offset] ?? 0;
    const green = data[offset + 1] ?? 0;
    const blue = data[offset + 2] ?? 0;
    const luminance = 0.299 * red + 0.587 * green + 0.114 * blue;
    const delta = luminance - rampStart;
    if (delta <= 0) continue;

    const nextAlpha = Math.round(
      alpha * Math.min(1, Math.max(0, 1 - delta / WHITE_RAMP)),
    );
    if (nextAlpha === 0) {
      data[offset] = 0;
      data[offset + 1] = 0;
      data[offset + 2] = 0;
    }
    data[offset + 3] = nextAlpha;
  }

  return { data, width: image.width, height: image.height };
}

/**
 * Crops fully transparent borders. Returns null when nothing opaque remains.
 */
export function trimTransparentBounds(
  image: PixelBuffer,
  alphaCutoff = ALPHA_CUTOFF,
): PixelBuffer | null {
  const { data, width, height } = image;
  let top = height;
  let bottom = -1;
  let left = width;
  let right = -1;

  for (let y = 0; y < height; y += 1) {
    const row = y * width * 4;
    for (let x = 0; x < width; x += 1) {
      if (alphaAt(data, row + x * 4) <= alphaCutoff) continue;
      if (y < top) top = y;
      if (y > bottom) bottom = y;
      if (x < left) left = x;
      if (x > right) right = x;
    }
  }

  if (bottom < top || right < left) return null;

  const outWidth = right - left + 1;
  const outHeight = bottom - top + 1;
  if (outWidth === width && outHeight === height) {
    return image;
  }

  const out = new Uint8ClampedArray(outWidth * outHeight * 4);
  for (let y = 0; y < outHeight; y += 1) {
    const sourceStart = ((top + y) * width + left) * 4;
    out.set(
      data.subarray(sourceStart, sourceStart + outWidth * 4),
      y * outWidth * 4,
    );
  }
  return { data: out, width: outWidth, height: outHeight };
}

export function prepareSignatureImage(
  image: PixelBuffer,
  options: PrepareSignatureImageOptions,
): PixelBuffer | null {
  const working = options.removeWhiteBackground
    ? removeWhiteBackground(image)
    : image;
  return trimTransparentBounds(working);
}

function encodeSignatureImage(image: PixelBuffer): SignatureImageResult {
  const canvas = document.createElement("canvas");
  canvas.width = image.width;
  canvas.height = image.height;
  const context = canvas.getContext("2d");
  if (!context) {
    throw new FileValidationError(
      "corrupt",
      "Canvas is not available in this browser.",
    );
  }
  context.putImageData(
    new ImageData(new Uint8ClampedArray(image.data), image.width, image.height),
    0,
    0,
  );
  return {
    dataUrl: canvas.toDataURL("image/png"),
    width: image.width,
    height: image.height,
  };
}

/**
 * Decodes an uploaded image file into raw pixels, scaled down to
 * MAX_SIGNATURE_IMAGE_SIDE. Keep alpha so both transparent PNGs and opaque
 * photos can be handled by prepareSignatureImage.
 */
export async function decodeSignatureImage(file: File): Promise<PixelBuffer> {
  assertImageFile(file);

  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch {
    throw new FileValidationError(
      "corrupt",
      "That image could not be decoded. Try a PNG, JPG, or WebP file.",
    );
  }

  try {
    const scale = Math.min(
      1,
      MAX_SIGNATURE_IMAGE_SIDE / Math.max(bitmap.width, bitmap.height),
    );
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));

    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d");
    if (!context) {
      throw new FileValidationError(
        "corrupt",
        "Canvas is not available in this browser.",
      );
    }
    context.imageSmoothingQuality = "high";
    context.drawImage(bitmap, 0, 0, width, height);

    const pixels = context.getImageData(0, 0, width, height);
    return { data: pixels.data, width, height };
  } finally {
    bitmap.close();
  }
}

/** Encodes prepared pixels as a PNG data URL for the signature pipeline. */
export function renderSignatureImage(
  image: PixelBuffer,
): SignatureImageResult {
  return encodeSignatureImage(image);
}
