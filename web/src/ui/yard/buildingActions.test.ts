import { afterEach, describe, expect, it } from "vitest";
import { resetWeekend, setWeekend, type WeekendRun } from "@/game/weekend";
import type { BaseLoadResponse, BuildingData, ResourceCaps, Resources } from "@/api/types";
import { costOf } from "@/game/yard/buildingCosts";
import { readYard, type YardBuilding } from "@/game/yard/yardModel";
import {
  cancelOffer,
  fortifyOffer,
  jobOffer,
  panelModel,
  randomMoveOffer,
  upgradeOffer,
  type PanelContext,
} from "./buildingActions";

/**
 * What the building panel offers, per building type and state, and the one
 * reason it gives when Upgrade cannot start (WP1.5 tests: "which actions show
 * per type and state; gate message order").
 *
 * The gate order is the server's (`planUpgradeAction` → `planOneUpgrade`):
 * damaged, no Town Hall, top of the ladder, prerequisites, resources, a free
 * worker. Each test below builds a yard where two gates fail at once and
 * checks the earlier one is the one reported.
 *
 * Costs used (from the generated table): Cannon Tower L4 → L5 is 1,250,000
 * twigs, 937,500 pebbles, 312,500 putty, 24,300 s, needing Town Hall 4.
 * Sniper Tower L4 → L5 needs Town Hall 5. Hatchery L1 → L2 needs Town Hall 3
 * and a Monster Locker. A Booby Trap step is 5 s.
 */

const T0 = 2_000_000;
const RICH: Resources = { r1: 1e8, r2: 1e8, r3: 1e8, r4: 1e8 };
const CAPS: ResourceCaps = { r1: 5e8, r2: 5e8, r3: 5e8, r4: 5e8 };

const building = (id: number, t: number, l: number, extra: Partial<BuildingData> = {}): BuildingData => ({
  id,
  t,
  l,
  X: id * 40,
  Y: 0,
  ...extra,
});

interface Fixture {
  readonly buildings: BuildingData[];
  readonly resources?: Resources;
  readonly caps?: ResourceCaps | null;
  readonly credits?: number;
  readonly storedata?: BaseLoadResponse["storedata"];
  readonly health?: BaseLoadResponse["buildinghealthdata"];
  readonly now?: number;
  /** The save's `type`: `outpost` reads the outpost table. */
  readonly type?: string;
  readonly infernostate?: BaseLoadResponse["infernostate"];
  readonly iresources?: BaseLoadResponse["iresources"];
}

const contextOf = (fixture: Fixture): PanelContext => {
  const save = {
    error: 0,
    currenttime: T0,
    savetime: T0,
    resources: fixture.resources ?? RICH,
    credits: fixture.credits ?? 1_000,
    buildingdata: Object.fromEntries(fixture.buildings.map((one) => [String(one.id), one])),
    buildinghealthdata: fixture.health ?? {},
    storedata: fixture.storedata ?? { BEW: { q: 4 } },
    ...(fixture.type ? { type: fixture.type } : {}),
    ...(fixture.infernostate && { infernostate: fixture.infernostate }),
    ...(fixture.iresources && { iresources: fixture.iresources }),
  } as unknown as BaseLoadResponse;
  const yard = readYard(save);
  return {
    yard,
    save,
    resources: save.resources ?? {},
    credits: save.credits ?? 0,
    caps: fixture.caps === undefined ? CAPS : fixture.caps,
    workers: yard.workers,
    now: () => fixture.now ?? T0,
  };
};

const pick = (context: PanelContext, id: number): YardBuilding => {
  const found = context.yard.buildings.find((one) => one.id === id);
  if (!found) throw new Error(`no building ${id}`);
  return found;
};

const HALL = (level: number) => building(1, 14, level);

describe("upgradeOffer: the next step", () => {
  it("offers the next level with its table cost, time and instant price", () => {
    const context = contextOf({ buildings: [HALL(5), building(2, 20, 4)] });
    const offer = upgradeOffer(pick(context, 2), context);
    expect(offer).toMatchObject({
      from: 4,
      to: 5,
      cost: { r1: 1_250_000, r2: 937_500, r3: 312_500, r4: 0 },
      seconds: 24_300,
      gate: null,
      instantGate: null,
    });
    expect(offer?.instantPrice).toBeGreaterThan(0);
  });

  it("a Monster Lab is not upgraded while it researches (#118)", () => {
    const researching = { upg: "C3", upt: T0 + 600, upl: 1 };
    const context = contextOf({ buildings: [HALL(7), building(2, 116, 1, researching)] });
    const offer = upgradeOffer(pick(context, 2), context);
    expect(offer?.gate).toEqual({ reason: "busy" });
    expect(offer?.instantGate).toEqual({ reason: "busy" });
    const idle = contextOf({ buildings: [HALL(7), building(2, 116, 1)] });
    expect(upgradeOffer(pick(idle, 2), idle)?.gate?.reason).not.toBe("busy");
  });

  it("an Academy is not upgraded while it trains, in the original's words (#145)", () => {
    const context = contextOf({ buildings: [HALL(7), building(2, 26, 1, { upg: "C5" })] });
    const offer = upgradeOffer(pick(context, 2), context);
    expect(offer?.gate).toEqual({ reason: "training" });
    expect(offer?.instantGate).toEqual({ reason: "training" });
    const idle = contextOf({ buildings: [HALL(7), building(2, 26, 1)] });
    expect(upgradeOffer(pick(idle, 2), idle)?.gate?.reason).not.toBe("training");
  });

  it("shortens the time under Sharper Tools, as the server writes it", () => {
    const context = contextOf({
      buildings: [HALL(5), building(2, 20, 4)],
      storedata: { BEW: { q: 4 }, BST: { q: 1, e: T0 + 60 } },
    });
    expect(upgradeOffer(pick(context, 2), context)?.seconds).toBe(Math.floor(24_300 * 0.8));
  });

  it("shows a step of five minutes or less as a real countdown (#137)", () => {
    // Twig Snapper L1 → L2 is 300 s.
    const context = contextOf({ buildings: [HALL(5), building(2, 1, 1)], storedata: {} });
    const offer = upgradeOffer(pick(context, 2), context);
    expect(offer).toMatchObject({ seconds: 300, gate: null });
    expect(offer).not.toHaveProperty("finishesAtOnce");
  });

  it("a five-minute step needs a free worker like any other (#137)", () => {
    // The only worker is busy on another job.
    const context = contextOf({
      buildings: [HALL(5), building(2, 1, 1), building(3, 20, 1, { cU: 500 })],
      storedata: {},
    });
    expect(upgradeOffer(pick(context, 2), context)?.gate).toMatchObject({ reason: "workers" });
  });

  it("a five-minute step under Sharper Tools is floor(300 × 0.8)", () => {
    const context = contextOf({
      buildings: [HALL(5), building(2, 1, 1)],
      storedata: { BST: { q: 1, e: T0 + 60 } },
    });
    expect(upgradeOffer(pick(context, 2), context)?.seconds).toBe(240);
  });
});

