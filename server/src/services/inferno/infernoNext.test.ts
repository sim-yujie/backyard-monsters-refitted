import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { infernoConfig } from "../../config/InfernoConfig.js";
import { BaseType } from "../../enums/Base.js";
import { getFlags } from "../../game-data/flags.js";
import {
  fortifyStepsOf,
  INFERNO_COSTS,
  maxLevel,
  propsFor,
} from "../../game-data/buildingCosts.js";
import { housedGarrisons } from "../../game-rules/combat/index.js";
import { ClientSafeError } from "../../middleware/clientSafeError.js";
import type { BuildingDataMap } from "../../types/BuildingData.js";
import { deriveHousingCapacity } from "../monsters/transferRules.js";
import { buildGates } from "../yard/build.js";
import { planFortify, type FortifySave } from "../yard/fortify.js";
import { planInstantUpgrade } from "../yard/instantUpgrade.js";
import { catchUpYard } from "../yard/catchUp.js";
import { planUpgradeAction, type UpgradeActionSave } from "../yard/upgrade.js";
import { planWallUpgrade } from "../yardplanner/wallUpgrade.js";
import { COMPOUND_GRANT_KEY } from "./compoundGrant.js";
import { requireInfernoNext } from "./infernoGate.js";
import { infernoTribeFlingCapacity } from "./infernoTribes.js";
import { startPitAttack } from "../../controllers/inferno/pitAttack.js";

/**
 * The Inferno's next part behind `INFERNO_NEXT` (beta 12 ships it off; owner,
 * 18 Dec 2026, desk inferno-hide1: go=yes, compound=keep, hcc=ship). The
 * test preload turns it on for every other test; here it is OFF unless a test
 * says otherwise, and every refusal is the SERVER's, not only the page's.
 */

const NOW = 1_800_000_000;
const HALL = 14;
const BLOCK = 17;
const COMPOUND = 128;
const SHARPSHOOTER = 21;

const RICH = {
  r1: 100_000_000,
  r2: 100_000_000,
  r3: 100_000_000,
  r4: 100_000_000,
};

let before: string | undefined;
beforeEach(() => {
  before = process.env.INFERNO_NEXT;
  process.env.INFERNO_NEXT = "off";
});
afterEach(() => {
  process.env.INFERNO_NEXT = before;
});

/** An Inferno yard with its Under Hall at `hall`, `extra` buildings beside it. */
const inferno = (
  hall: number,
  extra: BuildingDataMap = {},
): UpgradeActionSave & FortifySave =>
  ({
    type: BaseType.INFERNO,
    buildingdata: {
      "1": { id: 1, t: HALL, X: -65, Y: -65, l: hall } as never,
      ...extra,
    },
    buildinghealthdata: {},
    resources: { ...RICH },
    storedata: {},
    mushrooms: { l: [] },
  }) as never;

/** One building of `type` at `level`, id `id`. */
const one = (type: number, level: number, id = 100): BuildingDataMap => ({
  [String(id)]: { id, t: type, X: 300, Y: 300, l: level } as never,
});

/** The refusal's `reason`, or null when `fn` went through. */
const refusedWith = (fn: () => unknown): string | null => {
  try {
    fn();
    return null;
  } catch (err) {
    if (!(err instanceof ClientSafeError)) throw err;
    return String((err.data as Record<string, unknown> | undefined)?.reason);
  }
};

describe("the switch", () => {
  test("off unless INFERNO_NEXT is on or true", () => {
    expect(infernoConfig.next).toBe(false);
    process.env.INFERNO_NEXT = "true";
    expect(infernoConfig.next).toBe(true);
    process.env.INFERNO_NEXT = "on";
    expect(infernoConfig.next).toBe(true);
    delete process.env.INFERNO_NEXT;
    expect(infernoConfig.next).toBe(false);
  });

  test("every load's flags carry it: infernoNext 0 off, 1 on", () => {
    expect(getFlags().infernoNext).toBe(0);
    process.env.INFERNO_NEXT = "on";
    expect(getFlags().infernoNext).toBe(1);
  });

  test("the pit's routes are refused with 403 infernoNextOff", () => {
    expect(refusedWith(() => requireInfernoNext())).toBe("infernoNextOff");
    process.env.INFERNO_NEXT = "on";
    expect(refusedWith(() => requireInfernoNext())).toBeNull();
  });

  test("a pit floor's attack is refused before anything is read", async () => {
    let read = false;
    const em = new Proxy(
      {},
      {
        get: () => {
          read = true;
          return () => Promise.resolve();
        },
      },
    );
    const caught = await startPitAttack(
      em as never,
      {} as never,
      "401",
      NOW,
    ).catch((err: unknown) => err);
    expect(caught).toBeInstanceOf(ClientSafeError);
    expect(
      ((caught as ClientSafeError).data as Record<string, unknown>).reason,
    ).toBe("infernoNextOff");
    expect(read).toBe(false);
  });
});

