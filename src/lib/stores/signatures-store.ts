"use client";

import { create } from "zustand";

import type { SignatureAsset } from "@/lib/pdf/types";

interface SignaturesState {
  signatures: SignatureAsset[];
  addSignature: (signature: SignatureAsset) => void;
  removeSignature: (id: string) => void;
  clearSignatures: () => void;
}

export const useSignaturesStore = create<SignaturesState>()((set) => ({
  signatures: [],
  addSignature: (signature) =>
    set((state) => ({ signatures: [signature, ...state.signatures] })),
  removeSignature: (id) =>
    set((state) => ({
      signatures: state.signatures.filter((signature) => signature.id !== id),
    })),
  clearSignatures: () => set({ signatures: [] }),
}));
