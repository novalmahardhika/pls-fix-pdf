import { describe, expect, it } from "vitest";

import {
  applyBackgroundEdits,
  applyBackgroundSelections,
  buildAlphaMask,
  buildRoundedPolygonPoints,
  compositeBackground,
  detectBackgroundMask,
  flattenImage,
  parseHexColor,
  snapPointToEdge,
  type BackgroundReplacement,
} from "./image-background";
import type { PixelBuffer } from "./pixels";

type Rgba = [number, number, number, number];

/** Builds a PixelBuffer from an ASCII map: "." = transparent, "#" = ink, "w" = white paper. */
function fromMap(rows: string[]): PixelBuffer {
  const height = rows.length;
  const width = rows[0]?.length ?? 0;
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    const row = rows[y] ?? "";
    for (let x = 0; x < width; x += 1) {
      const offset = (y * width + x) * 4;
      const [r, g, b, a] = pixelFor(row[x] ?? ".");
      data[offset] = r;
      data[offset + 1] = g;
      data[offset + 2] = b;
      data[offset + 3] = a;
    }
  }
  return { data, width, height };
}

function pixelFor(symbol: string): Rgba {
  if (symbol === "#") return [17, 24, 39, 255];
  if (symbol === "w") return [255, 255, 255, 255];
  if (symbol === "c") return [240, 242, 248, 255];
  if (symbol === "r") return [220, 40, 40, 255];
  return [0, 0, 0, 0];
}

function at(image: PixelBuffer, x: number, y: number): Rgba {
  const offset = (y * image.width + x) * 4;
  return [
    image.data[offset] ?? -1,
    image.data[offset + 1] ?? -1,
    image.data[offset + 2] ?? -1,
    image.data[offset + 3] ?? -1,
  ];
}

function solid(width: number, height: number, rgba: Rgba): PixelBuffer {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let offset = 0; offset < data.length; offset += 4) {
    data[offset] = rgba[0];
    data[offset + 1] = rgba[1];
    data[offset + 2] = rgba[2];
    data[offset + 3] = rgba[3];
  }
  return { data, width, height };
}

describe("parseHexColor", () => {
  it("parses long and short hex colors", () => {
    expect(parseHexColor("#ff8000")).toEqual({ r: 255, g: 128, b: 0 });
    expect(parseHexColor("#0f0")).toEqual({ r: 0, g: 255, b: 0 });
  });

  it("falls back to white for invalid values", () => {
    expect(parseHexColor("nope")).toEqual({ r: 255, g: 255, b: 255 });
  });
});

describe("detectBackgroundMask", () => {
  it("selects the border-connected background and keeps the subject", () => {
    const mask = detectBackgroundMask(
      fromMap(["wwwww", "ww#ww", "ww#ww", "wwwww"]),
      { tolerance: 10 },
    );
    expect(mask[0]).toBe(1);
    expect(mask[1 * 5 + 2]).toBe(0);
    expect(mask[2 * 5 + 2]).toBe(0);
  });

  it("does not leak into enclosed interior regions", () => {
    const mask = detectBackgroundMask(
      fromMap(["wwwww", "w###w", "w#w#w", "w###w", "wwwww"]),
      { tolerance: 10 },
    );
    // The white hole in the middle is not connected to the border.
    expect(mask[2 * 5 + 2]).toBe(0);
    expect(mask[0]).toBe(1);
  });

  it("removes near-matching colors once tolerance allows it", () => {
    const image = fromMap(["ccccc", "ccwcc", "cc#cc", "ccccc", "ccccc"]);
    const strict = detectBackgroundMask(image, { tolerance: 1 });
    expect(strict[0]).toBe(1);
    expect(strict[1 * 5 + 2]).toBe(0);
    const loose = detectBackgroundMask(image, { tolerance: 10 });
    expect(loose[1 * 5 + 2]).toBe(1);
    expect(loose[2 * 5 + 2]).toBe(0);
  });

  it("keeps a subject that touches the frame edge", () => {
    const mask = detectBackgroundMask(
      fromMap(["wwwww", "ww#ww", "ww#ww", "ww#ww", "ww#ww"]),
      { tolerance: 10 },
    );
    expect(mask[0]).toBe(1);
    expect(mask[1 * 5 + 2]).toBe(0);
    expect(mask[4 * 5 + 2]).toBe(0);
    expect(mask[4 * 5 + 0]).toBe(1);
  });

  it("treats transparent pixels as background", () => {
    const mask = detectBackgroundMask(fromMap([".#."]), { tolerance: 0 });
    expect(mask[0]).toBe(1);
    expect(mask[1]).toBe(0);
    expect(mask[2]).toBe(1);
  });
});

