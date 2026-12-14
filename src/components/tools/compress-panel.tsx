"use client";

import { Minimize2Icon } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  InlineNote,
  PanelSection,
  RangeField,
  Segmented,
  ToggleField,
} from "@/components/app/controls";
import { BaseNameField, PageCountHint } from "./shared";
import { useBaseName } from "@/hooks/use-base-name";
import { useMemo, useState } from "react";
import { formatBytes, pluralize } from "@/lib/format";
import { optimizePdf } from "@/lib/pdf/actions";
import { useDocumentsStore } from "@/lib/stores/documents-store";
import { usePreferencesStore } from "@/lib/stores/preferences-store";
import { useProcessingStore } from "@/lib/stores/processing-store";

export function CompressPanel({ close }: { close?: () => void }) {
  const pages = useDocumentsStore((state) => state.pages);
  const sources = useDocumentsStore((state) => state.sources);
  const processing = useProcessingStore((state) => state.active);
  const dpi = usePreferencesStore((state) => state.dpi);
  const setDpi = usePreferencesStore((state) => state.setDpi);
  const quality = usePreferencesStore((state) => state.jpegQuality);
  const setQuality = usePreferencesStore((state) => state.setJpegQuality);
  const [mode, setMode] = useState<"optimize" | "rasterize">("optimize");
  const [keepIfLarger, setKeepIfLarger] = useState(true);
  const [baseName, setBaseName] = useBaseName();

  const originalSize = useMemo(
    () => sources.reduce((total, source) => total + source.size, 0),
    [sources],
  );

  return (
    <div className="flex flex-col gap-6">
      <PanelSection title="Compression mode">
        <Segmented
          label="Compression mode"
          value={mode}
          onChange={setMode}
          options={[
            { value: "optimize", label: "Optimize" },
            { value: "rasterize", label: "Rasterize" },
          ]}
        />
        {mode === "optimize" ? (
          <InlineNote>
            Rebuilds the file, strips hidden metadata, and enables object
            streams. Text, links, and form fields stay intact. Savings vary by
            document.
          </InlineNote>
        ) : (
          <InlineNote tone="warning">
            Renders every page to a JPEG image and rebuilds the PDF. Strong
            savings on scanned or image-heavy files, but text stops being
            selectable and links are lost.
          </InlineNote>
        )}
      </PanelSection>

      {mode === "optimize" ? (
        <PanelSection title="Safety">
          <ToggleField
            label="Keep the original if it is smaller"
            description="If rebuilding does not save space, export your original bytes unchanged instead."
            checked={keepIfLarger}
            onCheckedChange={setKeepIfLarger}
          />
        </PanelSection>
      ) : (
        <PanelSection title="Raster settings">
          <RangeField
            label="Resolution"
            value={dpi}
            min={72}
            max={300}
            step={6}
            format={(value) => `${value} DPI`}
            onValueChange={setDpi}
          />
          <RangeField
            label="JPEG quality"
            value={quality}
            min={0.4}
            max={1}
            step={0.02}
            format={(value) => `${Math.round(value * 100)}%`}
            onValueChange={setQuality}
          />
          <PageCountHint>
            Lower DPI and quality shrink files more, at the cost of clarity.
            150 DPI is a good screen/document balance.
          </PageCountHint>
        </PanelSection>
      )}

      <PanelSection title="Output">
        <div className="flex items-center justify-between rounded-lg border bg-muted/30 px-3 py-2 text-xs">
          <span className="text-muted-foreground">Current size</span>
          <span className="font-mono font-medium tabular-nums">
            {formatBytes(originalSize)}
          </span>
        </div>
        <PageCountHint>
          {pluralize(pages.length, "page")} will be written to a new PDF. Your
          originals are never modified.
        </PageCountHint>
        <BaseNameField value={baseName} onChange={setBaseName} />
        <Button
          className="w-full"
          disabled={pages.length === 0 || processing}
          onClick={() => {
            close?.();
            void optimizePdf({
              mode,
              dpi,
              quality,
              keepIfLarger,
              baseName: baseName.trim() || undefined,
            });
          }}
        >
          <Minimize2Icon aria-hidden="true" />
          {mode === "optimize" ? "Optimize PDF" : "Compress PDF"}
        </Button>
      </PanelSection>
    </div>
  );
}
