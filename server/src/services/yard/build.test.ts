import { describe, expect, test } from "bun:test";
import { COSTS, INFERNO_COSTS } from "../../game-data/buildingCosts.js";
import { ClientSafeError } from "../../middleware/clientSafeError.js";
import { storageCap } from "../base/economy/resourceBudget.js";
import { setRadioOn } from "../radio/state.js";
import {
  BUILDABLE_TYPES,
  buildableTypesOf,
  nextBuildingId,
  planBuild,
  planCancelBuild,
  planInstantBuild,
  placementProblem,
  type BuildSave,
} from "./build.js";

/**
 * The build menu's routes (`docs/design/yard-buildings.md` §5.3), against a
 * small hand-built yard on the smallest plot, 1000 x 800, which spans
 * `[-500, 500) x [-400, 400)`. Prices read off the cost table:
 *
 * - Cannon Tower (20) `costs[0]` = 2,000 / 1,500 / 500, 30 s, Town Hall 1;
 *   four allowed at Town Hall 3; build points floor(15 + 400) = 415.
 * - Block (17) `costs[0]` = 1,000 twigs, 5 s, Town Hall 2; build points 102.
 * - Monster Lab (116): none allowed below Town Hall 5.
 * - Monster Academy (26): Town Hall 3 and a level 2 Monster Locker.
 */

const NOW = 1_700_000_000;

const HALL = 14;
const CANNON = 20;
const BLOCK = 17;
const TRAP = 24;
const LAB = 116;
const ACADEMY = 26;
const LOCKER = 8;
const SILO = 6;
const RADIO = 113;
const QUAKE = 129;
const MAGMA = 132;
const FACTORY = 133;
const SIEGE_LAB = 134;

const RICH = { r1: 10_000_000, r2: 10_000_000, r3: 10_000_000, r4: 10_000_000 };

/** A level 3 hall in the middle, a level 1 Locker and a level 10 silo; one worker, all idle. */
const yard = (overrides: Partial<BuildSave> = {}): BuildSave => ({
  buildingdata: {
    "1": { id: 1, t: HALL, X: -65, Y: -65, l: 3 } as never,
    "2": { id: 2, t: LOCKER, X: 200, Y: 200, l: 1 } as never,
    "5": { id: 5, t: SILO, X: -400, Y: 200, l: 10 } as never,
  },
  buildinghealthdata: {},
  resources: { ...RICH },
  storedata: {},
  mushrooms: { l: [] },
  ...overrides,
});

/** The error a call threw, so a test can read its status and data. */
const refusal = (run: () => unknown): ClientSafeError => {
  try {
    run();
  } catch (err) {
    if (err instanceof ClientSafeError) return err;
    throw err;
  }
  throw new Error("expected a refusal");
};

/** `[status, data]` of what a call threw. */
const refusedWith = (run: () => unknown): [number, Record<string, unknown>] => {
  const err = refusal(run);
  return [err.status, err.data as Record<string, unknown>];
};

