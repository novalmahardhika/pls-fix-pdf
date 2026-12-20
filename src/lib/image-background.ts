"use client";

import { FileValidationError, assertImageFile } from "./files";
import type { PixelBuffer } from "./pixels";

export interface RgbColor {
  r: number;
  g: number;
  b: number;
}

export type ImageFit = "cover" | "contain";

export type BackgroundReplacement =
  | { kind: "transparent" }
  | { kind: "color"; color: string }
  | {
      kind: "image";
      image: PixelBuffer;
      fit: ImageFit;
      /** 0..1 */
      opacity: number;
    };

export type BackgroundReplacementKind = "transparent" | "color" | "image";

export type OutputImageFormat = "png" | "jpg" | "webp";

/** Builds the replacement object for the selected replacement mode. */
export function createBackgroundReplacement(
  kind: BackgroundReplacementKind,
  options: {
    color: string;
    image: PixelBuffer | null;
    fit: ImageFit;
    /** 0..1 */
    opacity: number;
  },
): BackgroundReplacement {
  if (kind === "color") return { kind: "color", color: options.color };
  if (kind === "image" && options.image) {
    return {
      kind: "image",
      image: options.image,
      fit: options.fit,
      opacity: options.opacity,
    };
  }
  return { kind: "transparent" };
}

/** Longest side of an edited source image, in pixels. */
export const MAX_BACKGROUND_IMAGE_SIDE = 2000;
/** Longest side used for the live editor preview. */
export const PREVIEW_IMAGE_SIDE = 1400;
/** Longest side for an uploaded background image. */
export const MAX_BACKGROUND_SOURCE_SIDE = 1600;
export const DEFAULT_TOLERANCE = 14;
export const WHITE: RgbColor = { r: 255, g: 255, b: 255 };

