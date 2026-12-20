import { beforeEach, describe, expect, it } from "vitest";

import { FULL_CROP } from "@/lib/scan/scan-image";

import { useScanStore } from "./scan-store";

function photo(name: string): File {
  return new File([new Uint8Array([1, 2, 3])], name, {
    type: "image/jpeg",
    lastModified: 1,
  });
}

function seed(count = 2) {
  useScanStore.getState().addPages(
    Array.from({ length: count }, (_, index) => ({
      file: photo(`page-${index + 1}.jpg`),
      width: 1000,
      height: 800,
    })),
  );
  return useScanStore.getState().pages;
}

describe("useScanStore", () => {
  beforeEach(() => {
    useScanStore.getState().closeSession();
  });

  it("adds pages in order and activates the newest one", () => {
    const pages = seed(2);
    const state = useScanStore.getState();
    expect(pages).toHaveLength(2);
    expect(pages.every((page) => page.crop === FULL_CROP)).toBe(true);
    expect(pages.every((page) => page.filter === "document")).toBe(true);
    expect(state.activePageId).toBe(pages[1]?.id);
    expect(state.sessionOpen).toBe(true);
  });

  it("removes a page and moves the active page to a neighbour", () => {
    const pages = seed(3);
    const active = pages[1];
    if (!active) throw new Error("missing page");
    useScanStore.getState().setActivePage(active.id);
    useScanStore.getState().removePage(active.id);

    const state = useScanStore.getState();
    expect(state.pages).toHaveLength(2);
    expect(state.pages.map((page) => page.name)).toEqual([
      "page-1.jpg",
      "page-3.jpg",
    ]);
    expect(state.activePageId).toBe(state.pages[1]?.id);
  });

  it("reorders pages without changing the active page", () => {
    const pages = seed(3);
    const first = pages[0];
    if (!first) throw new Error("missing page");
    useScanStore.getState().setActivePage(first.id);
    useScanStore.getState().movePage(first.id, 1);
    const state = useScanStore.getState();
    expect(state.pages.map((page) => page.name)).toEqual([
      "page-2.jpg",
      "page-1.jpg",
      "page-3.jpg",
    ]);
    expect(state.activePageId).toBe(first.id);
  });

  it("rotates a page and its crop together", () => {
    const pages = seed(1);
    const page = pages[0];
    if (!page) throw new Error("missing page");
    useScanStore
      .getState()
      .setCrop(page.id, { x: 0, y: 0, width: 0.5, height: 0.25 });
    useScanStore.getState().rotatePage(page.id, 90);

    const rotated = useScanStore.getState().pages[0];
    expect(rotated?.rotation).toBe(90);
    expect(rotated?.crop.x).toBeCloseTo(0.75);
    expect(rotated?.crop.width).toBeCloseTo(0.25);
    expect(rotated?.crop.height).toBeCloseTo(0.5);

    useScanStore.getState().rotatePage(page.id, -90);
    const restored = useScanStore.getState().pages[0];
    expect(restored?.rotation).toBe(0);
    expect(restored?.crop).toEqual({ x: 0, y: 0, width: 0.5, height: 0.25 });
  });

  it("applies the default filter to new pages and updates a page filter", () => {
    useScanStore.getState().setDefaultFilter("grayscale");
    const pages = seed(1);
    const page = pages[0];
    if (!page) throw new Error("missing page");
    expect(page.filter).toBe("grayscale");

    useScanStore.getState().setFilter(page.id, "enhance");
    expect(useScanStore.getState().pages[0]?.filter).toBe("enhance");
  });

  it("resets crop and clears pages", () => {
    const pages = seed(1);
    const page = pages[0];
    if (!page) throw new Error("missing page");
    useScanStore
      .getState()
      .setCrop(page.id, { x: 0.2, y: 0.2, width: 0.5, height: 0.5 });
    useScanStore.getState().resetCrop(page.id);
    expect(useScanStore.getState().pages[0]?.crop).toEqual(FULL_CROP);

    useScanStore.getState().clearPages();
    expect(useScanStore.getState().pages).toEqual([]);
    expect(useScanStore.getState().activePageId).toBeNull();
  });

  it("closeSession discards pages and camera state", () => {
    seed(2);
    useScanStore.getState().setCameraOpen(true);
    useScanStore.getState().closeSession();
    const state = useScanStore.getState();
    expect(state.pages).toEqual([]);
    expect(state.activePageId).toBeNull();
    expect(state.cameraOpen).toBe(false);
    expect(state.sessionOpen).toBe(false);
  });
});