describe("upgradeOffer: gate order", () => {
  it("damaged comes before a Town Hall requirement and a shortfall", () => {
    const context = contextOf({
      buildings: [HALL(4), building(2, 21, 4, { hp: 10 })],
      resources: { r1: 0, r2: 0, r3: 0, r4: 0 },
    });
    expect(upgradeOffer(pick(context, 2), context)?.gate).toEqual({ reason: "damaged" });
  });

  it("a buildinghealthdata entry alone counts as damaged, as on the server", () => {
    const context = contextOf({
      buildings: [HALL(5), building(2, 20, 4)],
      health: { "2": 500 } as BaseLoadResponse["buildinghealthdata"],
    });
    expect(upgradeOffer(pick(context, 2), context)?.gate?.reason).toBe("damaged");
  });

  it("no Town Hall comes before everything but damage", () => {
    const context = contextOf({
      buildings: [building(2, 20, 4)],
      resources: { r1: 0, r2: 0, r3: 0, r4: 0 },
    });
    expect(upgradeOffer(pick(context, 2), context)?.gate).toEqual({
      reason: "townHall",
      have: 0,
      need: 1,
    });
  });

  it("the Town Hall prerequisite comes before a shortfall", () => {
    const context = contextOf({
      buildings: [HALL(4), building(2, 21, 4)],
      resources: { r1: 0, r2: 0, r3: 0, r4: 0 },
    });
    expect(upgradeOffer(pick(context, 2), context)?.gate).toEqual({
      reason: "townHall",
      have: 4,
      need: 5,
    });
  });

  it("another building's prerequisite comes before a shortfall", () => {
    const context = contextOf({
      buildings: [HALL(5), building(2, 13, 1)],
      resources: { r1: 0, r2: 0, r3: 0, r4: 0 },
    });
    expect(upgradeOffer(pick(context, 2), context)?.gate).toEqual({
      reason: "requirements",
      requirements: [[8, 1, 1]],
    });
  });

  it("a shortfall comes before busy workers, and names what is missing", () => {
    const context = contextOf({
      buildings: [HALL(5), building(2, 20, 4), building(3, 20, 1, { cU: 500 })],
      resources: { r1: 1_000_000, r2: 1e8, r3: 1e8, r4: 1e8 },
      storedata: {},
    });
    expect(upgradeOffer(pick(context, 2), context)?.gate).toEqual({
      reason: "shortfall",
      shortfall: { r1: 250_000, r2: 0, r3: 0, r4: 0 },
      overCap: false,
    });
  });

  it("says more silos when the cost is over the storage cap", () => {
    const context = contextOf({
      buildings: [HALL(5), building(2, 20, 4)],
      resources: { r1: 1_000_000, r2: 1e8, r3: 1e8, r4: 1e8 },
      caps: { r1: 1_000_000, r2: 5e8, r3: 5e8, r4: 5e8 },
    });
    expect(upgradeOffer(pick(context, 2), context)?.gate).toMatchObject({
      reason: "shortfall",
      overCap: true,
    });
  });

  it("all workers busy is the last gate", () => {
    const context = contextOf({
      buildings: [HALL(5), building(2, 20, 4), building(3, 20, 1, { cU: 500 })],
      storedata: {},
    });
    expect(upgradeOffer(pick(context, 2), context)?.gate).toEqual({
      reason: "workers",
      total: 1,
      busy: 1,
    });
  });

  it("instant ignores resources and workers but needs the Shiny", () => {
    const context = contextOf({
      buildings: [HALL(5), building(2, 20, 4), building(3, 20, 1, { cU: 500 })],
      resources: { r1: 0, r2: 0, r3: 0, r4: 0 },
      storedata: {},
      credits: 0,
    });
    const offer = upgradeOffer(pick(context, 2), context);
    expect(offer?.gate?.reason).toBe("shortfall");
    expect(offer?.instantGate).toEqual({ reason: "credits", need: offer?.instantPrice });

    const rich = contextOf({
      buildings: [HALL(5), building(2, 20, 4), building(3, 20, 1, { cU: 500 })],
      resources: { r1: 0, r2: 0, r3: 0, r4: 0 },
      storedata: {},
      credits: 10_000,
    });
    expect(upgradeOffer(pick(rich, 2), rich)?.instantGate).toBeNull();
  });

  it("instant shares the prerequisite gates", () => {
    const context = contextOf({ buildings: [HALL(4), building(2, 21, 4)], credits: 10_000 });
    expect(upgradeOffer(pick(context, 2), context)?.instantGate?.reason).toBe("townHall");
  });
});