describe("off: the yard stops at Under Hall 6 and Block 3", () => {
  test("the Inferno table tops out at Under Hall 6 and Block 3; on, at 10 and 5", () => {
    expect(maxLevel(HALL, "inferno")).toBe(6);
    expect(maxLevel(BLOCK, "inferno")).toBe(3);
    expect(propsFor("inferno")[HALL]?.costs).toEqual(
      INFERNO_COSTS[HALL]!.costs.slice(0, 6),
    );
    // Nothing else is cut, and the surface keeps its own.
    expect(maxLevel(COMPOUND, "inferno")).toBe(
      INFERNO_COSTS[COMPOUND]!.costs.length,
    );
    expect(maxLevel(HALL, "main")).toBe(10);
    process.env.INFERNO_NEXT = "on";
    expect(maxLevel(HALL, "inferno")).toBe(10);
    expect(maxLevel(BLOCK, "inferno")).toBe(5);
  });

  test("an Under Hall 6 upgrade to 7 is refused at its highest level; on, it starts", () => {
    expect(refusedWith(() => planUpgradeAction(inferno(6), 1, NOW))).toBe(
      "maxLevel",
    );
    process.env.INFERNO_NEXT = "on";
    expect(planUpgradeAction(inferno(6), 1, NOW).report.to).toBe(7);
  });

  test("Shiny cannot buy Under Hall 7 either", () => {
    expect(
      refusedWith(() => planInstantUpgrade(inferno(6) as never, 1, NOW)),
    ).toBe("maxLevel");
  });

  test("an Under Hall 7 yard (the switch turned off later) still cannot climb", () => {
    expect(refusedWith(() => planUpgradeAction(inferno(7), 1, NOW))).toBe(
      "maxLevel",
    );
  });

  test("a level 3 Block goes no further, alone or in the planner's batch, at any Under Hall", () => {
    expect(
      refusedWith(() =>
        planUpgradeAction(inferno(10, one(BLOCK, 3)), 100, NOW),
      ),
    ).toBe("maxLevel");
    expect(
      refusedWith(() =>
        planWallUpgrade(inferno(10, one(BLOCK, 3)) as never, [100], 4),
      ),
    ).not.toBeNull();
    // Levels 1-3 still climb.
    expect(
      planUpgradeAction(inferno(2, one(BLOCK, 2)), 100, NOW).report.to,
    ).toBe(3);
  });
});

describe("off: the second Compound is open from Under Hall 4 (owner, 30 Dec 2026)", () => {
  const compounds = (count: number, level: number): BuildingDataMap =>
    Object.fromEntries(
      Array.from({ length: count }, (_, at) => [
        String(100 + at),
        { id: 100 + at, t: COMPOUND, X: 200 + 200 * at, Y: 0, l: level } as never,
      ]),
    );
  const limitAt = (hall: number, have: number): unknown => {
    try {
      buildGates(inferno(hall, compounds(have, 1)) as never, { type: COMPOUND, x: 0, y: 0 });
      return null;
    } catch (err) {
      return ((err as ClientSafeError).data as Record<string, unknown>).limit;
    }
  };

  test("one at Under Hall 3, two at 4 to 6, and no word of Under Hall 7", () => {
    expect(limitAt(3, 1)).toEqual({ have: 1, allowed: 1, next: 4 });
    for (const hall of [4, 5, 6]) {
      expect(limitAt(hall, 1)).toBeNull();
      expect(limitAt(hall, 2)).toEqual({ have: 2, allowed: 2, next: null });
    }
    process.env.INFERNO_NEXT = "on";
    expect(limitAt(6, 2)).toEqual({ have: 2, allowed: 2, next: 7 });
  });

  test("two level 4 Compounds house and fling 1,560, and share the housed monsters out as defenders", () => {
    const buildingData = compounds(2, 4);
    expect(deriveHousingCapacity({ buildingData, inferno: true })).toBe(1560);
    expect(infernoTribeFlingCapacity(buildingData)).toBe(1560);
    const dealt = housedGarrisons(buildingData as never, { IC1: 21 });
    expect(Object.keys(dealt)).toEqual(["100", "101"]);
    expect((dealt[100]?.IC1 ?? 0) + (dealt[101]?.IC1 ?? 0)).toBe(21);
  });
});

