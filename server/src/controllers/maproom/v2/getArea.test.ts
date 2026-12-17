import { afterEach, beforeEach, describe, expect, mock, test } from "bun:test";
import type { Context } from "koa";
import { AttackLogs } from "../../../database/models/attacklogs.model.js";
import { attackerBasesLike, attackersAmongLike } from "../../../testing/attackerBases.js";
import { Save } from "../../../database/models/save.model.js";
import { User } from "../../../database/models/user.model.js";
import { WorldMapCell } from "../../../database/models/worldmapcell.model.js";
import { devConfig } from "../../../config/GameConfig.js";
import { matchesWhere } from "../../../testing/matchesWhere.js";
import { memoryRedis } from "../../../testing/memoryRedis.js";

/**
 * `POST /worldmapv2/getarea`'s fog of war redaction (issue #330,
 * `docs/design/fog-of-war.md` §5.1). Driven over an in-memory stand-in for
 * the rows it and `getPlayerSight` (#329, exercised for real here, not
 * mocked) read: a hidden cell comes back as nothing but `{fog:1}`, a fully
 * fogged zone never queries `world_map_cell` at all, and owners/alliancedata
 * are built only from what the viewer can actually see.
 */

type Row = Record<string, unknown>;

const WORLD = "world-a";

let tables: Map<unknown, Row[]>;
let findCalls: { entity: unknown; where: Row }[];
/** Plain-SQL reads: the friend lookup, and the own outposts' map read (`ownOutpostsNow`). */
let executeCalls: { sql: string; params: unknown[] }[] = [];

const strings = new Map<string, string>();
const redis = memoryRedis(strings);

const em = {
  find: async (entity: unknown, where: Row) => {
    findCalls.push({ entity, where });
    return (tables.get(entity) ?? []).filter((row) => matchesWhere(row, where));
  },
  findOne: async (entity: unknown, where: Row) =>
    (tables.get(entity) ?? []).find((row) => matchesWhere(row, where)) ?? null,
  // The fixtures below always attach `save` directly onto the viewer, so
  // there is nothing for either `getArea` or `getPlayerSight`'s own
  // populate calls to actually load.
  populate: async () => {},
  // The friend lookup (friends WP2, #369): plain SQL, no friends here. The own outposts' map
  // read (`ownOutpostsNow`) gets the save rows it names (`basesaveid = ANY('{..}')`).
  execute: async (sql: string, params: unknown[] = []) => {
    executeCalls.push({ sql, params });
    // The fog of war's attacker bases (`ATTACKER_BASES_SQL`).
    if (sql.includes("FROM bym.world_map_cell"))
      return attackerBasesLike(tables.get(AttackLogs) ?? [], tables.get(WorldMapCell) ?? [], params);
    // The red plates' attackers (`attackersAmong`).
    if (sql.includes("SELECT DISTINCT attacker_userid FROM bym.attack_logs")) return attackersAmongLike(tables.get(AttackLogs) ?? [], params);
    if (!sql.includes("FROM bym.save WHERE basesaveid = ANY")) return [];
    const ids = String(params[0]).replace(/[{}]/g, "").split(",").map(Number);
    return (tables.get(Save) ?? []).filter((row) => ids.includes(row.basesaveid as number));
  },
};

mock.module("../../../server.js", () => ({ postgres: { em }, redis }));

// These modules have other real exports that files *other* than this
// one's unit under test rely on unmocked (e.g. `online.ts`'s `isOnline`/`readPresenceMarks`,
// `inviteRules.ts`'s invite-thread helpers, `shinyLock.ts`'s
// `isShinyLocked`). `mock.module` replaces a module for the whole `bun
// test` process, not just this file, so each mock below is the real module
// (imported through a `?real` specifier, same trick
// `baseSave.attack.test.ts` uses, so it is never itself intercepted by the
// mock it is about to feed) with only the one function `getArea` actually
// calls swapped out - never a bare object that would silently drop every
// other export out from under an unrelated test file sharing this process.
// A bare string variable, not a string literal, in the `import()` call
// below: TypeScript only tries (and fails) to resolve a `?real` module
// specifier statically when it is given as a literal (same reason
// `baseLoad.mapversion.test.ts`'s `REAL_RANGE` and
// `baseSave.attack.test.ts`'s `REAL_RUNNER` are their own constants too).
const REAL_ONLINE = "../../../services/user/online.ts?real";
const REAL_INVITE_RULES = "../../../services/mail/inviteRules.ts?real";
const REAL_SHINY_LOCK = "../../../services/user/shinyLock.ts?real";
const REAL_ALLIANCE_DATA = "../../../services/alliance/allianceData.ts?real";

