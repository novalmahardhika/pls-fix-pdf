import { describe, expect, it } from "vitest";

import { PAGE_ANCHORS, anchorPoint } from "./anchors";

const page = { width: 600, height: 800 };
const item = { width: 100, height: 50 };

describe("anchorPoint", () => {
  it("positions items at the top-left inside the margin", () => {
    expect(anchorPoint("top-left", page, item, 20)).toEqual({ x: 20, y: 730 });
  });

  it("positions items at the bottom-right inside the margin", () => {
    expect(anchorPoint("bottom-right", page, item, 20)).toEqual({
      x: 480,
      y: 20,
    });
  });

  it("centers items on both axes", () => {
    expect(anchorPoint("middle-center", page, item, 20)).toEqual({
      x: 250,
      y: 375,
    });
  });

  it("clamps oversized items into the page", () => {
    expect(
      anchorPoint(
        "middle-center",
        { width: 40, height: 40 },
        { width: 100, height: 100 },
        0,
      ),
    ).toEqual({ x: 0, y: 0 });
  });

  it("keeps every anchor inside the page bounds", () => {
    for (const anchor of PAGE_ANCHORS) {
      const point = anchorPoint(anchor, page, item, 24);
      expect(point.x).toBeGreaterThanOrEqual(0);
      expect(point.y).toBeGreaterThanOrEqual(0);
      expect(point.x + item.width).toBeLessThanOrEqual(page.width);
      expect(point.y + item.height).toBeLessThanOrEqual(page.height);
    }
  });
});
