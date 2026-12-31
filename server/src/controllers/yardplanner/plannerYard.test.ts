import { beforeEach, describe, expect, mock, test } from "bun:test";
import { LockMode } from "@mikro-orm/core";
import type { Context } from "koa";
import type { KoaController } from "../../utils/KoaController.js";
import { COSTS } from "../../game-data/buildingCosts.js";
import { withClock } from "../../testing/clockSwitches.js";

/**
 * The Yard Planner routes on a Map Room 2 outpost (outposts WP3, issue #184):
 * Apply and the wall and trap batches act on the outpost the `baseid` names
 * and charge the main pool; saving and loading layouts is refused there.
 * Driven over an in-memory stand-in for the two rows. Also Apply's decoration
 * storage on the main yard (#128).
 */

type Row = Record<string, unknown>;

const USERID = 2503;
const OUTPOST_BASEID = "900";
const WORLD = "world-a";

let mainSave: Row;
let outpostSave: Row;
let locked: number[];
/** Keys `invalidateSightIfFlingerChanged` dropped (issue #329, #330 WP1). */
const redisDel = mock(async (_key: string) => 0);

const rows = () => [mainSave, outpostSave];
const matches = (row: Row, where: Row) => Object.entries(where).every(([key, value]) => row[key] === value);

const txEm = {
  // The bell's notices for what finished: not under test here.
  insertMany: async () => [],
  nativeDelete: async () => 0,
  getConnection: () => ({ execute: async () => [] }),
  findOne: async (_entity: unknown, where: Row, options?: { lockMode?: LockMode }) => {
    const row = rows().find((one) => matches(one, where)) ?? null;
    if (row && options?.lockMode === LockMode.PESSIMISTIC_WRITE) locked.push(row.basesaveid as number);
    return row;
  },
  flush: async () => {},
  // The main row's own catch-up (the trap re-arm) also reads the database: nothing there.
  tryFlush: async () => {},
  find: async () => [],
  execute: async () => [],
  createQueryBuilder: () => {
    const query = { select: () => query, where: () => query, execute: async () => [] };
    return query;
  },
};

mock.module("../../server.js", () => ({
  postgres: {
    em: {
      populate: async (user: Row) => {
        user.save = mainSave;
      },
      persist: () => {},
      flush: async () => {},
      transactional: async (run: (em: typeof txEm) => Promise<unknown>) => run(txEm),
    },
  },
  // `onPlannerYard` invalidates the Map Room 2 fog of war sight cache when a
  // batch moves the Flinger's level (issue #329, #330 WP1); none of the
  // layout/wall/trap batches below happen to, so most tests never call it.
  redis: { del: redisDel },
}));

const { onPlannerYard } = await import("./plannerYard.js");
const { applyLayout } = await import("./applyLayout.js");
const { upgradeWalls } = await import("./upgradeWalls.js");
const { saveLayout } = await import("./saveLayout.js");
const { rearmTraps } = await import("./rearmTraps.js");
const { MUSHROOM_TYPE, TROJAN_HORSE_TYPE } = await import("../../game-data/buildingFootprints.js");
const { overlaps, rectOf } = await import("../../services/yardplanner/layoutGeometry.js");
const { layoutRoute } = await import("./layoutRoute.js");
const { getLayouts } = await import("./getLayouts.js");
const { deleteLayout } = await import("./deleteLayout.js");
const { saveTemplate } = await import("./saveTemplate.js");
const { readLayouts } = await import("../../services/yardplanner/layoutStorage.js");

const now = () => Math.floor(Date.now() / 1000);

const run = async (
  controller: KoaController,
  body: Row,
  params: Row = {}
) => {
  const ctx = {
    authUser: { userid: USERID, shiny_locked: false },
    request: { body },
    params,
    query: {},
  } as unknown as Context;
  await layoutRoute(controller)(ctx, async () => {});
  return { status: ctx.status, body: ctx.body as Row };
};

const CORE = { id: 1, t: 112, X: 0, Y: -50, l: 1 };

beforeEach(() => {
  locked = [];
  redisDel.mockClear();
  mainSave = {
    basesaveid: 7,
    baseid: "7",
    userid: USERID,
    saveuserid: USERID,
    type: "main",
    mapversion: 1,
    worldid: WORLD,
    attackid: 0,
    attacks: [],
    savetime: now() - 10,
    credits: 0,
    points: "0",
    resources: { r1: 1_000_000, r2: 1_000_000, r3: 1_000_000, r4: 1_000_000 },
    buildingdata: { "0": { id: 0, t: 14, X: 0, Y: 0, l: 10 } },
    buildinghealthdata: {},
    storedata: {},
    mushrooms: { l: [], s: now() },
    outposts: [[241, 208, OUTPOST_BASEID]],
    savetemplate: {},
  };
  outpostSave = {
    basesaveid: 90,
    baseid: OUTPOST_BASEID,
    userid: USERID,
    saveuserid: USERID,
    type: "outpost",
    mapversion: 2,
    worldid: WORLD,
    attackid: 0,
    attacks: [],
    savetime: now() - 10,
    points: "0",
    resources: {},
    buildingdata: {
      "1": CORE,
      "2": { id: 2, t: 20, X: 150, Y: 150, l: 1 },
      "3": { id: 3, t: 17, X: -200, Y: 200, l: 1 },
    },
    buildinghealthdata: {},
    storedata: {},
    monsters: {},
    mushrooms: {},
  };
});

