// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BaseLoadResponse, BuildingData } from "@/api/types";
import { readYard } from "../yardModel";
import {
  DRAFT_DELAY_MS,
  DRAFT_MAX_AGE_MS,
  DRAFT_PREFIX,
  DraftKeeper,
  draftAsLayout,
  draftKey,
  draftOf,
  draftTime,
  draftYardId,
  parseDraft,
  positionsKey,
  readDraft,
  sweepDrafts,
  writeDraft,
  type DraftSnapshot,
  type PlannerDraft,
} from "./draft";
import { Plan } from "./plan";

/** The planner's draft on this device (owner, 20 Dec 2026): keys, expiry, the debounce, full storage. */

const BUILDINGS: readonly BuildingData[] = [
  { id: 1, t: 20, X: 0, Y: 0 },
  { id: 2, t: 20, X: 200, Y: 0 },
  { id: 3, t: 17, X: -300, Y: -300 },
];

const planOf = (): Plan =>
  Plan.fromYard(
    readYard({
      error: 0,
      currenttime: 1,
      savetime: 1,
      storedata: { ENL: { q: 0 } },
      buildingdata: Object.fromEntries(BUILDINGS.map((entry) => [String(entry.id), entry])),
      mushrooms: { l: [] },
    } as unknown as BaseLoadResponse),
  );

const NOW = new Date(2026, 11, 20, 14, 32).getTime();

const draftAt = (at: number, nodes: PlannerDraft["nodes"] = [[1, 20, 40, 40]]): PlannerDraft => ({
  v: 1,
  at,
  expansion: 0,
  slot: null,
  slotName: "",
  nodes,
  stored: [],
});

beforeEach(() => localStorage.clear());
afterEach(() => vi.useRealTimers());

describe("draft keys", () => {
  it("are per player and per yard", () => {
    expect(draftKey(2503, draftYardId("main", undefined))).toBe(`${DRAFT_PREFIX}2503.main`);
    expect(draftKey(2503, draftYardId("outpost", "777"))).toBe(`${DRAFT_PREFIX}2503.outpost-777`);
    expect(draftKey(2503, draftYardId("inferno", "778"))).toBe(`${DRAFT_PREFIX}2503.inferno-778`);
    // Two accounts on one browser, two outposts: never the same key.
    expect(draftKey(2503, "main")).not.toBe(draftKey(2504, "main"));
    expect(draftYardId("outpost", "777")).not.toBe(draftYardId("outpost", "779"));
  });

  it("one player's draft is not read under another player's key", () => {
    writeDraft(localStorage, draftKey(2503, "main"), draftAt(NOW));
    expect(readDraft(localStorage, draftKey(2504, "main"), NOW)).toBeNull();
    expect(readDraft(localStorage, draftKey(2503, "outpost-777"), NOW)).toBeNull();
    expect(readDraft(localStorage, draftKey(2503, "main"), NOW)).not.toBeNull();
  });
});

describe("draftOf and draftAsLayout", () => {
  it("keeps every building on the plot and the drawer, and reads back as a layout", () => {
    const plan = planOf();
    plan.store([2]);
    const draft = draftOf(plan, 3, "Ring", NOW);
    expect(draft.nodes).toEqual([
      [1, 20, 0, 0],
      [3, 17, -300, -300],
    ]);
    expect(draft.stored).toEqual([[2, 20]]);
    const layout = draftAsLayout(draft, "Your unsaved plan");
    expect(layout.nodes).toEqual([
      { id: 1, t: 20, x: 0, y: 0 },
      { id: 3, t: 17, x: -300, y: -300 },
    ]);
    expect(layout.stored).toEqual([{ id: 2, t: 20 }]);
    expect(parseDraft(JSON.stringify(draft))).toEqual(draft);
  });

  it("compares positions only: not the time, the slot or the order", () => {
    const a = draftOf(planOf(), null, "", 1);
    const b = { ...draftOf(planOf(), 4, "x", 2), nodes: [...draftOf(planOf(), 4, "x", 2).nodes].reverse() };
    expect(positionsKey(a)).toBe(positionsKey(b));
    const moved = planOf();
    moved.move([{ id: 1, fromX: 0, fromY: 0, toX: 40, toY: 40 }], false);
    expect(positionsKey(draftOf(moved, null, "", 1))).not.toBe(positionsKey(a));
  });

  it("refuses text that is not a draft", () => {
    expect(parseDraft(null)).toBeNull();
    expect(parseDraft("not json")).toBeNull();
    expect(parseDraft(JSON.stringify({ v: 1, at: 1 }))).toBeNull();
    expect(parseDraft(JSON.stringify({ ...draftAt(1), nodes: [[1, 2, 3]] }))).toBeNull();
  });
});

