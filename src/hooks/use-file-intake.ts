"use client";

import { useCallback } from "react";
import { toast } from "sonner";

import { MAX_PAGE_COUNT } from "@/lib/config";
import { AppError, toAppError } from "@/lib/errors";
import { pluralize } from "@/lib/format";
import { assertImageFile, readPdfFile } from "@/lib/files";
import { createId } from "@/lib/id";
import { destroyPdfDocument, loadPdfDocument } from "@/lib/pdf/pdfjs";
import type { SourceDocument } from "@/lib/pdf/types";
import { useDocumentsStore } from "@/lib/stores/documents-store";
import { useEditorStore } from "@/lib/stores/editor-store";
import { useIntakeStore } from "@/lib/stores/intake-store";

export interface IntakeResult {
  pdfCount: number;
  imageCount: number;
}

function isPdf(file: File): boolean {
  return file.type === "application/pdf" || /\.pdf$/i.test(file.name);
}

function isImage(file: File): boolean {
  return file.type.startsWith("image/");
}

export function useFileIntake() {
  const addFiles = useCallback(async (files: File[]): Promise<IntakeResult> => {
    const pdfs = files.filter(isPdf);
    const images = files.filter(isImage);
    const skipped = files.length - pdfs.length - images.length;

    if (pdfs.length === 0 && images.length === 0) {
      toast.error("Choose PDF files or JPG, PNG, or WebP images.");
      return { pdfCount: 0, imageCount: 0 };
    }

    let pdfCount = 0;
    let pageTotal = 0;
    const failures: string[] = [];

    for (const file of pdfs) {
      const id = createId();
      try {
        const bytes = await readPdfFile(file);
        const document = await loadPdfDocument(id, bytes);
        if (document.numPages > MAX_PAGE_COUNT) {
          throw new AppError(
            "too-large",
            `That PDF has more than ${MAX_PAGE_COUNT.toLocaleString()} pages.`,
          );
        }
        const source: SourceDocument = {
          id,
          name: file.name,
          size: file.size,
          pageCount: document.numPages,
          bytes,
          addedAt: Date.now(),
        };
        useDocumentsStore.getState().addSource(source);
        pdfCount += 1;
        pageTotal += document.numPages;
      } catch (error) {
        destroyPdfDocument(id);
        failures.push(`${file.name}: ${toAppError(error).message}`);
      }
    }

    let imageCount = 0;
    for (const file of images) {
      try {
        assertImageFile(file);
        imageCount += 1;
      } catch (error) {
        failures.push(`${file.name}: ${toAppError(error).message}`);
      }
    }

    if (imageCount > 0) {
      useIntakeStore
        .getState()
        .addFiles(images.filter((file) => isImage(file) && file.size > 0));
      useEditorStore.getState().setTool("convert");
    }

    if (pdfCount > 0) {
      toast.success(
        imageCount > 0
          ? `${pluralize(pdfCount, "PDF")} and ${pluralize(imageCount, "image")} added`
          : `${pluralize(pdfCount, "PDF")} added`,
        {
          description: `${pluralize(pageTotal, "page")} ready · nothing left your browser`,
        },
      );
    } else if (imageCount > 0 && pdfs.length === 0) {
      toast.success(`${pluralize(imageCount, "image")} ready`, {
        description: "Choose a page size, then build the PDF.",
      });
    }

    if (skipped > 0) {
      toast.warning(`${pluralize(skipped, "file")} ignored`, {
        description: "Only PDFs and JPG, PNG, or WebP images are supported.",
      });
    }

    for (const failure of failures.slice(0, 2)) {
      toast.error(failure);
    }

    return { pdfCount, imageCount };
  }, []);

  return { addFiles };
}

export function useRemovePdfSource() {
  return useCallback((sourceId: string) => {
    useDocumentsStore.getState().removeSource(sourceId);
    destroyPdfDocument(sourceId);
  }, []);
}
