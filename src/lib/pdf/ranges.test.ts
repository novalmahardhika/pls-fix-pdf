import { describe, expect, it } from "vitest";

import {
  PageRangeError,
  everyNPages,
  parsePageSelection,
  parseRangeGroups,
  selectionToRanges,
} from "./ranges";

describe("parseRangeGroups", () => {
  it("splits comma-separated groups into separate documents", () => {
    expect(parseRangeGroups("1-3, 4-6", 10)).toEqual([
      [1, 2, 3],
      [4, 5, 6],
    ]);
  });

  it("treats single page numbers as one-page groups", () => {
    expect(parseRangeGroups("1, 4, 9", 9)).toEqual([[1], [4], [9]]);
  });

  it("normalizes whitespace around ranges", () => {
    expect(parseRangeGroups(" 2 - 4 , 7 ", 9)).toEqual([[2, 3, 4], [7]]);
  });

  it("rejects an empty input", () => {
    expect(() => parseRangeGroups("   ", 5)).toThrow(PageRangeError);
  });

  it("rejects malformed tokens", () => {
    expect(() => parseRangeGroups("one", 5)).toThrow(/not a page number/);
    expect(() => parseRangeGroups("1-2-3", 5)).toThrow(PageRangeError);
  });

  it("rejects page zero and backwards ranges", () => {
    expect(() => parseRangeGroups("0", 5)).toThrow(/start at 1/);
    expect(() => parseRangeGroups("4-2", 5)).toThrow(/backwards/);
  });

  it("rejects pages beyond the document", () => {
    expect(() => parseRangeGroups("1-9", 5)).toThrow(/does not exist/);
  });
});

describe("parsePageSelection", () => {
  it("returns an ordered, de-duplicated selection", () => {
    expect(parsePageSelection("5, 1-2, 2, 4", 5)).toEqual([1, 2, 4, 5]);
  });

  it("returns an empty selection for blank input", () => {
    expect(parsePageSelection("", 5)).toEqual([]);
  });

  it("surfaces range errors", () => {
    expect(() => parsePageSelection("6", 5)).toThrow(PageRangeError);
  });
});

describe("everyNPages", () => {
  it("groups pages into chunks", () => {
    expect(everyNPages(5, 2)).toEqual([[1, 2], [3, 4], [5]]);
  });

  it("clamps the step to at least one page", () => {
    expect(everyNPages(3, 0)).toEqual([[1], [2], [3]]);
  });

  it("returns no groups for an empty document", () => {
    expect(everyNPages(0, 2)).toEqual([]);
  });
});

describe("selectionToRanges", () => {
  it("compresses consecutive pages into ranges", () => {
    expect(selectionToRanges([1, 2, 3, 7, 9, 10])).toBe("1-3, 7, 9-10");
  });

  it("sorts and de-duplicates input", () => {
    expect(selectionToRanges([3, 1, 2, 2])).toBe("1-3");
  });

  it("returns an empty string for an empty selection", () => {
    expect(selectionToRanges([])).toBe("");
  });
});
