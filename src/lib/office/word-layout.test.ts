import { describe, expect, it } from "vitest";

import { sanitizePdfText, wrapText } from "./word-layout";

describe("sanitizePdfText", () => {
  it("maps common typography to characters supported by built-in fonts", () => {
    expect(
      sanitizePdfText("“Quote” — it’s fine… • €5™\tnext"),
    ).toBe('"Quote" - it\'s fine... - EUR5(TM) next');
  });

  it("replaces unsupported characters and strips control characters", () => {
    expect(sanitizePdfText("日本語\u0001 ok")).toBe("??? ok");
  });
});

describe("wrapText", () => {
  const measure = (value: string) => value.length;

  it("wraps words at the available width", () => {
    expect(wrapText("one two three four", 9, measure)).toEqual([
      "one two",
      "three",
      "four",
    ]);
  });

  it("breaks long words and respects explicit line breaks", () => {
    expect(wrapText("abcdefgh", 3, measure)).toEqual(["abc", "def", "gh"]);
    expect(wrapText("a\nb", 10, measure)).toEqual(["a", "b"]);
  });

  it("returns a single empty line for empty input", () => {
    expect(wrapText("", 10, measure)).toEqual([""]);
  });
});
