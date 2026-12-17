import { beforeEach, describe, expect, mock, test } from "bun:test";

/**
 * Listing the attack checkpoints (every yard load and attack start does it,
 * twice, `finaliseBeforeLoad`): the same checkpoints as reading each key in
 * turn, an index entry whose key has gone dropped on the way, and every
 * checkpoint read in one MGET rather than one GET each (17 Dec 2026).
 */

const store = new Map<string, string>();
const sets = new Map<string, Set<string>>();
const calls: string[] = [];
const fakeRedis = {
  get: async (key: string) => {
    calls.push("get");
    return store.get(key) ?? null;
  },
  mget: async (...keys: string[]) => {
    calls.push("mget");
    return keys.map((key) => store.get(key) ?? null);
  },
  setex: async (key: string, _ttl: number, value: string) => {
    store.set(key, value);
    return "OK";
  },
  sadd: async (key: string, member: string) => {
    calls.push("sadd");
    sets.set(key, (sets.get(key) ?? new Set()).add(member));
    return 1;
  },
  srem: async (key: string, member: string) => {
    calls.push("srem");
    return sets.get(key)?.delete(member) ? 1 : 0;
  },
  smembers: async (key: string) => {
    calls.push("smembers");
    return [...(sets.get(key) ?? [])];
  },
};

mock.module("../../server.js", () => ({ redis: fakeRedis, postgres: {} }));

const { listCheckpoints, storeCheckpoint } = await import("./attackCheckpointStore.js");
const { ATTACK_CHECKPOINT_INDEX, attackCheckpointKey } = await import("./attackCheckpoint.js");
const { listRowlessCheckpoints, readRowlessCheckpoint, rowlessCheckpointKey, ROWLESS_CHECKPOINT_INDEX, storeRowlessCheckpoint } =
  await import("./rowlessCheckpoint.js");

const now = Math.floor(Date.now() / 1000);
const LOG = { v: 1, seed: 1834027731, events: [{ kind: "fling", t: 480, x: -615, y: 115, r: 300, monsters: { C1: 300 } }] };
const checkpoint = (attackerid: number) =>
  ({
    attackerid,
    defenderid: attackerid + 50,
    attackid: 7,
    startedat: now - 30,
    at: now - 5,
    tick: 600,
    flinglog: LOG,
    sources: ["1000239208"],
    rules: 1,
    entryHoused: {},
    defenderResources: {},
    attackerlevel: 40,
  }) as never;

beforeEach(() => {
  store.clear();
  sets.clear();
  calls.length = 0;
});

describe("listCheckpoints", () => {
  test("every stored checkpoint, read in one MGET; a member whose key has gone or will not read is dropped", async () => {
    for (const row of [11, 12, 13]) await storeCheckpoint(row, checkpoint(row + 1000));
    store.delete(attackCheckpointKey(12));
    store.set(attackCheckpointKey(13), "not json");
    sets.get(ATTACK_CHECKPOINT_INDEX)!.add("not-a-row");
    calls.length = 0;

    const found = await listCheckpoints();
    expect(found.map(({ basesaveid, checkpoint }) => [basesaveid, checkpoint.attackerid])).toEqual([[11, 1011]]);
    expect([...sets.get(ATTACK_CHECKPOINT_INDEX)!]).toEqual(["11"]);
    expect(calls.filter((call) => call !== "srem")).toEqual(["smembers", "mget"]);
    expect(calls.filter((call) => call === "srem")).toHaveLength(3);
  });

  test("an empty index asks Redis nothing more", async () => {
    expect(await listCheckpoints()).toEqual([]);
    expect(calls).toEqual(["smembers"]);
  });
});

describe("listRowlessCheckpoints", () => {
  const ref = (userid: number, baseid = "2000001") => ({ kind: "descent" as const, userid, baseid });

  test("every stored checkpoint, read in one MGET, the same as reading each in turn", async () => {
    for (const userid of [21, 22, 23]) {
      await storeRowlessCheckpoint({ ...ref(userid), flingerCapacity: 5, checkpoint: checkpoint(userid) });
    }
    // Another attacker's checkpoint under this player's key is not theirs.
    await storeRowlessCheckpoint({ ...ref(24), flingerCapacity: 5, checkpoint: checkpoint(99) });
    store.delete(rowlessCheckpointKey(ref(22)));
    sets.get(ROWLESS_CHECKPOINT_INDEX)!.add("bogus");
    const oneByOne = await Promise.all([21, 22, 23, 24].map((userid) => readRowlessCheckpoint(ref(userid))));
    calls.length = 0;

    const found = await listRowlessCheckpoints();
    expect(found).toEqual(oneByOne.filter((stored) => stored !== null));
    expect(found.map((stored) => stored.userid)).toEqual([21, 23]);
    expect([...sets.get(ROWLESS_CHECKPOINT_INDEX)!]).toEqual(["descent:21:2000001", "descent:23:2000001"]);
    expect(calls.filter((call) => call !== "srem")).toEqual(["smembers", "mget"]);
  });

  test("an empty index asks Redis nothing more", async () => {
    expect(await listRowlessCheckpoints()).toEqual([]);
    expect(calls).toEqual(["smembers"]);
  });
});
