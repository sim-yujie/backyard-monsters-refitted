import { describe, expect, test } from "bun:test";
import { BaseType } from "../../enums/Base.js";
import { INFERNO_BUILDABLE_TYPES, INFERNO_COSTS, INFERNO_TRAITS, maxLevel, siloCapacity } from "../../game-data/buildingCosts.js";
import { ClientSafeError } from "../../middleware/clientSafeError.js";
import type { BuildingDataMap } from "../../types/BuildingData.js";
import { storageCap } from "../base/economy/resourceBudget.js";
import { deriveHousingCapacity } from "../monsters/transferRules.js";
import { buildGates, type BuildSave } from "../yard/build.js";
import { catchUpYard } from "../yard/catchUp.js";
import { planUpgradeAction, type UpgradeActionSave } from "../yard/upgrade.js";
import {
  COMPOUND_GRANT_KEY,
  COMPOUND_GRANT_SECONDS,
  grantCompoundExpansion,
  hasLevelSixCompound,
} from "./compoundGrant.js";
import { infernoTribeFlingCapacity } from "./infernoTribes.js";

/**
 * The bigger Inferno yard (beta 12, owner 5 Dec 2026, desk inferno-numbers):
 * Under Hall 7-10, up to three Compounds at 1,500 each and a fling of all of
 * them, a 6th and 7th Resource Pod, 260-320 Blocks with levels 4 and 5, and
 * the one-time 14-day Housing Expansion for a level 6 Compound holder.
 *
 * Every number is written out by hand from the owner's desk answers and the
 * draft (`review-desk/drafts/inferno-numbers.md`), not read from the table.
 */

const NOW = 1_800_000_000;
const DAY = 86_400;

const HALL = 14;
const POD = 6;
const BLOCK = 17;
const COMPOUND = 128;

const RICH = { r1: 100_000_000, r2: 100_000_000, r3: 100_000_000, r4: 100_000_000 };

/** An Inferno yard with its Under Hall at `hall`, `extra` buildings beside it. */
const inferno = (hall: number, extra: BuildingDataMap = {}): BuildSave & UpgradeActionSave =>
  ({
    type: BaseType.INFERNO,
    buildingdata: { "1": { id: 1, t: HALL, X: -65, Y: -65, l: hall } as never, ...extra },
    buildinghealthdata: {},
    resources: { ...RICH },
    storedata: {},
    mushrooms: { l: [] },
  }) as never;

/** `count` buildings of `type` at `level`, ids from `from`. */
const many = (type: number, count: number, level = 1, from = 100): BuildingDataMap =>
  Object.fromEntries(
    Array.from({ length: count }, (_, i) => [
      String(from + i),
      { id: from + i, t: type, X: 300 + i, Y: 300, l: level } as never,
    ])
  );

/** The refusal `fn` threw: `[reason, data]`, or null when it went through. */
const refusal = (fn: () => unknown): [string, Record<string, unknown>] | null => {
  try {
    fn();
    return null;
  } catch (err) {
    if (!(err instanceof ClientSafeError)) throw err;
    const data = (err.data ?? {}) as Record<string, unknown>;
    return [String(data.reason), data];
  }
};

/** Whether one more of `type` may go down with `have` already standing at Under Hall `hall`. */
const mayBuild = (type: number, hall: number, have: number): boolean | [string, unknown] => {
  const refused = refusal(() => buildGates(inferno(hall, many(type, have)), { type, x: 0, y: 0 }));
  if (refused === null) return true;
  if (refused[0] === "limit") return false;
  return [refused[0], refused[1]];
};

