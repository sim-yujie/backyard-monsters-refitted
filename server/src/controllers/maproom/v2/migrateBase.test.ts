import { Save } from "../../../database/models/save.model.js";
import { withClock } from "../../../testing/clockSwitches.js";
import { recordSightAlliances } from "../../../testing/sightAllianceMarks.js";
import { setLiveMarkSink } from "../../../services/maproom/live/liveMarks.js";
import { WorldMapCell } from "../../../database/models/worldmapcell.model.js";
import { incomeProjectionStandIn } from "../../../testing/incomeProjection.js";
import { afterEach, beforeEach, describe, expect, mock, test } from "bun:test";
import type { Context } from "koa";

/**
 * `POST /base/migrate` with `type=outpost` (issue #181). The route used to move
 * the caller's home onto whatever cell `baseid` named, deleting that cell and
 * its save, and charged whatever `shiny`/`resources` the client posted. These
 * drive the controller over an in-memory stand-in for the rows it reads.
 */

const ME = 2505;
const THEM = 77;
const WORLD = "world-a";
const HOME_BASEID = "2000241207";
const MY_OUTPOST = "2000241208";
const THEIR_OUTPOST = "2000240208";
const THEIR_HOME = "2000239208";
const FAR_OUTPOST = "3000100100";
const CAMP = "2000242208";
/** Of each resource, or this much Shiny. */
const COST = 30_000_000;
const SHINY = 1_500;

type Row = Record<string, unknown>;

let mainSave: Row;
let homeCell: Row;
let cells: Row[];
let removed: Row[];
/** Outposts whose invitations to move were voided (#205). */
let voided: string[];
let flushed: number;
let sessions: Set<number>;
/** Takeover grants by key (`takeoverGrantStore.ts`). */
let grants: Map<string, string>;

const outpostCell = (
  baseid: string,
  uid: number,
  { world = WORLD, base_type = 3, type = "outpost", x = 241, y = 208, basesaveid = 900 } = {}
): Row => ({
  baseid,
  uid,
  x,
  y,
  terrainHeight: 120,
  base_type,
  map_version: 2,
  world: { uuid: world },
  save: { baseid, basesaveid, userid: uid, saveuserid: uid, type, attackid: 0, attacks: [] },
});

const matches = (row: Row, where: Row) =>
  Object.entries(where).every(([key, value]) =>
    key === "world" ? (row.world as Row).uuid === value
      : value && typeof value === "object" && "$in" in value ? (value.$in as unknown[]).includes(row[key])
      : row[key] === value
  );

let lockedRows: number[];

const txEm = {
  // The bell's notices for what finished: not under test here.
  insertMany: async () => [],
  nativeDelete: async () => 0,
  getConnection: () => ({ execute: async () => [] }),
  ...incomeProjectionStandIn(async (entity, where) => {
    if (entity === Save) return cells.map((cell) => cell.save as Row).filter((row) => matches(row, where));
    if (entity === WorldMapCell) return cells.filter((cell) => matches(cell, where));
    return [];
  }),
  findOne: async (_entity: unknown, where: Row) => {
    if ("basesaveid" in where) {
      lockedRows.push(where.basesaveid as number);
      if (where.basesaveid === mainSave.basesaveid) return mainSave;
      return (cells.map((cell) => cell.save as Row).find((save) => save.basesaveid === where.basesaveid) ??
        null);
    }
    return matches(homeCell, where) ? homeCell : null;
  },
  find: async (_entity: unknown, where: Row) => cells.filter((cell) => cell.baseid === where.baseid),
  persist: () => {},
  remove: (rows: Row[]) => removed.push(...rows),
  nativeUpdate: async (_entity: unknown, where: Row) => {
    voided.push(where.baseid as string);
    return 0;
  },
  flush: async () => {
    flushed += 1;
  },
};

/** Keys `invalidateSight` dropped (issue #329, #330 WP1). */
let delCalls: string[] = [];

