"use client";

import { useRef, useState, type DragEvent } from "react";
import { ImageUpIcon, PenLineIcon, RefreshCwIcon } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { toAppError } from "@/lib/errors";
import { sanitizeFileName } from "@/lib/format";
import {
  decodeSignatureImage,
  hasTransparentPixel,
  prepareSignatureImage,
  renderSignatureImage,
  type CapturedSignature,
  type PixelBuffer,
} from "@/lib/signature-image";
import { cn } from "@/lib/utils";

interface UploadPreview extends CapturedSignature {
  dataUrl: string;
  width: number;
  height: number;
  name: string;
}

function signatureNameFromFile(fileName: string): string {
  const base = fileName.replace(/\.[^.]+$/, "").trim();
  const cleaned = base ? sanitizeFileName(base) : "";
  return (cleaned || "Uploaded signature").slice(0, 40);
}

function buildPreview(
  source: PixelBuffer,
  removeWhiteBackground: boolean,
  name: string,
): UploadPreview | null {
  const prepared = prepareSignatureImage(source, { removeWhiteBackground });
  if (!prepared) return null;
  return { ...renderSignatureImage(prepared), name };
}

export function UploadPad({
  onSave,
}: {
  onSave: (signature: CapturedSignature) => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [source, setSource] = useState<PixelBuffer | null>(null);
  const [fileName, setFileName] = useState("");
  const [removeWhite, setRemoveWhite] = useState(true);
  const [preview, setPreview] = useState<UploadPreview | null>(null);
  const [dragging, setDragging] = useState(false);
  const [busy, setBusy] = useState(false);

  const openPicker = () => inputRef.current?.click();

  const handleFile = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true);
    try {
      const buffer = await decodeSignatureImage(file);
      const name = signatureNameFromFile(file.name);
      // Opaque images (photos, scans) benefit from automatic paper removal;
      // images that already ship transparency keep their alpha as-is.
      const nextRemoveWhite = !hasTransparentPixel(buffer);
      const nextPreview = buildPreview(buffer, nextRemoveWhite, name);
      setSource(buffer);
      setFileName(name);
      setRemoveWhite(nextRemoveWhite);
      setPreview(nextPreview);
      if (!nextPreview) {
        toast.error("No signature found in that image.", {
          description: "Use a dark signature on a light background.",
        });
      }
    } catch (error) {
      toast.error(toAppError(error).message);
    } finally {
      setBusy(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  };

  const handleToggle = (next: boolean) => {
    setRemoveWhite(next);
    if (!source) return;
    const nextPreview = buildPreview(source, next, fileName);
    setPreview(nextPreview);
    if (!nextPreview) {
      toast.error("Nothing visible is left.", {
        description: "Keep the solid background if the signature is white.",
      });
    }
  };

  const handleDrop = (event: DragEvent<HTMLElement>) => {
    event.preventDefault();
    setDragging(false);
    void handleFile(event.dataTransfer.files[0]);
  };

  return (
    <div className="flex flex-col gap-3">
      <input
        ref={inputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        className="sr-only"
        aria-label="Signature image file"
        tabIndex={-1}
        onChange={(event) => void handleFile(event.target.files?.[0])}
      />

      {preview ? (
        <>
          <div className="grid min-h-[132px] place-items-center overflow-hidden rounded-xl border bg-muted/40 p-3">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={preview.dataUrl}
              alt={`Preview of ${preview.name}`}
              draggable={false}
              className="max-h-[132px] w-auto max-w-full select-none"
            />
          </div>
          <div className="flex items-start justify-between gap-3">
            <div className="flex flex-col gap-0.5">
              <span className="text-xs font-medium">
                Remove white background
              </span>
              <span className="text-[11px] leading-relaxed text-muted-foreground">
                {removeWhite
                  ? "Near-white paper is turned transparent."
                  : "The original solid background is kept."}
              </span>
            </div>
            <Switch
              checked={removeWhite}
              onCheckedChange={(next) => handleToggle(Boolean(next))}
              aria-label="Remove white background"
              disabled={busy}
            />
          </div>
          <div className="flex items-center justify-between gap-2">
            <Button
              variant="ghost"
              size="sm"
              disabled={busy}
              onClick={openPicker}
            >
              <RefreshCwIcon aria-hidden="true" />
              Choose another
            </Button>
            <Button
              size="sm"
              disabled={busy || !preview}
              onClick={() =>
                onSave({
                  dataUrl: preview.dataUrl,
                  width: preview.width,
                  height: preview.height,
                  name: preview.name,
                })
              }
            >
              <PenLineIcon aria-hidden="true" />
              Use image
            </Button>
          </div>
        </>
      ) : (
        <button
          type="button"
          onClick={openPicker}
          onDragOver={(event) => {
            event.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={handleDrop}
          disabled={busy}
          aria-label="Upload a signature image"
          className={cn(
            "flex min-h-[132px] flex-col items-center justify-center gap-2 rounded-xl border border-dashed px-4 py-6 text-center outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60",
            dragging
              ? "border-brand bg-brand-muted/40"
              : "border-border bg-muted/20 hover:border-brand/50 hover:bg-muted/40",
          )}
        >
          <span className="grid size-9 place-items-center rounded-full bg-background text-muted-foreground ring-1 ring-foreground/10">
            <ImageUpIcon className="size-4" aria-hidden="true" />
          </span>
          <span className="text-xs font-medium">
            {busy ? "Reading image…" : "Choose a signature image"}
          </span>
          <span className="text-[11px] leading-relaxed text-muted-foreground">
            PNG, JPG, or WebP · drop it here or click to browse
          </span>
        </button>
      )}
    </div>
  );
}
