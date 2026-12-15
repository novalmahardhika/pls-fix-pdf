"use client";

import { useMemo } from "react";

import { usePageSize } from "@/hooks/use-page-size";
import { clampSignatureCenter } from "@/lib/pdf/signature-placement";
import type { WorkspacePage } from "@/lib/pdf/types";
import { useSignaturesStore } from "@/lib/stores/signatures-store";
import { useSigningStore } from "@/lib/stores/signing-store";

const CARD_ASPECT = 3 / 4;

export function PageSignatureOverlay({ page }: { page: WorkspacePage }) {
  const placements = useSigningStore((state) => state.placements);
  const signatures = useSignaturesStore((state) => state.signatures);
  const pageSize = usePageSize(page);
  const pagePlacements = useMemo(
    () => placements.filter((placement) => placement.pageId === page.id),
    [placements, page.id],
  );
  const signatureById = useMemo(
    () => new Map(signatures.map((signature) => [signature.id, signature])),
    [signatures],
  );

  if (!pageSize || pagePlacements.length === 0) return null;

  const pageAspect = pageSize.width / pageSize.height;
  const fitsWidth = pageAspect >= CARD_ASPECT;
  const boxWidth = fitsWidth ? 100 : (pageAspect / CARD_ASPECT) * 100;
  const boxHeight = fitsWidth ? (CARD_ASPECT / pageAspect) * 100 : 100;

  return (
    <div
      data-page-signature-overlay="true"
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 z-[5] flex items-center justify-center"
    >
      <div
        className="relative"
        style={{ width: `${boxWidth}%`, height: `${boxHeight}%` }}
      >
        {pagePlacements.map((placement) => {
          const signature = signatureById.get(placement.signatureId);
          if (!signature) return null;
          const center = clampSignatureCenter({
            xRatio: placement.xRatio,
            yRatio: placement.yRatio,
            widthRatio: placement.widthRatio,
            page: pageSize,
            image: { width: signature.width, height: signature.height },
          });
          return (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              key={placement.id}
              src={signature.dataUrl}
              alt=""
              draggable={false}
              className="absolute -translate-x-1/2 -translate-y-1/2 select-none"
              style={{
                left: `${center.xRatio * 100}%`,
                top: `${center.yRatio * 100}%`,
                width: `${placement.widthRatio * 100}%`,
                height: "auto",
                opacity: placement.opacity,
              }}
            />
          );
        })}
      </div>
    </div>
  );
}
