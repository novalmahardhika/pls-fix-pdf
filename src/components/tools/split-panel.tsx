"use client";

import { useMemo, useState } from "react";
import { ScissorsIcon } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  FieldLabel,
  InlineNote,
  PanelSection,
  Segmented,
} from "@/components/app/controls";
import { BaseNameField } from "./shared";
import { useBaseName } from "@/hooks/use-base-name";
import { pluralize } from "@/lib/format";
import { splitPdf } from "@/lib/pdf/actions";
import {
  PageRangeError,
  everyNPages,
  parseRangeGroups,
  selectionToRanges,
} from "@/lib/pdf/ranges";
import { useDocumentsStore } from "@/lib/stores/documents-store";
import { useProcessingStore } from "@/lib/stores/processing-store";

function groupsToInput(groups: number[][]): string {
  return groups.map((group) => selectionToRanges(group)).join(", ");
}

function defaultSplitInput(pageCount: number): string {
  if (pageCount <= 1) return "1";
  const half = Math.ceil(pageCount / 2);
  return `1-${half}, ${half + 1}-${pageCount}`;
}

export function SplitPanel({ close }: { close?: () => void }) {
  const pages = useDocumentsStore((state) => state.pages);
  const processing = useProcessingStore((state) => state.active);
  const pageCount = pages.length;
  const [range, setRange] = useState("");
  const [auto, setAuto] = useState(true);
  const [mode, setMode] = useState<"separate" | "zip">("separate");
  const [baseName, setBaseName] = useBaseName("split");

  const effectiveRange = auto ? defaultSplitInput(pageCount) : range;

  const parsed = useMemo(() => {
    if (pageCount === 0) return { groups: [] as number[][], error: "" };
    try {
      return { groups: parseRangeGroups(effectiveRange, pageCount), error: "" };
    } catch (error) {
      return {
        groups: [] as number[][],
        error:
          error instanceof PageRangeError
            ? error.message
            : "Enter valid page ranges.",
      };
    }
  }, [effectiveRange, pageCount]);

  const groups = parsed.groups;
  const setManualRange = (value: string) => {
    setAuto(false);
    setRange(value);
  };

  const applyEveryPage = () => {
    setManualRange(
      groupsToInput(Array.from({ length: pageCount }, (_, index) => [index + 1])),
    );
  };
  const applyEveryTwo = () => {
    setManualRange(groupsToInput(everyNPages(pageCount, 2)));
  };
  const applyHalves = () => {
    if (pageCount <= 1) return;
    setManualRange(defaultSplitInput(pageCount));
  };

  return (
    <div className="flex flex-col gap-6">
      <PanelSection
        title="Split ranges"
        description="Each comma-separated group becomes its own PDF. Use 1-3 for ranges or single numbers for single pages."
      >
        <div className="flex flex-col gap-1.5">
          <FieldLabel htmlFor="split-ranges" hint={`${pageCount} pages`}>
            Pages to extract
          </FieldLabel>
          <Input
            id="split-ranges"
            value={effectiveRange}
            onChange={(event) => setManualRange(event.target.value)}
            placeholder="1-3, 4-6, 7"
            className="h-8 font-mono text-xs"
            spellCheck={false}
            autoComplete="off"
            aria-invalid={Boolean(parsed.error)}
          />
          {parsed.error ? (
            <p className="text-[11px] text-destructive" role="alert">
              {parsed.error}
            </p>
          ) : null}
        </div>

        <div className="flex flex-wrap gap-1.5">
          <Button
            variant="outline"
            size="xs"
            disabled={pageCount === 0 || pageCount > 500}
            onClick={applyEveryPage}
          >
            Every page
          </Button>
          <Button
            variant="outline"
            size="xs"
            disabled={pageCount === 0}
            onClick={applyEveryTwo}
          >
            Every 2 pages
          </Button>
          <Button
            variant="outline"
            size="xs"
            disabled={pageCount <= 1}
            onClick={applyHalves}
          >
            Split in half
          </Button>
        </div>

        {groups.length > 1 ? (
          <div className="rounded-lg border bg-muted/30 p-2.5">
            <p className="mb-1.5 text-[11px] font-medium">
              Creates {pluralize(groups.length, "PDF")}
            </p>
            <ul className="flex flex-wrap gap-1">
              {groups.slice(0, 12).map((group, index) => (
                <li
                  key={index}
                  className="rounded-md border bg-background px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground"
                >
                  {index + 1}: {selectionToRanges(group)}
                </li>
              ))}
              {groups.length > 12 ? (
                <li className="px-1 py-0.5 text-[10px] text-muted-foreground">
                  +{groups.length - 12} more
                </li>
              ) : null}
            </ul>
          </div>
        ) : null}
      </PanelSection>

      <PanelSection title="Delivery">
        <Segmented
          label="Delivery method"
          value={mode}
          onChange={setMode}
          options={[
            { value: "separate", label: "Separate files" },
            { value: "zip", label: "One zip" },
          ]}
        />
        <InlineNote>
          {mode === "zip"
            ? "Parts are bundled into a single zip download."
            : "Browsers may ask permission before downloading multiple files."}
        </InlineNote>
        <BaseNameField value={baseName} onChange={setBaseName} />
        <Button
          className="w-full"
          disabled={groups.length === 0 || processing}
          onClick={() => {
            close?.();
            void splitPdf({
              groups,
              mode,
              baseName: baseName.trim() || undefined,
            });
          }}
        >
          <ScissorsIcon aria-hidden="true" />
          {groups.length > 1
            ? `Split into ${pluralize(groups.length, "PDF")}`
            : "Download selection"}
        </Button>
      </PanelSection>
    </div>
  );
}
