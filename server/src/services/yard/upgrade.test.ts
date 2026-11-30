import { describe, expect, test } from "bun:test";
import { ClientSafeError } from "../../middleware/clientSafeError.js";
import type { BuildingDataMap } from "../../types/BuildingData.js";
import { storageCap } from "../base/economy/resourceBudget.js";
import { COSTS } from "../../game-data/buildingCosts.js";
import { planCancelUpgrade, planUpgradeAction, type UpgradeActionSave } from "./upgrade.js";

/**
 * The building panel's upgrade and cancel (`docs/design/yard-buildings.md`
 * §3.2), against small hand-built yards so every price below can be read off
 * the cost table (`game-data/buildingCosts.ts`):
 *
 * - Cannon Tower (20) `costs[2]` = 50,000 / 37,500 / 12,500, 2,700 s, Town Hall 3.
 * - Housing (15) `costs[2]` = 34,560 / 34,560, 10,800 s, Town Hall 4 and a Monster Locker.
 * - Twig Snapper (1) `costs[1]` = 0 / 1,575, 300 s: short enough for a free `SP1`, but still a job.
 */

const NOW = 1_700_000_000;

const HALL = 14;
const CANNON = 20;
const HOUSING = 15;
const LOCKER = 8;
const SNAPPER = 1;
const SILO = 6;
const ACADEMY = 26;

const RICH = { r1: 10_000_000, r2: 10_000_000, r3: 10_000_000, r4: 10_000_000 };