export function parseHexColor(value: string): RgbColor {
  const normalized = value.trim().replace(/^#/, "");
  const hex =
    normalized.length === 3
      ? normalized
          .split("")
          .map((char) => char + char)
          .join("")
      : normalized;
  if (!/^[0-9a-fA-F]{6}$/.test(hex)) return WHITE;
  const value24 = Number.parseInt(hex, 16);
  return {
    r: (value24 >> 16) & 255,
    g: (value24 >> 8) & 255,
    b: value24 & 255,
  };
}

function toleranceToDistance(tolerance: number): number {
  const clamped = Math.min(100, Math.max(0, tolerance));
  return (clamped / 100) * 255;
}

function colorDistance(
  data: Uint8ClampedArray,
  offset: number,
  color: RgbColor,
): number {
  const dr = (data[offset] ?? 0) - color.r;
  const dg = (data[offset + 1] ?? 0) - color.g;
  const db = (data[offset + 2] ?? 0) - color.b;
  return Math.sqrt(dr * dr + dg * dg + db * db);
}

/**
 * Flood-fills from the frame edges and marks the connected region matching the
 * dominant opaque border color (within `tolerance`) as background (1). Fully
 * transparent pixels always count as background. This behaves like a magic
 * wand applied to the backdrop and keeps a subject that touches an edge.
 */
export function detectBackgroundMask(
  image: PixelBuffer,
  options: { tolerance: number },
): Uint8Array {
  const { data, width, height } = image;
  const total = width * height;
  const mask = new Uint8Array(total);
  if (total === 0) return mask;

  // Transparent pixels are already empty, so they never belong to the subject.
  for (let index = 0; index < total; index += 1) {
    if ((data[index * 4 + 3] ?? 255) === 0) mask[index] = 1;
  }

  const border: number[] = [];
  for (let x = 0; x < width; x += 1) {
    border.push(x);
    if (height > 1) border.push((height - 1) * width + x);
  }
  for (let y = 1; y < height - 1; y += 1) {
    border.push(y * width);
    if (width > 1) border.push(y * width + width - 1);
  }

  // A transparent frame already has a cutout. Keep opaque edge pixels as
  // subject and only treat transparent pixels as background.
  if (border.some((index) => (data[index * 4 + 3] ?? 255) === 0)) {
    return mask;
  }

  // Find the dominant opaque border color (the backdrop) in 5-bit buckets.
  const buckets = new Map<
    number,
    { count: number; r: number; g: number; b: number }
  >();
  for (const index of border) {
    const offset = index * 4;
    const r = data[offset] ?? 0;
    const g = data[offset + 1] ?? 0;
    const b = data[offset + 2] ?? 0;
    const key = ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3);
    const bucket = buckets.get(key);
    if (bucket) {
      bucket.count += 1;
      bucket.r += r;
      bucket.g += g;
      bucket.b += b;
    } else {
      buckets.set(key, { count: 1, r, g, b });
    }
  }

  let dominant: { count: number; r: number; g: number; b: number } | null =
    null;
  for (const bucket of buckets.values()) {
    if (!dominant || bucket.count > dominant.count) dominant = bucket;
  }
  if (!dominant) return mask;

  const reference: RgbColor = {
    r: Math.round(dominant.r / dominant.count),
    g: Math.round(dominant.g / dominant.count),
    b: Math.round(dominant.b / dominant.count),
  };
  const maxDistance = toleranceToDistance(options.tolerance);
  const stack = new Int32Array(total);
  let top = 0;

  for (const index of border) {
    if (mask[index] === 1) continue;
    if (colorDistance(data, index * 4, reference) > maxDistance) continue;
    mask[index] = 1;
    stack[top++] = index;
  }

  while (top > 0) {
    const index = stack[--top] ?? 0;
    const x = index % width;
    const y = (index - x) / width;

    if (x > 0) {
      const next = index - 1;
      if (
        mask[next] === 0 &&
        colorDistance(data, next * 4, reference) <= maxDistance
      ) {
        mask[next] = 1;
        stack[top++] = next;
      }
    }
    if (x < width - 1) {
      const next = index + 1;
      if (
        mask[next] === 0 &&
        colorDistance(data, next * 4, reference) <= maxDistance
      ) {
        mask[next] = 1;
        stack[top++] = next;
      }
    }
    if (y > 0) {
      const next = index - width;
      if (
        mask[next] === 0 &&
        colorDistance(data, next * 4, reference) <= maxDistance
      ) {
        mask[next] = 1;
        stack[top++] = next;
      }
    }
    if (y < height - 1) {
      const next = index + width;
      if (
        mask[next] === 0 &&
        colorDistance(data, next * 4, reference) <= maxDistance
      ) {
        mask[next] = 1;
        stack[top++] = next;
      }
    }
  }

  return mask;
}

/** A point in normalized image coordinates. */
export interface BackgroundStrokePoint {
  /** 0..1 across the image width. */
  x: number;
  /** 0..1 across the image height. */
  y: number;
}

export type BackgroundStrokeMode = "add" | "subtract";

/** A freehand brush selection drawn on the preview in normalized coordinates. */
export interface BackgroundStroke {
  kind: "stroke";
  mode: BackgroundStrokeMode;
  /** Brush diameter as a fraction of the image's longer side. */
  size: number;
  points: readonly BackgroundStrokePoint[];
}

/** A closed polygon lasso selection in normalized coordinates. */
export interface BackgroundPolygon {
  kind: "polygon";
  mode: BackgroundStrokeMode;
  points: readonly BackgroundStrokePoint[];
  /** Corner radius as a fraction of the image's longer side; 0 keeps sharp corners. */
  cornerRadius: number;
}

/** One manual selection shape, staged in order before it is applied. */
export type BackgroundSelection = BackgroundStroke | BackgroundPolygon;

/** A staged selection that has been applied to the background mask. */
export interface BackgroundEdit {
  action: "remove" | "restore";
  selections: readonly BackgroundSelection[];
}

