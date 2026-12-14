"use client";

import { assertImageFile } from "./files";

export interface NormalizedImage {
  name: string;
  bytes: ArrayBuffer;
  type: "jpg" | "png";
  width: number;
  height: number;
}

const MAX_DIMENSION = 5000;

function canvasToBlob(
  canvas: HTMLCanvasElement,
  type: string,
  quality?: number,
): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) resolve(blob);
        else reject(new Error("Could not encode the image."));
      },
      type,
      quality,
    );
  });
}

export async function normalizeImageFile(file: File): Promise<NormalizedImage> {
  assertImageFile(file);

  const bitmap = await createImageBitmap(file, {
    imageOrientation: "from-image",
  });

  const scale = Math.min(
    1,
    MAX_DIMENSION / Math.max(bitmap.width, bitmap.height),
  );
  const width = Math.max(1, Math.round(bitmap.width * scale));
  const height = Math.max(1, Math.round(bitmap.height * scale));

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context) {
    bitmap.close();
    throw new Error("Canvas is not available in this browser.");
  }

  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, width, height);
  context.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();

  const keepPng = file.type === "image/png";
  const blob = await canvasToBlob(
    canvas,
    keepPng ? "image/png" : "image/jpeg",
    keepPng ? undefined : 0.92,
  );

  return {
    name: file.name,
    bytes: await blob.arrayBuffer(),
    type: keepPng ? "png" : "jpg",
    width,
    height,
  };
}
