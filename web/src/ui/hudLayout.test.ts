// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import {
  HUD_ATTRIBUTE,
  HUD_KEY,
  HUD_NEW_DEFAULT,
  hudNewOn,
  markHudNew,
  pickHudNew,
} from "./hudLayout";

/** The new HUD's dev switch (owner's grilling, 16 Dec 2026): `?hud=new` while the owner reviews it. */

const memory = (): Storage => {
  const values = new Map<string, string>();
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => void values.set(key, value),
    removeItem: (key: string) => void values.delete(key),
    clear: () => values.clear(),
    key: () => null,
    get length() {
      return values.size;
    },
  };
};

describe("the new HUD's switch", () => {
  it("is today's HUD by default", () => {
    expect(HUD_NEW_DEFAULT).toBe(false);
    expect(pickHudNew(null, null)).toBe(false);
    expect(hudNewOn("", memory())).toBe(false);
  });

  it("follows ?hud=new and ?hud=old, the page's word over the saved one", () => {
    expect(pickHudNew("new", "old")).toBe(true);
    expect(pickHudNew("old", "new")).toBe(false);
    expect(pickHudNew(null, "new")).toBe(true);
    expect(pickHudNew("nonsense", null)).toBe(false);
  });

  it("remembers ?hud=new on this browser until ?hud=old or ?hud=auto", () => {
    const store = memory();
    expect(hudNewOn("?hud=new", store)).toBe(true);
    expect(store.getItem(HUD_KEY)).toBe("new");
    expect(hudNewOn("", store)).toBe(true);
    expect(hudNewOn("?hud=auto", store)).toBe(false);
    expect(store.getItem(HUD_KEY)).toBeNull();
    hudNewOn("?hud=new", store);
    expect(hudNewOn("?hud=old", store)).toBe(false);
    expect(hudNewOn("", store)).toBe(false);
  });

  it("marks <html> while an own yard wears it, and the undo takes the mark off", () => {
    const root = document.createElement("html");
    const undo = markHudNew(true, root);
    expect(root.getAttribute(HUD_ATTRIBUTE)).toBe("new");
    undo();
    expect(root.hasAttribute(HUD_ATTRIBUTE)).toBe(false);
    root.setAttribute(HUD_ATTRIBUTE, "new");
    markHudNew(false, root);
    expect(root.hasAttribute(HUD_ATTRIBUTE)).toBe(false);
  });
});
