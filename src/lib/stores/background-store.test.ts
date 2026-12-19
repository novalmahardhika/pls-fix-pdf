import { beforeEach, describe, expect, it } from "vitest";

import type { PixelBuffer } from "@/lib/pixels";
import { useBackgroundStore } from "./background-store";

const pixel = (): PixelBuffer => ({
  data: new Uint8ClampedArray(4),
  width: 1,
  height: 1,
});

beforeEach(() => {
  useBackgroundStore.getState().reset();
});

describe("useBackgroundStore manual selection", () => {
  it("stages brush strokes and applies them as a single edit", () => {
    const store = useBackgroundStore.getState();
    expect(store.beginStroke({ x: 0.5, y: 0.5 })).toBe(true);
    store.extendStroke({ x: 0.6, y: 0.5 });
    expect(useBackgroundStore.getState().pendingStrokes).toHaveLength(1);
    expect(useBackgroundStore.getState().pendingStrokes[0]?.points).toHaveLength(
      2,
    );
    expect(useBackgroundStore.getState().edits).toHaveLength(0);

    useBackgroundStore.getState().setBrushMode("deselect");
    expect(
      useBackgroundStore.getState().beginStroke({ x: 0.5, y: 0.5 }),
    ).toBe(true);
    expect(useBackgroundStore.getState().pendingStrokes).toHaveLength(2);
    expect(useBackgroundStore.getState().pendingStrokes[1]?.mode).toBe(
      "subtract",
    );

    useBackgroundStore.getState().applySelection("remove");
    const applied = useBackgroundStore.getState();
    expect(applied.pendingStrokes).toHaveLength(0);
    expect(applied.edits).toHaveLength(1);
    expect(applied.edits[0]?.action).toBe("remove");
    expect(applied.edits[0]?.strokes.map((stroke) => stroke.mode)).toEqual([
      "add",
      "subtract",
    ]);
  });

  it("ignores deselect strokes before any selection exists", () => {
    useBackgroundStore.getState().setBrushMode("deselect");
    expect(
      useBackgroundStore.getState().beginStroke({ x: 0.5, y: 0.5 }),
    ).toBe(false);
    expect(useBackgroundStore.getState().pendingStrokes).toHaveLength(0);
    expect(useBackgroundStore.getState().edits).toHaveLength(0);
  });

  it("undoes pending strokes before applied edits and clears each group", () => {
    const store = () => useBackgroundStore.getState();
    store().beginStroke({ x: 0.2, y: 0.2 });
    store().applySelection("restore");
    store().beginStroke({ x: 0.4, y: 0.4 });
    expect(store().pendingStrokes).toHaveLength(1);
    expect(store().edits).toHaveLength(1);

    store().undo();
    expect(store().pendingStrokes).toHaveLength(0);
    expect(store().edits).toHaveLength(1);

    store().undo();
    expect(store().edits).toHaveLength(0);

    store().beginStroke({ x: 0.1, y: 0.1 });
    store().clearPending();
    expect(store().pendingStrokes).toHaveLength(0);

    store().beginStroke({ x: 0.2, y: 0.2 });
    store().applySelection("remove");
    store().clearEdits();
    expect(store().edits).toHaveLength(0);
  });

  it("resets staged edits and name overrides when a new source loads", () => {
    const store = () => useBackgroundStore.getState();
    const file = new File(["image"], "photo.png", { type: "image/png" });
    const image = pixel();
    store().setNameOverride("custom-name");
    store().beginStroke({ x: 0.3, y: 0.3 });
    store().applySelection("remove");

    store().setSource({ file, image, preview: image });
    expect(store().pendingStrokes).toHaveLength(0);
    expect(store().edits).toHaveLength(0);
    expect(store().nameOverride).toBeNull();

    store().clearSource();
    expect(store().source).toBeNull();
  });
});
