import { describe, expect, test } from "bun:test";
import { withClock } from "../../testing/clockSwitches.js";
import { attackEndsAt } from "../base/attackWindow.js";
import { COSTS } from "../../game-data/buildingCosts.js";
import { baseValueOf } from "../base/economy/resourceBudget.js";
import { infernoStartBuildingData } from "../inferno/infernoYard.js";
import type { BuildingData, BuildingDataMap } from "../../types/BuildingData.js";
import {
  CATAPULT_TYPE,
  FLINGER_TYPE,
  derivedLevels,
  flingerClockOf,
  flingerLevelAt,
  secondsUntilFlingerLevelChanges,
  syncAttackedYardLevels,
  syncBaseValue,
  syncDerivedLevels,
  type BaseValueSave,
  type DerivedLevelsSave,
} from "./derivedLevels.js";

const building = (id: number, t: number, extra: Partial<BuildingData> = {}): BuildingData =>
  ({ id, t, X: 0, Y: 0, ...extra }) as unknown as BuildingData;

/** A small yard: Town Hall 6, Flinger 3, Catapult 2, and some noise. */
const yard = (): BuildingDataMap => ({
  "0": building(0, 14, { l: 6 }),
  "1": building(1, FLINGER_TYPE, { l: 3 }),
  "2": building(2, CATAPULT_TYPE, { l: 2 }),
  "3": building(3, 20, { l: 9 }),
  "4": building(4, 17, { l: 4 }),
});

describe("derivedLevels", () => {
  test("reads the Flinger and Catapult levels off a yard", () => {
    expect(derivedLevels(yard())).toEqual({ flinger: 3, catapult: 2 });
  });

  test("a yard with neither reads 0 for both", () => {
    const buildings = yard();
    delete buildings["1"];
    delete buildings["2"];

    expect(derivedLevels(buildings)).toEqual({ flinger: 0, catapult: 0 });
  });

  test("an empty or missing buildingdata reads 0", () => {
    expect(derivedLevels({})).toEqual({ flinger: 0, catapult: 0 });
    expect(derivedLevels(null)).toEqual({ flinger: 0, catapult: 0 });
    expect(derivedLevels(undefined)).toEqual({ flinger: 0, catapult: 0 });
  });

  test("a Flinger still under construction does not count", () => {
    const buildings = yard();
    buildings["1"] = building(1, FLINGER_TYPE, { l: 0, cB: 600 });

    expect(derivedLevels(buildings).flinger).toBe(0);
  });

  test("a Flinger mid-upgrade counts at the level it has, not the one it is going to", () => {
    const buildings = yard();
    buildings["1"] = building(1, FLINGER_TYPE, { l: 3, cU: 3600 });

    expect(derivedLevels(buildings).flinger).toBe(3);
  });

  test("a finished building with no l is level 1, as everywhere else", () => {
    const buildings = yard();
    buildings["2"] = building(2, CATAPULT_TYPE);

    expect(derivedLevels(buildings).catapult).toBe(1);
  });

  test("the highest one wins when a save somehow holds two", () => {
    const buildings = yard();
    buildings["9"] = building(9, FLINGER_TYPE, { l: 4 });

    expect(derivedLevels(buildings).flinger).toBe(4);
  });
});

describe("syncDerivedLevels", () => {
  test("a stale cache is overwritten and the change reported", () => {
    const save: DerivedLevelsSave = { buildingdata: yard(), flinger: 1, catapult: 0 };

    expect(syncDerivedLevels(save)).toBe(true);
    expect(save).toMatchObject({ flinger: 3, catapult: 2 });
  });

  test("a cache already in step is left alone and reports no change", () => {
    const save: DerivedLevelsSave = { buildingdata: yard(), flinger: 3, catapult: 2 };

    expect(syncDerivedLevels(save)).toBe(false);
    expect(save).toMatchObject({ flinger: 3, catapult: 2 });
  });

  test("losing the Flinger brings the cache back to 0", () => {
    const buildings = yard();
    delete buildings["1"];
    const save: DerivedLevelsSave = { buildingdata: buildings, flinger: 3, catapult: 2 };

    expect(syncDerivedLevels(save)).toBe(true);
    expect(save.flinger).toBe(0);
    expect(save.catapult).toBe(2);
  });
});