describe("build", () => {
  test("a tower starts: cB and cL at the table's time, charged costs[0], no l, no points yet", () => {
    const save = yard();
    const outcome = planBuild(save, { type: CANNON, x: 300, y: -300 }, NOW);

    expect(outcome.report).toEqual({
      id: 6,
      t: CANNON,
      x: 300,
      y: -300,
      seconds: 30,
      finished: false,
      cost: { r1: 2000, r2: 1500, r3: 500, r4: 0 },
      points: 0,
    });
    expect(outcome.debit).toEqual({ r1: 2000, r2: 1500, r3: 500, r4: 0 });
    expect(outcome).not.toHaveProperty("points");
    expect(outcome.slices.buildingdata["6"]).toEqual({
      id: 6,
      t: CANNON,
      X: 300,
      Y: -300,
      cB: 30,
      cL: 30,
    } as never);
    // Every other building carried over untouched; the save itself not written.
    expect(outcome.slices.buildingdata["1"]).toBe(save.buildingdata!["1"]);
    expect(save.buildingdata!["6"]).toBeUndefined();
  });

  test("Sharper Tools running: floor(time × 0.8)", () => {
    const outcome = planBuild(
      yard({ storedata: { BST: { q: 1, e: NOW + 60 } } }),
      { type: CANNON, x: 300, y: -300 },
      NOW
    );

    expect(outcome.report.seconds).toBe(24);
    expect(outcome.slices.buildingdata["6"]).toMatchObject({ cB: 24, cL: 24 });
  });

  test("a wall is written finished at level 1, holds no worker and pays its points now (D13)", () => {
    // The one worker is already busy: a wall does not need it.
    const busy = yard();
    busy.buildingdata!["2"] = { ...busy.buildingdata!["2"]!, cU: 500 };
    const outcome = planBuild(busy, { type: BLOCK, x: 0, y: 200 }, NOW);

    expect(outcome.report).toMatchObject({ id: 6, seconds: 0, finished: true, points: 102 });
    expect(outcome.points).toBe(102);
    expect(outcome.debit).toEqual({ r1: 1000, r2: 0, r3: 0, r4: 0 });
    expect(outcome.slices.buildingdata["6"]).toEqual({ id: 6, t: BLOCK, X: 0, Y: 200 } as never);
  });

  test("a trap is finished at once too", () => {
    const outcome = planBuild(yard(), { type: TRAP, x: 0, y: 200 }, NOW);

    expect(outcome.report.finished).toBe(true);
    expect(outcome.slices.buildingdata["6"]).not.toHaveProperty("cB");
  });

  test("walls sit edge to edge: touching footprints do not overlap", () => {
    const save = yard();
    save.buildingdata!["9"] = { id: 9, t: BLOCK, X: 0, Y: 200 } as never;

    const outcome = planBuild(save, { type: BLOCK, x: 20, y: 200 }, NOW);
    expect(outcome.report.id).toBe(10);
  });

  describe("refusals, in order", () => {
    test("400 notBuildable: the Radio, a Spurtz Cannon, the Town Hall, a decoration, an unknown type", () => {
      for (const type of [RADIO, 136, HALL, 28, 7, 999]) {
        const [status, data] = refusedWith(() => planBuild(yard(), { type, x: 300, y: -300 }, NOW));
        expect(status).toBe(400);
        expect(data.reason).toBe("notBuildable");
      }
    });

    test("409 townHall with no hall at all", () => {
      const save = yard({ buildingdata: {} });
      const [status, data] = refusedWith(() => planBuild(save, { type: CANNON, x: 0, y: 0 }, NOW));

      expect(status).toBe(409);
      expect(data).toMatchObject({ reason: "townHall", townHall: { have: 0, need: 1 } });
    });

    test("409 townHall when the hall allows none yet: the Lab needs level 5", () => {
      const [status, data] = refusedWith(() =>
        planBuild(yard(), { type: LAB, x: 300, y: -300 }, NOW)
      );

      expect(status).toBe(409);
      expect(data).toMatchObject({ reason: "townHall", townHall: { have: 3, need: 5 } });
    });

    test("409 limit at the hall's allowance, naming the hall that allows more", () => {
      const save = yard();
      for (const id of [10, 11, 12, 13]) {
        // One still under construction counts too.
        save.buildingdata![String(id)] = {
          id,
          t: CANNON,
          X: 400,
          Y: -400 + (id - 10) * 70,
          ...(id === 13 ? { cB: 20 } : {}),
        } as never;
      }

      const [status, data] = refusedWith(() =>
        planBuild(save, { type: CANNON, x: 300, y: 300 }, NOW)
      );
      expect(status).toBe(409);
      expect(data).toMatchObject({ reason: "limit", limit: { have: 4, allowed: 4, next: 4 } });
    });

    test("409 limit with next null at the top of the ladder", () => {
      const save = yard();
      save.buildingdata!["1"] = { id: 1, t: HALL, X: -65, Y: -65, l: 10 } as never;
      save.buildingdata!["9"] = { id: 9, t: 10, X: 300, Y: 300 } as never; // the one Yard Planner

      const [, data] = refusedWith(() => planBuild(save, { type: 10, x: -300, y: -300 }, NOW));
      expect(data).toMatchObject({ reason: "limit", limit: { have: 1, allowed: 1, next: null } });
    });

    test("409 requirements: the Academy needs a level 2 Locker", () => {
      const [status, data] = refusedWith(() =>
        planBuild(yard(), { type: ACADEMY, x: 300, y: -300 }, NOW)
      );

      expect(status).toBe(409);
      expect(data).toMatchObject({ reason: "requirements", requirements: [[LOCKER, 1, 2]] });
    });

    test("a Locker still upgrading keeps its level for the requirement; one still building does not count", () => {
      // Two workers, so the Locker's own job leaves one free.
      const save = yard({ storedata: { BEW: { q: 1 } } });
      save.buildingdata!["2"] = { id: 2, t: LOCKER, X: 200, Y: 200, cB: 60 } as never;
      const [, data] = refusedWith(() => planBuild(save, { type: ACADEMY, x: 300, y: -300 }, NOW));
      expect(data.reason).toBe("requirements");

      save.buildingdata!["2"] = { id: 2, t: LOCKER, X: 200, Y: 200, l: 2, cU: 60 } as never;
      expect(planBuild(save, { type: ACADEMY, x: 300, y: -300 }, NOW).report.t).toBe(ACADEMY);
    });

    test("409 shortfall before placement", () => {
      const save = yard({ resources: { r1: 100, r2: 100, r3: 100, r4: 0 } });
      // On top of the hall, too: the shortfall is what is reported.
      const [status, data] = refusedWith(() => planBuild(save, { type: CANNON, x: 0, y: 0 }, NOW));

      expect(status).toBe(409);
      expect(data).toMatchObject({
        reason: "shortfall",
        shortfall: { r1: 1900, r2: 1400, r3: 400, r4: 0 },
      });
    });

    test("409 placement outOfBounds: the footprint must end inside the plot", () => {
      // 500 - 70 = 430 is the last origin that fits on x.
      expect(planBuild(yard(), { type: CANNON, x: 430, y: 0 }, NOW).report.x).toBe(430);

      const [status, data] = refusedWith(() =>
        planBuild(yard(), { type: CANNON, x: 435, y: 0 }, NOW)
      );
      expect(status).toBe(409);
      expect(data).toMatchObject({ reason: "placement", placement: "outOfBounds" });
    });

    test("a bigger plot moves the edge (ENL)", () => {
      const save = yard({ storedata: { ENL: { q: 1 } } }); // 1100 x 880
      expect(planBuild(save, { type: CANNON, x: 435, y: 0 }, NOW).report.x).toBe(435);
    });

    test("409 placement overlap names the building in the way", () => {
      const [status, data] = refusedWith(() =>
        planBuild(yard(), { type: CANNON, x: 250, y: 250 }, NOW)
      );

      expect(status).toBe(409);
      expect(data).toMatchObject({ reason: "placement", placement: "overlap", with: 2 });
    });

    test("a mushroom is no placement problem (#263): the wrapper moves it", () => {
      const save = yard({ mushrooms: { l: [[1, 320, -280]] } });
      expect(placementProblem(save, { type: CANNON, x: 300, y: -300 })).toBeNull();
      expect(planBuild(save, { type: CANNON, x: 300, y: -300 }, NOW).report.x).toBe(300);
    });

    test("409 workers last, with the counts", () => {
      const save = yard();
      save.buildingdata!["2"] = { ...save.buildingdata!["2"]!, cU: 500 };

      const [status, data] = refusedWith(() =>
        planBuild(save, { type: CANNON, x: 300, y: -300 }, NOW)
      );
      expect(status).toBe(409);
      expect(data).toMatchObject({ reason: "workers", workers: { total: 1, busy: 1 } });
    });

    test("a building under construction holds a worker too", () => {
      const save = yard();
      save.buildingdata!["9"] = { id: 9, t: CANNON, X: 400, Y: -400, cB: 20 } as never;

      const [, data] = refusedWith(() => planBuild(save, { type: CANNON, x: 300, y: -300 }, NOW));
      expect(data.reason).toBe("workers");
    });
  });
});

