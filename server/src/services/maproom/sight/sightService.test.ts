import { afterEach, beforeEach, describe, expect, mock, setSystemTime, test } from "bun:test";

import { BaseType } from "../../../enums/Base.js";
import { AttackLogs } from "../../../database/models/attacklogs.model.js";
import { Save } from "../../../database/models/save.model.js";
import { User } from "../../../database/models/user.model.js";
import { WorldMapCell } from "../../../database/models/worldmapcell.model.js";
import { AllianceType } from "../../../enums/Alliance.js";
import { matchesWhere } from "../../../testing/matchesWhere.js";
import { memoryRedis } from "../../../testing/memoryRedis.js";
import { attackerBasesLike } from "../../../testing/attackerBases.js";

/**
 * The Map Room 2 fog of war sight service (issue #329,
 * `docs/design/fog-of-war.md` §4, §9), over an in-memory stand-in for
 * Postgres and Redis: own sight, the alliance union (same world only), every
 * attacker's base, and the cache's hits, misses and invalidation.
 */

type Row = Record<string, unknown>;

let tables: Map<unknown, Row[]>;
let findCalls: { entity: unknown; where: Row; one?: true }[];
/** What `allianceBonusesOfUser`'s one SQL query answers (type and lit stars). */
let allianceRows: Row[];

const strings = new Map<string, string>();
const redis = memoryRedis(strings);

const em = {
  find: async (entity: unknown, where: Row) => {
    findCalls.push({ entity, where });
    return (tables.get(entity) ?? []).filter((row) => matchesWhere(row, where));
  },
  // `invalidateSight` reads a bare userid's alliance off `User` with this.
  findOne: async (entity: unknown, where: Row) => {
    findCalls.push({ entity, where, one: true });
    return (tables.get(entity) ?? []).find((row) => matchesWhere(row, where)) ?? null;
  },
  // The fixtures below always attach `save` directly, so there is nothing to load.
  populate: async () => {},
  // The attackers' bases (`ATTACKER_BASES_SQL`), else `allianceBonusesOfUser`'s query.
  execute: async (sql: string, params: unknown[] = []) => {
    if (!sql.includes("FROM bym.world_map_cell")) return allianceRows;
    executeCalls.push(sql);
    return attackerBasesLike(tables.get(AttackLogs) ?? [], tables.get(WorldMapCell) ?? [], params);
  },
};
/** The attacker-bases queries run. */
let executeCalls: string[] = [];

mock.module("../../../server.js", () => ({ postgres: { em }, redis }));

const {
  ATTACKER_BASES_SQL,
  SIGHT_CACHE_TTL_SECONDS,
  allianceSightGenerationKey,
  getPlayerSight,
  getPlayerSightView,
  invalidateAllianceSight,
  invalidatePlayerSight,
  invalidateSight,
  invalidateSightIfFlingerChanged,
  playerSightKey,
} = await import("./sightService.js");
const { allianceSightMemory, resetAllianceSights } = await import("./allianceSight.js");
const { resetSightHistory } = await import("./sightHistory.js");
const { SightCopy } = await import("../../../testing/sightCopy.js");
const { cellNumber, encodeNumbers } = await import("../../../game-rules/maproom/sightCells.js");

const WORLD = "world-1";
const OTHER_WORLD = "world-2";

/** A main save row, as `postgres.em.find(Save, ...)` would return it. */
const mainSaveRow = (
  userid: number,
  over: Partial<Row> = {},
): Row => ({
  type: BaseType.MAIN,
  userid,
  worldid: WORLD,
  homebase: [String(100 + userid), String(100 + userid)],
  flinger: 2,
  outposts: [],
  ...over,
});

const user = (userid: number, over: Partial<Row> = {}): User =>
  ({
    userid,
    alliance_id: null,
    save: mainSaveRow(userid, over),
    ...over,
  }) as unknown as User;

beforeEach(() => {
  resetAllianceSights();
  strings.clear();
  tables = new Map();
  findCalls = [];
  allianceRows = [];
});

afterEach(() => {
  strings.clear();
});

