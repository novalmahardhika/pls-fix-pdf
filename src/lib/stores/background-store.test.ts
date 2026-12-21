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
    expect(useBackgroundStore.getState().pendingSelections).toHaveLength(1);
    expect(
      useBackgroundStore.getState().pendingSelections[0]?.points,
    ).toHaveLength(2);
    expect(useBackgroundStore.getState().edits).toHaveLength(0);

    useBackgroundStore.getState().setBrushMode("deselect");
    expect(
      useBackgroundStore.getState().beginStroke({ x: 0.5, y: 0.5 }),
    ).toBe(true);
    expect(useBackgroundStore.getState().pendingSelections).toHaveLength(2);
    expect(useBackgroundStore.getState().pendingSelections[1]).toMatchObject({
      kind: "stroke",
      mode: "subtract",
    });

    useBackgroundStore.getState().applySelection("remove");
    const applied = useBackgroundStore.getState();
    expect(applied.pendingSelections).toHaveLength(0);
    expect(applied.edits).toHaveLength(1);
    expect(applied.edits[0]?.action).toBe("remove");
    expect(
      applied.edits[0]?.selections.map((selection) => selection.mode),
    ).toEqual(["add", "subtract"]);
  });

  it("ignores deselect strokes before any selection exists", () => {
    useBackgroundStore.getState().setBrushMode("deselect");
    expect(
      useBackgroundStore.getState().beginStroke({ x: 0.5, y: 0.5 }),
    ).toBe(false);
    expect(useBackgroundStore.getState().pendingSelections).toHaveLength(0);
    expect(useBackgroundStore.getState().edits).toHaveLength(0);
  });

  it("stages polygon lasso points and closes them into a selection", () => {
    const store = () => useBackgroundStore.getState();
    store().setSelectionTool("lasso");
    expect(store().addPolygonPoint({ x: 0.2, y: 0.2 })).toBe(true);
    expect(store().addPolygonPoint({ x: 0.4, y: 0.2 })).toBe(true);
    expect(store().closePolygon()).toBe(false);
    expect(store().draftPolygon).toHaveLength(2);
    expect(store().pendingSelections).toHaveLength(0);

    expect(store().addPolygonPoint({ x: 0.4, y: 0.6 })).toBe(true);
    expect(store().closePolygon()).toBe(true);
    expect(store().draftPolygon).toHaveLength(0);
    expect(store().pendingSelections).toHaveLength(1);
    expect(store().pendingSelections[0]).toEqual({
      kind: "polygon",
      mode: "add",
      cornerRadius: 0,
      points: [
        { x: 0.2, y: 0.2 },
        { x: 0.4, y: 0.2 },
        { x: 0.4, y: 0.6 },
      ],
    });

    store().applySelection("remove");
    const applied = store();
    expect(applied.pendingSelections).toHaveLength(0);
    expect(applied.edits[0]?.selections[0]).toMatchObject({
      kind: "polygon",
      mode: "add",
    });
  });

  it("stages rounded polygon lasso corners from the current radius setting", () => {
    const store = () => useBackgroundStore.getState();
    store().setSelectionTool("lasso");
    expect(store().lassoRoundCorners).toBe(false);
    expect(store().lassoCornerRadius).toBe(12);

    store().addPolygonPoint({ x: 0.2, y: 0.2 });
    store().addPolygonPoint({ x: 0.8, y: 0.2 });
    store().addPolygonPoint({ x: 0.8, y: 0.8 });
    store().addPolygonPoint({ x: 0.2, y: 0.8 });
    store().setLassoRoundCorners(true);
    store().setLassoCornerRadius(18);
    expect(store().closePolygon()).toBe(true);
    expect(store().pendingSelections[0]).toMatchObject({
      kind: "polygon",
      cornerRadius: 0.18,
    });

    store().setLassoRoundCorners(false);
    store().addPolygonPoint({ x: 0.1, y: 0.1 });
    store().addPolygonPoint({ x: 0.3, y: 0.1 });
    store().addPolygonPoint({ x: 0.3, y: 0.3 });
    expect(store().closePolygon()).toBe(true);
    expect(store().pendingSelections[1]).toMatchObject({
      kind: "polygon",
      cornerRadius: 0,
    });
  });

  it("supports subtract polygons after a pending selection exists", () => {
    const store = () => useBackgroundStore.getState();
    store().setSelectionTool("lasso");
    store().addPolygonPoint({ x: 0.1, y: 0.1 });
    store().addPolygonPoint({ x: 0.9, y: 0.1 });
    store().addPolygonPoint({ x: 0.9, y: 0.9 });

    // Deselecting before any pending add selection is ignored.
    store().setBrushMode("deselect");
    store().addPolygonPoint({ x: 0.3, y: 0.3 });
    store().addPolygonPoint({ x: 0.5, y: 0.3 });
    store().addPolygonPoint({ x: 0.5, y: 0.5 });
    expect(store().closePolygon()).toBe(false);
    expect(store().draftPolygon).toHaveLength(0);

    store().setBrushMode("select");
    store().addPolygonPoint({ x: 0.1, y: 0.1 });
    store().addPolygonPoint({ x: 0.9, y: 0.1 });
    store().addPolygonPoint({ x: 0.9, y: 0.9 });
    expect(store().closePolygon()).toBe(true);
    store().setBrushMode("deselect");
    store().addPolygonPoint({ x: 0.3, y: 0.3 });
    store().addPolygonPoint({ x: 0.5, y: 0.3 });
    store().addPolygonPoint({ x: 0.5, y: 0.5 });
    expect(store().closePolygon()).toBe(true);
    expect(store().pendingSelections.map((selection) => selection.mode)).toEqual(
      ["add", "subtract"],
    );
  });

  it("undoes draft points, pending selections, and applied edits in order", () => {
    const store = () => useBackgroundStore.getState();
    store().setSelectionTool("lasso");
    store().addPolygonPoint({ x: 0.1, y: 0.1 });
    store().addPolygonPoint({ x: 0.4, y: 0.1 });
    store().addPolygonPoint({ x: 0.4, y: 0.4 });
    store().closePolygon();
    store().applySelection("restore");

    store().addPolygonPoint({ x: 0.6, y: 0.6 });
    store().addPolygonPoint({ x: 0.8, y: 0.6 });
    expect(store().draftPolygon).toHaveLength(2);
    store().undo();
    expect(store().draftPolygon).toHaveLength(1);
    store().undo();
    expect(store().draftPolygon).toHaveLength(0);
    expect(store().pendingSelections).toHaveLength(0);
    expect(store().edits).toHaveLength(1);

    store().undo();
    expect(store().edits).toHaveLength(0);

    store().addPolygonPoint({ x: 0.2, y: 0.2 });
    store().addPolygonPoint({ x: 0.4, y: 0.2 });
    store().addPolygonPoint({ x: 0.4, y: 0.4 });
    store().closePolygon();
    store().addPolygonPoint({ x: 0.7, y: 0.7 });
    store().clearPending();
    expect(store().pendingSelections).toHaveLength(0);
    expect(store().draftPolygon).toHaveLength(0);

    store().addPolygonPoint({ x: 0.2, y: 0.2 });
    store().addPolygonPoint({ x: 0.4, y: 0.2 });
    store().addPolygonPoint({ x: 0.4, y: 0.4 });
    store().closePolygon();
    store().applySelection("remove");
    store().clearEdits();
    expect(store().edits).toHaveLength(0);
  });

  it("stages magnetic lasso points with the snap settings", () => {
    const store = () => useBackgroundStore.getState();
    expect(store().magneticRadius).toBe(6);
    expect(store().magneticSensitivity).toBe(40);

    store().setMagneticRadius(10);
    store().setMagneticSensitivity(75);
    expect(store().magneticRadius).toBe(10);
    expect(store().magneticSensitivity).toBe(75);

    store().setSelectionTool("magnetic");
    expect(store().addPolygonPoint({ x: 0.2, y: 0.2 })).toBe(true);
    expect(store().addPolygonPoint({ x: 0.5, y: 0.2 })).toBe(true);
    expect(store().addPolygonPoint({ x: 0.5, y: 0.5 })).toBe(true);
    expect(store().closePolygon()).toBe(true);
    expect(store().draftPolygon).toHaveLength(0);
    expect(store().pendingSelections[0]).toMatchObject({
      kind: "polygon",
      mode: "add",
      cornerRadius: 0,
    });

    store().applySelection("remove");
    expect(store().edits).toHaveLength(1);
    expect(store().edits[0]?.selections[0]).toMatchObject({
      kind: "polygon",
      mode: "add",
    });
  });

  it("cancels an unfinished polygon when switching tools or modes", () => {
    const store = () => useBackgroundStore.getState();
    store().setSelectionTool("lasso");
    store().addPolygonPoint({ x: 0.2, y: 0.2 });
    store().setSelectionTool("brush");
    expect(store().draftPolygon).toHaveLength(0);
    store().addPolygonPoint({ x: 0.3, y: 0.3 });
    expect(store().draftPolygon).toHaveLength(0);

    store().setSelectionTool("magnetic");
    store().addPolygonPoint({ x: 0.2, y: 0.2 });
    store().setSelectionTool("brush");
    expect(store().draftPolygon).toHaveLength(0);
    store().addPolygonPoint({ x: 0.3, y: 0.3 });
    expect(store().draftPolygon).toHaveLength(0);

    store().setSelectionTool("magnetic");
    store().addPolygonPoint({ x: 0.2, y: 0.2 });
    store().setBrushMode("deselect");
    expect(store().draftPolygon).toHaveLength(0);
  });

  it("resets staged edits and name overrides when a new source loads", () => {
    const store = () => useBackgroundStore.getState();
    const file = new File(["image"], "photo.png", { type: "image/png" });
    const image = pixel();
    store().setNameOverride("custom-name");
    store().setSelectionTool("lasso");
    store().addPolygonPoint({ x: 0.1, y: 0.1 });
    store().addPolygonPoint({ x: 0.4, y: 0.1 });
    store().addPolygonPoint({ x: 0.4, y: 0.4 });
    store().closePolygon();
    store().applySelection("remove");
    store().addPolygonPoint({ x: 0.6, y: 0.6 });

    store().setSource({ file, image, preview: image });
    expect(store().pendingSelections).toHaveLength(0);
    expect(store().draftPolygon).toHaveLength(0);
    expect(store().edits).toHaveLength(0);
    expect(store().nameOverride).toBeNull();

    store().clearSource();
    expect(store().source).toBeNull();
  });
});

