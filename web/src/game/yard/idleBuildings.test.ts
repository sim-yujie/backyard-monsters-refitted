import { describe, expect, it } from "vitest";
import type { AcademyData, BaseLoadResponse, BuildingData, LockerData } from "@/api/types";
import { listedMonstersOf } from "@/game/monsters/realm";
import { idleBuildings, type IdleContext } from "./idleBuildings";
import { yardJobs } from "./jobs";
import { readYard } from "./yardModel";

/** Which monster buildings stand idle: see `idleBuildings.ts`. */

const T0 = 2_000_000;
const HATCHERY = 2;
const LOCKER = 3;
const ACADEMY = 4;
const LAB = 5;
const HOUSING = 6;
const HCC = 7;

const building = (id: number, t: number, l: number, extra: Partial<BuildingData> = {}): BuildingData => ({
  id,
  t,
  l,
  X: id * 100,
  Y: 0,
  ...extra,
});

interface Setup {
  /** Fields laid over a building's own, by id; null takes the building away. */
  change?: Record<number, Partial<BuildingData> | null>;
  hcc?: boolean;
  monsters?: Record<string, unknown>;
  lockerdata?: LockerData;
  academy?: AcademyData;
  health?: Record<string, number>;
  putty?: number;
  cap?: number;
}

/** One of each building, all with something to do and nothing running. */
const contextOf = (setup: Setup = {}): IdleContext => {
  const all = [
    building(1, 14, 7),
    building(HATCHERY, 13, 1),
    building(LOCKER, 8, 2),
    building(ACADEMY, 26, 2),
    building(LAB, 116, 2),
    building(HOUSING, 15, 3),
    ...(setup.hcc ? [building(HCC, 16, 1)] : []),
  ].filter((one) => setup.change?.[Number(one.id)] !== null);
  const save = {
    error: 0,
    currenttime: T0,
    savetime: T0,
    buildingdata: Object.fromEntries(all.map((one) => [String(one.id), { ...one, ...setup.change?.[Number(one.id)] }])),
    buildinghealthdata: setup.health ?? {},
    lockerdata: setup.lockerdata ?? { C1: { t: 2 }, C3: { t: 2 } },
    academy: setup.academy ?? { C1: { level: 1 }, C3: { level: 2 } },
    monsters: { h: [], hid: [], hstage: [], housed: {}, saved: T0, ...setup.monsters },
    resources: { r1: 0, r2: 0, r3: 0, r4: 0 },
  } as unknown as BaseLoadResponse;
  const cap = setup.cap ?? 5e8;
  return {
    yard: readYard(save),
    kind: "main",
    save,
    resources: { r1: 0, r2: 0, r3: setup.putty ?? 5e8, r4: 0 },
    credits: 0,
    caps: { r1: cap, r2: cap, r3: cap, r4: cap },
    now: () => T0,
    jobs: () => yardJobs(save),
  };
};

const idle = (setup: Setup = {}): number[] => [...idleBuildings(contextOf(setup)).keys()].sort((a, b) => a - b);

describe("idleBuildings", () => {
  it("finds each monster building with nothing running and something to do", () => {
    expect([...idleBuildings(contextOf())]).toEqual([
      [HATCHERY, "hatch"],
      [LOCKER, "unlock"],
      [ACADEMY, "train"],
      [LAB, "research"],
    ]);
  });

  it("finds nothing on somebody else's yard", () => {
    const context = contextOf();
    expect(idleBuildings({ ...context, yard: { ...context.yard, foreign: true } }).size).toBe(0);
  });

  it("leaves out a building being built, upgraded or repaired, or damaged", () => {
    const each = (extra: Partial<BuildingData>) =>
      Object.fromEntries([HATCHERY, LOCKER, ACADEMY, LAB].map((id) => [id, extra]));
    expect(idle({ change: each({ cU: 600 }) })).toEqual([]);
    expect(idle({ change: each({ cB: 600, l: 0 }) })).toEqual([]);
    expect(idle({ change: each({ rE: 1 }) })).toEqual([]);
    expect(idle({ health: { [HATCHERY]: 5, [LOCKER]: 5, [ACADEMY]: 5, [LAB]: 5 } })).toEqual([]);
  });

  it("still counts a building that is only waiting for putty, but not one no silo can pay for", () => {
    expect(idle({ putty: 0 })).toEqual([HATCHERY, LOCKER, ACADEMY, LAB]);
    expect(idle({ putty: 0, cap: 10 })).toEqual([HATCHERY]);
  });
});

describe("the hatchery", () => {
  const holding = (stage: number, left: number, queue: unknown[] = []) => ({
    h: [["C1", left, queue, 1]],
    hid: [HATCHERY],
    hstage: [stage],
  });

  it("is not idle while it hatches", () => {
    expect(idle({ monsters: holding(1, 60) })).not.toContain(HATCHERY);
  });

  it("is not idle while it holds a finished monster that has no room", () => {
    expect(idle({ monsters: { ...holding(2, 0), housed: { C1: 9_999 } } })).not.toContain(HATCHERY);
  });

  it("shows nothing when it is empty and housing is full, or there is no housing", () => {
    expect(idle({ monsters: { housed: { C1: 9_999 } } })).not.toContain(HATCHERY);
    expect(idle({ change: { [HOUSING]: null } })).not.toContain(HATCHERY);
  });

  it("follows the Control Centre's queue once there is one", () => {
    expect(idle({ hcc: true })).toContain(HATCHERY);
    expect(idle({ hcc: true, monsters: { hcc: [["C1", 3, 1]] } })).not.toContain(HATCHERY);
    expect(idle({ hcc: true, health: { [HCC]: 1 } })).not.toContain(HATCHERY);
  });

  it("needs an unlocked monster", () => {
    expect(idle({ lockerdata: {} })).toEqual([LOCKER]);
  });
});

describe("the locker, the academy and the lab", () => {
  it("are not idle while their job runs", () => {
    expect(idle({ lockerdata: { C1: { t: 2 }, C3: { t: 2 }, C2: { t: 1, s: T0 - 5, e: T0 + 600 } } })).not.toContain(
      LOCKER,
    );
    const training = { C1: { level: 1, time: T0 + 600 }, C3: { level: 2 } };
    expect(idle({ change: { [ACADEMY]: { upg: "C1" } }, academy: training })).not.toContain(ACADEMY);
    expect(idle({ change: { [LAB]: { upg: "C3", upt: T0 + 600, upl: 1 } } })).not.toContain(LAB);
  });

  it("show nothing with everything unlocked, trained and researched", () => {
    const ids = listedMonstersOf("surface").map((one) => one.id);
    const lockerdata = Object.fromEntries(ids.map((id) => [id, { t: 2 }]));
    const academy = Object.fromEntries(ids.map((id) => [id, { level: 6, powerup: 3 }]));
    expect(idle({ lockerdata, academy })).toEqual([HATCHERY]);
  });

  it("show nothing when their level is too low for what is left", () => {
    // Everything left to train is past a level 2 academy, and every next rank past the monsters' levels.
    expect(idle({ academy: { C1: { level: 3 }, C3: { level: 3, powerup: 2 } } })).not.toContain(ACADEMY);
    expect(idle({ academy: { C1: { level: 1 }, C3: { level: 1 } } })).not.toContain(LAB);
  });
});
