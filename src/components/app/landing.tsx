"use client";

import { useRef, useState } from "react";
import {
  ArrowRightIcon,
  CheckIcon,
  DownloadIcon,
  LockIcon,
  MousePointerClickIcon,
  SlidersHorizontalIcon,
  SparklesIcon,
} from "lucide-react";

import { Logo } from "@/components/brand/logo";
import { ActivitySheet } from "@/components/app/activity-sheet";
import { Dropzone } from "@/components/app/dropzone";
import { PrivacyDialog } from "@/components/app/privacy-dialog";
import { ThemeToggle } from "@/components/app/theme-toggle";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useFileIntake } from "@/hooks/use-file-intake";
import { MAX_PDF_MB } from "@/lib/config";
import type { ToolId } from "@/lib/pdf/types";
import { useEditorStore } from "@/lib/stores/editor-store";
import { useScanStore } from "@/lib/stores/scan-store";
import { TOOLS } from "@/lib/tools";
import { cn } from "@/lib/utils";

const TOOL_ACCENTS: Record<ToolId, string> = {
  organize: "bg-sky-500/10 text-sky-600 dark:text-sky-400",
  merge: "bg-violet-500/10 text-violet-600 dark:text-violet-400",
  split: "bg-amber-500/10 text-amber-600 dark:text-amber-400",
  compress: "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400",
  convert: "bg-cyan-500/10 text-cyan-600 dark:text-cyan-400",
  watermark: "bg-rose-500/10 text-rose-600 dark:text-rose-400",
  "page-numbers": "bg-indigo-500/10 text-indigo-600 dark:text-indigo-400",
  edit: "bg-teal-500/10 text-teal-600 dark:text-teal-400",
  "fill-sign": "bg-orange-500/10 text-orange-600 dark:text-orange-400",
  background: "bg-pink-500/10 text-pink-600 dark:text-pink-400",
  scan: "bg-lime-500/10 text-lime-600 dark:text-lime-400",
};

const STEPS = [
  {
    icon: MousePointerClickIcon,
    title: "Drop files",
    body: "Pick PDFs, images, Word, or PowerPoint files. They are read straight into this tab and processed locally.",
  },
  {
    icon: SlidersHorizontalIcon,
    title: "Fix them up",
    body: "Reorder, rotate, split, stamp, compress, and fill forms with live page previews.",
  },
  {
    icon: DownloadIcon,
    title: "Take the result",
    body: "Download a fresh PDF, images, or a zip. Close the tab and nothing is left behind.",
  },
] as const;

const PDF_ACCEPT = "application/pdf,.pdf";
const ANY_ACCEPT = `${PDF_ACCEPT},image/jpeg,image/png,image/webp,.docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document,.pptx,application/vnd.openxmlformats-officedocument.presentationml.presentation`;

