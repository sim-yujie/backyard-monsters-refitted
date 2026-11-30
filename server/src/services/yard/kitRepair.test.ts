import { describe, expect, test } from "bun:test";
import { maxHp } from "../../game-rules/combat/stats.js";
import { toCombatYard, type CombatTargetKind } from "../../game-rules/combat/types.js";
import { STARTER_KITS } from "../../game-data/starterKits.js";
import { BaseType } from "../../enums/Base.js";
import type { BuildingData, BuildingDataMap, BuildingHealthData } from "../../types/BuildingData.js";
import { isCountdownPaused } from "../base/advanceBuildingTimers.js";
import { catchUpOutpost, type CatchUpSave } from "./catchUp.js";
import { yardDamage } from "./catchUpDamage.js";
import { catchUpRepairs } from "./catchUpRepairs.js";
import { damageOf, damagedBuildings, planRepair } from "./repair.js";
import { kitBuildings } from "./starterKit.js";

/**
 * Bug #79: a Starter Kit building attacked while it was still being built
 * showed "Paused until repaired" with no Repair button, for ever. The battle
 * reads it at its kit level (`l`, as Flash did) but repair read it at level 1,
 * so the damage looked like nothing to repair and the build never resumed.
 */

const T0 = 1_800_000_000;

type Save = CatchUpSave & { buildingdata: BuildingDataMap; buildinghealthdata: BuildingHealthData };

const yardOf = (
  buildings: BuildingData[],
  health: BuildingHealthData = {},
  type: string = BaseType.OUTPOST
): Save => ({
  type,
  savetime: T0,
  buildingdata: Object.fromEntries(buildings.map((one) => [String(one.id), one])),
  buildinghealthdata: health,
  storedata: {},
});

const combatMax = (building: BuildingData, kind: CombatTargetKind): number =>
  toCombatYard({ kind, buildingdata: { [String(building.id)]: building } as never }).buildings[0]!.maxHp;

describe("repair reads the level the battle reads", () => {
  const shapes: [string, BuildingData][] = [
    ["kit building under its build", { id: 2, t: 21, x: 0, y: 0, l: 5, prefab: 5, cB: 9000, cL: 9000 }],
    ["plain build", { id: 2, t: 21, x: 0, y: 0, cB: 600, cL: 600 }],
    ["upgrade", { id: 2, t: 21, x: 0, y: 0, l: 3, cU: 600 }],
    ["idle", { id: 2, t: 21, x: 0, y: 0, l: 4 }],
    ["idle, level 1 left out", { id: 2, t: 21, x: 0, y: 0 }],
  ];

  for (const kind of ["outpost", "main"] as const) {
    for (const [name, building] of shapes) {
      test(`${kind}: ${name}`, () => {
        const save = yardOf([building], { "2": 1 }, kind === "outpost" ? BaseType.OUTPOST : BaseType.MAIN);
        expect(damageOf(save, "2", building)?.max).toBe(combatMax(building, kind));
      });
    }
  }
});