describe("syncBaseValue (#209)", () => {
  /**
   * Flash's sum over {@link yard}, written out the way `BASE.CalcBaseValue`
   * reads it (`client/scripts/BASE.as:4830-4861`): `time + r1 + r2 + r3 + r4`
   * of `costs[level - 1]` for each building.
   */
  const flashSum = (): number => {
    let total = 0;
    for (const [type, level] of [
      [14, 6],
      [FLINGER_TYPE, 3],
      [CATAPULT_TYPE, 2],
      [20, 9],
      [17, 4],
    ] as const) {
      const [r1, r2, r3, r4, time] = COSTS[type]!.costs[level - 1]!;
      total += time + r1 + r2 + r3 + r4;
    }
    return total;
  };

  const mainOf = (basevalue?: string): BaseValueSave => ({ type: "main", buildingdata: yard(), basevalue });

  test("matches Flash's formula on a sample yard: a tenth of the sum, rounded up", () => {
    const save = mainOf("0");

    expect(syncBaseValue(save)).toBe(true);
    expect(save.basevalue).toBe(String(Math.ceil(flashSum() * 0.1)));
  });

  test("a missing or unreadable value is written", () => {
    for (const basevalue of [undefined, "", "abc"]) {
      const save = mainOf(basevalue);
      syncBaseValue(save);
      expect(save.basevalue).toBe(String(Math.ceil(flashSum() * 0.1)));
    }
  });

  test("never lowered: a stored value above the yard's worth is kept, and no change reported", () => {
    const save = mainOf("99999999");

    expect(syncBaseValue(save)).toBe(false);
    expect(save.basevalue).toBe("99999999");
  });

  test("a value already in step reports no change", () => {
    const save = mainOf(String(Math.ceil(flashSum() * 0.1)));

    expect(syncBaseValue(save)).toBe(false);
  });

  test("a building under construction counts nothing; a finished one with level 0 counts as 1", () => {
    const save: BaseValueSave = {
      type: "main",
      buildingdata: {
        "1": building(1, 20, { l: 0, cB: 600 }),
        "2": building(2, 17, { l: 0 }),
      },
      basevalue: "0",
    };
    const [r1, r2, r3, r4, time] = COSTS[17]!.costs[0]!;

    syncBaseValue(save);

    expect(save.basevalue).toBe(String(Math.ceil(0.1 * (time + r1 + r2 + r3 + r4))));
  });

  test("main and Inferno yards only: an outpost or a wild monster yard is left alone", () => {
    for (const type of ["outpost", "tribe", undefined]) {
      const save: BaseValueSave = { type, buildingdata: yard(), basevalue: "0" };

      expect(syncBaseValue(save)).toBe(false);
      expect(save.basevalue).toBe("0");
    }
  });
});

describe("syncBaseValue on the Inferno yard (beta 10)", () => {
  const infernoYard = (): BuildingDataMap =>
    ({
      ...infernoStartBuildingData(),
      // A Housing Bunker is priced only in the Inferno table.
      "90": building(90, 128, { l: 2 }),
    }) as BuildingDataMap;

  test("the stored 0 every player had starts from what is built, at the Inferno prices", () => {
    const save: BaseValueSave = { type: "inferno", buildingdata: infernoYard(), basevalue: "0" };
    const worth = baseValueOf(save.buildingdata, "inferno");
    expect(worth).toBeGreaterThan(baseValueOf(save.buildingdata));

    expect(syncBaseValue(save)).toBe(true);
    expect(save.basevalue).toBe(String(worth));
  });

  test("never lowered: a recycled building leaves the Inferno value where it was", () => {
    const save: BaseValueSave = { type: "inferno", buildingdata: infernoYard(), basevalue: "0" };
    syncBaseValue(save);
    const peak = save.basevalue;

    const { "90": _gone, ...rest } = save.buildingdata!;
    save.buildingdata = rest as BuildingDataMap;

    expect(syncBaseValue(save)).toBe(false);
    expect(save.basevalue).toBe(peak);
  });
});

