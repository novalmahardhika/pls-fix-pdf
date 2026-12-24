import { describe, expect, it } from "vitest";
import { strToU8, zipSync } from "fflate";

import { parsePptx } from "./pptx-reader";

const REL_NS =
  'xmlns="http://schemas.openxmlformats.org/package/2006/relationships"';

function rels(entries: Array<[string, string, string]>): string {
  return [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    `<Relationships ${REL_NS}>`,
    ...entries.map(
      ([id, type, target]) =>
        `<Relationship Id="${id}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/${type}" Target="${target}"/>`,
    ),
    "</Relationships>",
  ].join("");
}

const THEME_XML = [
  '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
  '<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="Test">',
  "<a:themeElements>",
  '<a:clrScheme name="Test">',
  '<a:dk1><a:sysClr val="windowText" lastClr="000000"/></a:dk1>',
  '<a:lt1><a:sysClr val="window" lastClr="FFFFFF"/></a:lt1>',
  '<a:accent1><a:srgbClr val="204060"/></a:accent1>',
  "</a:clrScheme>",
  '<a:fontScheme name="Test">',
  '<a:majorFont><a:latin typeface="Georgia"/></a:majorFont>',
  '<a:minorFont><a:latin typeface="Courier New"/></a:minorFont>',
  "</a:fontScheme>",
  "</a:themeElements>",
  "</a:theme>",
].join("");

const MASTER_XML = [
  '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
  '<p:sldMaster xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">',
  "<p:cSld><p:bg><p:bgPr><a:solidFill><a:srgbClr val=\"F0F0F0\"/></a:solidFill></p:bgPr></p:bg>",
  "<p:spTree>",
  "<p:sp>",
  '<p:nvSpPr><p:cNvPr id="2" name="Master bar"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr>',
  '<p:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="127000" cy="254000"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:solidFill><a:schemeClr val="accent1"/></a:solidFill></p:spPr>',
  "</p:sp>",
  "</p:spTree></p:cSld>",
  '<p:clrMap bg1="lt1" tx1="dk1" accent1="accent1"/>',
  "<p:txStyles>",
  '<p:titleStyle><a:lvl1pPr><a:defRPr sz="4400" b="1"/></a:lvl1pPr></p:titleStyle>',
  '<p:bodyStyle><a:lvl1pPr><a:defRPr sz="2000"/></a:lvl1pPr></p:bodyStyle>',
  "</p:txStyles>",
  "</p:sldMaster>",
].join("");

const LAYOUT_XML = [
  '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
  '<p:sldLayout xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">',
  '<p:cSld name="Title Only"><p:spTree>',
  "<p:sp>",
  '<p:nvSpPr><p:cNvPr id="2" name="Title"/><p:cNvSpPr/><p:nvPr><p:ph type="title"/></p:nvPr></p:nvSpPr>',
  '<p:spPr><a:xfrm><a:off x="457200" y="274320"/><a:ext cx="8229600" cy="1143000"/></a:xfrm></p:spPr>',
  "</p:sp>",
  "</p:spTree></p:cSld>",
  "</p:sldLayout>",
].join("");