describe("seven days", () => {
  it("a draft past seven days is dropped when read", () => {
    const key = draftKey(1, "main");
    writeDraft(localStorage, key, draftAt(NOW - DRAFT_MAX_AGE_MS + 60_000));
    expect(readDraft(localStorage, key, NOW)).not.toBeNull();
    writeDraft(localStorage, key, draftAt(NOW - DRAFT_MAX_AGE_MS - 60_000));
    expect(readDraft(localStorage, key, NOW)).toBeNull();
    expect(localStorage.getItem(key)).toBeNull();
  });

  it("the sweep drops every old or broken draft, any player's, and nothing else", () => {
    writeDraft(localStorage, draftKey(1, "main"), draftAt(NOW - DRAFT_MAX_AGE_MS - 1));
    writeDraft(localStorage, draftKey(2, "main"), draftAt(NOW - 1000));
    localStorage.setItem(draftKey(3, "main"), "{broken");
    localStorage.setItem("bymr.blueprintRef.main", "{}");
    sweepDrafts(localStorage, NOW);
    expect(localStorage.getItem(draftKey(1, "main"))).toBeNull();
    expect(localStorage.getItem(draftKey(2, "main"))).not.toBeNull();
    expect(localStorage.getItem(draftKey(3, "main"))).toBeNull();
    expect(localStorage.getItem("bymr.blueprintRef.main")).toBe("{}");
  });
});

describe("draftTime", () => {
  it("says the time today, and the date too on another day", () => {
    const time = new Date(NOW).toLocaleTimeString("en-GB", { hour: "numeric", minute: "2-digit" });
    expect(draftTime(NOW, NOW + 60_000, "en-GB")).toBe(time);
    expect(time).toBe("14:32");
    expect(draftTime(NOW, NOW + 24 * 3600_000, "en-GB")).toBe("20 Dec at 14:32");
    expect(draftTime(NOW, new Date(2027, 0, 2).getTime(), "en-GB")).toBe("20 Dec 2026 at 14:32");
  });
});

/** Storage that refuses every write, as a full one or Safari's private mode does. */
const fullStorage = (): Storage => {
  const storage = {
    length: 0,
    key: () => null,
    getItem: () => null,
    setItem: () => {
      throw new DOMException("full", "QuotaExceededError");
    },
    removeItem: () => undefined,
    clear: () => undefined,
  };
  return storage as Storage;
};

describe("DraftKeeper", () => {
  const KEY = draftKey(2503, "main");

  const keeperOf = (snapshot: () => DraftSnapshot, storage: () => Storage | null = () => localStorage) =>
    new DraftKeeper({ key: KEY, storage, snapshot });

  it("keeps the plan about two seconds after the last change, not on every change", () => {
    vi.useFakeTimers();
    const snapshot = vi.fn((): DraftSnapshot => draftAt(NOW));
    const keeper = keeperOf(snapshot);
    keeper.changed();
    vi.advanceTimersByTime(DRAFT_DELAY_MS - 100);
    keeper.changed();
    vi.advanceTimersByTime(DRAFT_DELAY_MS - 100);
    expect(snapshot).not.toHaveBeenCalled();
    expect(localStorage.getItem(KEY)).toBeNull();
    vi.advanceTimersByTime(200);
    expect(snapshot).toHaveBeenCalledTimes(1);
    expect(readDraft(localStorage, KEY, NOW)?.nodes).toEqual([[1, 20, 40, 40]]);
  });

  it("flush keeps it at once (the page is hidden or closed)", () => {
    const keeper = keeperOf(() => draftAt(NOW));
    keeper.flush();
    expect(localStorage.getItem(KEY)).not.toBeNull();
  });

  it("a plan with nothing unsaved clears the draft", () => {
    let snap: DraftSnapshot = draftAt(NOW);
    const keeper = keeperOf(() => snap);
    keeper.flush();
    snap = "clear";
    keeper.flush();
    expect(localStorage.getItem(KEY)).toBeNull();
  });

  it("a preview skips: the draft under it stays", () => {
    let snap: DraftSnapshot = draftAt(NOW);
    const keeper = keeperOf(() => snap);
    keeper.flush();
    snap = "skip";
    keeper.flush();
    expect(localStorage.getItem(KEY)).not.toBeNull();
  });

  it("writes nothing while paused, and clear leaves the draft alone then", () => {
    writeDraft(localStorage, KEY, draftAt(NOW - 1000, [[2, 20, 80, 80]]));
    const keeper = keeperOf(() => "clear");
    keeper.pause();
    keeper.flush();
    keeper.clear();
    expect(readDraft(localStorage, KEY, NOW)?.nodes).toEqual([[2, 20, 80, 80]]);
    keeper.discard();
    expect(localStorage.getItem(KEY)).toBeNull();
  });

  it("writes nothing once stopped (after an Apply)", () => {
    vi.useFakeTimers();
    const keeper = keeperOf(() => draftAt(NOW));
    keeper.changed();
    keeper.stop();
    vi.advanceTimersByTime(DRAFT_DELAY_MS * 2);
    keeper.flush();
    expect(localStorage.getItem(KEY)).toBeNull();
  });

  it("full or refused storage fails quietly", () => {
    const keeper = keeperOf(() => draftAt(NOW), fullStorage);
    expect(() => keeper.flush()).not.toThrow();
    expect(() => keeper.discard()).not.toThrow();
    const none = keeperOf(() => draftAt(NOW), () => null);
    expect(() => none.flush()).not.toThrow();
    expect(writeDraft(fullStorage(), KEY, draftAt(NOW))).toBe(false);
    expect(readDraft(null, KEY, NOW)).toBeNull();
    const throwing = {
      get length(): number {
        throw new DOMException("denied", "SecurityError");
      },
      getItem: () => {
        throw new DOMException("denied", "SecurityError");
      },
    } as unknown as Storage;
    expect(readDraft(throwing, KEY, NOW)).toBeNull();
    expect(() => sweepDrafts(throwing, NOW)).not.toThrow();
  });
});