describe("off: no Brimstone runes", () => {
  test("the Inferno has no fortify ladder; the surface keeps Fortify", () => {
    for (const type of [HALL, 6, SHARPSHOOTER, 129, 130, 132])
      expect(fortifyStepsOf(type, "inferno")).toEqual([]);
    expect(fortifyStepsOf(HALL, "main").length).toBeGreaterThan(0);
    process.env.INFERNO_NEXT = "on";
    expect(fortifyStepsOf(SHARPSHOOTER, "inferno").length).toBe(4);
  });

  test("a rune on a Sharpshooter is refused, even at Under Hall 10", () => {
    const yard = inferno(10, one(SHARPSHOOTER, 7));
    expect(refusedWith(() => planFortify(yard, 100, NOW))).toBe(
      "notFortifiable",
    );
    process.env.INFERNO_NEXT = "on";
    expect(
      planFortify(inferno(10, one(SHARPSHOOTER, 7)), 100, NOW).report.to,
    ).toBe(1);
  });
});

describe("off: the Compound keeps 1,820 at level 6 (owner: compound=keep)", () => {
  test("a level 6 Compound houses 1,820, and 2,275 with Housing Expansion; on, 1,500", () => {
    const buildingData = one(COMPOUND, 6);
    expect(deriveHousingCapacity({ buildingData, inferno: true })).toBe(1820);
    expect(
      deriveHousingCapacity({
        buildingData,
        inferno: true,
        housingExpansionActive: true,
      }),
    ).toBe(2275);
    expect(
      deriveHousingCapacity({ buildingData: one(COMPOUND, 5), inferno: true }),
    ).toBe(1140);
    process.env.INFERNO_NEXT = "on";
    expect(deriveHousingCapacity({ buildingData, inferno: true })).toBe(1500);
  });

  test("one fling carries a level 6 Compound's 1,820, Housing Expansion or not (as in beta 11)", () => {
    expect(infernoTribeFlingCapacity(one(COMPOUND, 6))).toBe(1820);
    const storedata = { EXHI: { q: 1, s: NOW - 60, e: NOW + 60 } };
    expect(infernoTribeFlingCapacity(one(COMPOUND, 6), storedata, NOW)).toBe(1820);
    process.env.INFERNO_NEXT = "on";
    expect(infernoTribeFlingCapacity(one(COMPOUND, 6))).toBe(1500);
  });

  test("the catch-up grants no Housing Expansion and leaves no CPD6 mark, so the grant waits for the switch", () => {
    const save = {
      type: BaseType.INFERNO,
      savetime: NOW - 3600,
      buildingdata: {
        "1": { id: 1, t: HALL, X: -65, Y: -65, l: 6 },
        ...one(COMPOUND, 6),
      },
      buildinghealthdata: {},
      storedata: {} as Record<string, unknown>,
      monsters: { saved: NOW - 3600, housed: { IC1: 120 } },
      academy: {},
    };
    catchUpYard(save as never, NOW);
    expect(save.storedata[COMPOUND_GRANT_KEY]).toBeUndefined();
    expect(save.storedata.EXHI).toBeUndefined();
    // 1,800 space in a 1,820 Compound: all kept.
    expect(save.monsters.housed).toEqual({ IC1: 120 });

    // Turned on later, the same yard gets its grant on the next catch-up.
    process.env.INFERNO_NEXT = "on";
    catchUpYard(save as never, NOW + 60);
    expect(save.storedata[COMPOUND_GRANT_KEY]).toEqual({ at: NOW + 60, q: 1 });
  });
});