const SLIDE_XML = [
  '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
  '<p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">',
  "<p:cSld>",
  '<p:bg><p:bgPr><a:solidFill><a:schemeClr val="accent1"><a:lumMod val="50000"/></a:schemeClr></a:solidFill></p:bgPr></p:bg>',
  "<p:spTree>",
  // Title placeholder inherits its geometry and style from master/layout.
  "<p:sp>",
  '<p:nvSpPr><p:cNvPr id="2" name="Title"/><p:cNvSpPr/><p:nvPr><p:ph type="title"/></p:nvPr></p:nvSpPr>',
  "<p:spPr/>",
  "<p:txBody><a:bodyPr/><a:lstStyle/><a:p><a:r><a:rPr lang=\"en-US\"/><a:t>Quarterly Review</a:t></a:r></a:p></p:txBody>",
  "</p:sp>",
  // Text box with runs, line break, formatting, spacing.
  "<p:sp>",
  '<p:nvSpPr><p:cNvPr id="3" name="Body"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr>',
  '<p:spPr><a:xfrm><a:off x="127000" y="254000"/><a:ext cx="2540000" cy="1270000"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:solidFill><a:srgbClr val="FFFFFF"/></a:solidFill></p:spPr>',
  "<p:txBody><a:bodyPr anchor=\"ctr\"/><a:lstStyle/>",
  '<a:p><a:pPr algn="ctr"><a:lnSpc><a:spcPct val="150000"/></a:lnSpc><a:spcBef><a:spcPts val="600"/></a:spcBef></a:pPr>',
  '<a:r><a:rPr sz="1800" b="1" i="1" u="sng"><a:solidFill><a:srgbClr val="FF0000"/></a:solidFill><a:latin typeface="Georgia"/></a:rPr><a:t>Hello</a:t></a:r>',
  "<a:br/>",
  '<a:r><a:rPr sz="1200"/><a:t>World</a:t></a:r>',
  "</a:p></p:txBody>",
  "</p:sp>",
  // Picture with crop and opacity.
  "<p:pic>",
  '<p:nvPicPr><p:cNvPr id="4" name="Photo"/><p:cNvPicPr/><p:nvPr/></p:nvPicPr>',
  '<p:blipFill><a:blip r:embed="rId2"><a:alphaModFix amt="50000"/></a:blip><a:srcRect l="10000"/><a:stretch><a:fillRect/></a:stretch></p:blipFill>',
  '<p:spPr><a:xfrm><a:off x="317500" y="508000"/><a:ext cx="1270000" cy="635000"/></a:xfrm></p:spPr>',
  "</p:pic>",
  // Table.
  "<p:graphicFrame>",
  '<p:nvGraphicFramePr><p:cNvPr id="5" name="Table"/><p:cNvGraphicFramePr/><p:nvPr/></p:nvGraphicFramePr>',
  '<p:xfrm><a:off x="0" y="0"/><a:ext cx="9144000" cy="914400"/></p:xfrm>',
  '<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/table">',
  "<a:tbl><a:tblGrid><a:gridCol w=\"4572000\"/><a:gridCol w=\"4572000\"/></a:tblGrid>",
  "<a:tr h=\"457200\">",
  "<a:tc><a:txBody><a:bodyPr/><a:lstStyle/><a:p><a:r><a:rPr b=\"1\"/><a:t>Name</a:t></a:r></a:p></a:txBody><a:tcPr><a:solidFill><a:srgbClr val=\"EEEEEE\"/></a:solidFill></a:tcPr></a:tc>",
  "<a:tc><a:txBody><a:bodyPr/><a:lstStyle/><a:p><a:r><a:t>Value</a:t></a:r></a:p></a:txBody></a:tc>",
  "</a:tr>",
  "<a:tr h=\"457200\">",
  "<a:tc><a:txBody><a:bodyPr/><a:lstStyle/><a:p><a:r><a:t>One</a:t></a:r></a:p></a:txBody></a:tc>",
  "<a:tc><a:txBody><a:bodyPr/><a:lstStyle/><a:p><a:r><a:t>Two</a:t></a:r></a:p></a:txBody></a:tc>",
  "</a:tr>",
  "</a:tbl></a:graphicData></a:graphic>",
  "</p:graphicFrame>",
  // Connector.
  "<p:cxnSp>",
  '<p:nvCxnSpPr><p:cNvPr id="6" name="Line"/><p:cNvCxnSpPr/><p:nvPr/></p:nvCxnSpPr>',
  '<p:spPr><a:xfrm><a:off x="127000" y="127000"/><a:ext cx="1270000" cy="0"/></a:xfrm><a:prstGeom prst="line"><a:avLst/></a:prstGeom><a:ln w="25400"><a:solidFill><a:srgbClr val="00AA00"/></a:solidFill></a:ln></p:spPr>',
  "</p:cxnSp>",
  // Unsupported chart graphic frame.
  "<p:graphicFrame>",
  '<p:nvGraphicFramePr><p:cNvPr id="7" name="Chart"/><p:cNvGraphicFramePr/><p:nvPr/></p:nvGraphicFramePr>',
  '<p:xfrm><a:off x="0" y="0"/><a:ext cx="1270000" cy="1270000"/></p:xfrm>',
  '<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/chart"/></a:graphic>',
  "</p:graphicFrame>",
  "</p:spTree></p:cSld>",
  "<p:transition/>",
  "</p:sld>",
].join("");

interface PptxOptions {
  slideXml?: string;
  slideRels?: string;
  presentationXml?: string;
  media?: Record<string, Uint8Array>;
  omitSlides?: string[];
}