mock.module("../../../server.js", () => ({
  postgres: {
    em: {
      populate: async (user: Row) => {
        user.save = mainSave;
      },
      transactional: async (run: (em: typeof txEm) => Promise<unknown>) => run(txEm),
    },
  },
  redis: {
    get: async (key: string) => grants.get(key) ?? null,
    del: async (key: string) => {
      delCalls.push(key);
      return 0;
    },
  },
}));

mock.module("../../../services/base/attackSessionStore.js", () => ({
  startAttackSession: async () => {},
  readAttackSession: async (basesaveid: number) =>
    sessions.has(basesaveid) ? { attackerid: THEM, attackid: 1, startedat: 0 } : null,
  readAttackSessions: async (basesaveids: readonly number[]) =>
    basesaveids.map((basesaveid) => (sessions.has(basesaveid) ? { attackerid: THEM, attackid: 1, startedat: 0 } : null)),
  endAttackSession: async () => {},
}));

const moves: string[] = [];

mock.module("../../../services/maproom/v2/leaveWorld.js", () => ({
  leaveWorld: async () => {
    moves.push("leave");
  },
}));

mock.module("../../../services/maproom/v2/joinOrCreateWorld.js", () => ({
  joinOrCreateWorld: async () => {
    moves.push("join");
  },
}));

const { migrateBase } = await import("./migrateBase.js");

const run = async (body: Row, user: Row = { userid: ME, shiny_locked: false }) => {
  const ctx = { authUser: user, request: { body: { type: "outpost", ...body } } } as unknown as Context;
  try {
    await migrateBase(ctx, async () => {});
    return { ok: true as const, body: ctx.body as Row, reason: undefined, price: undefined, message: "" };
  } catch (caught) {
    const { data, message } = caught as { data?: { reason?: string; price?: number }; message: string };
    return { ok: false as const, body: undefined, reason: data?.reason, price: data?.price, message };
  }
};

const resources = () => mainSave.resources as Record<string, number>;

beforeEach(() => {
  mainSave = {
    basesaveid: 2526,
    baseid: HOME_BASEID,
    userid: ME,
    saveuserid: ME,
    type: "main",
    worldid: WORLD,
    // On Map Room 2 already, and caught up: the catch-up before a move has nothing to add.
    mapversion: 2,
    mr2upgraded: true,
    savetime: Math.floor(Date.now() / 1000),
    storedata: {},
    buildingdata: { "1": { id: 1, t: 11, X: 0, Y: 0, l: 2 } },
    buildinghealthdata: {},
    credits: 2000,
    resources: { r1: 40_000_000, r2: 40_000_000, r3: 40_000_000, r4: 40_000_000 },
    outposts: [[241, 208, MY_OUTPOST]],
    buildingresources: { [`b${MY_OUTPOST}`]: {} },
    homebase: ["241", "207"],
    cantmovetill: 0,
    attackid: 0,
    attacks: [],
  };
  homeCell = {
    baseid: HOME_BASEID,
    uid: ME,
    x: 241,
    y: 207,
    terrainHeight: 100,
    base_type: 2,
    map_version: 2,
    world: { uuid: WORLD },
  };
  cells = [
    outpostCell(MY_OUTPOST, ME),
    outpostCell(THEIR_OUTPOST, THEM, { x: 240, basesaveid: 901 }),
    outpostCell(THEIR_HOME, THEM, { base_type: 2, type: "main", x: 239, basesaveid: 902 }),
    outpostCell(FAR_OUTPOST, ME, { world: "world-b", x: 100, y: 100, basesaveid: 903 }),
    outpostCell(CAMP, 0, { base_type: 1, type: "tribe", x: 242, basesaveid: 904 }),
  ];
  removed = [];
  voided = [];
  flushed = 0;
  sessions = new Set();
  grants = new Map();
  lockedRows = [];
  delCalls = [];
});

