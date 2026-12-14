import { MAX_IMAGE_BYTES, MAX_PDF_BYTES, MAX_PDF_MB } from "./config";

export type FileErrorCode =
  | "type"
  | "size"
  | "empty"
  | "corrupt"
  | "encrypted"
  | "pages";

export class FileValidationError extends Error {
  readonly code: FileErrorCode;

  constructor(code: FileErrorCode, message: string) {
    super(message);
    this.name = "FileValidationError";
    this.code = code;
  }
}

export function hasPdfSignature(bytes: Uint8Array): boolean {
  const header = new TextDecoder("latin1").decode(bytes.subarray(0, 1024));
  return header.includes("%PDF-");
}

export function assertPdfFile(file: File): void {
  const looksLikePdf =
    file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf");
  if (!looksLikePdf) {
    throw new FileValidationError("type", "That file is not a PDF.");
  }
  if (file.size === 0) {
    throw new FileValidationError("empty", "That PDF is empty.");
  }
  if (file.size > MAX_PDF_BYTES) {
    throw new FileValidationError(
      "size",
      `That PDF is larger than the ${MAX_PDF_MB} MB limit.`,
    );
  }
}

export async function readPdfFile(file: File): Promise<Uint8Array> {
  assertPdfFile(file);
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (!hasPdfSignature(bytes)) {
    throw new FileValidationError(
      "corrupt",
      "That file is not a valid PDF (missing %PDF header).",
    );
  }
  return bytes;
}

const IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);

export function isSupportedImage(file: File): boolean {
  return IMAGE_TYPES.has(file.type);
}

export function assertImageFile(file: File): void {
  if (!isSupportedImage(file)) {
    throw new FileValidationError(
      "type",
      "Use a JPG, PNG, or WebP image.",
    );
  }
  if (file.size === 0) {
    throw new FileValidationError("empty", "That image is empty.");
  }
  if (file.size > MAX_IMAGE_BYTES) {
    throw new FileValidationError("size", "That image is larger than 25 MB.");
  }
}

export function dataUrlToBytes(dataUrl: string): Uint8Array {
  const base64 = dataUrl.split(",")[1] ?? "";
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return bytes;
}
