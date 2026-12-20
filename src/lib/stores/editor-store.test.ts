import { describe, expect, it } from "vitest";

import { useEditorStore } from "./editor-store";

describe("useEditorStore", () => {
  it("keeps the Fill & sign tab while its tool is active and resets it on switch", () => {
    const store = () => useEditorStore.getState();

    store().setTool("fill-sign");
    store().setFillSignTab("sign");
    expect(store().fillSignTab).toBe("sign");

    // Re-selecting the active tool keeps the tab where the user left it.
    store().setTool("fill-sign");
    expect(store().fillSignTab).toBe("sign");

    store().setTool("organize");
    expect(store().fillSignTab).toBe("form");

    store().setTool("fill-sign");
    expect(store().fillSignTab).toBe("form");
  });
});