describe("panelModel: which blocks each building gets", () => {
  it("a tower at rest: Upgrade, no job, no door", () => {
    const context = contextOf({ buildings: [HALL(5), building(2, 20, 4)] });
    const model = panelModel(pick(context, 2), context);
    expect(model.upgrade).not.toBeNull();
    expect(model).toMatchObject({ job: null, open: null, maxed: false, batch: false });
  });

  it("a tower at the top of its ladder: no Upgrade, marked maxed", () => {
    const context = contextOf({ buildings: [HALL(10), building(2, 20, 10)] });
    const model = panelModel(pick(context, 2), context);
    expect(model.upgrade).toBeNull();
    expect(model.maxed).toBe(true);
  });

  it("traps: no Upgrade here, pointed at the planner", () => {
    const context = contextOf({ buildings: [HALL(5), building(3, 24, 1)] });
    const model = panelModel(pick(context, 3), context);
    expect(model.upgrade).toBeNull();
    expect(model.batch).toBe(true);
    expect(model.maxed).toBe(false);
  });

  /** Owner, beta 8: one wall at a time from its pop-up, like any building, for everyone. */
  it("a wall offers its next step like any building: finished at once, so no time, no worker, no Instant", () => {
    const context = contextOf({ buildings: [HALL(5), building(2, 17, 1), building(4, 20, 2, { cU: 600 })], storedata: {} });
    const model = panelModel(pick(context, 2), context);
    expect(model.batch).toBe(true);
    expect(model.upgrade).toMatchObject({ from: 1, to: 2, seconds: 0, gate: null, instant: false });
    expect(model.upgrade?.cost.r1).toBeGreaterThanOrEqual(0);
  });

  it("a wall at the top of its ladder says so", () => {
    const context = contextOf({ buildings: [HALL(10), building(2, 17, 5)] });
    const model = panelModel(pick(context, 2), context);
    expect(model.upgrade).toBeNull();
    expect(model.maxed).toBe(true);
  });

  it("a level 1 Map Room at Town Hall 6 offers the move to Map Room 2 (no Instant) and opens Map Room 1", () => {
    const context = contextOf({ buildings: [HALL(6), building(2, 11, 1)] });
    const model = panelModel(pick(context, 2), context);
    expect(model).toMatchObject({
      upgrade: { from: 1, to: 2, seconds: 345_600, gate: null, instant: false },
      maxed: false,
      open: "map",
      openBlocked: null,
    });
  });

  it("a level 2 Map Room is Map Room 2: the map opens and the Map Room is at its top", () => {
    const context = contextOf({ buildings: [HALL(6), building(2, 11, 2)] });
    expect(panelModel(pick(context, 2), context)).toMatchObject({
      upgrade: null,
      maxed: true,
      open: "map",
      openBlocked: null,
    });
  });

  it("a player already on Map Room 2 (mr2upgraded) opens the map whatever the Map Room says", () => {
    const context = contextOf({ buildings: [HALL(6), building(2, 11, 1)] });
    const moved = { ...context, save: { ...context.save, flags: { mr2upgraded: 1 } } };
    expect(panelModel(pick(context, 2), moved).openBlocked).toBeNull();
  });

  it("the Map Room below Town Hall 6 opens Map Room 1 (#162); the move to Map Room 2 waits for Town Hall 6", () => {
    const context = contextOf({ buildings: [HALL(1), building(2, 11, 1)] });
    const model = panelModel(pick(context, 2), context);
    expect(model.openBlocked).toBeNull();
    expect(model.upgrade?.gate).toEqual({ reason: "townHall", have: 1, need: 6 });
  });

  it("a Map Room still on its first build has no map yet", () => {
    const context = contextOf({ buildings: [HALL(1), building(2, 11, 1, { cB: 900 })] });
    expect(panelModel(pick(context, 2), context).openBlocked).toBe("The map opens when the Map Room is built.");
  });

  it("a running Map Room upgrade has Cancel but no Shiny speed-ups", () => {
    const context = contextOf({ buildings: [HALL(6), building(2, 11, 1, { cU: 1000, cL: 345_600 })] });
    const job = panelModel(pick(context, 2), context).job;
    expect(job).toMatchObject({ kind: "upgrade", finish: null, minusOne: null, minusTwo: null });
    expect(job?.cancel).not.toBeNull();
  });

  it("the Yard Planner opens the planner", () => {
    const context = contextOf({ buildings: [HALL(5), building(2, 10, 1)] });
    const model = panelModel(pick(context, 2), context);
    expect(model.open).toBe("planner");
    // One level only.
    expect(model.maxed).toBe(true);
  });

  it("each monster building opens its tab of the Monsters screen (D4)", () => {
    const context = contextOf({
      buildings: [
        HALL(6),
        building(2, 8, 1),
        building(3, 13, 1),
        building(4, 16, 1),
        building(5, 15, 1),
        building(6, 26, 1),
        building(7, 116, 1),
      ],
    });
    const tabs = [2, 3, 4, 5, 6, 7].map((id) => {
      const model = panelModel(pick(context, id), context);
      expect(model.open).toBe("monsters");
      return model.monstersTab;
    });
    expect(tabs).toEqual(["unlock", "hatch", "hatch", "housing", "train", "lab"]);
  });

  it("a monster building still on its first build opens no working window (#281)", () => {
    const context = contextOf({
      buildings: [
        HALL(6),
        building(2, 8, 0, { cB: 600 }),
        building(3, 13, 0, { cB: 600 }),
        building(4, 15, 0, { cB: 600 }),
        building(5, 26, 0, { cB: 600 }),
        building(6, 116, 0, { cB: 600 }),
      ],
    });
    for (const id of [2, 3, 4, 5, 6]) {
      const model = panelModel(pick(context, id), context);
      expect(model.open).toBeNull();
      // The job (its construction info) is offered instead.
      expect(model.job?.kind).toBe("build");
    }
  });

  it("a built Juicer, Bunker, Champion Cage or Chamber opens its Monsters tab; one still being built does not (owner, 12 Nov 2026)", () => {
    for (const [type, tab] of [
      [9, "housing"],
      [22, "housing"],
      [114, "champion"],
      [119, "champion"],
    ] as const) {
      const context = contextOf({
        buildings: [HALL(6), building(2, type, 1), building(3, type, 0, { cB: 600 })],
      });
      expect(panelModel(pick(context, 2), context)).toMatchObject({ open: "monsters", monstersTab: tab });
      expect(panelModel(pick(context, 3), context).open).toBeNull();
    }
  });

  it("no other building names a Monsters tab", () => {
    const context = contextOf({ buildings: [HALL(6), building(2, 20, 4), building(3, 11, 1)] });
    for (const id of [2, 3]) expect(panelModel(pick(context, id), context).monstersTab).toBeNull();
  });

  it("a decoration offers nothing", () => {
    const context = contextOf({ buildings: [HALL(5), building(2, 55, 1)] });
    expect(panelModel(pick(context, 2), context)).toMatchObject({
      upgrade: null,
      maxed: false,
      job: null,
      open: null,
      batch: false,
    });
  });

  it("an upgrading building shows its job with speed-ups and Cancel instead of Upgrade", () => {
    const context = contextOf({ buildings: [HALL(5), building(2, 20, 4, { cU: 5_400 })] });
    const model = panelModel(pick(context, 2), context);
    expect(model.upgrade).toBeNull();
    expect(model.job).toMatchObject({ kind: "upgrade", to: 5, remaining: 5_400, total: 24_300 });
    expect(model.job?.cancel).not.toBeNull();
    expect(model.job?.finish?.item).toBe("SP4");
  });

  it("a building under construction has speed-ups and Cancel for its build price (§5.3)", () => {
    const context = contextOf({ buildings: [HALL(5), building(2, 20, 0, { cB: 20 })] });
    const job = panelModel(pick(context, 2), context).job;
    expect(job).toMatchObject({ kind: "build", to: 1 });
    // Cannon Tower costs[0]: 2,000 / 1,500 / 500.
    expect(job?.cancel).toEqual({
      refund: { r1: 2_000, r2: 1_500, r3: 500, r4: 0 },
      lost: { r1: 0, r2: 0, r3: 0, r4: 0 },
    });
    expect(job?.finish?.item).toBe("SP1");
  });

  it("a fortify countdown shows its clock, speed-ups and a stop button", () => {
    const context = contextOf({ buildings: [HALL(5), building(2, 20, 4, { cF: 600 })] });
    const job = panelModel(pick(context, 2), context).job;
    expect(job?.kind).toBe("fortify");
    expect(job?.finish).not.toBeNull();
    expect(job?.minusOne).not.toBeNull();
    expect(job?.cancel?.refund).toEqual({ r1: 50_000, r2: 37_500, r3: 12_500, r4: 0 });
  });
});

