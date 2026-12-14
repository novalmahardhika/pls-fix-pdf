"use client";

import { Loader2Icon, XIcon } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { cancelRenderJob } from "@/lib/pdf/pdfjs";
import { cancelPdfJob } from "@/lib/pdf/worker-client";
import { useProcessingStore } from "@/lib/stores/processing-store";

export function ProcessingOverlay() {
  const active = useProcessingStore((state) => state.active);
  const jobId = useProcessingStore((state) => state.jobId);
  const label = useProcessingStore((state) => state.label);
  const completed = useProcessingStore((state) => state.completed);
  const total = useProcessingStore((state) => state.total);

  if (!active) return null;

  const percent = total > 0 ? Math.min(100, (completed / total) * 100) : 0;

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-4 left-1/2 z-50 flex w-[min(430px,calc(100%-2rem))] -translate-x-1/2 flex-col gap-2 rounded-xl border bg-popover/95 p-3.5 shadow-xl backdrop-blur animate-in fade-in-0 slide-in-from-bottom-3"
    >
      <div className="flex items-center gap-2">
        <Loader2Icon
          className="size-4 shrink-0 animate-spin text-brand"
          aria-hidden="true"
        />
        <span className="min-w-0 flex-1 truncate text-sm font-medium">
          {label}
        </span>
        <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
          {Math.round(percent)}%
        </span>
        <Button
          variant="ghost"
          size="icon-xs"
          aria-label="Cancel processing"
          onClick={() => {
            if (!jobId) return;
            cancelPdfJob(jobId);
            cancelRenderJob(jobId);
            toast.info("Cancelling…", {
              description: "Finishing the current step safely.",
            });
          }}
        >
          <XIcon aria-hidden="true" />
        </Button>
      </div>
      <Progress value={percent} aria-label={label} />
      <p className="text-[11px] text-muted-foreground">
        Running locally in a background worker · {completed} / {total}
      </p>
    </div>
  );
}
