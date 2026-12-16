"use client";

import { useEffect, useState } from "react";

import { getPageSize } from "@/lib/pdf/pdfjs";
import type { WorkspacePage } from "@/lib/pdf/types";
import { useDocumentsStore } from "@/lib/stores/documents-store";

interface SizeState {
  key: string;
  width: number;
  height: number;
}

export function usePageSize(
  page: WorkspacePage | undefined,
): { width: number; height: number } | null {
  const source = useDocumentsStore((state) =>
    page
      ? state.sources.find((item) => item.id === page.sourceId)
      : undefined,
  );
  const sourceIndex = page?.sourceIndex;
  const rotation = page?.rotation;
  const key =
    page && source && sourceIndex !== undefined && rotation !== undefined
      ? `${page.id}:${source.id}:${sourceIndex}:${rotation}`
      : "";
  const [state, setState] = useState<SizeState | null>(null);

  useEffect(() => {
    if (!source || sourceIndex === undefined || rotation === undefined) {
      return;
    }
    let active = true;

    getPageSize(source.id, source.bytes, sourceIndex, rotation)
      .then((size) => {
        if (active) {
          setState({ key, width: size.width, height: size.height });
        }
      })
      .catch(() => {
        if (active) setState(null);
      });

    return () => {
      active = false;
    };
  }, [key, rotation, source, sourceIndex]);

  if (!state || state.key !== key) return null;
  if (!(state.width > 0) || !(state.height > 0)) return null;
  return { width: state.width, height: state.height };
}