describe("jobOffer: speed-ups by time left", () => {
  const at = (seconds: number, credits = 1_000, extra: Partial<BuildingData> = {}) => {
    const context = contextOf({
      buildings: [HALL(5), building(2, 20, 4, { cU: seconds, ...extra })],
      credits,
    });
    const job = jobOffer(pick(context, 2), context);
    if (!job) throw new Error("no job");
    return job;
  };

  it("90 minutes: Finish now at the time price, −1 h yes, −2 h no", () => {
    const job = at(5_400);
    // timeCost(5400) = min(ceil(5400 × 20 / 3600), trunc(sqrt(5400 × 0.8))) = min(30, 65).
    expect(job.finish).toEqual({ item: "SP4", price: 30, free: 0, unused: 0, blocked: null });
    expect(job.minusOne).toEqual({ item: "SP2", price: 20, free: 0, unused: 0, blocked: null });
    expect(job.minusTwo).toEqual({ item: "SP3", price: 40, free: 0, unused: 0, blocked: "tooShort" });
  });

  it("24 hours: Finish now costs 262 (the design's worked example)", () => {
    expect(at(86_400).finish?.price).toBe(262);
  });

  it("five minutes or less: the finish is free (SP1) and the hour items are refused", () => {
    const job = at(200);
    expect(job.finish).toEqual({ item: "SP1", price: 0, free: 0, unused: 0, blocked: null });
    expect(job.minusOne?.blocked).toBe("tooShort");
  });

  it("not enough Shiny blocks the paid ones", () => {
    const job = at(5_400, 25);
    expect(job.finish?.blocked).toBe("credits");
    expect(job.minusOne?.blocked).toBeNull();
  });

  it("a free speed-up held from an event costs nothing, even without Shiny", () => {
    const context = contextOf({
      buildings: [HALL(5), building(2, 20, 4, { cU: 9_000 })],
      credits: 0,
      storedata: { BEW: { q: 4 }, FREESP2: { q: 2 } },
    });
    const job = jobOffer(pick(context, 2), context);
    expect(job?.minusOne).toEqual({ item: "SP2", price: 0, free: 2, unused: 0, blocked: null });
    expect(job?.minusTwo).toEqual({ item: "SP3", price: 40, free: 0, unused: 0, blocked: "credits" });
  });

  /** A job `seconds` from done in a yard holding free SP2s and SP3s. */
  const heldAt = (seconds: number, credits = 0) => {
    const context = contextOf({
      buildings: [HALL(5), building(2, 20, 4, { cU: seconds })],
      credits,
      storedata: { FREESP2: { q: 2 }, FREESP3: { q: 1 } },
    });
    const job = jobOffer(pick(context, 2), context);
    if (!job) throw new Error("no job");
    return job;
  };

  it("a held −1 h / −2 h finishes a shorter job, with the minutes it loses (patch 6.3)", () => {
    const job = heldAt(1_500);
    expect(job.minusOne).toEqual({ item: "SP2", price: 0, free: 2, unused: 2_100, blocked: null });
    expect(job.minusTwo).toEqual({ item: "SP3", price: 0, free: 1, unused: 5_700, blocked: null });
  });

  it("a held −2 h at 90 minutes loses 30; a held −1 h takes its hour as before", () => {
    const job = heldAt(5_400);
    expect(job.minusOne).toMatchObject({ unused: 0, blocked: null });
    expect(job.minusTwo).toMatchObject({ unused: 1_800, blocked: null });
  });

  it("a held one at five minutes or less stays put: the finish is free", () => {
    const job = heldAt(300);
    expect(job.finish?.item).toBe("SP1");
    expect(job.minusOne).toMatchObject({ unused: 0, blocked: "tooShort" });
    expect(job.minusTwo).toMatchObject({ unused: 0, blocked: "tooShort" });
  });

  it("in the Inferno, the account's held −1 h finishes a short job; a bought one still waits for an hour (owner, 9 Dec 2026)", () => {
    // An Inferno Cannon 25 minutes from done; the yard is served with the main yard's count.
    const job = (storedata: BaseLoadResponse["storedata"]) => {
      const context = contextOf({
        type: "inferno",
        buildings: [building(1, 14, 2), building(6, 130, 1, { cU: 1_500 })],
        credits: 0,
        storedata,
      });
      return jobOffer(pick(context, 6), context);
    };
    expect(job({ BEW: { q: 2 }, FREESP2: { q: 2 } })?.minusOne).toEqual({
      item: "SP2",
      price: 0,
      free: 2,
      unused: 2_100,
      blocked: null,
    });
    expect(job({ BEW: { q: 2 } })?.minusOne).toMatchObject({ price: 20, free: 0, blocked: "tooShort" });
  });

  it("a bought −1 h is still not offered under an hour", () => {
    expect(at(1_500).minusOne).toEqual({ item: "SP2", price: 20, free: 0, unused: 0, blocked: "tooShort" });
  });

  it("a damaged building's countdown is paused and every speed-up with it", () => {
    const job = at(5_400, 1_000, { hp: 100 });
    expect(job.paused).toBe(true);
    expect(job.finish?.blocked).toBe("paused");
    expect(job.minusOne?.blocked).toBe("paused");
  });

  it("measures progress against the job's stored length, else the table's time (#136)", () => {
    // Cannon L4 → L5: 24,300 s by the table, 19,440 s under Sharper Tools.
    expect(at(19_440, 1_000, { cL: 19_440 })).toMatchObject({ remaining: 19_440, total: 19_440 });
    expect(at(19_440).total).toBe(24_300);
  });

  it("counts the time left down with the clock", () => {
    const context = contextOf({
      buildings: [HALL(5), building(2, 20, 4, { cU: 5_400 })],
      now: T0 + 400,
    });
    expect(jobOffer(pick(context, 2), context)?.remaining).toBe(5_000);
  });
});