describe("build/instant", () => {
  test("finished now: level 1, no countdown, Shiny and the build's points, no resources", () => {
    const save = yard();
    const outcome = planInstantBuild(save, { type: CANNON, x: 300, y: -300 }, NOW);

    expect(outcome.report).toEqual({ id: 6, t: CANNON, x: 300, y: -300, credits: 17, points: 415 });
    expect(outcome.shiny).toBe(17);
    expect(outcome.points).toBe(415);
    expect(outcome).not.toHaveProperty("debit");
    expect(outcome.slices.buildingdata["6"]).toEqual({ id: 6, t: CANNON, X: 300, Y: -300 } as never);
  });

  test("needs no worker and no resources", () => {
    const save = yard({ resources: { r1: 0, r2: 0, r3: 0, r4: 0 } });
    save.buildingdata!["2"] = { ...save.buildingdata!["2"]!, cU: 500 };

    expect(planInstantBuild(save, { type: CANNON, x: 300, y: -300 }, NOW).report.id).toBe(6);
  });

  test("keeps every other gate: limit, requirements, placement", () => {
    expect(
      refusedWith(() => planInstantBuild(yard(), { type: ACADEMY, x: 300, y: -300 }, NOW))[1].reason
    ).toBe("requirements");
    expect(
      refusedWith(() => planInstantBuild(yard(), { type: CANNON, x: 250, y: 250 }, NOW))[1].reason
    ).toBe("placement");
    expect(
      refusedWith(() => planInstantBuild(yard(), { type: RADIO, x: 300, y: -300 }, NOW))[1].reason
    ).toBe("notBuildable");
  });
});

