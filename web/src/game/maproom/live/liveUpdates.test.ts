import { afterEach, describe, expect, it, vi } from "vitest";
import type * as LiveLinkModule from "./liveLink";
import type { MapCell } from "@/api/types";
import type { ZoneRecord } from "../ZoneStore";
import type { SightPush } from "../Sight";
import { LiveUpdates, ringTier } from "./liveUpdates";
import { changeOf, zoneChanges } from "./cellChanges";

const linkMock = vi.hoisted(() => ({ sight: (_push: SightPush): void => {}, version: (_sv: string): void => {} }));
vi.mock("./liveLink", async (original) => {
  const actual = await original<typeof LiveLinkModule>();
  return { ...actual, LiveLink: class {
    up = true;
    constructor(options: { onSight: (push: SightPush) => void; onSightVersion: (sv: string) => void }) {
      linkMock.sight = options.onSight;
      linkMock.version = options.onSightVersion;
    }
    start() {}
    stop() {}
    check() {}
  } };
});
afterEach(() => vi.useRealTimers());

/** The live map in the scene (beta 9): pushes become spread-out re-asks; live answers ring. */

const player = (over: Record<string, unknown> = {}) =>
  ({ uid: 5, b: 2, n: "bob", mine: 0, p: 0, lo: 0, l: 30, dm: 0, d: 0, ...over }) as unknown as MapCell;

const zone = (cells: Record<string, MapCell>): ZoneRecord => {
  const data: ZoneRecord["data"] = {};
  for (const [key, cell] of Object.entries(cells)) {
    const [x, y] = key.split(",");
    (data[x!] ??= {})[y!] = cell;
  }
  return { id: 0, originX: 0, originY: 0, data, fetchedAt: 0 };
};

const setup = (hidden = false) => {
  const applied: { pairs: [number, number][]; now: boolean }[] = [];
  let pumps = 0;
  const rings: { col: number; row: number; kind: string; tier: string }[] = [];
  const shownUpdates: (MapCell | undefined)[] = [];
  const cells = new Map<string, MapCell>();
  const sight = { refresh: vi.fn(async () => {}), syncVersion: vi.fn(async () => {}), take: vi.fn() };
  const live = new LiveUpdates({
    store: {
      applyVersions: (pairs, now = false) => {
        applied.push({ pairs: [...pairs] as [number, number][], now });
        return pairs.length;
      },
      watchList: () => [],
      getCell: (x, y) => cells.get(`${x},${y}`),
      pumpLive: async () => {
        pumps += 1;
      },
      applyLiveCells: () => 0,
      applyOwnCells: () => {},
      reaskOwners: () => 0,
    },
    rings: { add: (cell, kind, tier) => (rings.push({ ...cell, kind, tier }), true) },
    sight,
    shownCell: () => ({ col: 1, row: 1 }),
    updateShown: (payload) => shownUpdates.push(payload),
    tierOf: () => "far",
    token: () => "t",
    hidden: () => hidden,
  });
  return {
    live,
    sight,
    setHidden: (value: boolean) => { hidden = value; },
    applied,
    pumps: () => pumps,
    rings,
    shownUpdates,
    cells,
    versions: (live as unknown as { versions: (p: [number, number][], all: boolean) => void }).versions.bind(live),
  };
};

describe("LiveUpdates", () => {
  it("a push waits its random moment in the store; a watch answer is due at once", () => {
    const t = setup();
    t.versions([[1, 2]], false);
    t.versions([[3, 4]], true);
    expect(t.applied).toEqual([
      { pairs: [[1, 2]], now: false },
      { pairs: [[3, 4]], now: true },
    ]);
    expect(t.pumps()).toBe(2);
  });

  it("a hidden tab ignores pushes, but not the catch-up after it comes back", () => {
    const t = setup(true);
    t.versions([[1, 2]], false);
    expect(t.applied).toEqual([]);
    t.versions([[1, 2]], true);
    expect(t.applied).toHaveLength(1);
  });

  it("a live answer rings each changed cell and updates the open panel's", () => {
    const t = setup();
    const before = zone({ "1,1": player(), "2,2": player(), "3,3": player() });
    const after = zone({ "1,1": player({ uid: 9, n: "eve" }), "2,2": player({ atk: 2_000_000_000 }), "3,3": player({ m: { x: 1 } }) });
    t.cells.set("1,1", after.data["1"]!["1"]!);
    t.live.zoneArrived(after, before, true);
    expect(t.rings.map((r) => `${r.col},${r.row}:${r.kind}`)).toEqual(["1,1:taken", "2,2:attack"]);
    expect(t.shownUpdates).toHaveLength(1);
  });

  it("an answer nobody pushed, or a first answer, rings nothing", () => {
    const t = setup();
    const before = zone({ "1,1": player() });
    const after = zone({ "1,1": player({ uid: 9 }) });
    t.live.zoneArrived(after, before, false);
    t.live.zoneArrived(after, undefined, true);
    expect(t.rings).toEqual([]);
  });
});

