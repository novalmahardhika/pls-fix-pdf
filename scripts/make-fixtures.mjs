import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { deflateSync } from "node:zlib";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { strToU8, zipSync } from "fflate";

const output = path.join(process.cwd(), "e2e", "fixtures");
await mkdir(output, { recursive: true });

async function makeSample(name, pageCount, sizes) {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (let index = 0; index < pageCount; index += 1) {
    const [width, height] = sizes[index % sizes.length];
    const page = doc.addPage([width, height]);
    page.drawText(`Sample page ${index + 1}`, {
      x: 56,
      y: height - 84,
      size: 24,
      font,
      color: rgb(0.1, 0.1, 0.1),
    });
    page.drawText(name, {
      x: 56,
      y: height - 116,
      size: 12,
      font,
      color: rgb(0.35, 0.35, 0.35),
    });
  }
  await writeFile(path.join(output, name), await doc.save());
}

async function makeForm(name) {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const page = doc.addPage([595, 842]);
  page.drawText("Application form", {
    x: 56,
    y: 760,
    size: 22,
    font,
    color: rgb(0.1, 0.1, 0.1),
  });

  const form = doc.getForm();

  const fullName = form.createTextField("fullName");
  fullName.addToPage(page, { x: 56, y: 690, width: 240, height: 24 });

  const agree = form.createCheckBox("agree");
  agree.addToPage(page, { x: 56, y: 640, width: 16, height: 16 });

  const color = form.createDropdown("color");
  color.addOptions(["Red", "Green", "Blue"]);
  color.addToPage(page, { x: 56, y: 590, width: 150, height: 24 });

  await writeFile(path.join(output, name), await doc.save());
}

const CRC_TABLE = Array.from({ length: 256 }, (_, index) => {
  let value = index;
  for (let bit = 0; bit < 8; bit += 1) {
    value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
  }
  return value >>> 0;
});

function crc32(buffer) {
  let crc = 0xffffffff;
  for (const byte of buffer) {
    crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length, 0);
  const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body), 0);
  return Buffer.concat([length, body, crc]);
}

function makePng(width, height, stripe) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8; // bit depth
  header[9] = 2; // truecolor RGB
  const raw = Buffer.alloc((width * 3 + 1) * height);
  for (let y = 0; y < height; y += 1) {
    const row = y * (width * 3 + 1);
    raw[row] = 0; // no filter
    for (let x = 0; x < width; x += 1) {
      const offset = row + 1 + x * 3;
      const accent = (x + y) % 32 < 8;
      raw[offset] = accent ? stripe[0] : 244;
      raw[offset + 1] = accent ? stripe[1] : 245;
      raw[offset + 2] = accent ? stripe[2] : 248;
    }
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk("IHDR", header),
    pngChunk("IDAT", deflateSync(raw)),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
}

// Valid 1x1 baseline JPEG fixture for image conversion tests.
const jpegBase64 =
  "/9j/4AAQSkZJRgABAQEAYABgAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/2wBDAQkJCQwLDBgNDRgyIRwhMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjL/wAARCAABAAEDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwD3+iiigD//2Q==";

function makeDocxFixture() {
  const documentXml = [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">',
    "<w:body>",
    '<w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>Quarterly report</w:t></w:r></w:p>',
    "<w:p><w:r><w:rPr><w:b/></w:rPr><w:t>Bold intro</w:t></w:r><w:r><w:t xml:space=\"preserve\"> with normal text.</w:t></w:r></w:p>",
    '<w:p><w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr></w:pPr><w:r><w:t>First item</w:t></w:r></w:p>',
    '<w:p><w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr></w:pPr><w:r><w:t>Second item</w:t></w:r></w:p>',
    "<w:tbl>",
    "<w:tr><w:tc><w:p><w:r><w:rPr><w:b/></w:rPr><w:t>Metric</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:rPr><w:b/></w:rPr><w:t>Value</w:t></w:r></w:p></w:tc></w:tr>",
    "<w:tr><w:tc><w:p><w:r><w:t>Revenue</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>42</w:t></w:r></w:p></w:tc></w:tr>",
    "</w:tbl>",
    "<w:p><w:r><w:t>Closing paragraph for the generated PDF fixture.</w:t></w:r></w:p>",
    '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/></w:sectPr>',
    "</w:body>",
    "</w:document>",
  ].join("");

  const contentTypes = [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">',
    '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>',
    '<Default Extension="xml" ContentType="application/xml"/>',
    '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>',
    "</Types>",
  ].join("");
  const rootRels = [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">',
    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>',
    "</Relationships>",
  ].join("");

  return zipSync(
    {
      "[Content_Types].xml": strToU8(contentTypes),
      "_rels/.rels": strToU8(rootRels),
      "word/document.xml": strToU8(documentXml),
    },
    { level: 6 },
  );
}