const layout = (nodes: Row[]) => JSON.stringify({ version: 2, expansion: 0, nodes });

describe("Apply on an outpost", () => {
  test("moves the outpost's buildings and starts no planned upgrade an old client sends", async () => {
    const data = layout([
      { id: 1, t: 112, x: 0, y: -50 },
      { id: 2, t: 20, x: 200, y: -200, plan: { level: 2, order: 0 } },
      { id: 3, t: 17, x: -200, y: 200 },
    ]);

    const answer = await run(applyLayout, { data, startUpgrades: 1, baseid: OUTPOST_BASEID });

    expect(answer.status).toBe(200);
    expect(locked).toEqual([7, 90]);
    const cannon = (outpostSave.buildingdata as Record<string, Row>)["2"]!;
    expect(cannon).toEqual({ id: 2, t: 20, X: 200, Y: -200, l: 1 });
    expect(mainSave.resources).toEqual({ r1: 1_000_000, r2: 1_000_000, r3: 1_000_000, r4: 1_000_000 });
    expect(answer.body.upgrades).toBeNull();
    expect(mainSave.buildingdata).toEqual({ "0": { id: 0, t: 14, X: 0, Y: 0, l: 10 } });
  });

  test("another player's outpost is refused 403", async () => {
    outpostSave.userid = 99;
    const answer = await run(applyLayout, { data: layout([]), baseid: OUTPOST_BASEID });
    expect(answer.status).toBe(403);
    expect(answer.body.reason).toBe("notYourYard");
  });

  test("without a baseid the main yard is applied as before, under its lock", async () => {
    const data = layout([{ id: 0, t: 14, x: 50, y: 50 }]);
    const answer = await withClock([], () => run(applyLayout, { data }));

    expect(answer.status).toBe(200);
    expect(locked).toEqual([7]);
    expect((mainSave.buildingdata as Record<string, Row>)["0"]).toMatchObject({ X: 50, Y: 50 });
  });
});

describe("Apply on the main yard and the time since its last write", () => {
  // The fault W3 of `docs/design/yard-clock.md` §6, with YARD_CLOCK_PLANNER off and on.
  const HALL = { id: 0, t: 14, X: 0, Y: 0, l: 10 };
  /** With the Map Room every main yard's load adds. */
  const MAP_ROOM = { id: 3, t: 11, X: -300, Y: 0, l: 1 };
  const awayTwoHours = () => {
    mainSave.savetime = now() - 2 * 3_600;
    mainSave.buildingdata = {
      "0": HALL,
      "1": { id: 1, t: 1, X: 300, Y: 0, l: 1, st: 0, pr: 1, cP: 10 },
      "2": { id: 2, t: 20, X: 300, Y: 300, l: 1, hp: 0, rE: 1 },
      "3": MAP_ROOM,
      "4": { id: 4, t: 17, X: -300, Y: 300, l: 1 },
      "5": { id: 5, t: 20, X: -300, Y: -300, l: 1, cU: 600 },
      "6": { id: 6, t: 10, X: 300, Y: -300, l: 1 },
    };
    mainSave.buildinghealthdata = { "2": 0 };
  };
  const applySame = () =>
    run(applyLayout, { data: layout(Object.values(mainSave.buildingdata as Record<string, Row>).map(({ id, t, X, Y }) => ({ id, t, x: X, y: Y }))) });
  const wallBatch = () => run(upgradeWalls, { ids: "[4]", level: 2 });
  const buildings = () => mainSave.buildingdata as Record<string, Row>;

  for (const [name, route] of [["Apply", applySame], ["the wall batch", wallBatch]] as const) {
    test(`off: ${name} moves \`savetime\` without the repair, the harvest and the finished job of that time (W3)`, async () => {
      awayTwoHours();
      expect((await withClock([], route)).status).toBe(200);
      expect(locked).toEqual([7]);
      expect(mainSave.savetime as number).toBeGreaterThanOrEqual(now() - 5);
      expect(buildings()["1"]!.st).toBe(0);
      expect(buildings()["2"]).toMatchObject({ hp: 0, rE: 1 });
    });

    test(`on: ${name} keeps them, under the yard's lock, and pays for the job (W3)`, async () => {
      awayTwoHours();
      expect((await withClock(["planner"], route)).status).toBe(200);
      expect(locked).toEqual([7]);
      expect(mainSave.savetime as number).toBeGreaterThanOrEqual(now() - 5);
      expect(buildings()["1"]!.st as number).toBeGreaterThan(0);
      expect(buildings()["2"]!.rE).toBeUndefined();
      expect(buildings()["2"]!.hp).toBeUndefined();
      expect(buildings()["5"]!.l).toBe(2);
      expect(Number(mainSave.points)).toBeGreaterThan(0);
    });
  }

  test("on: refused while the yard is under attack, as every other yard action is", async () => {
    awayTwoHours();
    mainSave.attackid = 9;
    mainSave.attacks = [{ starttime: now() - 10 }];
    const answer = await withClock(["planner"], applySame);
    expect([answer.status, answer.body.reason]).toEqual([409, "underAttack"]);
    expect(buildings()["1"]!.st).toBe(0);
  });
});

