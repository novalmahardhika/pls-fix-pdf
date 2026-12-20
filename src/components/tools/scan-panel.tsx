"use client";

import { useMemo, useState } from "react";
import {
  CameraIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  CropIcon,
  ImagesIcon,
  PlusIcon,
  RotateCcwIcon,
  RotateCwIcon,
  ScanLineIcon,
  Trash2Icon,
  XIcon,
} from "lucide-react";
import { cn } from "cn";

import {
  InlineNote,
  PanelSection,
  RangeField,
  Segmented,
  SelectField,
} from "@/components/app/controls";
import { FilePickButton } from "@/components/app/file-pick-button";
import { Button } from "@/components/ui/button";
import { NativeSelectOption } from "@/components/ui/native-select";
import { useScanFiles } from "@/hooks/use-scan-files";
import { useScanPreview } from "@/hooks/use-scan-preview";
import { formatBytes, pluralize } from "@/lib/format";
import { scanToPdf } from "@/lib/pdf/actions";
import {
  SCAN_FILTERS,
  THUMB_SCAN_SIDE,
  type ScanFilter,
} from "@/lib/scan/scan-image";
import { usePreferencesStore } from "@/lib/stores/preferences-store";
import { useProcessingStore } from "@/lib/stores/processing-store";
import { useScanStore, type ScanPage } from "@/lib/stores/scan-store";
import { BaseNameField, PageCountHint } from "./shared";

const IMAGE_ACCEPT = "image/jpeg,image/png,image/webp";

function ScanThumb({ page }: { page: ScanPage }) {
  const url = useScanPreview(page, THUMB_SCAN_SIDE);
  return (
    <span className="grid size-10 shrink-0 place-items-center overflow-hidden rounded-md border bg-muted">
      {url ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={url} alt="" className="size-full object-cover" />
      ) : (
        <ImagesIcon
          className="size-4 text-muted-foreground"
          aria-hidden="true"
        />
      )}
    </span>
  );
}

