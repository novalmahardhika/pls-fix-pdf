"use client";

import { HardDriveIcon, ShieldCheckIcon, WifiOffIcon } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";

const POINTS = [
  {
    icon: WifiOffIcon,
    title: "No uploads, no servers",
    body: "Every edit runs in this browser tab using WebAssembly-free JavaScript engines. There is no API route, no analytics call, and nothing to sign into.",
  },
  {
    icon: HardDriveIcon,
    title: "Files stay in memory",
    body: "PDF bytes live in a JavaScript worker until you close or reload the tab. They are never written to localStorage, IndexedDB, cookies, or disk caches.",
  },
  {
    icon: ShieldCheckIcon,
    title: "Metadata you can clear",
    body: "Only preferences and a short list of past exports (name, tool, page count, size, time) are saved locally. Clear them any time from Activity.",
  },
] as const;

export function PrivacyDialog() {
  return (
    <Dialog>
      <DialogTrigger render={<Button variant="ghost" size="sm" />}>
        Privacy
      </DialogTrigger>
      <DialogContent className="gap-5 sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-base">
            <span className="grid size-7 place-items-center rounded-lg bg-brand-muted text-brand">
              <ShieldCheckIcon className="size-4" aria-hidden="true" />
            </span>
            Private by architecture
          </DialogTitle>
          <DialogDescription>
            Pls Fix PDF is a static local-first app. Here is exactly what that
            means for your documents.
          </DialogDescription>
        </DialogHeader>
        <ul className="flex flex-col gap-4">
          {POINTS.map((point) => (
            <li key={point.title} className="flex gap-3">
              <span className="mt-0.5 grid size-8 shrink-0 place-items-center rounded-lg border bg-muted/40">
                <point.icon
                  className="size-4 text-muted-foreground"
                  aria-hidden="true"
                />
              </span>
              <div className="flex flex-col gap-1">
                <h3 className="text-sm font-medium">{point.title}</h3>
                <p className="text-xs leading-relaxed text-muted-foreground">
                  {point.body}
                </p>
              </div>
            </li>
          ))}
        </ul>
        <p className="rounded-lg border bg-muted/40 px-3 py-2 text-[11px] leading-relaxed text-muted-foreground">
          One honest caveat: the app itself is served as static files, so the
          initial page load comes from a web server like any website. Your
          documents never do.
        </p>
      </DialogContent>
    </Dialog>
  );
}
