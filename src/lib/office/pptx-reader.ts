import { strFromU8, unzipSync } from "fflate";

import type {
  PptxAlignment,
  PptxBox,
  PptxCrop,
  PptxElement,
  PptxFill,
  PptxFontFamily,
  PptxImageElement,
  PptxMedia,
  PptxParagraph,
  PptxPresentation,
  PptxShapeElement,
  PptxSlide,
  PptxStroke,
  PptxTableElement,
  PptxTableCell,
  PptxTableRow,
  PptxTextBody,
  PptxTextRun,
  PptxVerticalAnchor,
} from "./pptx-types";

const EMU_PER_POINT = 12700;
const MAX_PART_BYTES = 50 * 1024 * 1024;
const MAX_TOTAL_BYTES = 200 * 1024 * 1024;
const MAX_SLIDES = 1000;

const DEFAULT_THEME_COLORS: Record<string, string> = {
  dk1: "#000000",
  lt1: "#FFFFFF",
  dk2: "#1F497D",
  lt2: "#EEECE1",
  accent1: "#4F81BD",
  accent2: "#C0504D",
  accent3: "#9BBB59",
  accent4: "#8064A2",
  accent5: "#4BACC6",
  accent6: "#F79646",
  hlink: "#0000FF",
  folHlink: "#800080",
};

const DEFAULT_CLR_MAP: Record<string, string> = {
  bg1: "lt1",
  tx1: "dk1",
  bg2: "lt2",
  tx2: "dk2",
  accent1: "accent1",
  accent2: "accent2",
  accent3: "accent3",
  accent4: "accent4",
  accent5: "accent5",
  accent6: "accent6",
  hlink: "hlink",
  folHlink: "folHlink",
};

const PRESET_COLORS: Record<string, string> = {
  black: "#000000",
  white: "#FFFFFF",
  red: "#FF0000",
  green: "#008000",
  lime: "#00FF00",
  blue: "#0000FF",
  yellow: "#FFFF00",
  cyan: "#00FFFF",
  aqua: "#00FFFF",
  magenta: "#FF00FF",
  fuchsia: "#FF00FF",
  orange: "#FFA500",
  purple: "#800080",
  gray: "#808080",
  grey: "#808080",
  silver: "#C0C0C0",
  maroon: "#800000",
  olive: "#808000",
  navy: "#000080",
  teal: "#008080",
  brown: "#A52A2A",
  pink: "#FFC0CB",
  gold: "#FFD700",
  darkblue: "#00008B",
  darkgreen: "#006400",
  darkred: "#8B0000",
  lightgray: "#D3D3D3",
  lightgrey: "#D3D3D3",
};

interface Relationship {
  id: string;
  type: string;
  target: string;
  external: boolean;
}

type RelationshipMap = Map<string, Relationship>;

interface ThemeInfo {
  colors: Record<string, string>;
  clrMap: Record<string, string>;
  majorFont: string;
  minorFont: string;
}

interface RawTransform {
  box: PptxBox;
  rotation: number;
  flipH: boolean;
  flipV: boolean;
}

interface PlaceholderInfo extends RawTransform {
  type?: string;
}

interface TextStyleDefaults {
  fontSize?: number;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  color?: string;
  fontFamily?: PptxFontFamily;
}

interface MasterTextStyles {
  title?: TextStyleDefaults;
  body?: TextStyleDefaults;
  other?: TextStyleDefaults;
}

interface ParseContext {
  files: Record<string, Uint8Array>;
  rels: RelationshipMap;
  theme: ThemeInfo;
  media: PptxMedia[];
  mediaByPath: Map<string, string>;
  warnings: Set<string>;
  layoutPlaceholders: Map<string, PlaceholderInfo>;
  masterPlaceholders: Map<string, PlaceholderInfo>;
  textStyles: MasterTextStyles;
  skipPlaceholders: boolean;
}

type TransformResolver = (transform: RawTransform) => RawTransform;

function localName(element: Element): string {
  return element.localName || element.nodeName.replace(/^.*:/, "");
}

function childElements(parent: Element, name?: string): Element[] {
  const result: Element[] = [];
  for (const child of Array.from(parent.children)) {
    if (!name || localName(child) === name) result.push(child);
  }
  return result;
}

function firstChild(parent: Element, name: string): Element | undefined {
  return childElements(parent, name)[0];
}

function attr(element: Element | undefined, name: string): string | undefined {
  if (!element) return undefined;
  const direct = element.getAttribute(name);
  if (direct !== null) return direct;
  for (const attribute of Array.from(element.attributes)) {
    if (attribute.localName === name || attribute.name.endsWith(`:${name}`)) {
      return attribute.value;
    }
  }
  return undefined;
}

function namespacedAttr(
  element: Element | undefined,
  local: string,
): string | undefined {
  if (!element) return undefined;
  const qualified = element.getAttribute(`r:${local}`);
  if (qualified !== null) return qualified;
  for (const attribute of Array.from(element.attributes)) {
    if (attribute.localName === local && attribute.name !== local) {
      return attribute.value;
    }
  }
  return undefined;
}

function numberAttr(
  element: Element | undefined,
  name: string,
): number | undefined {
  const value = Number(attr(element, name));
  return Number.isFinite(value) ? value : undefined;
}

function findDescendants(root: Element, name: string): Element[] {
  const result: Element[] = [];
  const stack = [...Array.from(root.children)].reverse();
  while (stack.length > 0) {
    const element = stack.pop();
    if (!element) continue;
    if (localName(element) === name) result.push(element);
    const children = Array.from(element.children);
    for (let index = children.length - 1; index >= 0; index -= 1) {
      const child = children[index];
      if (child) stack.push(child);
    }
  }
  return result;
}

function dirname(path: string): string {
  const index = path.lastIndexOf("/");
  return index >= 0 ? path.slice(0, index) : "";
}

function basename(path: string): string {
  const index = path.lastIndexOf("/");
  return index >= 0 ? path.slice(index + 1) : path;
}

function resolvePath(baseDir: string, target: string): string {
  const raw = target.startsWith("/")
    ? target.slice(1)
    : baseDir
      ? `${baseDir}/${target}`
      : target;
  const parts: string[] = [];
  for (const segment of raw.split("/")) {
    if (!segment || segment === ".") continue;
    if (segment === "..") parts.pop();
    else parts.push(segment);
  }
  return parts.join("/");
}

function relsPath(partPath: string): string {
  if (!partPath) return "_rels/.rels";
  const dir = dirname(partPath);
  const name = basename(partPath);
  return `${dir ? `${dir}/` : ""}_rels/${name}.rels`;
}

function parseXml(files: Record<string, Uint8Array>, path: string): Element | undefined {
  const bytes = files[path];
  if (!bytes) return undefined;
  let xml: string;
  try {
    xml = strFromU8(bytes);
  } catch {
    return undefined;
  }
  const parsed = new DOMParser().parseFromString(xml, "application/xml");
  if (parsed.getElementsByTagName("parsererror").length > 0) return undefined;
  return parsed.documentElement;
}

function parseRels(files: Record<string, Uint8Array>, partPath: string): RelationshipMap {
  const map: RelationshipMap = new Map();
  const root = parseXml(files, relsPath(partPath));
  if (!root) return map;
  const baseDir = dirname(partPath);
  for (const child of childElements(root, "Relationship")) {
    const id = attr(child, "Id");
    const type = attr(child, "Type") ?? "";
    const rawTarget = attr(child, "Target") ?? "";
    if (!id || !rawTarget) continue;
    const external = attr(child, "TargetMode") === "External";
    map.set(id, {
      id,
      type,
      target: external ? rawTarget : resolvePath(baseDir, rawTarget),
      external,
    });
  }
  return map;
}