function paintDisc(
  mask: Uint8Array,
  width: number,
  height: number,
  centerX: number,
  centerY: number,
  radius: number,
  value: 0 | 1,
): void {
  const minX = Math.max(0, Math.floor(centerX - radius));
  const maxX = Math.min(width - 1, Math.ceil(centerX + radius));
  const minY = Math.max(0, Math.floor(centerY - radius));
  const maxY = Math.min(height - 1, Math.ceil(centerY + radius));
  const radiusSq = radius * radius;
  for (let y = minY; y <= maxY; y += 1) {
    const dy = y + 0.5 - centerY;
    for (let x = minX; x <= maxX; x += 1) {
      const dx = x + 0.5 - centerX;
      if (dx * dx + dy * dy <= radiusSq) {
        mask[y * width + x] = value;
      }
    }
  }
}

function paintStroke(
  mask: Uint8Array,
  width: number,
  height: number,
  stroke: BackgroundStroke,
): void {
  if (stroke.points.length === 0) return;
  const longest = Math.max(width, height);
  const value: 0 | 1 = stroke.mode === "add" ? 1 : 0;
  const radius = Math.max(0.5, (stroke.size * longest) / 2);
  const spacing = Math.max(0.5, radius / 2);

  let previous: BackgroundStrokePoint | null = null;
  for (const point of stroke.points) {
    const centerX = point.x * width;
    const centerY = point.y * height;
    paintDisc(mask, width, height, centerX, centerY, radius, value);

    if (previous) {
      const fromX = previous.x * width;
      const fromY = previous.y * height;
      const distance = Math.hypot(centerX - fromX, centerY - fromY);
      const steps = Math.floor(distance / spacing);
      for (let step = 1; step < steps; step += 1) {
        const t = step / steps;
        paintDisc(
          mask,
          width,
          height,
          fromX + (centerX - fromX) * t,
          fromY + (centerY - fromY) * t,
          radius,
          value,
        );
      }
    }
    previous = point;
  }
}

const ROUNDED_CORNER_SEGMENTS = 8;

/**
 * Rounds the corners of a polygon lasso using quadratic curves between points
 * set back from each vertex. `cornerRadius` is a fraction of the image's longer
 * side, so preview and export produce the same normalized outline. Sharp
 * polygons and degenerate corners return the original vertices.
 */
export function buildRoundedPolygonPoints(
  points: readonly BackgroundStrokePoint[],
  width: number,
  height: number,
  cornerRadius: number,
): BackgroundStrokePoint[] {
  if (
    points.length < 3 ||
    cornerRadius <= 0 ||
    width <= 0 ||
    height <= 0
  ) {
    return points.map((point) => ({ x: point.x, y: point.y }));
  }

  const radius = cornerRadius * Math.max(width, height);
  const rounded: BackgroundStrokePoint[] = [];
  const total = points.length;

  for (let index = 0; index < total; index += 1) {
    const current = points[index];
    const previous = points[(index - 1 + total) % total];
    const next = points[(index + 1) % total];
    if (!current) continue;
    if (!previous || !next) {
      rounded.push({ x: current.x, y: current.y });
      continue;
    }

    const centerX = current.x * width;
    const centerY = current.y * height;
    const previousX = previous.x * width;
    const previousY = previous.y * height;
    const nextX = next.x * width;
    const nextY = next.y * height;
    const previousDx = previousX - centerX;
    const previousDy = previousY - centerY;
    const nextDx = nextX - centerX;
    const nextDy = nextY - centerY;
    const previousLength = Math.hypot(previousDx, previousDy);
    const nextLength = Math.hypot(nextDx, nextDy);

    if (previousLength < 1e-6 || nextLength < 1e-6) {
      rounded.push({ x: current.x, y: current.y });
      continue;
    }

    const offset = Math.min(
      radius,
      previousLength / 2,
      nextLength / 2,
    );
    if (offset <= 1e-6) {
      rounded.push({ x: current.x, y: current.y });
      continue;
    }

    const startX = centerX + (previousDx / previousLength) * offset;
    const startY = centerY + (previousDy / previousLength) * offset;
    const endX = centerX + (nextDx / nextLength) * offset;
    const endY = centerY + (nextDy / nextLength) * offset;

    for (let step = 0; step <= ROUNDED_CORNER_SEGMENTS; step += 1) {
      const t = step / ROUNDED_CORNER_SEGMENTS;
      const inverse = 1 - t;
      rounded.push({
        x:
          (inverse * inverse * startX +
            2 * inverse * t * centerX +
            t * t * endX) /
          width,
        y:
          (inverse * inverse * startY +
            2 * inverse * t * centerY +
            t * t * endY) /
          height,
      });
    }
  }

  return rounded;
}

