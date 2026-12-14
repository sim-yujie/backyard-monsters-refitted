import { describe, expect, test } from "bun:test";
import { hatchCost, hatchTime, housingSpace } from "../../game-data/monsterCatalogue.js";
import { ClientSafeError } from "../../middleware/clientSafeError.js";
import type { BuildingData } from "../../types/BuildingData.js";
import type { JsonObject } from "../../types/JsonObject.js";
import {
  freeHousing,
  planHatcheryAdd,
  planHatcheryClear,
  planHatcheryFinish,
  planHatcheryRemove,
  type HatcherySave,
} from "./hatchery.js";
import { NO_INFERNO_ROSTER, rosterOf, type InfernoRoster } from "./hccInferno.js";
import { planPresetSave, planPresetSend, readPresets } from "./hccPresets.js";
import { simulateProduction } from "./production.js";

/**
 * Inferno monsters in the main yard's HCC (owner, 13 Dec 2026,
 * `hccInferno.ts`). Numbers off the catalogue, checked first:
 *
 * - IC1 Spurtz: 500 / 1,000 / 2,000 Magma at Inferno Academy 1 / 2 / 3;
 *   15 / 10 / 8 s; 15 space.
 * - IC2 Zagnoid: 2,500 Magma at 1. C1 Pokey: 250 goo at 1.
 */

const NOW = 1_800_000_000;
const HALL = 14;
const HATCHERY = 13;
const HCC = 16;
const HOUSING = 15;
const SILO = 6;
const CORE = 112;

const at = (t: number, l: number, extra: Partial<BuildingData> = {}) => ({ t, x: 0, y: 0, l, ...extra }) as BuildingData;

type Yard = HatcherySave & { hccpresets?: JsonObject | null };

/** Both hatcheries busy with a long C4, so a test's queue stays in the HCC. */
const busy = (hcc: unknown[] = []): JsonObject => ({
  saved: NOW,
  housed: {},
  h: [
    ["C4", 90, [], 1],
    ["C4", 90, [], 1],
  ],
  hid: [1, 2],
  hstage: [1, 1],
  hcc,
});

/** Descent beaten; Spurtz at Inferno Academy 3, Zagnoid at 1. */
const ROSTER: InfernoRoster = { descentPassed: true, levels: { IC1: 3, IC2: 1 } };

/** A main yard with an HCC (level `level`), 10M goo and a purse of 50,000 Magma (cap 60,000). */
const mainOf = (overrides: Partial<Yard> = {}, level = 1): Yard => ({
  type: "main",
  buildingdata: {
    "0": { ...at(HALL, 8), id: 0 },
    "1": { ...at(HATCHERY, 3), id: 1 },
    "2": { ...at(HATCHERY, 3), id: 2 },
    "3": { ...at(SILO, 10), id: 3 },
    "4": { ...at(HOUSING, 6), id: 4 },
    "6": { ...at(HCC, level), id: 6 },
  },
  buildinghealthdata: {},
  resources: { r1: 0, r2: 0, r3: 0, r4: 10_000_000 },
  iresources: { r1: 0, r2: 0, r3: 0, r4: 50_000, r1max: 60_000, r2max: 60_000, r3max: 60_000, r4max: 60_000 },
  monsters: busy(),
  lockerdata: { C1: { t: 2 }, C2: { t: 2 }, C4: { t: 2 } },
  academy: { C1: { level: 1 }, C2: { level: 1 }, C4: { level: 1 } },
  storedata: {},
  infernoRoster: ROSTER,
  ...overrides,
});

const refusal = (run: () => unknown): [number, unknown] => {
  try {
    run();
  } catch (err) {
    if (err instanceof ClientSafeError) return [err.status, (err.data as Record<string, unknown>).reason];
    throw err;
  }
  throw new Error("expected a refusal");
};

test("the catalogue numbers this file relies on", () => {
  expect([1, 2, 3].map((level) => hatchCost("IC1", level))).toEqual([500, 1000, 2000]);
  expect([1, 2, 3].map((level) => hatchTime("IC1", level))).toEqual([15, 10, 8]);
  expect(housingSpace("IC1", 3)).toBe(15);
  expect(hatchCost("IC2", 1)).toBe(2500);
});