describe("build/cancel", () => {
  const building = (): BuildSave => {
    const save = yard();
    save.buildingdata!["6"] = { id: 6, t: CANNON, X: 300, Y: -300, cB: 20, cL: 30 } as never;
    return save;
  };

  test("removes the building and refunds costs[0] in full", () => {
    const save = building();
    save.resources = { r1: 0, r2: 0, r3: 0, r4: 0 };
    const outcome = planCancelBuild(save, 6);

    expect(outcome.credit).toEqual({ r1: 2000, r2: 1500, r3: 500, r4: 0 });
    expect(outcome.report).toEqual({
      id: 6,
      t: CANNON,
      refund: { r1: 2000, r2: 1500, r3: 500, r4: 0 },
    });
    expect(outcome.slices.buildingdata).not.toHaveProperty("6");
    expect(outcome.slices.buildingdata["1"]).toBe(save.buildingdata!["1"]);
    expect(outcome.slices).not.toHaveProperty("buildinghealthdata");
  });

  test("the report says what the storage cap lets through", () => {
    const save = building();
    const cap = storageCap(save);
    save.resources = { r1: cap - 500, r2: cap, r3: 0, r4: 0 };

    expect(planCancelBuild(save, 6).report.refund).toEqual({ r1: 500, r2: 0, r3: 500, r4: 0 });
  });

  test("drops the building's health entry with it", () => {
    const save = building();
    save.buildinghealthdata = { "6": 10, "1": 900 };

    expect(planCancelBuild(save, 6).slices.buildinghealthdata).toEqual({ "1": 900 });
  });

  test("refuses a finished building (409 notBuilding) and an unknown id (400)", () => {
    expect(refusedWith(() => planCancelBuild(yard(), 2))).toEqual([
      409,
      expect.objectContaining({ reason: "notBuilding" }),
    ]);
    expect(refusedWith(() => planCancelBuild(yard(), 77))[0]).toBe(400);
  });
});

describe("nextBuildingId", () => {
  test("one above every id in buildingdata and buildinghealthdata", () => {
    expect(nextBuildingId(yard())).toBe(6);
    expect(nextBuildingId(yard({ buildinghealthdata: { "40": 0 } }))).toBe(41);
    expect(nextBuildingId({})).toBe(1);
  });
});

describe("BUILDABLE_TYPES", () => {
  test("every type has a build step and a hall allowance, and none is a Spurtz Cannon or Map Room 3", () => {
    for (const type of BUILDABLE_TYPES) {
      const row = COSTS[type];
      expect(row?.costs[0]).toBeDefined();
      expect(Math.max(...row!.quantity)).toBeGreaterThan(0);
      expect(["decoration", "enemy", "placeholder", "mushroom", "taunt"]).not.toContain(row!.kind);
    }
    for (const excluded of [14, 18, 136, 137, 138, 139, 140]) {
      expect(BUILDABLE_TYPES.has(excluded)).toBe(false);
    }
  });

  test("the Radio Tower can be started only while its alerts are on, one a yard, for the original price", () => {
    const request = { type: RADIO, x: 0, y: 300 } as never;
    setRadioOn(false);
    expect(refusedWith(() => planBuild(yard(), request, 1_800_000_000))[1]).toMatchObject({ reason: "notBuildable" });
    setRadioOn(true);
    try {
      const { report, slices } = planBuild(yard(), request, 1_800_000_000);
      expect(report).toMatchObject({ seconds: 300, cost: { r1: 2000, r2: 2000, r3: 2000, r4: 0 } });
      const second = refusedWith(() => planBuild(yard(slices as never), { ...(request as object), y: -300 } as never, 1_800_000_000));
      expect(second[1]).toMatchObject({ reason: "limit" });
      const small = yard();
      small.buildingdata!["1"]!.l = 1;
      expect(refusal(() => planBuild(small, request, 1_800_000_000)).status).toBeGreaterThanOrEqual(400);
    } finally {
      setRadioOn(false);
    }
  });

  test("the main yard's Inferno buildings are listed (Inferno WP 6.1)", () => {
    for (const type of [QUAKE, MAGMA, FACTORY, SIEGE_LAB]) expect(BUILDABLE_TYPES.has(type)).toBe(true);
  });
});

