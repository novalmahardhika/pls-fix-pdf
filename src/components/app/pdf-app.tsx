"use client";

import { Landing } from "@/components/app/landing";
import { Workspace } from "@/components/app/workspace";
import { useDocumentsStore } from "@/lib/stores/documents-store";
import { useIntakeStore } from "@/lib/stores/intake-store";

export function PdfApp() {
  const hasSources = useDocumentsStore((state) => state.sources.length > 0);
  const hasImages = useIntakeStore((state) => state.files.length > 0);
  const hasWordFiles = useIntakeStore((state) => state.wordFiles.length > 0);

  return hasSources || hasImages || hasWordFiles ? <Workspace /> : <Landing />;
}
