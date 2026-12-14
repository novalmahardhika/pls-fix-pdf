"use client";

import { useEffect, useState } from "react";
import { ImageOffIcon } from "lucide-react";
import { cn } from "cn";

import { Skeleton } from "@/components/ui/skeleton";
import { usePagePreview } from "@/hooks/use-page-preview";
import type { WorkspacePage } from "@/lib/pdf/types";
import { useDocumentsStore } from "@/lib/stores/documents-store";

export function PageThumbnail({
  page,
  className,
  width,
}: {
  page: WorkspacePage;
  className?: string;
  width?: number;
}) {
  const { url, error } = usePagePreview(
    page.sourceId,
    page.sourceIndex,
    page.rotation,
    width,
  );
  const source = useDocumentsStore((state) =>
    state.sources.find((item) => item.id === page.sourceId),
  );

  if (error) {
    return (
      <div
        className={cn(
          "grid place-items-center bg-muted/40 text-muted-foreground",
          className,
        )}
      >
        <ImageOffIcon className="size-5" aria-hidden="true" />
      </div>
    );
  }

  if (!url) {
    return <Skeleton className={cn("rounded-none", className)} />;
  }

  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={url}
      alt={`${source?.name ?? "Document"} page ${page.sourceIndex + 1}`}
      className={cn("h-full w-full object-contain", className)}
      draggable={false}
      loading="lazy"
    />
  );
}

export function ImageThumb({ file, className }: { file: File; className?: string }) {
  const [url] = useState(() => URL.createObjectURL(file));

  useEffect(() => () => URL.revokeObjectURL(url), [url]);

  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={url}
      alt={file.name}
      className={cn("h-full w-full object-cover", className)}
      draggable={false}
    />
  );
}