await makeSample("sample-3p.pdf", 3, [
  [595, 842],
  [842, 595],
  [595, 842],
]);
await makeSample("sample-5p.pdf", 5, [[595, 842]]);
await makeForm("sample-form.pdf");

function makeSignaturePng(width, height, transparentBackground) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8; // bit depth
  header[9] = 6; // truecolor with alpha
  const raw = Buffer.alloc((width * 4 + 1) * height);
  const pad = 16;
  for (let y = 0; y < height; y += 1) {
    const row = y * (width * 4 + 1);
    raw[row] = 0; // no filter
    for (let x = 0; x < width; x += 1) {
      const offset = row + 1 + x * 4;
      const inside =
        x >= pad &&
        x < width - pad &&
        y >= pad &&
        y < height - pad;
      const ink =
        inside &&
        Math.abs((x - pad) / (width - pad * 2) - (y - pad) / (height - pad * 2)) <
          0.14;
      if (ink) {
        raw[offset] = 17;
        raw[offset + 1] = 24;
        raw[offset + 2] = 39;
        raw[offset + 3] = 255;
      } else if (transparentBackground) {
        raw[offset] = 0;
        raw[offset + 1] = 0;
        raw[offset + 2] = 0;
        raw[offset + 3] = 0;
      } else {
        raw[offset] = 255;
        raw[offset + 1] = 255;
        raw[offset + 2] = 255;
        raw[offset + 3] = 255;
      }
    }
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk("IHDR", header),
    pngChunk("IDAT", deflateSync(raw)),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
}

function makeRgbaPng(width, height, pixelAt) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8; // bit depth
  header[9] = 6; // truecolor with alpha
  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y += 1) {
    const row = y * (width * 4 + 1);
    raw[row] = 0; // no filter
    for (let x = 0; x < width; x += 1) {
      const offset = row + 1 + x * 4;
      const [r, g, b, a] = pixelAt(x, y);
      raw[offset] = r;
      raw[offset + 1] = g;
      raw[offset + 2] = b;
      raw[offset + 3] = a;
    }
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk("IHDR", header),
    pngChunk("IDAT", deflateSync(raw)),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
}

await writeFile(path.join(output, "image-a.png"), makePng(96, 64, [225, 42, 74]));
await writeFile(path.join(output, "image-b.jpg"), Buffer.from(jpegBase64, "base64"));
await writeFile(
  path.join(output, "signature.png"),
  makeSignaturePng(240, 96, true),
);
await writeFile(
  path.join(output, "signature-photo.png"),
  makeSignaturePng(240, 96, false),
);
// Opaque white backdrop with a centered dark subject that does not touch edges.
await writeFile(
  path.join(output, "background-photo.png"),
  makeRgbaPng(160, 120, (x, y) =>
    x >= 40 && x < 120 && y >= 30 && y < 90
      ? [17, 24, 39, 255]
      : [255, 255, 255, 255],
  ),
);
// Two-tone replacement backdrop: green on the left half, blue on the right.
await writeFile(
  path.join(output, "backdrop.png"),
  makeRgbaPng(160, 120, (x) =>
    x < 80 ? [16, 185, 129, 255] : [59, 130, 246, 255],
  ),
);
await writeFile(path.join(output, "sample-word.docx"), makeDocxFixture());

