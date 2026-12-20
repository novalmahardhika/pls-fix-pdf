import { beforeEach, describe, expect, it } from "vitest";

import type { EditStyle } from "@/lib/edit/pdf-edit";

import { useEditStore } from "./edit-store";

const style: EditStyle = {
  family: "helvetica",
  bold: false,
  italic: false,
  fontSize: 12,
  color: "#000000",
  coverColor: "#ffffff",
};

const rect = { x: 10, y: 80, width: 60, height: 12 };

describe("useEditStore", () => {
  beforeEach(() => {
    useEditStore.getState().clearEdits();
  });

  it("upserts a line replacement and selects the existing edit on re-pick", () => {
    const store = () => useEditStore.getState();
    store().selectLine("page-1", "line-0");
    expect(store().selection).toEqual({
      kind: "line",
      pageId: "page-1",
      lineId: "line-0",
    });

    const id = store().applyLineEdit({
      pageId: "page-1",
      lineId: "line-0",
      rect,
      originalText: "Hello",
      text: "Hi",
      style,
    });
    expect(store().edits).toHaveLength(1);

    const second = store().applyLineEdit({
      pageId: "page-1",
      lineId: "line-0",
      rect,
      originalText: "Hello",
      text: "Hey",
      style,
    });
    expect(second).toBe(id);
    expect(store().edits).toHaveLength(1);
    expect(store().edits[0]).toMatchObject({ text: "Hey", originalText: "Hello" });

    store().selectLine("page-1", "line-0");
    expect(store().selection).toEqual({
      kind: "edit",
      pageId: "page-1",
      editId: id,
    });
  });

  it("adds placed text and selects the new edit", () => {
    const store = () => useEditStore.getState();
    store().setPlacing(true);
    expect(store().placing).toBe(true);

    store().beginAdd("page-2", 50, 60);
    expect(store().placing).toBe(false);
    expect(store().selection).toEqual({
      kind: "add",
      pageId: "page-2",
      x: 50,
      y: 60,
    });

    const id = store().addEdit({
      pageId: "page-2",
      x: 50,
      y: 60,
      text: "Note",
      style: { ...style, coverColor: null },
    });
    expect(store().selection).toEqual({
      kind: "edit",
      pageId: "page-2",
      editId: id,
    });

    store().updateEdit(id, { text: "Updated" });
    expect(store().edits[0]).toMatchObject({ text: "Updated" });
  });

  it("clears the selection when the selected edit or its page is removed", () => {
    const store = () => useEditStore.getState();
    const first = store().applyLineEdit({
      pageId: "page-1",
      lineId: "line-0",
      rect,
      originalText: "Hello",
      text: "Hi",
      style,
    });
    const second = store().addEdit({
      pageId: "page-2",
      x: 10,
      y: 20,
      text: "Note",
      style: { ...style, coverColor: null },
    });

    store().selectEdit(second);
    store().removeEdit(second);
    expect(store().selection).toBeNull();
    expect(store().edits.map((edit) => edit.id)).toEqual([first]);

    store().selectEdit(first);
    store().keepEditsForPages(["page-2"]);
    expect(store().edits).toEqual([]);
    expect(store().selection).toBeNull();
  });

  it("clears placing when selection is cleared", () => {
    const store = () => useEditStore.getState();
    store().setPlacing(true);
    store().clearSelection();
    expect(store().placing).toBe(false);
  });
});