describe("rosterOf", () => {
  test("every Strongbox unlock, Spurtz always, at its Inferno Academy level", () => {
    const roster = rosterOf(true, {
      lockerdata: { IC2: { t: 2 }, IC3: { t: 1, s: NOW, e: NOW + 60 }, C1: { t: 2 } },
      academy: { IC1: { level: 4 }, IC2: { level: 2 }, C1: { level: 6 } },
    });
    expect(roster).toEqual({ descentPassed: true, levels: { IC1: 4, IC2: 2 } });
  });

  test("nothing before the Descent, or without an Inferno yard", () => {
    expect(rosterOf(false, { lockerdata: { IC2: { t: 2 } } })).toEqual({ descentPassed: false, levels: {} });
    expect(rosterOf(true, null)).toEqual({ descentPassed: true, levels: {} });
  });

  test("an Inferno monster added to the catalogue later shows once unlocked (data-driven)", () => {
    // Every catalogue IC id that is unlocked is listed; ids the catalogue
    // does not know (Gobbard before feat/pit-core merges) are not.
    const roster = rosterOf(true, { lockerdata: { IC8: { t: 2 }, IC99: { t: 2 } }, academy: {} });
    expect(Object.keys(roster.levels).sort()).toEqual(["IC1", "IC8"]);
  });
});

describe("hatchery/add, Inferno monsters on the main yard", () => {
  test("into the HCC at the Inferno Academy level, paid in Magma from the purse", () => {
    const plan = planHatcheryAdd(mainOf(), "hcc", "IC1", 3, NOW);
    expect(plan.report).toMatchObject({ added: 3, stoppedBy: null, cost: { r4: 0 }, magma: 3 * 2000 });
    expect(plan.slices?.monsters?.hcc).toEqual([["IC1", 3, 3]]);
    expect(plan.slices?.iresources).toMatchObject({ r4: 50_000 - 6000, r4max: 60_000 });
    expect("debit" in plan ? plan.debit : undefined).toBeUndefined();
    expect((plan.report as { purse?: { r4: number } }).purse?.r4).toBe(44_000);
  });

  test("short of Magma it stops there, goo or not; with none it adds nothing", () => {
    const low = mainOf({ iresources: { r4: 5_000, r4max: 60_000 } });
    expect(planHatcheryAdd(low, "hcc", "IC1", 10, NOW).report).toMatchObject({ added: 2, stoppedBy: "goo", magma: 4000 });
    const none = planHatcheryAdd(mainOf({ iresources: { r4: 1_999 } }), "hcc", "IC1", 1, NOW);
    expect(none.report).toMatchObject({ added: 0, stoppedBy: "goo" });
    expect(none.slices).toBeUndefined();
  });

  test("refusals: Descent not beaten, locked, outpost, a hatchery's own queue, no HCC", () => {
    expect(refusal(() => planHatcheryAdd(mainOf({ infernoRoster: undefined }), "hcc", "IC1", 1, NOW))).toEqual([
      409,
      "infernoLocked",
    ]);
    expect(refusal(() => planHatcheryAdd(mainOf({ infernoRoster: NO_INFERNO_ROSTER }), "hcc", "IC1", 1, NOW))[1]).toBe(
      "infernoLocked"
    );
    expect(refusal(() => planHatcheryAdd(mainOf(), "hcc", "IC4", 1, NOW))).toEqual([409, "locked"]);
    expect(refusal(() => planHatcheryAdd(mainOf(), "hcc", "IC99", 1, NOW))).toEqual([400, "badRequest"]);
    expect(refusal(() => planHatcheryAdd(mainOf(), 1, "IC1", 1, NOW))).toEqual([409, "infernoHcc"]);

    const outpost = mainOf({ type: "outpost" });
    outpost.buildingdata!["0"] = { ...at(CORE, 1), id: 0 };
    expect(refusal(() => planHatcheryAdd(outpost, "hcc", "IC1", 1, NOW))).toEqual([409, "infernoMainYard"]);

    const noHcc = mainOf();
    delete noHcc.buildingdata!["6"];
    expect(refusal(() => planHatcheryAdd(noHcc, "hcc", "IC1", 1, NOW))[1]).toBe("noHcc");
  });

  test("surface monsters are untouched: goo, the yard's own Locker", () => {
    const plan = planHatcheryAdd(mainOf(), "hcc", "C1", 2, NOW);
    expect(plan.report).toEqual({ hatchery: "hcc", monster: "C1", added: 2, requested: 2, stoppedBy: null, cost: { r4: 500 } });
    expect(plan.slices?.iresources).toBeUndefined();
  });
});

