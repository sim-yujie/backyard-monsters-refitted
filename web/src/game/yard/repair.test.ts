import { describe, expect, it } from "vitest";
import type { BaseLoadResponse, BuildingData } from "@/api/types";
import { maxHp, toCombatYard } from "@/game/combat/rules";
import { timeCost } from "./buildingCosts";
import {
  canFinishFree,
  damageOf,
  damagedAt,
  repairAt,
  repairNowPrice,
  repairOffer,
  repairRate,
  unrepairedCount,
} from "./repair";
import { REPAIR_TIMES, repairTimeOf } from "./repairTimeData";

/** Repairs on the client: the server's rate, reading, and Repair now price. */

const T0 = 1_800_000_000;

const building = (id: number, t: number, extra: Partial<BuildingData> = {}): BuildingData => ({
  X: 0,
  Y: 0,
  id,
  t,
  ...extra,
});

const saveOf = (
  buildings: BuildingData[],
  health: Record<string, number> = {},
): Pick<BaseLoadResponse, "buildingdata" | "buildinghealthdata" | "savetime" | "currenttime"> => ({
  savetime: T0,
  currenttime: T0,
  buildingdata: Object.fromEntries(buildings.map((one) => [String(one.id), one])),
  buildinghealthdata: health,
});

describe("repairTimeData", () => {
  it("carries the props table's ladders, level 0 reading the first step", () => {
    expect(REPAIR_TIMES[14]?.[9]).toBe(345_600);
    expect(repairTimeOf(1, 1)).toBe(30);
    expect(repairTimeOf(1, 0)).toBe(30);
    expect(repairTimeOf(1, 99)).toBe(15_360);
    expect(repairTimeOf(9_999, 1)).toBe(3_600);
  });
});

describe("repairRate", () => {
  it("is ceil(max / min(3600, repairTime))", () => {
    expect(repairRate(1, 1, 500)).toBe(17);
    const hall = maxHp(14, 10);
    expect(repairRate(14, 10, hall)).toBe(Math.ceil(hall / 3_600));
  });
});

describe("damageOf", () => {
  it("reads buildinghealthdata first, then hp, against the combat table's maximum", () => {
    const save = saveOf([], { "1": 200 });
    expect(damageOf(building(1, 1, { hp: 300 }), save, "main")).toMatchObject({
      id: 1,
      health: 200,
      max: 500,
      rate: 17,
      repairing: false,
    });
    expect(damageOf(building(1, 1, { hp: 300 }), saveOf([]), "main")?.health).toBe(300);
  });

  it("is null at full health", () => {
    expect(damageOf(building(1, 1), saveOf([]), "main")).toBeNull();
    expect(damageOf(building(1, 1, { hp: 500 }), saveOf([]), "main")).toBeNull();
  });
});

describe("damageOf reads the level the battle reads (bug #79)", () => {
  // A Starter Kit building attacked while still under its build: the battle
  // counts it at its kit level, so repair must too, or Repair never shows.
  const shapes: [string, Partial<BuildingData>][] = [
    ["kit building under its build", { l: 5, prefab: 5, cB: 9000, cL: 9000 } as Partial<BuildingData>],
    ["plain build", { cB: 600, cL: 600 } as Partial<BuildingData>],
    ["upgrade", { l: 3, cU: 600 }],
    ["idle", { l: 4 }],
    ["idle, level 1 left out", {}],
  ];
  for (const kind of ["outpost", "main"] as const) {
    for (const [name, extra] of shapes) {
      it(`${kind}: ${name}`, () => {
        const one = building(2, 21, extra);
        const combat = toCombatYard({ kind, buildingdata: { "2": one } as never }).buildings[0]!;
        expect(damageOf(one, saveOf([], { "2": 1 }), kind)?.max).toBe(combat.maxHp);
      });
    }
  }

  it("offers Repair on a kit building hit to above level 1's full health", () => {
    const kitMax = maxHp(21, 5, "outpost");
    const health = Math.floor((maxHp(21, 1, "outpost") + kitMax) / 2);
    const one = building(2, 21, { l: 5, prefab: 5, cB: 9000, cL: 9000 } as Partial<BuildingData>);
    const save = { ...saveOf([one], { "2": health }), type: "outpost" };
    expect(damagedAt(save, T0).map((damage) => [damage.id, damage.max])).toEqual([[2, kitMax]]);
    expect(repairOffer(2, save, 0, T0)).not.toBeNull();
  });
});