describe("getPlayerSight: a player with no world placement", () => {
  test("sees nothing, and nothing is cached", async () => {
    const noWorld = { userid: 1, alliance_id: null, save: { worldid: null } } as unknown as User;

    const sight = await getPlayerSight(noWorld);

    expect(sight).toMatchObject({ sv: "0.0.-", sources: [], revealed: [] });
    expect(await redis.get(playerSightKey(1))).toBeNull();
  });
});

describe("getPlayerSight: own circles and cells", () => {
  test("a main yard with no outposts gets one circle at its reach, and its own cell is always revealed", async () => {
    const p = user(1, { flinger: 2 }); // mainYardRange(2) = 6

    const sight = await getPlayerSight(p);

    expect(sight.sources).toEqual([{ x: 101, y: 101, reach: 6, kind: "own" }]);
    expect(sight.revealed).toEqual([{ x: 101, y: 101 }]);
  });

  test("flinger 0 still reveals the home cell, through a circle that reaches nothing", async () => {
    const p = user(1, { flinger: 0 });

    const sight = await getPlayerSight(p);

    expect(sight.sources).toEqual([{ x: 101, y: 101, reach: 0, kind: "own" }]);
    expect(sight.revealed).toEqual([{ x: 101, y: 101 }]);
  });

  test("each outpost gets its own circle from its own flinger level", async () => {
    const p = user(1, {
      flinger: 1, // mainYardRange(1) = 4
      outposts: [
        [200, 200, "out-a"],
        [300, 300, "out-b"],
      ],
    });
    tables.set(Save, [
      { baseid: "out-a", flinger: 3 }, // outpostRange(3) = 3
      { baseid: "out-b", flinger: 1 }, // outpostRange(1) = 1
    ]);

    const sight = await getPlayerSight(p);

    expect(sight.sources).toEqual([
      { x: 101, y: 101, reach: 4, kind: "own" },
      { x: 200, y: 200, reach: 3, kind: "own" },
      { x: 300, y: 300, reach: 1, kind: "own" },
    ]);
    expect(sight.revealed).toEqual([
      { x: 101, y: 101 },
      { x: 200, y: 200 },
      { x: 300, y: 300 },
    ]);
  });
});

describe("getPlayerSight: a Flinger upgrade's countdown", () => {
  const nowSeconds = () => Math.floor(Date.now() / 1000);
  /** A level 2 Flinger upgrading to 3, saved `ago` seconds back with `left` seconds to go then. */
  const upgradingYard = (baseid: string, ago: number, left: number, over: Partial<Row> = {}): Row => ({
    baseid,
    flinger: 2,
    savetime: nowSeconds() - ago,
    buildingdata: { "9": { id: 9, t: 5, l: 2, X: 0, Y: 0, cU: left, cL: 32_400 } },
    buildinghealthdata: {},
    ...over,
  });

  test("the main yard keeps its old reach while the upgrade is still counting down", async () => {
    const p = user(1, { baseid: "home-1", flinger: 2 });
    tables.set(Save, [upgradingYard("home-1", 100, 3_600)]);

    const sight = await getPlayerSight(p);

    expect(sight.sources).toEqual([{ x: 101, y: 101, reach: 6, kind: "own" }]);
  });

  test("the main yard reaches further as soon as the upgrade is done, before the yard is opened again", async () => {
    // Saved 100 s ago with 90 s left: done 10 s ago, but `flinger` still says 2.
    const p = user(1, { baseid: "home-1", flinger: 2 });
    tables.set(Save, [upgradingYard("home-1", 100, 90)]);

    const sight = await getPlayerSight(p);

    expect(sight.sources).toEqual([{ x: 101, y: 101, reach: 8, kind: "own" }]); // mainYardRange(3)
  });

  test("an outpost's finished upgrade counts without the outpost being opened", async () => {
    const p = user(1, { baseid: "home-1", flinger: 1, outposts: [[200, 200, "out-a"]] });
    tables.set(Save, [
      upgradingYard("out-a", 100, 90), // outpostRange(3) = 3
    ]);

    const sight = await getPlayerSight(p);

    expect(sight.sources).toEqual([
      { x: 101, y: 101, reach: 4, kind: "own" },
      { x: 200, y: 200, reach: 3, kind: "own" },
    ]);
  });

  test("a damaged Flinger's countdown is paused, so it keeps its old reach", async () => {
    const p = user(1, { baseid: "home-1", flinger: 2 });
    tables.set(Save, [upgradingYard("home-1", 100, 90, { buildinghealthdata: { "9": 100 } })]);

    const sight = await getPlayerSight(p);

    expect(sight.sources).toEqual([{ x: 101, y: 101, reach: 6, kind: "own" }]);
  });
});

