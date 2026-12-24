import { strToU8, zipSync } from "fflate";

export interface PptxImageInput {
  type: "jpg" | "png";
  bytes: ArrayBuffer | Uint8Array;
  width: number;
  height: number;
}

export interface PptxSlideImageInput {
  /** Source page dimensions in PDF points. */
  width: number;
  height: number;
  image: PptxImageInput;
}

const EMU_PER_POINT = 12700;
const MIN_SLIDE_POINTS = 72;
const MAX_SLIDE_POINTS = 4032;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function validDimension(value: number, fallback: number): number {
  return Number.isFinite(value) && value > 0 ? value : fallback;
}

/**
 * PowerPoint requires slide dimensions between 1 and 56 inches (72–4032 pt).
 * Scale both dimensions together so the original aspect ratio is preserved
 * whenever the ratio can fit inside that range.
 */
export function normalizeSlideSize(
  width: number,
  height: number,
): { width: number; height: number } {
  let safeWidth = validDimension(width, 720);
  let safeHeight = validDimension(height, 540);
  const longest = Math.max(safeWidth, safeHeight);
  const shortest = Math.min(safeWidth, safeHeight);

  if (longest > MAX_SLIDE_POINTS) {
    const scale = MAX_SLIDE_POINTS / longest;
    safeWidth *= scale;
    safeHeight *= scale;
  } else if (shortest < MIN_SLIDE_POINTS) {
    const scale = MIN_SLIDE_POINTS / shortest;
    safeWidth *= scale;
    safeHeight *= scale;
  }

  if (Math.max(safeWidth, safeHeight) > MAX_SLIDE_POINTS) {
    const scale = MAX_SLIDE_POINTS / Math.max(safeWidth, safeHeight);
    safeWidth *= scale;
    safeHeight *= scale;
  }

  return {
    width: clamp(safeWidth, MIN_SLIDE_POINTS, MAX_SLIDE_POINTS),
    height: clamp(safeHeight, MIN_SLIDE_POINTS, MAX_SLIDE_POINTS),
  };
}

function toEmu(points: number): number {
  return Math.round(points * EMU_PER_POINT);
}

function slideTreeStart(): string {
  return [
    "<p:spTree>",
    '<p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>',
    '<p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>',
  ].join("");
}

const SLIDE_TREE_END = "</p:spTree>";
const NS =
  'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"';

function themeXml(): string {
  return [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    `<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="Office Theme">`,
    "<a:themeElements>",
    '<a:clrScheme name="Office">',
    '<a:dk1><a:sysClr val="windowText" lastClr="000000"/></a:dk1>',
    '<a:lt1><a:sysClr val="window" lastClr="FFFFFF"/></a:lt1>',
    '<a:dk2><a:srgbClr val="1F497D"/></a:dk2>',
    '<a:lt2><a:srgbClr val="EEECE1"/></a:lt2>',
    '<a:accent1><a:srgbClr val="4F81BD"/></a:accent1>',
    '<a:accent2><a:srgbClr val="C0504D"/></a:accent2>',
    '<a:accent3><a:srgbClr val="9BBB59"/></a:accent3>',
    '<a:accent4><a:srgbClr val="8064A2"/></a:accent4>',
    '<a:accent5><a:srgbClr val="4BACC6"/></a:accent5>',
    '<a:accent6><a:srgbClr val="F79646"/></a:accent6>',
    '<a:hlink><a:srgbClr val="0000FF"/></a:hlink>',
    '<a:folHlink><a:srgbClr val="800080"/></a:folHlink>',
    "</a:clrScheme>",
    '<a:fontScheme name="Office">',
    '<a:majorFont><a:latin typeface="Calibri"/><a:ea typeface=""/><a:cs typeface=""/></a:majorFont>',
    '<a:minorFont><a:latin typeface="Calibri"/><a:ea typeface=""/><a:cs typeface=""/></a:minorFont>',
    "</a:fontScheme>",
    '<a:fmtScheme name="Office">',
    "<a:fillStyleLst>",
    '<a:solidFill><a:schemeClr val="phClr"/></a:solidFill>',
    '<a:solidFill><a:schemeClr val="phClr"><a:tint val="95000"/><a:satMod val="170000"/></a:schemeClr></a:solidFill>',
    '<a:gradFill rotWithShape="1"><a:gsLst><a:gs pos="0"><a:schemeClr val="phClr"><a:tint val="51000"/><a:satMod val="150000"/></a:schemeClr></a:gs><a:gs pos="100000"><a:schemeClr val="phClr"><a:tint val="93000"/><a:satMod val="130000"/></a:schemeClr></a:gs></a:gsLst><a:lin ang="5400000" scaled="0"/></a:gradFill>',
    "</a:fillStyleLst>",
    "<a:lnStyleLst>",
    '<a:ln w="9525"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:prstDash val="solid"/></a:ln>',
    '<a:ln w="25400"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:prstDash val="solid"/></a:ln>',
    '<a:ln w="38100"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:prstDash val="solid"/></a:ln>',
    "</a:lnStyleLst>",
    "<a:effectStyleLst>",
    "<a:effectStyle><a:effectLst/></a:effectStyle>",
    "<a:effectStyle><a:effectLst/></a:effectStyle>",
    "<a:effectStyle><a:effectLst/></a:effectStyle>",
    "</a:effectStyleLst>",
    "<a:bgFillStyleLst>",
    '<a:solidFill><a:schemeClr val="phClr"/></a:solidFill>',
    '<a:solidFill><a:schemeClr val="phClr"><a:tint val="95000"/><a:satMod val="170000"/></a:schemeClr></a:solidFill>',
    '<a:solidFill><a:schemeClr val="phClr"><a:shade val="80000"/><a:satMod val="120000"/></a:schemeClr></a:solidFill>',
    "</a:bgFillStyleLst>",
    "</a:fmtScheme>",
    "</a:themeElements>",
    "<a:objectDefaults/>",
    "<a:extraClrSchemeLst/>",
    "</a:theme>",
  ].join("");
}