const realOnline = (await import(REAL_ONLINE)) as typeof import("../../../services/user/online.js");
const realInviteRules = (await import(REAL_INVITE_RULES)) as typeof import("../../../services/mail/inviteRules.js");
const realShinyLock = (await import(REAL_SHINY_LOCK)) as typeof import("../../../services/user/shinyLock.js");
const realAllianceData = (await import(REAL_ALLIANCE_DATA)) as typeof import("../../../services/alliance/allianceData.js");

mock.module("../../../services/user/online.js", () => ({
  ...realOnline,
  onlinePlayers: async () => new Set<number>(),
}));
mock.module("../../../services/mail/inviteRules.js", () => ({
  ...realInviteRules,
  pendingInvitesOn: async () => new Map(),
}));
mock.module("../../../services/user/shinyLock.js", () => ({
  ...realShinyLock,
  visibleCredits: (_user: unknown, credits: number) => credits,
}));
mock.module("../../../services/alliance/allianceData.js", () => ({
  ...realAllianceData,
  // Real-ish: turns whatever alliance ids `getArea` asks for into an
  // inspectable roster entry, so a test can assert the exact ids returned
  // without needing an `Alliance` table of its own.
  getAllianceRoster: async (allianceIds: number[]) =>
    allianceIds.map((allianceId) => ({
      alliance_id: allianceId,
      name: `alliance-${allianceId}`,
      image: 0,
      relationships: {},
    })),
}));
// `getTruces.ts` has no other runtime export, so replacing it outright
// drops nothing out from under anyone else.
mock.module("../../../services/maproom/getTruces.js", () => ({
  getTruces: async () => new Map(),
}));
// `generateMap.ts` is left real (not mocked): it is used widely elsewhere
// (`findFreeCell.ts`, `terrainMap.ts`, MR3's `getCells.ts`,
// `takeoverQuote.ts`'s own tests loop `getTerrainHeight` until it finds a
// particular height - a constant stub would spin that forever), and
// `getArea.ts`'s own in-memory cells never reach a real terrain height
// through anything these tests check (the stubbed `createCellData` below
// ignores it).
mock.module("../../../services/maproom/v2/createCellData.js", () => ({
  // A real `world_map_cell` row (our `cellRow` fixture, always given a
  // `baseid`) renders as its owner and id; an in-memory generated cell (no
  // `baseid` - `getArea.ts` only ever builds those with `new
  // WorldMapCell(undefined, x, y, height)`) renders as plain terrain. Real
  // terrain/owner-card rendering is not this controller's fog logic and is
  // covered by its own tests elsewhere.
  createCellData: async (cell: Row, _worldid: string, _ctx: unknown, cellOwners?: Map<number, Row>) => {
    // `empty`: a row whose owner is gone, for which the real builder returns nothing.
    if (cell.empty) return undefined;
    if (typeof cell.baseid === "string") {
      const owner = cellOwners?.get(cell.uid as number);
      // `typed` rows also carry the cell type, as the real builder's do: the neighbour count reads it.
      const typed = cell.typed ? { b: cell.base_type } : {};
      // `attackEnd` stands for a save under attack: the real `userCell` sends `atk` then (live map).
      const attack = cell.attackEnd ? { atk: cell.attackEnd } : {};
      return { uid: cell.uid, baseid: cell.baseid, username: owner?.username, alliance_id: owner?.alliance_id, ...typed, ...attack };
    }
    return { terrain: true, x: cell.x, y: cell.y };
  },
}));

const { getArea, getAreas } = await import("./getArea.js");

/** A main save row, as `postgres.em.populate`'s real implementation would attach it. */
const mainSaveRow = (userid: number, over: Partial<Row> = {}): Row => ({
  basesaveid: userid * 100,
  type: "main",
  userid,
  worldid: WORLD,
  homebase: [String(userid), String(userid)],
  flinger: 2,
  outposts: [],
  credits: 0,
  resources: {},
  points: "0",
  basevalue: "0",
  ...over,
});

