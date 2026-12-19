"use client";

import { useEffect } from "react";
import { toast } from "sonner";

import { toAppError } from "@/lib/errors";
import {
  MAX_BACKGROUND_IMAGE_SIDE,
  PREVIEW_IMAGE_SIDE,
  decodeImageFile,
  scalePixelBuffer,
} from "@/lib/image-background";
import { useBackgroundStore } from "@/lib/stores/background-store";
import { useIntakeStore } from "@/lib/stores/intake-store";

/**
 * Derives the active image source without triggering any decoding. Both the
 * main stage and the tool panel read this; the stage owns the decode effect.
 */
export function useBackgroundSourceState() {
  const activeFile = useIntakeStore((state) => state.files.at(-1) ?? null);
  const source = useBackgroundStore((state) => state.source);
  const decodeError = useBackgroundStore((state) => state.decodeError);

  const loaded = activeFile && source?.file === activeFile ? source : null;
  const error =
    activeFile && decodeError?.file === activeFile ? decodeError.message : null;
  const loading = activeFile !== null && !loaded && !error;

  return { activeFile, source: loaded, error, loading };
}

/**
 * Decodes the latest queued image into memory for the background editor,
 * scaled to the preview resolution. Files stay in this tab.
 */
export function useBackgroundDecode() {
  const { activeFile } = useBackgroundSourceState();

  useEffect(() => {
    if (!activeFile) {
      useBackgroundStore.getState().clearSource();
      return;
    }
    if (useBackgroundStore.getState().source?.file === activeFile) return;

    let active = true;
    decodeImageFile(activeFile, MAX_BACKGROUND_IMAGE_SIDE)
      .then((image) => {
        if (!active) return;
        useBackgroundStore.getState().setSource({
          file: activeFile,
          image,
          preview: scalePixelBuffer(image, PREVIEW_IMAGE_SIDE),
        });
      })
      .catch((error: unknown) => {
        if (!active) return;
        const message = toAppError(error).message;
        useBackgroundStore.getState().setDecodeError({
          file: activeFile,
          message,
        });
        toast.error(message);
      });
    return () => {
      active = false;
    };
  }, [activeFile]);
}
