"use client";

import { useCallback } from "react";
import { toast } from "sonner";

import { MAX_PAGE_COUNT, MAX_PPTX_BYTES, MAX_WORD_BYTES } from "@/lib/config";
import { AppError, toAppError } from "@/lib/errors";
import { pluralize } from "@/lib/format";
import { assertImageFile, readPdfFile } from "@/lib/files";
import { PPTX_MIME } from "@/lib/office/pptx-types";
import { DOCX_MIME } from "@/lib/office/types";
import { createId } from "@/lib/id";
import { destroyPdfDocument, loadPdfDocument } from "@/lib/pdf/pdfjs";
import type { SourceDocument } from "@/lib/pdf/types";
import { useDocumentsStore } from "@/lib/stores/documents-store";
import { useEditorStore } from "@/lib/stores/editor-store";
import { useIntakeStore } from "@/lib/stores/intake-store";

export interface IntakeResult {
  pdfCount: number;
  imageCount: number;
  wordCount: number;
  pptxCount: number;
}

function isPdf(file: File): boolean {
  return file.type === "application/pdf" || /\.pdf$/i.test(file.name);
}

function isImage(file: File): boolean {
  return file.type.startsWith("image/");
}

function isDocx(file: File): boolean {
  return file.type === DOCX_MIME || /\.docx$/i.test(file.name);
}

function isLegacyDoc(file: File): boolean {
  return file.type === "application/msword" || /\.doc$/i.test(file.name);
}

function isPptx(file: File): boolean {
  return file.type === PPTX_MIME || /\.pptx$/i.test(file.name);
}

function isLegacyPpt(file: File): boolean {
  return (
    file.type === "application/vnd.ms-powerpoint" || /\.ppt$/i.test(file.name)
  );
}

export function useFileIntake() {
  const addFiles = useCallback(
    async (
      files: File[],
      options?: { preserveTool?: boolean },
    ): Promise<IntakeResult> => {
      const pdfs = files.filter(isPdf);
      const images = files.filter(isImage);
      const wordDocs = files.filter(isDocx);
      const legacyDocs = files.filter(isLegacyDoc);
      const pptxDocs = files.filter(isPptx);
      const legacyPpts = files.filter(isLegacyPpt);
      const skipped =
        files.length -
        pdfs.length -
        images.length -
        wordDocs.length -
        legacyDocs.length -
        pptxDocs.length -
        legacyPpts.length;

      if (
        pdfs.length === 0 &&
        images.length === 0 &&
        wordDocs.length === 0 &&
        legacyDocs.length === 0 &&
        pptxDocs.length === 0 &&
        legacyPpts.length === 0
      ) {
        toast.error(
          "Choose PDF, Word (.docx), PowerPoint (.pptx), JPG, PNG, or WebP files.",
        );
        return { pdfCount: 0, imageCount: 0, wordCount: 0, pptxCount: 0 };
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
      const validImages: File[] = [];
      for (const file of images) {
        try {
          assertImageFile(file);
          validImages.push(file);
          imageCount += 1;
        } catch (error) {
          failures.push(`${file.name}: ${toAppError(error).message}`);
        }
      }

      if (validImages.length > 0) {
        useIntakeStore.getState().addFiles(validImages);
        if (!options?.preserveTool) {
          const editor = useEditorStore.getState();
          const keepImageTool =
            editor.activeTool === "compress" ||
            editor.activeTool === "background";
          editor.setTool(keepImageTool ? editor.activeTool : "convert");
        }
      }

      let wordCount = 0;
      const validWordDocs: File[] = [];
      for (const file of wordDocs) {
        try {
          if (file.size === 0) {
            throw new AppError("empty", "That Word document is empty.");
          }
          if (file.size > MAX_WORD_BYTES) {
            throw new AppError(
              "too-large",
              "That Word document is larger than 50 MB.",
            );
          }
          validWordDocs.push(file);
          wordCount += 1;
        } catch (error) {
          failures.push(`${file.name}: ${toAppError(error).message}`);
        }
      }

      if (validWordDocs.length > 0) {
        useIntakeStore.getState().addWordFiles(validWordDocs);
        useEditorStore.getState().setTool("convert");
      }

      for (const file of legacyDocs) {
        failures.push(
          `${file.name}: Legacy .doc files aren't supported. Save it as .docx and try again.`,
        );
      }

      let pptxCount = 0;
      const validPptxFiles: File[] = [];
      for (const file of pptxDocs) {
        try {
          if (file.size === 0) {
            throw new AppError("empty", "That PowerPoint presentation is empty.");
          }
          if (file.size > MAX_PPTX_BYTES) {
            throw new AppError(
              "too-large",
              "That PowerPoint presentation is larger than 50 MB.",
            );
          }
          validPptxFiles.push(file);
          pptxCount += 1;
        } catch (error) {
          failures.push(`${file.name}: ${toAppError(error).message}`);
        }
      }

      if (validPptxFiles.length > 0) {
        useIntakeStore.getState().addPptxFiles(validPptxFiles);
        useEditorStore.getState().setTool("convert");
      }

      for (const file of legacyPpts) {
        failures.push(
          `${file.name}: Legacy .ppt files aren't supported. Save it as .pptx and try again.`,
        );
      }

      const addedParts = [
        pdfCount > 0 ? pluralize(pdfCount, "PDF") : "",
        imageCount > 0 ? pluralize(imageCount, "image") : "",
        wordCount > 0 ? pluralize(wordCount, "Word file") : "",
        pptxCount > 0 ? pluralize(pptxCount, "PowerPoint file") : "",
      ].filter(Boolean);

      if (addedParts.length > 0) {
        toast.success(`${addedParts.join(", ")} added`, {
          description:
            pdfCount > 0
              ? `${pluralize(pageTotal, "page")} ready · nothing left your browser`
              : "Ready in this tab · nothing left your browser",
        });
      }

      if (skipped > 0) {
        toast.warning(`${pluralize(skipped, "file")} ignored`, {
          description:
            "Only PDFs, Word (.docx), PowerPoint (.pptx), and JPG, PNG, or WebP images are supported.",
        });
      }

      for (const failure of failures.slice(0, 2)) {
        toast.error(failure);
      }

      return { pdfCount, imageCount, wordCount, pptxCount };
    },
    [],
  );

  return { addFiles };
}

export function useRemovePdfSource() {
  return useCallback((sourceId: string) => {
    useDocumentsStore.getState().removeSource(sourceId);
    destroyPdfDocument(sourceId);
  }, []);
}