describe("the wall batch on an outpost", () => {
  /**
   * Owner, beta 8: many walls at once is a Yard Planner tool, and an outpost
   * cannot build one, so it is locked there for good, even in an outpost that
   * came with a Yard Planner standing. Its walls go one at a time instead.
   */
  test("is refused 403 plannerNeeded, even with a Yard Planner in the outpost", async () => {
    (outpostSave.buildingdata as Record<string, Row>)["4"] = { id: 4, t: 10, X: -400, Y: -110, l: 1 };

    const answer = await run(upgradeWalls, { ids: "[3]", level: 2, baseid: OUTPOST_BASEID });

    expect(answer.status).toBe(403);
    expect(answer.body.reason).toBe("plannerNeeded");
    expect((outpostSave.buildingdata as Record<string, Row>)["3"]).toMatchObject({ l: 1 });
    expect(mainSave.resources).toEqual({ r1: 1_000_000, r2: 1_000_000, r3: 1_000_000, r4: 1_000_000 });
  });
});

describe("layouts in an outpost", () => {
  test("saving one is refused", async () => {
    const answer = await run(
      saveLayout,
      { name: "x", data: layout([]), baseid: OUTPOST_BASEID },
      { slot: "0" }
    );
    expect(answer.status).toBe(409);
    expect(answer.body.reason).toBe("notInOutpost");
    expect(mainSave.savetemplate).toEqual({});
  });
});

/**
 * Owner, 2026-11-03: "There shouldnt be a way to queue upgrades at once."
 * Apply used to start every planned upgrade a layout carried, one job per
 * building, when the client sent `startUpgrades=1`. Now it only moves, whatever
 * an old client or a hand-made request sends.
 */
describe("Apply refuses planned upgrades", () => {
  beforeEach(() => {
    mainSave.buildingdata = {
      "0": { id: 0, t: 14, X: 0, Y: 0, l: 10 },
      "5": { id: 5, t: 20, X: 300, Y: 300, l: 1 },
      "6": { id: 6, t: 20, X: -300, Y: 300, l: 1 },
      "7": { id: 7, t: 17, X: 300, Y: -300, l: 1 },
    };
  });

  const planned = layout([
    { id: 0, t: 14, x: 0, y: 0 },
    { id: 5, t: 20, x: 200, y: 200, plan: { level: 3, order: 0 } },
    { id: 6, t: 20, x: -300, y: 300, plan: { level: 2, order: 1 } },
    { id: 7, t: 17, x: 300, y: -300, plan: { level: 5, order: 2 } },
  ]);

  test("moves the buildings and upgrades, charges and scores nothing", async () => {
    const answer = await run(applyLayout, { data: planned, startUpgrades: 1 });

    expect(answer.status).toBe(200);
    expect(answer.body.moved).toBe(1);
    expect(answer.body.upgrades).toBeNull();
    const buildings = mainSave.buildingdata as Record<string, Row>;
    expect(buildings["5"]).toEqual({ id: 5, t: 20, X: 200, Y: 200, l: 1 });
    expect(buildings["6"]).toEqual({ id: 6, t: 20, X: -300, Y: 300, l: 1 });
    expect(buildings["7"]).toEqual({ id: 7, t: 17, X: 300, Y: -300, l: 1 });
    expect(mainSave.resources).toEqual({ r1: 1_000_000, r2: 1_000_000, r3: 1_000_000, r4: 1_000_000 });
    expect(mainSave.points).toBe("0");
  });

  test("a plan past the top of a ladder is no longer a reason to refuse the move", async () => {
    const data = layout([
      { id: 0, t: 14, x: 0, y: 0 },
      { id: 5, t: 20, x: 300, y: 300, plan: { level: 99, order: 0 } },
      { id: 6, t: 20, x: -300, y: 300 },
      { id: 7, t: 17, x: 300, y: -300 },
    ]);

    const answer = await run(applyLayout, { data, startUpgrades: "1" });

    expect(answer.status).toBe(200);
    expect(answer.body.upgrades).toBeNull();
  });

  test("an old layout with planned upgrades still saves, without them", async () => {
    const answer = await run(saveLayout, { name: "Old", data: planned }, { slot: "0" });

    expect(answer.status).toBe(200);
    const nodes = (answer.body.layout as Row).nodes as Row[];
    expect(nodes.map((node) => node.id)).toEqual([0, 5, 6, 7]);
    expect(nodes.some((node) => "plan" in node)).toBe(false);
  });
});