export function ScanPanel({ close }: { close?: () => void }) {
  const pages = useScanStore((state) => state.pages);
  const activePageId = useScanStore((state) => state.activePageId);
  const setActivePage = useScanStore((state) => state.setActivePage);
  const setFilter = useScanStore((state) => state.setFilter);
  const resetCrop = useScanStore((state) => state.resetCrop);
  const rotatePage = useScanStore((state) => state.rotatePage);
  const movePage = useScanStore((state) => state.movePage);
  const removePage = useScanStore((state) => state.removePage);
  const clearPages = useScanStore((state) => state.clearPages);
  const setCameraOpen = useScanStore((state) => state.setCameraOpen);
  const { addFiles } = useScanFiles();
  const processing = useProcessingStore((state) => state.active);
  const pageSize = usePreferencesStore((state) => state.pageSize);
  const setPageSize = usePreferencesStore((state) => state.setPageSize);
  const margin = usePreferencesStore((state) => state.margin);
  const setMargin = usePreferencesStore((state) => state.setMargin);
  const [orientation, setOrientation] = useState<
    "auto" | "portrait" | "landscape"
  >("auto");
  const [customName, setCustomName] = useState<string | null>(null);

  const activeIndex = Math.max(
    0,
    pages.findIndex((page) => page.id === activePageId),
  );
  const activePage = pages[activeIndex] ?? null;
  const defaultBaseName = pages[0]
    ? pages[0].name.replace(/\.[^.]+$/, "") || "scan"
    : "scan";
  const baseName = customName ?? defaultBaseName;
  const totalSize = useMemo(
    () => pages.reduce((total, page) => total + page.file.size, 0),
    [pages],
  );
  const cropIsFull =
    activePage !== null &&
    activePage.crop.x === 0 &&
    activePage.crop.y === 0 &&
    activePage.crop.width === 1 &&
    activePage.crop.height === 1;

  return (
    <div className="flex flex-col gap-6">
      <PanelSection
        title="Capture"
        description="Use the camera or add existing photos. Each photo becomes one PDF page."
      >
        <div className="grid grid-cols-2 gap-2">
          <Button
            variant="outline"
            onClick={() => {
              close?.();
              setCameraOpen(true);
            }}
          >
            <CameraIcon aria-hidden="true" />
            Camera
          </Button>
          <FilePickButton
            variant="outline"
            accept={IMAGE_ACCEPT}
            multiple
            inputLabel="Add scan photos"
            onFiles={(files) => void addFiles(files)}
          >
            <PlusIcon aria-hidden="true" />
            Add photos
          </FilePickButton>
        </div>
        <InlineNote>
          Photos are processed in this tab only and are discarded when you
          close the workspace.
        </InlineNote>
      </PanelSection>

      <PanelSection title="Pages">
        {pages.length === 0 ? (
          <div className="flex flex-col items-center gap-2 rounded-lg border border-dashed p-5 text-center">
            <span className="grid size-9 place-items-center rounded-full bg-brand-muted text-brand">
              <ScanLineIcon className="size-4" aria-hidden="true" />
            </span>
            <p className="text-xs text-muted-foreground">
              No pages yet. Capture a photo or add an image to start.
            </p>
          </div>
        ) : (
          <>
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted-foreground">
              <span>
                {pluralize(pages.length, "page")} - {formatBytes(totalSize)}
              </span>
              <Button variant="ghost" size="xs" onClick={clearPages}>
                <Trash2Icon aria-hidden="true" />
                Clear
              </Button>
            </div>
            <ul className="flex max-h-64 flex-col gap-1.5 overflow-y-auto pr-0.5">
              {pages.map((page, index) => {
                const active = page.id === activePage?.id;
                return (
                  <li
                    key={page.id}
                    className={cn(
                      "flex items-center gap-1.5 rounded-lg border p-1.5",
                      active
                        ? "border-brand/50 bg-brand-muted/40"
                        : "bg-muted/20",
                    )}
                  >
                    <button
                      type="button"
                      aria-pressed={active}
                      aria-label={`Select scan page ${index + 1}`}
                      onClick={() => setActivePage(page.id)}
                      className="flex min-w-0 flex-1 items-center gap-2 rounded-md text-left outline-none focus-visible:ring-2 focus-visible:ring-ring/60"
                    >
                      <ScanThumb page={page} />
                      <span className="flex min-w-0 flex-col">
                        <span className="text-xs font-medium">
                          Page {index + 1}
                        </span>
                        <span
                          className="truncate text-[10px] text-muted-foreground"
                          title={page.name}
                        >
                          {page.name}
                        </span>
                      </span>
                    </button>
                    <div className="flex shrink-0 items-center">
                      <Button
                        variant="ghost"
                        size="icon-xs"
                        aria-label={`Move page ${index + 1} earlier`}
                        disabled={index === 0}
                        onClick={() => movePage(page.id, -1)}
                      >
                        <ChevronLeftIcon aria-hidden="true" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon-xs"
                        aria-label={`Move page ${index + 1} later`}
                        disabled={index === pages.length - 1}
                        onClick={() => movePage(page.id, 1)}
                      >
                        <ChevronRightIcon aria-hidden="true" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon-xs"
                        aria-label={`Remove page ${index + 1}`}
                        onClick={() => removePage(page.id)}
                      >
                        <XIcon aria-hidden="true" />
                      </Button>
                    </div>
                  </li>
                );
              })}
            </ul>
          </>
        )}
      </PanelSection>

      {activePage ? (
        <PanelSection
          title={`Clean up page ${activeIndex + 1}`}
          description="Crop and rotate on the large preview; tune the filter here."
        >
          <Segmented
            label="Cleanup filter"
            value={activePage.filter}
            onChange={(value) =>
              setFilter(activePage.id, value as ScanFilter)
            }
            options={SCAN_FILTERS}
            className="grid-cols-4"
          />
          <div className="grid grid-cols-2 gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => rotatePage(activePage.id, -90)}
            >
              <RotateCcwIcon aria-hidden="true" />
              Rotate left
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => rotatePage(activePage.id, 90)}
            >
              <RotateCwIcon aria-hidden="true" />
              Rotate right
            </Button>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <Button
              variant="ghost"
              size="sm"
              disabled={cropIsFull}
              onClick={() => resetCrop(activePage.id)}
            >
              <CropIcon aria-hidden="true" />
              Reset crop
            </Button>
            <Button
              variant="ghost"
              size="sm"
              className="text-destructive hover:text-destructive"
              onClick={() => removePage(activePage.id)}
            >
              <Trash2Icon aria-hidden="true" />
              Remove page
            </Button>
          </div>
          <PageCountHint>
            Crop {Math.round(activePage.crop.width * 100)}% x{" "}
            {Math.round(activePage.crop.height * 100)}% of the page.
          </PageCountHint>
        </PanelSection>
      ) : null}

      <PanelSection title="PDF layout">
        <SelectField
          label="Page size"
          value={pageSize}
          onChange={(value) => setPageSize(value as "fit" | "a4" | "letter")}
        >
          <NativeSelectOption value="fit">
            Fit image (Letter-ish)
          </NativeSelectOption>
          <NativeSelectOption value="a4">A4 - 210 x 297 mm</NativeSelectOption>
          <NativeSelectOption value="letter">
            US Letter - 8.5 x 11 in
          </NativeSelectOption>
        </SelectField>
        <SelectField
          label="Orientation"
          value={orientation}
          onChange={(value) =>
            setOrientation(value as "auto" | "portrait" | "landscape")
          }
        >
          <NativeSelectOption value="auto">Auto from image</NativeSelectOption>
          <NativeSelectOption value="portrait">Portrait</NativeSelectOption>
          <NativeSelectOption value="landscape">Landscape</NativeSelectOption>
        </SelectField>
        <RangeField
          label="Page margin"
          value={margin}
          min={0}
          max={72}
          step={2}
          format={(value) => `${Math.round((value / 72) * 25.4)} mm`}
          onValueChange={setMargin}
        />
      </PanelSection>

      <PanelSection title="Output">
        <BaseNameField value={baseName} onChange={setCustomName} />
        <Button
          className="w-full"
          disabled={pages.length === 0 || processing}
          onClick={() => {
            close?.();
            void scanToPdf({
              pageSize,
              orientation,
              margin,
              baseName: baseName.trim() || undefined,
            });
          }}
        >
          <ScanLineIcon aria-hidden="true" />
          Create PDF from {pluralize(pages.length, "page")}
        </Button>
        <PageCountHint>
          {pages.length > 0
            ? `${pluralize(pages.length, "page")} will be exported in order.`
            : "Capture or add photos to continue."}
        </PageCountHint>
      </PanelSection>
    </div>
  );
}