describe("remove and clear give the Magma back to the purse", () => {
  const queued = (overrides: Partial<Yard> = {}) =>
    mainOf({
      resources: { r1: 0, r2: 0, r3: 0, r4: 0 },
      ...overrides,
      monsters: busy([
        ["IC1", 4, 3],
        ["C1", 2, 1],
        ["IC2", 1, 1],
      ]),
    });

  test("remove: Magma at the paid level into the purse, no goo", () => {
    const plan = planHatcheryRemove(queued(), "hcc", 1, 3, NOW);
    expect(plan.report).toMatchObject({ monster: "IC1", removed: 3, refund: { r4: 0 }, magma: 6000 });
    expect(plan.slices.iresources).toMatchObject({ r4: 56_000 });
    expect(plan.credit).toEqual({ r4: 0 });
  });

  test("the refund stops at the purse's cap", () => {
    const nearlyFull = queued({ iresources: { r4: 55_000, r4max: 60_000 } });
    const plan = planHatcheryRemove(nearlyFull, "hcc", 1, "all", NOW);
    expect(plan.report).toMatchObject({ removed: 4, magma: 5_000 });
    expect(plan.slices.iresources).toMatchObject({ r4: 60_000 });
  });

  test("clear: goo for the surface stacks, Magma for the Inferno ones", () => {
    const plan = planHatcheryClear(queued(), "hcc", NOW);
    expect(plan.report).toMatchObject({ removed: { IC1: 4, C1: 2, IC2: 1 }, refund: { r4: 500 }, magma: 10_000 });
    expect(plan.credit).toEqual({ r4: 500 });
    expect(plan.slices.iresources).toMatchObject({ r4: 60_000 });
  });

  test("an Inferno monster in production cancelled from its hatchery refunds Magma", () => {
    const save = mainOf({
      monsters: { saved: NOW, housed: {}, h: [["IC1", 5, [], 3], ["C4", 90, [], 1]], hid: [1, 2], hstage: [1, 1], hcc: [] },
    });
    const plan = planHatcheryRemove(save, 1, 0, 1, NOW);
    expect(plan.report).toMatchObject({ monster: "IC1", magma: 2000, refund: { r4: 0 } });
  });
});