describe("cancelOffer: the refund", () => {
  it("is the step's full cost when it fits", () => {
    const context = contextOf({ buildings: [HALL(5), building(2, 20, 4, { cU: 5_400 })] });
    expect(cancelOffer(pick(context, 2), context)).toEqual({
      refund: { r1: 1_250_000, r2: 937_500, r3: 312_500, r4: 0 },
      lost: { r1: 0, r2: 0, r3: 0, r4: 0 },
    });
  });

  it("is clamped to the storage cap, and says what does not fit", () => {
    const context = contextOf({
      buildings: [HALL(5), building(2, 20, 4, { cU: 5_400 })],
      resources: { r1: 1_000_000, r2: 0, r3: 0, r4: 0 },
      caps: { r1: 2_000_000, r2: 5e8, r3: 5e8, r4: 5e8 },
    });
    expect(cancelOffer(pick(context, 2), context)).toEqual({
      refund: { r1: 1_000_000, r2: 937_500, r3: 312_500, r4: 0 },
      lost: { r1: 250_000, r2: 0, r3: 0, r4: 0 },
    });
  });

  it("before the caps are known, promises the full cost", () => {
    const context = contextOf({
      buildings: [HALL(5), building(2, 20, 4, { cU: 5_400 })],
      caps: null,
    });
    expect(cancelOffer(pick(context, 2), context).lost).toEqual({ r1: 0, r2: 0, r3: 0, r4: 0 });
  });
});

