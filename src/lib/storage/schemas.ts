import { z } from "zod";

import { ACTIVITY_LIMIT } from "../config";
import type { ActivityEntry, ToolId } from "../pdf/types";

const hexColor = z.string().regex(/^#[0-9a-fA-F]{6}$/);

export const preferencesSchema = z.object({
  dpi: z.number().int().min(72).max(600).catch(150),
  jpegQuality: z.number().min(0.4).max(1).catch(0.82),
  pageSize: z.enum(["fit", "a4", "letter"]).catch("fit"),
  margin: z.number().min(0).max(72).catch(24),
  flattenForms: z.boolean().catch(true),
  watermarkColor: hexColor.catch("#e11d48"),
  pageNumberColor: hexColor.catch("#18181b"),
});

export type PreferencesValues = z.infer<typeof preferencesSchema>;

const toolIds = [
  "organize",
  "merge",
  "split",
  "compress",
  "convert",
  "watermark",
  "page-numbers",
  "edit",
  "fill-sign",
  "background",
  "scan",
] as const satisfies readonly ToolId[];

export const activityEntrySchema = z.object({
  id: z.string().min(1).max(80),
  fileName: z.string().min(1).max(160),
  tool: z.enum(toolIds),
  action: z.string().min(1).max(80),
  pageCount: z.number().int().min(0).max(100000),
  size: z.number().int().min(0),
  at: z.number().int().positive(),
});

export const activitySchema = z
  .array(activityEntrySchema)
  .max(ACTIVITY_LIMIT)
  .catch([]);

export type PersistedActivity = z.infer<typeof activityEntrySchema>;

export function isActivityEntry(value: unknown): value is ActivityEntry {
  return activityEntrySchema.safeParse(value).success;
}