/**
 * The main yard's Inferno buildings (Inferno WP 6.1, `surfaceInferno.ts`):
 * the Descent, then the Under Hall, then the Inferno purse. Quake Tower
 * `costs[0]` = 312,500 / 187,500 / 125,000 Inferno, 18,000 s, `quantity`
 * by Under Hall `[0,1,1,2,2,4,...]`; the Factory also needs the Lab.
 */
describe("main-yard Inferno buildings", () => {
  const PURSE = { r1: 5_000_000, r2: 5_000_000, r3: 5_000_000, r4: 5_000_000 };
  const CAPS = { r1max: 10_000_000, r2max: 10_000_000, r3max: 10_000_000, r4max: 10_000_000 };

  /** The main yard with the standing given and a full purse. */
  const infernoYard = (underHall: number, descentPassed = true, overrides: Partial<BuildSave> = {}): BuildSave =>
    yard({
      type: "main",
      iresources: { ...PURSE, ...CAPS },
      infernoStanding: { descentPassed, underHall },
      ...overrides,
    });

  test("the Descent not passed: 409 infernoLocked, before anything else", () => {
    const [status, data] = refusedWith(() => planBuild(infernoYard(3, false), { type: QUAKE, x: 300, y: -300 }, NOW));
    expect(status).toBe(409);
    expect(data.reason).toBe("infernoLocked");
  });

  test("no standing at all (a route that did not read it) refuses the same way", () => {
    const save = yard({ type: "main", iresources: { ...PURSE, ...CAPS } });
    expect(refusedWith(() => planBuild(save, { type: MAGMA, x: 300, y: -300 }, NOW))[1].reason).toBe("infernoLocked");
  });

  test("no Under Hall: 409 underHall {have 0, need 1}", () => {
    const [status, data] = refusedWith(() => planBuild(infernoYard(0), { type: QUAKE, x: 300, y: -300 }, NOW));
    expect(status).toBe(409);
    expect(data).toMatchObject({ reason: "underHall", underHall: { have: 0, need: 1 } });
  });

  test("the count is by the Under Hall, not the Town Hall: one Quake Tower at Under Hall 1, two at 3", () => {
    const one = infernoYard(1);
    one.buildingdata!["7"] = { id: 7, t: QUAKE, X: 300, Y: 300, l: 1 } as never;
    const [, data] = refusedWith(() => planBuild(one, { type: QUAKE, x: 300, y: -300 }, NOW));
    expect(data).toMatchObject({ reason: "limit", limit: { have: 1, allowed: 1, next: 3 } });
    expect(refusal(() => planBuild(one, { type: QUAKE, x: 300, y: -300 }, NOW)).message).toContain("Under Hall");

    const three = infernoYard(3, true, { buildingdata: one.buildingdata });
    expect(planBuild(three, { type: QUAKE, x: 300, y: -300 }, NOW).report.t).toBe(QUAKE);
  });

  test("the Siege Factory needs the Siege Lab: 409 requirements", () => {
    const [status, data] = refusedWith(() => planBuild(infernoYard(1), { type: FACTORY, x: 300, y: -300 }, NOW));
    expect(status).toBe(409);
    expect(data).toMatchObject({ reason: "requirements" });
    expect(data.requirements).toEqual([[SIEGE_LAB, 1, 1]]);
  });

  test("a build is paid from the purse: no debit, the purse reported", () => {
    const outcome = planBuild(infernoYard(1), { type: QUAKE, x: 300, y: -300 }, NOW);
    expect(outcome).not.toHaveProperty("debit");
    expect(outcome.report).toMatchObject({ seconds: 18_000, cost: { r1: 312_500, r2: 187_500, r3: 125_000, r4: 0 } });
    expect(outcome.slices.iresources).toMatchObject({ r1: 4_687_500, r2: 4_812_500, r3: 4_875_000, r4: 5_000_000 });
    expect((outcome.report as { purse?: unknown }).purse).toMatchObject({ r1: 4_687_500, caps: { r1: 10_000_000 } });
  });

  test("a purse short of the price: 409 shortfall with purse inferno, whatever the surface holds", () => {
    const save = infernoYard(1, true, { iresources: { r1: 1000, r2: 1000, r3: 1000, r4: 0, ...CAPS } });
    const [, data] = refusedWith(() => planBuild(save, { type: QUAKE, x: 300, y: -300 }, NOW));
    expect(data).toMatchObject({ reason: "shortfall", purse: "inferno", shortfall: { r1: 311_500, r4: 0 } });
  });

  test("cancelling gives costs[0] back to the purse, not the surface", () => {
    const started = planBuild(infernoYard(1), { type: QUAKE, x: 300, y: -300 }, NOW);
    const after = infernoYard(1, true, {
      buildingdata: started.slices.buildingdata,
      iresources: started.slices.iresources as BuildSave["iresources"],
    });
    const cancelled = planCancelBuild(after, started.report.id);
    expect(cancelled).not.toHaveProperty("credit");
    expect(cancelled.slices.iresources).toMatchObject(PURSE);
    expect(cancelled.report.purse).toMatchObject(PURSE);
  });
});