describe("Builder's Weekend (game/weekend.ts)", () => {
  const BUILDERS: WeekendRun = {
    id: "builders",
    title: "Builder's Weekend",
    line: "Upgrades cost 30% less",
    percent: 30,
    key: "2026-11-14",
    startsAt: T0 - 60,
    endsAt: T0 + 3_600,
    announceAt: T0 - 86_460,
    forced: false,
  };
  afterEach(() => resetWeekend());

  it("the upgrade costs 30% less, rounded up, with the full price kept", () => {
    setWeekend({ active: BUILDERS, next: null });
    const context = contextOf({ buildings: [HALL(5), building(2, 20, 4)] });
    const offer = upgradeOffer(pick(context, 2), context);
    expect(offer).toMatchObject({
      cost: { r1: 875_000, r2: 656_250, r3: 218_750, r4: 0 },
      weekendOff: 30,
      fullCost: { r1: 1_250_000, r2: 937_500, r3: 312_500, r4: 0 },
    });
  });

  it("the shortfall is against the lower price", () => {
    setWeekend({ active: BUILDERS, next: null });
    const context = contextOf({
      buildings: [HALL(5), building(2, 20, 4)],
      resources: { r1: 875_000, r2: 656_250, r3: 218_750, r4: 0 },
    });
    expect(upgradeOffer(pick(context, 2), context)?.gate).toBeNull();
  });

  it("not running (ended, or another event): the full price, no weekendOff", () => {
    setWeekend({ active: { ...BUILDERS, endsAt: T0 }, next: null });
    const context = contextOf({ buildings: [HALL(5), building(2, 20, 4)] });
    const offer = upgradeOffer(pick(context, 2), context);
    expect(offer?.cost).toEqual({ r1: 1_250_000, r2: 937_500, r3: 312_500, r4: 0 });
    expect(offer).not.toHaveProperty("weekendOff");

    setWeekend({ active: { ...BUILDERS, id: "study" }, next: null });
    expect(upgradeOffer(pick(context, 2), context)).not.toHaveProperty("weekendOff");
  });

  it("cancel gives back what was paid (wd), even after the weekend", () => {
    const context = contextOf({ buildings: [HALL(5), building(2, 20, 4, { cU: 5_400, wd: 30 })] });
    expect(cancelOffer(pick(context, 2), context).refund).toEqual({ r1: 875_000, r2: 656_250, r3: 218_750, r4: 0 });
  });

  it("Fortify costs 30% less too, and its shortfall is against the lower price (owner, 7 Nov)", () => {
    setWeekend({ active: BUILDERS, next: null });
    const context = contextOf({
      buildings: [HALL(5), building(2, 20, 4)],
      resources: { r1: 35_000, r2: 26_250, r3: 8_750, r4: 0 },
    });
    expect(fortifyOffer(pick(context, 2), context)).toMatchObject({
      cost: { r1: 35_000, r2: 26_250, r3: 8_750, r4: 0 },
      weekendOff: 30,
      fullCost: { r1: 50_000, r2: 37_500, r3: 12_500, r4: 0 },
      gate: null,
    });
  });

  it("Fortify outside the weekend: the full price, no weekendOff", () => {
    const context = contextOf({ buildings: [HALL(5), building(2, 20, 4)] });
    const offer = fortifyOffer(pick(context, 2), context);
    expect(offer?.cost).toEqual({ r1: 50_000, r2: 37_500, r3: 12_500, r4: 0 });
    expect(offer).not.toHaveProperty("weekendOff");
  });

  it("a weekend fortify's cancel gives back what was paid (wd)", () => {
    const paid = contextOf({ buildings: [HALL(5), building(2, 20, 4, { cF: 5_400, wd: 30 })] });
    expect(cancelOffer(pick(paid, 2), paid).refund).toEqual({ r1: 35_000, r2: 26_250, r3: 8_750, r4: 0 });
    const full = contextOf({ buildings: [HALL(5), building(2, 20, 4, { cF: 5_400 })] });
    expect(cancelOffer(pick(full, 2), full).refund).toEqual({ r1: 50_000, r2: 37_500, r3: 12_500, r4: 0 });
  });
});

describe("on an outpost (outposts WP5)", () => {
  const CORE = building(1, 112, 1);

  it("prices the next level from the outpost table, the core standing in for the hall", () => {
    const context = contextOf({ type: "outpost", buildings: [CORE, building(2, 20, 1)] });
    const step = costOf(20, 1, "outpost");
    expect(step).not.toEqual(costOf(20, 1));
    const offer = upgradeOffer(pick(context, 2), context);
    expect(offer?.gate).toBeNull();
    expect(offer?.cost).toEqual({ r1: step?.[0], r2: step?.[1], r3: step?.[2], r4: step?.[3] });
  });

  it("offers no Recycle, and no Cancel on a building still under construction", () => {
    const building2 = building(2, 20, 0, { cB: 600 });
    const upgrading = building(3, 21, 1, { cU: 600 });
    const outpost = contextOf({ type: "outpost", buildings: [CORE, building2, upgrading] });
    expect(panelModel(pick(outpost, 3), outpost).recycle).toBeNull();
    expect(jobOffer(pick(outpost, 2), outpost)?.cancel).toBeNull();
    // Cancelling an upgrade stays, as in Flash.
    expect(jobOffer(pick(outpost, 3), outpost)?.cancel).not.toBeNull();

    const main = contextOf({ buildings: [HALL(5), building2, upgrading] });
    expect(panelModel(pick(main, 3), main).recycle).not.toBeNull();
    expect(jobOffer(pick(main, 2), main)?.cancel).not.toBeNull();
  });
});