describe("getPlayerSight: attackers", () => {
  test("reveals the current bases, on the player's world, of anyone who has ever attacked them", async () => {
    const p = user(1);
    tables.set(AttackLogs, [
      { defender_userid: 1, attacker_userid: 5 },
      { defender_userid: 1, attacker_userid: 5 }, // a second attack by the same player: not revealed twice
      { defender_userid: 1, attacker_userid: 6 },
      { defender_userid: 2, attacker_userid: 7 }, // attacked someone else, not this player
    ]);
    tables.set(WorldMapCell, [
      { world: WORLD, uid: 5, x: 500, y: 500 },
      { world: WORLD, uid: 6, x: 600, y: 600 },
      { world: WORLD, uid: 6, x: 601, y: 601 }, // an outpost of the same attacker: also revealed
      { world: WORLD, uid: 7, x: 700, y: 700 },
      { world: OTHER_WORLD, uid: 5, x: 1, y: 1 }, // same attacker, a base on a different world: ignored
    ]);

    executeCalls = [];
    const sight = await getPlayerSight(p);

    expect(sight.revealed).toEqual([
      { x: 101, y: 101 },
      { x: 500, y: 500 },
      { x: 600, y: 600 },
      { x: 601, y: 601 },
    ]);
    // One query for the attackers and their cells, and no entity read of either table.
    expect(executeCalls).toEqual([ATTACKER_BASES_SQL]);
    expect(findCalls.filter(({ entity }) => entity === AttackLogs || entity === WorldMapCell)).toEqual([]);
  });

  test("seeing an attacker's base is not being in range of it: no circle is added for one", async () => {
    const p = user(1);
    tables.set(AttackLogs, [{ defender_userid: 1, attacker_userid: 5 }]);
    tables.set(WorldMapCell, [{ world: WORLD, uid: 5, x: 500, y: 500 }]);

    const sight = await getPlayerSight(p);

    expect(sight.sources).toEqual([{ x: 101, y: 101, reach: 6, kind: "own" }]);
  });

  test("never attacked: no revealed cells beyond the player's own", async () => {
    const p = user(1);

    const sight = await getPlayerSight(p);

    expect(sight.revealed).toEqual([{ x: 101, y: 101 }]);
  });
});

describe("getPlayerSight: alliance union", () => {
  test("unions an ally's circles and own cells with the player's own, on the same world", async () => {
    const p = user(1, { alliance_id: 9 });
    tables.set(User, [
      { userid: 1, alliance_id: 9 },
      { userid: 2, alliance_id: 9 },
    ]);
    tables.set(Save, [mainSaveRow(2, { flinger: 3 })]); // mainYardRange(3) = 8

    const sight = await getPlayerSight(p);

    expect(sight.sources).toContainEqual({ x: 102, y: 102, reach: 8, kind: "ally" });
    expect(sight.revealed).toContainEqual({ x: 102, y: 102 });
  });

  test("tags the player's own circle 'own', for the minimap's two-tint drawing (#331)", async () => {
    const p = user(1, { alliance_id: 9 });
    tables.set(User, [
      { userid: 1, alliance_id: 9 },
      { userid: 2, alliance_id: 9 },
    ]);
    tables.set(Save, [mainSaveRow(2, { flinger: 3 })]);

    const sight = await getPlayerSight(p);

    expect(sight.sources).toContainEqual({ x: 101, y: 101, reach: 6, kind: "own" });
  });

  test("ignores an ally on a different world (\"allies on another world ignored\")", async () => {
    const p = user(1, { alliance_id: 9 });
    tables.set(User, [
      { userid: 1, alliance_id: 9 },
      { userid: 2, alliance_id: 9 },
    ]);
    tables.set(Save, [mainSaveRow(2, { worldid: OTHER_WORLD, flinger: 4 })]);

    const sight = await getPlayerSight(p);

    expect(sight.sources).toEqual([{ x: 101, y: 101, reach: 6, kind: "own" }]);
  });

  test("does not share an ally's attacker history (rule 4 is not unioned)", async () => {
    const p = user(1, { alliance_id: 9 });
    tables.set(User, [
      { userid: 1, alliance_id: 9 },
      { userid: 2, alliance_id: 9 },
    ]);
    tables.set(Save, [mainSaveRow(2)]);
    tables.set(AttackLogs, [{ defender_userid: 2, attacker_userid: 99 }]);
    tables.set(WorldMapCell, [{ world: WORLD, uid: 99, x: 999, y: 999 }]);

    const sight = await getPlayerSight(p);

    expect(sight.revealed).not.toContainEqual({ x: 999, y: 999 });
  });

  test("no alliance: no union, and the alliance's sight is never read", async () => {
    const p = user(1);

    await getPlayerSight(p);

    expect(findCalls.some(({ entity }) => entity === User)).toBe(false);
    expect(allianceSightMemory().alliances).toBe(0);
  });
});