function relationshipByType(
  rels: RelationshipMap,
  suffix: string,
): Relationship | undefined {
  for (const rel of rels.values()) {
    if (!rel.external && rel.type.endsWith(suffix)) return rel;
  }
  return undefined;
}

function loadZip(bytes: Uint8Array): Record<string, Uint8Array> {
  if (
    bytes.length >= 8 &&
    bytes[0] === 0xd0 &&
    bytes[1] === 0xcf &&
    bytes[2] === 0x11 &&
    bytes[3] === 0xe0
  ) {
    throw new Error(
      "Password-protected PowerPoint files aren't supported. Save the presentation as an unencrypted .pptx file.",
    );
  }
  let total = 0;
  try {
    return unzipSync(new Uint8Array(bytes), {
      filter: (file) => {
        if (file.originalSize > MAX_PART_BYTES) {
          throw new Error(
            "That PowerPoint file contains a part that is too large to process.",
          );
        }
        total += file.originalSize;
        if (total > MAX_TOTAL_BYTES) {
          throw new Error("That PowerPoint file is too large to process.");
        }
        return true;
      },
    });
  } catch (error) {
    if (
      error instanceof Error &&
      (error.message.includes("too large") ||
        error.message.includes("aren't supported"))
    ) {
      throw error;
    }
    throw new Error("That file is not a valid .pptx presentation.");
  }
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function normalizeHex(value: string | undefined | null): string | undefined {
  if (!value) return undefined;
  const cleaned = value.replace("#", "").trim();
  if (/^[0-9a-fA-F]{6}$/.test(cleaned)) return `#${cleaned.toUpperCase()}`;
  if (/^[0-9a-fA-F]{3}$/.test(cleaned)) {
    const [r = "0", g = "0", b = "0"] = cleaned;
    return `#${r}${r}${g}${g}${b}${b}`.toUpperCase();
  }
  return undefined;
}

function hexToRgb(hex: string): [number, number, number] {
  const normalized = normalizeHex(hex) ?? "#000000";
  const value = Number.parseInt(normalized.slice(1), 16);
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255];
}

function rgbToHex(red: number, green: number, blue: number): string {
  const channel = (value: number) =>
    Math.round(clamp(value, 0, 255))
      .toString(16)
      .padStart(2, "0");
  return `#${channel(red)}${channel(green)}${channel(blue)}`.toUpperCase();
}

function rgbToHsl(
  red: number,
  green: number,
  blue: number,
): [number, number, number] {
  const r = red / 255;
  const g = green / 255;
  const b = blue / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const lightness = (max + min) / 2;
  if (max === min) return [0, 0, lightness];
  const delta = max - min;
  const saturation = lightness > 0.5 ? delta / (2 - max - min) : delta / (max + min);
  let hue: number;
  if (max === r) hue = (g - b) / delta + (g < b ? 6 : 0);
  else if (max === g) hue = (b - r) / delta + 2;
  else hue = (r - g) / delta + 4;
  hue /= 6;
  return [hue, saturation, lightness];
}

function hueToChannel(p: number, q: number, t: number): number {
  let value = t;
  if (value < 0) value += 1;
  if (value > 1) value -= 1;
  if (value < 1 / 6) return p + (q - p) * 6 * value;
  if (value < 1 / 2) return q;
  if (value < 2 / 3) return p + (q - p) * (2 / 3 - value) * 6;
  return p;
}

function hslToRgb(
  hue: number,
  saturation: number,
  lightness: number,
): [number, number, number] {
  if (saturation === 0) {
    const value = lightness * 255;
    return [value, value, value];
  }
  const q =
    lightness < 0.5
      ? lightness * (1 + saturation)
      : lightness + saturation - lightness * saturation;
  const p = 2 * lightness - q;
  return [
    hueToChannel(p, q, hue + 1 / 3) * 255,
    hueToChannel(p, q, hue) * 255,
    hueToChannel(p, q, hue - 1 / 3) * 255,
  ];
}

interface ResolvedColor {
  color: string;
  opacity: number;
}

function applyColorModifiers(
  element: Element,
  initialColor: string,
  initialOpacity: number,
): ResolvedColor {
  let [red, green, blue] = hexToRgb(initialColor);
  let opacity = initialOpacity;
  for (const modifier of childElements(element)) {
    const name = localName(modifier);
    const value = Number(attr(modifier, "val"));
    if (!Number.isFinite(value)) continue;
    const ratio = clamp(value / 100000, 0, 1);
    if (name === "alpha") {
      opacity *= ratio;
    } else if (name === "tint") {
      red += (255 - red) * ratio;
      green += (255 - green) * ratio;
      blue += (255 - blue) * ratio;
    } else if (name === "shade") {
      red *= ratio;
      green *= ratio;
      blue *= ratio;
    } else if (
      name === "lumMod" ||
      name === "lumOff" ||
      name === "satMod" ||
      name === "satOff"
    ) {
      const [hue, initialSaturation, initialLightness] = rgbToHsl(
        red,
        green,
        blue,
      );
      let saturation = initialSaturation;
      let lightness = initialLightness;
      if (name === "lumMod") lightness = clamp(lightness * ratio, 0, 1);
      else if (name === "lumOff") lightness = clamp(lightness + ratio, 0, 1);
      else if (name === "satMod") saturation = clamp(saturation * ratio, 0, 1);
      else saturation = clamp(saturation + ratio, 0, 1);
      [red, green, blue] = hslToRgb(hue, saturation, lightness);
    }
  }
  return { color: rgbToHex(red, green, blue), opacity: clamp(opacity, 0, 1) };
}

function readColor(
  container: Element | undefined,
  theme: ThemeInfo,
): ResolvedColor | undefined {
  if (!container) return undefined;
  for (const child of childElements(container)) {
    const name = localName(child);
    if (name === "srgbClr") {
      const color = normalizeHex(attr(child, "val"));
      if (color) return applyColorModifiers(child, color, 1);
    } else if (name === "sysClr") {
      const system = attr(child, "val");
      const fallback = system === "window" ? "#FFFFFF" : "#000000";
      const color = normalizeHex(attr(child, "lastClr")) ?? fallback;
      return applyColorModifiers(child, color, 1);
    } else if (name === "schemeClr") {
      const raw = attr(child, "val") ?? "";
      const mapped = theme.clrMap[raw] ?? raw;
      const color = theme.colors[mapped] ?? theme.colors[raw] ?? "#000000";
      return applyColorModifiers(child, color, 1);
    } else if (name === "prstClr") {
      const preset = attr(child, "val") ?? "";
      const color = PRESET_COLORS[preset.toLowerCase()] ?? "#000000";
      return applyColorModifiers(child, color, 1);
    } else if (name === "scrgbClr") {
      const r = clamp(Number(attr(child, "r")) || 0, 0, 100000) / 100000;
      const g = clamp(Number(attr(child, "g")) || 0, 0, 100000) / 100000;
      const b = clamp(Number(attr(child, "b")) || 0, 0, 100000) / 100000;
      return applyColorModifiers(
        child,
        rgbToHex(Math.pow(r, 1 / 2.2) * 255, Math.pow(g, 1 / 2.2) * 255, Math.pow(b, 1 / 2.2) * 255),
        1,
      );
    } else if (name === "hslClr") {
      const hue = (Number(attr(child, "hue")) || 0) / 60000 / 360;
      const saturation = clamp(Number(attr(child, "sat")) || 0, 0, 100000) / 100000;
      const lightness = clamp(Number(attr(child, "lum")) || 0, 0, 100000) / 100000;
      const [r, g, b] = hslToRgb(hue, saturation, lightness);
      return applyColorModifiers(child, rgbToHex(r, g, b), 1);
    }
  }
  return undefined;
}