describe("how many of each the yard may hold, Under Hall 6 to 10", () => {
  test("Compounds: 1 at Under Hall 1-6, 2 at 7-8, 3 at 9-10", () => {
    expect(mayBuild(COMPOUND, 6, 0)).toBe(true);
    expect(mayBuild(COMPOUND, 6, 1)).toBe(false);
    expect(mayBuild(COMPOUND, 7, 1)).toBe(true);
    expect(mayBuild(COMPOUND, 8, 2)).toBe(false);
    expect(mayBuild(COMPOUND, 9, 2)).toBe(true);
    expect(mayBuild(COMPOUND, 10, 3)).toBe(false);
  });

  test("the refusal names the next Under Hall that allows one more, and none past three", () => {
    const at6 = refusal(() => buildGates(inferno(6, many(COMPOUND, 1)), { type: COMPOUND, x: 0, y: 0 }));
    expect(at6?.[1].limit).toEqual({ have: 1, allowed: 1, next: 7 });
    const at8 = refusal(() => buildGates(inferno(8, many(COMPOUND, 2)), { type: COMPOUND, x: 0, y: 0 }));
    expect(at8?.[1].limit).toEqual({ have: 2, allowed: 2, next: 9 });
    const at10 = refusal(() => buildGates(inferno(10, many(COMPOUND, 3)), { type: COMPOUND, x: 0, y: 0 }));
    expect(at10?.[1].limit).toEqual({ have: 3, allowed: 3, next: null });
  });

  test("Resource Pods: 5 at Under Hall 6, 6 at 7-8, 7 at 9-10", () => {
    expect(mayBuild(POD, 6, 5)).toBe(false);
    expect(mayBuild(POD, 7, 5)).toBe(true);
    expect(mayBuild(POD, 8, 6)).toBe(false);
    expect(mayBuild(POD, 9, 6)).toBe(true);
    expect(mayBuild(POD, 10, 7)).toBe(false);
  });

  test("Blocks: 220 at Under Hall 6, then 260 / 280 / 300 / 320", () => {
    for (const [hall, cap] of [
      [6, 220],
      [7, 260],
      [8, 280],
      [9, 300],
      [10, 320],
    ] as const) {
      expect(mayBuild(BLOCK, hall, cap - 1), `UH${hall} below ${cap}`).toBe(true);
      expect(mayBuild(BLOCK, hall, cap), `UH${hall} at ${cap}`).toBe(false);
    }
  });

  test("nothing else grows past Under Hall 6: every other buildable type holds what it held there", () => {
    for (const type of INFERNO_BUILDABLE_TYPES) {
      if ([POD, BLOCK, COMPOUND].includes(type)) continue;
      const row = INFERNO_COSTS[type]!;
      const at = (hall: number) => row.quantity[Math.min(hall, row.quantity.length - 1)] ?? 0;
      for (const hall of [7, 8, 9, 10]) expect(at(hall), `${type} at UH${hall}`).toBe(at(6));
    }
  });
});

describe("Under Hall 7-10", () => {
  test("costs 11M / 14M / 17M / 25M Bone and Coal, over 6 / 8 / 12 / 14 days", () => {
    expect(maxLevel(HALL, "inferno")).toBe(10);
    expect(INFERNO_COSTS[HALL]?.costs.slice(6)).toEqual([
      [11_000_000, 11_000_000, 0, 0, 6 * DAY, [[14, 1, 6]]],
      [14_000_000, 14_000_000, 0, 0, 8 * DAY, [[14, 1, 7]]],
      [17_000_000, 17_000_000, 0, 0, 12 * DAY, [[14, 1, 8]]],
      [25_000_000, 25_000_000, 0, 0, 14 * DAY, [[14, 1, 9]]],
    ]);
  });

  test("stands 300,000 / 400,000 / 500,000 / 600,000 at levels 7-10", () => {
    expect(INFERNO_TRAITS[HALL]?.hp.slice(6)).toEqual([300_000, 400_000, 500_000, 600_000]);
  });

  test("an Under Hall 9 upgrades to 10 for 25M each, and a 10 goes no further", () => {
    const outcome = planUpgradeAction(inferno(9), 1, NOW);
    expect(outcome.report.to).toBe(10);
    expect(outcome.report.seconds).toBe(14 * DAY);
    expect(outcome.debit).toEqual({ r1: 25_000_000, r2: 25_000_000, r3: 0, r4: 0 });
    expect(refusal(() => planUpgradeAction(inferno(10), 1, NOW))).not.toBeNull();
  });

  test("seven level 10 Resource Pods hold the 25M; five or six do not", () => {
    const cap = (pods: number) =>
      storageCap({ type: BaseType.INFERNO, buildingdata: inferno(10, many(POD, pods, 10)).buildingdata });
    expect(siloCapacity(10, "inferno")).toBe(3_840_000);
    expect(cap(5)).toBeLessThan(25_000_000);
    expect(cap(6)).toBeLessThan(25_000_000);
    expect(cap(7)).toBe(10_000 + 7 * 3_840_000);
    expect(cap(7)).toBeGreaterThanOrEqual(25_000_000);
  });
});

