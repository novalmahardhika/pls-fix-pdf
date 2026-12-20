"use client";

import { useEffect, useState } from "react";

import {
  FULL_CROP,
  renderScanPageToDataUrl,
  type ScanCrop,
  type ScanFilter,
} from "@/lib/scan/scan-image";

interface ScanPreviewSource {
  file: File;
  rotation: number;
  filter: ScanFilter;
  crop: ScanCrop;
}

function cropStamp(crop: ScanCrop): string {
  return [
    crop.x.toFixed(4),
    crop.y.toFixed(4),
    crop.width.toFixed(4),
    crop.height.toFixed(4),
  ].join(",");
}

/**
 * Renders a rotated/cropped/filtered scan preview as a data URL. The previous
 * preview stays visible until the replacement finishes encoding.
 */
export function useScanPreview(
  source: ScanPreviewSource | null,
  maxSide: number,
): string | null {
  const file = source?.file ?? null;
  const rotation = source?.rotation ?? 0;
  const filter = source?.filter ?? "original";
  const crop = source?.crop ?? FULL_CROP;
  const stamp = file
    ? `${file.name}:${file.size}:${file.lastModified}:${rotation}:${filter}:${cropStamp(crop)}:${maxSide}`
    : "";
  const [preview, setPreview] = useState<{
    file: File;
    stamp: string;
    url: string;
  } | null>(null);

  useEffect(() => {
    if (!file) return;
    let active = true;
    const timer = window.setTimeout(() => {
      void renderScanPageToDataUrl(
        { file, rotation, crop, filter },
        { maxSide, applyCrop: true },
      )
        .then((url) => {
          if (active) setPreview({ file, stamp, url });
        })
        .catch(() => {
          if (active) setPreview(null);
        });
    }, 60);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [file, rotation, filter, crop, maxSide, stamp]);

  return preview && preview.file === file && preview.stamp === stamp
    ? preview.url
    : null;
}