function fillFromColor(color: ResolvedColor): PptxFill {
  return {
    color: color.color,
    ...(color.opacity < 1 ? { opacity: color.opacity } : {}),
  };
}

interface FillParseResult {
  specified: boolean;
  fill?: PptxFill;
  simplified?: boolean;
}

function parseFill(element: Element | undefined, theme: ThemeInfo): FillParseResult {
  if (!element) return { specified: false };
  for (const child of childElements(element)) {
    const name = localName(child);
    if (name === "noFill") return { specified: true };
    if (name === "solidFill") {
      const color = readColor(child, theme);
      return {
        specified: true,
        ...(color ? { fill: fillFromColor(color) } : {}),
      };
    }
    if (name === "gradFill") {
      const stop = findDescendants(child, "gs")[0];
      const color = stop ? readColor(stop, theme) : undefined;
      return {
        specified: true,
        simplified: true,
        ...(color ? { fill: fillFromColor(color) } : {}),
      };
    }
    if (name === "pattFill") {
      const foreground = firstChild(child, "fgClr");
      const color = readColor(foreground, theme);
      return {
        specified: true,
        simplified: true,
        ...(color ? { fill: fillFromColor(color) } : {}),
      };
    }
    if (name === "blipFill" || name === "grpFill") {
      return { specified: true, simplified: true };
    }
  }
  return { specified: false };
}

function parseStroke(
  spPr: Element,
  theme: ThemeInfo,
  styleStroke: PptxStroke | undefined,
): PptxStroke | undefined {
  const line = firstChild(spPr, "ln");
  if (!line) return styleStroke;
  if (firstChild(line, "noFill")) return undefined;
  const widthEmu = numberAttr(line, "w");
  const width =
    widthEmu !== undefined && widthEmu > 0
      ? clamp(widthEmu / EMU_PER_POINT, 0.25, 20)
      : 0.75;
  const container = firstChild(line, "solidFill") ?? firstChild(line, "gradFill");
  const color = container ? readColor(container, theme) : undefined;
  if (!color) return styleStroke;
  return {
    color: color.color,
    width,
    ...(color.opacity < 1 ? { opacity: color.opacity } : {}),
  };
}

interface ShapeStyleDefaults {
  fill?: PptxFill;
  stroke?: PptxStroke;
  textColor?: string;
}

function parseShapeStyle(
  shape: Element,
  theme: ThemeInfo,
): ShapeStyleDefaults {
  const style = firstChild(shape, "style");
  if (!style) return {};
  const fillRef = firstChild(style, "fillRef");
  const lineRef = firstChild(style, "lnRef");
  const fontRef = firstChild(style, "fontRef");
  let fill: PptxFill | undefined;
  if (fillRef && (numberAttr(fillRef, "idx") ?? 0) > 0) {
    const color = readColor(fillRef, theme);
    if (color) fill = fillFromColor(color);
  }
  let stroke: PptxStroke | undefined;
  if (lineRef && (numberAttr(lineRef, "idx") ?? 0) > 0) {
    const color = readColor(lineRef, theme);
    if (color) {
      stroke = {
        color: color.color,
        width: 1,
        ...(color.opacity < 1 ? { opacity: color.opacity } : {}),
      };
    }
  }
  let textColor: string | undefined;
  if (fontRef) {
    const color = readColor(fontRef, theme);
    if (color) textColor = color.color;
  }
  return {
    ...(fill ? { fill } : {}),
    ...(stroke ? { stroke } : {}),
    ...(textColor ? { textColor } : {}),
  };
}

function fontFamilyFromTypeface(typeface: string | undefined): PptxFontFamily {
  const value = (typeface ?? "").toLowerCase();
  if (
    value.includes("courier") ||
    value.includes("consolas") ||
    value.includes("mono")
  ) {
    return "mono";
  }
  if (
    value.includes("times") ||
    value.includes("georgia") ||
    value.includes("garamond") ||
    value.includes("serif") ||
    value.includes("cambria") ||
    value.includes("book")
  ) {
    if (!value.includes("sans")) return "serif";
  }
  return "sans";
}

function parseRunProperties(
  rPr: Element | undefined,
  theme: ThemeInfo,
): TextStyleDefaults {
  if (!rPr) return {};
  const result: TextStyleDefaults = {};
  const size = numberAttr(rPr, "sz");
  if (size !== undefined && size > 0) result.fontSize = size / 100;

  const bold = attr(rPr, "b");
  if (bold !== undefined) result.bold = bold === "1" || bold === "true";
  const italic = attr(rPr, "i");
  if (italic !== undefined) result.italic = italic === "1" || italic === "true";
  const underline = attr(rPr, "u");
  if (underline !== undefined) result.underline = underline !== "none";

  const solidFill = firstChild(rPr, "solidFill");
  if (solidFill) {
    const color = readColor(solidFill, theme);
    if (color) result.color = color.color;
  }
  const latin = firstChild(rPr, "latin");
  const typeface = attr(latin, "typeface");
  if (typeface) result.fontFamily = fontFamilyFromTypeface(typeface);
  return result;
}

function mergeTextStyles(
  ...styles: Array<TextStyleDefaults | undefined>
): TextStyleDefaults {
  const merged: TextStyleDefaults = {};
  for (const style of styles) {
    if (!style) continue;
    if (style.fontSize !== undefined) merged.fontSize = style.fontSize;
    if (style.bold !== undefined) merged.bold = style.bold;
    if (style.italic !== undefined) merged.italic = style.italic;
    if (style.underline !== undefined) merged.underline = style.underline;
    if (style.color !== undefined) merged.color = style.color;
    if (style.fontFamily !== undefined) merged.fontFamily = style.fontFamily;
  }
  return merged;
}

function parseParagraphAlignment(
  pPr: Element | undefined,
): PptxAlignment | undefined {
  const value = attr(pPr, "algn");
  if (value === "ctr") return "center";
  if (value === "r") return "right";
  if (value === "l" || value === "just" || value === "dist") return "left";
  return undefined;
}

function parseParagraphBullet(pPr: Element | undefined): boolean | undefined {
  if (!pPr) return undefined;
  if (firstChild(pPr, "buNone")) return false;
  if (
    firstChild(pPr, "buChar") ||
    firstChild(pPr, "buAutoNum") ||
    firstChild(pPr, "buBlip")
  ) {
    return true;
  }
  return undefined;
}

function parseParagraphSpacing(pPr: Element | undefined): {
  lineSpacingPct?: number;
  lineSpacingPt?: number;
  spaceBeforePt?: number;
  spaceAfterPt?: number;
} {
  if (!pPr) return {};
  const result: {
    lineSpacingPct?: number;
    lineSpacingPt?: number;
    spaceBeforePt?: number;
    spaceAfterPt?: number;
  } = {};
  const lineSpacing = firstChild(pPr, "lnSpc");
  const linePct = lineSpacing ? firstChild(lineSpacing, "spcPct") : undefined;
  const linePts = lineSpacing ? firstChild(lineSpacing, "spcPts") : undefined;
  if (linePct) {
    const value = numberAttr(linePct, "val");
    if (value !== undefined) result.lineSpacingPct = value / 1000;
  } else if (linePts) {
    const value = numberAttr(linePts, "val");
    if (value !== undefined) result.lineSpacingPt = value / 100;
  }
  const spaceBefore = firstChild(pPr, "spcBef");
  const beforePts = spaceBefore ? firstChild(spaceBefore, "spcPts") : undefined;
  if (beforePts) {
    const value = numberAttr(beforePts, "val");
    if (value !== undefined) result.spaceBeforePt = value / 100;
  }
  const spaceAfter = firstChild(pPr, "spcAft");
  const afterPts = spaceAfter ? firstChild(spaceAfter, "spcPts") : undefined;
  if (afterPts) {
    const value = numberAttr(afterPts, "val");
    if (value !== undefined) result.spaceAfterPt = value / 100;
  }
  return result;
}

