"use client";

import { create } from "zustand";

import { createId } from "@/lib/id";

export interface SignaturePlacementDraft {
  id: string;
  pageId: string;
  signatureId: string;
  /** Signature centre as a fraction of the displayed page width (0..1). */
  xRatio: number;
  /** Signature centre as a fraction of the displayed page height (0..1). */
  yRatio: number;
  /** Signature width as a fraction of the displayed page width. */
  widthRatio: number;
  /** 0..1 */
  opacity: number;
}

interface SigningState {
  placements: SignaturePlacementDraft[];
  selectedPlacementId: string | null;
  /** Signature chosen for placement; falls back to the newest signature. */
  selectedSignatureId: string | null;
  addPlacement: (input: Omit<SignaturePlacementDraft, "id">) => string;
  updatePlacement: (
    id: string,
    patch: Partial<Omit<SignaturePlacementDraft, "id">>,
  ) => void;
  removePlacement: (id: string) => void;
  selectPlacement: (id: string | null) => void;
  selectSignature: (id: string | null) => void;
  keepPlacementsForPages: (pageIds: Iterable<string>) => void;
  removePlacementsForSignature: (signatureId: string) => void;
  clearPlacements: () => void;
}

export const useSigningStore = create<SigningState>()((set) => ({
  placements: [],
  selectedPlacementId: null,
  selectedSignatureId: null,

  addPlacement: (input) => {
    const id = createId();
    set((state) => ({
      placements: [...state.placements, { ...input, id }],
      selectedPlacementId: id,
    }));
    return id;
  },

  updatePlacement: (id, patch) =>
    set((state) => {
      if (!state.placements.some((placement) => placement.id === id)) {
        return state;
      }
      return {
        placements: state.placements.map((placement) =>
          placement.id === id ? { ...placement, ...patch } : placement,
        ),
      };
    }),

  removePlacement: (id) =>
    set((state) => {
      const placements = state.placements.filter(
        (placement) => placement.id !== id,
      );
      if (placements.length === state.placements.length) return state;
      return {
        placements,
        selectedPlacementId:
          state.selectedPlacementId === id
            ? null
            : state.selectedPlacementId,
      };
    }),

  selectPlacement: (selectedPlacementId) => set({ selectedPlacementId }),

  selectSignature: (selectedSignatureId) => set({ selectedSignatureId }),

  keepPlacementsForPages: (pageIds) =>
    set((state) => {
      if (state.placements.length === 0) return state;
      const allowed = new Set(pageIds);
      const placements = state.placements.filter((placement) =>
        allowed.has(placement.pageId),
      );
      if (placements.length === state.placements.length) return state;
      return {
        placements,
        selectedPlacementId:
          state.selectedPlacementId !== null &&
          placements.some(
            (placement) => placement.id === state.selectedPlacementId,
          )
            ? state.selectedPlacementId
            : null,
      };
    }),

  removePlacementsForSignature: (signatureId) =>
    set((state) => {
      const placements = state.placements.filter(
        (placement) => placement.signatureId !== signatureId,
      );
      const selectedSignatureId =
        state.selectedSignatureId === signatureId
          ? null
          : state.selectedSignatureId;
      const placementsIntact = placements.length === state.placements.length;
      const selectionIntact = selectedSignatureId === state.selectedSignatureId;
      if (placementsIntact && selectionIntact) return state;
      return {
        placements,
        selectedSignatureId,
        selectedPlacementId:
          state.selectedPlacementId !== null &&
          placements.some(
            (placement) => placement.id === state.selectedPlacementId,
          )
            ? state.selectedPlacementId
            : null,
      };
    }),

  clearPlacements: () =>
    set({ placements: [], selectedPlacementId: null, selectedSignatureId: null }),
}));