describe("repairAt", () => {
  it("heals a running repair from savetime and says when it ends", () => {
    const save = saveOf([]);
    const damage = damageOf(building(1, 1, { hp: 100, rE: 1 }), save, "main")!;
    expect(repairAt(damage, save, T0 + 10)).toMatchObject({
      now: 270,
      secondsLeft: 14,
      endsAt: T0 + 24,
    });
  });

  it("leaves a damaged building that is not repairing where it is", () => {
    const save = saveOf([]);
    const damage = damageOf(building(1, 1, { hp: 100 }), save, "main")!;
    expect(repairAt(damage, save, T0 + 1_000)).toMatchObject({ now: 100, secondsLeft: 24, endsAt: null });
  });
});

describe("damagedAt and unrepairedCount", () => {
  const save = saveOf([
    building(1, 1, { hp: 100 }),
    building(2, 1, { hp: 100, rE: 1 }),
    building(3, 1),
  ]);

  it("lists what is still damaged at the moment, in id order", () => {
    expect(damagedAt(save, T0).map((one) => one.id)).toEqual([1, 2]);
    // The running repair is done after 24 s.
    expect(damagedAt(save, T0 + 30).map((one) => one.id)).toEqual([1]);
  });

  it("counts only the buildings nobody is repairing", () => {
    expect(unrepairedCount(save, T0)).toBe(1);
  });
});

describe("repairNowPrice", () => {
  it("is timeCost over the repairs above five minutes plus 10 each, as the server prices FIX", () => {
    const hall = maxHp(14, 10);
    const save = saveOf([building(0, 14, { l: 10, hp: 0 }), building(1, 1, { hp: 100 })]);
    const damaged = damagedAt(save, T0);
    const hallSeconds = Math.trunc(hall / Math.ceil(hall / 3_600));
    expect(repairNowPrice(damaged)).toBe(timeCost(hallSeconds) + 10);
  });

  it("is free when every repair is five minutes or less", () => {
    expect(repairNowPrice(damagedAt(saveOf([building(1, 1, { hp: 100 })]), T0))).toBe(0);
  });
});

describe("canFinishFree (#279)", () => {
  it("is a running repair with five minutes or less left", () => {
    // A snapper at 100 / 500 heals 17 a second: 24 s to go.
    const running = damagedAt(saveOf([building(1, 1, { hp: 100, rE: 1 })]), T0)[0]!;
    expect(running.secondsLeft).toBe(24);
    expect(canFinishFree(running)).toBe(true);
    expect(canFinishFree({ ...running, secondsLeft: 300 })).toBe(true);
    expect(canFinishFree({ ...running, secondsLeft: 301 })).toBe(false);
    expect(canFinishFree({ ...running, repairing: false })).toBe(false);
  });

  it("is on the panel's offer", () => {
    const save = saveOf([building(0, 14, { l: 10, hp: 0, rE: 1 }), building(1, 1, { hp: 100, rE: 1 })]);
    expect(repairOffer(1, save, 0, T0)!.finishFree).toBe(true);
    expect(repairOffer(0, save, 0, T0)!.finishFree).toBe(false);
  });
});

describe("repairOffer", () => {
  it("prices Repair now over the whole yard and blocks it without the Shiny", () => {
    const save = saveOf([building(0, 14, { l: 10, hp: 0 }), building(1, 1, { hp: 100 })]);
    const offer = repairOffer(1, save, 0, T0)!;
    expect(offer.nowCount).toBe(2);
    expect(offer.nowPrice).toBeGreaterThan(0);
    expect(offer.nowBlocked).toBe("credits");
    expect(repairOffer(1, save, 10_000, T0)!.nowBlocked).toBeNull();
    expect(repairOffer(7, save, 0, T0)).toBeNull();
  });
});

/**
 * The yard's own health and repair tables (bug reports 75/76, 29 Nov 2026): an
 * outpost core at 0 / 200,000 said "Repair first." with no Repair button,
 * because the client read the main yard's ladder, which has no core. The
 * server reads the yard's kind off the save's `type` (`yardKindOf`), and so
 * does the client now. The server's `repair.test.ts` ("the yard's own tables
 * (web parity)") holds it to the same figures.
 */
