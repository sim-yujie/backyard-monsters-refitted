import { describe, expect, it } from "vitest";
import {
  PREPARE_RESCUE_KEY,
  UNFINISHED_LIMIT,
  clearPrepareRescue,
  notePrepareFinished,
  notePrepareLeft,
  notePrepareShown,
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
    expect(plainMapHere(store)).toBe(false);
  });

  it("goes plain after two opens in a row whose card never finished (froze, stood still, closed)", () => {
    const store = memoryStore();
    notePrepareShown(store);
    expect(plainMapHere(store)).toBe(false);
    notePrepareShown(store);
    expect(UNFINISHED_LIMIT).toBe(2);
    expect(plainMapHere(store)).toBe(true);
  });

  it("forgets the marks once the full look comes in", () => {
    const store = memoryStore();
    notePrepareShown(store);
    notePrepareShown(store);
    notePrepareFinished(store);
    expect(plainMapHere(store)).toBe(false);
    expect(store.items.has(PREPARE_RESCUE_KEY)).toBe(false);
  });

  it("takes back the open's mark when the player leaves while the card is still moving", () => {
    const store = memoryStore();
    notePrepareShown(store);
    notePrepareLeft(store);
    notePrepareShown(store);
    expect(unfinishedPrepares(store)).toBe(1);
    expect(plainMapHere(store)).toBe(false);
  });

  it("is cleared when the player picks a Quality", () => {
    const store = memoryStore();
    notePrepareShown(store);
    notePrepareShown(store);
    clearPrepareRescue(store);
    expect(plainMapHere(store)).toBe(false);
  });

  it("is off with site data blocked or something unreadable kept", () => {
    expect(plainMapHere(null)).toBe(false);
    const store = memoryStore();
    store.setItem(PREPARE_RESCUE_KEY, "not json");
    notePrepareShown(store);
    notePrepareShown(store);
    expect(plainMapHere(store)).toBe(false);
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
    expect(plainMapHere(throwing)).toBe(false);
  });
});
