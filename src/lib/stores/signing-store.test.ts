import { beforeEach, describe, expect, it } from "vitest";

import type { SignatureAsset, SourceDocument } from "@/lib/pdf/types";
import { useDocumentsStore } from "./documents-store";
import { useSignaturesStore } from "./signatures-store";
import { useSigningStore } from "./signing-store";

const signature: SignatureAsset = {
  id: "signature-1",
  name: "Signature 1",
  dataUrl: "data:image/png;base64,",
  width: 640,
  height: 220,
  createdAt: 1,
};

function source(id: string): SourceDocument {
  return {
    id,
    name: `${id}.pdf`,
    size: 4,
    pageCount: 2,
    bytes: new Uint8Array([0x25, 0x50, 0x44, 0x46]),
    addedAt: 1,
  };
}

beforeEach(() => {
  useDocumentsStore.setState({
    sources: [],
    pages: [],
    activePageId: null,
    past: [],
    future: [],
  });
  useSignaturesStore.setState({ signatures: [] });
  useSigningStore.getState().clearPlacements();
});

describe("useSigningStore", () => {
  it("adds, selects, updates, and removes placements", () => {
    const id = useSigningStore.getState().addPlacement({
      pageId: "page-1",
      signatureId: "signature-1",
      xRatio: 0.5,
      yRatio: 0.5,
      widthRatio: 0.28,
      opacity: 1,
    });
    expect(useSigningStore.getState().placements).toHaveLength(1);
    expect(useSigningStore.getState().selectedPlacementId).toBe(id);

    useSigningStore.getState().updatePlacement(id, { xRatio: 0.2 });
    expect(useSigningStore.getState().placements[0]?.xRatio).toBe(0.2);

    useSigningStore.getState().removePlacement(id);
    expect(useSigningStore.getState().placements).toHaveLength(0);
    expect(useSigningStore.getState().selectedPlacementId).toBeNull();
  });

  it("drops placements for pages that are removed and keeps the rest", () => {
    const signing = useSigningStore.getState();
    const kept = signing.addPlacement({
      pageId: "page-1",
      signatureId: "signature-1",
      xRatio: 0.5,
      yRatio: 0.5,
      widthRatio: 0.28,
      opacity: 1,
    });
    signing.addPlacement({
      pageId: "page-2",
      signatureId: "signature-1",
      xRatio: 0.5,
      yRatio: 0.5,
      widthRatio: 0.28,
      opacity: 1,
    });

    signing.keepPlacementsForPages(["page-1"]);
    expect(useSigningStore.getState().placements.map((item) => item.id)).toEqual(
      [kept],
    );
    expect(useSigningStore.getState().selectedPlacementId).toBeNull();
  });
});

describe("placement lifecycle cleanup", () => {
  it("removes placements when their signature is deleted", () => {
    useSignaturesStore.setState({ signatures: [signature] });
    useSigningStore.getState().addPlacement({
      pageId: "page-1",
      signatureId: signature.id,
      xRatio: 0.5,
      yRatio: 0.5,
      widthRatio: 0.28,
      opacity: 1,
    });

    useSignaturesStore.getState().removeSignature(signature.id);
    expect(useSigningStore.getState().placements).toHaveLength(0);
  });

  it("tracks the selected signature and clears it with its placements", () => {
    useSignaturesStore.setState({ signatures: [signature] });
    useSigningStore.getState().selectSignature(signature.id);
    expect(useSigningStore.getState().selectedSignatureId).toBe(signature.id);

    // Deleting the signature clears the selection even without placements.
    useSignaturesStore.getState().removeSignature(signature.id);
    expect(useSigningStore.getState().selectedSignatureId).toBeNull();

    useSignaturesStore.setState({ signatures: [signature] });
    useSigningStore.getState().selectSignature(signature.id);
    useSigningStore.getState().clearPlacements();
    expect(useSigningStore.getState().selectedSignatureId).toBeNull();
  });

  it("clears placements when signatures are cleared", () => {
    useSignaturesStore.setState({ signatures: [signature] });
    useSigningStore.getState().addPlacement({
      pageId: "page-1",
      signatureId: signature.id,
      xRatio: 0.5,
      yRatio: 0.5,
      widthRatio: 0.28,
      opacity: 1,
    });

    useSignaturesStore.getState().clearSignatures();
    expect(useSigningStore.getState().placements).toHaveLength(0);
  });

  it("removes placements for deleted pages and cleared workspaces", () => {
    useDocumentsStore.getState().addSource(source("first"));
    const pages = useDocumentsStore.getState().pages;
    const firstPage = pages[0];
    const secondPage = pages[1];
    if (!firstPage || !secondPage) throw new Error("Missing pages");

    useSigningStore.getState().addPlacement({
      pageId: firstPage.id,
      signatureId: signature.id,
      xRatio: 0.5,
      yRatio: 0.5,
      widthRatio: 0.28,
      opacity: 1,
    });
    useSigningStore.getState().addPlacement({
      pageId: secondPage.id,
      signatureId: signature.id,
      xRatio: 0.5,
      yRatio: 0.5,
      widthRatio: 0.28,
      opacity: 1,
    });

    useDocumentsStore.getState().deletePages([firstPage.id]);
    expect(useSigningStore.getState().placements).toHaveLength(1);
    expect(useSigningStore.getState().placements[0]?.pageId).toBe(secondPage.id);

    useDocumentsStore.getState().clearWorkspace();
    expect(useSigningStore.getState().placements).toHaveLength(0);
  });

  it("removes placements when their source document is removed", () => {
    useDocumentsStore.getState().addSource(source("first"));
    useDocumentsStore.getState().addSource(source("second"));
    const pages = useDocumentsStore.getState().pages;
    const firstSourcePages = pages.filter((page) => page.sourceId === "first");
    const secondSourcePages = pages.filter((page) => page.sourceId === "second");
    const firstPage = firstSourcePages[0];
    const secondPage = secondSourcePages[0];
    if (!firstPage || !secondPage) throw new Error("Missing pages");

    for (const page of [firstPage, secondPage]) {
      useSigningStore.getState().addPlacement({
        pageId: page.id,
        signatureId: signature.id,
        xRatio: 0.5,
        yRatio: 0.5,
        widthRatio: 0.28,
        opacity: 1,
      });
    }

    useDocumentsStore.getState().removeSource("first");
    const remaining = useSigningStore.getState().placements;
    expect(remaining).toHaveLength(1);
    expect(remaining[0]?.pageId).toBe(secondPage.id);
  });
});