/** A level 3 hall, a level 2 Cannon Tower, a level 1 Snapper and a silo; one worker, all idle. */
const yard = (overrides: Partial<UpgradeActionSave> = {}): UpgradeActionSave => ({
  buildingdata: {
    "0": { id: 0, t: HALL, x: 0, y: 0, l: 3 },
    "1": { id: 1, t: CANNON, x: 0, y: 0, l: 2 },
    "2": { id: 2, t: SNAPPER, x: 0, y: 0, l: 1 },
    "3": { id: 3, t: SILO, x: 0, y: 0, l: 10 },
  },
  buildinghealthdata: {},
  resources: { ...RICH },
  storedata: {},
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

/** `[status, reason]` of what a call threw. */
const reasonOf = (run: () => unknown): [number, unknown] => {
  const err = refusal(run);
  return [err.status, (err.data as { reason: unknown }).reason];
};

describe("upgrade", () => {
  test("a long step starts: cU at the table's time, charged costs[level], no points yet", () => {
    const save = yard();
    const outcome = planUpgradeAction(save, 1, NOW);

    expect(outcome.report).toEqual({
      id: 1,
      from: 2,
      to: 3,
      seconds: 2700,
      cost: { r1: 50000, r2: 37500, r3: 12500, r4: 0 },
    });
    expect(outcome.debit).toEqual({ r1: 50000, r2: 37500, r3: 12500, r4: 0 });
    expect(outcome.points).toBeUndefined();
    expect(outcome.slices.buildingdata["1"]).toEqual({
      id: 1,
      t: CANNON,
      x: 0,
      y: 0,
      l: 2,
      cU: 2700,
      cL: 2700,
    });
    // Every other building is carried over untouched, and the save itself is not written.
    expect(outcome.slices.buildingdata["2"]).toBe(save.buildingdata!["2"]);
    expect(save.buildingdata!["1"]!.cU).toBeUndefined();
  });

  test("Sharper Tools running: the countdown is floor(time × 0.8)", () => {
    const outcome = planUpgradeAction(yard({ storedata: { BST: { q: 1, e: NOW + 60 } } }), 1, NOW);

    expect(outcome.report.seconds).toBe(2160);
    expect(outcome.slices.buildingdata["1"]!.cU).toBe(2160);
    // The shortened length is the job's total, so a progress bar starts at 0 (#136).
    expect(outcome.slices.buildingdata["1"]!.cL).toBe(2160);
  });

  test("Sharper Tools expired: the full time", () => {
    const outcome = planUpgradeAction(yard({ storedata: { BST: { q: 1, e: NOW } } }), 1, NOW);

    expect(outcome.report.seconds).toBe(2700);
  });

  test("a step of 300 s or less starts a countdown too, with no points yet (#137)", () => {
    const save = yard();
    const outcome = planUpgradeAction(save, 2, NOW);

    expect(outcome.report).toEqual({
      id: 2,
      from: 1,
      to: 2,
      seconds: 300,
      cost: { r1: 0, r2: 1575, r3: 0, r4: 0 },
    });
    // Level unchanged, cU set: the job holds the yard's worker until it ends or SP1 finishes it.
    expect(outcome.slices.buildingdata["2"]).toEqual({
      id: 2,
      t: SNAPPER,
      x: 0,
      y: 0,
      l: 1,
      cU: 300,
      cL: 300,
    });
    expect(outcome.debit).toEqual({ r1: 0, r2: 1575, r3: 0, r4: 0 });
    expect(outcome.points).toBeUndefined();
  });

  test("a step of 300 s or less needs a free worker like any other (#137)", () => {
    // The yard's only worker is on the Cannon Tower.
    const save = yard();
    save.buildingdata!["1"] = { ...save.buildingdata!["1"]!, cU: 1000 };

    expect(refusal(() => planUpgradeAction(save, 2, NOW)).data).toEqual({
      reason: "workers",
      workers: { total: 1, busy: 1 },
    });
  });

  test("a short step under Sharper Tools is floor(300 × 0.8)", () => {
    const outcome = planUpgradeAction(yard({ storedata: { BST: { q: 1, e: NOW + 60 } } }), 2, NOW);

    expect(outcome.report.seconds).toBe(240);
    expect(outcome.slices.buildingdata["2"]!.cU).toBe(240);
  });

  test("every refusal, in the order the design checks them", () => {
    // A Housing that fails every rule at once; each round fixes the rule just reported.
    const buildings: BuildingDataMap = {
      "5": { id: 5, t: HOUSING, x: 0, y: 0, l: 6, cU: 100, hp: 10 },
      "6": { id: 6, t: CANNON, x: 0, y: 0, l: 1, cU: 500 },
    };
    const save = yard({
      buildingdata: buildings,
      buildinghealthdata: { "5": 10 },
      resources: { r1: 100, r2: 100, r3: 0, r4: 0 },
    });
    const housing = () => buildings["5"]!;
    const upgrade = () => planUpgradeAction(save, 5, NOW);

    expect(reasonOf(upgrade)).toEqual([409, "busy"]);
    delete housing().cU;

    expect(reasonOf(upgrade)).toEqual([409, "damaged"]);
    delete housing().hp;
    expect(reasonOf(upgrade)).toEqual([409, "damaged"]); // buildinghealthdata alone counts too
    save.buildinghealthdata = {};

    expect(refusal(upgrade).data).toEqual({ reason: "townHall", townHall: { have: 0, need: 1 } });
    buildings["0"] = { id: 0, t: HALL, x: 0, y: 0, l: 3 };

    expect(refusal(upgrade).data).toEqual({ reason: "maxLevel", level: 6, max: 6 });
    housing().l = 2;

    expect(refusal(upgrade).data).toEqual({ reason: "townHall", townHall: { have: 3, need: 4 } });
    buildings["0"]!.l = 4;

    expect(refusal(upgrade).data).toEqual({ reason: "requirements", requirements: [[LOCKER, 1, 1]] });
    buildings["7"] = { id: 7, t: LOCKER, x: 0, y: 0, l: 1 };

    expect(refusal(upgrade).data).toEqual({
      reason: "shortfall",
      shortfall: { r1: 34460, r2: 34460, r3: 0, r4: 0 },
    });
    save.resources = { ...RICH };

    expect(refusal(upgrade).data).toEqual({ reason: "workers", workers: { total: 1, busy: 1 } });
    delete buildings["6"]!.cU;

    expect(upgrade().report).toMatchObject({ id: 5, from: 2, to: 3, seconds: 10800 });
  });

  test("a bought worker is a free one", () => {
    const save = yard({ storedata: { BEW: { q: 1 } } });
    save.buildingdata!["2"] = { ...save.buildingdata!["2"]!, l: 3, cU: 1000 };

    expect(planUpgradeAction(save, 1, NOW).report.seconds).toBe(2700);
  });

  test("traps are sent to the planner's re-arm route", () => {
    const save = yard();
    save.buildingdata!["9"] = { id: 9, t: 24, x: 0, y: 0, l: 1 };

    expect(refusal(() => planUpgradeAction(save, 9, NOW)).data).toEqual({ reason: "useBatchRoute", id: 9 });
    expect(refusal(() => planUpgradeAction(save, 9, NOW)).status).toBe(400);
  });

  /**
   * Owner, beta 8: every player upgrades a wall one at a time from its pop-up,
   * as in Flash (`BUILDINGINFO.as:251-253`): the table's price. The 5 s step is
   * written finished with its points, no worker held (D13, as the batch).
   */
  test("a wall takes one step like any building: costs[level], finished at once, its points", () => {
    const save = yard();
    save.buildingdata!["8"] = { id: 8, t: 17, x: 0, y: 0, l: 1 };

    const outcome = planUpgradeAction(save, 8, NOW);
    const [r1, r2, r3, r4, time] = COSTS[17]!.costs[1]!;

    expect(outcome.report).toEqual({ id: 8, from: 1, to: 2, seconds: 0, cost: { r1, r2, r3, r4 } });
    expect(time).toBe(5);
    expect(outcome.slices.buildingdata["8"]).toEqual({ id: 8, t: 17, x: 0, y: 0, l: 2 });
    expect(outcome.debit).toEqual({ r1, r2, r3, r4 });
    expect(outcome.points).toBeGreaterThan(0);
  });

  test("a wall keeps the yard's rules (busy, damaged, top of the ladder) and needs no free worker", () => {
    const busy = yard();
    busy.buildingdata!["8"] = { id: 8, t: 17, x: 0, y: 0, l: 1, cU: 5 };
    expect(reasonOf(() => planUpgradeAction(busy, 8, NOW))).toEqual([409, "busy"]);

    const damaged = yard();
    damaged.buildingdata!["8"] = { id: 8, t: 17, x: 0, y: 0, l: 1, hp: 1 };
    expect(reasonOf(() => planUpgradeAction(damaged, 8, NOW))).toEqual([409, "damaged"]);

    const top = yard();
    top.buildingdata!["0"] = { id: 0, t: HALL, x: 0, y: 0, l: 10 };
    top.buildingdata!["8"] = { id: 8, t: 17, x: 0, y: 0, l: COSTS[17]!.costs.length };
    expect(reasonOf(() => planUpgradeAction(top, 8, NOW))).toEqual([409, "maxLevel"]);

    const working = yard();
    working.buildingdata!["1"] = { id: 1, t: CANNON, x: 0, y: 0, l: 2, cU: 100 };
    working.buildingdata!["8"] = { id: 8, t: 17, x: 0, y: 0, l: 1 };
    expect(planUpgradeAction(working, 8, NOW).report).toMatchObject({ from: 1, to: 2 });
  });

  test("a Spurtz Cannon of any tier has no next level, nor one an old save left at level 3", () => {
    // Owner, 30 Nov 2026: one fixed strength per tier; only an event prize changes the tier.
    for (const type of [136, 151, 137]) {
      for (const level of [1, 3]) {
        const save = yard();
        save.buildingdata!["0"] = { id: 0, t: HALL, x: 0, y: 0, l: 10 };
        save.buildingdata!["8"] = { id: 8, t: type, x: 0, y: 0, l: level };
        expect(reasonOf(() => planUpgradeAction(save, 8, NOW))).toEqual([409, "maxLevel"]);
      }
    }
  });

  test("a legacy Stone Block row (t 18) climbs as the level 2 Block Flash made it", () => {
    const save = yard();
    save.buildingdata!["10"] = { id: 10, t: 18, x: 0, y: 0, l: 1 };

    const outcome = planUpgradeAction(save, 10, NOW);
    expect(outcome.report).toMatchObject({ from: 2, to: 3 });
    expect(outcome.slices.buildingdata["10"]).toMatchObject({ t: 17, l: 3 });
  });

  test("the Map Room's L1 to L2 step starts at Town Hall 6: the move to Map Room 2 (D16)", () => {
    const save = yard({ resources: { ...RICH } });
    save.buildingdata!["0"] = { id: 0, t: HALL, x: 0, y: 0, l: 6 };
    save.buildingdata!["8"] = { id: 8, t: 11, x: 0, y: 0, l: 1 };

    const plan = planUpgradeAction(save, 8, NOW);

    // Map Room costs[1]: no resources, 345,600 s (`YARD_PROPS.as:1122`).
    expect(plan.report).toEqual({
      id: 8,
      from: 1,
      to: 2,
      seconds: 345_600,
      cost: { r1: 0, r2: 0, r3: 0, r4: 0 },
    });
    expect(plan.slices.buildingdata["8"]).toMatchObject({ l: 1, cU: 345_600, cL: 345_600 });
  });

  test("the Map Room below Town Hall 6 is 409 townHall", () => {
    const save = yard({ resources: { ...RICH } });
    save.buildingdata!["0"] = { id: 0, t: HALL, x: 0, y: 0, l: 5 };
    save.buildingdata!["8"] = { id: 8, t: 11, x: 0, y: 0, l: 1 };

    expect(refusal(() => planUpgradeAction(save, 8, NOW)).data).toEqual({
      reason: "townHall",
      townHall: { have: 5, need: 6 },
    });
  });

  test("the Map Room stops at level 2: 409 maxLevel", () => {
    const save = yard({ resources: { ...RICH } });
    save.buildingdata!["0"] = { id: 0, t: HALL, x: 0, y: 0, l: 6 };
    save.buildingdata!["8"] = { id: 8, t: 11, x: 0, y: 0, l: 2 };

    expect(refusal(() => planUpgradeAction(save, 8, NOW)).data).toEqual({
      reason: "maxLevel",
      level: 2,
      max: 2,
    });
  });

  test("decorations, mushrooms and unknown ids are malformed requests", () => {
    const save = yard();
    save.buildingdata!["8"] = { id: 8, t: 57, x: 0, y: 0, l: 1 };
    save.buildingdata!["9"] = { id: 9, t: 7, x: 0, y: 0 };

    expect(reasonOf(() => planUpgradeAction(save, 8, NOW))).toEqual([400, "badRequest"]);
    expect(reasonOf(() => planUpgradeAction(save, 9, NOW))).toEqual([400, "badRequest"]);
    expect(reasonOf(() => planUpgradeAction(save, 99, NOW))).toEqual([400, "badRequest"]);
  });

  test("a building still being built is busy", () => {
    const save = yard();
    save.buildingdata!["1"] = { ...save.buildingdata!["1"]!, cB: 100 };

    expect(reasonOf(() => planUpgradeAction(save, 1, NOW))).toEqual([409, "busy"]);
  });

  test("a Monster Locker unlocking a monster is refused in the original's words", () => {
    // Locker (8) L1 to L2 at Town Hall 4.
    const save = yard();
    save.buildingdata!["0"] = { ...save.buildingdata!["0"]!, l: 4 };
    save.buildingdata!["4"] = { id: 4, t: LOCKER, x: 0, y: 0, l: 1 };
    save.lockerdata = { C1: { t: 2 }, C2: { t: 1, s: NOW - 60, e: NOW + 3600 } };

    const err = refusal(() => planUpgradeAction(save, 4, NOW));
    expect(err.status).toBe(409);
    expect(err.data).toEqual({ reason: "unlocking", monster: "C2" });
    expect(err.message).toContain("Building is unlocking the");
    expect(err.message).toContain("cancel it before you can upgrade");

    // Once the unlock is done, the same Locker upgrades.
    save.lockerdata = { C1: { t: 2 }, C2: { t: 2 } };
    expect(planUpgradeAction(save, 4, NOW).report).toMatchObject({ id: 4, from: 1, to: 2 });
  });

  test("an Academy training a monster is refused in the original's words (#145)", () => {
    // Academy (26) L1 to L2 needs Town Hall 4 and a level 3 Monster Locker.
    const save = yard();
    save.buildingdata!["0"] = { ...save.buildingdata!["0"]!, l: 4 };
    save.buildingdata!["4"] = { id: 4, t: LOCKER, x: 0, y: 0, l: 3 };
    save.buildingdata!["5"] = { id: 5, t: ACADEMY, x: 0, y: 0, l: 1, upg: "C5" };

    const err = refusal(() => planUpgradeAction(save, 5, NOW));
    expect(err.status).toBe(409);
    expect(err.data).toEqual({ reason: "training", monster: "C5" });
    expect(err.message).toContain("currently training");

    // Idle, the same Academy upgrades.
    const { upg: _training, ...idle } = save.buildingdata!["5"]!;
    save.buildingdata!["5"] = idle;
    expect(planUpgradeAction(save, 5, NOW).report).toMatchObject({ id: 5, from: 1, to: 2 });
  });
});

describe("upgrade/cancel", () => {
  /** The yard with the Cannon Tower's 2 → 3 step running. */
  const upgrading = (overrides: Partial<UpgradeActionSave> = {}): UpgradeActionSave => {
    const save = yard(overrides);
    save.buildingdata!["1"] = { ...save.buildingdata!["1"]!, cU: 1234, cL: 2700 };
    return save;
  };

  test("drops the countdown and its length, keeps the level and refunds costs[level] in full", () => {
    const save = upgrading({ resources: { r1: 0, r2: 0, r3: 0, r4: 0 } });
    const outcome = planCancelUpgrade(save, 1);

    expect(outcome.slices.buildingdata["1"]).toEqual({ id: 1, t: CANNON, x: 0, y: 0, l: 2 });
    expect(outcome.credit).toEqual({ r1: 50000, r2: 37500, r3: 12500, r4: 0 });
    expect(outcome.report).toEqual({ id: 1, refund: { r1: 50000, r2: 37500, r3: 12500, r4: 0 } });
  });

  test("an upgrade started before jobs kept their length (no cL) cancels the same (#136)", () => {
    const save = yard({ resources: { r1: 0, r2: 0, r3: 0, r4: 0 } });
    save.buildingdata!["1"] = { ...save.buildingdata!["1"]!, cU: 1234 };

    const outcome = planCancelUpgrade(save, 1);

    expect(outcome.slices.buildingdata["1"]).toEqual({ id: 1, t: CANNON, x: 0, y: 0, l: 2 });
    expect(outcome.credit).toEqual({ r1: 50000, r2: 37500, r3: 12500, r4: 0 });
  });

  test("the report says what the storage cap let back in", () => {
    const probe = upgrading();
    const cap = storageCap(probe);
    const save = upgrading({ resources: { r1: cap - 1000, r2: cap, r3: cap + 5, r4: 0 } });

    const outcome = planCancelUpgrade(save, 1);

    // The credit handed to the wrapper is the full price; the wrapper clamps it.
    expect(outcome.credit).toEqual({ r1: 50000, r2: 37500, r3: 12500, r4: 0 });
    expect(outcome.report.refund).toEqual({ r1: 1000, r2: 0, r3: 0, r4: 0 });
  });

  test("refused when no upgrade is running", () => {
    expect(refusal(() => planCancelUpgrade(yard(), 1)).data).toEqual({ reason: "notUpgrading" });

    const building = yard();
    building.buildingdata!["1"] = { ...building.buildingdata!["1"]!, cB: 100 };
    expect(reasonOf(() => planCancelUpgrade(building, 1))).toEqual([409, "notUpgrading"]);
  });

  test("an unknown id is a malformed request", () => {
    expect(reasonOf(() => planCancelUpgrade(upgrading(), 99))).toEqual([400, "badRequest"]);
  });
});

/**
 * Builder's Weekend (`services/events/weekendBoosts.ts`): the step costs 30%
 * less, rounded up per resource. Cannon Tower 2 → 3 at 30% off is
 * 35,000 / 26,250 / 8,750; Housing 2 → 3 is 24,192 / 24,192.
 */
describe("upgrade during a Builder's Weekend", () => {
  const OFF = 30;
  const CANNON_OFF = { r1: 35000, r2: 26250, r3: 8750, r4: 0 };

  test("charges and reports the lower price, writes wd on the building", () => {
    const outcome = planUpgradeAction(yard(), 1, NOW, OFF);

    expect(outcome.debit).toEqual(CANNON_OFF);
    expect(outcome.report).toEqual({ id: 1, from: 2, to: 3, seconds: 2700, cost: CANNON_OFF, weekendOff: OFF });
    expect(outcome.slices.buildingdata["1"]).toMatchObject({ cU: 2700, cL: 2700, wd: OFF });
  });

  test("no weekend: no wd and no weekendOff", () => {
    const outcome = planUpgradeAction(yard(), 1, NOW, 0);
    expect(outcome.slices.buildingdata["1"]).not.toHaveProperty("wd");
    expect(outcome.report).not.toHaveProperty("weekendOff");
  });

  test("the shortfall check uses the lower price", () => {
    const buildings: BuildingDataMap = {
      "0": { id: 0, t: HALL, x: 0, y: 0, l: 4 },
      "5": { id: 5, t: HOUSING, x: 0, y: 0, l: 2 },
      "7": { id: 7, t: LOCKER, x: 0, y: 0, l: 1 },
    };
    const poor = yard({ buildingdata: buildings, resources: { r1: 100, r2: 100, r3: 0, r4: 0 } });
    expect(refusal(() => planUpgradeAction(poor, 5, NOW, OFF)).data).toEqual({
      reason: "shortfall",
      shortfall: { r1: 24092, r2: 24092, r3: 0, r4: 0 },
    });

    // Enough for the weekend price but not the full one: the upgrade starts.
    const enough = yard({ buildingdata: buildings, resources: { r1: 24192, r2: 24192, r3: 0, r4: 0 } });
    expect(() => planUpgradeAction(enough, 5, NOW, 0)).toThrow();
    expect(planUpgradeAction(enough, 5, NOW, OFF).debit).toEqual({ r1: 24192, r2: 24192, r3: 0, r4: 0 });
  });

  test("cancelling gives back what was paid and drops wd, even after the weekend", () => {
    const started = planUpgradeAction(yard(), 1, NOW, OFF);
    const save = yard({ buildingdata: started.slices.buildingdata, resources: { r1: 0, r2: 0, r3: 0, r4: 0 } });

    const cancelled = planCancelUpgrade(save, 1);

    expect(cancelled.credit).toEqual(CANNON_OFF);
    expect(cancelled.report.refund).toEqual(CANNON_OFF);
    expect(cancelled.slices.buildingdata["1"]).toEqual({ id: 1, t: CANNON, x: 0, y: 0, l: 2 });
  });

  test("an upgrade started at full price but cancelled in the weekend refunds the full price", () => {
    const started = planUpgradeAction(yard(), 1, NOW, 0);
    const save = yard({ buildingdata: started.slices.buildingdata, resources: { r1: 0, r2: 0, r3: 0, r4: 0 } });
    expect(planCancelUpgrade(save, 1).credit).toEqual({ r1: 50000, r2: 37500, r3: 12500, r4: 0 });
  });
});

/**
 * A main-yard Quake Tower (Inferno WP 6.1): its upgrade reads the Under Hall
 * entry and is paid from the Inferno purse. Level 1 to 2 costs
 * 1,250,000 / 750,000 / 500,000 Inferno.
 */
describe("a main-yard Inferno building", () => {
  const QUAKE = 129;
  const PURSE = { r1: 5_000_000, r2: 5_000_000, r3: 5_000_000, r4: 5_000_000 };
  const CAPS = { r1max: 10_000_000, r2max: 10_000_000, r3max: 10_000_000, r4max: 10_000_000 };
  const quakeYard = (underHall: number, iresources: Record<string, number> = { ...PURSE, ...CAPS }) => {
    const save = yard({ type: "main", iresources, infernoStanding: { descentPassed: true, underHall } });
    save.buildingdata!["4"] = { id: 4, t: QUAKE, x: 0, y: 0, l: 1 };
    return save;
  };

  test("no Under Hall: 409 underHall", () => {
    const err = refusal(() => planUpgradeAction(quakeYard(0), 4, NOW));
    expect(err.status).toBe(409);
    expect(err.data).toMatchObject({ reason: "underHall", underHall: { have: 0, need: 1 } });
  });

  test("charged from the purse, the surface untouched, the purse reported", () => {
    const outcome = planUpgradeAction(quakeYard(1), 4, NOW);
    expect(outcome).not.toHaveProperty("debit");
    expect(outcome.report.cost).toEqual({ r1: 1_250_000, r2: 750_000, r3: 500_000, r4: 0 });
    expect(outcome.slices.iresources).toMatchObject({ r1: 3_750_000, r2: 4_250_000, r3: 4_500_000, r4: 5_000_000 });
  });

  test("a purse short of the price: 409 shortfall, purse inferno", () => {
    const err = refusal(() => planUpgradeAction(quakeYard(1, { r1: 0, r2: 0, r3: 0, r4: 0, ...CAPS }), 4, NOW));
    expect(err.data).toMatchObject({ reason: "shortfall", purse: "inferno", shortfall: { r1: 1_250_000 } });
  });

  test("cancelling gives the step back to the purse", () => {
    const started = planUpgradeAction(quakeYard(1), 4, NOW);
    const save = quakeYard(1, started.slices.iresources as Record<string, number>);
    save.buildingdata = started.slices.buildingdata;
    const cancelled = planCancelUpgrade(save, 4);
    expect(cancelled).not.toHaveProperty("credit");
    expect(cancelled.slices.iresources).toMatchObject(PURSE);
  });
});

describe("Block upgrades need no Town Hall (beta 8), other buildings still do", () => {
  // Walls climb through the Yard Planner's batch route (`yardplanner/wallUpgrade.ts`,
  // tested there at Town Hall 1 and 2); this route keeps every other gate.
  test("a Cannon Tower to level 3 still needs Town Hall 3", () => {
    const save = yard();
    save.buildingdata!["0"]!.l = 2;
    expect(refusal(() => planUpgradeAction(save, 1, NOW)).data).toEqual({
      reason: "townHall",
      townHall: { have: 2, need: 3 },
    });
  });
});