describe("the Redis cache", () => {
  test("a second call within the TTL reuses the cached own sight without asking Postgres again", async () => {
    const p = user(1, {
      outposts: [[200, 200, "out-a"]],
    });
    tables.set(Save, [{ baseid: "out-a", flinger: 2 }]);

    await getPlayerSight(p);
    const queriesAfterFirst = findCalls.length;

    await getPlayerSight(p);

    expect(findCalls.length).toBe(queriesAfterFirst);
  });

  test("caches the player's own sight in Redis; the alliance's is kept in memory under a generation key", async () => {
    const p = user(1, { alliance_id: 9 });
    tables.set(User, [
      { userid: 1, alliance_id: 9 },
      { userid: 2, alliance_id: 9 },
    ]);
    tables.set(Save, [mainSaveRow(2)]);

    await getPlayerSight(p);

    expect(await redis.get(playerSightKey(1))).not.toBeNull();
    expect(await redis.get(allianceSightGenerationKey(9))).not.toBeNull();
    expect(allianceSightMemory().alliances).toBe(1);
  });

  test("the cache lives for the normal TTL", async () => {
    const p = user(1);

    await getPlayerSight(p);

    expect(await redis.ttl(playerSightKey(1))).toBe(SIGHT_CACHE_TTL_SECONDS);
  });

  test("invalidatePlayerSight drops only the player's own cache", async () => {
    const p = user(1, { alliance_id: 9 });
    tables.set(User, [{ userid: 1, alliance_id: 9 }]);
    tables.set(Save, []);

    await getPlayerSight(p);
    await invalidatePlayerSight(1);
    findCalls.length = 0;
    await getPlayerSight(p);

    expect(await redis.get(playerSightKey(1))).not.toBeNull();
    // The own half is read again; the union is not.
    expect(findCalls.some(({ entity, where }) => entity === User && "alliance_id" in where)).toBe(false);
  });

  test("invalidateAllianceSight leaves the own cache and has the union read its member list again", async () => {
    const p = user(1, { alliance_id: 9 });
    tables.set(User, [{ userid: 1, alliance_id: 9 }]);
    tables.set(Save, []);

    await getPlayerSight(p);
    await invalidateAllianceSight(9);
    findCalls.length = 0;
    await getPlayerSight(p);

    expect(await redis.get(playerSightKey(1))).not.toBeNull();
    expect(findCalls.some(({ entity, where }) => entity === User && where.alliance_id === 9)).toBe(true);
  });

  test("a dropped cache is rebuilt from Postgres on the next call", async () => {
    const p = user(1, {
      outposts: [[200, 200, "out-a"]],
    });
    tables.set(Save, [{ baseid: "out-a", flinger: 2 }]);

    const first = await getPlayerSight(p);
    await invalidatePlayerSight(1);

    // Change the underlying data: the next call must see it, not a stale cache.
    tables.set(Save, [{ baseid: "out-a", flinger: 4 }]);

    const second = await getPlayerSight(p);

    expect(second.sources).not.toEqual(first.sources);
    expect(second.sources).toContainEqual({ x: 200, y: 200, reach: 4, kind: "own" });
  });
});