function parseLevelRunDefaults(
  txBody: Element,
  theme: ThemeInfo,
): Array<TextStyleDefaults | undefined> {
  const defaults: Array<TextStyleDefaults | undefined> = [];
  const listStyle = firstChild(txBody, "lstStyle");
  if (!listStyle) return defaults;
  for (let level = 0; level < 9; level += 1) {
    const levelProps = firstChild(listStyle, `lvl${level + 1}pPr`);
    const defRPr = levelProps ? firstChild(levelProps, "defRPr") : undefined;
    defaults[level] = parseRunProperties(defRPr, theme);
  }
  return defaults;
}

function parseVerticalAnchor(bodyPr: Element | undefined): PptxVerticalAnchor {
  const anchor = attr(bodyPr, "anchor");
  if (anchor === "ctr") return "middle";
  if (anchor === "b") return "bottom";
  return "top";
}

function parseTextBody(
  txBody: Element | undefined,
  theme: ThemeInfo,
  baseDefaults?: TextStyleDefaults,
): PptxTextBody | undefined {
  if (!txBody) return undefined;
  const bodyPr = firstChild(txBody, "bodyPr");
  const inset = (name: string, fallback: number) => {
    const value = numberAttr(bodyPr, name);
    return value !== undefined ? value / EMU_PER_POINT : fallback;
  };
  const insetLeft = Math.max(0, inset("lIns", 7.2));
  const insetTop = Math.max(0, inset("tIns", 3.6));
  const insetRight = Math.max(0, inset("rIns", 7.2));
  const insetBottom = Math.max(0, inset("bIns", 3.6));
  const wrap = attr(bodyPr, "wrap") !== "none";
  const anchor = parseVerticalAnchor(bodyPr);
  const autofit = bodyPr ? firstChild(bodyPr, "normAutofit") : undefined;
  const fontScaleValue = autofit ? numberAttr(autofit, "fontScale") : undefined;
  const fontScale =
    fontScaleValue !== undefined && fontScaleValue > 0
      ? clamp(fontScaleValue / 100000, 0.1, 1)
      : undefined;

  const levelDefaults = parseLevelRunDefaults(txBody, theme);
  const paragraphs: PptxParagraph[] = [];

  for (const paragraph of childElements(txBody, "p")) {
    const pPr = firstChild(paragraph, "pPr");
    const level = clamp(numberAttr(pPr, "lvl") ?? 0, 0, 8);
    const defRPr = pPr ? firstChild(pPr, "defRPr") : undefined;
    const paragraphDefaults = mergeTextStyles(
      baseDefaults,
      levelDefaults[level],
      parseRunProperties(defRPr, theme),
    );
    const alignment = parseParagraphAlignment(pPr);
    const bullet = parseParagraphBullet(pPr);
    const spacing = parseParagraphSpacing(pPr);
    const runs: PptxTextRun[] = [];

    for (const child of childElements(paragraph)) {
      const name = localName(child);
      if (name === "r" || name === "fld") {
        const rPr = firstChild(child, "rPr");
        const style = mergeTextStyles(
          paragraphDefaults,
          parseRunProperties(rPr, theme),
        );
        const text = childElements(child, "t")
          .map((node) => node.textContent ?? "")
          .join("");
        if (!text) continue;
        const run: PptxTextRun = {
          text,
          ...(style.bold ? { bold: true } : {}),
          ...(style.italic ? { italic: true } : {}),
          ...(style.underline ? { underline: true } : {}),
          ...(style.fontSize !== undefined ? { fontSize: style.fontSize } : {}),
          ...(style.color ? { color: style.color } : {}),
          ...(style.fontFamily ? { fontFamily: style.fontFamily } : {}),
        };
        runs.push(run);
      } else if (name === "br") {
        runs.push({ text: "\n" });
      }
    }

    const hasContent = runs.some((run) => run.text.length > 0);
    if (!hasContent && paragraphs.length > 0) {
      // Preserve blank paragraphs for spacing, but avoid leading empties.
      paragraphs.push({ runs: [] });
      continue;
    }
    if (!hasContent && paragraphs.length === 0 && alignment === undefined) {
      // Blank text boxes with no runs still need body geometry.
      continue;
    }
    paragraphs.push({
      runs,
      ...(alignment ? { alignment } : {}),
      ...(bullet !== undefined ? { bullet } : {}),
      ...(level > 0 ? { level } : {}),
      ...spacing,
    });
  }

  if (paragraphs.length === 0) return undefined;
  return {
    paragraphs,
    verticalAnchor: anchor,
    insetLeft,
    insetTop,
    insetRight,
    insetBottom,
    wrap,
    ...(fontScale !== undefined ? { fontScale } : {}),
  };
}

function parseXfrm(xfrm: Element | undefined): RawTransform | undefined {
  if (!xfrm) return undefined;
  const off = firstChild(xfrm, "off");
  const ext = firstChild(xfrm, "ext");
  if (!off || !ext) return undefined;
  const xEmu = numberAttr(off, "x");
  const yEmu = numberAttr(off, "y");
  const widthEmu = numberAttr(ext, "cx");
  const heightEmu = numberAttr(ext, "cy");
  if (
    xEmu === undefined ||
    yEmu === undefined ||
    widthEmu === undefined ||
    heightEmu === undefined
  ) {
    return undefined;
  }
  return {
    box: {
      x: xEmu / EMU_PER_POINT,
      y: yEmu / EMU_PER_POINT,
      width: Math.max(0, widthEmu / EMU_PER_POINT),
      height: Math.max(0, heightEmu / EMU_PER_POINT),
    },
    rotation: (numberAttr(xfrm, "rot") ?? 0) / 60000,
    flipH: attr(xfrm, "flipH") === "1" || attr(xfrm, "flipH") === "true",
    flipV: attr(xfrm, "flipV") === "1" || attr(xfrm, "flipV") === "true",
  };
}

function parseTheme(
  themeRoot: Element | undefined,
  clrMapElement: Element | undefined,
): ThemeInfo {
  const colors: Record<string, string> = { ...DEFAULT_THEME_COLORS };
  let majorFont = "Calibri";
  let minorFont = "Calibri";

  if (themeRoot) {
    const elements = firstChild(themeRoot, "themeElements");
    const scheme = elements ? firstChild(elements, "clrScheme") : undefined;
    if (scheme) {
      for (const slot of childElements(scheme)) {
        const name = localName(slot);
        const raw = normalizeHex(attr(slot, "val"));
        if (raw) {
          colors[name] = raw;
          continue;
        }
        for (const child of childElements(slot)) {
          const childName = localName(child);
          if (childName === "srgbClr") {
            const value = normalizeHex(attr(child, "val"));
            if (value) colors[name] = value;
          } else if (childName === "sysClr") {
            const value =
              normalizeHex(attr(child, "lastClr")) ??
              (attr(child, "val") === "window" ? "#FFFFFF" : "#000000");
            colors[name] = value;
          }
        }
      }
    }
    const fontScheme = elements ? firstChild(elements, "fontScheme") : undefined;
    if (fontScheme) {
      const major = firstChild(fontScheme, "majorFont");
      const minor = firstChild(fontScheme, "minorFont");
      majorFont =
        attr(major ? firstChild(major, "latin") : undefined, "typeface") ??
        majorFont;
      minorFont =
        attr(minor ? firstChild(minor, "latin") : undefined, "typeface") ??
        minorFont;
    }
  }

  const clrMap: Record<string, string> = { ...DEFAULT_CLR_MAP };
  if (clrMapElement) {
    for (const key of Object.keys(DEFAULT_CLR_MAP)) {
      const value = attr(clrMapElement, key);
      if (value) clrMap[key] = value;
    }
  }

  return { colors, clrMap, majorFont, minorFont };
}