/** A viewer, ready to be `ctx.authUser`. `over` reaches both the user row and its save. */
const viewer = (userid: number, over: Partial<Row> = {}): Row => ({
  userid,
  alliance_id: null,
  shiny_locked: false,
  save: mainSaveRow(userid, over),
  ...over,
});

/** Another player's own user row, for the `User` table a cell's owner is looked up on. */
const ownerRow = (userid: number, username: string, allianceId: number | null = null): Row => ({
  userid,
  username,
  alliance_id: allianceId,
  pic_square: null,
});

/** A persisted `world_map_cell` row, as `getArea`'s own DB query would return it. */
const cellRow = (baseid: string, uid: number, x: number, y: number, over: Partial<Row> = {}): Row => ({
  baseid,
  uid,
  x,
  y,
  base_type: 2,
  map_version: 2,
  world: WORLD,
  ...over,
});

const runCtx = async (authUser: Row, body: Row): Promise<Context> => {
  const ctx = { authUser, request: { body }, state: {} } as unknown as Context;
  await getArea(ctx, async () => {});
  return ctx;
};

const run = async (authUser: Row, body: Row): Promise<Row> => (await runCtx(authUser, body)).body as Row;

beforeEach(() => {
  tables = new Map();
  findCalls = [];
  executeCalls = [];
  strings.clear();
});

const startingDisableFog = devConfig.disableFogOfWar;
const startingNeighbourBonus = process.env.MR2_NEIGHBOUR_BONUS;
afterEach(() => {
  devConfig.disableFogOfWar = startingDisableFog;
  if (startingNeighbourBonus === undefined) delete process.env.MR2_NEIGHBOUR_BONUS;
  else process.env.MR2_NEIGHBOUR_BONUS = startingNeighbourBonus;
});

describe("getArea: a fully fogged zone", () => {
  test("every cell comes back as bare {fog:1}, alliancedata is own-alliance-only, and world_map_cell is never queried", async () => {
    // Home far outside the queried zone; nothing in it is in reach or revealed.
    const p = viewer(1, { alliance_id: 42, flinger: 0, homebase: ["500", "500"] });

    const body = await run(p, { x: 0, y: 0 });

    expect(Object.keys(body.data as Row).length).toBe(11);
    for (let x = 0; x <= 10; x++) {
      for (let y = 0; y <= 10; y++) {
        expect((body.data as Record<number, Record<number, unknown>>)[x]![y]).toEqual({ fog: 1 });
      }
    }
    expect(body.alliancedata).toEqual([{ alliance_id: 42, name: "alliance-42", image: 0, relationships: {} }]);
    expect(typeof body.sv).toBe("string");
    expect((body.sv as string).length).toBeGreaterThan(0);
    expect(findCalls.some(({ entity }) => entity === WorldMapCell)).toBe(false);
  });

  test("no alliance: alliancedata is empty, not just own-alliance", async () => {
    const p = viewer(1, { flinger: 0, homebase: ["500", "500"] });

    const body = await run(p, { x: 0, y: 0 });

    expect(body.alliancedata).toEqual([]);
  });
});

describe("getArea: a partially visible zone with a hidden base nearby", () => {
  test("the hidden base is fog, never queried into owners, and leaves no trace of its alliance or identity", async () => {
    // Home at (1,1), flinger 1 -> mainYardRange(1) = 4 steps.
    const p = viewer(1, { flinger: 1, homebase: ["1", "1"] });
    tables.set(User, [ownerRow(3, "near-owner", 100), ownerRow(4, "far-owner", 200)]);
    tables.set(WorldMapCell, [
      cellRow("near-base", 3, 3, 1), // 2 steps from (1,1): in reach
      cellRow("far-base", 4, 10, 10), // far corner of the zone: well out of reach, not revealed
    ]);

    const body = await run(p, { x: 0, y: 0 });
    const data = body.data as Record<number, Record<number, unknown>>;

    expect(data[3]![1]).toEqual({ uid: 3, baseid: "near-base", username: "near-owner", alliance_id: 100 });
    expect(data[10]![10]).toEqual({ fog: 1 });

    const ownerFind = findCalls.find(({ entity, where }) => entity === User && "userid" in where);
    expect((ownerFind!.where.userid as Row).$in).not.toContain(4);
    expect((ownerFind!.where.userid as Row).$in).toContain(3);

    const allianceIds = (body.alliancedata as Row[]).map((a) => a.alliance_id);
    expect(allianceIds).toContain(100);
    expect(allianceIds).not.toContain(200);

    const json = JSON.stringify(body);
    expect(json).not.toContain("far-owner");
    expect(json).not.toContain("far-base");
  });
});