describe("Block levels 4 and 5", () => {
  test("cost the surface's 200k and 400k each, 5 seconds, from Under Hall 8 and 10", () => {
    expect(maxLevel(BLOCK, "inferno")).toBe(5);
    expect(INFERNO_COSTS[BLOCK]?.costs.slice(3)).toEqual([
      [200_000, 200_000, 0, 0, 5, [[14, 1, 8]]],
      [400_000, 400_000, 0, 0, 5, [[14, 1, 10]]],
    ]);
    expect(INFERNO_TRAITS[BLOCK]?.hp).toEqual([1000, 2300, 5750, 18_000, 27_000]);
  });

  test("a level 3 Block climbs to 4 at Under Hall 8, not at 7", () => {
    expect(refusal(() => planUpgradeAction(inferno(7, many(BLOCK, 1, 3)), 100, NOW))?.[0]).toBe("townHall");
    expect(planUpgradeAction(inferno(8, many(BLOCK, 1, 3)), 100, NOW).report.to).toBe(4);
  });

  test("a level 4 Block climbs to 5 at Under Hall 10, not at 9", () => {
    expect(refusal(() => planUpgradeAction(inferno(9, many(BLOCK, 1, 4)), 100, NOW))?.[0]).toBe("townHall");
    expect(planUpgradeAction(inferno(10, many(BLOCK, 1, 4)), 100, NOW).report.to).toBe(5);
  });

  test("levels 1-3 still need no Under Hall (beta 8)", () => {
    expect(planUpgradeAction(inferno(2, many(BLOCK, 1, 1)), 100, NOW).report.to).toBe(2);
    expect(planUpgradeAction(inferno(2, many(BLOCK, 1, 2)), 100, NOW).report.to).toBe(3);
  });
});

describe("the Compound's room", () => {
  test("level 6 holds 1,500; levels 1-5 as Flash", () => {
    expect(INFERNO_TRAITS[COMPOUND]?.capacity).toEqual([200, 300, 520, 780, 1140, 1500]);
  });

  test("three level 6 Compounds house 4,500, and 5,625 with Housing Expansion", () => {
    const buildingData = many(COMPOUND, 3, 6);
    expect(deriveHousingCapacity({ buildingData, inferno: true })).toBe(4500);
    expect(deriveHousingCapacity({ buildingData, inferno: true, housingExpansionActive: true })).toBe(5625);
  });
});

describe("what one fling carries: every Compound together", () => {
  test("one Compound at each level flings its room", () => {
    expect([1, 2, 3, 4, 5, 6].map((l) => infernoTribeFlingCapacity(many(COMPOUND, 1, l)))).toEqual([
      200, 300, 520, 780, 1140, 1500,
    ]);
  });

  test("three level 6 Compounds fling 4,500", () => {
    expect(infernoTribeFlingCapacity(many(COMPOUND, 3, 6))).toBe(4500);
  });

  test("Compounds of different levels add up", () => {
    expect(infernoTribeFlingCapacity({ ...many(COMPOUND, 1, 6, 100), ...many(COMPOUND, 1, 4, 200) })).toBe(2280);
  });

  test("Housing Expansion raises the fling by a quarter, to 5,625 at most", () => {
    const storedata = { EXHI: { q: 1, s: NOW - 60, e: NOW + 60 } };
    expect(infernoTribeFlingCapacity(many(COMPOUND, 3, 6), storedata, NOW)).toBe(5625);
    expect(infernoTribeFlingCapacity(many(COMPOUND, 1, 4), storedata, NOW)).toBe(975);
  });

  test("an expansion that has run out, or no clock, adds nothing", () => {
    const storedata = { EXHI: { q: 1, s: NOW - 120, e: NOW - 60 } };
    expect(infernoTribeFlingCapacity(many(COMPOUND, 3, 6), storedata, NOW)).toBe(4500);
    expect(infernoTribeFlingCapacity(many(COMPOUND, 3, 6), { EXHI: { e: NOW + 60 } })).toBe(4500);
  });

  test("a Compound still being built counts for none", () => {
    const building = { ...many(COMPOUND, 1, 6, 100), "200": { id: 200, t: COMPOUND, X: 0, Y: 0, l: 0, cB: 900 } as never };
    expect(infernoTribeFlingCapacity(building)).toBe(1500);
    expect(infernoTribeFlingCapacity({})).toBe(0);
  });
});