function makePptx(options: PptxOptions = {}): Uint8Array {
  const slideXml = options.slideXml ?? SLIDE_XML;
  const files: Record<string, Uint8Array> = {
    "[Content_Types].xml": strToU8(
      '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>',
    ),
    "_rels/.rels": strToU8(rels([["rId1", "officeDocument", "ppt/presentation.xml"]])),
    "ppt/presentation.xml": strToU8(
      options.presentationXml ??
        [
          '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
          '<p:presentation xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">',
          '<p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst>',
          '<p:sldIdLst><p:sldId id="256" r:id="rId2"/></p:sldIdLst>',
          '<p:sldSz cx="12192000" cy="6858000"/>',
          "</p:presentation>",
        ].join(""),
    ),
    "ppt/_rels/presentation.xml.rels": strToU8(
      rels([
        ["rId1", "slideMaster", "slideMasters/slideMaster1.xml"],
        ["rId2", "slide", "slides/slide1.xml"],
      ]),
    ),
    "ppt/theme/theme1.xml": strToU8(THEME_XML),
    "ppt/slideMasters/slideMaster1.xml": strToU8(MASTER_XML),
    "ppt/slideMasters/_rels/slideMaster1.xml.rels": strToU8(
      rels([
        ["rId1", "slideLayout", "../slideLayouts/slideLayout1.xml"],
        ["rId2", "theme", "../theme/theme1.xml"],
      ]),
    ),
    "ppt/slideLayouts/slideLayout1.xml": strToU8(LAYOUT_XML),
    "ppt/slideLayouts/_rels/slideLayout1.xml.rels": strToU8(
      rels([["rId1", "slideMaster", "../slideMasters/slideMaster1.xml"]]),
    ),
    "ppt/slides/slide1.xml": strToU8(slideXml),
    "ppt/slides/_rels/slide1.xml.rels": strToU8(
      options.slideRels ??
        rels([
          ["rId1", "slideLayout", "../slideLayouts/slideLayout1.xml"],
          ["rId2", "image", "../media/image1.jpg"],
        ]),
    ),
    "ppt/media/image1.jpg": new Uint8Array([
      0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46,
    ]),
    ...options.media,
  };
  for (const path of options.omitSlides ?? []) delete files[path];
  return zipSync(files);
}

