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

console.log(`Fixtures generated in ${output}`);