const PPTX_NS =
  'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"';
const PPTX_REL =
  "http://schemas.openxmlformats.org/officeDocument/2006/relationships";

function pptxRels(entries) {
  return [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">',
    ...entries.map(
      ([id, type, target]) =>
        `<Relationship Id="${id}" Type="${PPTX_REL}/${type}" Target="${target}"/>`,
    ),
    "</Relationships>",
  ].join("");
}

function pptxThemeXml() {
  return [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="Fixture">',
    "<a:themeElements>",
    '<a:clrScheme name="Fixture">',
    '<a:dk1><a:srgbClr val="0F172A"/></a:dk1>',
    '<a:lt1><a:srgbClr val="FFFFFF"/></a:lt1>',
    '<a:accent1><a:srgbClr val="0369A1"/></a:accent1>',
    "</a:clrScheme>",
    '<a:fontScheme name="Fixture">',
    '<a:majorFont><a:latin typeface="Calibri"/></a:majorFont>',
    '<a:minorFont><a:latin typeface="Calibri"/></a:minorFont>',
    "</a:fontScheme>",
    '<a:fmtScheme name="Fixture"><a:fillStyleLst/><a:lnStyleLst/><a:effectStyleLst/><a:bgFillStyleLst/></a:fmtScheme>',
    "</a:themeElements>",
    "</a:theme>",
  ].join("");
}

function pptxSlideTree(body) {
  return [
    "<p:spTree>",
    '<p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>',
    '<p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>',
    body,
    "</p:spTree>",
  ].join("");
}

function pptxSlideXml({ background, body, extra = "" }) {
  return [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    `<p:sld ${PPTX_NS}>`,
    "<p:cSld>",
    background
      ? `<p:bg><p:bgPr><a:solidFill><a:srgbClr val="${background}"/></a:solidFill></p:bgPr></p:bg>`
      : "",
    pptxSlideTree(body),
    "</p:cSld>",
    "<p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr>",
    extra,
    "</p:sld>",
  ].join("");
}

function pptxMasterXml() {
  return [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    `<p:sldMaster ${PPTX_NS}>`,
    `<p:cSld><p:bg><p:bgPr><a:solidFill><a:srgbClr val="FFFFFF"/></a:solidFill></p:bgPr></p:bg>${pptxSlideTree("")}</p:cSld>`,
    '<p:clrMap bg1="lt1" tx1="dk1" bg2="lt1" tx2="dk1" accent1="accent1" accent2="accent1" accent3="accent1" accent4="accent1" accent5="accent1" accent6="accent1" hlink="accent1" folHlink="accent1"/>',
    '<p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/></p:sldLayoutIdLst>',
    "<p:txStyles>",
    '<p:titleStyle><a:lvl1pPr><a:defRPr sz="3200" b="1"/></a:lvl1pPr></p:titleStyle>',
    '<p:bodyStyle><a:lvl1pPr><a:defRPr sz="1800"/></a:lvl1pPr></p:bodyStyle>',
    '<p:otherStyle><a:lvl1pPr><a:defRPr sz="1600"/></a:lvl1pPr></p:otherStyle>',
    "</p:txStyles>",
    "</p:sldMaster>",
  ].join("");
}

function pptxLayoutXml() {
  return [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    `<p:sldLayout ${PPTX_NS} type="blank" preserve="1">`,
    `<p:cSld name="Blank">${pptxSlideTree("")}</p:cSld>`,
    "<p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr>",
    "</p:sldLayout>",
  ].join("");
}

