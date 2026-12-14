import { describe, expect, it } from "vitest";

import {
  activityEntrySchema,
  activitySchema,
  isActivityEntry,
  preferencesSchema,
} from "./schemas";

describe("preferencesSchema", () => {
  it("parses valid preferences", () => {
    const parsed = preferencesSchema.parse({
      dpi: 150,
      jpegQuality: 0.8,
      pageSize: "a4",
      margin: 24,
      flattenForms: true,
      watermarkColor: "#e11d48",
      pageNumberColor: "#18181b",
    });
    expect(parsed.pageSize).toBe("a4");
    expect(parsed.dpi).toBe(150);
  });

  it("falls back to defaults for invalid values", () => {
    const parsed = preferencesSchema.parse({
      dpi: 5000,
      jpegQuality: 3,
      pageSize: "poster",
      margin: -4,
      flattenForms: "yes",
      watermarkColor: "red",
      pageNumberColor: "#12345",
    });
    expect(parsed).toEqual({
      dpi: 150,
      jpegQuality: 0.82,
      pageSize: "fit",
      margin: 24,
      flattenForms: true,
      watermarkColor: "#e11d48",
      pageNumberColor: "#18181b",
    });
  });

  it("fills missing keys with defaults", () => {
    expect(preferencesSchema.parse({}).pageSize).toBe("fit");
  });
});

const entry = {
  id: "entry-1",
  fileName: "out.pdf",
  tool: "organize",
  action: "PDF export",
  pageCount: 3,
  size: 1024,
  at: Date.now(),
};

describe("activity schemas", () => {
  it("accepts a well-formed entry", () => {
    expect(activityEntrySchema.safeParse(entry).success).toBe(true);
    expect(isActivityEntry(entry)).toBe(true);
  });

  it("rejects unknown tools and bad timestamps", () => {
    expect(
      activityEntrySchema.safeParse({ ...entry, tool: "hack" }).success,
    ).toBe(false);
    expect(
      activityEntrySchema.safeParse({ ...entry, at: -1 }).success,
    ).toBe(false);
  });

  it("drops an invalid activity array instead of throwing", () => {
    expect(activitySchema.parse([{ nope: true }])).toEqual([]);
  });

  it("accepts an array of entries", () => {
    expect(activitySchema.parse([entry])).toHaveLength(1);
  });
});