describe("invalidateSight", () => {
  test("given an already-loaded user, drops their own cache and marks them in their alliance's union, without a Postgres lookup", async () => {
    const p = user(1, { alliance_id: 9 });
    tables.set(User, [{ userid: 1, alliance_id: 9 }]);
    tables.set(Save, []);

    await getPlayerSight(p);
    findCalls.length = 0;

    await invalidateSight(p);

    expect(await redis.get(playerSightKey(1))).toBeNull();
    expect(findCalls).toEqual([]);
    // The next look reads that member again.
    await getPlayerSight(p);
    expect(findCalls.some(({ entity, where, one }) => one && entity === User && where.userid === 1)).toBe(true);
  });

  test("given an already-loaded user with no alliance, drops only their own cache", async () => {
    const p = user(1);
    tables.set(Save, []);

    await getPlayerSight(p);
    await invalidateSight(p);

    expect(await redis.get(playerSightKey(1))).toBeNull();
  });

  test("given a bare userid, reads their alliance off Postgres, drops their own cache and marks them in the union", async () => {
    const p = user(1, { alliance_id: 9 });
    tables.set(User, [{ userid: 1, alliance_id: 9 }]);
    tables.set(Save, []);

    await getPlayerSight(p);
    await invalidateSight(1);
    findCalls.length = 0;

    expect(await redis.get(playerSightKey(1))).toBeNull();
    await getPlayerSight(p);
    expect(findCalls.some(({ entity, where }) => entity === Save && where.type === BaseType.MAIN && where.userid === 1)).toBe(true);
  });

  test("given a bare userid with no User row (already gone), still drops their own cache", async () => {
    const p = user(1);
    tables.set(Save, []);

    await getPlayerSight(p);
    await invalidateSight(1);

    expect(await redis.get(playerSightKey(1))).toBeNull();
  });
});

describe("invalidateSightIfFlingerChanged", () => {
  test("a no-op when the flinger level did not move", async () => {
    const p = user(1, { alliance_id: 9 });
    tables.set(User, [{ userid: 1, alliance_id: 9 }]);
    tables.set(Save, []);

    await getPlayerSight(p);
    await invalidateSightIfFlingerChanged(p, 3, 3);
    findCalls.length = 0;
    await getPlayerSight(p);

    expect(await redis.get(playerSightKey(1))).not.toBeNull();
    expect(findCalls).toEqual([]);
  });

  test("a no-op when both are undefined (an outpost whose level was never read)", async () => {
    const p = user(1);
    tables.set(Save, []);

    await getPlayerSight(p);
    await invalidateSightIfFlingerChanged(p, undefined, undefined);

    expect(await redis.get(playerSightKey(1))).not.toBeNull();
  });

  test("invalidates the player's own cache and has the union read them again when the level moved", async () => {
    const p = user(1, { alliance_id: 9 });
    tables.set(User, [{ userid: 1, alliance_id: 9 }]);
    tables.set(Save, []);

    await getPlayerSight(p);
    await invalidateSightIfFlingerChanged(p, 3, 4);

    expect(await redis.get(playerSightKey(1))).toBeNull();
    findCalls.length = 0;
    await getPlayerSight(p);
    expect(findCalls.some(({ entity, where, one }) => one && entity === User && where.userid === 1)).toBe(true);
  });
});

describe("getPlayerSight: alliance extra reach (Conquest's full Teratorn)", () => {
  test("widens the player's and every mate's circle by one cell, and changes sv", async () => {
    const p = user(1, { alliance_id: 9 });
    tables.set(User, [
      { userid: 1, alliance_id: 9 },
      { userid: 2, alliance_id: 9 },
    ]);
    tables.set(Save, [mainSaveRow(2, { flinger: 3 })]); // mainYardRange(3) = 8
    const plain = await getPlayerSight(p);

    allianceRows = [{ type: AllianceType.CONQUEST, stars: { teratorn: 10 } }];
    const wide = await getPlayerSight(p);

    expect(wide.sources).toContainEqual({ x: 101, y: 101, reach: 7, kind: "own" }); // mainYardRange(2) = 6
    expect(wide.sources).toContainEqual({ x: 102, y: 102, reach: 9, kind: "ally" });
    expect(wide.sv).not.toBe(plain.sv);
  });

  test("nine lit stars give no extra reach; a flinger 0 circle stays at 0", async () => {
    const p = user(1, { alliance_id: 9, flinger: 0 });
    tables.set(User, [{ userid: 1, alliance_id: 9 }]);
    allianceRows = [{ type: AllianceType.CONQUEST, stars: { teratorn: 10 } }];
    expect((await getPlayerSight(p)).sources).toContainEqual({ x: 101, y: 101, reach: 0, kind: "own" });

    strings.clear();
    const q = user(1, { alliance_id: 9 });
    allianceRows = [{ type: AllianceType.CONQUEST, stars: { teratorn: 9 } }];
    expect((await getPlayerSight(q)).sources).toContainEqual({ x: 101, y: 101, reach: 6, kind: "own" });
  });
});


