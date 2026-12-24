"use client";

import { Landing } from "@/components/app/landing";
import { Workspace } from "@/components/app/workspace";
import { useDocumentsStore } from "@/lib/stores/documents-store";
import { useIntakeStore } from "@/lib/stores/intake-store";
import { useScanStore } from "@/lib/stores/scan-store";

export function PdfApp() {
  const hasSources = useDocumentsStore((state) => state.sources.length > 0);
  const hasImages = useIntakeStore((state) => state.files.length > 0);
  const hasWordFiles = useIntakeStore((state) => state.wordFiles.length > 0);
  const hasPptxFiles = useIntakeStore((state) => state.pptxFiles.length > 0);
  const scanOpen = useScanStore((state) => state.sessionOpen);
  const scanPages = useScanStore((state) => state.pages.length);

  return hasSources ||
    hasImages ||
    hasWordFiles ||
    hasPptxFiles ||
    scanOpen ||
    scanPages > 0 ? (
    <Workspace />
  ) : (
    <Landing />
  );
}
