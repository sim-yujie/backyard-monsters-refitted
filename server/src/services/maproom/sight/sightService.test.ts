import { afterEach, beforeEach, describe, expect, mock, test } from "bun:test";

import { BaseType } from "../../../enums/Base.js";
import { AttackLogs } from "../../../database/models/attacklogs.model.js";
import { Save } from "../../../database/models/save.model.js";
import { User } from "../../../database/models/user.model.js";
import { WorldMapCell } from "../../../database/models/worldmapcell.model.js";
import { AllianceType } from "../../../enums/Alliance.js";
import { matchesWhere } from "../../../testing/matchesWhere.js";
import { memoryRedis } from "../../../testing/memoryRedis.js";

/**
 * The Map Room 2 fog of war sight service (issue #329,
 * `docs/design/fog-of-war.md` §4, §9), over an in-memory stand-in for
 * Postgres and Redis: own sight, the alliance union (same world only), every
 * attacker's base, and the cache's hits, misses and invalidation.
 */

type Row = Record<string, unknown>;

let tables: Map<unknown, Row[]>;
let findCalls: { entity: unknown; where: Row }[];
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
  findOne: async (entity: unknown, where: Row) =>
    (tables.get(entity) ?? []).find((row) => matchesWhere(row, where)) ?? null,
  // The fixtures below always attach `save` directly, so there is nothing to load.
  populate: async () => {},
  execute: async () => allianceRows,
};

mock.module("../../../server.js", () => ({ postgres: { em }, redis }));

