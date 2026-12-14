"use client";

import { useMemo, useState } from "react";

import { sanitizeFileName } from "@/lib/format";
import { defaultBaseName } from "@/lib/pdf/actions";
import { useDocumentsStore } from "@/lib/stores/documents-store";

export function useBaseName(fallback = "pls-fix-pdf") {
  const sources = useDocumentsStore((state) => state.sources);
  const defaultName = useMemo(
    () =>
      sources.length > 0
        ? sanitizeFileName(defaultBaseName(sources))
        : fallback,
    [sources, fallback],
  );
  const [override, setOverride] = useState<string | null>(null);
  const name = override ?? defaultName;

  return [name, setOverride] as const;
}