describe("buildAlphaMask", () => {
  const image = fromMap(["wwwww", "ww#ww", "wwwww"]);
  const mask = detectBackgroundMask(image, { tolerance: 10 });

  it("is binary without feathering", () => {
    const alpha = buildAlphaMask(image, mask, false);
    expect(alpha[0]).toBe(0);
    expect(alpha[1 * 5 + 2]).toBe(255);
  });

  it("softens the subject edge when feathering", () => {
    const alpha = buildAlphaMask(image, mask, true);
    const edge = alpha[1 * 5 + 2] ?? 0;
    expect(edge).toBeGreaterThan(0);
    expect(edge).toBeLessThan(255);
    // The single subject pixel is fully surrounded by background.
    const interiorMask = detectBackgroundMask(
      fromMap(["wwwww", "w###w", "w###w", "w###w", "wwwww"]),
      { tolerance: 10 },
    );
    const interiorAlpha = buildAlphaMask(
      fromMap(["wwwww", "w###w", "w###w", "w###w", "wwwww"]),
      interiorMask,
      true,
    );
    expect(interiorAlpha[2 * 5 + 2]).toBe(255);
  });

  it("preserves partial source alpha on subject pixels", () => {
    const translucent = fromMap(["wwwww", "ww#ww", "wwwww"]);
    translucent.data[(1 * 5 + 2) * 4 + 3] = 128;
    const alpha = buildAlphaMask(translucent, mask, false);
    expect(alpha[1 * 5 + 2]).toBe(128);
  });
});

describe("compositeBackground", () => {
  const image = fromMap(["www", "w#w", "www"]);
  const mask = detectBackgroundMask(image, { tolerance: 10 });
  const alpha = buildAlphaMask(image, mask, false);

  it("outputs transparency for background pixels", () => {
    const result = compositeBackground(image, alpha, { kind: "transparent" });
    expect(at(result, 0, 0)[3]).toBe(0);
    expect(at(result, 1, 1)).toEqual([17, 24, 39, 255]);
  });

  it("fills background pixels with a solid color", () => {
    const result = compositeBackground(image, alpha, {
      kind: "color",
      color: "#ff0000",
    });
    expect(at(result, 0, 0)).toEqual([255, 0, 0, 255]);
    expect(at(result, 1, 1)).toEqual([17, 24, 39, 255]);
  });

  it("covers the frame with a background image in cover mode", () => {
    const replacement: BackgroundReplacement = {
      kind: "image",
      image: solid(2, 2, [220, 40, 40, 255]),
      fit: "cover",
      opacity: 1,
    };
    const result = compositeBackground(image, alpha, replacement);
    expect(at(result, 0, 0)).toEqual([220, 40, 40, 255]);
    expect(at(result, 1, 1)).toEqual([17, 24, 39, 255]);
  });

  it("respects background image opacity", () => {
    const replacement: BackgroundReplacement = {
      kind: "image",
      image: solid(2, 2, [220, 40, 40, 255]),
      fit: "cover",
      opacity: 0.5,
    };
    const result = compositeBackground(image, alpha, replacement);
    expect(at(result, 0, 0)[3]).toBeGreaterThan(100);
    expect(at(result, 0, 0)[3]).toBeLessThan(150);
  });

  it("letterboxes in contain mode with transparency", () => {
    const wide = solid(6, 2, [220, 40, 40, 255]);
    const square = fromMap(["www", "www", "www"]);
    const squareMask = detectBackgroundMask(square, { tolerance: 10 });
    const squareAlpha = buildAlphaMask(square, squareMask, false);
    const result = compositeBackground(square, squareAlpha, {
      kind: "image",
      image: wide,
      fit: "contain",
      opacity: 1,
    });
    // The 6x2 image is centered as a 3x1 strip inside the 3x3 frame.
    expect(at(result, 0, 0)[3]).toBe(0);
    expect(at(result, 0, 1)[3]).toBe(255);
    expect(at(result, 0, 1)[0]).toBe(220);
    expect(at(result, 2, 1)[0]).toBe(220);
    expect(at(result, 0, 2)[3]).toBe(0);
  });
});