describe("the level 6 Compound grant: 14 days of Housing Expansion, once", () => {
  test("a level 6 holder gets EXHI for 14 days from now, and the yard is marked", () => {
    const save = { buildingdata: many(COMPOUND, 1, 6), storedata: {} };
    expect(grantCompoundExpansion(save, NOW)).toBe(true);
    expect(save.storedata).toEqual({
      EXHI: { q: 1, s: NOW, e: NOW + COMPOUND_GRANT_SECONDS },
      [COMPOUND_GRANT_KEY]: { at: NOW, q: 1 },
    });
    expect(COMPOUND_GRANT_SECONDS).toBe(14 * DAY);
  });

  test("a second run grants nothing more, even later", () => {
    const save = { buildingdata: many(COMPOUND, 1, 6), storedata: {} };
    grantCompoundExpansion(save, NOW);
    const after = structuredClone(save.storedata);
    expect(grantCompoundExpansion(save, NOW)).toBe(false);
    expect(grantCompoundExpansion(save, NOW + 30 * DAY)).toBe(false);
    expect(save.storedata).toEqual(after);
  });

  test("a yard without one is marked too, so a level 6 built later gets nothing", () => {
    const save = { buildingdata: many(COMPOUND, 1, 5), storedata: {} };
    expect(grantCompoundExpansion(save, NOW)).toBe(false);
    expect(save.storedata).toEqual({ [COMPOUND_GRANT_KEY]: { at: NOW, q: 0 } });
    save.buildingdata = many(COMPOUND, 1, 6);
    expect(grantCompoundExpansion(save, NOW + DAY)).toBe(false);
    expect((save.storedata as Record<string, unknown>).EXHI).toBeUndefined();
  });

  test("a running EXHI is lengthened by 14 days from its end", () => {
    const save = { buildingdata: many(COMPOUND, 1, 6), storedata: { EXHI: { q: 1, s: NOW - 3600, e: NOW + 3600 } } };
    grantCompoundExpansion(save, NOW);
    expect((save.storedata as Record<string, unknown>).EXHI).toEqual({
      q: 1,
      s: NOW - 3600,
      e: NOW + 3600 + COMPOUND_GRANT_SECONDS,
    });
  });

  test("an upgrade to level 6 that was paid for and still runs counts", () => {
    expect(hasLevelSixCompound({ "1": { id: 1, t: COMPOUND, X: 0, Y: 0, l: 5, cU: 3600 } as never })).toBe(true);
    expect(hasLevelSixCompound({ "1": { id: 1, t: COMPOUND, X: 0, Y: 0, l: 5 } as never })).toBe(false);
    expect(hasLevelSixCompound({ "1": { id: 1, t: COMPOUND, X: 0, Y: 0, l: 4, cU: 3600 } as never })).toBe(false);
  });

  test("on the yard's catch-up: an army of 1,800 (120 IC1 at 15 each) in one level 6 Compound is kept, not culled", () => {
    const save = {
      type: BaseType.INFERNO,
      savetime: NOW - 3600,
      buildingdata: { "1": { id: 1, t: HALL, X: -65, Y: -65, l: 6 }, ...many(COMPOUND, 1, 6) },
      buildinghealthdata: {},
      storedata: {},
      monsters: { saved: NOW - 3600, housed: { IC1: 120 } },
      academy: {},
    };
    catchUpYard(save as never, NOW);
    expect((save.storedata as Record<string, unknown>)[COMPOUND_GRANT_KEY]).toEqual({ at: NOW, q: 1 });
    expect(save.monsters.housed).toEqual({ IC1: 120 });

    // Without the grant the same army would be over the new 1,500 and thinned.
    const marked = {
      ...structuredClone(save),
      storedata: { [COMPOUND_GRANT_KEY]: { at: NOW, q: 0 } },
      monsters: { saved: NOW - 3600, housed: { IC1: 120 } },
      savetime: NOW - 3600,
    };
    catchUpYard(marked as never, NOW);
    expect((marked.monsters.housed as Record<string, number>).IC1).toBe(100);
  });
});