describe("the alliance union, kept up to date in memory (server lag fix, 15 Dec 2026)", () => {
  const NOW = 1_800_000_000;
  const member = (userid: number) => user(userid, { alliance_id: 9 });
  const allianceReads = () => findCalls.filter(({ entity, where }) => entity === User && where.alliance_id === 9).length;
  const flingerReads = () => findCalls.filter(({ entity, where }) => entity === Save && "baseid" in where);
  // Each yard once: a row with no `flingerdata` is read a second time for its buildings (`flingerClocksNow`).
  const askedBaseids = () => [...new Set(flingerReads().flatMap(({ where }) => (where.baseid as { $in: string[] }).$in))];
  /** Two members: 1 (the looker, no rows) and 2 with a main yard and two outposts. */
  const twoMembers = () => {
    tables.set(User, [
      { userid: 1, alliance_id: 9 },
      { userid: 2, alliance_id: 9 },
    ]);
    tables.set(Save, [
      mainSaveRow(2, { baseid: "home-2", outposts: [[300, 300, "out-a"], [310, 310, "out-b"]] }),
      { baseid: "out-a", flinger: 2 },
      { baseid: "out-b", flinger: 3 },
    ]);
  };
  const saveOf = (baseid: string) => tables.get(Save)!.find((row) => row.baseid === baseid)!;
  const visibleAt = async (x: number, y: number) =>
    (await getPlayerSightView(member(1))).zone(x, y, 0, 0, "flat").get(`${x},${y}`);

  beforeEach(() => setSystemTime(new Date(NOW * 1000)));
  afterEach(() => setSystemTime());

  test("is read whole once; later looks read nothing for it", async () => {
    twoMembers();
    await getPlayerSight(member(1));
    expect(allianceReads()).toBe(1);

    findCalls.length = 0;
    await getPlayerSight(member(1));
    expect(findCalls.filter(({ entity }) => entity === Save || entity === User)).toEqual([]);
  });

  test("a member's write reads that member again, and only them", async () => {
    twoMembers();
    expect(await visibleAt(303, 300)).toBe(false); // out-a reaches 2
    saveOf("out-a").flinger = 4;
    await invalidateSight(2);
    findCalls.length = 0;

    expect(await visibleAt(303, 300)).toBe(true);
    expect(allianceReads()).toBe(0);
    expect(askedBaseids().sort()).toEqual(["home-2", "out-a", "out-b"]);
  });

  test("a Flinger write on one yard reads only that yard (and any new to the member)", async () => {
    twoMembers();
    expect(await visibleAt(303, 300)).toBe(false);
    saveOf("out-a").flinger = 4;
    await invalidateSightIfFlingerChanged(2, 2, 4, "out-a");
    findCalls.length = 0;

    expect(await visibleAt(303, 300)).toBe(true);
    expect(askedBaseids()).toEqual(["out-a"]);
  });

  test("a takeover ('bases') reads only the yard new to the member", async () => {
    twoMembers();
    await getPlayerSight(member(1));
    const home = tables.get(Save)!.find((row) => row.userid === 2)!;
    home.outposts = [...(home.outposts as unknown[]), [320, 320, "out-c"]];
    tables.get(Save)!.push({ baseid: "out-c", flinger: 1 });
    await invalidateSight(2, "bases");
    findCalls.length = 0;

    expect(await visibleAt(321, 320)).toBe(true);
    expect(askedBaseids()).toEqual(["out-c"]);
  });

  test("a lost base leaves the union, its cell and its circle both", async () => {
    twoMembers();
    expect(await visibleAt(311, 310)).toBe(true);
    const home = tables.get(Save)!.find((row) => row.userid === 2)!;
    home.outposts = [[300, 300, "out-a"]];
    await invalidateSight(2, "bases");

    expect(await visibleAt(310, 310)).toBe(false);
    expect(await visibleAt(311, 310)).toBe(false);
    expect(askedBaseids()).toEqual(expect.arrayContaining(["home-2", "out-a", "out-b"]));
  });

  test("a member leaving or joining is read at the next look after invalidateAllianceSight", async () => {
    twoMembers();
    expect(await visibleAt(300, 300)).toBe(true);

    tables.get(User)![1]!.alliance_id = null;
    await invalidateAllianceSight(9);
    expect(await visibleAt(300, 300)).toBe(false);

    tables.get(User)![1]!.alliance_id = 9;
    await invalidateAllianceSight(9);
    expect(await visibleAt(300, 300)).toBe(true);
  });

  test("a Flinger finishing on its own clock counts from that second, with nothing written", async () => {
    // Saved now with 120 s left on a level 1 -> 2 upgrade: outpost reach 1, then 2.
    tables.set(User, [{ userid: 1, alliance_id: 9 }, { userid: 2, alliance_id: 9 }]);
    tables.set(Save, [
      mainSaveRow(2, { baseid: "home-2", outposts: [[300, 300, "out-a"]] }),
      {
        baseid: "out-a",
        flinger: 1,
        savetime: NOW,
        buildingdata: { "9": { id: 9, t: 5, l: 1, X: 0, Y: 0, cU: 120, cL: 32_400 } },
        buildinghealthdata: {},
      },
    ]);
    expect(await visibleAt(302, 300)).toBe(false);

    setSystemTime(new Date((NOW + 119) * 1000));
    findCalls.length = 0;
    expect(await visibleAt(302, 300)).toBe(false);
    expect(flingerReads()).toEqual([]);

    setSystemTime(new Date((NOW + 120) * 1000));
    expect(await visibleAt(302, 300)).toBe(true);
    expect(askedBaseids()).toEqual(["out-a"]);
  });

  test("an offline tool dropping the generation key has the union read whole again", async () => {
    twoMembers();
    await getPlayerSight(member(1));
    saveOf("out-a").flinger = 4;
    await redis.del(allianceSightGenerationKey(9));
    findCalls.length = 0;

    expect(await visibleAt(303, 300)).toBe(true);
    expect(allianceReads()).toBe(1);
  });

  test("a member's own sight read again heals a write that announced nothing", async () => {
    tables.set(User, [{ userid: 1, alliance_id: 9 }]);
    const own = member(1);
    own.save!.baseid = "home-1";
    own.save!.outposts = [[300, 300, "out-a"]];
    tables.set(Save, [{ ...own.save, userid: 1 } as Row, { baseid: "out-a", flinger: 2 }]);
    expect(await visibleAt(303, 300)).toBe(false);

    saveOf("out-a").flinger = 4; // no invalidation
    await invalidatePlayerSight(1); // as the own half's 30 seconds running out would
    const view = await getPlayerSightView(own);
    expect(view.zone(303, 300, 0, 0, "flat").get("303,300")).toBe(true);
  });

  test("sv: a write that changes nothing keeps it, one that changes a circle moves it, a restart keeps it", async () => {
    twoMembers();
    const first = (await getPlayerSightView(member(1))).sv;

    await invalidateSight(2);
    expect((await getPlayerSightView(member(1))).sv).toBe(first);

    saveOf("out-a").flinger = 4;
    await invalidateSight(2);
    const moved = (await getPlayerSightView(member(1))).sv;
    expect(moved).not.toBe(first);

    resetAllianceSights(); // a server restart
    expect((await getPlayerSightView(member(1))).sv).toBe(moved);
  });

  test("the /sight lists and the zone answer agree with the shared rule cell by cell", async () => {
    twoMembers();
    const sight = await getPlayerSight(member(1));
    const zone = sight.zone(290, 290, 30, 30, "flat");
    const { isVisible } = await import("../../../game-rules/maproom/sight.js");
    for (const [key, seen] of zone) {
      const [x, y] = key.split(",").map(Number);
      expect(seen).toBe(isVisible({ x: x!, y: y! }, sight.sources, sight.revealed, "flat"));
    }
  });
});