describe("applyBackgroundSelections", () => {
  it("marks a circular brush area as removed", () => {
    const width = 20;
    const height = 10;
    const mask = new Uint8Array(width * height);
    applyBackgroundSelections(mask, width, height, [
      {
        kind: "stroke",
        mode: "add",
        size: 0.5,
        points: [{ x: 0.5, y: 0.5 }],
      },
    ]);
    // Diameter is 50% of the 20px longer side -> 10px, radius 5 around (10, 5).
    expect(mask[5 * width + 10]).toBe(1);
    expect(mask[9 * width + 10]).toBe(1);
    expect(mask[5 * width + 15]).toBe(0);
    expect(mask[0]).toBe(0);
  });

  it("restores painted subject pixels back to the background mask", () => {
    const width = 20;
    const height = 10;
    const mask = new Uint8Array(width * height).fill(1);
    applyBackgroundSelections(mask, width, height, [
      {
        kind: "stroke",
        mode: "subtract",
        size: 0.4,
        points: [{ x: 0.5, y: 0.5 }],
      },
    ]);
    expect(mask[5 * width + 10]).toBe(0);
    expect(mask[0]).toBe(1);
  });

  it("interpolates points into a continuous brush stroke", () => {
    const width = 40;
    const height = 20;
    const mask = new Uint8Array(width * height);
    applyBackgroundSelections(mask, width, height, [
      {
        kind: "stroke",
        mode: "add",
        size: 0.15,
        points: [
          { x: 0.15, y: 0.5 },
          { x: 0.85, y: 0.5 },
        ],
      },
    ]);
    for (const x of [6, 15, 20, 25, 34]) {
      expect(mask[10 * width + x]).toBe(1);
    }
    expect(mask[0]).toBe(0);
  });

  it("applies brush strokes in order and keeps coordinates proportional on tall images", () => {
    const width = 10;
    const height = 30;
    const mask = new Uint8Array(width * height);
    applyBackgroundSelections(mask, width, height, [
      {
        kind: "stroke",
        mode: "add",
        size: 0.2,
        points: [{ x: 0.5, y: 0.25 }],
      },
      {
        kind: "stroke",
        mode: "subtract",
        size: 0.2,
        points: [{ x: 0.5, y: 0.25 }],
      },
      {
        kind: "stroke",
        mode: "add",
        size: 0.2,
        points: [{ x: 0.5, y: 0.75 }],
      },
    ]);
    expect(mask[7 * width + 5]).toBe(0);
    expect(mask[22 * width + 5]).toBe(1);
    expect(mask[22 * width + 0]).toBe(0);
    expect(mask[0]).toBe(0);
  });

  it("fills a closed polygon lasso selection using normalized coordinates", () => {
    const width = 40;
    const height = 20;
    const mask = new Uint8Array(width * height);
    applyBackgroundSelections(mask, width, height, [
      {
        kind: "polygon",
        mode: "add",
        cornerRadius: 0,
        points: [
          { x: 0.25, y: 0.25 },
          { x: 0.75, y: 0.25 },
          { x: 0.75, y: 0.75 },
          { x: 0.25, y: 0.75 },
        ],
      },
    ]);

    expect(mask[10 * width + 20]).toBe(1);
    expect(mask[5 * width + 10]).toBe(1);
    expect(mask[5 * width + 9]).toBe(0);
    expect(mask[15 * width + 20]).toBe(0);
    expect(mask[0]).toBe(0);
  });

  it("carves subtract polygons and lets later shapes override earlier ones", () => {
    const width = 10;
    const height = 10;
    const mask = new Uint8Array(width * height);
    const square = (from: number, to: number) => [
      { x: from, y: from },
      { x: to, y: from },
      { x: to, y: to },
      { x: from, y: to },
    ];
    applyBackgroundSelections(mask, width, height, [
      { kind: "polygon", mode: "add", cornerRadius: 0, points: square(0, 1) },
      {
        kind: "polygon",
        mode: "subtract",
        cornerRadius: 0,
        points: square(0.3, 0.7),
      },
      {
        kind: "polygon",
        mode: "add",
        cornerRadius: 0,
        points: square(0.4, 0.6),
      },
    ]);

    expect(mask[0]).toBe(1);
    // The subtract polygon carved a hole in the earlier selection.
    expect(mask[3 * width + 3]).toBe(0);
    // The final add polygon restored the center of that hole.
    expect(mask[4 * width + 4]).toBe(1);
    expect(mask[5 * width + 5]).toBe(1);
  });

  it("rounds polygon corners without changing the center", () => {
    const width = 20;
    const height = 20;
    const points = [
      { x: 0.2, y: 0.2 },
      { x: 0.8, y: 0.2 },
      { x: 0.8, y: 0.8 },
      { x: 0.2, y: 0.8 },
    ];
    const sharp = new Uint8Array(width * height);
    const rounded = new Uint8Array(width * height);
    applyBackgroundSelections(sharp, width, height, [
      { kind: "polygon", mode: "add", cornerRadius: 0, points },
    ]);
    applyBackgroundSelections(rounded, width, height, [
      { kind: "polygon", mode: "add", cornerRadius: 0.2, points },
    ]);

    // The sharp polygon reaches into the corner; the rounded one cuts it off.
    expect(sharp[4 * width + 4]).toBe(1);
    expect(rounded[4 * width + 4]).toBe(0);
    // The edge midpoint and center remain selected when rounded.
    expect(rounded[4 * width + 10]).toBe(1);
    expect(rounded[10 * width + 10]).toBe(1);
  });

  it("builds rounded outlines that stay normalized at different resolutions", () => {
    const points = [
      { x: 0.2, y: 0.2 },
      { x: 0.8, y: 0.2 },
      { x: 0.8, y: 0.8 },
      { x: 0.2, y: 0.8 },
    ];
    const small = buildRoundedPolygonPoints(points, 20, 20, 0.2);
    const large = buildRoundedPolygonPoints(points, 200, 200, 0.2);
    expect(small.length).toBeGreaterThan(points.length);
    expect(large).toHaveLength(small.length);
    small.forEach((point, index) => {
      expect(point.x).toBeGreaterThanOrEqual(0);
      expect(point.x).toBeLessThanOrEqual(1);
      expect(point.y).toBeGreaterThanOrEqual(0);
      expect(point.y).toBeLessThanOrEqual(1);
      expect(point.x).toBeCloseTo(large[index]?.x ?? -1, 6);
      expect(point.y).toBeCloseTo(large[index]?.y ?? -1, 6);
    });
    expect(buildRoundedPolygonPoints(points, 20, 20, 0)).toEqual(points);
  });
});