/** Strongest gradient the magnetic lasso treats as a full-strength edge. */
const MAX_EDGE_STRENGTH = 700;

const edgeStrengthCache = new WeakMap<PixelBuffer, Float32Array>();

/**
 * Computes a per-pixel Sobel gradient magnitude over RGBA (cached per buffer)
 * so the magnetic lasso can look for nearby edges on every pointer move.
 * Alpha participates, so cutout boundaries attract the lasso too.
 */
export function computeEdgeStrength(image: PixelBuffer): Float32Array {
  const cached = edgeStrengthCache.get(image);
  if (cached) return cached;

  const { width, height, data } = image;
  const strength = new Float32Array(width * height);
  const channelAt = (x: number, y: number, channel: number): number => {
    const clampedX = Math.max(0, Math.min(width - 1, x));
    const clampedY = Math.max(0, Math.min(height - 1, y));
    return data[(clampedY * width + clampedX) * 4 + channel] ?? 0;
  };

  for (let y = 1; y < height - 1; y += 1) {
    for (let x = 1; x < width - 1; x += 1) {
      let best = 0;
      for (let channel = 0; channel < 4; channel += 1) {
        const topLeft = channelAt(x - 1, y - 1, channel);
        const top = channelAt(x, y - 1, channel);
        const topRight = channelAt(x + 1, y - 1, channel);
        const left = channelAt(x - 1, y, channel);
        const right = channelAt(x + 1, y, channel);
        const bottomLeft = channelAt(x - 1, y + 1, channel);
        const bottom = channelAt(x, y + 1, channel);
        const bottomRight = channelAt(x + 1, y + 1, channel);
        const gradientX =
          topRight +
          2 * right +
          bottomRight -
          (topLeft + 2 * left + bottomLeft);
        const gradientY =
          bottomLeft +
          2 * bottom +
          bottomRight -
          (topLeft + 2 * top + topRight);
        best = Math.max(best, Math.hypot(gradientX, gradientY));
      }
      strength[y * width + x] = best;
    }
  }

  edgeStrengthCache.set(image, strength);
  return strength;
}

export interface EdgeSnapOptions {
  /** Search radius as a fraction of the image's longer side. */
  radius: number;
  /** 0..1; higher values require stronger gradients before snapping. */
  sensitivity: number;
}

/**
 * Snaps a normalized point to the strongest image edge within the search
 * radius, like a magnetic lasso. Edges are scored by gradient strength with a
 * tie-break toward the cursor; when nothing qualifies, the original point is
 * returned unchanged.
 */
