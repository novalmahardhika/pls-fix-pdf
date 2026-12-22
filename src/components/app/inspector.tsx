"use client";

import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { ToolPanel } from "@/components/app/tool-panel";
import { useEditorStore } from "@/lib/stores/editor-store";
import { TOOL_BY_ID } from "@/lib/tools";
import { cn } from "@/lib/utils";

export function InspectorAside() {
  const activeTool = useEditorStore((state) => state.activeTool);
  const tool = TOOL_BY_ID[activeTool];

  return (
    <aside className="hidden w-[344px] shrink-0 flex-col border-l bg-background lg:flex">
      <div className="flex shrink-0 items-start gap-3 border-b p-4">
        <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-brand-muted text-brand">
          <tool.icon className="size-4" aria-hidden="true" />
        </span>
        <div className="flex min-w-0 flex-col gap-0.5">
          <h2 className="text-sm font-semibold">{tool.name}</h2>
          <p className="text-xs leading-relaxed text-muted-foreground">
            {tool.tagline}
          </p>
        </div>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto p-4">
        <ToolPanel />
      </div>
    </aside>
  );
}

export function InspectorSheet() {
  const activeTool = useEditorStore((state) => state.activeTool);
  const open = useEditorStore((state) => state.inspectorOpen);
  const setOpen = useEditorStore((state) => state.setInspectorOpen);
  const tool = TOOL_BY_ID[activeTool];

  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetContent className="gap-0 p-0 data-[side=right]:w-full sm:max-w-sm">
        <SheetHeader className="border-b">
          <SheetTitle className="flex items-center gap-2">
            <span
              className={cn(
                "grid size-7 place-items-center rounded-lg bg-brand-muted text-brand",
              )}
            >
              <tool.icon className="size-4" aria-hidden="true" />
            </span>
            {tool.name}
          </SheetTitle>
          <SheetDescription>{tool.tagline}</SheetDescription>
        </SheetHeader>
        <div className="min-h-0 flex-1 overflow-y-auto p-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
          <ToolPanel close={() => setOpen(false)} />
        </div>
      </SheetContent>
    </Sheet>
  );
}