/**
 * The Inferno yard's Incubator Control Centre (owner, 2 Nov 2026): the
 * Hatchery Control Center's type (16) on an Inferno yard, Flash's unused row
 * (`INFERNOYARDPROPS.as:1289-1330`): 4,000,000 Bone, Coal and Sulfur, 25
 * hours; proposed: one from Under Hall 4, needing two level 3 Incubators.
 */
describe("build in the Inferno yard: the Incubator Control Centre", () => {
  const CONTROL_CENTRE = 16;
  const INCUBATOR = 13;

  /** An Inferno yard with its Under Hall at `underHall` and the Incubators at the levels given. */
  const inferno = (underHall: number, incubators: readonly number[]): BuildSave => {
    const save = yard({ type: "inferno" });
    save.buildingdata!["1"] = { id: 1, t: HALL, X: -65, Y: -65, l: underHall } as never;
    incubators.forEach((level, i) => {
      save.buildingdata![String(10 + i)] = { id: 10 + i, t: INCUBATOR, X: -400 + 120 * i, Y: -350, l: level } as never;
    });
    return save;
  };

  test("not at Under Hall 3: 409 townHall {have 3, need 4}", () => {
    const [status, data] = refusedWith(() =>
      planBuild(inferno(3, [3, 3]), { type: CONTROL_CENTRE, x: 250, y: -350 }, NOW),
    );
    expect(status).toBe(409);
    expect(data).toMatchObject({ reason: "townHall", townHall: { have: 3, need: 4 } });
  });

  test("Under Hall 4 with one level 3 Incubator: 409 requirements, two needed", () => {
    const [status, data] = refusedWith(() =>
      planBuild(inferno(4, [3, 2]), { type: CONTROL_CENTRE, x: 250, y: -350 }, NOW),
    );
    expect(status).toBe(409);
    expect(data).toMatchObject({ reason: "requirements" });
    // `[type, count, level]`: two Incubators at level 3.
    expect(data.requirements).toEqual([[INCUBATOR, 2, 3]]);
  });

  test("Under Hall 4 and two level 3 Incubators: it starts, 25 hours, 4,000,000 Bone, Coal and Sulfur", () => {
    const outcome = planBuild(inferno(4, [3, 3]), { type: CONTROL_CENTRE, x: 250, y: -350 }, NOW);
    expect(outcome.report).toMatchObject({
      t: CONTROL_CENTRE,
      seconds: 90_000,
      cost: { r1: 4_000_000, r2: 4_000_000, r3: 4_000_000, r4: 0 },
    });
  });

  test("only one", () => {
    const save = inferno(4, [3, 3]);
    save.buildingdata!["20"] = { id: 20, t: CONTROL_CENTRE, X: 250, Y: -350, l: 1 } as never;
    const [, data] = refusedWith(() => planBuild(save, { type: CONTROL_CENTRE, x: 250, y: 100 }, NOW));
    expect(data).toMatchObject({ reason: "limit", limit: { have: 1, allowed: 1 } });
  });
});

/**
 * The Inferno yard's General Store (owner, 20 Nov 2026, patch 8.1: the
 * Inferno's way into the Shop): Flash's blocked row (`INFERNOYARDPROPS.as:978`)
 * kept as it is: 1,080 Bone and 720 Coal, 10 seconds, Under Hall 1, one per
 * yard at every Under Hall level.
 */