function slideMasterXml(): string {
  return [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    `<p:sldMaster ${NS}>`,
    `<p:cSld><p:bg><p:bgPr><a:solidFill><a:srgbClr val="FFFFFF"/></a:solidFill><a:effectLst/></p:bgPr></p:bg>${slideTreeStart()}${SLIDE_TREE_END}</p:cSld>`,
    '<p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/>',
    '<p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/></p:sldLayoutIdLst>',
    "<p:txStyles>",
    '<p:titleStyle><a:lvl1pPr algn="l"><a:buNone/><a:defRPr sz="4000" b="1"/></a:lvl1pPr></p:titleStyle>',
    '<p:bodyStyle><a:lvl1pPr algn="l"><a:buNone/><a:defRPr sz="1800"/></a:lvl1pPr></p:bodyStyle>',
    '<p:otherStyle><a:defPPr><a:defRPr lang="en-US"/></a:defPPr></p:otherStyle>',
    "</p:txStyles>",
    "</p:sldMaster>",
  ].join("");
}

function slideLayoutXml(): string {
  return [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    `<p:sldLayout ${NS} type="blank" preserve="1">`,
    `<p:cSld name="Blank">${slideTreeStart()}${SLIDE_TREE_END}</p:cSld>`,
    "<p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr>",
    "</p:sldLayout>",
  ].join("");
}

function slideXml(
  slideNumber: number,
  offsetX: number,
  offsetY: number,
  width: number,
  height: number,
): string {
  const name = `PDF page ${slideNumber}`;
  return [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    `<p:sld ${NS}>`,
    '<p:cSld><p:bg><p:bgPr><a:solidFill><a:srgbClr val="FFFFFF"/></a:solidFill><a:effectLst/></p:bgPr></p:bg>',
    slideTreeStart(),
    "<p:pic>",
    `<p:nvPicPr><p:cNvPr id="2" name="${name}"/><p:cNvPicPr><a:picLocks noChangeAspect="1"/></p:cNvPicPr><p:nvPr/></p:nvPicPr>`,
    `<p:blipFill><a:blip r:embed="rId2"/><a:stretch><a:fillRect/></a:stretch></p:blipFill>`,
    `<p:spPr><a:xfrm><a:off x="${offsetX}" y="${offsetY}"/><a:ext cx="${width}" cy="${height}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr>`,
    "</p:pic>",
    SLIDE_TREE_END,
    "</p:cSld>",
    "<p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr>",
    "</p:sld>",
  ].join("");
}

function fitInside(
  pageWidth: number,
  pageHeight: number,
  slideWidth: number,
  slideHeight: number,
): { offsetX: number; offsetY: number; width: number; height: number } {
  const safeWidth = validDimension(pageWidth, slideWidth);
  const safeHeight = validDimension(pageHeight, slideHeight);
  const scale = Math.min(slideWidth / safeWidth, slideHeight / safeHeight);
  const width = safeWidth * scale;
  const height = safeHeight * scale;
  return {
    offsetX: toEmu((slideWidth - width) / 2),
    offsetY: toEmu((slideHeight - height) / 2),
    width: Math.max(1, toEmu(width)),
    height: Math.max(1, toEmu(height)),
  };
}