describe("applyBackgroundEdits", () => {
  it("applies staged selection strokes as removal or restore", () => {
    const width = 20;
    const height = 20;
    const mask = new Uint8Array(width * height);
    mask.fill(0);

    applyBackgroundEdits(mask, width, height, [
      {
        action: "remove",
        selections: [
          {
            kind: "stroke",
            mode: "add",
            size: 0.5,
            points: [{ x: 0.3, y: 0.5 }],
          },
          {
            kind: "stroke",
            mode: "subtract",
            size: 0.2,
            points: [{ x: 0.3, y: 0.5 }],
          },
        ],
      },
      {
        action: "restore",
        selections: [
          {
            kind: "stroke",
            mode: "add",
            size: 0.3,
            points: [{ x: 0.2, y: 0.5 }],
          },
        ],
      },
    ]);

    // Center of the first selection was deselected, so it stays untouched.
    expect(mask[10 * width + 6]).toBe(0);
    // A later restore edit brings its selected overlap back to subject (0).
    expect(mask[10 * width + 2]).toBe(0);
    // The rest of the removed ring remains background (1).
    expect(mask[10 * width + 9]).toBe(1);
  });

  it("lets later edits override earlier ones in order", () => {
    const width = 20;
    const height = 20;
    const mask = new Uint8Array(width * height).fill(1);
    applyBackgroundEdits(mask, width, height, [
      {
        action: "restore",
        selections: [
          {
            kind: "stroke",
            mode: "add",
            size: 0.3,
            points: [{ x: 0.5, y: 0.5 }],
          },
        ],
      },
      {
        action: "remove",
        selections: [
          {
            kind: "stroke",
            mode: "add",
            size: 0.3,
            points: [{ x: 0.5, y: 0.5 }],
          },
        ],
      },
    ]);
    expect(mask[10 * width + 10]).toBe(1);
  });

  it("applies polygon lasso edits as removal or restore", () => {
    const width = 10;
    const height = 10;
    const mask = new Uint8Array(width * height);
    const square = (from: number, to: number) => [
      { x: from, y: from },
      { x: to, y: from },
      { x: to, y: to },
      { x: from, y: to },
    ];
    applyBackgroundEdits(mask, width, height, [
      {
        action: "remove",
        selections: [
          {
            kind: "polygon",
            mode: "add",
            cornerRadius: 0,
            points: square(0.2, 0.8),
          },
        ],
      },
      {
        action: "restore",
        selections: [
          {
            kind: "polygon",
            mode: "add",
            cornerRadius: 0,
            points: square(0.4, 0.6),
          },
        ],
      },
    ]);

    expect(mask[2 * width + 2]).toBe(1);
    expect(mask[5 * width + 5]).toBe(0);
    expect(mask[9 * width + 9]).toBe(0);
  });
});