describe("parsePptx", () => {
  it("reads slide size, background, placeholders, shapes, images, tables, and warnings", () => {
    const presentation = parsePptx(makePptx());

    expect(presentation.width).toBe(960);
    expect(presentation.height).toBe(540);
    expect(presentation.slides).toHaveLength(1);
    expect(presentation.warnings).toContain(
      "Animations and transitions were skipped.",
    );
    expect(presentation.warnings).toContain("Charts were skipped.");

    const slide = presentation.slides[0];
    expect(slide?.background).toBe("#102030");

    // Master bar, title placeholder, body shape, picture, table, connector.
    expect(slide?.elements).toHaveLength(6);
    const [masterBar, title, body, picture, table, connector] =
      slide?.elements ?? [];

    expect(masterBar).toMatchObject({
      kind: "shape",
      shape: "rect",
      box: { x: 0, y: 0, width: 10, height: 20 },
      fill: { color: "#204060" },
    });

    expect(title).toMatchObject({
      kind: "shape",
      shape: "rect",
      box: { x: 36, y: 21.6, width: 648, height: 90 },
      text: {
        paragraphs: [
          {
            runs: [
              {
                text: "Quarterly Review",
                bold: true,
                fontSize: 44,
                fontFamily: "serif",
              },
            ],
          },
        ],
      },
    });

    expect(body).toMatchObject({
      kind: "shape",
      shape: "rect",
      box: { x: 10, y: 20, width: 200, height: 100 },
      fill: { color: "#FFFFFF" },
      text: {
        verticalAnchor: "middle",
        paragraphs: [
          {
            alignment: "center",
            lineSpacingPct: 150,
            spaceBeforePt: 6,
            runs: [
              {
                text: "Hello",
                bold: true,
                italic: true,
                underline: true,
                fontSize: 18,
                color: "#FF0000",
                fontFamily: "serif",
              },
              { text: "\n" },
              { text: "World", fontSize: 12, fontFamily: "mono" },
            ],
          },
        ],
      },
    });

    expect(picture).toMatchObject({
      kind: "image",
      box: { x: 25, y: 40, width: 100, height: 50 },
      crop: { left: 0.1, top: 0, right: 0, bottom: 0 },
      opacity: 0.5,
    });
    expect(presentation.media).toHaveLength(1);
    expect(presentation.media[0]).toMatchObject({
      id: picture?.kind === "image" ? picture.mediaId : "",
      type: "jpg",
    });

    expect(table).toMatchObject({
      kind: "table",
      box: { x: 0, y: 0, width: 720, height: 72 },
      columns: [360, 360],
      rows: [
        {
          height: 36,
          cells: [
            {
              text: {
                paragraphs: [{ runs: [{ text: "Name", bold: true }] }],
              },
              fill: { color: "#EEEEEE" },
            },
            {
              text: {
                paragraphs: [{ runs: [{ text: "Value" }] }],
              },
            },
          ],
        },
        {
          height: 36,
          cells: [
            { text: { paragraphs: [{ runs: [{ text: "One" }] }] } },
            { text: { paragraphs: [{ runs: [{ text: "Two" }] }] } },
          ],
        },
      ],
    });

    expect(connector).toMatchObject({
      kind: "shape",
      shape: "line",
      box: { x: 10, y: 10, width: 100, height: 0 },
      stroke: { color: "#00AA00", width: 2 },
    });
  });

  it("applies nested group transforms to child shapes", () => {
    const groupSlide = [
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
      '<p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">',
      "<p:cSld><p:spTree>",
      "<p:grpSp>",
      '<p:nvGrpSpPr><p:cNvPr id="2" name="Group"/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>',
      '<p:grpSpPr><a:xfrm><a:off x="1270000" y="635000"/><a:ext cx="2540000" cy="1270000"/><a:chOff x="0" y="0"/><a:chExt cx="1270000" cy="1270000"/></a:xfrm></p:grpSpPr>',
      "<p:sp>",
      '<p:nvSpPr><p:cNvPr id="3" name="Child"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr>',
      '<p:spPr><a:xfrm><a:off x="127000" y="254000"/><a:ext cx="381000" cy="508000"/></a:xfrm><a:prstGeom prst="ellipse"><a:avLst/></a:prstGeom><a:solidFill><a:srgbClr val="123456"/></a:solidFill></p:spPr>',
      "</p:sp>",
      "</p:grpSp>",
      "</p:spTree></p:cSld>",
      "</p:sld>",
    ].join("");

    const presentation = parsePptx(makePptx({ slideXml: groupSlide }));
    const elements = presentation.slides[0]?.elements ?? [];
    // Master bar first, then the grouped child.
    const child = elements[1];
    expect(child).toMatchObject({
      kind: "shape",
      shape: "ellipse",
      box: { x: 120, y: 70, width: 60, height: 40 },
      fill: { color: "#123456" },
    });
  });

  it("warns when media uses an unsupported format", () => {
    const presentation = parsePptx(
      makePptx({
        media: {
          "ppt/media/image1.jpg": new Uint8Array([0x47, 0x49, 0x46, 0x38]),
        },
      }),
    );
    expect(presentation.media).toHaveLength(0);
    expect(presentation.warnings).toContain(
      "Some images used unsupported formats and were skipped.",
    );
    expect(
      presentation.slides[0]?.elements.some((element) => element.kind === "image"),
    ).toBe(false);
  });

  it("rejects invalid, encrypted, incomplete, and empty files", () => {
    expect(() => parsePptx(strToU8("not a zip"))).toThrow(
      /not a valid \.pptx/,
    );
    expect(() =>
      parsePptx(new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1])),
    ).toThrow(/Password-protected/);
    expect(() =>
      parsePptx(zipSync({ "word/document.xml": strToU8("<w:document/>") })),
    ).toThrow(/not a valid \.pptx/);
    expect(() =>
      parsePptx(
        makePptx({
          presentationXml:
            '<?xml version="1.0"?><p:presentation xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"><p:sldIdLst/></p:presentation>',
        }),
      ),
    ).toThrow(/no slides/);
    expect(() =>
      parsePptx(makePptx({ omitSlides: ["ppt/slides/slide1.xml"] })),
    ).toThrow(/damaged or incomplete/);
  });
});