describe("Apply and decoration storage (#128)", () => {
  const FLAG = 28;
  const TOTEM = 121;
  const main = () => mainSave.buildingdata as Record<string, Row>;
  const HALL_NODE = { id: 0, t: 14, x: 0, y: 0 };

  test("a decoration the layout leaves out goes into storage, a totem with its level", async () => {
    mainSave.buildingdata = {
      "0": { id: 0, t: 14, X: 0, Y: 0, l: 10 },
      "5": { id: 5, t: FLAG, X: 900, Y: 0 },
      "6": { id: 6, t: TOTEM, X: 200, Y: 200, l: 4 },
    };
    mainSave.buildinghealthdata = { "5": 3 };
    mainSave.researchdata = { b28: 1 };

    const answer = await run(applyLayout, { data: layout([HALL_NODE]) });

    expect(answer.status).toBe(200);
    expect(answer.body).toMatchObject({ stored: [5, 6], placed: [] });
    expect(Object.keys(main())).toEqual(["0"]);
    expect(mainSave.buildinghealthdata).toEqual({});
    expect(mainSave.researchdata).toEqual({ b28: 2, b121: 1, bl121: 4 });
    expect(answer.body.researchdata).toEqual(mainSave.researchdata);
  });

  test("a decoration left at its saved spot outside the plot stays there", async () => {
    mainSave.buildingdata = {
      "0": { id: 0, t: 14, X: 0, Y: 0, l: 10 },
      "5": { id: 5, t: FLAG, X: 900, Y: 0 },
    };
    const answer = await run(applyLayout, { data: layout([HALL_NODE, { id: 5, t: FLAG, x: 900, y: 0 }]) });

    expect(answer.status).toBe(200);
    expect(main()["5"]).toMatchObject({ X: 900, Y: 0 });
    expect(answer.body.stored).toEqual([]);
  });

  test("fromStorage puts stored decorations down, finished, with new ids", async () => {
    mainSave.buildingdata = {
      "0": { id: 0, t: 14, X: 0, Y: 0, l: 10 },
      "5": { id: 5, t: FLAG, X: 300, Y: 0 },
    };
    mainSave.buildinghealthdata = { "9": 1 };
    mainSave.researchdata = { b28: 2, b121: 1, bl121: 3 };
    const data = JSON.stringify({
      version: 2,
      expansion: 0,
      nodes: [HALL_NODE, { id: 5, t: FLAG, x: 300, y: 0 }],
      fromStorage: [
        { t: FLAG, x: 200, y: 200 },
        { t: TOTEM, x: -300, y: 200 },
      ],
    });

    const answer = await run(applyLayout, { data });

    expect(answer.status).toBe(200);
    expect(answer.body).toMatchObject({ stored: [], placed: [10, 11] });
    expect(main()["10"]).toEqual({ id: 10, t: FLAG, X: 200, Y: 200 });
    expect(main()["11"]).toEqual({ id: 11, t: TOTEM, X: -300, Y: 200, l: 3 });
    expect(mainSave.researchdata).toEqual({ b28: 1 });
  });

  test("one Apply can store a flag and put a stored one down elsewhere", async () => {
    mainSave.buildingdata = {
      "0": { id: 0, t: 14, X: 0, Y: 0, l: 10 },
      "5": { id: 5, t: FLAG, X: 300, Y: 0 },
    };
    mainSave.researchdata = {};
    const data = JSON.stringify({ version: 2, expansion: 0, nodes: [HALL_NODE], fromStorage: [{ t: FLAG, x: -300, y: 0 }] });

    const answer = await run(applyLayout, { data });

    expect(answer.status).toBe(200);
    expect(answer.body).toMatchObject({ stored: [5], placed: [6] });
    expect(main()["6"]).toMatchObject({ t: FLAG, X: -300, Y: 0 });
    expect(mainSave.researchdata).toEqual({});
  });

  test("a stored decoration may be put down outside the plot's line (31 Dec 2026)", async () => {
    mainSave.researchdata = { b28: 1 };
    const data = JSON.stringify({ version: 2, expansion: 0, nodes: [HALL_NODE], fromStorage: [{ t: FLAG, x: 900, y: 600 }] });
    expect((await run(applyLayout, { data })).status).toBe(200);
    expect(Object.values(main())).toContainEqual(expect.objectContaining({ t: FLAG, X: 900, Y: 600 }));
  });

  test("refusals write nothing: not stored, outside the plot, on a building, not a decoration", async () => {
    mainSave.researchdata = { b28: 1 };
    const before = structuredClone(mainSave);
    const attempt = (fromStorage: Row[]) =>
      run(applyLayout, { data: JSON.stringify({ version: 2, expansion: 0, nodes: [HALL_NODE], fromStorage }) });

    expect((await attempt([{ t: 29, x: 200, y: 200 }])).body).toMatchObject({ fromStorageNotInStorage: [0] });
    expect(
      (await attempt([{ t: FLAG, x: 200, y: 200 }, { t: FLAG, x: -200, y: 200 }])).body
    ).toMatchObject({ fromStorageNotInStorage: [1] });
    expect((await attempt([{ t: FLAG, x: 1610, y: 0 }])).body).toMatchObject({ fromStorageOutOfBounds: [0] });
    expect((await attempt([{ t: FLAG, x: -70, y: -1200 }])).body).toMatchObject({ fromStorageKeptFree: [0] });
    expect((await attempt([{ t: FLAG, x: 0, y: 0 }])).body).toMatchObject({ fromStorageOverlapping: [0] });
    expect((await attempt([{ t: 20, x: 200, y: 200 }])).body).toMatchObject({ fromStorageNotDecoration: [0] });
    expect(mainSave.buildingdata).toEqual(before.buildingdata);
    expect(mainSave.researchdata).toEqual({ b28: 1 });
  });

  test("an outpost takes nothing out of storage", async () => {
    const data = JSON.stringify({
      version: 2,
      expansion: 0,
      nodes: [
        { id: 1, t: 112, x: 0, y: -50 },
        { id: 2, t: 20, x: 150, y: 150 },
        { id: 3, t: 17, x: -200, y: 200 },
      ],
      fromStorage: [{ t: FLAG, x: 300, y: 300 }],
    });
    const answer = await run(applyLayout, { data, baseid: OUTPOST_BASEID });
    expect(answer.status).toBe(400);
    expect(answer.body.error).toBe("Decorations go in your main yard.");
  });
});

