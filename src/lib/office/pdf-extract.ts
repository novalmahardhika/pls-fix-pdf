"use client";

import {
  assertRenderNotCancelled,
  loadPdfDocument,
} from "@/lib/pdf/pdfjs";
import type { ProgressUpdate } from "@/lib/pdf/worker-protocol";
import type { SourceDocument, WorkspacePage } from "@/lib/pdf/types";

import { extractLinesFromTextItems, type ExtractedPdfLine } from "./pdf-text";

export async function extractWorkspaceTextLines(
  sources: readonly SourceDocument[],
  pages: readonly WorkspacePage[],
  options?: {
    jobId?: string;
    onProgress?: (progress: ProgressUpdate) => void;
  },
): Promise<ExtractedPdfLine[][]> {
  const byId = new Map(sources.map((source) => [source.id, source]));
  const output: ExtractedPdfLine[][] = [];

  for (let index = 0; index < pages.length; index += 1) {
    assertRenderNotCancelled(options?.jobId);
    const workspacePage = pages[index];
    if (!workspacePage) continue;
    const source = byId.get(workspacePage.sourceId);
    if (!source) throw new Error("Missing source document.");

    const pdf = await loadPdfDocument(source.id, source.bytes);
    const page = await pdf.getPage(workspacePage.sourceIndex + 1);
    const rotation = (page.rotate + workspacePage.rotation) % 360;
    const viewport = page.getViewport({ scale: 1, rotation });
    const content = await page.getTextContent();
    const items = content.items.flatMap((item) =>
      "str" in item
        ? [
            {
              str: item.str,
              transform: item.transform,
              width: item.width,
              height: item.height,
            },
          ]
        : [],
    );

    output.push(extractLinesFromTextItems(items, viewport.transform));
    options?.onProgress?.({
      phase: "Extracting text",
      completed: index + 1,
      total: pages.length,
    });
  }

  return output;
}
