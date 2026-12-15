import { describe, expect, it } from "vitest";

import {
  clampSignatureCenter,
  displayedPageSize,
  normalizePageRotation,
  signatureDrawRect,
} from "./signature-placement";

const image = { width: 200, height: 100 };
const portrait = { width: 600, height: 800 };

function pdfCenterOfDraw(rect: {
  x: number;
  y: number;
  width: number;
  height: number;
  rotation: number;
}) {
  const radians = (rect.rotation * Math.PI) / 180;
  const cos = Math.cos(radians);
  const sin = Math.sin(radians);
  const localCenterX = rect.width / 2;
  const localCenterY = rect.height / 2;
  return {
    x: rect.x + localCenterX * cos - localCenterY * sin,
    y: rect.y + localCenterX * sin + localCenterY * cos,
  };
}

describe("normalizePageRotation", () => {
  it.each([
    [0, 0],
    [90, 90],
    [180, 180],
    [270, 270],
    [360, 0],
    [450, 90],
    [-90, 270],
    [-180, 180],
  ])("normalizes %i to %i", (input, expected) => {
    expect(normalizePageRotation(input)).toBe(expected);
  });
});

describe("displayedPageSize", () => {
  it("keeps width and height for upright pages", () => {
    expect(displayedPageSize(600, 800, 0)).toEqual({
      width: 600,
      height: 800,
    });
    expect(displayedPageSize(600, 800, 180)).toEqual({
      width: 600,
      height: 800,
    });
  });

  it("swaps width and height for quarter turns", () => {
    expect(displayedPageSize(600, 800, 90)).toEqual({
      width: 800,
      height: 600,
    });
    expect(displayedPageSize(600, 800, 270)).toEqual({
      width: 800,
      height: 600,
    });
    expect(displayedPageSize(600, 800, -90)).toEqual({
      width: 800,
      height: 600,
    });
  });
});

describe("clampSignatureCenter", () => {
  it("leaves an interior center untouched", () => {
    expect(
      clampSignatureCenter({
        xRatio: 0.4,
        yRatio: 0.6,
        widthRatio: 0.25,
        page: portrait,
        image,
      }),
    ).toEqual({ xRatio: 0.4, yRatio: 0.6 });
  });

  it("clamps centers to keep the signature inside the page", () => {
    const heightRatio = (0.25 * 600) / 2 / 800;
    expect(
      clampSignatureCenter({
        xRatio: -1,
        yRatio: -1,
        widthRatio: 0.25,
        page: portrait,
        image,
      }),
    ).toEqual({ xRatio: 0.125, yRatio: heightRatio / 2 });

    expect(
      clampSignatureCenter({
        xRatio: 2,
        yRatio: 2,
        widthRatio: 0.25,
        page: portrait,
        image,
      }),
    ).toEqual({ xRatio: 0.875, yRatio: 1 - heightRatio / 2 });
  });

  it("adapts vertical clamping to landscape pages and image aspect", () => {
    const landscape = { width: 800, height: 600 };
    const tallImage = { width: 100, height: 300 };
    expect(
      clampSignatureCenter({
        xRatio: 0.5,
        yRatio: 0,
        widthRatio: 0.2,
        page: landscape,
        image: tallImage,
      }),
    ).toEqual({ xRatio: 0.5, yRatio: 0.4 });
  });

  it("centers a signature wider than the page and clamps the remaining axis", () => {
    expect(
      clampSignatureCenter({
        xRatio: 0.1,
        yRatio: 0.9,
        widthRatio: 1.2,
        page: portrait,
        image,
      }),
    ).toEqual({ xRatio: 0.5, yRatio: 0.775 });
  });
});

describe("signatureDrawRect", () => {
  const input = {
    pageWidth: 600,
    pageHeight: 800,
    xRatio: 0.2,
    yRatio: 0.3,
    widthRatio: 0.25,
    imageWidth: image.width,
    imageHeight: image.height,
  };

  it("maps an upright page", () => {
    expect(signatureDrawRect({ ...input, rotation: 0 })).toEqual({
      x: 45,
      y: 522.5,
      width: 150,
      height: 75,
      rotation: 0,
    });
  });

  it("maps a page rotated 90 degrees clockwise", () => {
    expect(signatureDrawRect({ ...input, rotation: 90 })).toEqual({
      x: 230,
      y: 60,
      width: 200,
      height: 100,
      rotation: 90,
    });
  });

  it("maps a page rotated 180 degrees", () => {
    expect(signatureDrawRect({ ...input, rotation: 180 })).toEqual({
      x: 555,
      y: 277.5,
      width: 150,
      height: 75,
      rotation: 180,
    });
  });

  it("maps a page rotated 270 degrees clockwise", () => {
    expect(signatureDrawRect({ ...input, rotation: 270 })).toEqual({
      x: 370,
      y: 740,
      width: 200,
      height: 100,
      rotation: 270,
    });
  });

  it.each([0, 90, 180, 270])(
    "draws the signature center at the requested displayed position after %i degree rotation",
    (rotation) => {
      const pageWidth = 600;
      const pageHeight = 800;
      const display = displayedPageSize(pageWidth, pageHeight, rotation);
      const centerX = input.xRatio * display.width;
      const centerY = input.yRatio * display.height;
      const rect = signatureDrawRect({ ...input, rotation });
      const center = pdfCenterOfDraw(rect);

      const displayed =
        rotation === 0
          ? { x: center.x, y: pageHeight - center.y }
          : rotation === 90
            ? { x: center.y, y: center.x }
            : rotation === 180
              ? { x: pageWidth - center.x, y: center.y }
              : { x: pageHeight - center.y, y: pageWidth - center.x };

      expect(displayed.x).toBeCloseTo(centerX, 6);
      expect(displayed.y).toBeCloseTo(centerY, 6);
      expect(rect.x).toBeGreaterThanOrEqual(0);
      expect(rect.y).toBeGreaterThanOrEqual(0);
    },
  );

  it("clamps edge placements on every rotation", () => {
    for (const rotation of [0, 90, 180, 270]) {
      const rect = signatureDrawRect({
        ...input,
        rotation,
        xRatio: -4,
        yRatio: 4,
      });
      const display = displayedPageSize(input.pageWidth, input.pageHeight, rotation);
      const center = pdfCenterOfDraw(rect);
      const displayed =
        rotation === 0
          ? { x: center.x, y: input.pageHeight - center.y }
          : rotation === 90
            ? { x: center.y, y: center.x }
            : rotation === 180
              ? { x: input.pageWidth - center.x, y: center.y }
              : { x: input.pageHeight - center.y, y: input.pageWidth - center.x };
      expect(displayed.x).toBeCloseTo(rect.width / 2, 6);
      expect(displayed.y).toBeCloseTo(display.height - rect.height / 2, 6);
    }
  });

  it("uses displayed page width for scaling on landscape pages", () => {
    const landscape = {
      ...input,
      pageWidth: 800,
      pageHeight: 600,
      rotation: 90,
      xRatio: 0.5,
      yRatio: 0.5,
    };
    const rect = signatureDrawRect(landscape);
    expect(rect.width).toBeCloseTo(0.25 * 600, 6);
    expect(rect.height).toBeCloseTo((0.25 * 600) / 2, 6);
  });

  it("handles negative and full-turn rotations like their normalized values", () => {
    expect(signatureDrawRect({ ...input, rotation: -90 })).toEqual(
      signatureDrawRect({ ...input, rotation: 270 }),
    );
    expect(signatureDrawRect({ ...input, rotation: 450 })).toEqual(
      signatureDrawRect({ ...input, rotation: 90 }),
    );
  });
});