describe("getArea: sv", () => {
  test("changes once the viewer's own sight changes", async () => {
    const p = viewer(1, { flinger: 1, homebase: ["1", "1"] });

    const first = await run(p, { x: 0, y: 0 });

    // The flinger level moved - clear the sight cache (30s TTL in real use)
    // the same way an invalidation would, then ask again.
    (p.save as Row).flinger = 4;
    strings.clear();

    const second = await run(p, { x: 0, y: 0 });

    expect(second.sv).not.toBe(first.sv);
  });
});

describe("getArea: alliance shared sight", () => {
  test("an ally's own base, outside the viewer's own reach, still comes through with real data", async () => {
    const p = viewer(1, { alliance_id: 9, flinger: 1, homebase: ["1", "1"] }); // reach 4
    tables.set(User, [
      { userid: 1, alliance_id: 9 },
      { userid: 5, alliance_id: 9 },
      ownerRow(5, "ally-member", 9),
    ]);
    tables.set(Save, [mainSaveRow(5, { homebase: ["10", "10"], flinger: 0, outposts: [] })]);
    tables.set(WorldMapCell, [cellRow("ally-base", 5, 10, 10)]); // 7 steps from (1,1): out of the viewer's own reach

    const body = await run(p, { x: 0, y: 0 });
    const data = body.data as Record<number, Record<number, unknown>>;

    expect(data[10]![10]).toEqual({ uid: 5, baseid: "ally-base", username: "ally-member", alliance_id: 9 });
  });
});

describe("getArea: an attacker's base", () => {
  test("revealed through getarea, outside the viewer's own reach", async () => {
    const p = viewer(1, { flinger: 1, homebase: ["1", "1"] }); // reach 4
    tables.set(AttackLogs, [{ defender_userid: 1, attacker_userid: 6 }]);
    tables.set(User, [ownerRow(6, "attacker", null)]);
    tables.set(WorldMapCell, [cellRow("attacker-base", 6, 9, 0)]); // well out of reach, but an attacker's base is always revealed

    const body = await run(p, { x: 0, y: 0 });
    const data = body.data as Record<number, Record<number, unknown>>;

    expect(data[9]![0]).toEqual({ uid: 6, baseid: "attacker-base", username: "attacker", alliance_id: null });
  });

  // The red "attacked you" plate (#350): `ctx.state.attackers` is what
  // `userCell` reads to tag a cell `ak`, covered by its own tests.
  test("hands the cell builder every visible owner who attacked the viewer, near or revealed, and no one else", async () => {
    const p = viewer(1, { flinger: 1, homebase: ["1", "1"] }); // reach 4
    tables.set(AttackLogs, [
      { defender_userid: 1, attacker_userid: 6 },
      { defender_userid: 1, attacker_userid: 7 },
      { defender_userid: 3, attacker_userid: 1 }, // the viewer attacked 3: not the other way round
    ]);
    tables.set(User, [ownerRow(3, "victim"), ownerRow(6, "far-attacker"), ownerRow(7, "near-attacker")]);
    tables.set(WorldMapCell, [
      cellRow("victim-base", 3, 3, 1), // in reach
      cellRow("near-attacker-base", 7, 2, 2), // in reach
      cellRow("far-attacker-base", 6, 9, 0), // out of reach, revealed as an attacker's
    ]);

    const ctx = await runCtx(p, { x: 0, y: 0 });

    expect([...(ctx.state.attackers as Set<number>)].sort()).toEqual([6, 7]);
  });
});