export function snapPointToEdge(
  image: PixelBuffer,
  point: BackgroundStrokePoint,
  options: EdgeSnapOptions,
): BackgroundStrokePoint {
  const { width, height } = image;
  if (width <= 0 || height <= 0) return point;

  const strength = computeEdgeStrength(image);
  const radius = Math.max(1, options.radius * Math.max(width, height));
  const centerX = point.x * width;
  const centerY = point.y * height;
  const minX = Math.max(1, Math.floor(centerX - radius));
  const maxX = Math.min(width - 2, Math.ceil(centerX + radius));
  const minY = Math.max(1, Math.floor(centerY - radius));
  const maxY = Math.min(height - 2, Math.ceil(centerY + radius));
  const sensitivity = Math.min(1, Math.max(0, options.sensitivity));
  const minStrength = (1 - sensitivity) * MAX_EDGE_STRENGTH;

  let bestX = -1;
  let bestY = -1;
  let bestScore = 0;

  for (let y = minY; y <= maxY; y += 1) {
    const dy = y + 0.5 - centerY;
    for (let x = minX; x <= maxX; x += 1) {
      const dx = x + 0.5 - centerX;
      const distance = Math.hypot(dx, dy);
      if (distance > radius) continue;
      const value = strength[y * width + x] ?? 0;
      if (value < minStrength) continue;
      const score = value * (1 - 0.5 * (distance / radius));
      if (score > bestScore) {
        bestScore = score;
        bestX = x;
        bestY = y;
      }
    }
  }

  if (bestX < 0 || bestY < 0) return point;
  return { x: bestX / width, y: bestY / height };
}

/**
 * Rasterizes a closed polygon with an even-odd scanline fill using pixel
 * centers, so self-intersections and holes behave like a standard lasso.
 */
function fillPolygon(
  mask: Uint8Array,
  width: number,
  height: number,
  polygon: BackgroundPolygon,
): void {
  if (polygon.points.length < 3) return;
  const value: 0 | 1 = polygon.mode === "add" ? 1 : 0;
  const roundedPoints = buildRoundedPolygonPoints(
    polygon.points,
    width,
    height,
    polygon.cornerRadius,
  );
  const vertices = roundedPoints.map((point) => ({
    x: Math.max(0, Math.min(width, point.x * width)),
    y: Math.max(0, Math.min(height, point.y * height)),
  }));

  let minY = Number.POSITIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  for (const vertex of vertices) {
    if (vertex.y < minY) minY = vertex.y;
    if (vertex.y > maxY) maxY = vertex.y;
  }
  if (!Number.isFinite(minY) || !Number.isFinite(maxY)) return;

  const firstRow = Math.max(0, Math.ceil(minY - 0.5));
  const lastRow = Math.min(height - 1, Math.floor(maxY - 0.5));
  const crossings: number[] = [];

  for (let y = firstRow; y <= lastRow; y += 1) {
    const scanY = y + 0.5;
    crossings.length = 0;
    for (
      let current = 0, previous = vertices.length - 1;
      current < vertices.length;
      previous = current, current += 1
    ) {
      const a = vertices[previous];
      const b = vertices[current];
      if (!a || !b) continue;
      if ((a.y > scanY) !== (b.y > scanY)) {
        const t = (scanY - a.y) / (b.y - a.y);
        crossings.push(a.x + t * (b.x - a.x));
      }
    }
    crossings.sort((a, b) => a - b);
    for (let index = 0; index + 1 < crossings.length; index += 2) {
      const startX = crossings[index] ?? 0;
      const endX = crossings[index + 1] ?? 0;
      const fromX = Math.max(0, Math.ceil(startX - 0.5));
      const toX = Math.min(width - 1, Math.floor(endX - 0.5));
      for (let x = fromX; x <= toX; x += 1) {
        mask[y * width + x] = value;
      }
    }
  }
}

/**
 * Applies manual brush strokes and polygon lasso selections in order. Brush
 * "add" and polygon "add" mark areas (1); "subtract" clears them (0). All
 * coordinates are normalized and sizes proportional, so the same edits apply
 * to the preview and the full-resolution export.
 */
export function applyBackgroundSelections(
  mask: Uint8Array,
  width: number,
  height: number,
  selections: readonly BackgroundSelection[],
): void {
  if (width <= 0 || height <= 0) return;

  for (const selection of selections) {
    if (selection.kind === "stroke") {
      paintStroke(mask, width, height, selection);
    } else {
      fillPolygon(mask, width, height, selection);
    }
  }
}

/**
 * Applies staged selection edits on top of a background mask. Each edit first
 * rasterizes its selection shapes, then marks those pixels as background
 * ("remove") or subject ("restore"). Order matters, so later edits win.
 */
