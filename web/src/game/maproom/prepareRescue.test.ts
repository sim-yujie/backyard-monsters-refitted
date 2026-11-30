import { describe, expect, it } from "vitest";
import {
  PREPARE_RESCUE_KEY,
  UNFINISHED_LIMIT,
  clearPrepareRescue,
  notePrepareFinished,
  notePrepareLeft,
  notePrepareShown,
  notePrepareStalled,
  lowMapHere,
  plainMapHere,
  unfinishedPrepares,
} from "./prepareRescue";

const memoryStore = () => {
  const items = new Map<string, string>();
  return {
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => void items.set(key, value),
    removeItem: (key: string) => void items.delete(key),
    items,
  };
};

describe("the Preparing map rescue (bug report 72)", () => {
  it("keeps the painted look while nothing went wrong", () => {
    const store = memoryStore();
    expect(unfinishedPrepares(store)).toBe(0);
    expect(lowMapHere(store)).toBe(false);
  });

  it("goes to Low after two opens in a row whose card never finished (froze, stood still, closed)", () => {
    const store = memoryStore();
    notePrepareShown(store);
    expect(lowMapHere(store)).toBe(false);
    notePrepareShown(store);
    expect(UNFINISHED_LIMIT).toBe(2);
    expect(lowMapHere(store)).toBe(true);
  });

  it("forgets the marks once the full look comes in", () => {
    const store = memoryStore();
    notePrepareShown(store);
    notePrepareFinished(store);
    expect(lowMapHere(store)).toBe(false);
    expect(store.items.has(PREPARE_RESCUE_KEY)).toBe(false);
  });

  it("stays at Low once there, even when the full look then comes in at Low", () => {
    const store = memoryStore();
    notePrepareShown(store);
    notePrepareShown(store);
    notePrepareFinished(store);
    expect(lowMapHere(store)).toBe(true);
  });

  it("goes to Low after one card the stall guard had to end (the page was alive)", () => {
    const store = memoryStore();
    notePrepareShown(store);
    notePrepareStalled(store);
    expect(lowMapHere(store)).toBe(true);
    notePrepareFinished(store);
    expect(lowMapHere(store)).toBe(true);
  });

  it("takes back the open's mark when the player leaves while the card is still moving", () => {
    const store = memoryStore();
    notePrepareShown(store);
    notePrepareLeft(store);
    notePrepareShown(store);
    expect(unfinishedPrepares(store)).toBe(1);
    expect(lowMapHere(store)).toBe(false);
  });

  it("is cleared when the player picks a Quality", () => {
    const store = memoryStore();
    notePrepareShown(store);
    notePrepareShown(store);
    clearPrepareRescue(store);
    expect(lowMapHere(store)).toBe(false);
  });

  it("is off with site data blocked or something unreadable kept", () => {
    expect(lowMapHere(null)).toBe(false);
    const store = memoryStore();
    store.setItem(PREPARE_RESCUE_KEY, "not json");
    notePrepareShown(store);
    notePrepareShown(store);
    expect(lowMapHere(store)).toBe(false);
    const throwing = {
      getItem: () => {
        throw new Error("blocked");
      },
      setItem: () => {
        throw new Error("blocked");
      },
      removeItem: () => {
        throw new Error("blocked");
      },
    };
    expect(() => notePrepareShown(throwing)).not.toThrow();
    expect(lowMapHere(throwing)).toBe(false);
  });
});

/** Patch 9.3: the step below Low, after the same tablet's browser lost its graphics at Low too. */
describe("the plain tiles, a step below Low (patch 9.3)", () => {
  it("a card ended at Low (stood still, or its graphics lost) opens the map on plain tiles next time", () => {
    const store = memoryStore();
    notePrepareShown(store, true);
    notePrepareStalled(store, true);
    expect(plainMapHere(store)).toBe(true);
    expect(lowMapHere(store)).toBe(true);
  });

  it("a card ended above Low only holds Low, as in 9.2", () => {
    const store = memoryStore();
    notePrepareShown(store);
    notePrepareStalled(store);
    expect(lowMapHere(store)).toBe(true);
    expect(plainMapHere(store)).toBe(false);
  });

  it("Medium, then Low: the first stall holds Low, the next one at Low goes plain", () => {
    const store = memoryStore();
    notePrepareShown(store);
    notePrepareStalled(store);
    notePrepareShown(store, true);
    expect(plainMapHere(store)).toBe(false);
    notePrepareStalled(store, true);
    expect(plainMapHere(store)).toBe(true);
  });

  it("two opens in a row at Low that never finished go plain too; one does not", () => {
    const store = memoryStore();
    notePrepareShown(store, true);
    expect(plainMapHere(store)).toBe(false);
    notePrepareShown(store, true);
    expect(plainMapHere(store)).toBe(true);
  });

  it("a leave at Low takes back its own mark, not the one above Low", () => {
    const store = memoryStore();
    notePrepareShown(store);
    notePrepareShown(store, true);
    notePrepareLeft(store, true);
    expect(unfinishedPrepares(store)).toBe(1);
    notePrepareShown(store, true);
    expect(plainMapHere(store)).toBe(false);
  });

  it("the full look coming in at Low forgets the marks at Low", () => {
    const store = memoryStore();
    notePrepareShown(store, true);
    notePrepareFinished(store);
    notePrepareShown(store, true);
    expect(plainMapHere(store)).toBe(false);
  });

  it("is cleared when the player picks a Quality", () => {
    const store = memoryStore();
    notePrepareStalled(store, true);
    clearPrepareRescue(store);
    expect(plainMapHere(store)).toBe(false);
    expect(lowMapHere(store)).toBe(false);
  });

  it("reads what 9.2 kept (no count at Low, no plain)", () => {
    const store = memoryStore();
    store.setItem(PREPARE_RESCUE_KEY, JSON.stringify({ unfinished: 0, low: true }));
    expect(lowMapHere(store)).toBe(true);
    expect(plainMapHere(store)).toBe(false);
    notePrepareStalled(store, true);
    expect(plainMapHere(store)).toBe(true);
    expect(JSON.parse(store.getItem(PREPARE_RESCUE_KEY)!)).toEqual({ unfinished: 0, low: true, plain: true });
  });
});