function makePptxFixture({ width, height, slides, media = {} }) {
  const files = {
    "[Content_Types].xml": strToU8(
      [
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
        '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">',
        '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>',
        '<Default Extension="xml" ContentType="application/xml"/>',
        Object.keys(media).some((key) => key.endsWith(".png"))
          ? '<Default Extension="png" ContentType="image/png"/>'
          : "",
        Object.keys(media).some((key) => key.endsWith(".jpg"))
          ? '<Default Extension="jpg" ContentType="image/jpeg"/>'
          : "",
        '<Override PartName="/ppt/presentation.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"/>',
        '<Override PartName="/ppt/slideMasters/slideMaster1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideMaster+xml"/>',
        '<Override PartName="/ppt/slideLayouts/slideLayout1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideLayout+xml"/>',
        '<Override PartName="/ppt/theme/theme1.xml" ContentType="application/vnd.openxmlformats-officedocument.theme+xml"/>',
        ...slides.map(
          (_, index) =>
            `<Override PartName="/ppt/slides/slide${index + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>`,
        ),
        "</Types>",
      ].join(""),
    ),
    "_rels/.rels": strToU8(
      pptxRels([["rId1", "officeDocument", "ppt/presentation.xml"]]),
    ),
    "ppt/presentation.xml": strToU8(
      [
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
        `<p:presentation ${PPTX_NS}>`,
        '<p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst>',
        `<p:sldIdLst>${slides
          .map(
            (_, index) =>
              `<p:sldId id="${256 + index}" r:id="rId${index + 2}"/>`,
          )
          .join("")}</p:sldIdLst>`,
        `<p:sldSz cx="${width}" cy="${height}"/>`,
        "</p:presentation>",
      ].join(""),
    ),
    "ppt/_rels/presentation.xml.rels": strToU8(
      pptxRels([
        ["rId1", "slideMaster", "slideMasters/slideMaster1.xml"],
        ...slides.map((_, index) => [
          `rId${index + 2}`,
          "slide",
          `slides/slide${index + 1}.xml`,
        ]),
      ]),
    ),
    "ppt/theme/theme1.xml": strToU8(pptxThemeXml()),
    "ppt/slideMasters/slideMaster1.xml": strToU8(pptxMasterXml()),
    "ppt/slideMasters/_rels/slideMaster1.xml.rels": strToU8(
      pptxRels([
        ["rId1", "slideLayout", "../slideLayouts/slideLayout1.xml"],
        ["rId2", "theme", "../theme/theme1.xml"],
      ]),
    ),
    "ppt/slideLayouts/slideLayout1.xml": strToU8(pptxLayoutXml()),
    "ppt/slideLayouts/_rels/slideLayout1.xml.rels": strToU8(
      pptxRels([["rId1", "slideMaster", "../slideMasters/slideMaster1.xml"]]),
    ),
    ...media,
  };

  slides.forEach((slide, index) => {
    const number = index + 1;
    files[`ppt/slides/slide${number}.xml`] = strToU8(slide.xml);
    files[`ppt/slides/_rels/slide${number}.xml.rels`] = strToU8(
      pptxRels([
        ["rId1", "slideLayout", "../slideLayouts/slideLayout1.xml"],
        ...(slide.rels ?? []),
      ]),
    );
  });

  return zipSync(files, { level: 6 });
}