function parseMasterTextStyles(
  masterRoot: Element | undefined,
  theme: ThemeInfo,
): MasterTextStyles {
  if (!masterRoot) return {};
  const txStyles = firstChild(masterRoot, "txStyles");
  if (!txStyles) return {};
  const read = (name: string): TextStyleDefaults | undefined => {
    const container = firstChild(txStyles, name);
    const levelProps = container ? firstChild(container, "lvl1pPr") : undefined;
    const defRPr = levelProps ? firstChild(levelProps, "defRPr") : undefined;
    return parseRunProperties(defRPr, theme);
  };
  return {
    title: read("titleStyle"),
    body: read("bodyStyle"),
    other: read("otherStyle"),
  };
}

function collectPlaceholders(
  root: Element | undefined,
  fallback: Map<string, PlaceholderInfo>,
): Map<string, PlaceholderInfo> {
  const map: Map<string, PlaceholderInfo> = new Map();
  if (!root) return map;
  const spTree = findSpTree(root);
  if (!spTree) return map;
  for (const shape of findDescendants(spTree, "sp")) {
    const nvSpPr = firstChild(shape, "nvSpPr");
    const nvPr = nvSpPr ? firstChild(nvSpPr, "nvPr") : undefined;
    const placeholder = nvPr ? firstChild(nvPr, "ph") : undefined;
    if (!placeholder) continue;
    const type = attr(placeholder, "type");
    const idx = attr(placeholder, "idx");
    const spPr = firstChild(shape, "spPr");
    const transform = parseXfrm(spPr ? firstChild(spPr, "xfrm") : undefined);
    const resolved = transform ?? findPlaceholder(fallback, idx, type);
    if (!resolved) continue;
    const info: PlaceholderInfo = {
      box: resolved.box,
      rotation: resolved.rotation,
      flipH: resolved.flipH,
      flipV: resolved.flipV,
      ...(type ? { type } : {}),
    };
    if (idx) map.set(`idx:${idx}`, info);
    if (type) map.set(`type:${type}`, info);
  }
  return map;
}

function findPlaceholder(
  placeholders: Map<string, PlaceholderInfo>,
  idx: string | undefined,
  type: string | undefined,
): PlaceholderInfo | undefined {
  if (idx) {
    const byIndex = placeholders.get(`idx:${idx}`);
    if (byIndex) return byIndex;
  }
  if (type) {
    const byType = placeholders.get(`type:${type}`);
    if (byType) return byType;
    if (type === "ctrTitle") {
      const title = placeholders.get("type:title");
      if (title) return title;
    }
    if (type === "subTitle") {
      const body = placeholders.get("type:body");
      if (body) return body;
    }
  }
  if (!idx && !type) {
    for (const value of placeholders.values()) return value;
  }
  return undefined;
}

function findSpTree(root: Element | undefined): Element | undefined {
  if (!root) return undefined;
  const cSld = firstChild(root, "cSld");
  return cSld ? firstChild(cSld, "spTree") : undefined;
}

function parseBackground(root: Element | undefined, theme: ThemeInfo): string | undefined {
  if (!root) return undefined;
  const cSld = firstChild(root, "cSld");
  const bg = cSld ? firstChild(cSld, "bg") : undefined;
  if (!bg) return undefined;
  const bgPr = firstChild(bg, "bgPr");
  if (bgPr) {
    const fill = parseFill(bgPr, theme);
    if (fill.fill) return fill.fill.color;
  }
  const bgRef = firstChild(bg, "bgRef");
  if (bgRef) {
    const color = readColor(bgRef, theme);
    if (color) return color.color;
  }
  return undefined;
}

function mediaType(bytes: Uint8Array): "jpg" | "png" | undefined {
  if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xd8) return "jpg";
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47
  ) {
    return "png";
  }
  return undefined;
}

function getMediaId(
  context: ParseContext,
  path: string,
): string | undefined {
  const existing = context.mediaByPath.get(path);
  if (existing) return existing;
  const bytes = context.files[path];
  if (!bytes) {
    context.warnings.add("Some linked or missing images were skipped.");
    return undefined;
  }
  const type = mediaType(bytes);
  if (!type) {
    context.warnings.add(
      "Some images used unsupported formats and were skipped.",
    );
    return undefined;
  }
  const id = `media${context.media.length + 1}`;
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  context.media.push({ id, type, bytes: copy.buffer });
  context.mediaByPath.set(path, id);
  return id;
}

function rawTransformFromBox(
  box: PptxBox,
  rotation = 0,
  flipH = false,
  flipV = false,
): RawTransform {
  return { box, rotation, flipH, flipV };
}

function makeBaseContext(
  files: Record<string, Uint8Array>,
  rels: RelationshipMap,
  theme: ThemeInfo,
  media: PptxMedia[],
  mediaByPath: Map<string, string>,
  warnings: Set<string>,
  layoutPlaceholders: Map<string, PlaceholderInfo>,
  masterPlaceholders: Map<string, PlaceholderInfo>,
  textStyles: MasterTextStyles,
  skipPlaceholders: boolean,
): ParseContext {
  return {
    files,
    rels,
    theme,
    media,
    mediaByPath,
    warnings,
    layoutPlaceholders,
    masterPlaceholders,
    textStyles,
    skipPlaceholders,
  };
}

function placeholderTextDefaults(
  type: string | undefined,
  context: ParseContext,
): TextStyleDefaults {
  const major = fontFamilyFromTypeface(context.theme.majorFont);
  const minor = fontFamilyFromTypeface(context.theme.minorFont);
  if (type === "title" || type === "ctrTitle") {
    return mergeTextStyles(
      { fontSize: 40, fontFamily: major },
      context.textStyles.title,
    );
  }
  if (type === "subTitle") {
    return mergeTextStyles(
      { fontSize: 24, fontFamily: minor },
      context.textStyles.body,
    );
  }
  if (!type || type === "body" || type === "obj" || type === "tbl" || type === "chart") {
    return mergeTextStyles(
      { fontSize: 18, fontFamily: minor },
      context.textStyles.body,
    );
  }
  return mergeTextStyles(
    { fontSize: 18, fontFamily: minor },
    context.textStyles.other,
  );
}

