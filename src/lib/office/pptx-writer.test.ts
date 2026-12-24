import { describe, expect, it } from "vitest";
import { strFromU8, unzipSync } from "fflate";

import { buildPptx, normalizeSlideSize } from "./pptx-writer";

const JPEG_BYTES = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
const PNG_BYTES = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00,
]);

describe("normalizeSlideSize", () => {
  it("keeps valid slide sizes and preserves aspect ratio when scaling", () => {
    expect(normalizeSlideSize(720, 540)).toEqual({ width: 720, height: 540 });
    expect(normalizeSlideSize(5000, 2500)).toEqual({
      width: 4032,
      height: 2016,
    });
    expect(normalizeSlideSize(40, 400)).toEqual({ width: 72, height: 720 });
  });

  it("falls back for invalid dimensions and clamps extreme ratios", () => {
    expect(normalizeSlideSize(Number.NaN, -5)).toEqual({
      width: 720,
      height: 540,
    });
    expect(normalizeSlideSize(8000, 100)).toEqual({
      width: 4032,
      height: 72,
    });
  });
});

describe("buildPptx", () => {
  it("builds a valid pptx package with one image per slide", () => {
    const bytes = buildPptx([
      {
        width: 720,
        height: 540,
        image: { type: "jpg", bytes: JPEG_BYTES, width: 1440, height: 1080 },
      },
      {
        width: 1440,
        height: 540,
        image: { type: "png", bytes: PNG_BYTES, width: 2880, height: 1080 },
      },
    ]);
    const files = unzipSync(bytes);

    expect(Object.keys(files).sort()).toEqual(
      [
        "[Content_Types].xml",
        "_rels/.rels",
        "ppt/_rels/presentation.xml.rels",
        "ppt/media/image1.jpg",
        "ppt/media/image2.png",
        "ppt/presentation.xml",
        "ppt/slideLayouts/_rels/slideLayout1.xml.rels",
        "ppt/slideLayouts/slideLayout1.xml",
        "ppt/slideMasters/_rels/slideMaster1.xml.rels",
        "ppt/slideMasters/slideMaster1.xml",
        "ppt/slides/_rels/slide1.xml.rels",
        "ppt/slides/_rels/slide2.xml.rels",
        "ppt/slides/slide1.xml",
        "ppt/slides/slide2.xml",
        "ppt/theme/theme1.xml",
      ].sort(),
    );

    expect(files["ppt/media/image1.jpg"]).toEqual(JPEG_BYTES);
    expect(files["ppt/media/image2.png"]).toEqual(PNG_BYTES);

    const presentation = strFromU8(
      files["ppt/presentation.xml"] ?? new Uint8Array(),
    );
    expect(presentation).toContain('cx="9144000"');
    expect(presentation).toContain('cy="6858000"');
    expect(presentation).toContain('<p:sldId id="256" r:id="rId2"/>');
    expect(presentation).toContain('<p:sldId id="257" r:id="rId3"/>');

    const firstSlide = strFromU8(
      files["ppt/slides/slide1.xml"] ?? new Uint8Array(),
    );
    expect(firstSlide).toContain('r:embed="rId2"');
    expect(firstSlide).toContain('x="0" y="0"');
    expect(firstSlide).toContain('cx="9144000" cy="6858000"');

    const secondSlide = strFromU8(
      files["ppt/slides/slide2.xml"] ?? new Uint8Array(),
    );
    // 2.67:1 page fitted into a 4:3 slide is centered vertically.
    expect(secondSlide).toContain('x="0" y="1714500"');
    expect(secondSlide).toContain('cx="9144000" cy="3429000"');

    const contentTypes = strFromU8(
      files["[Content_Types].xml"] ?? new Uint8Array(),
    );
    expect(contentTypes).toContain('Extension="jpg"');
    expect(contentTypes).toContain('Extension="png"');
    expect(contentTypes).toContain("/ppt/slides/slide2.xml");
  });

  it("rejects an empty slide list", () => {
    expect(() => buildPptx([])).toThrow(/at least one page/);
  });
});
