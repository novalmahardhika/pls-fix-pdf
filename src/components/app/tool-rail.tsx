"use client";

import { cn } from "cn";

import { PrivacyDialog } from "@/components/app/privacy-dialog";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import type { ToolId } from "@/lib/pdf/types";
import { useEditorStore } from "@/lib/stores/editor-store";
import { TOOLS } from "@/lib/tools";

const railItemClass =
  "group flex w-full flex-col items-center justify-center gap-1 rounded-lg px-1 py-2 text-[10px] font-medium transition-colors outline-none focus-visible:ring-3 focus-visible:ring-ring/50";

/**
 * Tools whose primary surface is the main workspace stage. Picking them on a
 * phone should not cover that stage with the settings sheet.
 */
const STAGE_FIRST_TOOLS: ReadonlySet<ToolId> = new Set<ToolId>([
  "background",
  "edit",
  "scan",
]);

export function ToolRail() {
  const activeTool = useEditorStore((state) => state.activeTool);
  const setTool = useEditorStore((state) => state.setTool);
  const setInspectorOpen = useEditorStore((state) => state.setInspectorOpen);

  return (
    <>
      <nav
        aria-label="PDF tools"
        className="hidden w-[84px] shrink-0 flex-col gap-1 border-r bg-muted/20 p-2 lg:flex"
      >
        {TOOLS.map((tool) => {
          const active = activeTool === tool.id;
          return (
            <Tooltip key={tool.id}>
              <TooltipTrigger
                render={
                  <button
                    type="button"
                    aria-pressed={active}
                    onClick={() => setTool(tool.id)}
                    className={cn(
                      railItemClass,
                      active
                        ? "bg-brand-muted text-brand"
                        : "text-muted-foreground hover:bg-muted hover:text-foreground",
                    )}
                  >
                    <tool.icon className="size-[18px]" aria-hidden="true" />
                    <span className="text-center leading-tight">
                      {tool.name}
                    </span>
                  </button>
                }
              />
              <TooltipContent side="right">{tool.tagline}</TooltipContent>
            </Tooltip>
          );
        })}
        <div className="mt-auto flex justify-center border-t pt-2">
          <PrivacyDialog />
        </div>
      </nav>

      <nav
        aria-label="PDF tools"
        className="flex shrink-0 gap-1 overflow-x-auto border-b bg-muted/20 px-2 py-1.5 lg:hidden"
      >
        {TOOLS.map((tool) => {
          const active = activeTool === tool.id;
          return (
            <button
              key={tool.id}
              type="button"
              aria-pressed={active}
              aria-label={tool.name}
              onClick={() => {
                setTool(tool.id);
                if (!STAGE_FIRST_TOOLS.has(tool.id)) setInspectorOpen(true);
              }}
              className={cn(
                "flex w-16 shrink-0 flex-col items-center justify-center gap-1 rounded-lg px-1 py-2 text-[10px] font-medium transition-colors outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
                active
                  ? "bg-brand-muted text-brand"
                  : "text-muted-foreground hover:bg-muted hover:text-foreground",
              )}
            >
              <tool.icon className="size-[18px]" aria-hidden="true" />
              <span className="text-center leading-tight">{tool.name}</span>
            </button>
          );
        })}
      </nav>
    </>
  );
}