export function applyBackgroundEdits(
  mask: Uint8Array,
  width: number,
  height: number,
  edits: readonly BackgroundEdit[],
): void {
  if (width <= 0 || height <= 0 || edits.length === 0) return;
  const selection = new Uint8Array(width * height);

  for (const edit of edits) {
    if (edit.selections.length === 0) continue;
    selection.fill(0);
    applyBackgroundSelections(selection, width, height, edit.selections);
    const value: 0 | 1 = edit.action === "remove" ? 1 : 0;
    for (let index = 0; index < selection.length; index += 1) {
      if (selection[index] === 1) mask[index] = value;
    }
  }
}

/**
 * Converts a binary mask into per-pixel subject alpha (0..255). With feather
 * on, subject pixels touching the background fade gently for smoother edges.
 */
export function buildAlphaMask(
  image: PixelBuffer,
  mask: Uint8Array,
  feather: boolean,
): Uint8ClampedArray {
  const { width, height, data } = image;
  const total = width * height;
  const alpha = new Uint8ClampedArray(total);
  for (let index = 0; index < total; index += 1) {
    alpha[index] =
      mask[index] === 1 ? 0 : (data[index * 4 + 3] ?? 255);
  }
  if (!feather) return alpha;

  const EDGE_FADE = 0.65;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const index = y * width + x;
      if (mask[index] === 1) continue;
      const sourceAlpha = alpha[index] ?? 0;
      if (sourceAlpha === 0) continue;
      let backgroundNeighbors = 0;
      for (let dy = -1; dy <= 1; dy += 1) {
        for (let dx = -1; dx <= 1; dx += 1) {
          if (dx === 0 && dy === 0) continue;
          const nx = x + dx;
          const ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
          if (mask[ny * width + nx] === 1) backgroundNeighbors += 1;
        }
      }
      if (backgroundNeighbors === 0) continue;
      alpha[index] = Math.round(
        sourceAlpha * (1 - (backgroundNeighbors / 8) * EDGE_FADE),
      );
    }
  }
  return alpha;
}

function sampleImageBilinear(
  image: PixelBuffer,
  x: number,
  y: number,
): [number, number, number, number] {
  const x0 = Math.max(0, Math.min(image.width - 1, Math.floor(x)));
  const y0 = Math.max(0, Math.min(image.height - 1, Math.floor(y)));
  const x1 = Math.min(image.width - 1, x0 + 1);
  const y1 = Math.min(image.height - 1, y0 + 1);
  const fx = Math.max(0, Math.min(1, x - x0));
  const fy = Math.max(0, Math.min(1, y - y0));

  const offsets = [
    (y0 * image.width + x0) * 4,
    (y0 * image.width + x1) * 4,
    (y1 * image.width + x0) * 4,
    (y1 * image.width + x1) * 4,
  ];
  const weights = [
    (1 - fx) * (1 - fy),
    fx * (1 - fy),
    (1 - fx) * fy,
    fx * fy,
  ];
  const channels: [number, number, number, number] = [0, 0, 0, 0];
  for (let corner = 0; corner < 4; corner += 1) {
    const offset = offsets[corner] ?? 0;
    const weight = weights[corner] ?? 0;
    channels[0] += (image.data[offset] ?? 0) * weight;
    channels[1] += (image.data[offset + 1] ?? 0) * weight;
    channels[2] += (image.data[offset + 2] ?? 0) * weight;
    channels[3] += (image.data[offset + 3] ?? 0) * weight;
  }
  return channels;
}