describe("build in the Inferno yard: the General Store", () => {
  const STORE = 12;

  /** An Inferno yard with its Under Hall at `underHall`. */
  const inferno = (underHall: number): BuildSave => {
    const save = yard({ type: "inferno" });
    save.buildingdata!["1"] = { id: 1, t: HALL, X: -65, Y: -65, l: underHall } as never;
    return save;
  };

  test("is in the Inferno's build menu", () => {
    expect(buildableTypesOf("inferno").has(STORE)).toBe(true);
  });

  test("Under Hall 1: it starts, 10 seconds, 1,080 Bone and 720 Coal", () => {
    const outcome = planBuild(inferno(1), { type: STORE, x: 250, y: -350 }, NOW);
    expect(outcome.report).toMatchObject({
      t: STORE,
      seconds: 10,
      cost: { r1: 1_080, r2: 720, r3: 0, r4: 0 },
    });
  });

  test("only one", () => {
    const save = inferno(6);
    save.buildingdata!["20"] = { id: 20, t: STORE, X: 250, Y: -350, l: 1 } as never;
    const [status, data] = refusedWith(() => planBuild(save, { type: STORE, x: 250, y: 100 }, NOW));
    expect(status).toBe(409);
    expect(data).toMatchObject({ reason: "limit", limit: { have: 1, allowed: 1 } });
  });

  test("no Under Hall (below level 1): 409 townHall {have 0, need 1}", () => {
    // A hall saved at level 0 reads as level 1 (`levelOf`), so "below 1" is a yard without one.
    const save = inferno(1);
    delete save.buildingdata!["1"];
    const [status, data] = refusedWith(() => planBuild(save, { type: STORE, x: 250, y: -350 }, NOW));
    expect(status).toBe(409);
    expect(data).toMatchObject({ reason: "townHall", townHall: { have: 0, need: 1 } });
  });
});

/**
 * The Infernal Monster Lab (beta 9, owner, 21 Nov 2026; numbers card
 * b9-num-lab: OK): Flash's blocked Inferno row (`INFERNOYARDPROPS.as:5520`),
 * 100,000 Bone and 100,000 Coal and 3 hours for level 1, which needs Under
 * Hall 5, the Strongbox at 3 and the Academy at 2; one per yard from Under
 * Hall 5. Its levels 2 and 3 are `upgrade.test.ts`'s and `COSTS`' (below).
 */
describe("build in the Inferno yard: the Infernal Monster Lab", () => {
  const LAB = 116;
  const STRONGBOX = 8;
  const ACADEMY = 26;

  /** An Inferno yard with its Under Hall at `underHall`, a Strongbox at `box` and an Academy at `academy`. */
  const inferno = (underHall: number, box = 4, academy = 4): BuildSave => {
    const save = yard({ type: "inferno" });
    save.buildingdata!["1"] = { id: 1, t: HALL, X: -65, Y: -65, l: underHall } as never;
    save.buildingdata!["2"] = { id: 2, t: STRONGBOX, X: 200, Y: 200, l: box } as never;
    save.buildingdata!["3"] = { id: 3, t: ACADEMY, X: -400, Y: -400, l: academy } as never;
    return save;
  };

  test("is in the Inferno's build menu", () => {
    expect(buildableTypesOf("inferno").has(LAB)).toBe(true);
  });

  test("Under Hall 5: it starts, 3 hours, 100,000 Bone and 100,000 Coal", () => {
    const outcome = planBuild(inferno(5), { type: LAB, x: 250, y: -350 }, NOW);
    expect(outcome.report).toMatchObject({
      t: LAB,
      seconds: 10_800,
      cost: { r1: 100_000, r2: 100_000, r3: 0, r4: 0 },
    });
  });

  test("Under Hall 4: none allowed yet", () => {
    const [status, data] = refusedWith(() => planBuild(inferno(4), { type: LAB, x: 250, y: -350 }, NOW));
    expect(status).toBe(409);
    expect(data).toMatchObject({ reason: "townHall", townHall: { have: 4, need: 5 } });
  });

  test("needs the Strongbox at 3 and the Academy at 2", () => {
    const [, low] = refusedWith(() => planBuild(inferno(5, 2, 2), { type: LAB, x: 250, y: -350 }, NOW));
    expect(low).toMatchObject({ reason: "requirements", requirements: [[STRONGBOX, 1, 3]] });
    const [, noAcademy] = refusedWith(() => planBuild(inferno(5, 3, 1), { type: LAB, x: 250, y: -350 }, NOW));
    expect(noAcademy).toMatchObject({ reason: "requirements", requirements: [[ACADEMY, 1, 2]] });
  });

  test("only one", () => {
    const save = inferno(6);
    save.buildingdata!["20"] = { id: 20, t: LAB, X: 250, Y: -350, l: 1 } as never;
    const [status, data] = refusedWith(() => planBuild(save, { type: LAB, x: -250, y: 350 }, NOW));
    expect(status).toBe(409);
    expect(data).toMatchObject({ reason: "limit", limit: { have: 1, allowed: 1 } });
  });

  test("levels 2 and 3: 300,000 / 600,000 Bone and Coal, 12 h / 1 day; level 3 needs Under Hall 6, the Inferno's top", () => {
    const steps = INFERNO_COSTS[LAB]!.costs;
    expect(steps.map(([r1, r2, r3, r4, time]) => [r1, r2, r3, r4, time])).toEqual([
      [100_000, 100_000, 0, 0, 10_800],
      [300_000, 300_000, 0, 0, 43_200],
      [600_000, 600_000, 0, 0, 86_400],
    ]);
    expect(steps.map((one) => one[5])).toEqual([
      [[HALL, 1, 5], [STRONGBOX, 1, 3], [ACADEMY, 1, 2]],
      [[HALL, 1, 6], [STRONGBOX, 1, 4], [ACADEMY, 1, 3]],
      [[HALL, 1, 6], [STRONGBOX, 1, 4], [ACADEMY, 1, 4]],
    ]);
  });
});