describe("flingerLevelAt", () => {
  const NOW = 1_000_000;
  const upgrading = (left: number, extra: Partial<BuildingData> = {}): BuildingDataMap => ({
    ...yard(),
    "1": building(1, FLINGER_TYPE, { l: 3, cU: left, cL: 97_200, ...extra }),
  });

  test("a running upgrade counts at the level the Flinger has", () => {
    expect(flingerLevelAt({ flinger: 3, buildingdata: upgrading(500), savetime: NOW - 100 }, NOW)).toBe(3);
  });

  test("an upgrade whose countdown ran out since the save counts at its new level", () => {
    expect(flingerLevelAt({ flinger: 3, buildingdata: upgrading(100), savetime: NOW - 100 }, NOW)).toBe(4);
  });

  test("a damaged Flinger's countdown is paused", () => {
    const save = { flinger: 3, buildingdata: upgrading(100), buildinghealthdata: { "1": 50 }, savetime: NOW - 100 };
    expect(flingerLevelAt(save, NOW)).toBe(3);
  });

  test("a Starter Kit Flinger is 0 while it builds and its kit level once done", () => {
    const kit = (left: number): BuildingDataMap => ({
      "1": building(1, FLINGER_TYPE, { l: 4, prefab: 4, cB: left, cL: 141_300 }),
    });
    expect(flingerLevelAt({ flinger: 0, buildingdata: kit(500), savetime: NOW - 100 }, NOW)).toBe(0);
    expect(flingerLevelAt({ flinger: 0, buildingdata: kit(100), savetime: NOW - 100 }, NOW)).toBe(4);
  });

  test("by the clock, a yard under attack keeps the reach it had at the start until the attack is over", () =>
    withClock(["map"], () => {
      const start = NOW - 60;
      const attacks = [{ starttime: start, asof: start }];
      const over = attackEndsAt(attacks[0]!);
      const save = { flinger: 3, buildingdata: upgrading(30), savetime: start, attackid: 5, attacks };
      expect(flingerLevelAt(save, NOW)).toBe(3);
      expect(flingerLevelAt(save, over)).toBe(4);
      expect(secondsUntilFlingerLevelChanges(save, NOW, 3, 86_400)).toBe(over - NOW);
      expect(secondsUntilFlingerLevelChanges(save, NOW, 3, 60)).toBeUndefined();
      // One that ends after the attack: at its own second.
      const later = { ...save, buildingdata: upgrading(4_000) };
      expect(secondsUntilFlingerLevelChanges(later, NOW, 3, 86_400)).toBe(start + 4_000 - NOW);
      expect(flingerLevelAt({ ...save, attackid: 0 }, NOW)).toBe(4);
    }));

  test("a row loaded without its buildings falls back to the stored column", () => {
    expect(flingerLevelAt({ flinger: 2 }, NOW)).toBe(2);
    expect(flingerLevelAt({}, NOW)).toBeUndefined();
  });
});

describe("syncAttackedYardLevels", () => {
  test("re-derives a player yard's levels", () => {
    const save = { type: "outpost", flinger: 1, catapult: 0, buildingdata: yard() };
    expect(syncAttackedYardLevels(save)).toBe(true);
    expect(save).toMatchObject({ flinger: 3, catapult: 2 });
  });

  test("leaves a wild camp's columns as they are", () => {
    const save = { type: "tribe", flinger: 1, catapult: 0, buildingdata: yard() };
    expect(syncAttackedYardLevels(save)).toBe(false);
    expect(save).toMatchObject({ flinger: 1, catapult: 0 });
  });
});

describe("flingerClockOf (map-lag fix)", () => {
  const NOW = 1_000_000;
  const flinger = (extra: Partial<BuildingData> = {}): BuildingDataMap => ({
    ...yard(),
    "1": building(1, FLINGER_TYPE, { l: 3, ...extra }),
  });

  test("no countdown: the level, and no finish", () => {
    expect(flingerClockOf({ flinger: 3, buildingdata: flinger(), savetime: NOW - 100 }, NOW)).toEqual({ level: 3, changeAt: undefined });
  });

  test("a running upgrade finishes when its countdown, played from the save, runs out", () => {
    const save = { flinger: 3, buildingdata: flinger({ cU: 500, cL: 97_200 }), savetime: NOW - 100 };
    expect(flingerClockOf(save, NOW)).toEqual({ level: 3, changeAt: NOW + 400 });
    // The same yard caught up to now reads the same finish.
    const caughtUp = { flinger: 3, buildingdata: flinger({ cU: 400, cL: 97_200 }), savetime: NOW };
    expect(flingerClockOf(caughtUp, NOW)).toEqual(flingerClockOf(save, NOW));
  });

  test("a speed-up moves the finish and not the level", () => {
    const before = flingerClockOf({ flinger: 3, buildingdata: flinger({ cU: 5000, cL: 97_200 }), savetime: NOW }, NOW);
    const after = flingerClockOf({ flinger: 3, buildingdata: flinger({ cU: 60, cL: 97_200 }), savetime: NOW }, NOW);
    expect(after.level).toBe(before.level);
    expect(after.changeAt).toBe(NOW + 60);
    expect(before.changeAt).toBe(NOW + 5000);
  });

  test("a damaged Flinger's paused upgrade has no finish", () => {
    const save = { flinger: 3, buildingdata: flinger({ cU: 500, cL: 97_200 }), buildinghealthdata: { "1": 50 }, savetime: NOW };
    expect(flingerClockOf(save, NOW).changeAt).toBeUndefined();
  });
});