function parseShapeElement(
  shape: Element,
  context: ParseContext,
  resolver: TransformResolver,
): PptxElement[] {
  const nvSpPr = firstChild(shape, "nvSpPr");
  const nvPr = nvSpPr ? firstChild(nvSpPr, "nvPr") : undefined;
  const placeholder = nvPr ? firstChild(nvPr, "ph") : undefined;
  const placeholderType = attr(placeholder, "type");
  const placeholderIdx = attr(placeholder, "idx");

  if (placeholder && context.skipPlaceholders) return [];

  const spPr = firstChild(shape, "spPr");
  if (!spPr) return [];
  const rawTransform = parseXfrm(firstChild(spPr, "xfrm"));
  const inherited = placeholder
    ? (findPlaceholder(
        context.layoutPlaceholders,
        placeholderIdx,
        placeholderType,
      ) ??
      findPlaceholder(
        context.masterPlaceholders,
        placeholderIdx,
        placeholderType,
      ))
    : undefined;
  let transform = rawTransform;
  if (!transform && placeholder) {
    if (inherited) transform = inherited;
    else {
      context.warnings.add("Some slide placeholders were skipped.");
      return [];
    }
  }
  if (!transform) return [];
  if (transform.box.width <= 0 && transform.box.height <= 0) return [];
  if (transform.box.width < 0.25 && transform.box.height < 0.25) return [];

  const presetGeom = firstChild(spPr, "prstGeom");
  if (!presetGeom && firstChild(spPr, "custGeom")) {
    context.warnings.add("Some custom shapes were skipped.");
    return [];
  }
  const preset = attr(presetGeom, "prst") ?? "rect";
  let shapeKind: "rect" | "ellipse" | "line";
  if (preset === "ellipse" || preset === "circle") {
    shapeKind = "ellipse";
  } else if (
    preset === "line" ||
    preset === "straightConnector1" ||
    preset === "bentConnector2" ||
    preset === "bentConnector3" ||
    preset === "curvedConnector3"
  ) {
    shapeKind = "line";
  } else if (
    preset === "rect" ||
    preset === "roundRect" ||
    preset === "flowChartProcess" ||
    preset === "flowChartDecision" ||
    preset === "textBox"
  ) {
    shapeKind = preset === "flowChartDecision" ? "ellipse" : "rect";
  } else {
    shapeKind = "rect";
    context.warnings.add("Some shapes were simplified.");
  }

  const style = parseShapeStyle(shape, context.theme);
  const fillResult = parseFill(spPr, context.theme);
  if (fillResult.simplified) {
    context.warnings.add("Gradient and pattern fills were simplified.");
  }
  const fill = fillResult.specified ? fillResult.fill : style.fill;
  const stroke = parseStroke(spPr, context.theme, style.stroke);

  const txBody = firstChild(shape, "txBody");
  const baseDefaults = mergeTextStyles(
    placeholderTextDefaults(placeholderType ?? inherited?.type, context),
    style.textColor ? { color: style.textColor } : undefined,
  );
  const text = txBody ? parseTextBody(txBody, context.theme, baseDefaults) : undefined;
  const hasText = Boolean(
    text?.paragraphs.some((paragraph) =>
      paragraph.runs.some((run) => run.text.trim().length > 0),
    ),
  );
  if (!fill && !stroke && !hasText && shapeKind !== "line") return [];

  const resolved = resolver({
    ...rawTransformFromBox(
      transform.box,
      transform.rotation,
      transform.flipH,
      transform.flipV,
    ),
  });
  if (resolved.box.width <= 0 && resolved.box.height <= 0) return [];

  const element: PptxShapeElement = {
    kind: "shape",
    shape: shapeKind,
    box: resolved.box,
    rotation: resolved.rotation,
    ...(resolved.flipH ? { flipH: true } : {}),
    ...(resolved.flipV ? { flipV: true } : {}),
    ...(fill ? { fill } : {}),
    ...(stroke ? { stroke } : {}),
    ...(text ? { text } : {}),
  };
  return [element];
}

function parseConnectorElement(
  connector: Element,
  context: ParseContext,
  resolver: TransformResolver,
): PptxElement[] {
  const spPr = firstChild(connector, "spPr");
  if (!spPr) return [];
  const transform = parseXfrm(firstChild(spPr, "xfrm"));
  if (!transform) return [];
  const style = parseShapeStyle(connector, context.theme);
  const stroke = parseStroke(spPr, context.theme, style.stroke) ?? {
    color: "#000000",
    width: 1,
  };
  const resolved = resolver(transform);
  const element: PptxShapeElement = {
    kind: "shape",
    shape: "line",
    box: resolved.box,
    rotation: resolved.rotation,
    ...(resolved.flipH ? { flipH: true } : {}),
    ...(resolved.flipV ? { flipV: true } : {}),
    stroke,
  };
  return [element];
}

function parsePictureElement(
  picture: Element,
  context: ParseContext,
  resolver: TransformResolver,
): PptxElement[] {
  const nvPicPr = firstChild(picture, "nvPicPr");
  const nvPr = nvPicPr ? firstChild(nvPicPr, "nvPr") : undefined;
  if (
    nvPr &&
    (firstChild(nvPr, "videoFile") ||
      firstChild(nvPr, "audioFile") ||
      firstChild(nvPr, "media") ||
      firstChild(nvPr, "quickTimeFile"))
  ) {
    context.warnings.add("Audio and video were skipped.");
    return [];
  }
  const spPr = firstChild(picture, "spPr");
  const transform = parseXfrm(spPr ? firstChild(spPr, "xfrm") : undefined);
  if (!transform) return [];
  const blipFill = firstChild(picture, "blipFill");
  const blip = blipFill ? firstChild(blipFill, "blip") : undefined;
  if (!blip) return [];
  const embedId = namespacedAttr(blip, "embed");
  if (!embedId) {
    if (namespacedAttr(blip, "link") || attr(blip, "link")) {
      context.warnings.add("Linked images were skipped.");
    }
    return [];
  }
  const rel = context.rels.get(embedId);
  if (!rel || rel.external) {
    context.warnings.add("Linked images were skipped.");
    return [];
  }
  const mediaId = getMediaId(context, rel.target);
  if (!mediaId) return [];

  const srcRect = blipFill ? firstChild(blipFill, "srcRect") : undefined;
  let crop: PptxCrop | undefined;
  if (srcRect) {
    const left = clamp((numberAttr(srcRect, "l") ?? 0) / 100000, 0, 1);
    const top = clamp((numberAttr(srcRect, "t") ?? 0) / 100000, 0, 1);
    const right = clamp((numberAttr(srcRect, "r") ?? 0) / 100000, 0, 1);
    const bottom = clamp((numberAttr(srcRect, "b") ?? 0) / 100000, 0, 1);
    if (left + right < 0.999 && top + bottom < 0.999) {
      if (left > 0 || top > 0 || right > 0 || bottom > 0) {
        crop = { left, top, right, bottom };
      }
    }
  }
  const alphaMod = blip ? firstChild(blip, "alphaModFix") : undefined;
  const alphaValue = alphaMod ? numberAttr(alphaMod, "amt") : undefined;
  const opacity =
    alphaValue !== undefined ? clamp(alphaValue / 100000, 0, 1) : undefined;

  const resolved = resolver(transform);
  if (resolved.box.width <= 0 || resolved.box.height <= 0) return [];
  const element: PptxImageElement = {
    kind: "image",
    box: resolved.box,
    rotation: resolved.rotation,
    ...(resolved.flipH ? { flipH: true } : {}),
    ...(resolved.flipV ? { flipV: true } : {}),
    mediaId,
    ...(crop ? { crop } : {}),
    ...(opacity !== undefined && opacity < 1 ? { opacity } : {}),
  };
  return [element];
}

function normaliseNumberList(values: number[], target: number): number[] {
  const total = values.reduce((sum, value) => sum + Math.max(0, value), 0);
  if (!(total > 0) || !(target > 0)) return values.map(() => 0);
  return values.map((value) => (Math.max(0, value) / total) * target);
}