describe("Apply, the trap re-arm and mushrooms (#263)", () => {
  type Entry = [number, number, number];
  const saved = () => (mainSave.mushrooms as { l: Entry[]; s: number }).l;
  /** Whether a mushroom at `entry` stands clear of every building of the main yard. */
  const clear = ([, x, y]: Entry) =>
    Object.values(mainSave.buildingdata as Record<string, Row>).every(
      (one) => !overlaps(rectOf(MUSHROOM_TYPE, x, y), rectOf(Number(one.t), Number(one.X), Number(one.Y)))
    );

  test("a building moved onto a mushroom is applied, and the mushroom pops up on free ground", async () => {
    const s = now();
    mainSave.mushrooms = { l: [[2, -400, 300], [4, 210, -190]], s };

    const answer = await run(applyLayout, { data: layout([{ id: 0, t: 14, x: 200, y: -200 }]) });

    expect(answer.status).toBe(200);
    expect((mainSave.buildingdata as Record<string, Row>)["0"]).toMatchObject({ X: 200, Y: -200 });
    const [kept, moved] = saved() as [Entry, Entry];
    expect(kept).toEqual([2, -400, 300]);
    expect(moved[0]).toBe(4);
    expect(clear(moved)).toBe(true);
    expect((mainSave.mushrooms as { s: number }).s).toBe(s);
    // The answer carries them, so the client draws them where the server put them.
    expect(answer.body.mushrooms).toEqual(mainSave.mushrooms);
  });

  test("a decoration out of storage onto a mushroom is placed too", async () => {
    mainSave.researchdata = { b28: 1 };
    mainSave.mushrooms = { l: [[1, 300, 300]], s: now() };

    const answer = await run(applyLayout, {
      data: JSON.stringify({
        version: 2,
        expansion: 0,
        nodes: [{ id: 0, t: 14, x: 0, y: 0 }],
        fromStorage: [{ t: 28, x: 300, y: 300 }],
      }),
    });

    expect(answer.status).toBe(200);
    expect(clear(saved()[0]!)).toBe(true);
  });

  test("a trap re-armed onto a mushroom is built, and the mushroom moves", async () => {
    mainSave.mushrooms = { l: [[3, 300, 300]], s: now() };

    const answer = await run(rearmTraps, { traps: JSON.stringify([{ t: 24, x: 300, y: 300 }]) });

    expect(answer.status).toBe(200);
    expect(answer.body.placed).toBe(1);
    expect(clear(saved()[0]!)).toBe(true);
    expect(answer.body.mushrooms).toEqual(mainSave.mushrooms);
  });
});

