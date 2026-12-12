// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import {
  keepSettingsPlace,
  loadSettingsPlace,
  openSettingsPlace,
  resetSettingsReopenForTests,
  SETTINGS_PLACE_MAX_AGE_MS,
  SETTINGS_PLACE_READY_MS,
  settingsOpenAt,
  takeSettingsPlace,
  type SettingsPlace,
} from "./settingsReopen";

const KEY = "bymr.settingsPlace";
const place: SettingsPlace = { tab: "look", scroll: 420, row: "settings-look", rowTop: 96 };

/** Session storage in a map, as the page's. */
const memoryStore = () => {
  const items = new Map<string, string>();
  return {
    items,
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => void items.set(key, value),
    removeItem: (key: string) => void items.delete(key),
  };
};

afterEach(() => {
  resetSettingsReopenForTests();
  sessionStorage.clear();
});

describe("settings reopen note", () => {
  it("is written only while Settings is open when the reload fires", () => {
    const store = memoryStore();
    expect(keepSettingsPlace(store, 1000)).toBe(false);
    expect(store.items.has(KEY)).toBe(false);

    const close = settingsOpenAt(() => place);
    expect(keepSettingsPlace(store, 1000)).toBe(true);
    expect(JSON.parse(store.items.get(KEY)!)).toEqual({ ...place, at: 1000 });

    // Closed while the reload waited for a fight or the Yard Planner: no note.
    store.items.clear();
    close();
    expect(openSettingsPlace()).toBeNull();
    expect(keepSettingsPlace(store, 2000)).toBe(false);
    expect(store.items.has(KEY)).toBe(false);
  });

  it("is not written for a window that is gone without its close", () => {
    const store = memoryStore();
    settingsOpenAt(() => null);
    settingsOpenAt(() => {
      throw new Error("torn down");
    });
    expect(keepSettingsPlace(store, 1000)).toBe(false);
    expect(store.items.size).toBe(0);
  });

  it("is used once: the next page takes it out of storage and the yard takes it once", () => {
    const store = memoryStore();
    const close = settingsOpenAt(() => place);
    keepSettingsPlace(store, 1000);
    close();
    loadSettingsPlace(store, 4000);
    // Gone from storage at the page's start: a later refresh by hand never finds it.
    expect(store.items.has(KEY)).toBe(false);
    expect(takeSettingsPlace(5000)).toEqual(place);
    expect(takeSettingsPlace(5000)).toBeNull();
    loadSettingsPlace(store, 9000);
    expect(takeSettingsPlace(9000)).toBeNull();
  });

  it("is ignored when stale, and still taken out of storage", () => {
    const store = memoryStore();
    const close = settingsOpenAt(() => place);
    keepSettingsPlace(store, 1000);
    close();
    loadSettingsPlace(store, 1000 + SETTINGS_PLACE_MAX_AGE_MS + 1);
    expect(store.items.has(KEY)).toBe(false);
    expect(takeSettingsPlace(1000 + SETTINGS_PLACE_MAX_AGE_MS + 1)).toBeNull();
  });

  it("is ignored when the own yard comes long after the page's start (a sign-in in between)", () => {
    const store = memoryStore();
    const close = settingsOpenAt(() => place);
    keepSettingsPlace(store, 1000);
    close();
    loadSettingsPlace(store, 2000);
    expect(takeSettingsPlace(2000 + SETTINGS_PLACE_READY_MS + 1)).toBeNull();
  });

  it("ignores a note that is not one", () => {
    const store = memoryStore();
    for (const raw of ["not json", "null", JSON.stringify({ tab: "look" }), JSON.stringify({ ...place, at: "x" })]) {
      store.items.set(KEY, raw);
      loadSettingsPlace(store, 1000);
      expect(store.items.has(KEY)).toBe(false);
      expect(takeSettingsPlace(1000)).toBeNull();
    }
  });

  it("uses the page's session storage by default", () => {
    const close = settingsOpenAt(() => place);
    expect(keepSettingsPlace()).toBe(true);
    close();
    expect(sessionStorage.getItem(KEY)).not.toBeNull();
    loadSettingsPlace();
    expect(sessionStorage.getItem(KEY)).toBeNull();
    expect(takeSettingsPlace()).toEqual(place);
  });
});
