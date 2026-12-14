"use client";

import { useMemo, useState } from "react";
import { HashIcon } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  AnchorPicker,
  ColorField,
  FieldLabel,
  InlineNote,
  PanelSection,
  RangeField,
  ToggleField,
} from "@/components/app/controls";
import { BaseNameField } from "./shared";
import { useBaseName } from "@/hooks/use-base-name";
import type { PageAnchor } from "@/lib/pdf/anchors";
import { pageNumbersPdf } from "@/lib/pdf/actions";
import { parsePageSelection } from "@/lib/pdf/ranges";
import { useDocumentsStore } from "@/lib/stores/documents-store";
import { usePreferencesStore } from "@/lib/stores/preferences-store";
import { useProcessingStore } from "@/lib/stores/processing-store";

const FORMAT_PRESETS = ["{n}", "{n} / {total}", "Page {n} of {total}"] as const;

export function PageNumbersPanel({ close }: { close?: () => void }) {
  const pages = useDocumentsStore((state) => state.pages);
  const processing = useProcessingStore((state) => state.active);
  const savedColor = usePreferencesStore((state) => state.pageNumberColor);
  const setSavedColor = usePreferencesStore(
    (state) => state.setPageNumberColor,
  );
  const [baseName, setBaseName] = useBaseName();
  const [format, setFormat] = useState("{n}");
  const [startAt, setStartAt] = useState(1);
  const [anchor, setAnchor] = useState<PageAnchor>("bottom-center");
  const [margin, setMargin] = useState(36);
  const [fontSize, setFontSize] = useState(11);
  const [skipFirst, setSkipFirst] = useState(false);
  const [range, setRange] = useState("");

  const selection = useMemo(() => {
    try {
      return {
        pages: parsePageSelection(range, pages.length),
        error: "",
      };
    } catch (error) {
      return {
        pages: [] as number[],
        error: error instanceof Error ? error.message : "Invalid page range.",
      };
    }
  }, [range, pages.length]);

  const baseTargets =
    selection.pages.length > 0 ? selection.pages.length : pages.length;
  const targetCount = Math.max(0, baseTargets - (skipFirst ? 1 : 0));

  return (
    <div className="flex flex-col gap-6">
      <PanelSection title="Format">
        <div className="flex flex-col gap-1.5">
          <FieldLabel htmlFor="number-format">Label pattern</FieldLabel>
          <Input
            id="number-format"
            value={format}
            onChange={(event) => setFormat(event.target.value)}
            placeholder="{n} of {total}"
            className="h-8 font-mono text-xs"
            maxLength={60}
            spellCheck={false}
          />
          <p className="text-[11px] text-muted-foreground">
            Use <code className="rounded bg-muted px-1">{"{n}"}</code> for the
            page number and <code className="rounded bg-muted px-1">{"{total}"}</code>{" "}
            for the document total.
          </p>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {FORMAT_PRESETS.map((preset) => (
            <Button
              key={preset}
              variant="outline"
              size="xs"
              onClick={() => setFormat(preset)}
              className={format === preset ? "border-brand/40 bg-brand-muted" : ""}
            >
              {preset}
            </Button>
          ))}
        </div>
        <div className="flex flex-col gap-1.5">
          <FieldLabel htmlFor="number-start">Start numbering at</FieldLabel>
          <Input
            id="number-start"
            type="number"
            min={1}
            max={9999}
            value={startAt}
            onChange={(event) => {
              const next = Number(event.target.value);
              setStartAt(Number.isFinite(next) ? Math.max(1, next) : 1);
            }}
            className="h-8 w-24 tabular-nums"
          />
        </div>
      </PanelSection>

      <PanelSection title="Placement">
        <div className="flex items-end justify-between gap-3">
          <AnchorPicker value={anchor} onChange={setAnchor} />
          <div className="flex flex-1 flex-col gap-3">
            <RangeField
              label="Font size"
              value={fontSize}
              min={6}
              max={48}
              step={1}
              format={(value) => `${value} pt`}
              onValueChange={setFontSize}
            />
            <RangeField
              label="Edge margin"
              value={margin}
              min={0}
              max={120}
              step={2}
              format={(value) => `${value} pt`}
              onValueChange={setMargin}
            />
          </div>
        </div>
        <ColorField
          label="Number color"
          value={savedColor}
          onChange={setSavedColor}
        />
      </PanelSection>

      <PanelSection title="Pages">
        <div className="flex flex-col gap-1.5">
          <FieldLabel htmlFor="numbers-range" hint={`${targetCount} pages`}>
            Target pages
          </FieldLabel>
          <Input
            id="numbers-range"
            value={range}
            onChange={(event) => setRange(event.target.value)}
            placeholder="All pages — e.g. 1-20"
            className="h-8 font-mono text-xs"
            spellCheck={false}
            aria-invalid={Boolean(selection.error)}
          />
          {selection.error ? (
            <p className="text-[11px] text-destructive" role="alert">
              {selection.error}
            </p>
          ) : (
            <p className="text-[11px] text-muted-foreground">
              Leave blank to number every page.
            </p>
          )}
        </div>
        <ToggleField
          label="Skip the first target page"
          description="Handy for covers. Numbering starts on the second targeted page."
          checked={skipFirst}
          onCheckedChange={setSkipFirst}
        />
      </PanelSection>

      <PanelSection title="Output">
        <BaseNameField value={baseName} onChange={setBaseName} />
        <Button
          className="w-full"
          disabled={pages.length === 0 || processing || Boolean(selection.error)}
          onClick={() => {
            close?.();
            void pageNumbersPdf({
              format: format.trim() || "{n}",
              startAt,
              anchor,
              margin,
              fontSize,
              color: savedColor,
              rangeInput: range,
              skipFirst,
              baseName: baseName.trim() || undefined,
            });
          }}
        >
          <HashIcon aria-hidden="true" />
          Add page numbers
        </Button>
        <InlineNote>
          Numbers are painted on top of the page. Text remains selectable and
          the original file is untouched.
        </InlineNote>
      </PanelSection>
    </div>
  );
}