function sampleBackground(
  image: PixelBuffer,
  width: number,
  height: number,
  background: { image: PixelBuffer; fit: ImageFit; opacity: number },
  x: number,
  y: number,
): [number, number, number, number] | null {
  const source = background.image;
  if (source.width <= 0 || source.height <= 0) return null;
  const scale =
    background.fit === "cover"
      ? Math.max(width / source.width, height / source.height)
      : Math.min(width / source.width, height / source.height);
  const drawnWidth = source.width * scale;
  const drawnHeight = source.height * scale;
  const originX = (width - drawnWidth) / 2;
  const originY = (height - drawnHeight) / 2;
  const localX = x + 0.5 - originX;
  const localY = y + 0.5 - originY;

  if (background.fit === "contain") {
    if (
      localX < 0 ||
      localY < 0 ||
      localX >= drawnWidth ||
      localY >= drawnHeight
    ) {
      return null;
    }
  }

  const sourceX = Math.max(
    0,
    Math.min(source.width - 1, localX / scale - 0.5),
  );
  const sourceY = Math.max(
    0,
    Math.min(source.height - 1, localY / scale - 0.5),
  );
  const [red, green, blue, alpha] = sampleImageBilinear(
    source,
    sourceX,
    sourceY,
  );
  const opacity = Math.min(1, Math.max(0, background.opacity));
  return [red, green, blue, (alpha / 255) * opacity];
}

/**
 * Replaces the masked-out pixels with transparency, a solid color, or an
 * image, returning a new RGBA buffer.
 */
export function compositeBackground(
  image: PixelBuffer,
  alphaMask: Uint8ClampedArray,
  replacement: BackgroundReplacement,
): PixelBuffer {
  const { width, height, data } = image;
  const total = width * height;
  const out = new Uint8ClampedArray(total * 4);
  const solid =
    replacement.kind === "color"
      ? parseHexColor(replacement.color)
      : replacement.kind === "image"
        ? WHITE
        : null;

  for (let index = 0; index < total; index += 1) {
    const offset = index * 4;
    const foregroundAlpha = (alphaMask[index] ?? 0) / 255;
    const foregroundRed = data[offset] ?? 0;
    const foregroundGreen = data[offset + 1] ?? 0;
    const foregroundBlue = data[offset + 2] ?? 0;

    let backgroundRed = 0;
    let backgroundGreen = 0;
    let backgroundBlue = 0;
    let backgroundAlpha = 0;

    if (replacement.kind === "color" && solid) {
      backgroundRed = solid.r;
      backgroundGreen = solid.g;
      backgroundBlue = solid.b;
      backgroundAlpha = 1;
    } else if (replacement.kind === "image") {
      const x = index % width;
      const y = (index - x) / width;
      const sample = sampleBackground(
        replacement.image,
        width,
        height,
        replacement,
        x,
        y,
      );
      if (sample) {
        backgroundRed = sample[0];
        backgroundGreen = sample[1];
        backgroundBlue = sample[2];
        backgroundAlpha = sample[3];
      }
    }

    const outputAlpha =
      foregroundAlpha + backgroundAlpha * (1 - foregroundAlpha);
    if (outputAlpha <= 0) continue;

    const inverse = backgroundAlpha * (1 - foregroundAlpha);
    out[offset] = Math.round(
      (foregroundRed * foregroundAlpha + backgroundRed * inverse) /
        outputAlpha,
    );
    out[offset + 1] = Math.round(
      (foregroundGreen * foregroundAlpha + backgroundGreen * inverse) /
        outputAlpha,
    );
    out[offset + 2] = Math.round(
      (foregroundBlue * foregroundAlpha + backgroundBlue * inverse) /
        outputAlpha,
    );
    out[offset + 3] = Math.round(outputAlpha * 255);
  }

  return { data: out, width, height };
}

/** Flattens any transparency onto a solid color, used for opaque exports. */
export function flattenImage(
  image: PixelBuffer,
  color: RgbColor = WHITE,
): PixelBuffer {
  const { data, width, height } = image;
  const out = new Uint8ClampedArray(data.length);
  for (let offset = 0; offset < data.length; offset += 4) {
    const alpha = (data[offset + 3] ?? 255) / 255;
    const inverse = 1 - alpha;
    out[offset] = Math.round((data[offset] ?? 0) * alpha + color.r * inverse);
    out[offset + 1] = Math.round(
      (data[offset + 1] ?? 0) * alpha + color.g * inverse,
    );
    out[offset + 2] = Math.round(
      (data[offset + 2] ?? 0) * alpha + color.b * inverse,
    );
    out[offset + 3] = 255;
  }
  return { data: out, width, height };
}