describe("bug #79: an attacked kit building under its build", () => {
  // The first resources-paid kit building whose kit level is healthier than level 1.
  const kit = kitBuildings(STARTER_KITS[0]!, "resources", {});
  const [key, built] = Object.entries(kit.buildingdata).find(([, building]) => {
    const level = Number(building.l);
    return Number(building.cB) > 0 && maxHp(Number(building.t), level, "outpost") > maxHp(Number(building.t), 1, "outpost");
  })!;
  const type = Number(built.t);
  const kitLevel = Number(built.l);
  const levelOneMax = maxHp(type, 1, "outpost");
  const kitMax = maxHp(type, kitLevel, "outpost");
  // Damage that leaves it above level 1's full health: what froze it.
  const health = Math.floor((levelOneMax + kitMax) / 2);

  test("the fixture is the stuck shape", () => {
    expect(kitLevel).toBeGreaterThan(1);
    expect(health).toBeGreaterThan(levelOneMax);
    expect(health).toBeLessThan(kitMax);
  });

  for (const withHp of [false, true]) {
    test(`loading the outpost offers Repair, then the build carries on (${withHp ? "entry and hp" : "entry only"})`, () => {
      const cB = Number(built.cB);
      const stored = withHp ? { ...built, hp: health } : { ...built };
      const save = yardOf([stored], { [String(built.id)]: health });

      // Load: still paused (it is damaged), but now listed as damaged.
      catchUpOutpost(save, T0 + 60);
      expect(save.buildingdata[key]!.cB).toBe(cB);
      const damaged = damagedBuildings(save);
      expect(damaged.map((one) => one.id)).toEqual([Number(built.id)]);
      expect(damaged[0]!.max).toBe(kitMax);

      // Repair.
      const { slices } = planRepair(save, { all: true }, T0 + 60);
      save.buildingdata = slices.buildingdata;

      // An hour later: whole, and the build has run since the repair ended.
      catchUpOutpost(save, T0 + 60 + 3600);
      const after = save.buildingdata[key]!;
      expect(after.rE).toBeUndefined();
      expect(after.hp).toBeUndefined();
      expect(String(built.id) in save.buildinghealthdata).toBe(false);
      expect(Number(after.cB)).toBeGreaterThan(0);
      expect(Number(after.cB)).toBeLessThan(cB);

      // Once the build time has passed, it stands at its kit level.
      catchUpOutpost(save, T0 + 60 + 3600 + cB);
      expect(save.buildingdata[key]!.cB).toBeUndefined();
      expect(save.buildingdata[key]!.l).toBe(kitLevel);
    });
  }
});

describe("safety net: a countdown is never paused with nothing to repair", () => {
  test("a whole reading on a building not repairing is cleared, so its build runs", () => {
    const max = maxHp(21, 1, "outpost");
    const building: BuildingData = { id: 2, t: 21, x: 0, y: 0, cB: 600, cL: 600, hp: max };
    const save = yardOf([building], { "2": max });
    const before = yardDamage(save);

    catchUpRepairs(save, T0, T0 + 100);
    expect(save.buildingdata["2"]!.hp).toBeUndefined();
    expect("2" in save.buildinghealthdata).toBe(false);
    expect(yardDamage(save)).toBe(before);

    catchUpOutpost(save, T0 + 100);
    expect(save.buildingdata["2"]!.cB).toBe(500);
  });

  test("a reading above full health is cleared too", () => {
    const max = maxHp(21, 1, "outpost");
    const save = yardOf([{ id: 2, t: 21, x: 0, y: 0, cB: 600, cL: 600 }], { "2": max + 500 });
    catchUpRepairs(save, T0, T0 + 1);
    expect("2" in save.buildinghealthdata).toBe(false);
  });

  test("a damaged building keeps its reading", () => {
    const save = yardOf([{ id: 2, t: 21, x: 0, y: 0, cB: 600, cL: 600 }], { "2": 10 });
    catchUpRepairs(save, T0, T0 + 100);
    expect(save.buildinghealthdata["2"]).toBe(10);
  });

  test("after a catch-up, every paused countdown has something to repair", () => {
    const kit = kitBuildings(STARTER_KITS[0]!, "resources", {});
    const health: BuildingHealthData = {};
    // Every kit building hit to a spread of readings, some whole, some above level 1.
    for (const [index, building] of Object.values(kit.buildingdata).entries()) {
      const max = maxHp(Number(building.t), Number(building.l ?? 1), "outpost");
      if (max > 0) health[String(building.id)] = [max, max * 0.9, max * 0.3, max + 1][index % 4]!;
    }
    const save = yardOf(Object.values(kit.buildingdata), health);
    catchUpOutpost(save, T0 + 60);
    for (const [key, building] of Object.entries(save.buildingdata)) {
      const running = Number(building.cB) > 0 || Number(building.cU) > 0 || Number(building.cF) > 0;
      if (!running || !isCountdownPaused(building, save.buildinghealthdata)) continue;
      expect(Boolean(building.rE) || damageOf(save, key, building) !== null).toBe(true);
    }
  });
});
