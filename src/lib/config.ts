const configuredMaxMb = Number(process.env.NEXT_PUBLIC_MAX_PDF_MB ?? 100);

export const APP_NAME = "Pls Fix PDF";
export const APP_DESCRIPTION =
  "Merge, organize, compress, convert, scan, watermark, and fill PDFs without uploading them.";

export const MAX_PDF_MB =
  Number.isFinite(configuredMaxMb) && configuredMaxMb > 0 ? configuredMaxMb : 100;
export const MAX_PDF_BYTES = MAX_PDF_MB * 1024 * 1024;
export const WARN_PDF_BYTES = 40 * 1024 * 1024;
export const MAX_PAGE_COUNT = 5000;
export const MAX_IMAGE_BYTES = 25 * 1024 * 1024;
export const MAX_WORD_BYTES = 50 * 1024 * 1024;
export const MAX_PPTX_BYTES = 50 * 1024 * 1024;

export const THUMBNAIL_WIDTH = 240;
export const PREVIEW_WIDTH = 1100;
export const PREVIEW_QUALITY = 0.85;

export const STORAGE_LIMIT_BYTES = 96 * 1024;
export const ACTIVITY_LIMIT = 20;

export const PDFJS_BASE = "/pdfjs";

export const PAGE_SIZES = {
  a4: { width: 595.28, height: 841.89 },
  letter: { width: 612, height: 792 },
} as const;

export const DEFAULT_EXPORT_NAME = "pls-fix-pdf";