export function Landing() {
  const { addFiles } = useFileIntake();
  const inputRef = useRef<HTMLInputElement>(null);
  const pendingTool = useRef<ToolId>("organize");
  const [pickingTool, setPickingTool] = useState<ToolId | null>(null);
  const setTool = useEditorStore((state) => state.setTool);

  const startTool = (tool: ToolId) => {
    if (tool === "scan") {
      useScanStore.getState().openSession();
      setTool("scan");
      return;
    }
    pendingTool.current = tool;
    setPickingTool(tool);
    inputRef.current?.click();
  };

  const onPicked = async (files: File[]) => {
    const result = await addFiles(files);
    if (result.pdfCount > 0) {
      setTool(pendingTool.current);
    } else if (result.imageCount > 0) {
      const imageTool = pendingTool.current;
      setTool(
        imageTool === "compress" || imageTool === "background"
          ? imageTool
          : "convert",
      );
    } else if (result.wordCount > 0 || result.pptxCount > 0) {
      setTool("convert");
    }
    setPickingTool(null);
  };

  return (
    <div className="flex min-h-screen flex-col">
      <header className="sticky top-0 z-40 border-b border-border/70 bg-background/80 backdrop-blur-md">
        <div className="mx-auto flex h-16 w-full max-w-6xl items-center gap-2 px-4 sm:px-6">
          <Logo />
          <nav className="ml-6 hidden items-center gap-1 text-sm md:flex">
            <a
              href="#tools"
              className="rounded-md px-2.5 py-1.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            >
              Tools
            </a>
            <a
              href="#how"
              className="rounded-md px-2.5 py-1.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            >
              How it works
            </a>
            <a
              href="#privacy"
              className="rounded-md px-2.5 py-1.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            >
              Privacy
            </a>
          </nav>
          <div className="ml-auto flex items-center gap-1">
            <ActivitySheet />
            <ThemeToggle />
          </div>
        </div>
      </header>

      <main className="flex-1">
        <section className="relative overflow-hidden border-b border-border/70">
          <div
            aria-hidden="true"
            className="surface-grid pointer-events-none absolute inset-0 opacity-60 [mask-image:radial-gradient(ellipse_at_top,black_20%,transparent_72%)]"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute top-[-180px] left-1/2 h-[420px] w-[720px] -translate-x-1/2 rounded-full bg-brand/10 blur-3xl"
          />

          <div className="relative mx-auto flex w-full max-w-6xl flex-col items-center gap-8 px-4 pt-16 pb-14 text-center sm:px-6 sm:pt-24 sm:pb-20">
            <Badge
              variant="outline"
              className="h-7 gap-1.5 border-brand/25 bg-background/80 px-3 text-xs text-foreground shadow-sm backdrop-blur"
            >
              <LockIcon className="size-3 text-brand" aria-hidden="true" />
              100% in-browser · no uploads · no account
            </Badge>

            <div className="flex max-w-3xl flex-col gap-4">
              <h1 className="font-heading text-4xl leading-[1.05] font-semibold tracking-tight text-balance sm:text-5xl md:text-6xl">
                Fix your PDFs.
                <span className="block text-brand">Keep them yours.</span>
              </h1>
              <p className="mx-auto max-w-2xl text-base leading-relaxed text-pretty text-muted-foreground sm:text-lg">
                Merge, organize, split, compress, convert, watermark, number,
                fill, and sign PDFs. Scan document photos into a PDF, compress
                images, remove or replace image
                backgrounds, and convert between PDF, Word, and PowerPoint too
                — all inside your browser. Your files never leave this tab.
              </p>
            </div>

            <div className="w-full max-w-2xl">
              <Dropzone onFiles={addFiles} className="paper-shadow" />
            </div>

            <div className="flex flex-wrap items-center justify-center gap-x-6 gap-y-2 text-xs text-muted-foreground">
              {[
                "No file size games — up to 100 MB per PDF",
                "Works offline once loaded",
                "Free, no sign-up",
              ].map((item) => (
                <span key={item} className="inline-flex items-center gap-1.5">
                  <CheckIcon className="size-3.5 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                  {item}
                </span>
              ))}
            </div>
          </div>
        </section>

        <section id="tools" className="mx-auto w-full max-w-6xl scroll-mt-20 px-4 py-16 sm:px-6 sm:py-20">
          <div className="mb-8 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
            <div className="flex max-w-xl flex-col gap-2">
              <span className="text-xs font-semibold uppercase tracking-[0.12em] text-brand">
                The toolkit
              </span>
              <h2 className="font-heading text-2xl font-semibold tracking-tight text-balance sm:text-3xl">
                Everything you need to stop fighting a PDF
              </h2>
            </div>
            <p className="max-w-sm text-sm leading-relaxed text-muted-foreground">
              Pick a tool to start, or drop a file above. Everything lands in one
              workspace, so you can chain fixes in a single pass.
            </p>
          </div>

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {TOOLS.map((tool) => (
              <button
                key={tool.id}
                type="button"
                onClick={() => startTool(tool.id)}
                className={cn(
                  "group flex flex-col items-start gap-3 rounded-xl border bg-card p-4 text-left ring-1 ring-foreground/5 transition-all outline-none hover:-translate-y-0.5 hover:border-brand/30 hover:shadow-md focus-visible:ring-3 focus-visible:ring-ring/50",
                  pickingTool === tool.id && "border-brand/40",
                )}
              >
                <div className="flex w-full items-start justify-between">
                  <span
                    className={cn(
                      "grid size-10 place-items-center rounded-lg",
                      TOOL_ACCENTS[tool.id],
                    )}
                  >
                    <tool.icon className="size-5" aria-hidden="true" />
                  </span>
                  <ArrowRightIcon
                    className="mt-1 size-4 -translate-x-1 text-muted-foreground/50 opacity-0 transition-all group-hover:translate-x-0 group-hover:opacity-100"
                    aria-hidden="true"
                  />
                </div>
                <div className="flex flex-col gap-1">
                  <h3 className="text-sm font-semibold">{tool.name}</h3>
                  <p className="text-xs leading-relaxed text-muted-foreground">
                    {tool.description}
                  </p>
                </div>
              </button>
            ))}
          </div>

          <input
            ref={inputRef}
            type="file"
            accept={ANY_ACCEPT}
            multiple
            className="sr-only"
            tabIndex={-1}
            onChange={(event) => {
              const files = Array.from(event.target.files ?? []);
              event.target.value = "";
              if (files.length > 0) void onPicked(files);
            }}
          />
        </section>

        <section id="how" className="scroll-mt-20 border-y border-border/70 bg-muted/30">
          <div className="mx-auto w-full max-w-6xl px-4 py-16 sm:px-6 sm:py-20">
            <div className="grid gap-10 lg:grid-cols-[1fr_1.2fr] lg:items-center">
              <div className="flex max-w-lg flex-col gap-3">
                <span className="text-xs font-semibold uppercase tracking-[0.12em] text-brand">
                  How it works
                </span>
                <h2 className="font-heading text-2xl font-semibold tracking-tight text-balance sm:text-3xl">
                  A full PDF workstation that fits in a browser tab
                </h2>
                <p className="text-sm leading-relaxed text-muted-foreground">
                  PDF editing is heavy lifting, so we do it where your files
                  already are. Previews render with PDF.js; assembling, stamping,
                  and form filling run in a background worker so the interface
                  stays responsive.
                </p>
              </div>

              <div className="grid gap-3 sm:grid-cols-3">
                {STEPS.map((step, index) => (
                  <div
                    key={step.title}
                    className="flex flex-col gap-3 rounded-xl border bg-background p-4"
                  >
                    <div className="flex items-center justify-between">
                      <span className="grid size-9 place-items-center rounded-lg bg-brand-muted text-brand">
                        <step.icon className="size-4" aria-hidden="true" />
                      </span>
                      <span className="font-mono text-xs text-muted-foreground">
                        0{index + 1}
                      </span>
                    </div>
                    <div className="flex flex-col gap-1">
                      <h3 className="text-sm font-semibold">{step.title}</h3>
                      <p className="text-xs leading-relaxed text-muted-foreground">
                        {step.body}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </section>

        <section id="privacy" className="mx-auto w-full max-w-6xl scroll-mt-20 px-4 py-16 sm:px-6 sm:py-20">
          <div className="paper-shadow relative overflow-hidden rounded-2xl border bg-card p-6 sm:p-10">
            <div
              aria-hidden="true"
              className="pointer-events-none absolute -top-24 -right-16 size-64 rounded-full bg-brand/10 blur-3xl"
            />
            <div className="relative grid gap-8 lg:grid-cols-[1fr_1fr] lg:items-center">
              <div className="flex max-w-lg flex-col gap-3">
                <Badge variant="secondary" className="w-fit gap-1.5">
                  <SparklesIcon className="size-3 text-brand" aria-hidden="true" />
                  Privacy by architecture
                </Badge>
                <h2 className="font-heading text-2xl font-semibold tracking-tight text-balance sm:text-3xl">
                  Your documents have no destination
                </h2>
                <p className="text-sm leading-relaxed text-muted-foreground">
                  There is no backend to leak, no upload to wait for, and no
                  retention policy to read. Pls Fix PDF is a static site that
                  processes files up to {MAX_PDF_MB} MB entirely on your device.
                </p>
                <div className="mt-2 flex flex-wrap gap-2">
                  <PrivacyDialog />
                  <Button
                    variant="outline"
                    onClick={() => {
                      pendingTool.current = "organize";
                      inputRef.current?.click();
                    }}
                  >
                    Open a PDF
                  </Button>
                </div>
              </div>

              <ul className="grid gap-3">
                {[
                  {
                    title: "Nothing is uploaded",
                    body: "Your browser reads files locally with the File API. There are no API routes, no fetch calls, and no third-party scripts.",
                  },
                  {
                    title: "Metadata only in localStorage",
                    body: "Preferences and a capped export history live under namespaced keys. PDF bytes never touch storage.",
                  },
                  {
                    title: "Yours to clear",
                    body: "One button in Activity clears history, preferences, and saved signatures from this browser.",
                  },
                ].map((item) => (
                  <li key={item.title} className="flex gap-3 rounded-xl border bg-background/60 p-3.5">
                    <span className="mt-0.5 grid size-6 shrink-0 place-items-center rounded-full bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
                      <CheckIcon className="size-3.5" aria-hidden="true" />
                    </span>
                    <div className="flex flex-col gap-0.5">
                      <h3 className="text-sm font-medium">{item.title}</h3>
                      <p className="text-xs leading-relaxed text-muted-foreground">
                        {item.body}
                      </p>
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-border/70">
        <div className="mx-auto flex w-full max-w-6xl flex-col items-center justify-between gap-3 px-4 py-6 text-xs text-muted-foreground sm:flex-row sm:px-6">
          <div className="flex items-center gap-2">
            <Logo compact />
            <span>Pls Fix PDF — local-first PDF toolkit</span>
          </div>
          <div className="flex items-center gap-1">
            <PrivacyDialog />
            <ActivitySheet />
          </div>
        </div>
      </footer>
    </div>
  );
}