function parseTableElement(
  graphicData: Element,
  context: ParseContext,
  transform: RawTransform | undefined,
  resolver: TransformResolver,
): PptxElement[] {
  const table = firstChild(graphicData, "tbl");
  if (!table) return [];
  const grid = firstChild(table, "tblGrid");
  const columns = (grid ? childElements(grid, "gridCol") : [])
    .map((column) => (numberAttr(column, "w") ?? 0) / EMU_PER_POINT)
    .filter((width) => width > 0);
  if (columns.length === 0) return [];

  const rows: PptxTableRow[] = [];
  for (const rowElement of childElements(table, "tr")) {
    const height = (numberAttr(rowElement, "h") ?? 0) / EMU_PER_POINT;
    const cells: PptxTableCell[] = [];
    for (let column = 0; column < columns.length; column += 1) {
      const cellElement = childElements(rowElement, "tc")[column];
      if (!cellElement) {
        cells.push({});
        continue;
      }
      const txBody = firstChild(cellElement, "txBody");
      const baseDefaults = mergeTextStyles(
        context.textStyles.other,
        { fontSize: 14 },
      );
      const text = txBody
        ? parseTextBody(txBody, context.theme, baseDefaults)
        : undefined;
      const tcPr = firstChild(cellElement, "tcPr");
      const fillResult = parseFill(tcPr, context.theme);
      if (fillResult.simplified) {
        context.warnings.add("Gradient and pattern fills were simplified.");
      }
      cells.push({
        ...(text ? { text } : {}),
        ...(fillResult.fill ? { fill: fillResult.fill } : {}),
      });
    }
    rows.push({
      height: height > 0 ? height : 24,
      cells,
    });
  }
  if (rows.length === 0) return [];

  const totalWidth = columns.reduce((sum, width) => sum + width, 0);
  const totalHeight = rows.reduce((sum, row) => sum + row.height, 0);
  let box: PptxBox = transform
    ? transform.box
    : { x: 0, y: 0, width: totalWidth, height: totalHeight };
  if (transform) {
    const resolved = resolver(transform);
    box = resolved.box;
  }
  const scaledColumns = normaliseNumberList(columns, box.width);
  const scaledRows = rows.map((row) => ({
    ...row,
    height: (row.height / totalHeight) * box.height,
  }));

  const element: PptxTableElement = {
    kind: "table",
    box,
    columns: scaledColumns,
    rows: scaledRows,
  };
  return [element];
}

function parseGraphicFrameElement(
  frame: Element,
  context: ParseContext,
  resolver: TransformResolver,
): PptxElement[] {
  const transform = parseXfrm(firstChild(frame, "xfrm"));
  const graphic = firstChild(frame, "graphic");
  const graphicData = graphic ? firstChild(graphic, "graphicData") : undefined;
  if (!graphicData) return [];
  const uri = attr(graphicData, "uri") ?? "";
  if (uri.includes("/table")) {
    return parseTableElement(graphicData, context, transform, resolver);
  }
  if (uri.includes("/chart")) {
    context.warnings.add("Charts were skipped.");
    return [];
  }
  if (uri.includes("/diagram")) {
    context.warnings.add("SmartArt and diagrams were skipped.");
    return [];
  }
  if (uri.includes("/ole")) {
    context.warnings.add("Embedded objects were skipped.");
    return [];
  }
  context.warnings.add("Some embedded objects were skipped.");
  return [];
}

function makeGroupResolver(
  group: Element,
  outer: TransformResolver,
): TransformResolver {
  const spPr = firstChild(group, "grpSpPr");
  const xfrm = spPr ? firstChild(spPr, "xfrm") : undefined;
  if (!xfrm) return outer;
  const off = firstChild(xfrm, "off");
  const ext = firstChild(xfrm, "ext");
  const chOff = firstChild(xfrm, "chOff");
  const chExt = firstChild(xfrm, "chExt");
  if (!off || !ext || !chOff || !chExt) return outer;
  const offX = (numberAttr(off, "x") ?? 0) / EMU_PER_POINT;
  const offY = (numberAttr(off, "y") ?? 0) / EMU_PER_POINT;
  const extW = Math.max(0, (numberAttr(ext, "cx") ?? 0) / EMU_PER_POINT);
  const extH = Math.max(0, (numberAttr(ext, "cy") ?? 0) / EMU_PER_POINT);
  const childOffX = (numberAttr(chOff, "x") ?? 0) / EMU_PER_POINT;
  const childOffY = (numberAttr(chOff, "y") ?? 0) / EMU_PER_POINT;
  const childExtW = Math.max(0, (numberAttr(chExt, "cx") ?? 0) / EMU_PER_POINT);
  const childExtH = Math.max(0, (numberAttr(chExt, "cy") ?? 0) / EMU_PER_POINT);
  if (extW <= 0 || extH <= 0 || childExtW <= 0 || childExtH <= 0) return outer;
  const scaleX = extW / childExtW;
  const scaleY = extH / childExtH;
  const groupRotation = (numberAttr(xfrm, "rot") ?? 0) / 60000;
  const groupFlipH = attr(xfrm, "flipH") === "1" || attr(xfrm, "flipH") === "true";
  const groupFlipV = attr(xfrm, "flipV") === "1" || attr(xfrm, "flipV") === "true";
  const radians = (groupRotation * Math.PI) / 180;
  const cos = Math.cos(radians);
  const sin = Math.sin(radians);
  const centerX = offX + extW / 2;
  const centerY = offY + extH / 2;

  return (transform) => {
    const width = transform.box.width * scaleX;
    const height = transform.box.height * scaleY;
    let localX = (transform.box.x - childOffX) * scaleX;
    let localY = (transform.box.y - childOffY) * scaleY;
    if (groupFlipH) localX = extW - localX - width;
    if (groupFlipV) localY = extH - localY - height;
    const worldCenterX = offX + localX + width / 2;
    const worldCenterY = offY + localY + height / 2;
    const dx = worldCenterX - centerX;
    const dy = worldCenterY - centerY;
    const rotatedCenterX = centerX + dx * cos - dy * sin;
    const rotatedCenterY = centerY + dx * sin + dy * cos;
    return outer({
      box: {
        x: rotatedCenterX - width / 2,
        y: rotatedCenterY - height / 2,
        width,
        height,
      },
      rotation: transform.rotation + groupRotation,
      flipH: transform.flipH !== groupFlipH,
      flipV: transform.flipV !== groupFlipV,
    });
  };
}

function parseElementNode(
  element: Element,
  context: ParseContext,
  resolver: TransformResolver,
): PptxElement[] {
  const name = localName(element);
  if (name === "sp") return parseShapeElement(element, context, resolver);
  if (name === "cxnSp") return parseConnectorElement(element, context, resolver);
  if (name === "pic") return parsePictureElement(element, context, resolver);
  if (name === "graphicFrame") {
    return parseGraphicFrameElement(element, context, resolver);
  }
  if (name === "grpSp") {
    const childResolver = makeGroupResolver(element, resolver);
    const output: PptxElement[] = [];
    for (const child of childElements(element)) {
      const childName = localName(child);
      if (childName === "nvGrpSpPr" || childName === "grpSpPr") continue;
      output.push(...parseElementNode(child, context, childResolver));
    }
    return output;
  }
  if (name === "AlternateContent") {
    const fallback = firstChild(element, "Fallback");
    const choice = firstChild(element, "Choice");
    const selected = fallback ?? choice;
    if (!selected) return [];
    const output: PptxElement[] = [];
    for (const child of childElements(selected)) {
      output.push(...parseElementNode(child, context, resolver));
    }
    return output;
  }
  if (name === "contentPart") {
    context.warnings.add("Some embedded objects were skipped.");
    return [];
  }
  return [];
}

function parseTree(
  root: Element | undefined,
  context: ParseContext,
): PptxElement[] {
  const spTree = findSpTree(root);
  if (!spTree) return [];
  const output: PptxElement[] = [];
  for (const child of childElements(spTree)) {
    const name = localName(child);
    if (name === "nvGrpSpPr" || name === "grpSpPr") continue;
    output.push(...parseElementNode(child, context, (transform) => transform));
  }
  return output;
}

function scanUnsupportedSlideFeatures(
  root: Element | undefined,
  warnings: Set<string>,
): void {
  if (!root) return;
  if (
    findDescendants(root, "timing").length > 0 ||
    findDescendants(root, "transition").length > 0
  ) {
    warnings.add("Animations and transitions were skipped.");
  }
}

interface PartDetails {
  root: Element | undefined;
  rels: RelationshipMap;
  theme: ThemeInfo;
  placeholders: Map<string, PlaceholderInfo>;
  elements: PptxElement[];
  background?: string;
  textStyles: MasterTextStyles;
  master?: PartDetails;
}

