import { describe, expect, it } from "vitest";

import { isUntouchedSingleSource, shouldKeepOriginal } from "./optimize";

const sources = [{ id: "a", pageCount: 2 }];

function page(
  index: number,
  overrides?: { rotation?: number; sourceId?: string },
) {
  return {
    sourceId: overrides?.sourceId ?? "a",
    pageIndex: index,
    rotation: overrides?.rotation ?? 0,
  };
}

describe("isUntouchedSingleSource", () => {
  it("returns the source when every page is present and unrotated", () => {
    const result = isUntouchedSingleSource(
      sources,
      [page(0), page(1)],
      (p) => p.pageIndex,
    );
    expect(result).toBe(sources[0]);
  });

  it("returns null for a missing or duplicated page", () => {
    expect(
      isUntouchedSingleSource(sources, [page(0)], (p) => p.pageIndex),
    ).toBeNull();
    expect(
      isUntouchedSingleSource(
        sources,
        [page(0), page(0)],
        (p) => p.pageIndex,
      ),
    ).toBeNull();
  });

  it("returns null when pages are reordered or rotated", () => {
    expect(
      isUntouchedSingleSource(
        sources,
        [page(1), page(0)],
        (p) => p.pageIndex,
      ),
    ).toBeNull();
    expect(
      isUntouchedSingleSource(
        sources,
        [page(0), page(1, { rotation: 90 })],
        (p) => p.pageIndex,
      ),
    ).toBeNull();
  });

  it("returns null for multiple sources", () => {
    const two = [
      { id: "a", pageCount: 1 },
      { id: "b", pageCount: 1 },
    ];
    expect(
      isUntouchedSingleSource(two, [page(0)], (p) => p.pageIndex),
    ).toBeNull();
  });
});

describe("shouldKeepOriginal", () => {
  it("keeps the original only when enabled and the output is not smaller", () => {
    expect(
      shouldKeepOriginal({
        keepIfLarger: true,
        originalBytes: 100,
        outputBytes: 120,
      }),
    ).toBe(true);
    expect(
      shouldKeepOriginal({
        keepIfLarger: true,
        originalBytes: 100,
        outputBytes: 100,
      }),
    ).toBe(true);
    expect(
      shouldKeepOriginal({
        keepIfLarger: true,
        originalBytes: 100,
        outputBytes: 90,
      }),
    ).toBe(false);
    expect(
      shouldKeepOriginal({
        keepIfLarger: false,
        originalBytes: 100,
        outputBytes: 120,
      }),
    ).toBe(false);
  });
});
