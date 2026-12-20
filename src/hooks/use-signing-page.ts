"use client";

import { useMemo } from "react";

import { usePageSize } from "@/hooks/use-page-size";
import type { SignatureRequest } from "@/lib/pdf/actions";
import { clampSignatureCenter } from "@/lib/pdf/signature-placement";
import type { SignatureAsset, WorkspacePage } from "@/lib/pdf/types";
import { useDocumentsStore } from "@/lib/stores/documents-store";
import { useSignaturesStore } from "@/lib/stores/signatures-store";
import {
  useSigningStore,
  type SignaturePlacementDraft,
} from "@/lib/stores/signing-store";

export const DEFAULT_SIGNATURE_WIDTH_RATIO = 0.28;
export const DEFAULT_SIGNATURE_OPACITY = 1;

export interface SigningPage {
  pages: WorkspacePage[];
  /** Display name per source id, for page labels. */
  sourceById: Map<string, string>;
  currentPage: WorkspacePage | null;
  /** Index of the current page in the workspace, or -1. */
  pageIndex: number;
  pageNumber: number;
  pageSize: { width: number; height: number } | null;
  signatures: SignatureAsset[];
  /** Chosen signature, falling back to the first one. */
  selectedSignature: SignatureAsset | undefined;
  pagePlacements: SignaturePlacementDraft[];
  selectedPlacementId: string | null;
  selectedPlacement: SignaturePlacementDraft | null;
  selectedPlacementSignature: SignatureAsset | null;
  /** Every placement resolved to a signature, ready for export. */
  requests: SignatureRequest[];
  placeSignature: (
    signature: SignatureAsset,
    center?: { xRatio: number; yRatio: number },
  ) => void;
  goToPage: (pageId: string) => void;
  selectSignature: (id: string | null) => void;
  selectPlacement: (id: string | null) => void;
  updatePlacement: (
    id: string,
    patch: Partial<
      Pick<SignaturePlacementDraft, "xRatio" | "yRatio" | "widthRatio" | "opacity">
    >,
  ) => void;
  removePlacement: (id: string) => void;
}

/**
 * Shared page/signature state for the Fill & sign panel and the main
 * workspace signing stage, so both render the same placement geometry.
 */
export function useSigningPage(): SigningPage {
  const pages = useDocumentsStore((state) => state.pages);
  const sources = useDocumentsStore((state) => state.sources);
  const activePageId = useDocumentsStore((state) => state.activePageId);
  const setActivePage = useDocumentsStore((state) => state.setActivePage);
  const signatures = useSignaturesStore((state) => state.signatures);
  const placements = useSigningStore((state) => state.placements);
  const selectedPlacementId = useSigningStore(
    (state) => state.selectedPlacementId,
  );
  const selectedSignatureId = useSigningStore(
    (state) => state.selectedSignatureId,
  );
  const addPlacement = useSigningStore((state) => state.addPlacement);
  const updatePlacement = useSigningStore((state) => state.updatePlacement);
  const removePlacement = useSigningStore((state) => state.removePlacement);
  const selectPlacement = useSigningStore((state) => state.selectPlacement);
  const selectSignature = useSigningStore((state) => state.selectSignature);

  const currentPage = useMemo(
    () =>
      pages.find((page) => page.id === activePageId) ?? pages[0] ?? null,
    [pages, activePageId],
  );
  const pageIndex = currentPage ? pages.indexOf(currentPage) : -1;
  const pageSize = usePageSize(currentPage ?? undefined);

  const sourceById = useMemo(
    () => new Map(sources.map((source) => [source.id, source.name])),
    [sources],
  );
  const pagePlacements = useMemo(
    () =>
      currentPage
        ? placements.filter((placement) => placement.pageId === currentPage.id)
        : [],
    [placements, currentPage],
  );
  const selectedPlacement =
    pagePlacements.find((placement) => placement.id === selectedPlacementId) ??
    null;
  const selectedPlacementSignature =
    signatures.find(
      (signature) => signature.id === selectedPlacement?.signatureId,
    ) ?? null;
  const selectedSignature =
    signatures.find((signature) => signature.id === selectedSignatureId) ??
    signatures[0];

  const requests = useMemo(
    () =>
      placements.flatMap((placement) => {
        const signature = signatures.find(
          (item) => item.id === placement.signatureId,
        );
        if (!signature) return [];
        return [
          {
            pageId: placement.pageId,
            signature,
            xRatio: placement.xRatio,
            yRatio: placement.yRatio,
            widthRatio: placement.widthRatio,
            opacity: placement.opacity,
          },
        ];
      }),
    [placements, signatures],
  );

  const placeSignature = (
    signature: SignatureAsset,
    center?: { xRatio: number; yRatio: number },
  ) => {
    if (!currentPage) return;
    const rawX = center?.xRatio ?? 0.5;
    const rawY = center?.yRatio ?? 0.5;
    const clamped = pageSize
      ? clampSignatureCenter({
          xRatio: rawX,
          yRatio: rawY,
          widthRatio: DEFAULT_SIGNATURE_WIDTH_RATIO,
          page: pageSize,
          image: { width: signature.width, height: signature.height },
        })
      : { xRatio: rawX, yRatio: rawY };
    addPlacement({
      pageId: currentPage.id,
      signatureId: signature.id,
      xRatio: clamped.xRatio,
      yRatio: clamped.yRatio,
      widthRatio: DEFAULT_SIGNATURE_WIDTH_RATIO,
      opacity: DEFAULT_SIGNATURE_OPACITY,
    });
  };

  const goToPage = (pageId: string) => {
    if (!pages.some((page) => page.id === pageId)) return;
    setActivePage(pageId);
    const first = placements.find((placement) => placement.pageId === pageId);
    selectPlacement(first?.id ?? null);
  };

  return {
    pages,
    sourceById,
    currentPage,
    pageIndex,
    pageNumber: pageIndex + 1,
    pageSize,
    signatures,
    selectedSignature,
    pagePlacements,
    selectedPlacementId,
    selectedPlacement,
    selectedPlacementSignature,
    requests,
    placeSignature,
    goToPage,
    selectSignature,
    selectPlacement,
    updatePlacement,
    removePlacement,
  };
}