/** Used traps (owner, 22 Dec 2026) in layouts, and a page open since before Beta 13. */
describe("used traps and layouts", () => {
  const USED = { t: 24, X: 300, Y: 300, at: 5, id: 8 };
  const HALL = { id: 0, t: 14, x: 0, y: 0 };

  test("Apply moves a used trap with the layout and it stays used", async () => {
    mainSave.firedtraps = [USED];
    const answer = await run(applyLayout, { data: layout([HALL, { id: 8, t: 24, x: 200, y: 300 }]) });
    expect(answer.status).toBe(200);
    expect(answer.body.moved).toBe(1);
    expect(mainSave.firedtraps).toEqual([{ ...USED, X: 200 }]);
    expect(answer.body.firedtraps).toEqual([{ ...USED, X: 200 }]);
    expect(mainSave.buildingdata).not.toHaveProperty("8");
  });

  test("the same in an outpost", async () => {
    outpostSave.firedtraps = [USED];
    const data = layout([
      { id: 1, t: 112, x: 0, y: -50 },
      { id: 2, t: 20, x: 150, y: 150 },
      { id: 3, t: 17, x: -200, y: 200 },
      { id: 8, t: 24, x: 200, y: 300 },
    ]);
    const answer = await run(applyLayout, { data, baseid: OUTPOST_BASEID });
    expect(answer.status).toBe(200);
    expect(outpostSave.firedtraps).toEqual([{ ...USED, X: 200 }]);
  });

  test("a layout saved while the trap was armed still saves and applies once it is used, and back", async () => {
    mainSave.firedtraps = [USED];
    const data = layout([HALL, { id: 8, t: 24, x: 300, y: 300 }]);
    expect((await run(saveLayout, { name: "x", data }, { slot: "0" })).status).toBe(200);
    expect((await run(applyLayout, { data })).status).toBe(200);
    mainSave.firedtraps = [];
    (mainSave.buildingdata as Row)["8"] = { id: 8, t: 24, X: 200, Y: 200 };
    expect((await run(applyLayout, { data })).status).toBe(200);
    expect((mainSave.buildingdata as Record<string, Row>)["8"]).toMatchObject({ X: 300, Y: 300 });
  });

  test("an old page's Apply leaves out a used trap: it stays, and nothing may cover it", async () => {
    mainSave.firedtraps = [USED];
    expect((await run(applyLayout, { data: layout([{ ...HALL, x: 50, y: 50 }]) })).status).toBe(200);
    expect(mainSave.firedtraps).toEqual([USED]);
    const covered = await run(applyLayout, { data: layout([{ ...HALL, x: 220, y: 220 }]) });
    expect(covered.status).toBe(400);
    expect(String(covered.body.error)).toContain("Refresh the page");
    expect(mainSave.firedtraps).toEqual([USED]);
  });

  test("an old page's Re-arm arms the used trap itself, once, under the main row's lock", async () => {
    mainSave.firedtraps = [USED];
    mainSave.buildinghealthdata = { "8": 0 };
    const traps = JSON.stringify([{ t: 24, x: 300, y: 300 }]);
    const answer = await run(rearmTraps, { traps });
    expect(answer.status).toBe(200);
    expect(answer.body.ids).toEqual([8]);
    expect(locked).toEqual([7]);
    expect(mainSave.firedtraps).toEqual([]);
    expect((mainSave.buildingdata as Row)["8"]).toEqual({ id: 8, t: 24, X: 300, Y: 300 });
    expect(mainSave.buildinghealthdata).toEqual({});
    const pool = structuredClone(mainSave.resources);
    expect((await run(rearmTraps, { traps })).status).toBeGreaterThanOrEqual(400);
    expect(mainSave.resources).toEqual(pool);
  });

  test("an old page's Re-arm is refused while the yard is attacked", async () => {
    mainSave.firedtraps = [USED];
    mainSave.attackid = 42;
    mainSave.attacks = [{ starttime: now() - 30 }];
    const answer = await run(rearmTraps, { traps: JSON.stringify([{ t: 24, x: 300, y: 300 }]) });
    expect(answer.status).toBe(409);
    expect(mainSave.firedtraps).toEqual([USED]);
  });
});

describe("Apply and the Trojan Horse (#324)", () => {
  const HORSE = { id: 9, t: TROJAN_HORSE_TYPE, X: -70, Y: -800 };

  test("does not hard-block on it, even though the client never lists it", async () => {
    mainSave.buildingdata = { ...(mainSave.buildingdata as Row), "9": HORSE };

    const answer = await run(applyLayout, { data: layout([{ id: 0, t: 14, x: 50, y: 50 }]) });

    expect(answer.status).toBe(200);
    expect((mainSave.buildingdata as Record<string, Row>)["9"]).toEqual(HORSE);
  });

  test("never moves it, even if a forged layout lists it", async () => {
    mainSave.buildingdata = { ...(mainSave.buildingdata as Row), "9": HORSE };

    const answer = await run(applyLayout, {
      data: layout([
        { id: 0, t: 14, x: 50, y: 50 },
        // Clear of id 0's footprint, so this is a geometry-valid forged move.
        { id: 9, t: TROJAN_HORSE_TYPE, x: 200, y: -200 },
      ]),
    });

    expect(answer.status).toBe(200);
    expect((mainSave.buildingdata as Record<string, Row>)["9"]).toEqual(HORSE);
  });
});

describe("basevalue (#209)", () => {
  /** `time + r1 + r2 + r3 + r4` of `type`'s step that left `level - 1`. */
  const worth = (type: number, level: number): number => {
    const [r1, r2, r3, r4, time] = COSTS[type]!.costs[level - 1]!;
    return time + r1 + r2 + r3 + r4;
  };

  test("Apply on the main yard writes the yard's worth", async () => {
    const answer = await run(applyLayout, { data: layout([{ id: 0, t: 14, x: 0, y: 0 }]) });

    expect(answer.status).toBe(200);
    expect(mainSave.basevalue).toBe(String(Math.ceil(0.1 * worth(14, 10))));
  });

  test("the wall batch on the main yard counts the walls' new level", async () => {
    mainSave.buildingdata = {
      "0": { id: 0, t: 14, X: 0, Y: 0, l: 10 },
      "5": { id: 5, t: 17, X: 300, Y: 0, l: 1 },
      // The batch is a Yard Planner tool (owner, beta 8).
      "6": { id: 6, t: 10, X: -300, Y: 0 },
    };

    const answer = await run(upgradeWalls, { ids: "[5]", level: 2 });

    expect(answer.status).toBe(200);
    expect(mainSave.basevalue).toBe(
      String(Math.ceil(0.1 * (worth(14, 10) + worth(17, 2) + worth(10, 1))))
    );
  });

  test("Apply on an outpost writes no base value to either row", async () => {
    mainSave.basevalue = "0";
    const data = layout([
      { id: 1, t: 112, x: 0, y: -50 },
      { id: 2, t: 20, x: 150, y: 150 },
      { id: 3, t: 17, x: -200, y: 200 },
    ]);

    const answer = await run(applyLayout, { data, baseid: OUTPOST_BASEID });

    expect(answer.status).toBe(200);
    expect(mainSave.basevalue).toBe("0");
    expect(outpostSave.basevalue).toBeUndefined();
  });
});