/** Nothing charged, moved or removed. (The catch-up before the move may write the yard as it is.) */
const untouched = (held = 40_000_000) => {
  expect(removed).toEqual([]);
  expect(voided).toEqual([]);
  expect(mainSave.credits).toBe(2000);
  expect(resources().r1).toBe(held);
  expect(homeCell.x).toBe(241);
  expect(homeCell.y).toBe(207);
};

/** Makes me own `count` outposts, MY_OUTPOST the first, and rich enough for any of these moves. */
const own = (count: number) => {
  mainSave.outposts = Array.from({ length: count }, (_, i) => (i === 0 ? [241, 208, MY_OUTPOST] : [i, 0, `9${i}`]));
  mainSave.resources = { r1: 400_000_000, r2: 400_000_000, r3: 400_000_000, r4: 400_000_000 };
};

describe("migrateBase, type=outpost", () => {
  test("happy path: 30M of each taken, the outpost row and cell removed, home moved", async () => {
    const result = await run({ baseid: MY_OUTPOST, price: String(COST) });
    expect(result.body).toEqual({ error: 0, coords: [241, 208] });
    expect(resources()).toMatchObject({ r1: 10_000_000, r2: 10_000_000, r3: 10_000_000, r4: 10_000_000 });
    expect(mainSave.credits).toBe(2000);
    expect(homeCell).toMatchObject({ x: 241, y: 208, terrainHeight: 120 });
    expect(mainSave.homebase).toEqual(["241", "208"]);
    expect(mainSave.outposts).toEqual([]);
    expect(mainSave.buildingresources).not.toHaveProperty(`b${MY_OUTPOST}`);
    expect(mainSave.cantmovetill as number).toBeGreaterThan(Date.now() / 1000);
    expect(removed.map((row) => row.baseid)).toEqual([MY_OUTPOST, MY_OUTPOST]);
    // An invitation to move onto it is void with it (#205).
    expect(voided).toEqual([MY_OUTPOST]);
  });

  test("paid in Shiny: 1,500 taken once, the resources left alone", async () => {
    const result = await run({ baseid: MY_OUTPOST, shiny: "1", price: String(SHINY) });
    expect(result.body).toEqual({ error: 0, coords: [241, 208] });
    expect(mainSave.credits).toBe(500);
    expect(resources()).toEqual({ r1: 40_000_000, r2: 40_000_000, r3: 40_000_000, r4: 40_000_000 });
    // The same request again meets the 24-hour wait.
    expect((await run({ baseid: MY_OUTPOST, shiny: "1", price: String(SHINY) })).body).toHaveProperty("cantMoveTill");
    expect(mainSave.credits).toBe(500);
  });

  test("300 outposts: the same price, either way", async () => {
    own(300);
    expect((await run({ baseid: MY_OUTPOST, price: String(COST) })).ok).toBe(true);
    expect(resources().r1).toBe(370_000_000);
    expect(mainSave.outposts).toHaveLength(299);
  });

  test("300 outposts, in Shiny: 1,500", async () => {
    own(300);
    expect((await run({ baseid: MY_OUTPOST, shiny: "1", price: String(SHINY) })).ok).toBe(true);
    expect(mainSave.credits).toBe(500);
    expect(resources().r1).toBe(400_000_000);
  });

  test("a page that shows a lower price: refused with the real one, nothing charged", async () => {
    expect(await run({ baseid: MY_OUTPOST, price: String(COST - 1) })).toMatchObject({
      reason: "priceChanged",
      price: COST,
      message: "the price is now 30,000,000 of each resource. Nothing was charged.",
    });
    expect(await run({ baseid: MY_OUTPOST, shiny: "1", price: "1200" })).toMatchObject({
      reason: "priceChanged",
      price: SHINY,
      message: "the price is now 1,500 Shiny. Nothing was charged.",
    });
    untouched();
  });

  describe("a page left open across the release is charged the new price", () => {
    test("Beta 13 to patch 13.7, 1 to 300 outposts: it names a higher price, 30M is taken", async () => {
      for (const [count, shown] of [[1, "30300000"], [3, "30900000"], [300, "120000000"]] as const) {
        own(count);
        mainSave.cantmovetill = 0;
        cells[0] = outpostCell(MY_OUTPOST, ME);
        expect((await run({ baseid: MY_OUTPOST, price: shown })).ok).toBe(true);
        expect(resources()).toEqual({ r1: 370_000_000, r2: 370_000_000, r3: 370_000_000, r4: 370_000_000 });
        expect(mainSave.credits).toBe(2000);
      }
    });

    test("from before Beta 13, its Shiny button: 1,500, whatever amount it posts", async () => {
      for (const shiny of ["1", "1500", "99999"]) {
        Object.assign(mainSave, { credits: 2000, cantmovetill: 0, outposts: [[241, 208, MY_OUTPOST]] });
        expect((await run({ baseid: MY_OUTPOST, shiny })).ok).toBe(true);
        expect(mainSave.credits).toBe(500);
        expect(resources().r1).toBe(40_000_000);
      }
    });

    test("from before Beta 13, its resources button: 30M, whatever amount it posts", async () => {
      for (const posted of [{ shiny: "0" }, { resources: "{}" }, { shiny: "-5000", resources: JSON.stringify({ r1: -1e9 }) }]) {
        own(1);
        mainSave.cantmovetill = 0;
        expect((await run({ baseid: MY_OUTPOST, ...posted })).ok).toBe(true);
        expect(resources().r1).toBe(370_000_000);
        expect(mainSave.credits).toBe(2000);
      }
    });
  });

  test("Shiny locked: refused in plain words, nothing charged; resources still pay", async () => {
    const locked = { userid: ME, shiny_locked: true };
    const result = await run({ baseid: MY_OUTPOST, shiny: "1", price: String(SHINY) }, locked);
    expect(result).toMatchObject({
      reason: "shinyLocked",
      message: "your Shiny is locked, so it cannot be spent. Nothing was charged.",
    });
    untouched();
    expect((await run({ baseid: MY_OUTPOST, price: String(COST) }, locked)).ok).toBe(true);
  });

  test("one Shiny short: refused, nothing charged, though the resources would cover it", async () => {
    mainSave.credits = SHINY - 1;
    const result = await run({ baseid: MY_OUTPOST, shiny: "1", price: String(SHINY) });
    expect(result).toMatchObject({ reason: "notEnoughShiny", message: "you do not have enough Shiny. Nothing was charged." });
    expect(mainSave.credits).toBe(SHINY - 1);
    expect(resources().r1).toBe(40_000_000);
    expect(removed).toEqual([]);
  });

  test("another player's outpost is refused and nothing is written", async () => {
    const result = await run({ baseid: THEIR_OUTPOST, price: String(COST) });
    expect(result.reason).toBe("notYours");
    untouched();
  });

  test("another player's main yard is refused and nothing is written", async () => {
    const result = await run({ baseid: THEIR_HOME, price: String(COST) });
    expect(result.reason).toBe("notAnOutpost");
    untouched();
  });

  test("a wild camp is refused", async () => {
    const result = await run({ baseid: CAMP, price: String(COST) });
    expect(result.reason).toBe("notAnOutpost");
    untouched();
  });

  test("an outpost of mine in another world is refused", async () => {
    const result = await run({ baseid: FAR_OUTPOST, price: String(COST) });
    expect(result.reason).toBe("wrongWorld");
    untouched();
  });

  test("an unknown base id is refused", async () => {
    const result = await run({ baseid: "123", price: String(COST) });
    expect(result.reason).toBe("notFound");
    untouched();
  });

  test("a zero or junk price is not a free move", async () => {
    expect((await run({ baseid: MY_OUTPOST, price: "0" })).reason).toBe("priceChanged");
    expect((await run({ baseid: MY_OUTPOST, price: "-1" })).ok).toBe(false);
    expect((await run({ baseid: MY_OUTPOST, price: "lots" })).ok).toBe(false);
    untouched();
  });

  test("cannot pay in resources: refused and nothing is written", async () => {
    resources().r4 = COST - 1;
    const result = await run({ baseid: MY_OUTPOST, price: String(COST) });
    expect(result.reason).toBe("notEnoughResources");
    expect(removed).toEqual([]);
    expect(resources().r1).toBe(40_000_000);
  });

  test("storage that cannot hold the price is named in the refusal", async () => {
    // No silo and one outpost; the saved `r4max` is out of date and not read.
    Object.assign(resources(), { r4: 5, r4max: 60_000_000 });
    const result = await run({ baseid: MY_OUTPOST, price: String(COST) });
    expect(result.reason).toBe("notEnoughResources");
    expect(result.message).toContain("you can store only 2,010,000 of each. Nothing was charged.");
    expect(removed).toEqual([]);
  });

  test("an outpost with an attack running on it is refused", async () => {
    sessions.add(900);
    const result = await run({ baseid: MY_OUTPOST, price: String(COST) });
    expect(result.reason).toBe("underAttack");
    untouched();
  });

  test("an attack running on the main yard is refused too (WP7)", async () => {
    sessions.add(2526);
    expect((await run({ baseid: MY_OUTPOST, price: String(COST) })).reason).toBe("underAttack");
    untouched();

    sessions.clear();
    Object.assign(mainSave, { attackid: 7, attacks: [{ starttime: Math.floor(Date.now() / 1000) - 30 }] });
    expect((await run({ baseid: MY_OUTPOST, price: String(COST) })).reason).toBe("underAttack");
    untouched();
  });

  // Desk card pvp-war1 (owner, 15 Dec 2026): no dodging the destroyer's takeover chance.
  test("the outpost's 10-minute takeover chance still running: refused, nothing moves", async () => {
    const now = Math.floor(Date.now() / 1000);
    grants.set("takeover-grant:900", JSON.stringify({ attackerid: THEM, basesaveid: 900, baseid: MY_OUTPOST, expiresAt: now + 300 }));
    expect((await run({ baseid: MY_OUTPOST, price: String(COST) })).reason).toBe("takeoverOpen");
    untouched();
  });

  test("a takeover chance that has run out no longer holds the move", async () => {
    const now = Math.floor(Date.now() / 1000);
    grants.set("takeover-grant:900", JSON.stringify({ attackerid: THEM, basesaveid: 900, baseid: MY_OUTPOST, expiresAt: now - 5 }));
    expect((await run({ baseid: MY_OUTPOST, price: String(COST) })).ok).toBe(true);
  });

  describe("an upgrade that finished on the outpost unseen", () => {
    /** A Sniper Tower's upgrade to level 2, over an hour ago. */
    const finishUnseen = () => {
      const outpost = cells.find((cell) => cell.baseid === MY_OUTPOST)!.save as Row;
      Object.assign(outpost, {
        savetime: Math.floor(Date.now() / 1000) - 7200,
        buildingdata: { "5": { id: 5, t: 21, X: 0, Y: 0, l: 1, cU: 3600, cL: 3600 } },
      });
      Object.assign(mainSave, { points: "1000", basevalue: "1000" });
      return outpost;
    };

    test("pays its points before the outpost goes", () =>
      withClock(["attacks"], async () => {
        finishUnseen();
        expect(await run({ baseid: MY_OUTPOST, price: String(COST) })).toMatchObject({ ok: true, body: { error: 0 } });
        expect(Number(mainSave.points)).toBeGreaterThan(1000);
      }));

    test("a refused move pays nothing and leaves the job waiting", () =>
      withClock(["attacks"], async () => {
        const outpost = finishUnseen();
        mainSave.resources = { r1: 0, r2: 0, r3: 0, r4: 0 };
        await run({ baseid: MY_OUTPOST, price: String(COST) });
        expect(mainSave.points).toBe("1000");
        expect((outpost.buildingdata as Record<string, Row>)["5"]).toMatchObject({ l: 1, cU: 3600 });
      }));
  });

  test("the main yard's row is locked first, then the outpost's", async () => {
    await run({ baseid: MY_OUTPOST, price: String(COST) });
    // The first is the catch-up's own transaction, committed before the move's.
    expect(lockedRows).toEqual([2526, 900, 2526]);
  });

  test("inside the cooldown the client is told when it may move, and nothing is charged", async () => {
    const until = Math.floor(Date.now() / 1000) + 3600;
    mainSave.cantmovetill = until;
    const result = await run({ baseid: MY_OUTPOST, price: String(COST) });
    expect(result.body).toMatchObject({ error: 0, cantMoveTill: until });
    untouched();
    // Never reaches `invalidateSight` (issue #329, #330 WP1): nothing moved.
    expect(delCalls).toEqual([]);
  });

  describe("the free move (patch 13.1)", () => {
    const soon = () => Math.floor(Date.now() / 1000) + 3600;

    test("charges nothing, is used up, and starts the 24-hour wait", async () => {
      Object.assign(mainSave, { freemoveuntil: soon(), resources: { r1: 5, r2: 0, r3: 7 } });
      const result = await run({ baseid: MY_OUTPOST, price: "0" });
      expect(result.body).toEqual({ error: 0, coords: [241, 208] });
      expect(mainSave.resources).toEqual({ r1: 5, r2: 0, r3: 7 });
      expect(mainSave.credits).toBe(2000);
      expect(mainSave.freemoveuntil).toBeNull();
      expect(mainSave.cantmovetill as number).toBeGreaterThan(Date.now() / 1000 + 86_000);
      expect(mainSave.outposts).toEqual([]);
      expect(removed.map((row) => row.baseid)).toEqual([MY_OUTPOST, MY_OUTPOST]);
    });

    test("works during the 24-hour wait", async () => {
      const wait = soon();
      Object.assign(mainSave, { freemoveuntil: soon(), cantmovetill: wait });
      expect((await run({ baseid: MY_OUTPOST, price: "0" })).body).toEqual({ error: 0, coords: [241, 208] });
      expect(mainSave.cantmovetill as number).toBeGreaterThan(wait);
      expect(resources().r1).toBe(40_000_000);
    });

    test("a Beta 13 page naming the price, and an older one naming none, are not charged", async () => {
      for (const posted of [{ price: "30300000" }, { shiny: "0" }, { shiny: "1" }]) {
        Object.assign(mainSave, { freemoveuntil: soon(), cantmovetill: 0, outposts: [[241, 208, MY_OUTPOST]] });
        expect((await run({ baseid: MY_OUTPOST, ...posted })).ok).toBe(true);
        expect(resources().r1).toBe(40_000_000);
        expect(mainSave.credits).toBe(2000);
      }
    });

    test("used once: the next move meets the wait, then the normal price", async () => {
      mainSave.freemoveuntil = soon();
      mainSave.outposts = [[241, 208, MY_OUTPOST], [240, 208, THEIR_OUTPOST]];
      Object.assign(cells[1]!, { uid: ME });
      Object.assign(cells[1]!.save as Row, { userid: ME, saveuserid: ME });
      expect((await run({ baseid: MY_OUTPOST, price: "0" })).ok).toBe(true);
      expect((await run({ baseid: THEIR_OUTPOST, price: "0" })).body).toHaveProperty("cantMoveTill");
      mainSave.cantmovetill = 0;
      expect(await run({ baseid: THEIR_OUTPOST, price: "0" })).toMatchObject({ reason: "priceChanged", price: COST });
      expect(resources().r1).toBe(40_000_000);
      expect(removed).toHaveLength(2);
    });

    test("another request used it while this one waited for the lock: this one moves nothing", async () => {
      const until = soon();
      mainSave.freemoveuntil = until;
      const findOne = txEm.findOne;
      let locks = 0;
      // The catch-up locks the main yard first; the move's own lock is the second.
      txEm.findOne = async (entity, where) => {
        if (where.basesaveid === mainSave.basesaveid && ++locks === 2)
          Object.assign(mainSave, { freemoveuntil: null, cantmovetill: until });
        return findOne(entity, where);
      };
      try {
        expect((await run({ baseid: MY_OUTPOST, price: "0" })).body).toMatchObject({ cantMoveTill: until });
      } finally {
        txEm.findOne = findOne;
      }
      untouched();
    });

    test("run out since the window opened: refused with the real price, nothing charged", async () => {
      mainSave.freemoveuntil = Math.floor(Date.now() / 1000) - 1;
      expect(await run({ baseid: MY_OUTPOST, price: "0" })).toMatchObject({ reason: "priceChanged", price: COST });
      untouched();
      expect((await run({ baseid: MY_OUTPOST, price: String(COST) })).ok).toBe(true);
      expect(resources().r1).toBe(40_000_000 - COST);
    });

    test("never given (joined Map Room 2 later): the normal price", async () => {
      mainSave.freemoveuntil = null;
      expect(await run({ baseid: MY_OUTPOST, price: "0" })).toMatchObject({ reason: "priceChanged", price: COST });
      untouched();
    });

    test("every other check still refuses, and the free move is kept", async () => {
      const until = soon();
      mainSave.freemoveuntil = until;
      const reasonFor = async (baseid: string) => (await run({ baseid, price: "0" })).reason;
      expect(await reasonFor(THEIR_OUTPOST)).toBe("notYours");
      expect(await reasonFor(CAMP)).toBe("notAnOutpost");
      expect(await reasonFor(FAR_OUTPOST)).toBe("wrongWorld");
      for (const row of [900, 2526]) {
        sessions = new Set([row]);
        expect(await reasonFor(MY_OUTPOST)).toBe("underAttack");
      }
      sessions.clear();
      grants.set(
        "takeover-grant:900",
        JSON.stringify({ attackerid: THEM, basesaveid: 900, baseid: MY_OUTPOST, expiresAt: until })
      );
      expect(await reasonFor(MY_OUTPOST)).toBe("takeoverOpen");
      untouched();
      expect(mainSave.freemoveuntil).toBe(until);
    });
  });

  describe("sight cache invalidation (#329, #330 WP1)", () => {
    test("a completed relocate drops the caller's own cached sight", async () => {
      const result = await run({ baseid: MY_OUTPOST, price: String(COST) });
      expect(result.ok).toBe(true);
      expect(delCalls).toContain(`sight:${ME}`);
    });

    test("...and their alliance's too, if they have one", async () => {
      const allies = recordSightAlliances();
      const result = await run({ baseid: MY_OUTPOST, price: String(COST) }, { userid: ME, shiny_locked: false, alliance_id: 7 });
      expect(result.ok).toBe(true);
      expect(delCalls).toContain(`sight:${ME}`);
      expect(allies).toContain(7);
    });

    test("a refused relocate (another refusal reason) does not invalidate", async () => {
      const result = await run({ baseid: THEIR_OUTPOST, price: String(COST) });
      expect(result.ok).toBe(false);
      expect(delCalls).toEqual([]);
    });
  });
});