describe("cell changes", () => {
  it("names the change: taken, attack and its end, shield and its end, else minor", () => {
    expect(changeOf(player(), player({ uid: 2 }))).toBe("taken");
    expect(changeOf(player(), { uid: 0, b: 1, dm: 0, d: 0 } as unknown as MapCell)).toBe("taken");
    expect(changeOf(player(), player({ atk: 5 }))).toBe("attack");
    expect(changeOf(player({ atk: 5 }), player())).toBe("attackEnd");
    expect(changeOf(player(), player({ p: 1, pe: 5 }))).toBe("shield");
    expect(changeOf(player({ p: 1 }), player())).toBe("shieldEnd");
    expect(changeOf(player(), player({ n: "renamed" }))).toBe("minor");
    expect(changeOf(player(), player({ r: { r1: 5 }, m: {}, nh: 9 }))).toBeNull();
  });

  it("counts only the cells that belong to the zone, not its shared edge", () => {
    const before = zone({ "10,5": player() });
    const after = zone({ "10,5": player({ uid: 3 }) });
    expect(zoneChanges(0, 0, before.data, after.data)).toEqual([]);
  });

  it("ring tiers: own, then selected, then in range", () => {
    const cell = { col: 1, row: 1 };
    expect(ringTier(cell, player({ mine: 1 }), null, () => false)).toBe("own");
    expect(ringTier(cell, player(), cell, () => false)).toBe("selected");
    expect(ringTier(cell, player(), null, () => true)).toBe("range");
    expect(ringTier(cell, player(), null, () => false)).toBe("far");
  });
});


describe("the sight, pushed", () => {
  const push: SightPush = { sv: "a.0.c", from: "a.0.b", ally: { d: "AQE=" } };

  it("asks for nothing by the clock", async () => {
    vi.useFakeTimers();
    const t = setup();
    t.live.start("ws://test");
    await vi.advanceTimersByTimeAsync(900_000);
    expect(t.sight.refresh).not.toHaveBeenCalled();
    t.live.stop();
  });

  it("hands over each push and each version as it comes", () => {
    const t = setup();
    t.live.start("ws://test");
    linkMock.sight(push);
    linkMock.version("a.0.c");
    expect(t.sight.take).toHaveBeenCalledWith(push);
    expect(t.sight.syncVersion).toHaveBeenCalledWith("a.0.c");
    expect(t.sight.refresh).not.toHaveBeenCalled();
    t.live.stop();
    linkMock.sight(push);
    expect(t.sight.take).toHaveBeenCalledTimes(1);
  });

  it("leaves pushes while hidden, and asks once on return", () => {
    const t = setup(true);
    t.live.start("ws://test");
    linkMock.sight(push);
    linkMock.version("a.0.c");
    expect(t.sight.take).not.toHaveBeenCalled();
    expect(t.sight.syncVersion).not.toHaveBeenCalled();
    t.setHidden(false);
    t.live.check();
    t.live.check();
    expect(t.sight.refresh).toHaveBeenCalledTimes(1);
    t.live.stop();
  });

  it("does nothing on return when nothing was pushed", () => {
    const t = setup(true);
    t.live.start("ws://test");
    t.setHidden(false);
    t.live.check();
    expect(t.sight.refresh).not.toHaveBeenCalled();
    t.live.stop();
  });
});