describe("fortifying on an outpost (#191)", () => {
  const CORE = building(1, 112, 1);

  it("offers the core's next step from the outpost's fortify ladder", () => {
    const context = contextOf({ type: "outpost", buildings: [CORE] });
    expect(fortifyOffer(pick(context, 1), context)).toMatchObject({
      from: 0,
      to: 1,
      max: 4,
      cost: { r1: 250_000, r2: 50_000, r3: 25_000, r4: 0 },
      seconds: 4 * 3_600,
      gate: null,
      maxed: false,
    });
  });

  it("waits for the one worker, and is fully fortified at F4", () => {
    const busy = contextOf({ type: "outpost", buildings: [CORE, building(2, 20, 1, { cU: 600 })] });
    expect(fortifyOffer(pick(busy, 1), busy)?.gate).toMatchObject({ reason: "workers", total: 1, busy: 1 });
    const done = contextOf({ type: "outpost", buildings: [building(1, 112, 1, { fort: 4 })] });
    expect(fortifyOffer(pick(done, 1), done)).toMatchObject({ maxed: true, max: 4 });
  });

  it("a running fortification can be sped up and stopped for the step's price", () => {
    const context = contextOf({ type: "outpost", buildings: [building(1, 112, 1, { fort: 1, cF: 7_200 })] });
    const job = jobOffer(pick(context, 1), context);
    expect(job?.kind).toBe("fortify");
    expect(job?.minusOne).not.toBeNull();
    expect(job?.cancel?.refund).toEqual({ r1: 500_000, r2: 500_000, r3: 500_000, r4: 0 });
  });
});

describe("fortifying on the home yard", () => {
  const rich = { r1: 50_000_000, r2: 50_000_000, r3: 50_000_000, r4: 0 };

  it("offers a tower F1 from the home ladder once the Town Hall is level 5", () => {
    const context = contextOf({ buildings: [HALL(5), building(2, 20, 4)], resources: rich });
    expect(fortifyOffer(pick(context, 2), context)).toMatchObject({
      from: 0,
      to: 1,
      max: 4,
      cost: { r1: 50_000, r2: 37_500, r3: 12_500, r4: 0 },
      gate: null,
      maxed: false,
    });
  });

  it("gates each step on the Town Hall level: 5, 6, 7 and 8", () => {
    const gateOf = (hall: number, fort: number) => {
      const context = contextOf({
        buildings: [HALL(hall), building(2, 20, 4, { fort })],
        resources: rich,
      });
      return fortifyOffer(pick(context, 2), context)?.gate ?? null;
    };
    expect(gateOf(4, 0)).toMatchObject({ reason: "townHall", need: 5 });
    expect(gateOf(5, 0)).toBeNull();
    expect(gateOf(5, 1)).toMatchObject({ reason: "townHall", need: 6 });
    expect(gateOf(7, 2)).toBeNull();
    expect(gateOf(7, 3)).toMatchObject({ reason: "townHall", need: 8 });
    expect(gateOf(8, 3)).toBeNull();
  });

  it("offers the silo and the Town Hall, but not walls, harvesters or housing", () => {
    const offers = (type: number) => {
      const context = contextOf({ buildings: [HALL(5), building(2, type, 2)], resources: rich });
      return fortifyOffer(pick(context, 2), context);
    };
    expect(offers(6)).not.toBeNull();
    expect(offers(14)).not.toBeNull();
    for (const type of [17, 1, 15, 22]) expect(offers(type)).toBeNull();
  });

  it("has no offer while a job runs, and is maxed at F4", () => {
    const busy = contextOf({ buildings: [HALL(5), building(2, 20, 4, { cU: 600 })], resources: rich });
    expect(fortifyOffer(pick(busy, 2), busy)).toBeNull();
    const done = contextOf({ buildings: [HALL(8), building(2, 20, 4, { fort: 4 })], resources: rich });
    expect(fortifyOffer(pick(done, 2), done)).toMatchObject({ maxed: true, max: 4 });
  });
});

describe("panelModel: the Wild Monster Baiter (#126)", () => {
  it("opens a practice attack from a built Baiter at full health and idle", () => {
    const context = contextOf({ buildings: [HALL(5), building(2, 19, 3)] });
    expect(panelModel(pick(context, 2), context)).toMatchObject({ open: "baiter", openBlocked: null });
  });

  it("says why not while it is damaged or on a job (BUILDINGINFO.as:97-127)", () => {
    const damaged = contextOf({ buildings: [HALL(5), building(2, 19, 3)], health: { "2": 100 } });
    expect(panelModel(pick(damaged, 2), damaged).openBlocked).toBe("Repair the Baiter to run a test attack.");
    const busy = contextOf({ buildings: [HALL(5), building(2, 19, 3, { cU: 600 })] });
    expect(panelModel(pick(busy, 2), busy).openBlocked).toBe("The Baiter can run a test attack once its job is done.");
  });

  it("is not offered for a foundation", () => {
    const context = contextOf({ buildings: [HALL(5), building(2, 19, 0, { cB: 600 })] });
    expect(panelModel(pick(context, 2), context).open).toBeNull();
  });
});

describe("panelModel: the General Store (§8.2)", () => {
  it("opens the Shop once built, in a main yard and an outpost", () => {
    const main = contextOf({ buildings: [HALL(5), building(2, 12, 1)] });
    expect(panelModel(pick(main, 2), main).open).toBe("shop");
    const outpost = contextOf({ type: "outpost", buildings: [building(2, 12, 1)] });
    expect(panelModel(pick(outpost, 2), outpost).open).toBe("shop");
  });

  it("is not offered for a foundation", () => {
    const context = contextOf({ buildings: [HALL(5), building(2, 12, 0, { cB: 600 })] });
    expect(panelModel(pick(context, 2), context).open).toBeNull();
  });
});

describe("panelModel: the Observatory (alliances, beta 7)", () => {
  it("opens the alliance window once built", () => {
    const context = contextOf({ buildings: [HALL(5), building(2, 150, 1)] });
    expect(panelModel(pick(context, 2), context).open).toBe("alliance");
  });

  it("is not offered for a foundation", () => {
    const context = contextOf({ buildings: [HALL(5), building(2, 150, 0, { cB: 600 })] });
    expect(panelModel(pick(context, 2), context).open).toBeNull();
  });
});

