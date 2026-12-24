"use client";

import { useRef, useState, type DragEvent } from "react";
import { cn } from "cn";
import { FileUpIcon, ImageIcon, LockIcon } from "lucide-react";

import { Spinner } from "@/components/ui/spinner";
import { MAX_PDF_MB } from "@/lib/config";

interface DropzoneProps {
  onFiles: (files: File[]) => void | Promise<unknown>;
  className?: string;
  compact?: boolean;
}

export function Dropzone({ onFiles, className, compact = false }: DropzoneProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const dragDepth = useRef(0);
  const [dragging, setDragging] = useState(false);
  const [busy, setBusy] = useState(false);

  const handleFiles = async (files: File[]) => {
    if (files.length === 0) return;
    setBusy(true);
    try {
      await onFiles(files);
    } finally {
      setBusy(false);
    }
  };

  const onDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    dragDepth.current = 0;
    setDragging(false);
    void handleFiles(Array.from(event.dataTransfer.files));
  };

  return (
    <div
      role="button"
      tabIndex={0}
      aria-label="Drop PDFs, images, Word, or PowerPoint files here, or click to browse"
      onClick={() => inputRef.current?.click()}
      onKeyDown={(event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          inputRef.current?.click();
        }
      }}
      onDragEnter={(event) => {
        event.preventDefault();
        dragDepth.current += 1;
        setDragging(true);
      }}
      onDragOver={(event) => event.preventDefault()}
      onDragLeave={(event) => {
        event.preventDefault();
        dragDepth.current = Math.max(0, dragDepth.current - 1);
        if (dragDepth.current === 0) setDragging(false);
      }}
      onDrop={onDrop}
      className={cn(
        "group relative flex w-full cursor-pointer flex-col items-center justify-center gap-4 rounded-2xl border border-dashed bg-background/70 text-center outline-none transition-all focus-visible:ring-3 focus-visible:ring-ring/50",
        compact ? "px-4 py-6" : "px-6 py-10 sm:px-10 sm:py-14",
        dragging
          ? "border-brand bg-brand-muted/60 ring-4 ring-brand/10"
          : "border-border hover:border-brand/50 hover:bg-muted/40",
        busy && "pointer-events-none opacity-80",
        className,
      )}
    >
      <input
        ref={inputRef}
        type="file"
        accept="application/pdf,.pdf,image/jpeg,image/png,image/webp,.docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document,.pptx,application/vnd.openxmlformats-officedocument.presentationml.presentation"
        multiple
        className="sr-only"
        tabIndex={-1}
        onClick={(event) => event.stopPropagation()}
        onChange={(event) => {
          const files = Array.from(event.target.files ?? []);
          event.target.value = "";
          void handleFiles(files);
        }}
      />

      <span
        className={cn(
          "grid place-items-center rounded-2xl border bg-background shadow-sm transition-transform group-hover:-translate-y-0.5",
          compact ? "size-10" : "size-14",
          dragging && "scale-105 border-brand/40",
        )}
      >
        {busy ? (
          <Spinner className={compact ? "size-4" : "size-5"} />
        ) : (
          <FileUpIcon
            className={cn(
              "text-brand",
              compact ? "size-4" : "size-6",
              dragging && "animate-bounce",
            )}
            aria-hidden="true"
          />
        )}
      </span>

      <div className="flex flex-col gap-1.5">
        <p
          className={cn(
            "font-medium tracking-tight",
            compact ? "text-sm" : "text-base sm:text-lg",
          )}
        >
          {busy
            ? "Reading your files…"
            : dragging
              ? "Drop to open"
              : compact
                ? "Drop more files, or browse"
                : "Drop PDFs, images, Word, or PowerPoint files here"}
        </p>
        <p className="text-xs text-muted-foreground sm:text-sm">
          <span className="font-medium text-foreground">Click to browse</span>
          {" · "}
          PDF, JPG, PNG, WebP, DOCX, PPTX · up to {MAX_PDF_MB} MB
        </p>
      </div>

      {compact ? null : (
        <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-[11px] text-muted-foreground">
          <span className="inline-flex items-center gap-1.5">
            <LockIcon className="size-3" aria-hidden="true" />
            Processed in this tab
          </span>
          <span className="inline-flex items-center gap-1.5">
            <ImageIcon className="size-3" aria-hidden="true" />
            Images become PDF pages
          </span>
        </div>
      )}
    </div>
  );
}