describe("repairs read the yard's own tables", () => {
  const CORE = 112;
  /** The live save's shape: a level 1 core at `X: 0, Y: -50`, id 503. */
  const LIVE = 1_795_922_901;
  const coreSave = (
    health: number,
    extra: Partial<BuildingData> = {},
    /** The save's `type`; null leaves it out. */
    type: string | null = "outpost",
  ): Pick<BaseLoadResponse, "buildingdata" | "buildinghealthdata" | "savetime" | "currenttime" | "type"> => ({
    ...(type === null ? {} : { type }),
    buildingdata: { "503": { X: 0, Y: -50, l: 1, t: CORE, id: 503, ...extra } },
    buildinghealthdata: { "503": health },
    savetime: LIVE,
    currenttime: LIVE,
  });
  const yardOf = (
    type: string,
    buildings: BuildingData[],
    health: Record<string, number>,
  ): Pick<BaseLoadResponse, "buildingdata" | "buildinghealthdata" | "savetime" | "currenttime" | "type"> => ({
    ...saveOf(buildings, health),
    type,
  });

  it("offers Repair for an outpost core at 0 / 200,000, healing it within the hour", () => {
    const offer = repairOffer(503, coreSave(0), 930, LIVE);
    expect(offer).not.toBeNull();
    expect(offer!.damage).toMatchObject({
      id: 503,
      type: CORE,
      health: 0,
      max: 200_000,
      // No repairTime for the core: the hour cap, ceil(200,000 / 3,600).
      rate: 56,
      repairing: false,
      now: 0,
      secondsLeft: 3_572,
      endsAt: null,
    });
    expect(offer!.damage.secondsLeft).toBeLessThanOrEqual(3_600);
    expect(offer!.nowCount).toBe(1);
    expect(unrepairedCount(coreSave(0), LIVE)).toBe(1);
  });

  it("reads the main ladder, with no core in it, when the save says nothing of its kind", () => {
    // The shape the bug was proved on: no `type`, so the core has no maximum.
    expect(repairOffer(503, coreSave(0, {}, null), 930, LIVE)).toBeNull();
  });

  it("carries a running core repair to now and ends it within the hour", () => {
    const save = coreSave(0, { rE: 1 });
    const [core] = damagedAt(save, LIVE + 1_000);
    expect(core).toMatchObject({ now: 56_000, secondsLeft: 2_572, endsAt: LIVE + 3_572 });
    expect(damagedAt(save, LIVE + 3_572)).toEqual([]);
  });

  it("a partly damaged core: offered, and free to finish once its last five minutes are running", () => {
    expect(repairOffer(503, coreSave(184_428), 0, LIVE)!.damage).toMatchObject({
      health: 184_428,
      max: 200_000,
      secondsLeft: 279,
    });
    expect(repairOffer(503, coreSave(184_428, { rE: 1 }), 0, LIVE)!.finishFree).toBe(true);
  });

  it("an outpost tower heals to the outpost ladder: full there is not damaged, and between the ladders it is", () => {
    // Type 118 at level 6: 13,200 on an outpost, 90,000 on the main yard.
    const tower = building(1, 118, { l: 6 });
    expect(damageOf(tower, { buildinghealthdata: { "1": 13_200 } }, "outpost")).toBeNull();
    expect(damagedAt(yardOf("outpost", [tower], { "1": 50_000 }), T0)).toEqual([]);
    expect(damagedAt(yardOf("main", [tower], { "1": 50_000 }), T0)).toMatchObject([
      { id: 1, max: 90_000 },
    ]);
    expect(damagedAt(yardOf("outpost", [tower], { "1": 10_000 }), T0)).toMatchObject([
      { id: 1, health: 10_000, max: 13_200, rate: 4 },
    ]);
  });

  it("an outpost tower whose outpost ladder is the higher one is damaged where the main yard's is full", () => {
    // Type 22 at level 4: 130,000 on an outpost, 75,000 on the main yard.
    const tower = building(1, 22, { l: 4 });
    expect(damagedAt(yardOf("outpost", [tower], { "1": 100_000 }), T0)).toMatchObject([
      { id: 1, health: 100_000, max: 130_000, rate: 136 },
    ]);
    expect(damagedAt(yardOf("main", [tower], { "1": 100_000 }), T0)).toEqual([]);
  });

  it("the Inferno yard reads its own ladder and its own repair times", () => {
    // Type 129 at level 6: 48,000 in the Inferno, 34,000 on the main yard.
    const tower = building(1, 129, { l: 6 });
    expect(damagedAt(yardOf("inferno", [tower], { "1": 40_000 }), T0)).toMatchObject([
      { id: 1, max: 48_000 },
    ]);
    expect(damagedAt(yardOf("main", [tower], { "1": 40_000 }), T0)).toEqual([]);

    // Type 133 at level 1: 100 health and a repairTime of 1 s in the Inferno,
    // 10,000 and the hour on the main yard.
    expect(repairRate(133, 1, 100, "inferno")).toBe(100);
    expect(repairRate(133, 1, 100)).toBe(1);
    expect(damagedAt(yardOf("inferno", [building(2, 133, { l: 1 })], { "2": 50 }), T0)).toMatchObject([
      { id: 2, health: 50, max: 100, rate: 100, secondsLeft: 1 },
    ]);
  });

  it("the main yard is as it was", () => {
    const tower = building(1, 118, { l: 6 });
    expect(damagedAt(yardOf("main", [tower], { "1": 50_000 }), T0)).toMatchObject([
      { id: 1, health: 50_000, max: 90_000, rate: 25 },
    ]);
    expect(damagedAt(saveOf([tower], { "1": 50_000 }), T0)).toMatchObject([{ max: 90_000, rate: 25 }]);
  });
});
