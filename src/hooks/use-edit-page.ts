"use client";

import { useEffect, useMemo, useState } from "react";

import { PREVIEW_WIDTH } from "@/lib/config";
import {
  rectToDisplayedBox,
  sampleBorderColor,
  type DisplayedBox,
  type EditableTextLine,
} from "@/lib/edit/pdf-edit";
import { toAppError } from "@/lib/errors";
import {
  getEditableTextLines,
  getPagePreviewUrl,
  getPageViewportInfo,
  type PageViewportInfo,
} from "@/lib/pdf/pdfjs";
import type { SourceDocument, WorkspacePage } from "@/lib/pdf/types";
import { useDocumentsStore } from "@/lib/stores/documents-store";
import { useEditStore, type PdfTextEdit } from "@/lib/stores/edit-store";

interface EditPageData {
  key: string;
  viewport: PageViewportInfo | null;
  lines: EditableTextLine[];
  boxes: Record<string, DisplayedBox>;
  previewUrl: string | null;
  error: string | null;
}

const INITIAL_DATA: EditPageData = {
  key: "",
  viewport: null,
  lines: [],
  boxes: {},
  previewUrl: null,
  error: null,
};

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("Could not load the page preview."));
    image.src = url;
  });
}

async function sampleCoverColors(
  previewUrl: string,
  lines: readonly EditableTextLine[],
  boxes: Record<string, DisplayedBox>,
): Promise<Record<string, string>> {
  const image = await loadImage(previewUrl);
  const width = image.naturalWidth;
  const height = image.naturalHeight;
  if (!(width > 0) || !(height > 0)) return {};
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) return {};
  context.drawImage(image, 0, 0, width, height);
  const pixels = context.getImageData(0, 0, width, height).data;
  const colors: Record<string, string> = {};
  for (const line of lines) {
    const box = boxes[line.id];
    if (box) colors[line.id] = sampleBorderColor(pixels, width, height, box);
  }
  return colors;
}

export interface EditPage {
  pages: WorkspacePage[];
  currentPage: WorkspacePage | null;
  /** Index of the current page in the workspace, or -1. */
  pageIndex: number;
  source: SourceDocument | undefined;
  /** Displayed page size (points) and pdf.js transform at rotation applied. */
  viewport: PageViewportInfo | null;
  lines: EditableTextLine[];
  /** Line id to normalized displayed box. */
  boxes: Record<string, DisplayedBox>;
  previewUrl: string | null;
  pageEdits: PdfTextEdit[];
  loading: boolean;
  error: string | null;
  goToPage: (pageId: string) => void;
}

/**
 * Shared page/text state for the Edit panel and the main workspace stage.
 * Text lines are extracted in PDF space; displayed boxes and cover colors
 * are derived from the rendered page preview.
 */
export function useEditPage(): EditPage {
  const pages = useDocumentsStore((state) => state.pages);
  const sources = useDocumentsStore((state) => state.sources);
  const activePageId = useDocumentsStore((state) => state.activePageId);
  const setActivePage = useDocumentsStore((state) => state.setActivePage);
  const edits = useEditStore((state) => state.edits);

  const currentPage = useMemo(
    () => pages.find((page) => page.id === activePageId) ?? pages[0] ?? null,
    [pages, activePageId],
  );
  const pageIndex = useMemo(
    () =>
      currentPage
        ? pages.findIndex((page) => page.id === currentPage.id)
        : -1,
    [pages, currentPage],
  );
  const source = useMemo(
    () =>
      currentPage
        ? sources.find((item) => item.id === currentPage.sourceId)
        : undefined,
    [sources, currentPage],
  );

  const key =
    currentPage && source
      ? `${currentPage.id}:${source.id}:${currentPage.sourceIndex}:${currentPage.rotation}`
      : "";
  const [data, setData] = useState<EditPageData>(INITIAL_DATA);

  useEffect(() => {
    if (!currentPage || !source) return;
    let active = true;
    const sourceId = source.id;
    const bytes = source.bytes;
    const pageIndexToLoad = currentPage.sourceIndex;
    const rotation = currentPage.rotation;

    const load = async () => {
      try {
        const [viewport, rawLines] = await Promise.all([
          getPageViewportInfo(sourceId, bytes, pageIndexToLoad, rotation),
          getEditableTextLines(sourceId, bytes, pageIndexToLoad),
        ]);
        const boxes: Record<string, DisplayedBox> = {};
        for (const line of rawLines) {
          boxes[line.id] = rectToDisplayedBox(
            line.rect,
            viewport.transform,
            viewport,
          );
        }
        let previewUrl: string | null = null;
        let colors: Record<string, string> = {};
        try {
          previewUrl = await getPagePreviewUrl(
            sourceId,
            bytes,
            pageIndexToLoad,
            rotation,
            PREVIEW_WIDTH,
          );
          colors = await sampleCoverColors(previewUrl, rawLines, boxes);
        } catch {
          previewUrl = null;
        }
        if (!active) return;
        const lines = rawLines.map((line) => ({
          ...line,
          style: {
            ...line.style,
            coverColor: colors[line.id] ?? line.style.coverColor,
          },
        }));
        setData({ key, viewport, lines, boxes, previewUrl, error: null });
      } catch (error) {
        if (!active) return;
        setData({
          key,
          viewport: null,
          lines: [],
          boxes: {},
          previewUrl: null,
          error: toAppError(error).message,
        });
      }
    };

    void load();
    return () => {
      active = false;
    };
  }, [key, currentPage, source]);

  const fresh = data.key === key && key !== "";
  const pageEdits = useMemo(
    () =>
      currentPage
        ? edits.filter((edit) => edit.pageId === currentPage.id)
        : [],
    [edits, currentPage],
  );

  const goToPage = (pageId: string) => {
    setActivePage(pageId);
    const state = useEditStore.getState();
    if (state.selection && state.selection.pageId !== pageId) {
      state.clearSelection();
    }
  };

  return {
    pages,
    currentPage,
    pageIndex,
    source,
    viewport: fresh ? data.viewport : null,
    lines: fresh ? data.lines : [],
    boxes: fresh ? data.boxes : {},
    previewUrl: fresh ? data.previewUrl : null,
    pageEdits,
    loading: Boolean(currentPage && source) && !fresh,
    error: fresh ? data.error : null,
    goToPage,
  };
}