function imageBytes(bytes: ArrayBuffer | Uint8Array): Uint8Array {
  return bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
}

export function buildPptx(
  slides: readonly PptxSlideImageInput[],
): Uint8Array {
  if (slides.length === 0) {
    throw new Error("Add at least one page to build a PowerPoint file.");
  }

  const first = slides[0];
  if (!first) throw new Error("Add at least one page to build a PowerPoint file.");
  const slideSize = normalizeSlideSize(first.width, first.height);
  const slideWidth = toEmu(slideSize.width);
  const slideHeight = toEmu(slideSize.height);

  const files: Record<string, Uint8Array> = {};
  const presentationSlides: string[] = [];
  const presentationRels: string[] = [
    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideMaster" Target="slideMasters/slideMaster1.xml"/>',
  ];

  slides.forEach((slide, index) => {
    const number = index + 1;
    const box = fitInside(
      slide.width,
      slide.height,
      slideSize.width,
      slideSize.height,
    );
    const image = slide.image;
    const extension = image.type === "png" ? "png" : "jpg";
    const mediaPath = `ppt/media/image${number}.${extension}`;
    files[mediaPath] = imageBytes(image.bytes);

    files[`ppt/slides/slide${number}.xml`] = strToU8(
      slideXml(
        number,
        box.offsetX,
        box.offsetY,
        box.width,
        box.height,
      ),
    );
    files[`ppt/slides/_rels/slide${number}.xml.rels`] = strToU8(
      [
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">',
        '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout" Target="../slideLayouts/slideLayout1.xml"/>',
        `<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/image${number}.${extension}"/>`,
        "</Relationships>",
      ].join(""),
    );

    presentationSlides.push(
      `<p:sldId id="${256 + index}" r:id="rId${index + 2}"/>`,
    );
    presentationRels.push(
      `<Relationship Id="rId${index + 2}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide${number}.xml"/>`,
    );
  });

  files["ppt/presentation.xml"] = strToU8(
    [
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
      `<p:presentation ${NS}>`,
      '<p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst>',
      `<p:sldIdLst>${presentationSlides.join("")}</p:sldIdLst>`,
      `<p:sldSz cx="${slideWidth}" cy="${slideHeight}"/>`,
      '<p:notesSz cx="6858000" cy="9144000"/>',
      "</p:presentation>",
    ].join(""),
  );
  files["ppt/_rels/presentation.xml.rels"] = strToU8(
    [
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">',
      presentationRels.join(""),
      "</Relationships>",
    ].join(""),
  );
  files["ppt/slideMasters/slideMaster1.xml"] = strToU8(slideMasterXml());
  files["ppt/slideMasters/_rels/slideMaster1.xml.rels"] = strToU8(
    [
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">',
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout" Target="../slideLayouts/slideLayout1.xml"/>',
      '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/theme" Target="../theme/theme1.xml"/>',
      "</Relationships>",
    ].join(""),
  );
  files["ppt/slideLayouts/slideLayout1.xml"] = strToU8(slideLayoutXml());
  files["ppt/slideLayouts/_rels/slideLayout1.xml.rels"] = strToU8(
    [
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">',
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideMaster" Target="../slideMasters/slideMaster1.xml"/>',
      "</Relationships>",
    ].join(""),
  );
  files["ppt/theme/theme1.xml"] = strToU8(themeXml());
  files["_rels/.rels"] = strToU8(
    [
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">',
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="ppt/presentation.xml"/>',
      "</Relationships>",
    ].join(""),
  );

  const hasJpg = slides.some((slide) => slide.image.type !== "png");
  const hasPng = slides.some((slide) => slide.image.type === "png");
  const contentTypes = [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">',
    '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>',
    '<Default Extension="xml" ContentType="application/xml"/>',
    hasJpg ? '<Default Extension="jpg" ContentType="image/jpeg"/>' : "",
    hasPng ? '<Default Extension="png" ContentType="image/png"/>' : "",
    '<Override PartName="/ppt/presentation.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"/>',
    '<Override PartName="/ppt/slideMasters/slideMaster1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideMaster+xml"/>',
    '<Override PartName="/ppt/slideLayouts/slideLayout1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideLayout+xml"/>',
    '<Override PartName="/ppt/theme/theme1.xml" ContentType="application/vnd.openxmlformats-officedocument.theme+xml"/>',
    ...slides.map(
      (_, index) =>
        `<Override PartName="/ppt/slides/slide${index + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>`,
    ),
    "</Types>",
  ].join("");
  files["[Content_Types].xml"] = strToU8(contentTypes);

  return zipSync(files, { level: 6 });
}