describe("hatching", () => {
  test("the catch-up hatches an Inferno monster at the level its stack was paid", () => {
    const { events } = simulateProduction(
      {
        monsters: { saved: NOW, housed: {}, h: [["", 0, []]], hid: [1], hstage: [0], hcc: [["IC1", 2, 3]] },
        hatcheries: [{ id: 1, workingFrom: NOW }],
        hccFrom: NOW,
        capacity: 1000,
        overdrive: [],
        // The main yard's `academy` may hold Flash's `IC…` entries at 1: not read.
        levels: { C1: 1, IC1: 1 },
      },
      NOW,
      NOW + 16
    );
    // Level 3: 8 s each, not level 1's 15.
    expect(events.map((event) => [event.kind, event.at - NOW])).toEqual([
      ["hatched", 8],
      ["hatched", 16],
    ]);
  });

  test("finish now houses queued Inferno monsters", () => {
    const save = mainOf({
      monsters: { saved: NOW, housed: {}, h: [["", 0, []], ["", 0, []]], hid: [1, 2], hstage: [0, 0], hcc: [["IC1", 4, 3]] },
    });
    const plan = planHatcheryFinish(save, "hcc", NOW);
    expect(plan.report.housed).toEqual({ IC1: 4 });
  });

  test("they take main-yard housing at their Inferno size (Balthazar 40, Spurtz 15)", () => {
    const empty = mainOf({ monsters: { saved: NOW, housed: {} } });
    const free = freeHousing(empty, {}, {}, NOW);
    expect(freeHousing(empty, { IC5: 2, IC1: 1 }, {}, NOW)).toBe(free - 2 * 40 - 15);
    // Whatever the main Academy says about an `IC…` id: the space is the catalogue's.
    expect(freeHousing(empty, { IC5: 1 }, { IC5: 1 }, NOW)).toBe(freeHousing(empty, { IC5: 1 }, { IC5: 3 }, NOW));
  });

  test("housing full: finish now refuses, and the catch-up keeps the hatched Spurtz waiting for room", () => {
    const empty = mainOf({ monsters: { saved: NOW, housed: {} } });
    const capacity = freeHousing(empty, {}, {}, NOW);
    // Pokeys (10 each) fill every space but 10: not enough for a Spurtz (15).
    const full = { C1: (capacity - 10) / 10 };
    const save = mainOf({
      monsters: { saved: NOW, housed: full, h: [["", 0, []], ["", 0, []]], hid: [1, 2], hstage: [0, 0], hcc: [["IC1", 4, 3]] },
    });
    expect(refusal(() => planHatcheryFinish(save, "hcc", NOW))).toEqual([409, "housingFull"]);

    const { events } = simulateProduction(
      {
        monsters: { saved: NOW, housed: {}, h: [["", 0, []]], hid: [1], hstage: [0], hcc: [["IC1", 2, 3]] },
        hatcheries: [{ id: 1, workingFrom: NOW }],
        hccFrom: NOW,
        capacity: 20,
        overdrive: [],
        levels: {},
      },
      NOW,
      NOW + 60
    );
    // One fits (15 of 20); the second hatches and waits.
    expect(events.map((event) => event.kind)).toEqual(["hatched", "stalled"]);
  });
});

describe("presets", () => {
  test("the main yard's list may hold Inferno monsters; an outpost's may not", () => {
    const plan = planPresetSave(mainOf(), undefined, 0, [["IC1", 5], ["C1", 10]], false);
    expect(plan.report.preset).toEqual([
      ["IC1", 5],
      ["C1", 10],
    ]);
    expect(readPresets(plan.slices.hccpresets).home[0]).toEqual([
      ["IC1", 5],
      ["C1", 10],
    ]);
    const outpost = mainOf({ type: "outpost" });
    outpost.buildingdata!["0"] = { ...at(CORE, 1), id: 0 };
    expect(refusal(() => planPresetSave(outpost, undefined, 0, [["IC1", 5]], false))).toEqual([400, "badRequest"]);
    // A stray Inferno id in the outposts' list is dropped on read.
    expect(readPresets({ out: [[["IC1", 5], ["C1", 2]]] } as unknown as JsonObject).out[0]).toEqual([["C1", 2]]);
  });

  test("send pays Magma for the Inferno stacks and goo for the rest; a locked one is skipped", () => {
    const save = mainOf({ hccpresets: { home: [[["IC1", 2], ["C1", 3], ["IC4", 1]]] } as unknown as JsonObject });
    const plan = planPresetSend(save, undefined, 0, false, NOW);
    expect(plan.report).toMatchObject({ added: 5, skipped: ["IC4"], cost: { r4: 750 }, magma: 4000, stoppedBy: null });
    expect(plan.slices?.monsters?.hcc).toEqual([
      ["IC1", 2, 3],
      ["C1", 3, 1],
    ]);
    expect(plan.slices?.iresources).toMatchObject({ r4: 46_000 });
    expect(plan.debit).toEqual({ r4: 750 });
  });

  test("before the Descent the Inferno stacks are skipped", () => {
    const save = mainOf({
      infernoRoster: NO_INFERNO_ROSTER,
      hccpresets: { home: [[["IC1", 2], ["C1", 3]]] } as unknown as JsonObject,
    });
    const plan = planPresetSend(save, undefined, 0, false, NOW);
    expect(plan.report).toMatchObject({ added: 3, skipped: ["IC1"] });
    expect(plan.slices?.iresources).toBeUndefined();
  });
});