export function parsePptx(input: Uint8Array): PptxPresentation {
  const files = loadZip(input);

  const rootRels = parseRels(files, "");
  let presentationRel = relationshipByType(rootRels, "/officeDocument");
  if (!presentationRel) {
    const fallbackRoot = parseXml(files, "ppt/presentation.xml")
      ? "ppt/presentation.xml"
      : undefined;
    if (fallbackRoot) {
      presentationRel = {
        id: "rId1",
        type: "http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument",
        target: fallbackRoot,
        external: false,
      };
    }
  }
  if (!presentationRel) {
    throw new Error("That file is not a valid .pptx presentation.");
  }
  const presentationPath = presentationRel.target;
  const presentationRoot = parseXml(files, presentationPath);
  if (!presentationRoot || localName(presentationRoot) !== "presentation") {
    throw new Error("That file is not a valid .pptx presentation.");
  }
  const presentationRels = parseRels(files, presentationPath);
  const slideSize = firstChild(presentationRoot, "sldSz");
  const widthEmu = numberAttr(slideSize, "cx");
  const heightEmu = numberAttr(slideSize, "cy");
  const width =
    widthEmu !== undefined && widthEmu > 0 ? widthEmu / EMU_PER_POINT : 720;
  const height =
    heightEmu !== undefined && heightEmu > 0 ? heightEmu / EMU_PER_POINT : 540;

  const slidePaths: string[] = [];
  const slideIdList = firstChild(presentationRoot, "sldIdLst");
  if (slideIdList) {
    for (const slideId of childElements(slideIdList, "sldId")) {
      const relId = namespacedAttr(slideId, "id");
      if (!relId) continue;
      const rel = presentationRels.get(relId);
      if (!rel || rel.external) continue;
      slidePaths.push(rel.target);
    }
  }
  if (slidePaths.length === 0) {
    throw new Error("That PowerPoint presentation has no slides.");
  }
  if (slidePaths.length > MAX_SLIDES) {
    throw new Error(
      `That PowerPoint presentation has more than ${MAX_SLIDES.toLocaleString()} slides.`,
    );
  }

  const media: PptxMedia[] = [];
  const mediaByPath = new Map<string, string>();
  const warnings = new Set<string>();
  const layoutCache = new Map<string, PartDetails>();
  const masterCache = new Map<string, PartDetails>();
  const xmlCache = new Map<string, Element | undefined>();

  const resolveXml = (path: string): Element | undefined => {
    if (xmlCache.has(path)) return xmlCache.get(path);
    const root = parseXml(files, path);
    xmlCache.set(path, root);
    return root;
  };

  const getMasterDetails = (masterPath: string): PartDetails => {
    const cached = masterCache.get(masterPath);
    if (cached) return cached;
    const root = resolveXml(masterPath);
    if (!root) {
      throw new Error("That PowerPoint presentation is damaged or incomplete.");
    }
    const rels = parseRels(files, masterPath);
    const themeRel = relationshipByType(rels, "/theme");
    const themeRoot = themeRel ? resolveXml(themeRel.target) : undefined;
    const clrMap = firstChild(root, "clrMap");
    const theme = parseTheme(themeRoot, clrMap);
    const textStyles = parseMasterTextStyles(root, theme);
    const background = parseBackground(root, theme);
    const context = makeBaseContext(
      files,
      rels,
      theme,
      media,
      mediaByPath,
      warnings,
      new Map(),
      new Map(),
      textStyles,
      true,
    );
    const elements = parseTree(root, context);
    const result: PartDetails = {
      root,
      rels,
      theme,
      placeholders: new Map(),
      elements,
      ...(background ? { background } : {}),
      textStyles,
    };
    masterCache.set(masterPath, result);
    return result;
  };

  const fallbackTheme = parseTheme(undefined, undefined);
  const presentationMasterRel = relationshipByType(
    presentationRels,
    "/slideMaster",
  );
  let defaultMaster: PartDetails | undefined;
  const getDefaultMaster = (): PartDetails | undefined => {
    if (defaultMaster) return defaultMaster;
    if (!presentationMasterRel) return undefined;
    try {
      defaultMaster = getMasterDetails(presentationMasterRel.target);
    } catch {
      defaultMaster = undefined;
    }
    return defaultMaster;
  };
  const emptyMaster = (): PartDetails => ({
    root: undefined,
    rels: new Map(),
    theme: fallbackTheme,
    placeholders: new Map(),
    elements: [],
    textStyles: {},
  });

  const getLayoutDetails = (layoutPath: string | undefined): PartDetails => {
    if (!layoutPath) {
      const master = getDefaultMaster() ?? emptyMaster();
      return {
        root: undefined,
        rels: new Map(),
        theme: master.theme,
        placeholders: new Map(),
        elements: [],
        ...(master.background ? { background: master.background } : {}),
        textStyles: master.textStyles,
        master,
      };
    }
    const cached = layoutCache.get(layoutPath);
    if (cached) return cached;
    const root = resolveXml(layoutPath);
    if (!root) {
      throw new Error("That PowerPoint presentation is damaged or incomplete.");
    }
    const rels = parseRels(files, layoutPath);
    const masterRel = relationshipByType(rels, "/slideMaster");
    let master: PartDetails | undefined;
    if (masterRel) {
      try {
        master = getMasterDetails(masterRel.target);
      } catch {
        master = undefined;
      }
    }
    master = master ?? getDefaultMaster();
    const theme = master?.theme ?? fallbackTheme;
    const textStyles = master?.textStyles ?? {};
    const background = parseBackground(root, theme);
    const basePlaceholders = master
      ? collectPlaceholders(master.root, new Map())
      : new Map<string, PlaceholderInfo>();
    const placeholders = collectPlaceholders(root, basePlaceholders);
    const context = makeBaseContext(
      files,
      rels,
      theme,
      media,
      mediaByPath,
      warnings,
      placeholders,
      basePlaceholders,
      textStyles,
      true,
    );
    const elements = parseTree(root, context);
    const result: PartDetails = {
      root,
      rels,
      theme,
      placeholders,
      elements,
      ...(background ? { background } : {}),
      textStyles,
      ...(master ? { master } : {}),
    };
    layoutCache.set(layoutPath, result);
    return result;
  };

  const slides: PptxSlide[] = [];
  for (const slidePath of slidePaths) {
    const slideRoot = resolveXml(slidePath);
    if (!slideRoot) {
      throw new Error(
        "That PowerPoint presentation is damaged or incomplete.",
      );
    }
    const slideRels = parseRels(files, slidePath);
    const layoutRel = relationshipByType(slideRels, "/slideLayout");
    const layout = getLayoutDetails(layoutRel?.target);
    const master = layout.master;
    const masterPlaceholders = master?.root
      ? collectPlaceholders(master.root, new Map())
      : new Map<string, PlaceholderInfo>();

    scanUnsupportedSlideFeatures(slideRoot, warnings);
    scanUnsupportedSlideFeatures(layout.root, warnings);
    if (master?.root) scanUnsupportedSlideFeatures(master.root, warnings);

    const slideBackground = parseBackground(slideRoot, layout.theme);
    const background =
      slideBackground ?? layout.background ?? master?.background;
    const context = makeBaseContext(
      files,
      slideRels,
      layout.theme,
      media,
      mediaByPath,
      warnings,
      layout.placeholders,
      masterPlaceholders,
      layout.textStyles,
      false,
    );
    const elements: PptxElement[] = [];
    if (master) elements.push(...master.elements);
    elements.push(...layout.elements);
    elements.push(...parseTree(slideRoot, context));
    slides.push({
      ...(background ? { background } : {}),
      elements,
    });
  }

  if (slides.length === 0) {
    throw new Error("That PowerPoint presentation has no slides.");
  }

  return {
    width,
    height,
    slides,
    media,
    warnings: [...warnings],
  };
}