describe("a half-finished layout (owner decision 2026-10-05)", () => {
  const HALL_NODE = { id: 0, t: 14, x: 0, y: 0 };
  const half = (stored: Row[]) =>
    JSON.stringify({ version: 2, expansion: 0, nodes: [HALL_NODE], stored });

  beforeEach(() => {
    mainSave.buildingdata = {
      "0": { id: 0, t: 14, X: 0, Y: 0, l: 10 },
      "5": { id: 5, t: 20, X: 300, Y: 300, l: 1 },
    };
  });

  test("saves with a building still in the drawer, and keeps it in the slot", async () => {
    const answer = await run(saveLayout, { name: "Half", data: half([{ id: 5, t: 20 }]) }, { slot: "0" });
    expect(answer.status).toBe(200);
    expect((answer.body.layout as Row).stored).toEqual([{ id: 5, t: 20 }]);

    const { readLayouts } = await import("../../services/yardplanner/layoutStorage.js");
    const [saved] = readLayouts(mainSave.savetemplate as unknown[]);
    expect(saved?.slot).toBe(0);
    expect(saved?.nodes).toEqual([HALL_NODE]);
    expect(saved?.stored).toEqual([{ id: 5, t: 20 }]);
  });

  test("an empty drawer writes no `stored` field", async () => {
    const answer = await run(saveLayout, { name: "Full", data: half([]) }, { slot: "0" });
    expect(answer.status).toBe(200);
    expect("stored" in (answer.body.layout as Row)).toBe(false);
  });

  test("a stored building the yard does not have is refused", async () => {
    const answer = await run(saveLayout, { name: "Half", data: half([{ id: 77, t: 20 }]) }, { slot: "0" });
    expect(answer.status).toBe(400);
    expect(answer.body.unknown).toEqual([77]);
    expect(mainSave.savetemplate).toEqual({});
  });

  test("a stored building of the wrong type is refused", async () => {
    const answer = await run(saveLayout, { name: "Half", data: half([{ id: 5, t: 21 }]) }, { slot: "0" });
    expect(answer.status).toBe(400);
    expect(answer.body.mismatched).toEqual([5]);
  });

  test("a building both on the plot and in the drawer is refused", async () => {
    const answer = await run(saveLayout, { name: "Half", data: half([{ id: 0, t: 14 }]) }, { slot: "0" });
    expect(answer.status).toBe(400);
    expect(answer.body.duplicated).toEqual([0]);
  });

  test("Apply still refuses a layout with a building in the drawer", async () => {
    const answer = await run(applyLayout, { data: half([{ id: 5, t: 20 }]) });
    expect(answer.status).toBe(409);
    expect(answer.body.unplaced).toEqual([5]);
    expect((mainSave.buildingdata as Record<string, Row>)["5"]?.X).toBe(300);
  });
});

/**
 * `onPlannerYard`'s own before/after capture and invalidation call (issue
 * #329, #330 WP1), driven directly with a synthetic `run` rather than through
 * a real batch: `applyLayout`/`upgradeWalls`/`rearmTraps` only ever change
 * `save.flinger` once their `syncDerivedLevels` call sees a Flinger building
 * actually finish a level, which none of this file's fixtures reach — this
 * targets the wiring itself instead (the same angle `yardAction.test.ts`
 * takes for its own `flingerBefore`/`flingerAfter` fields).
 */
describe("sight cache invalidation (#329, #330 WP1)", () => {
  test("main yard: a run that raises the Flinger's level invalidates the player's sight", async () => {
    mainSave.flinger = 0;
    const user = { userid: USERID, shiny_locked: false };

    const result = await onPlannerYard(user as never, {}, (save) => {
      (save as unknown as Row).flinger = 4;
      return "done";
    });

    expect(result).toBe("done");
    expect(redisDel).toHaveBeenCalledWith(`sight:${USERID}`);
  });

  test("main yard: a run that never moves it does not invalidate", async () => {
    mainSave.flinger = 0;
    const user = { userid: USERID, shiny_locked: false };

    await onPlannerYard(user as never, {}, () => "done");

    expect(redisDel).not.toHaveBeenCalled();
  });

  // The outpost branch runs `catchUpYard` (and so `catchUpBuildings`'s own
  // `syncDerivedLevels`) before `run`, which re-derives `flinger` from
  // `buildingdata` regardless — a fixture with no Flinger building there
  // would drive it to 0 on every call, a false "it moved". Giving the
  // outpost a Flinger matching the starting level keeps that pre-`run`
  // derivation a no-op, same as a real catch-up on an unrelated action.
  const withFlinger = (level: number) => {
    (outpostSave.buildingdata as Record<string, Row>)["9"] = { id: 9, t: 5, X: 0, Y: 0, l: level };
    outpostSave.flinger = level;
  };

  test("outpost: a batch that raises its Flinger's level invalidates the owner's sight", async () => {
    withFlinger(1);
    const user = { userid: USERID, shiny_locked: false };

    await onPlannerYard(user as never, { baseid: OUTPOST_BASEID }, (save) => {
      (save as unknown as Row).flinger = 2;
    });

    expect(redisDel).toHaveBeenCalledWith(`sight:${USERID}`);
  });

  test("outpost: a batch that never moves it does not invalidate", async () => {
    withFlinger(1);
    const user = { userid: USERID, shiny_locked: false };

    await onPlannerYard(user as never, { baseid: OUTPOST_BASEID }, () => {});

    expect(redisDel).not.toHaveBeenCalled();
  });
});

