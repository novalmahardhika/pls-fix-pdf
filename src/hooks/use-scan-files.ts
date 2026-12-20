"use client";

import { useCallback } from "react";
import { toast } from "sonner";

import { toAppError } from "@/lib/errors";
import { assertImageFile } from "@/lib/files";
import { readImageSize } from "@/lib/scan/scan-image";
import { useScanStore, type ScanPageInput } from "@/lib/stores/scan-store";

/** Validates photos, reads their size, and appends them to the scan session. */
export function useScanFiles() {
  const addFiles = useCallback(async (files: File[]): Promise<number> => {
    const items: ScanPageInput[] = [];
    for (const file of files) {
      try {
        assertImageFile(file);
        const size = await readImageSize(file);
        items.push({ file, width: size.width, height: size.height });
      } catch (error) {
        toast.error(`${file.name}: ${toAppError(error).message}`);
      }
    }
    if (items.length === 0) return 0;
    return useScanStore.getState().addPages(items);
  }, []);

  return { addFiles };
}
