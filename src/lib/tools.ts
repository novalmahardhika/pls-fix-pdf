import { createElement } from "react";
import {
  FileImage,
  FilePenLineIcon,
  Files,
  Hash,
  LayoutGrid,
  Minimize2,
  Palette,
  PenLine,
  ScanLine,
  Scissors,
  Stamp,
  type LucideIcon,
} from "lucide-react";

import type { ToolId } from "./pdf/types";

export interface ToolMeta {
  id: ToolId;
  name: string;
  tagline: string;
  description: string;
  icon: LucideIcon;
}

export const TOOLS: readonly ToolMeta[] = [
  {
    id: "organize",
    name: "Organize",
    tagline: "Reorder, rotate, delete",
    description:
      "Drag pages into the right order, rotate or remove them, then export a clean copy.",
    icon: LayoutGrid,
  },
  {
    id: "merge",
    name: "Merge",
    tagline: "Combine PDFs",
    description:
      "Bring several PDFs into one workspace and interleave pages however you like.",
    icon: Files,
  },
  {
    id: "split",
    name: "Split",
    tagline: "Extract ranges",
    description:
      "Pull out page ranges or break a document into parts, downloaded separately or zipped.",
    icon: Scissors,
  },
  {
    id: "compress",
    name: "Compress",
    tagline: "Shrink PDFs and images",
    description:
      "Shrink PDFs with structural optimization or rasterization, and compress JPG, PNG, or WebP images.",
    icon: Minimize2,
  },
  {
    id: "convert",
    name: "Convert",
    tagline: "PDF, images, Word, slides",
    description:
      "Export pages as JPG or PNG, build PDFs from images, and convert between PDF, Word (.docx), and PowerPoint (.pptx).",
    icon: FileImage,
  },
  {
    id: "watermark",
    name: "Watermark",
    tagline: "Text or image stamp",
    description:
      "Stamp text or a logo on chosen pages with control over opacity, angle, and tiling.",
    icon: Stamp,
  },
  {
    id: "page-numbers",
    name: "Page numbers",
    tagline: "Number any selection",
    description:
      "Add consistent page numbers with custom formats, anchors, and starting values.",
    icon: Hash,
  },
  {
    id: "edit",
    name: "Edit",
    tagline: "Change text in place",
    description:
      "Replace existing text or add new text directly on the page, then download the edited PDF without a Word round-trip.",
    icon: FilePenLineIcon,
  },
  {
    id: "fill-sign",
    name: "Fill & sign",
    tagline: "Forms and signatures",
    description:
      "Fill PDF form fields, flatten them if needed, and place your signature on any page.",
    icon: PenLine,
  },
  {
    id: "background",
    name: "Background",
    tagline: "Remove or replace image backgrounds",
    description:
      "Remove an image background and replace it with transparency, a solid color, or another image.",
    icon: Palette,
  },
  {
    id: "scan",
    name: "Scan",
    tagline: "Photos to PDF",
    description:
      "Capture document photos with your camera or add images, clean up each page, and export one tidy PDF.",
    icon: ScanLine,
  },
] as const;

export const TOOL_BY_ID = Object.fromEntries(
  TOOLS.map((tool) => [tool.id, tool]),
) as Record<ToolId, ToolMeta>;

export function toolIcon(tool: ToolMeta, className?: string) {
  return createElement(tool.icon, { className, "aria-hidden": true });
}
