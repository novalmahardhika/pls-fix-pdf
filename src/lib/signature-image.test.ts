import { describe, expect, it } from "vitest";

import {
  decodeSignatureImage,
  hasTransparentPixel,
  prepareSignatureImage,
  removeWhiteBackground,
  trimTransparentBounds,
  type PixelBuffer,
} from "./signature-image";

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
  if (symbol === "g") return [150, 160, 170, 255];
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

describe("hasTransparentPixel", () => {
  it("is false for fully opaque images", () => {
    expect(hasTransparentPixel(fromMap(["ww", "##"]))).toBe(false);
  });

  it("detects any pixel below full alpha", () => {
    expect(hasTransparentPixel(fromMap(["w.", "##"]))).toBe(true);
  });
});

describe("removeWhiteBackground", () => {
  it("clears near-white paper and keeps dark ink", () => {
    const result = removeWhiteBackground(fromMap(["w#"]));
    expect(at(result, 0, 0)[3]).toBe(0);
    expect(at(result, 1, 0)).toEqual([17, 24, 39, 255]);
  });

  it("softens mid-light edges instead of a hard cut", () => {
    const light: PixelBuffer = {
      data: new Uint8ClampedArray([232, 232, 232, 255]),
      width: 1,
      height: 1,
    };
    const alpha = at(removeWhiteBackground(light), 0, 0)[3];
    expect(alpha).toBeGreaterThan(0);
    expect(alpha).toBeLessThan(255);
  });

  it("leaves fully transparent pixels alone", () => {
    const result = removeWhiteBackground(fromMap(["."]));
    expect(at(result, 0, 0)[3]).toBe(0);
  });

  it("does not mutate the source buffer", () => {
    const source = fromMap(["w"]);
    removeWhiteBackground(source);
    expect(at(source, 0, 0)[3]).toBe(255);
  });
});

describe("trimTransparentBounds", () => {
  it("crops empty borders around the ink", () => {
    const trimmed = trimTransparentBounds(
      fromMap([
        ".....",
        "..#..",
        "..#..",
        ".....",
      ]),
    );
    expect(trimmed?.width).toBe(1);
    expect(trimmed?.height).toBe(2);
    expect(at(trimmed as PixelBuffer, 0, 0)[3]).toBe(255);
  });

  it("returns the input when there is nothing to trim", () => {
    const source = fromMap(["##", "##"]);
    expect(trimTransparentBounds(source)).toBe(source);
  });

  it("returns null when the image is fully transparent", () => {
    expect(trimTransparentBounds(fromMap(["...", "..."]))).toBeNull();
  });
});

describe("prepareSignatureImage", () => {
  it("removes a white background and trims to the signature", () => {
    const prepared = prepareSignatureImage(
      fromMap([
        "wwwww",
        "w##ww",
        "w##ww",
        "wwwww",
      ]),
      { removeWhiteBackground: true },
    );
    expect(prepared).not.toBeNull();
    expect(prepared?.width).toBe(2);
    expect(prepared?.height).toBe(2);
  });

  it("keeps a solid background when white removal is off", () => {
    const prepared = prepareSignatureImage(
      fromMap([
        "wwwww",
        "w##ww",
        "w##ww",
        "wwwww",
      ]),
      { removeWhiteBackground: false },
    );
    expect(prepared?.width).toBe(5);
    expect(prepared?.height).toBe(4);
  });

  it("trims transparent padding on PNG uploads that keep their alpha", () => {
    const prepared = prepareSignatureImage(
      fromMap([
        ".....",
        "..#..",
        ".....",
      ]),
      { removeWhiteBackground: false },
    );
    expect(prepared?.width).toBe(1);
    expect(prepared?.height).toBe(1);
  });

  it("preserves the drawn aspect ratio", () => {
    const prepared = prepareSignatureImage(
      fromMap([
        "......",
        ".#....",
        ".###..",
        "......",
      ]),
      { removeWhiteBackground: true },
    );
    expect(prepared).toMatchObject({ width: 3, height: 2 });
  });

  it("rejects a blank white image once the background is removed", () => {
    expect(
      prepareSignatureImage(fromMap(["www", "www"]), {
        removeWhiteBackground: true,
      }),
    ).toBeNull();
  });
});

describe("decodeSignatureImage", () => {
  it("rejects unsupported files before decoding", async () => {
    const file = new File([new Uint8Array([1, 2, 3])], "signature.gif", {
      type: "image/gif",
    });
    await expect(decodeSignatureImage(file)).rejects.toThrow(
      /JPG, PNG, or WebP/,
    );
  });
});