export interface BackgroundCompositionOptions {
  tolerance: number;
  feather: boolean;
  edits?: readonly BackgroundEdit[];
  replacement: BackgroundReplacement;
}

/** Runs the full automatic + manual removal pipeline into a new RGBA buffer. */
export function composeBackground(
  image: PixelBuffer,
  options: BackgroundCompositionOptions,
): PixelBuffer {
  const mask = detectBackgroundMask(image, {
    tolerance: options.tolerance,
  });
  if (options.edits && options.edits.length > 0) {
    applyBackgroundEdits(mask, image.width, image.height, options.edits);
  }
  const alpha = buildAlphaMask(image, mask, options.feather);
  return compositeBackground(image, alpha, options.replacement);
}

function putOnCanvas(image: PixelBuffer): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = image.width;
  canvas.height = image.height;
  const context = canvas.getContext("2d");
  if (!context) {
    throw new FileValidationError(
      "corrupt",
      "Canvas is not available in this browser.",
    );
  }
  context.putImageData(
    new ImageData(new Uint8ClampedArray(image.data), image.width, image.height),
    0,
    0,
  );
  return canvas;
}

export function bufferToPngDataUrl(image: PixelBuffer): string {
  return putOnCanvas(image).toDataURL("image/png");
}

const MIME_BY_FORMAT: Record<OutputImageFormat, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  webp: "image/webp",
};

export function encodeImageBlob(
  image: PixelBuffer,
  format: OutputImageFormat,
  quality = 0.92,
): Promise<Blob> {
  const canvas = putOnCanvas(image);
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) resolve(blob);
        else {
          reject(
            new FileValidationError("corrupt", "Could not encode the image."),
          );
        }
      },
      MIME_BY_FORMAT[format],
      format === "png" ? undefined : Math.min(1, Math.max(0.05, quality)),
    );
  });
}

function pixelsToBuffer(
  context: CanvasRenderingContext2D,
  width: number,
  height: number,
): PixelBuffer {
  const pixels = context.getImageData(0, 0, width, height);
  return { data: pixels.data, width, height };
}

/** Decodes an image file into pixels, scaled down to `maxSide`. */
export async function decodeImageFile(
  file: File | Blob,
  maxSide: number,
): Promise<PixelBuffer> {
  if (file instanceof File) assertImageFile(file);
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch {
    throw new FileValidationError(
      "corrupt",
      "That image could not be decoded. Try a PNG, JPG, or WebP file.",
    );
  }
  try {
    const scale = Math.min(
      1,
      maxSide / Math.max(bitmap.width, bitmap.height),
    );
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d");
    if (!context) {
      throw new FileValidationError(
        "corrupt",
        "Canvas is not available in this browser.",
      );
    }
    context.imageSmoothingQuality = "high";
    context.drawImage(bitmap, 0, 0, width, height);
    return pixelsToBuffer(context, width, height);
  } finally {
    bitmap.close();
  }
}

/** Scales an existing pixel buffer down so its longest side is `maxSide`. */
export function scalePixelBuffer(
  image: PixelBuffer,
  maxSide: number,
): PixelBuffer {
  const longest = Math.max(image.width, image.height);
  if (longest <= maxSide) return image;
  const scale = maxSide / longest;
  const width = Math.max(1, Math.round(image.width * scale));
  const height = Math.max(1, Math.round(image.height * scale));
  const source = putOnCanvas(image);
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context) {
    throw new FileValidationError(
      "corrupt",
      "Canvas is not available in this browser.",
    );
  }
  context.imageSmoothingQuality = "high";
  context.drawImage(source, 0, 0, width, height);
  return pixelsToBuffer(context, width, height);
}
