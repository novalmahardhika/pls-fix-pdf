"use client";

import { BackgroundPanel } from "@/components/tools/background-panel";
import { CompressPanel } from "@/components/tools/compress-panel";
import { ConvertPanel } from "@/components/tools/convert-panel";
import { EditPanel } from "@/components/tools/edit-panel";
import { FillSignPanel } from "@/components/tools/fill-sign-panel";
import { MergePanel } from "@/components/tools/merge-panel";
import { OrganizePanel } from "@/components/tools/organize-panel";
import { PageNumbersPanel } from "@/components/tools/page-numbers-panel";
import { ScanPanel } from "@/components/tools/scan-panel";
import { SplitPanel } from "@/components/tools/split-panel";
import { WatermarkPanel } from "@/components/tools/watermark-panel";
import { useEditorStore } from "@/lib/stores/editor-store";

export function ToolPanel({ close }: { close?: () => void }) {
  const activeTool = useEditorStore((state) => state.activeTool);

  switch (activeTool) {
    case "organize":
      return <OrganizePanel close={close} />;
    case "merge":
      return <MergePanel close={close} />;
    case "split":
      return <SplitPanel close={close} />;
    case "compress":
      return <CompressPanel close={close} />;
    case "convert":
      return <ConvertPanel close={close} />;
    case "watermark":
      return <WatermarkPanel close={close} />;
    case "page-numbers":
      return <PageNumbersPanel close={close} />;
    case "edit":
      return <EditPanel close={close} />;
    case "fill-sign":
      return <FillSignPanel close={close} />;
    case "background":
      return <BackgroundPanel close={close} />;
    case "scan":
      return <ScanPanel close={close} />;
    default:
      return null;
  }
}