describe("the Spurtz Cannon's tiers, a battle event clear's prize (beta 10, `config/SpurtzConfig.ts`)", () => {
  const SPURTZ = 136;
  const BLACK = 137;
  const place = (type: number, save: BuildSave) => planBuild(save, { type, x: -400, y: -400 }, NOW);
  const withCannon = (type: number): BuildSave["buildingdata"] => ({
    ...yard().buildingdata,
    "9": { id: 9, t: type, X: 400, Y: -400, l: 1 } as never,
  });

  test("off the menu without the prize, and Flash's old reward ids (Town Hall 9 unlock, sandbox) open nothing", () => {
    expect(refusal(() => place(SPURTZ, yard())).data).toMatchObject({ reason: "notBuildable" });
    const old = { spurtzCannonReward: { id: "spurtzCannonReward" }, spurtzCannonReward3: { id: "spurtzCannonReward3" } };
    expect(refusal(() => place(SPURTZ, yard({ rewards: old }))).data).toMatchObject({ reason: "notBuildable" });
    expect(refusal(() => place(BLACK, yard({ rewards: old }))).data).toMatchObject({ reason: "notBuildable" });
  });

  test("the cannons won open as many of each tier, two at most (owner, 30 Nov 2026)", () => {
    const GOLD = 151;
    const won = (...value: number[]) => ({ spurtzCannons: { id: "spurtzCannons", value } });
    expect(place(SPURTZ, yard({ rewards: won(1) })).report.t).toBe(SPURTZ);
    expect(refusal(() => place(GOLD, yard({ rewards: won(1) }))).data).toMatchObject({ reason: "notBuildable" });
    expect(refusal(() => place(SPURTZ, yard({ rewards: won(1), buildingdata: withCannon(SPURTZ) }))).data).toMatchObject({
      limit: { have: 1, allowed: 1, next: null },
    });
    // A Gold one standing and a plain one won: the plain one may be built, no second Gold.
    expect(place(SPURTZ, yard({ rewards: won(2, 1), buildingdata: withCannon(GOLD) })).report.t).toBe(SPURTZ);
    expect(refusal(() => place(GOLD, yard({ rewards: won(2, 1), buildingdata: withCannon(GOLD) }))).data).toMatchObject({
      limit: { have: 1, allowed: 1 },
    });
    expect(place(BLACK, yard({ rewards: won(3, 3), buildingdata: withCannon(BLACK) })).report.t).toBe(BLACK);
    expect(refusal(() => place(GOLD, yard({ rewards: won(3, 3) }))).data).toMatchObject({ reason: "notBuildable" });
  });

  test("Brukkarg War's first prizes (never paid live) read as cannons won: plain, then two Black", () => {
    const one = { brukwarSpurtz1: { id: "brukwarSpurtz1" } };
    expect(place(SPURTZ, yard({ rewards: one })).report.t).toBe(SPURTZ);
    const all = { brukwarSpurtz1: {}, brukwarSpurtz2: {}, brukwarSpurtz3: {} };
    expect(place(BLACK, yard({ rewards: all })).report.t).toBe(BLACK);
    expect(refusal(() => place(SPURTZ, yard({ rewards: all }))).data).toMatchObject({ reason: "notBuildable" });
  });
});
