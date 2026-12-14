"use client";

import { useEffect, useState } from "react";

import { THUMBNAIL_WIDTH } from "@/lib/config";
import { getPagePreviewUrl } from "@/lib/pdf/pdfjs";
import { useDocumentsStore } from "@/lib/stores/documents-store";

interface PreviewState {
  key: string;
  url: string | null;
  error: boolean;
}

export function usePagePreview(
  sourceId: string,
  pageIndex: number,
  rotation: number,
  width = THUMBNAIL_WIDTH * 2,
): { url: string | null; error: boolean } {
  const source = useDocumentsStore((state) =>
    state.sources.find((item) => item.id === sourceId),
  );
  const key = `${sourceId}:${pageIndex}:${rotation}:${width}`;
  const [state, setState] = useState<PreviewState>({
    key,
    url: null,
    error: false,
  });

  useEffect(() => {
    if (!source) return;
    let active = true;

    getPagePreviewUrl(source.id, source.bytes, pageIndex, rotation, width)
      .then((url) => {
        if (active) setState({ key, url, error: false });
      })
      .catch(() => {
        if (active) setState({ key, url: null, error: true });
      });

    return () => {
      active = false;
    };
  }, [source, key, pageIndex, rotation, width]);

  if (state.key !== key) return { url: null, error: false };
  return { url: state.url, error: state.error };
}