describe("flattenImage", () => {
  it("blends transparency onto white for opaque exports", () => {
    const result = flattenImage(
      fromMap(["w", "."]),
      { r: 255, g: 255, b: 255 },
    );
    expect(at(result, 0, 0)).toEqual([255, 255, 255, 255]);
    expect(at(result, 0, 1)).toEqual([255, 255, 255, 255]);
  });
});

describe("snapPointToEdge", () => {
  const subject = fromMap([
    "wwwwwwwwww",
    "wwwwwwwwww",
    "wwwwwwwwww",
    "ww####wwww",
    "ww####wwww",
    "ww####wwww",
    "ww####wwww",
    "wwwwwwwwww",
    "wwwwwwwwww",
  ]);

  it("snaps a point near a hard edge onto that edge", () => {
    const snapped = snapPointToEdge(
      subject,
      { x: 0.28, y: 5.5 / 9 },
      { radius: 0.3, sensitivity: 0.3 },
    );

    // The subject's left edge sits at column 2 of 10.
    expect(snapped.x).toBeCloseTo(0.2, 5);
    expect(snapped.y).toBeGreaterThanOrEqual(4 / 9);
    expect(snapped.y).toBeLessThanOrEqual(6 / 9);
  });

  it("leaves the point unchanged when no edge qualifies", () => {
    const point = { x: 0.5, y: 0.5 };
    expect(
      snapPointToEdge(solid(6, 6, [255, 255, 255, 255]), point, {
        radius: 0.5,
        sensitivity: 0.3,
      }),
    ).toEqual(point);

    // A real edge, but outside the search radius.
    expect(
      snapPointToEdge(subject, { x: 0.9, y: 0.5 }, {
        radius: 0.05,
        sensitivity: 0.3,
      }),
    ).toEqual({ x: 0.9, y: 0.5 });
  });

  it("only snaps when the gradient clears the sensitivity threshold", () => {
    // Two near-identical tones: a gradient far below a full-strength edge.
    const width = 5;
    const height = 5;
    const data = new Uint8ClampedArray(width * height * 4);
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        const offset = (y * width + x) * 4;
        const tone = y < 2 ? [240, 242, 248] : [236, 237, 241];
        data[offset] = tone[0] ?? 0;
        data[offset + 1] = tone[1] ?? 0;
        data[offset + 2] = tone[2] ?? 0;
        data[offset + 3] = 255;
      }
    }
    const faintEdge = { data, width, height };
    const point = { x: 0.5, y: 0.5 };

    expect(
      snapPointToEdge(faintEdge, point, { radius: 0.5, sensitivity: 0 }),
    ).toEqual(point);
    expect(
      snapPointToEdge(faintEdge, point, { radius: 0.5, sensitivity: 1 }).y,
    ).toBeCloseTo(2 / 5, 5);
  });

  it("snaps to alpha edges of a transparent cutout", () => {
    const cutout = fromMap([
      "........",
      "........",
      "########",
      "########",
    ]);
    const snapped = snapPointToEdge(
      cutout,
      { x: 0.4, y: 0.6 },
      { radius: 0.5, sensitivity: 0.3 },
    );

    expect(snapped.y).toBeCloseTo(2 / 4, 5);
    expect(snapped.x).toBeCloseTo(3 / 8, 5);
  });
});