describe("getArea: devConfig.disableFogOfWar", () => {
  test("bypasses the redaction end to end: an otherwise-hidden base comes through real", async () => {
    devConfig.disableFogOfWar = true;
    const p = viewer(1, { flinger: 0, homebase: ["500", "500"] }); // sees nothing of the queried zone, normally
    tables.set(User, [ownerRow(4, "far-owner", 200)]);
    tables.set(WorldMapCell, [cellRow("far-base", 4, 10, 10)]);

    const body = await run(p, { x: 0, y: 0 });
    const data = body.data as Record<number, Record<number, unknown>>;

    expect(data[10]![10]).toEqual({ uid: 4, baseid: "far-base", username: "far-owner", alliance_id: 200 });
  });
});

describe("getArea: the neighbour defence bonus (`nb`)", () => {
  const twoCells = () => {
    devConfig.disableFogOfWar = true;
    tables.set(User, [ownerRow(4, "owner", null)]);
    // A main yard and its outpost right above it: one friendly neighbour each.
    tables.set(WorldMapCell, [
      cellRow("home", 4, 10, 10, { typed: true }),
      cellRow("post", 4, 10, 9, { typed: true, base_type: 3 }),
    ]);
  };
  const cellAt = (body: Row, x: number, y: number) =>
    (body.data as Record<number, Record<number, Row>>)[x]![y]!;

  test("switched off: no count and no extra query, the response as before", async () => {
    delete process.env.MR2_NEIGHBOUR_BONUS;
    twoCells();
    const body = await run(viewer(1, { homebase: ["500", "500"] }), { x: 0, y: 0 });
    expect(cellAt(body, 10, 10).nb).toBeUndefined();
    expect(findCalls.filter((call) => call.entity === WorldMapCell)).toHaveLength(1);
  });

  test("switched on: each player's cell carries its friendly neighbours", async () => {
    process.env.MR2_NEIGHBOUR_BONUS = "on";
    twoCells();
    const body = await run(viewer(1, { homebase: ["500", "500"] }), { x: 0, y: 0 });
    expect(cellAt(body, 10, 10).nb).toBe(1);
    expect(cellAt(body, 10, 9).nb).toBe(1);
  });
});

// The viewer's own cells' armies (`m`): one query for the zone, not one per
// own cell (map-lag fix, 25 Nov 2026). `userCell` reads `ctx.state.ownMonsters`.
describe("getArea: own cells' armies", () => {
  test("reads every own cell's army in one query, and no one else's", async () => {
    const p = viewer(1, { flinger: 2, homebase: ["1", "1"], basesaveid: 100 }); // reach 6
    const yardRow = (basesaveid: number, type: string, userid: number): Row => ({
      basesaveid,
      type,
      userid,
      savetime: Math.floor(Date.now() / 1000),
      monsters: { housed: { C1: basesaveid } },
      buildingdata: {},
      buildinghealthdata: {},
      // The outposts' map slice, as the database's trigger keeps it.
      mapdata: type === "outpost" ? { v: 1, b: {} } : null,
    });
    tables.set(Save, [yardRow(100, "main", 1), yardRow(101, "outpost", 1), yardRow(102, "outpost", 1), yardRow(300, "main", 3)]);
    tables.set(User, [ownerRow(3, "neighbour")]);
    tables.set(WorldMapCell, [
      cellRow("home-1", 1, 1, 1, { save: { basesaveid: 100 } }),
      cellRow("out-1", 1, 3, 2, { base_type: 3, save: { basesaveid: 101 } }),
      cellRow("out-2", 1, 4, 4, { base_type: 3, save: { basesaveid: 102 } }),
      cellRow("home-3", 3, 2, 3, { save: { basesaveid: 300 } }),
    ]);

    const ctx = await runCtx(p, { x: 0, y: 0 });

    // The main yard's army through the ORM, the outposts' armies and workers in one plain read of
    // their map slices (`ownOutpostsNow`, patch 11.8).
    const armyReads = findCalls.filter(
      ({ entity, where }) => entity === Save && JSON.stringify(where) === JSON.stringify({ basesaveid: { $in: [100] } }),
    );
    expect(armyReads).toHaveLength(1);
    const outpostReads = executeCalls.filter(({ sql }) => sql.includes("FROM bym.save WHERE basesaveid = ANY"));
    expect(outpostReads.map(({ params }) => params)).toEqual([["{101,102}"]]);
    expect(findCalls.filter(({ where }) => JSON.stringify(where).includes("300"))).toEqual([]);
    const ownMonsters = ctx.state.ownMonsters as Map<number, Row>;
    expect([...ownMonsters.keys()].sort()).toEqual([100, 101, 102]);
  });
});

