import { zipSync } from "fflate";

import { uniqueFileName } from "./format";

export function downloadBlob(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = fileName;
  anchor.rel = "noopener";
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export function downloadBytes(
  bytes: ArrayBuffer | Uint8Array,
  fileName: string,
  mime = "application/pdf",
): void {
  const copy =
    bytes instanceof Uint8Array
      ? new Uint8Array(bytes)
      : new Uint8Array(bytes);
  downloadBlob(new Blob([copy], { type: mime }), fileName);
}

export interface ZipEntry {
  fileName: string;
  bytes: ArrayBuffer | Uint8Array;
}

export function downloadZip(entries: ZipEntry[], zipName: string): void {
  const files: Record<string, Uint8Array> = {};
  const used = new Set<string>();
  for (const entry of entries) {
    const name = uniqueFileName(entry.fileName, used);
    files[name] =
      entry.bytes instanceof Uint8Array
        ? entry.bytes
        : new Uint8Array(entry.bytes);
  }
  const zipped = zipSync(files, { level: 6 });
  downloadBytes(zipped, zipName, "application/zip");
}
