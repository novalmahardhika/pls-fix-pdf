"use client";

import { useEffect, useState } from "react";
import { HardDriveIcon, HistoryIcon, Trash2Icon } from "lucide-react";

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import { TOOL_BY_ID } from "@/lib/tools";
import { formatBytes, formatDateTime, pluralize } from "@/lib/format";
import {
  clearLocalData,
  readStorageUsage,
  type StorageUsage,
} from "@/lib/storage/guarded-storage";
import { useActivityStore } from "@/lib/stores/activity-store";

function StorageMeter({ usage }: { usage: StorageUsage }) {
  return (
    <div className="flex flex-col gap-2 rounded-xl border bg-muted/30 p-3">
      <div className="flex items-center justify-between gap-2 text-xs">
        <span className="inline-flex items-center gap-1.5 font-medium">
          <HardDriveIcon className="size-3.5 text-muted-foreground" aria-hidden="true" />
          Local metadata
        </span>
        <span className="tabular-nums text-muted-foreground">
          {formatBytes(usage.bytes)} / {formatBytes(usage.limit)}
        </span>
      </div>
      <Progress value={usage.percent} />
      <p className="text-[11px] leading-relaxed text-muted-foreground">
        Only settings and a short export history live in localStorage. Document
        bytes are never written to storage.
      </p>
    </div>
  );
}

interface ActivitySheetProps {
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  hideTrigger?: boolean;
}

export function ActivitySheet({
  open: controlledOpen,
  onOpenChange,
  hideTrigger = false,
}: ActivitySheetProps = {}) {
  const entries = useActivityStore((state) => state.entries);
  const clear = useActivityStore((state) => state.clear);
  const [uncontrolledOpen, setUncontrolledOpen] = useState(false);
  const [usage, setUsage] = useState<StorageUsage>({
    bytes: 0,
    limit: 1,
    percent: 0,
  });
  const open = controlledOpen ?? uncontrolledOpen;
  const setOpen = (next: boolean) => {
    if (next) setUsage(readStorageUsage());
    onOpenChange?.(next);
    if (controlledOpen === undefined) setUncontrolledOpen(next);
  };

  useEffect(() => {
    const update = () => setUsage(readStorageUsage());
    update();
    window.addEventListener("focus", update);
    return () => window.removeEventListener("focus", update);
  }, [entries]);

  return (
    <Sheet open={open} onOpenChange={setOpen}>
      {!hideTrigger ? (
        <SheetTrigger
          render={
            <Button variant="ghost" size="sm" aria-label="Open recent activity" />
          }
        >
          <HistoryIcon aria-hidden="true" />
          <span className="hidden sm:inline">Activity</span>
          {entries.length > 0 ? (
            <Badge variant="secondary" className="ml-0.5 h-4 px-1 text-[10px]">
              {entries.length}
            </Badge>
          ) : null}
        </SheetTrigger>
      ) : null}
      <SheetContent className="w-full gap-0 p-0 sm:max-w-md">
        <SheetHeader className="border-b">
          <SheetTitle className="flex items-center gap-2">
            <HistoryIcon className="size-4 text-brand" aria-hidden="true" />
            Recent activity
          </SheetTitle>
          <SheetDescription>
            Exports made in this browser. Files are never stored.
          </SheetDescription>
        </SheetHeader>

        <div className="flex-1 overflow-y-auto p-4">
          {entries.length === 0 ? (
            <div className="flex h-full min-h-48 flex-col items-center justify-center gap-2 rounded-xl border border-dashed p-6 text-center">
              <HistoryIcon
                className="size-6 text-muted-foreground"
                aria-hidden="true"
              />
              <p className="text-sm font-medium">No exports yet</p>
              <p className="max-w-[26ch] text-xs text-muted-foreground">
                Finished files will show up here with page counts and sizes.
              </p>
            </div>
          ) : (
            <ol className="flex flex-col gap-2">
              {entries.map((entry) => {
                const tool = TOOL_BY_ID[entry.tool];
                return (
                  <li
                    key={entry.id}
                    className="flex flex-col gap-1.5 rounded-xl border p-3"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span className="min-w-0 wrap-break-word text-sm font-medium">
                        {entry.fileName}
                      </span>
                      <Badge variant="outline">{tool.name}</Badge>
                    </div>
                    <p className="text-xs text-muted-foreground">
                      {pluralize(entry.pageCount, "page")} ·{" "}
                      {formatBytes(entry.size)} · {formatDateTime(entry.at)}
                    </p>
                  </li>
                );
              })}
            </ol>
          )}
        </div>

        <div className="flex flex-col gap-3 border-t p-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
          <StorageMeter usage={usage} />
          <AlertDialog>
            <AlertDialogTrigger
              render={<Button variant="outline" size="sm" disabled={entries.length === 0} />}
            >
              <Trash2Icon aria-hidden="true" />
              Clear local data
            </AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>Clear local settings?</AlertDialogTitle>
                <AlertDialogDescription>
                  This removes your export history, preferences, and saved
                  signatures from this browser. Open documents in this tab are
                  discarded too.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Keep it</AlertDialogCancel>
                <AlertDialogAction
                  onClick={() => {
                    clearLocalData();
                    clear();
                    window.location.reload();
                  }}
                >
                  Clear everything
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </div>
      </SheetContent>
    </Sheet>
  );
}