describe("what a map holding an older sight is sent", () => {
  const answer = async (who: User, have: string) => (await getPlayerSightView(who)).since(have);
  const mates = () => {
    tables.set(User, [{ userid: 1, alliance_id: 9 }, { userid: 2, alliance_id: 9 }]);
    tables.set(Save, [
      mainSaveRow(1),
      mainSaveRow(2, { baseid: "home-2", outposts: [[300, 300, "out-a"]] }),
      { baseid: "out-a", flinger: 2 },
    ]);
  };
  const ally = () => user(1, { alliance_id: 9 });

  beforeEach(resetSightHistory);

  test("nothing but the version when it is the same, also after a restart", async () => {
    mates();
    const copy = new SightCopy();
    copy.apply(await answer(ally(), ""));
    expect(copy.lit(302, 300, "flat")).toBe(true);
    expect(await answer(ally(), copy.sv)).toEqual({ sv: copy.sv });
    resetAllianceSights();
    resetSightHistory();
    expect(await answer(ally(), copy.sv)).toEqual({ sv: copy.sv });
  });

  test("only the cells that changed when a mate gains ground; a base inside lit ground changes nothing", async () => {
    mates();
    const copy = new SightCopy();
    copy.apply(await answer(ally(), ""));
    const home = tables.get(Save)![1]!;
    home.outposts = [[300, 300, "out-a"], [301, 300, "out-none"]];
    await invalidateSight(2, "bases");
    expect(await answer(ally(), copy.sv)).toEqual({ sv: copy.sv });

    home.outposts = [[300, 300, "out-a"], [500, 500, "out-none"]];
    await invalidateSight(2, "bases");
    const change = await answer(ally(), copy.sv);
    expect(change).toEqual({ sv: change.sv, ally: { d: encodeNumbers([cellNumber(500, 500)]) } });
    copy.apply(change);
    expect(copy.lit(500, 500, "flat")).toBe(true);
  });

  test("the whole of it once when the server no longer knows the sight held", async () => {
    mates();
    const copy = new SightCopy();
    copy.apply(await answer(ally(), ""));
    tables.get(Save)![1]!.outposts = [];
    resetAllianceSights();
    resetSightHistory();
    const change = await answer(ally(), copy.sv);
    expect(change.own).toBeUndefined();
    expect(change.ally?.w).toBe(1);
    copy.apply(change);
    expect(copy.lit(300, 300, "flat")).toBe(false);
  });

  test("an alliance's ground goes when the player leaves it, and comes when they join", async () => {
    mates();
    const copy = new SightCopy();
    copy.apply(await answer(ally(), ""));
    copy.apply(await answer(user(1), copy.sv));
    expect(copy.sv.endsWith(".-")).toBe(true);
    expect(copy.lit(300, 300, "flat")).toBe(false);
    expect(copy.lit(101, 102, "flat")).toBe(true);
    copy.apply(await answer(ally(), copy.sv));
    expect(copy.lit(300, 300, "flat")).toBe(true);
  });

  test("an attacker's bases by what moved", async () => {
    const attackers = (cells: [number, number][]) => {
      tables.set(AttackLogs, [{ attacker_userid: 5, defender_userid: 1 }] as Row[]);
      tables.set(WorldMapCell, cells.map(([x, y]) => ({ world: WORLD, uid: 5, x, y })) as Row[]);
      return invalidatePlayerSight(1);
    };
    await attackers([[10, 10], [20, 20]]);
    const copy = new SightCopy();
    copy.apply(await answer(user(1), ""));
    expect(copy.lit(10, 10, "flat")).toBe(true);
    await attackers([[20, 20], [30, 30]]);
    const change = await answer(user(1), copy.sv);
    expect(change).toEqual({ sv: change.sv, att: { d: encodeNumbers([cellNumber(10, 10), cellNumber(30, 30)]) } });
    copy.apply(change);
    expect([copy.lit(10, 10, "flat"), copy.lit(20, 20, "flat"), copy.lit(30, 30, "flat")]).toEqual([false, true, true]);
  });

  test("another player's sight is never a starting point, however well guessed", async () => {
    const two = user(2);
    const held = (await getPlayerSightView(two)).sv;
    await answer(two, "");
    const change = await answer(user(1), held);
    expect(change.own?.w).toBe(1);
  });
});