describe("randomMoveOffer: Move to a random spot (#366)", () => {
  const DAY = 24 * 60 * 60;
  const onMapRoom2 = (save: Partial<BaseLoadResponse> = {}, type?: string): PanelContext => {
    const context = contextOf({ buildings: [HALL(6), building(2, 11, 2)], ...(type ? { type } : {}) });
    return {
      ...context,
      save: { ...context.save, homebase: [241, 207], outposts: [[241, 208, "a"], [243, 210, "b"]], ...save },
    };
  };

  it("is offered on a Map Room 2 main yard's Map Room, with the outposts it loses", () => {
    const context = onMapRoom2();
    expect(randomMoveOffer(pick(context, 2), context)).toEqual({ outposts: 2, wait: 0, blocked: null });
    expect(panelModel(pick(context, 2), context).randomMove).toEqual({ outposts: 2, wait: 0, blocked: null });
  });

  it("is not offered on any other building", () => {
    const context = onMapRoom2();
    expect(randomMoveOffer(pick(context, 1), context)).toBeNull();
  });

  it("is not offered before Map Room 2, or without a home cell", () => {
    const mr1 = contextOf({ buildings: [HALL(6), building(2, 11, 1)] });
    expect(randomMoveOffer(pick(mr1, 2), { ...mr1, save: { ...mr1.save, homebase: [1, 2] } })).toBeNull();
    const placed = onMapRoom2();
    const { homebase: _dropped, ...unplaced } = placed.save;
    const homeless = { ...placed, save: unplaced as BaseLoadResponse };
    expect(randomMoveOffer(pick(homeless, 2), homeless)).toBeNull();
  });

  it("is not offered on an outpost", () => {
    const context = onMapRoom2({}, "outpost");
    expect(context.yard.kind).toBe("outpost");
    expect(randomMoveOffer(pick(context, 2), context)).toBeNull();
  });

  it("inside the week after a move, says when it opens again", () => {
    const context = onMapRoom2({ randommoveat: T0 - 2 * DAY });
    expect(randomMoveOffer(pick(context, 2), context)).toEqual({
      outposts: 2,
      wait: 5 * DAY,
      blocked: "Available again in 5 days.",
    });
    const later = onMapRoom2({ randommoveat: T0 - 7 * DAY });
    expect(randomMoveOffer(pick(later, 2), later)?.blocked).toBeNull();
  });
});

/**
 * A main-yard Quake Tower (Inferno WP 6.1): its upgrade reads the Inferno
 * Under Hall and the Inferno purse, as `planOneUpgrade` does. Level 1 to 2
 * costs 1,250,000 / 750,000 / 500,000 Inferno and needs Under Hall 1.
 */
describe("upgradeOffer and cancelOffer: a main-yard Inferno building", () => {
  const QUAKE = 129;
  const PURSE = { r1: 5e6, r2: 5e6, r3: 5e6, r4: 5e6, r1max: 6e6, r2max: 6e6, r3max: 6e6, r4max: 6e6 };
  const stateOf = (underHall: number) =>
    ({
      now: T0,
      cave: { shown: true, level: 5, maxLevel: 5 },
      emergence: { lastAt: null, nextAt: null, done: true },
      descent: { level: 14, destroyed: [], passed: true },
      hasYard: true,
      underHall,
      korathNotice: false,
      raised: null,
    }) as unknown as BaseLoadResponse["infernostate"];
  const quakeYard = (underHall: number, extra: Partial<Fixture> = {}) =>
    contextOf({
      buildings: [HALL(9), building(2, QUAKE, 1)],
      infernostate: stateOf(underHall),
      iresources: PURSE,
      ...extra,
    });

  it("no Under Hall: underHall {have 0, need 1}, Instant too", () => {
    const context = quakeYard(0);
    const offer = upgradeOffer(pick(context, 2), context);
    expect(offer).toMatchObject({ inferno: true, gate: { reason: "underHall", have: 0, need: 1 } });
    expect(offer?.instantGate).toEqual({ reason: "underHall", have: 0, need: 1 });
  });

  it("with an Under Hall, priced from the purse: the surface's resources are not counted", () => {
    const context = quakeYard(1, { resources: { r1: 0, r2: 0, r3: 0, r4: 0 } });
    const offer = upgradeOffer(pick(context, 2), context);
    expect(offer).toMatchObject({ gate: null, cost: { r1: 1_250_000, r2: 750_000, r3: 500_000, r4: 0 } });

    const poor = quakeYard(1, { iresources: { ...PURSE, r2: 0 } });
    expect(upgradeOffer(pick(poor, 2), poor)?.gate).toEqual({
      reason: "shortfall",
      shortfall: { r1: 0, r2: 750_000, r3: 0, r4: 0 },
      overCap: false,
    });
  });

  it("a cancelled upgrade's refund fits the purse's caps", () => {
    const context = quakeYard(1, {
      buildings: [HALL(9), building(2, QUAKE, 1, { cU: 100, cL: 86_400 } as Partial<BuildingData>)],
    });
    // The Quake Tower's step back up to the 6,000,000 cap: 1,000,000 Bone fits of 1,250,000.
    expect(cancelOffer(pick(context, 2), context)).toEqual({
      refund: { r1: 1_000_000, r2: 750_000, r3: 500_000, r4: 0 },
      lost: { r1: 250_000, r2: 0, r3: 0, r4: 0 },
    });
  });
});
