import { describe, expect, it } from "vitest";

import {
  FULL_CROP,
  MIN_CROP_SIZE,
  adjustCrop,
  applyScanFilter,
  cropPixelRect,
  fitSize,
  normalizeCrop,
  normalizeRotation,
  rotateCrop,
  rotatedSize,
  type ScanCrop,
} from "./scan-image";

describe("normalizeRotation", () => {
  it("snaps to the nearest quarter turn", () => {
    expect(normalizeRotation(0)).toBe(0);
    expect(normalizeRotation(90)).toBe(90);
    expect(normalizeRotation(-90)).toBe(270);
    expect(normalizeRotation(450)).toBe(90);
    expect(normalizeRotation(44)).toBe(0);
    expect(normalizeRotation(46)).toBe(90);
  });
});

describe("rotatedSize", () => {
  it("swaps dimensions on quarter turns", () => {
    expect(rotatedSize(800, 600, 0)).toEqual({ width: 800, height: 600 });
    expect(rotatedSize(800, 600, 90)).toEqual({ width: 600, height: 800 });
    expect(rotatedSize(800, 600, 180)).toEqual({ width: 800, height: 600 });
    expect(rotatedSize(800, 600, 270)).toEqual({ width: 600, height: 800 });
  });
});

describe("normalizeCrop", () => {
  it("clamps position and enforces a minimum size", () => {
    expect(normalizeCrop({ x: -1, y: 2, width: 2, height: 0 })).toEqual({
      x: 0,
      y: 1 - MIN_CROP_SIZE,
      width: 1,
      height: MIN_CROP_SIZE,
    });
    expect(
      normalizeCrop({ x: 0.8, y: 0.8, width: 0.5, height: 0.5 }),
    ).toEqual({ x: 0.5, y: 0.5, width: 0.5, height: 0.5 });
  });
});

describe("rotateCrop", () => {
  it("maps a crop rect clockwise", () => {
    const crop: ScanCrop = { x: 0, y: 0, width: 0.5, height: 0.25 };
    const rotated = rotateCrop(crop, 90);
    expect(rotated.x).toBeCloseTo(0.75);
    expect(rotated.y).toBeCloseTo(0);
    expect(rotated.width).toBeCloseTo(0.25);
    expect(rotated.height).toBeCloseTo(0.5);
  });

  it("returns to the original after four quarter turns", () => {
    const crop: ScanCrop = { x: 0.1, y: 0.2, width: 0.4, height: 0.3 };
    let result = crop;
    for (let turn = 0; turn < 4; turn += 1) result = rotateCrop(result, 90);
    expect(result.x).toBeCloseTo(crop.x);
    expect(result.y).toBeCloseTo(crop.y);
    expect(result.width).toBeCloseTo(crop.width);
    expect(result.height).toBeCloseTo(crop.height);
  });
});

describe("adjustCrop", () => {
  it("moves the crop without leaving the image", () => {
    expect(
      adjustCrop({ x: 0.2, y: 0.2, width: 0.5, height: 0.5 }, "move", 1, -1),
    ).toEqual({ x: 0.5, y: 0, width: 0.5, height: 0.5 });
  });

  it("resizes from a corner with a minimum size", () => {
    const resized = adjustCrop(
      { x: 0.1, y: 0.1, width: 0.5, height: 0.5 },
      "se",
      -1,
      -1,
    );
    expect(resized.width).toBeCloseTo(MIN_CROP_SIZE);
    expect(resized.height).toBeCloseTo(MIN_CROP_SIZE);
    expect(resized.x).toBeCloseTo(0.1);
    expect(resized.y).toBeCloseTo(0.1);

    const grown = adjustCrop(
      { x: 0.1, y: 0.1, width: 0.5, height: 0.5 },
      "nw",
      -0.1,
      -0.1,
    );
    expect(grown).toEqual({ x: 0, y: 0, width: 0.6, height: 0.6 });
  });
});

describe("cropPixelRect", () => {
  it("converts normalized crops to whole pixels inside the image", () => {
    expect(cropPixelRect(FULL_CROP, 1000, 500)).toEqual({
      x: 0,
      y: 0,
      width: 1000,
      height: 500,
    });
    expect(
      cropPixelRect({ x: 0.25, y: 0.5, width: 0.5, height: 0.5 }, 1000, 500),
    ).toEqual({ x: 250, y: 250, width: 500, height: 250 });
  });

  it("never produces a zero-sized rect", () => {
    const rect = cropPixelRect(
      { x: 0.999, y: 0.999, width: 0.001, height: 0.001 },
      10,
      10,
    );
    expect(rect.width).toBeGreaterThanOrEqual(1);
    expect(rect.height).toBeGreaterThanOrEqual(1);
    expect(rect.x + rect.width).toBeLessThanOrEqual(10);
    expect(rect.y + rect.height).toBeLessThanOrEqual(10);
  });
});

describe("fitSize", () => {
  it("scales down to the longest side and never up", () => {
    expect(fitSize(2000, 1000, 1000)).toEqual({ width: 1000, height: 500 });
    expect(fitSize(200, 100, 1000)).toEqual({ width: 200, height: 100 });
  });
});

function pixel(r: number, g: number, b: number): Uint8ClampedArray {
  return new Uint8ClampedArray([r, g, b, 255]);
}

describe("applyScanFilter", () => {
  it("leaves original pixels untouched", () => {
    const data = pixel(10, 120, 240);
    applyScanFilter(data, "original");
    expect(Array.from(data)).toEqual([10, 120, 240, 255]);
  });

  it("makes grayscale pixels neutral", () => {
    const data = pixel(200, 40, 10);
    applyScanFilter(data, "grayscale");
    expect(data[0]).toBe(data[1]);
    expect(data[1]).toBe(data[2]);
    expect(data[3]).toBe(255);
  });

  it("pushes document paper toward white and ink toward black", () => {
    const paper = pixel(200, 200, 200);
    const ink = pixel(50, 50, 50);
    applyScanFilter(paper, "document");
    applyScanFilter(ink, "document");
    expect(paper[0]).toBe(255);
    expect(ink[0]).toBe(0);
  });

  it("increases contrast with enhance", () => {
    const dark = pixel(100, 100, 100);
    const light = pixel(150, 150, 150);
    applyScanFilter(dark, "enhance");
    applyScanFilter(light, "enhance");
    expect(light[0] - dark[0]).toBeGreaterThan(50);
    expect(dark[3]).toBe(255);
  });
});