const {
  ALLIANCE_SIGHT_CACHE_TTL_SECONDS,
  ALLIANCE_SIGHT_MIN_TTL_SECONDS,
  SIGHT_CACHE_TTL_SECONDS,
  allianceSightBuildKey,
  allianceSightKey,
  allianceSightLockKey,
  allianceSightOldKey,
  getPlayerSight,
  invalidateAllianceSight,
  invalidatePlayerSight,
  invalidateSight,
  invalidateSightIfFlingerChanged,
  playerSightKey,
} = await import("./sightService.js");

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

    expect(sight).toEqual({ sv: sight.sv, sources: [], revealed: [] });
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

    const sight = await getPlayerSight(p);

    expect(sight.revealed).toEqual([
      { x: 101, y: 101 },
      { x: 500, y: 500 },
      { x: 600, y: 600 },
      { x: 601, y: 601 },
    ]);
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

  test("no alliance: no union, and the alliance cache is never touched", async () => {
    const p = user(1);

    await getPlayerSight(p);

    expect(findCalls.some(({ entity }) => entity === User)).toBe(false);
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

  test("caches the player's own sight and the alliance's separately", async () => {
    const p = user(1, { alliance_id: 9 });
    tables.set(User, [
      { userid: 1, alliance_id: 9 },
      { userid: 2, alliance_id: 9 },
    ]);
    tables.set(Save, [mainSaveRow(2)]);

    await getPlayerSight(p);

    expect(await redis.get(playerSightKey(1))).not.toBeNull();
    expect(await redis.get(allianceSightKey(9))).not.toBeNull();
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

    expect(await redis.get(playerSightKey(1))).toBeNull();
    expect(await redis.get(allianceSightKey(9))).not.toBeNull();
  });

  test("invalidateAllianceSight drops only the alliance's cache", async () => {
    const p = user(1, { alliance_id: 9 });
    tables.set(User, [{ userid: 1, alliance_id: 9 }]);
    tables.set(Save, []);

    await getPlayerSight(p);
    await invalidateAllianceSight(9);

    expect(await redis.get(allianceSightKey(9))).toBeNull();
    expect(await redis.get(playerSightKey(1))).not.toBeNull();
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
  test("given an already-loaded user, drops their own cache and their alliance's, without a Postgres lookup", async () => {
    const p = user(1, { alliance_id: 9 });
    tables.set(User, [{ userid: 1, alliance_id: 9 }]);
    tables.set(Save, []);

    await getPlayerSight(p);
    findCalls.length = 0;

    await invalidateSight(p);

    expect(await redis.get(playerSightKey(1))).toBeNull();
    expect(await redis.get(allianceSightKey(9))).toBeNull();
    expect(findCalls).toEqual([]);
  });

  test("given an already-loaded user with no alliance, drops only their own cache", async () => {
    const p = user(1);
    tables.set(Save, []);

    await getPlayerSight(p);
    await invalidateSight(p);

    expect(await redis.get(playerSightKey(1))).toBeNull();
  });

  test("given a bare userid, reads their alliance off Postgres and drops both caches", async () => {
    const p = user(1, { alliance_id: 9 });
    tables.set(User, [{ userid: 1, alliance_id: 9 }]);
    tables.set(Save, []);

    await getPlayerSight(p);
    await invalidateSight(1);

    expect(await redis.get(playerSightKey(1))).toBeNull();
    expect(await redis.get(allianceSightKey(9))).toBeNull();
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

    expect(await redis.get(playerSightKey(1))).not.toBeNull();
    expect(await redis.get(allianceSightKey(9))).not.toBeNull();
  });

  test("a no-op when both are undefined (an outpost whose level was never read)", async () => {
    const p = user(1);
    tables.set(Save, []);

    await getPlayerSight(p);
    await invalidateSightIfFlingerChanged(p, undefined, undefined);

    expect(await redis.get(playerSightKey(1))).not.toBeNull();
  });

  test("invalidates the player's own cache and their alliance's when the level moved", async () => {
    const p = user(1, { alliance_id: 9 });
    tables.set(User, [{ userid: 1, alliance_id: 9 }]);
    tables.set(Save, []);

    await getPlayerSight(p);
    await invalidateSightIfFlingerChanged(p, 3, 4);

    expect(await redis.get(playerSightKey(1))).toBeNull();
    expect(await redis.get(allianceSightKey(9))).toBeNull();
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

describe("the alliance union's long life (map-lag fix, 25 Nov 2026)", () => {
  const nowSeconds = () => Math.floor(Date.now() / 1000);
  const allianceOf = (mate: Row) => {
    tables.set(User, [
      { userid: 1, alliance_id: 9 },
      { userid: 2, alliance_id: 9 },
    ]);
    tables.set(Save, [mate]);
  };

  test("lives for the long TTL while no member's Flinger is about to change, the own half still 30 s", async () => {
    allianceOf(mainSaveRow(2, { baseid: "home-2" }));

    await getPlayerSight(user(1, { alliance_id: 9 }));

    expect(ALLIANCE_SIGHT_CACHE_TTL_SECONDS).toBeGreaterThan(SIGHT_CACHE_TTL_SECONDS);
    expect(await redis.ttl(allianceSightKey(9))).toBe(ALLIANCE_SIGHT_CACHE_TTL_SECONDS);
    expect(await redis.ttl(playerSightKey(1))).toBe(SIGHT_CACHE_TTL_SECONDS);
  });

  test("runs out when a member's Flinger upgrade finishes on its clock, which no write announces", async () => {
    // Saved 10 s ago with 130 s left: done 120 s from now.
    allianceOf(
      mainSaveRow(2, {
        baseid: "home-2",
        savetime: nowSeconds() - 10,
        buildingdata: { "9": { id: 9, t: 5, l: 2, X: 0, Y: 0, cU: 130, cL: 32_400 } },
        buildinghealthdata: {},
      }),
    );

    await getPlayerSight(user(1, { alliance_id: 9 }));

    const ttl = await redis.ttl(allianceSightKey(9));
    expect(ttl).toBeGreaterThanOrEqual(119);
    expect(ttl).toBeLessThanOrEqual(121);
  });

  test("three cancelled attempts return own sight only", async () => {
    allianceOf(mainSaveRow(2, { baseid: "home-2" }));
    const find = em.find;
    let loads = 0;
    // A mate takes an outpost during every attempt.
    em.find = async (entity: unknown, where: Row) => {
      if (entity === User) { loads++; await invalidateAllianceSight(9); }
      return find(entity, where);
    };
    try {
      const result = await getPlayerSight(user(1, { alliance_id: 9 }));
      expect(result.sources.filter((source) => source.kind === "ally")).toEqual([]);
      expect(loads).toBe(3);
    } finally {
      em.find = find;
    }

    expect(await redis.get(allianceSightKey(9))).toBeNull();
  });

  test("invalidateAllianceSight drops a running rebuild's mark with the union", async () => {
    await redis.set(allianceSightBuildKey(9), "a rebuild", "EX", 60);
    await invalidateAllianceSight(9);

    expect(await redis.get(allianceSightBuildKey(9))).toBeNull();
  });
});

describe("the alliance union's rebuild lock (live map stage 2, 26 Nov 2026)", () => {
  const nowSeconds = () => Math.floor(Date.now() / 1000);
  /** Alliance 9: players 1 and 2, player 2's yard at (102, 102). */
  const alliance = (mate: Row = mainSaveRow(2, { baseid: "home-2" })) => {
    tables.set(User, [
      { userid: 1, alliance_id: 9 },
      { userid: 2, alliance_id: 9 },
    ]);
    tables.set(Save, [mate]);
  };
  /** How many union rebuilds ran (each reads the members once). */
  const rebuilds = () => findCalls.filter((call) => call.entity === User && call.where.alliance_id === 9).length;
  /** Makes each union rebuild take `ms`, so readers overlap it. */
  const slowRebuilds = (ms: number) => {
    const find = em.find;
    em.find = async (entity: unknown, where: Row) => {
      if (entity === User && where.alliance_id === 9) await Bun.sleep(ms);
      return find(entity, where);
    };
    return () => {
      em.find = find;
    };
  };

  test("invalidation removes revoked old sight; concurrent readers share one rebuild", async () => {
    alliance();
    await getPlayerSight(user(1, { alliance_id: 9 }));
    await redis.setex(allianceSightOldKey(9), 600, strings.get(allianceSightKey(9))!);
    // A mate's yard moves: invalidation must revoke both copies.
    tables.set(Save, [mainSaveRow(2, { baseid: "home-2", homebase: ["150", "150"] })]);
    await invalidateAllianceSight(9);
    findCalls = [];

    const restore = slowRebuilds(60);
    try {
      const readers = await Promise.all(
        Array.from({ length: 5 }, (_, i) => getPlayerSight(user(10 + i, { alliance_id: 9 }))),
      );
      expect(rebuilds()).toBe(1);
      // Every local waiter receives the new union; nobody sees the revoked yard.
      const old = readers.filter((sight) => sight.revealed.some((cell) => cell.x === 102 && cell.y === 102));
      expect(old.length).toBe(0);
      for (const sight of readers) expect(sight.revealed).toContainEqual({ x: 150, y: 150 });
    } finally {
      restore();
    }
    // The new union is in place, and the lock is gone.
    expect(JSON.parse(strings.get(allianceSightKey(9))!).revealed).toContainEqual({ x: 150, y: 150 });
    expect(await redis.get(allianceSightLockKey(9))).toBeNull();
  });

  test("a cancelled build retries fresh state for all waiters with exactly two loads", async () => {
    alliance();
    const find = em.find;
    let loads = 0;
    em.find = async (entity: unknown, where: Row) => {
      const rows = await find(entity, where);
      if (entity === Save && where.type === BaseType.MAIN) {
        loads++;
        if (loads === 1) {
          await Bun.sleep(30);
          tables.set(Save, [mainSaveRow(2, { baseid: "home-2", homebase: ["150", "150"] })]);
          await invalidateAllianceSight(9);
        }
      }
      return rows;
    };
    try {
      const readers = await Promise.all(Array.from({ length: 8 }, (_, i) =>
        getPlayerSight(user(10 + i, { alliance_id: 9 }))));
      expect(loads).toBe(2);
      expect(rebuilds()).toBe(2);
      for (const sight of readers) {
        expect(sight.revealed).toContainEqual({ x: 150, y: 150 });
        expect(sight.revealed).not.toContainEqual({ x: 102, y: 102 });
      }
    } finally { em.find = find; }
  });

  test("with no old copy, the other readers wait for the one rebuild instead of running their own", async () => {
    alliance();
    const restore = slowRebuilds(60);
    try {
      const readers = await Promise.all(Array.from({ length: 4 }, (_, i) => getPlayerSight(user(10 + i, { alliance_id: 9 }))));
      expect(rebuilds()).toBe(1);
      for (const sight of readers) expect(sight.revealed).toContainEqual({ x: 102, y: 102 });
    } finally {
      restore();
    }
  });

  test("a later local reader never takes the old copy", async () => {
    alliance();
    await getPlayerSight(user(1, { alliance_id: 9 }));
    tables.set(Save, [mainSaveRow(2, { baseid: "home-2", homebase: ["150", "150"] })]);
    await invalidateAllianceSight(9);
    const restore = slowRebuilds(60);
    try {
      const [first, waiting] = await Promise.all([
        getPlayerSight(user(10, { alliance_id: 9 })),
        Bun.sleep(5).then(() => getPlayerSight(user(11, { alliance_id: 9 }))),
      ]);
      expect(first.revealed).toContainEqual({ x: 150, y: 150 });
      expect(waiting.revealed).toContainEqual({ x: 150, y: 150 });
      expect(waiting.revealed).not.toContainEqual({ x: 102, y: 102 });
    } finally {
      restore();
    }
  });

  test("a lock left by a dead process does not stop the union for good", async () => {
    alliance();
    await redis.set(allianceSightLockKey(9), "someone else", "EX", 10);
    const sight = await getPlayerSight(user(1, { alliance_id: 9 }));
    // A foreign lock never permits a competing rebuild; return only own sight.
    expect(sight.sources.filter((source) => source.kind === "ally")).toEqual([]);
    expect(rebuilds()).toBe(0);
    // Somebody else's lock is not released by this reader.
    expect(await redis.get(allianceSightLockKey(9))).toBe("someone else");
  });

  test("a Flinger finishing seconds away no longer makes the union live for a second", async () => {
    // Saved 10 s ago with 13 s left: done in 3 s.
    alliance(
      mainSaveRow(2, {
        baseid: "home-2",
        savetime: nowSeconds() - 10,
        buildingdata: { "9": { id: 9, t: 5, l: 2, X: 0, Y: 0, cU: 13, cL: 32_400 } },
        buildinghealthdata: {},
      }),
    );
    await getPlayerSight(user(1, { alliance_id: 9 }));
    expect(await redis.ttl(allianceSightKey(9))).toBe(ALLIANCE_SIGHT_MIN_TTL_SECONDS);
  });

  test("a drop preserves mutual exclusion while cancelling publication", async () => {
    await redis.set(allianceSightLockKey(9), "a rebuild", "EX", 10);
    await invalidateAllianceSight(9);
    expect(await redis.get(allianceSightLockKey(9))).toBe("a rebuild");
  });
});


test("a cancelled or expired builder cannot publish or release a replacement lock", async () => {
  tables.set(User, [{ userid: 2, alliance_id: 9 }]);
  tables.set(Save, [mainSaveRow(2, { baseid: "home-2" })]);
  const find = em.find;
  em.find = async (entity: unknown, where: Row) => {
    if (entity === User) await redis.set(allianceSightLockKey(9), "replacement", "EX", 10);
    return find(entity, where);
  };
  try {
    const result = await getPlayerSight(user(1, { alliance_id: 9 }));
    expect(result.sources.filter((source) => source.kind === "ally")).toEqual([]);
    expect(await redis.get(allianceSightKey(9))).toBeNull();
    expect(await redis.get(allianceSightLockKey(9))).toBe("replacement");
  } finally { em.find = find; }
});