describe("getArea: the live map (beta 9)", () => {
  test("an attack on a cell the viewer cannot see never shows; one they can see does", async () => {
    const p = viewer(1, { flinger: 1, homebase: ["1", "1"] });
    tables.set(User, [ownerRow(3, "near-owner"), ownerRow(4, "far-owner")]);
    tables.set(WorldMapCell, [
      cellRow("near-base", 3, 3, 1, { attackEnd: 2_000_000_000 }),
      cellRow("far-base", 4, 10, 10, { attackEnd: 2_000_000_000 }),
    ]);
    const body = await run(p, { x: 0, y: 0 });
    const data = body.data as Record<number, Record<number, unknown>>;
    expect(data[3]![1]).toMatchObject({ atk: 2_000_000_000 });
    expect(data[10]![10]).toEqual({ fog: 1 });
    expect(JSON.stringify(data).match(/atk/g)).toHaveLength(1);
  });

  test("every answer carries its zone's version, 0 before the zone ever changed", async () => {
    const p = viewer(1, { flinger: 1, homebase: ["1", "1"] });
    expect((await run(p, { x: 0, y: 0 })).zv).toBe(0);
    await redis.send("HINCRBY", [`livemap:zv:${WORLD}`, "0", "3"]);
    expect((await run(p, { x: 0, y: 0 })).zv).toBe(3);
    // Never for a zone the viewer cannot see at all: its version would tell when something there changed.
    await redis.send("HINCRBY", [`livemap:zv:${WORLD}`, String(50 * 10000 + 50), "1"]);
    expect(await run(p, { x: 500, y: 500 })).not.toHaveProperty("zv");
  });

  test("getareas answers several zones in one call, the cell rows read once, each as getarea would", async () => {
    const p = viewer(1, { flinger: 1, homebase: ["1", "1"] });
    tables.set(User, [ownerRow(3, "near-owner", 100)]);
    tables.set(WorldMapCell, [cellRow("near-base", 3, 3, 1)]);
    const single = (await run(p, { x: 0, y: 0 })) as Row;
    findCalls = [];
    const ctx = { authUser: p, request: { body: { zones: "0,0;500,500;0,10" } }, state: {} } as unknown as Context;
    await getAreas(ctx, async () => {});
    const areas = (ctx.body as { areas: Row[] }).areas;
    expect(areas.map((a) => [a.x, a.y])).toEqual([[0, 0], [500, 500], [0, 10]]);
    expect(areas[0]!.data).toEqual(single.data);
    expect(areas[1]).not.toHaveProperty("zv");
    expect(findCalls.filter(({ entity }) => entity === WorldMapCell)).toHaveLength(1);
    expect(findCalls.filter(({ entity, where }) => entity === User && "userid" in where)).toHaveLength(1);
  });

  test("getareas refuses more than ten zones, or none", async () => {
    const p = viewer(1);
    const many = Array.from({ length: 11 }, (_, i) => `${i * 10},0`).join(";");
    for (const zones of [many, "", "x,1"]) {
      const ctx = { authUser: p, request: { body: { zones } }, state: {} } as unknown as Context;
      await expect(getAreas(ctx, async () => {})).rejects.toThrow();
    }
  });

  test("a stored row that gives no cell (its owner is gone) is drawn as generated ground, as before", async () => {
    const p = viewer(1, { flinger: 1, homebase: ["1", "1"] });
    // Owner 9 has no user row: the real builder returns nothing for it (the mock does too).
    tables.set(User, []);
    tables.set(WorldMapCell, [cellRow("orphan", 9, 3, 1, { empty: true })]);
    const body = await run(p, { x: 0, y: 0 });
    expect((body.data as Record<number, Record<number, unknown>>)[3]![1]).toEqual({ terrain: true, x: 3, y: 1 });
  });
});