/**
 * Owner, beta 8 (grilling of 19 Nov 2026): without a finished Yard Planner in
 * the yard, one layout slot (slot 1) and no batch wall upgrade. Saves already
 * in the higher slots are kept and listed, but are not written or deleted
 * until the yard has a Yard Planner again.
 */
describe("the Yard Planner gate (owner, beta 8)", () => {
  const PLANNER = { id: 25, t: 10, X: -185, Y: 330 };
  const buildings = () => mainSave.buildingdata as Record<string, Row>;
  const save = (slot: number, name = "Plan") =>
    run(saveLayout, { name, data: layout([{ id: 0, t: 14, x: 0, y: 0 }]) }, { slot: String(slot) });

  test("without one: slot 1 saves, slot 2 is refused 403 plannerNeeded and nothing is written", async () => {
    expect((await save(0)).status).toBe(200);

    const refused = await save(1);
    expect(refused.status).toBe(403);
    expect(refused.body.reason).toBe("plannerNeeded");
    expect(refused.body.usable).toBe(1);
    expect(readLayouts(mainSave.savetemplate as unknown[]).map((one) => one.slot)).toEqual([0]);
  });

  test("with a finished one (no `l`, as the server writes it), all ten slots save", async () => {
    buildings()["25"] = { ...PLANNER };
    expect((await save(9)).status).toBe(200);
    expect((await run(getLayouts, {})).body).toMatchObject({ slots: 10, usable: 10 });
  });

  test("damage does not lock it; a first build still running does", async () => {
    buildings()["25"] = { ...PLANNER, hp: 10 };
    expect((await save(4)).status).toBe(200);

    buildings()["25"] = { ...PLANNER, cB: 3600, cL: 43200 };
    expect((await save(4)).status).toBe(403);
  });

  test("a first build that ran out since the last save counts as finished", async () => {
    mainSave.savetime = now() - 7200;
    buildings()["25"] = { ...PLANNER, cB: 3600, cL: 43200 };
    expect((await save(4)).status).toBe(200);
  });

  test("recycled: the saves in slots 2-10 are kept and listed, locked to writes and deletes", async () => {
    buildings()["25"] = { ...PLANNER };
    await save(0, "One");
    await save(3, "Four");
    delete buildings()["25"];

    const listed = await run(getLayouts, {});
    expect(listed.body).toMatchObject({ slots: 10, usable: 1 });
    expect((listed.body.layouts as Row[]).map((one) => one.name)).toEqual(["One", "Four"]);

    const overwrite = await save(3, "Gone");
    expect(overwrite.status).toBe(403);
    const removed = await run(deleteLayout, {}, { slot: "3" });
    expect(removed.status).toBe(403);
    expect(removed.body.reason).toBe("plannerNeeded");
    expect(readLayouts(mainSave.savetemplate as unknown[]).map((one) => one.name)).toEqual(["One", "Four"]);

    // Slot 1 stays the player's own.
    expect((await run(deleteLayout, {}, { slot: "0" })).status).toBe(200);
    // Built again, the old save is back in reach.
    buildings()["25"] = { ...PLANNER };
    expect((await run(deleteLayout, {}, { slot: "3" })).status).toBe(200);
  });

  test("the Flash client's savetemplate route keeps the same limit", async () => {
    const answer = await run(saveTemplate, { slotid: 2, name: "Old", data: "[]" });
    expect(answer.status).toBe(403);
    expect(answer.body.reason).toBe("plannerNeeded");
  });

  test("the wall batch needs one in the main yard too", async () => {
    buildings()["5"] = { id: 5, t: 17, X: 300, Y: 0, l: 1 };
    const refused = await run(upgradeWalls, { ids: "[5]", level: 2 });
    expect(refused.status).toBe(403);
    expect(refused.body.reason).toBe("plannerNeeded");
    expect(buildings()["5"]).toMatchObject({ l: 1 });

    buildings()["25"] = { ...PLANNER };
    expect((await run(upgradeWalls, { ids: "[5]", level: 2 })).status).toBe(200);
    expect(buildings()["5"]).toMatchObject({ l: 2 });
  });
});