function makeDeckFixture() {
  const slide1 = pptxSlideXml({
    background: "F8FAFC",
    body: [
      "<p:sp>",
      '<p:nvSpPr><p:cNvPr id="2" name="Title"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr>',
      '<p:spPr><a:xfrm><a:off x="457200" y="274320"/><a:ext cx="8229600" cy="914400"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr>',
      '<p:txBody><a:bodyPr wrap="square"/><a:lstStyle/><a:p><a:r><a:rPr sz="3200" b="1"><a:solidFill><a:srgbClr val="0F172A"/></a:solidFill></a:rPr><a:t>Quarterly Review</a:t></a:r></a:p></p:txBody>',
      "</p:sp>",
      "<p:sp>",
      '<p:nvSpPr><p:cNvPr id="3" name="Summary card"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr>',
      '<p:spPr><a:xfrm><a:off x="457200" y="1270000"/><a:ext cx="5842000" cy="2286000"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:solidFill><a:srgbClr val="E0F2FE"/></a:solidFill><a:ln w="19050"><a:solidFill><a:srgbClr val="0369A1"/></a:solidFill></a:ln></p:spPr>',
      '<p:txBody><a:bodyPr wrap="square" lIns="91440" tIns="45720" rIns="91440" bIns="45720" anchor="t"/><a:lstStyle/>',
      '<a:p><a:pPr algn="ctr"/><a:r><a:rPr sz="2400" b="1"><a:solidFill><a:srgbClr val="0C4A6E"/></a:solidFill></a:rPr><a:t>Hello from PowerPoint</a:t></a:r></a:p>',
      '<a:p><a:pPr algn="l"><a:buChar char="•"/></a:pPr><a:r><a:rPr sz="1600"><a:solidFill><a:srgbClr val="1E293B"/></a:solidFill></a:rPr><a:t>Editable text becomes PDF text</a:t></a:r></a:p>',
      '<a:p><a:r><a:rPr sz="1600" i="1" u="sng"><a:solidFill><a:srgbClr val="1E293B"/></a:solidFill></a:rPr><a:t>Built-in fonts only</a:t></a:r></a:p>',
      "</p:txBody>",
      "</p:sp>",
      "<p:pic>",
      '<p:nvPicPr><p:cNvPr id="4" name="Chart image"/><p:cNvPicPr/><p:nvPr/></p:nvPicPr>',
      '<p:blipFill><a:blip r:embed="rId2"/><a:srcRect l="10000" r="5000"/><a:stretch><a:fillRect/></a:stretch></p:blipFill>',
      '<p:spPr><a:xfrm><a:off x="6604000" y="1270000"/><a:ext cx="2286000" cy="1524000"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr>',
      "</p:pic>",
      "<p:graphicFrame>",
      '<p:nvGraphicFramePr><p:cNvPr id="5" name="Metrics table"/><p:cNvGraphicFramePr/><p:nvPr/></p:nvGraphicFramePr>',
      '<p:xfrm><a:off x="457200" y="3810000"/><a:ext cx="5486400" cy="1097280"/></p:xfrm>',
      '<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/table"><a:tbl>',
      '<a:tblGrid><a:gridCol w="2743200"/><a:gridCol w="2743200"/></a:tblGrid>',
      '<a:tr h="548640"><a:tc><a:txBody><a:bodyPr/><a:lstStyle/><a:p><a:r><a:rPr b="1"><a:solidFill><a:srgbClr val="0F172A"/></a:solidFill></a:rPr><a:t>Metric</a:t></a:r></a:p></a:txBody><a:tcPr><a:solidFill><a:srgbClr val="DBEAFE"/></a:solidFill></a:tcPr></a:tc><a:tc><a:txBody><a:bodyPr/><a:lstStyle/><a:p><a:r><a:rPr b="1"><a:solidFill><a:srgbClr val="0F172A"/></a:solidFill></a:rPr><a:t>Value</a:t></a:r></a:p></a:txBody><a:tcPr><a:solidFill><a:srgbClr val="DBEAFE"/></a:solidFill></a:tcPr></a:tc></a:tr>',
      '<a:tr h="548640"><a:tc><a:txBody><a:bodyPr/><a:lstStyle/><a:p><a:r><a:t>Revenue</a:t></a:r></a:p></a:txBody></a:tc><a:tc><a:txBody><a:bodyPr/><a:lstStyle/><a:p><a:r><a:t>42</a:t></a:r></a:p></a:txBody></a:tc></a:tr>',
      "</a:tbl></a:graphicData></a:graphic>",
      "</p:graphicFrame>",
      "<p:cxnSp>",
      '<p:nvCxnSpPr><p:cNvPr id="6" name="Rule"/><p:cNvCxnSpPr/><p:nvPr/></p:nvCxnSpPr>',
      '<p:spPr><a:xfrm><a:off x="457200" y="5334000"/><a:ext cx="7315200" cy="0"/></a:xfrm><a:prstGeom prst="line"><a:avLst/></a:prstGeom><a:ln w="25400"><a:solidFill><a:srgbClr val="0369A1"/></a:solidFill></a:ln></p:spPr>',
      "</p:cxnSp>",
      "<p:graphicFrame>",
      '<p:nvGraphicFramePr><p:cNvPr id="7" name="Chart"/><p:cNvGraphicFramePr/><p:nvPr/></p:nvGraphicFramePr>',
      '<p:xfrm><a:off x="6604000" y="3810000"/><a:ext cx="2286000" cy="1270000"/></p:xfrm>',
      '<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/chart"/></a:graphic>',
      "</p:graphicFrame>",
    ].join(""),
    extra: "<p:transition/>",
  });

  const slide2 = pptxSlideXml({
    background: "0F172A",
    body: [
      "<p:sp>",
      '<p:nvSpPr><p:cNvPr id="2" name="Closing title"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr>',
      '<p:spPr><a:xfrm><a:off x="457200" y="274320"/><a:ext cx="8229600" cy="914400"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr>',
      '<p:txBody><a:bodyPr wrap="square"/><a:lstStyle/><a:p><a:r><a:rPr sz="3200" b="1"><a:solidFill><a:srgbClr val="F8FAFC"/></a:solidFill></a:rPr><a:t>Thank you</a:t></a:r></a:p></p:txBody>',
      "</p:sp>",
      "<p:sp>",
      '<p:nvSpPr><p:cNvPr id="3" name="Accent"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr>',
      '<p:spPr><a:xfrm><a:off x="457200" y="1905000"/><a:ext cx="3657600" cy="1371600"/></a:xfrm><a:prstGeom prst="ellipse"><a:avLst/></a:prstGeom><a:solidFill><a:srgbClr val="38BDF8"/></a:solidFill><a:ln w="25400"><a:solidFill><a:srgbClr val="E0F2FE"/></a:solidFill></a:ln></p:spPr>',
      "</p:sp>",
      "<p:pic>",
      '<p:nvPicPr><p:cNvPr id="4" name="Closing photo"/><p:cNvPicPr/><p:nvPr/></p:nvPicPr>',
      '<p:blipFill><a:blip r:embed="rId2"/><a:stretch><a:fillRect/></a:stretch></p:blipFill>',
      '<p:spPr><a:xfrm rot="900000" flipH="1"><a:off x="5200000" y="1905000"/><a:ext cx="1828800" cy="1828800"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr>',
      "</p:pic>",
    ].join(""),
  });

  return makePptxFixture({
    width: 12192000,
    height: 6858000,
    slides: [
      {
        xml: slide1,
        rels: [["rId2", "image", "../media/image1.png"]],
      },
      {
        xml: slide2,
        rels: [["rId2", "image", "../media/image2.jpg"]],
      },
    ],
    media: {
      "ppt/media/image1.png": makePng(120, 80, [16, 185, 129]),
      "ppt/media/image2.jpg": Buffer.from(jpegBase64, "base64"),
    },
  });
}

