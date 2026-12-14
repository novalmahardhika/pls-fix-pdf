"use client";

import { dataUrlToBytes } from "./files";
import type { SignatureAsset } from "./pdf/types";
import type { ImagePayload } from "./pdf/worker-protocol";

export function signatureToImage(signature: SignatureAsset): ImagePayload {
  return {
    name: `${signature.id}.png`,
    bytes: toArrayBuffer(dataUrlToBytes(signature.dataUrl)),
    type: "png",
    width: 0,
    height: 0,
  };
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}