describe("useBackgroundStore history", () => {
  it("undoes and redoes tracked selection changes", () => {
    const store = () => useBackgroundStore.getState();
    store().setSelectionTool("lasso");
    store().addPolygonPoint({ x: 0.1, y: 0.1 });
    store().addPolygonPoint({ x: 0.9, y: 0.1 });
    expect(store().draftPolygon).toHaveLength(2);

    store().undo();
    expect(store().draftPolygon).toHaveLength(1);
    expect(store().redoStack).toHaveLength(1);

    store().redo();
    expect(store().draftPolygon).toHaveLength(2);
    expect(store().redoStack).toHaveLength(0);
  });

  it("treats an extended brush stroke as one undo step", () => {
    const store = () => useBackgroundStore.getState();
    store().beginStroke({ x: 0.5, y: 0.5 });
    store().extendStroke({ x: 0.6, y: 0.5 });
    store().extendStroke({ x: 0.7, y: 0.5 });
    expect(store().pendingSelections[0]?.points).toHaveLength(3);

    store().undo();
    expect(store().pendingSelections).toHaveLength(0);
    expect(store().redoStack).toHaveLength(1);
  });

  it("restores applied edits and clears redo on a new change", () => {
    const store = () => useBackgroundStore.getState();
    store().setSelectionTool("lasso");
    store().addPolygonPoint({ x: 0.1, y: 0.1 });
    store().addPolygonPoint({ x: 0.9, y: 0.1 });
    store().addPolygonPoint({ x: 0.9, y: 0.9 });
    store().closePolygon();
    store().applySelection("remove");
    expect(store().edits).toHaveLength(1);

    store().undo();
    expect(store().edits).toHaveLength(0);
    expect(store().redoStack).toHaveLength(1);

    store().redo();
    expect(store().edits).toHaveLength(1);

    store().undo();
    expect(store().redoStack).toHaveLength(1);
    store().addPolygonPoint({ x: 0.3, y: 0.3 });
    expect(store().redoStack).toHaveLength(0);
  });

  it("clears history when the source changes", () => {
    const store = () => useBackgroundStore.getState();
    const image = pixel();
    store().beginStroke({ x: 0.5, y: 0.5 });
    store().undo();
    expect(store().redoStack).toHaveLength(1);

    store().setSource({
      file: new File(["image"], "photo.png", { type: "image/png" }),
      image,
      preview: image,
    });
    expect(store().redoStack).toHaveLength(0);
  });
});