function makeNonLatinDeckFixture() {
  const slide = pptxSlideXml({
    background: "FFFFFF",
    body: [
      "<p:sp>",
      '<p:nvSpPr><p:cNvPr id="2" name="Greeting"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr>',
      '<p:spPr><a:xfrm><a:off x="457200" y="457200"/><a:ext cx="5486400" cy="1371600"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr>',
      '<p:txBody><a:bodyPr wrap="square"/><a:lstStyle/><a:p><a:r><a:rPr sz="2400"><a:solidFill><a:srgbClr val="0F172A"/></a:solidFill></a:rPr><a:t>Hello 日本語</a:t></a:r></a:p></p:txBody>',
      "</p:sp>",
    ].join(""),
  });
  return makePptxFixture({
    width: 9144000,
    height: 6858000,
    slides: [{ xml: slide }],
  });
}

await writeFile(path.join(output, "sample-deck.pptx"), makeDeckFixture());
await writeFile(
  path.join(output, "nonlatin-deck.pptx"),
  makeNonLatinDeckFixture(),
);
await writeFile(path.join(output, "broken.pptx"), strToU8("not a zip"));
const oleHeader = Buffer.from([
  0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 0x00, 0x00, 0x00, 0x00,
]);
await writeFile(path.join(output, "encrypted.pptx"), oleHeader);
await writeFile(path.join(output, "legacy.ppt"), oleHeader);

console.log(`Fixtures generated in ${output}`);
