import { describe, expect, it } from "vitest";
import type { AcademyData, BaseLoadResponse, BuildingData, LockerData } from "@/api/types";
import { listedMonstersOf } from "@/game/monsters/realm";
import { yardJobs } from "@/game/yard/jobs";
import { readYard } from "@/game/yard/yardModel";
import { nextTip, TIP_KINDS, tipOf, type TipContext } from "./loginTips";
import { worthUpgrading } from "./worthUpgrading";

const T0 = 2_000_000;
const HALL = 1;
const HATCHERY = 2;
const LOCKER = 3;
const ACADEMY = 4;
const LAB = 5;
const HOUSING = 6;

const building = (id: number, t: number, l: number, extra: Partial<BuildingData> = {}): BuildingData => ({
  id, t, l, X: id * 100, Y: 0, ...extra,
});

interface Setup {
  buildings?: BuildingData[];
  held?: number;
  cap?: number;
  housed?: Record<string, number>;
  lockerdata?: LockerData;
  academy?: AcademyData;
  health?: Record<string, number>;
  workers?: { total: number; busy: number };
}

const MONSTER_YARD = [
  building(HALL, 14, 7),
  building(HATCHERY, 13, 1),
  building(LOCKER, 8, 2),
  building(ACADEMY, 26, 2),
  building(LAB, 116, 2),
  building(HOUSING, 15, 3),
];

const contextOf = (setup: Setup = {}): TipContext => {
  const buildings = setup.buildings ?? MONSTER_YARD;
  const held = setup.held ?? 1e8;
  const cap = setup.cap ?? 5e8;
  const save = {
    error: 0,
    currenttime: T0,
    savetime: T0,
    buildingdata: Object.fromEntries(buildings.map((one) => [String(one.id), one])),
    buildinghealthdata: setup.health ?? {},
    lockerdata: setup.lockerdata ?? { C1: { t: 2 }, C3: { t: 2 } },
    academy: setup.academy ?? { C1: { level: 1 }, C3: { level: 2 } },
    monsters: { h: [], hid: [], hstage: [], housed: setup.housed ?? {}, saved: T0 },
    resources: { r1: 0, r2: 0, r3: 0, r4: 0 },
  } as unknown as BaseLoadResponse;
  return {
    yard: readYard(save),
    kind: "main",
    save,
    resources: { r1: held, r2: held, r3: held, r4: held },
    credits: 0,
    caps: { r1: cap, r2: cap, r3: cap, r4: cap },
    workers: setup.workers ?? { total: 1, busy: 0 },
    now: () => T0,
    jobs: () => yardJobs(save),
  } as TipContext;
};

describe("tipOf", () => {
  it("finds one tip of each kind on a yard where everything stands still", () => {
    expect(TIP_KINDS.map((kind) => [kind, tipOf(kind, contextOf())?.building.id])).toEqual([
      ["locker", LOCKER], ["academy", ACADEMY], ["lab", LAB], ["hatchery", HATCHERY], ["upgrade", HALL],
    ]);
  });

  it("names the first monster the Locker can open now", () => {
    const tip = tipOf("locker", contextOf());
    const next = listedMonstersOf("surface").find((one) => one.level <= 2 && !["C1", "C3"].includes(one.id));
    expect(tip?.monster?.id).toBe(next?.id);
  });

  it("names the monster the player owns most of for the Academy and the Hatchery", () => {
    const context = contextOf({ housed: { C1: 2, C3: 9 }, academy: { C1: { level: 1 }, C3: { level: 1 } } });
    expect(tipOf("academy", context)?.monster?.id).toBe("C3");
    expect(tipOf("hatchery", context)?.monster?.id).toBe("C3");
  });

  it("says nothing for a building at work or missing, unless forced", () => {
    const busy = contextOf({ buildings: MONSTER_YARD.map((one) => (one.id === LOCKER ? { ...one, cU: 600 } : one)) });
    expect(tipOf("locker", busy)).toBeNull();
    expect(tipOf("locker", busy, true)?.building.id).toBe(LOCKER);
    expect(tipOf("locker", contextOf({ buildings: [building(HALL, 14, 7)] }), true)).toBeNull();
  });
});

describe("nextTip", () => {
  it("takes the first kind in the server's order that has something to suggest", () => {
    expect(nextTip(TIP_KINDS, contextOf())?.kind).toBe("locker");
    expect(nextTip(["lab", "locker"], contextOf())?.kind).toBe("lab");
    expect(nextTip([], contextOf())).toBeNull();
  });

  it("moves on when a kind has nothing to suggest", () => {
    const unlocking = contextOf({ buildings: MONSTER_YARD.map((one) => (one.id === LOCKER ? { ...one, cU: 600 } : one)) });
    expect(nextTip(TIP_KINDS, unlocking)?.kind).toBe("academy");
    expect(nextTip(["locker"], unlocking)).toBeNull();
  });
});

describe("worthUpgrading", () => {
  const best = (setup: Setup): number | undefined => worthUpgrading(contextOf(setup))?.building.id;
  const SILO = building(10, 6, 2);
  const TOWERS = [building(20, 20, 3), building(21, 21, 1), building(22, 20, 1)];
  const hall = building(HALL, 14, 7);
  /** A Town Hall at its top level, so it is never the answer. */
  const topHall = building(HALL, 14, 10);

  it("puts the Town Hall first", () => {
    expect(best({ buildings: [...TOWERS, SILO, hall] })).toBe(HALL);
  });

  it("proposes a silo only while a store is at least 80% full", () => {
    const buildings = [topHall, SILO, ...TOWERS];
    expect(best({ buildings, held: 8e7, cap: 1e8 })).toBe(SILO.id);
    expect(best({ buildings, held: 7.9e7, cap: 1e8 })).not.toBe(SILO.id);
  });

  it("proposes the Locker once nothing is left to unlock at its level", () => {
    const buildings = [topHall, building(LOCKER, 8, 1), ...TOWERS];
    const all = Object.fromEntries(listedMonstersOf("surface").filter((one) => one.level <= 1).map((one) => [one.id, { t: 2 }]));
    expect(best({ buildings, lockerdata: all as LockerData })).toBe(LOCKER);
    expect(best({ buildings, lockerdata: { C1: { t: 2 } } })).not.toBe(LOCKER);
  });

  it("takes the weakest tower, the cheapest of two, before a resource building", () => {
    const snapper = building(30, 1, 1);
    expect([21, 22]).toContain(best({ buildings: [topHall, snapper, ...TOWERS] }));
    expect(best({ buildings: [topHall, snapper] })).toBe(30);
  });

  it("proposes nothing that Upgrade would refuse now", () => {
    const buildings = [topHall, ...TOWERS];
    expect(best({ buildings, held: 0 })).toBeUndefined();
    expect(best({ buildings, workers: { total: 1, busy: 1 } })).toBeUndefined();
    expect(best({ buildings, health: { 21: 5 } })).toBe(22);
  });

  it("never proposes a wall, a trap or a hatchery", () => {
    expect(best({ buildings: [topHall, building(40, 17, 1), building(41, 24, 1), building(42, 13, 1)] })).toBeUndefined();
  });
});