describe("migrateBase, type=random (Flash's lost-main-base gate, owner's answer D)", () => {
  /**
   * Two level 1 Twig Snappers (500 health each), a whole wall, which does not
   * count, and the level 2 Map Room a Map Room 2 yard has (10,000 health),
   * battered down to 1,000 so the sums stay easy: 10% of the 11,000 total is
   * 1,100, which the Map Room plus 100 from the Snappers reaches. A Map Room 2
   * yard without one would have a whole one added by the catch-up
   * (`mapRoom.ts` `migrateYard`) and move the numbers.
   */
  const yardAt = (hp1: number, hp2: number, extra: Row = {}) => {
    Object.assign(mainSave, {
      mapversion: 2,
      outposts: [],
      attackid: 0,
      attacks: [],
      mr2upgraded: false,
      storedata: {},
      savetime: Math.floor(Date.now() / 1000),
      buildingdata: {
        "1": { id: 1, t: 1, X: 0, Y: 0, hp: hp1 },
        "2": { id: 2, t: 1, X: 0, Y: 0, hp: hp2 },
        "3": { id: 3, t: 17, X: 0, Y: 0 },
        "4": { id: 4, t: 11, X: 0, Y: 0, l: 2, hp: 1000 },
      },
      buildinghealthdata: { "1": hp1, "2": hp2, "4": 1000 },
      ...extra,
    });
  };

  const random = (user: Row = { userid: ME, alliance_id: null }) => run({ type: "random", baseid: "0", shiny: "0" }, user);

  beforeEach(() => {
    moves.length = 0;
  });

  test("a main yard below 10% health, no alliance, no outposts: moved to a new world", async () => {
    yardAt(0, 99);
    const result = await random();
    expect(result.body).toEqual({ error: 0 });
    expect(moves).toEqual(["leave", "join"]);
  });

  test("10% health or more is refused", async () => {
    yardAt(0, 100);
    expect((await random()).reason).toBe("yardStanding");
    yardAt(500, 500);
    expect((await random()).reason).toBe("yardStanding");
    expect(moves).toEqual([]);
  });

  test("a player not on Map Room 2 is refused and stays where they are", async () => {
    // A Map Room 1 yard: its Map Room is level 1, or the catch-up would move it
    // to Map Room 2 (`mapRoom.ts` `joinMapRoom2`).
    yardAt(0, 0, { mapversion: 1 });
    (mainSave.buildingdata as Record<string, Row>)["4"]!.l = 1;
    expect((await random()).reason).toBe("notMapRoom2");
    yardAt(0, 0, { mapversion: 3 });
    expect((await random()).reason).toBe("notMapRoom2");
    expect(moves).toEqual([]);
  });

  test("a free move onto an outpost does not lift its 24-hour wait", async () => {
    const until = Math.floor(Date.now() / 1000) + 3600;
    yardAt(0, 0, { cantmovetill: until, freemoveuntil: until });
    expect((await random()).body).toMatchObject({ cantMoveTill: until });
    expect(moves).toEqual([]);
    expect(mainSave.freemoveuntil).toBe(until);
  });

  test("a member of an alliance is refused", async () => {
    yardAt(0, 0);
    expect((await random({ userid: ME, alliance_id: 12 })).reason).toBe("inAlliance");
    expect(moves).toEqual([]);
  });

  test("a player with outposts is refused", async () => {
    yardAt(0, 0);
    mainSave.outposts = [[241, 208, MY_OUTPOST]];
    expect((await random()).reason).toBe("hasOutposts");
    expect(moves).toEqual([]);
  });

  test("an attack running on the main yard is refused", async () => {
    yardAt(0, 0);
    sessions.add(2526);
    expect((await random()).reason).toBe("underAttack");
    expect(moves).toEqual([]);
  });

  test("repairs that finished while away count: the yard is caught up first", async () => {
    // Snapper 1 is repairing (rE) from an hour ago and is whole by now.
    yardAt(0, 0, { savetime: Math.floor(Date.now() / 1000) - 3600 });
    (mainSave.buildingdata as Record<string, Row>)["1"]!.rE = 1;
    expect((await random()).reason).toBe("yardStanding");
    expect(moves).toEqual([]);
  });
});

afterEach(() => setLiveMarkSink(null));
