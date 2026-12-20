"use client";

import { useEffect, useRef } from "react";

import { BackgroundStage } from "@/components/app/background-stage";
import { EditStage } from "@/components/app/edit-stage";
import { InspectorAside, InspectorSheet } from "@/components/app/inspector";
import { PageGrid } from "@/components/app/page-grid";
import { ProcessingOverlay } from "@/components/app/processing-overlay";
import { ScanStage } from "@/components/app/scan-stage";
import { SigningStage } from "@/components/app/signing-stage";
import { ToolRail } from "@/components/app/tool-rail";
import { TopBar } from "@/components/app/top-bar";
import { useWorkspaceShortcuts } from "@/hooks/use-shortcuts";
import { destroyPdfDocument } from "@/lib/pdf/pdfjs";
import { useDocumentsStore } from "@/lib/stores/documents-store";
import { useEditorStore } from "@/lib/stores/editor-store";

function useSourceCleanup() {
  const sources = useDocumentsStore((state) => state.sources);
  const previous = useRef<Set<string>>(new Set());

  useEffect(() => {
    const current = new Set(sources.map((source) => source.id));
    for (const id of previous.current) {
      if (!current.has(id)) destroyPdfDocument(id);
    }
    previous.current = current;
  }, [sources]);
}

export function Workspace() {
  useWorkspaceShortcuts();
  useSourceCleanup();
  const activeTool = useEditorStore((state) => state.activeTool);
  const fillSignTab = useEditorStore((state) => state.fillSignTab);
  const pageCount = useDocumentsStore((state) => state.pages.length);

  const showSigningStage =
    activeTool === "fill-sign" && fillSignTab === "sign" && pageCount > 0;

  return (
    <div className="flex h-dvh flex-col overflow-hidden animate-in fade-in-0 duration-200">
      <TopBar />
      <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
        <ToolRail />
        {activeTool === "background" ? (
          <BackgroundStage />
        ) : activeTool === "edit" ? (
          <EditStage />
        ) : activeTool === "scan" ? (
          <ScanStage />
        ) : showSigningStage ? (
          <SigningStage />
        ) : (
          <PageGrid />
        )}
        <InspectorAside />
      </div>
      <InspectorSheet />
      <ProcessingOverlay />
    </div>
  );
}
