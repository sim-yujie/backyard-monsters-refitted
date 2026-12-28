import { afterAll, afterEach, beforeEach, describe, expect, mock, test } from "bun:test";
import { afterPlaying } from "../../testing/afterPlaying.js";
import type { Context } from "koa";

import type { AbandonedOutcome } from "../base/combat/abandonedAttack.js";

/** Whose map: the draw of Drift, Gate and Hollow is per player. */
const OWNER = 2503;

/**
 * A Frozen Wasteland attack (Frostmaw) end to end on the server: the start
 * (`controllers/wasteland/wastelandAttack.ts`) serves the yard with its frost
 * defences and kept damage, on the throne its Krampus; `/base/save` lands it
 * once (`wastelandLanding.ts`), replaying it under the Frostmaw rules and
 * handing the map (`landWastelandYard`) what the yard keeps; the finaliser
 * lands one left from its checkpoint.
 *
 * The map's gate and landing (wasteland-map, `wastelandFight.ts`) are
 * stand-ins that record their calls (`wasteland.test.ts` and
 * `wastelandStore.db.test.ts` cover them); Redis is in memory.
 */

const ATTACKER = 5501;
const FRIEND = 5502;
const MAIN_BASEID = "8800";
const MAIN_BASESAVEID = 21;
const RUN_START = Math.floor(Date.now() / 1000) - 3 * 86_400;

const store = new Map<string, string>();
const sets = new Map<string, Set<string>>();
let userSave: Record<string, any>;
let transactions = 0;

const em = {
  populate: async (user: Record<string, unknown>) => {
    user.save = userSave;
  },
  findOne: async (entity: { name?: string }, where: Record<string, unknown>) =>
    entity?.name === "Save" && where.basesaveid === MAIN_BASESAVEID ? userSave : null,
  persist: () => {},
  flush: async () => {},
  // The caller's name for a help's start answer (`bym.user.username`).
  execute: async (_sql: string, params: unknown[]) => (params[0] === FRIEND ? [{ username: "FrostyHelperName2026" }] : []),
  transactional: async (run: (tx: unknown) => Promise<unknown>) => {
    transactions += 1;
    return run(em);
  },
};

mock.module("../../server.js", () => ({
  postgres: { em, orm: { em: {} } },
  redis: {
    get: async (key: string) => store.get(key) ?? null,
    setex: async (key: string, _ttl: number, value: string) => {
      store.set(key, value);
      return "OK";
    },
    set: async (key: string, value: string, ...options: string[]) => {
      if (options.includes("NX") && store.has(key)) return null;
      store.set(key, value);
      return "OK";
    },
    expire: async (key: string) => (store.has(key) ? 1 : 0),
    del: async (key: string) => (store.delete(key) ? 1 : 0),
    sadd: async (key: string, member: string) => {
      const set = sets.get(key) ?? new Set<string>();
      sets.set(key, set);
      set.add(member);
      return 1;
    },
    srem: async (key: string, member: string) => (sets.get(key)?.delete(member) ? 1 : 0),
    smembers: async (key: string) => [...(sets.get(key) ?? [])],
  },
}));

/** The dashboard's monster count rows written (`monsterUsage.ts`). */
let usageRows: Record<string, any>[] = [];
mock.module("../stats/monsterUsageStore.js", () => ({
  insertUsageRow: async (row: Record<string, any>) => {
    usageRows.push(row);
  },
}));

mock.module("../../utils/logger.js", () => ({
  logger: { warn: mock(() => {}), error: mock(() => {}), info: mock(() => {}), debug: mock(() => {}) },
}));

mock.module("../base/reportManager.js", () => ({
  logReport: async () => {},
  logAttackViolation: async () => {},
  logBanReport: async () => {},
}));

// Bun keeps a module mock for every file that runs after this one, so each
// stand-in hands over to the real module once this file is done.
let standIn = true;
afterAll(() => {
  standIn = false;
});

const { WASTELAND_SLOTS, THRONE_BASEID } = await import("../../game-data/events/wastelandMap.js");
const { wastelandYardOf } = await import("./wastelandLayouts.js");
const { wastelandBunkerAcademy } = await import("./wastelandBunkers.js");
const { ringPayout } = await import("./wastelandLoot.js");
const { NORMAL_TOWER_FOR, frostTowersOf } = await import("../../game-data/events/wastelandArms.js");
type Kept = import("./wasteland.js").WastelandYardState;

/** What the map keeps of each yard (`baseid` -> state), as the gate hands it back. */
const kept = new Map<string, Kept>();
const gateCalls: { attackerId: number; ownerId: number; baseid: string }[] = [];
const viewCalls: { viewerId: number; ownerId: number; baseid: string }[] = [];
let viewStatus: import("./wasteland.js").WastelandYardStatus = "open";
const landCalls: Record<string, any>[] = [];
const released: string[] = [];
let refuseGate: string | null = null;

const REAL_FIGHT = "./wastelandFight.ts?real";
const realFight = (await import(REAL_FIGHT)) as typeof import("./wastelandFight.js");
mock.module("./wastelandFight.js", () => ({
  ...realFight,
  wastelandAttackGate: async (...args: Parameters<typeof realFight.wastelandAttackGate>) => {
    if (!standIn) return realFight.wastelandAttackGate(...args);
    const { attackerId, ownerId, baseid } = args[1];
    gateCalls.push({ attackerId, ownerId, baseid });
    if (refuseGate) throw realFight.wastelandRefusedErr(refuseGate, { baseid });
    const slot = WASTELAND_SLOTS.find((one) => one.baseid === baseid)!;
    return { slot, runStart: RUN_START, yard: wastelandYardOf(slot, ringPayout(null, slot.ring), ownerId), kept: kept.get(baseid) };
  },
  wastelandViewGate: async (...args: Parameters<typeof realFight.wastelandViewGate>) => {
    if (!standIn) return realFight.wastelandViewGate(...args);
    const { viewerId, ownerId, baseid } = args[1];
    viewCalls.push({ viewerId, ownerId, baseid });
    if (refuseGate) throw realFight.wastelandRefusedErr(refuseGate, { baseid });
    const slot = WASTELAND_SLOTS.find((one) => one.baseid === baseid)!;
    const yard = wastelandYardOf(slot, ringPayout(null, slot.ring), ownerId);
    return { slot, runStart: RUN_START, yard, kept: kept.get(baseid), status: viewStatus };
  },
  landWastelandYard: async (...args: Parameters<typeof realFight.landWastelandYard>) => {
    if (!standIn) return realFight.landWastelandYard(...args);
    const facts = args[1];
    landCalls.push(facts);
    // The map's rule in short: a helping friend's attack never clears, it is held at 89%.
    const help = facts.attackerId !== facts.ownerId;
    const capped = help && facts.damage >= 90;
    const cleared = !help && facts.damage >= 90;
    return {
      damage: capped ? 89 : Math.floor(facts.damage),
      capped,
      cleared,
      throneCleared: cleared && facts.baseid === THRONE_BASEID,
      mapCleared: false,
      helperShiny: help && facts.damage >= 20 ? 3 : 0,
      prize: { glimmers: 0, shiny: 0 },
      decoration: null,
    };
  },
  releaseWastelandYard: async (...args: Parameters<typeof realFight.releaseWastelandYard>) => {
    if (!standIn) return realFight.releaseWastelandYard(...args);
    released.push(`${args[0]}:${args[1]}:${args[2]}`);
  },
}));

const REAL = {
  armies: "../yard/armies.ts?real",
  room: "../base/combat/flingRoomAtStart.ts?real",
  runner: "../base/combat/replayRunner.ts?real",
};
const realArmies = (await import(REAL.armies)) as typeof import("../yard/armies.js");
mock.module("../yard/armies.js", () => ({
  ...realArmies,
  catchUpArmiesForAttack: async (...args: Parameters<typeof realArmies.catchUpArmiesForAttack>) =>
    standIn
      ? { defender: args[0].defender, entryHoused: { [MAIN_BASEID]: { C1: 20 } }, attackerHatched: {}, defenderHatched: {} }
      : realArmies.catchUpArmiesForAttack(...args),
}));
const realRoom = (await import(REAL.room)) as typeof import("../base/combat/flingRoomAtStart.js");
mock.module("../base/combat/flingRoomAtStart.js", () => ({
  ...realRoom,
  flingRoomAtStart: async (...args: Parameters<typeof realRoom.flingRoomAtStart>) =>
    standIn ? 1000 : realRoom.flingRoomAtStart(...args),
}));

// The real replay runner unless a test cans the battle.
const realRunner = (await import(REAL.runner)) as typeof import("../base/combat/replayRunner.js");
let canned: Partial<AbandonedOutcome> | null = null;
let replayTimesOut = false;
const inputs: import("../base/combat/abandonedAttack.js").AbandonedInput[] = [];
mock.module("../base/combat/replayRunner.js", () => ({
  ...realRunner,
  replayAbandonedInWorker: async (...args: Parameters<typeof realRunner.replayAbandonedInWorker>) => {
    if (!standIn) return realRunner.replayAbandonedInWorker(...args);
    inputs.push(args[0]);
    if (replayTimesOut) throw new realRunner.ReplayTimeoutError(5_000);
    return canned ? outcome(canned) : realRunner.replayAbandonedInWorker(...args);
  },
}));

const { startWastelandAttack, viewWastelandYard, wastelandYardView } = await import("../../controllers/wasteland/wastelandAttack.js");
const { baseSave } = await import("../../controllers/base/save/baseSave.js");
const { combatConfig } = await import("../../config/CombatConfig.js");
const { saveReplays } = await import("../base/combat/sharedReplay.js");
const MODE = combatConfig.mode;
const { wastelandSessionKey, readWastelandFacts, readWastelandSession } = await import("./wastelandSession.js");
const { rowlessKindOf, storeRowlessCheckpoint, readRowlessCheckpoint } = await import("../base/rowlessCheckpoint.js");
const { landWastelandFromCheckpoint, wastelandReplayInput } = await import("./wastelandLanding.js");
const { KRAMPUS_KEY, THRONE_KRAMPUS_KEY, krampusFullHp, servedWastelandYard, throneKrampusFullHp, wastelandKrampus } = await import(
  "./wastelandServe.js"
);
const { replayAbandonedAttack } = await import("../base/combat/abandonedAttack.js");
const { FROSTIFY, THRONE_KRAMPUS, battleDefence, buildEngineYard, countsTowardDamage, createBattle, damagePercent, isTrap, toCombatYard } = await import("../../game-rules/combat/index.js");
const { newCheckpoint } = await import("../base/attackCheckpoint.js");

const outcome = (part: Partial<AbandonedOutcome>): AbandonedOutcome => ({
  tick: 2_400,
  buildinghealthdata: {},
  damage: 0,
  destroyed: 0,
  firedTraps: [],
  attackloot: { r1: 0, r2: 0, r3: 0, r4: 0 },
  defenderDelta: { r1: 0, r2: 0, r3: 0, r4: 0 },
  flung: { C1: 5 },
  attackerchampion: undefined,
  championsFlung: [],
  attackersiege: undefined,
  attackreport: "",
  bunkerLosses: {},
  bunkerGarrisons: {},
  defenderChampions: [],
  ...part,
});

const now = () => Math.floor(Date.now() / 1000);
const user = () => ({ userid: ATTACKER, username: "frostbiter", save: userSave }) as never;
const FLINGS = { v: 1, seed: 3, events: [{ kind: "fling", t: 40, x: 500, y: 0, r: 100, monsters: { C1: 5 } }] };
const LEAF = WASTELAND_SLOTS[0]!.baseid;

const start = (baseid: string, ownerId = ATTACKER) => startWastelandAttack(em as never, user(), { baseid, ownerId, now: now() });

const finalSave = (baseid: string, attackid: number) =>
  ({
    authUser: { userid: ATTACKER, username: "frostbiter", save: userSave },
    request: {
      body: {
        baseid,
        basesaveid: "0",
        over: "1",
        attackid: String(attackid),
        tick: "2400",
        flinglog: JSON.stringify(FLINGS),
        monsterupdate: JSON.stringify([{ baseid: MAIN_BASEID, m: { housed: { C1: 15 } } }]),
      },
    },
    ip: "127.0.0.1",
    path: "/base/save",
  }) as unknown as Context & { body: Record<string, any> };

const run = async (ctx: Context): Promise<{ data?: { reason?: string } } | null> => {
  try {
    await baseSave(ctx, async () => {});
    return null;
  } catch (caught) {
    return caught as { data?: { reason?: string } };
  }
};

beforeEach(() => {
  (combatConfig as { mode: typeof MODE }).mode = "log";
  canned = null;
  refuseGate = null;
  inputs.length = 0;
  store.clear();
  sets.clear();
  kept.clear();
  gateCalls.length = 0;
  viewCalls.length = 0;
  viewStatus = "open";
  landCalls.length = 0;
  released.length = 0;
  transactions = 0;
  userSave = {
    userid: ATTACKER,
    baseid: MAIN_BASEID,
    basesaveid: MAIN_BASESAVEID,
    resources: { r1: 0, r2: 0, r3: 0, r4: 0, r1max: 50_000_000, r2max: 50_000_000, r3max: 50_000_000, r4max: 50_000_000 },
    savetime: now(),
    buildingdata: {},
    storedata: {},
    academy: {},
    champion: [],
    rewards: {},
    researchdata: {},
    monsters: { housed: { C1: 20 } },
  };
});

afterEach(() => {
  (combatConfig as { mode: typeof MODE }).mode = MODE;
});

describe("the Wasteland's base ids", () => {
  test("301-343 are rowless Wasteland yards, their neighbours are not", () => {
    expect(rowlessKindOf("301")).toBe("wasteland");
    expect(rowlessKindOf(THRONE_BASEID)).toBe("wasteland");
    expect(rowlessKindOf("300")).not.toBe("wasteland");
    expect(rowlessKindOf("344")).not.toBe("wasteland");
  });
});

describe("the served yard", () => {
  test("frost defences on, the kept health and loot taken off; the throne's Krampus at the health he kept", () => {
    const slot = WASTELAND_SLOTS[0]!;
    const fresh = wastelandYardOf(slot, ringPayout(null, slot.ring), OWNER);
    const first = Object.keys(fresh.buildingdata as object)[0]!;
    const { yard, krampusHp } = servedWastelandYard(slot, fresh, {
      health: { [first]: 12 },
      looted: { r1: 1000, r2: 0, r3: 0, r4: 0 },
    });
    // A Drift yard's Krampus (level 2), never fought: full health.
    expect(krampusHp).toBe(krampusFullHp(0));
    expect(yard.buildinghealthdata).toEqual({ [first]: 12 });
    expect((yard.resources as Record<string, number>).r1).toBe((fresh.resources as Record<string, number>).r1 - 1000);
    const types = Object.values(yard.buildingdata as Record<string, { t: number }>).map((one) => one.t);
    // Frostmaw's defences, the frost towers its arm does not hold standing as their normal towers (`wastelandArms.ts`);
    // Tesla, Laser, Aerial Defense and bunkers stay normal (owner, 11 Dec 2026).
    const standIns = [...Object.values(NORMAL_TOWER_FOR), 22, 23, 25, 115];
    for (const from of Object.keys(FROSTIFY)) if (!standIns.includes(Number(from))) expect(types).not.toContain(Number(from));
    expect(types.filter((t) => t >= 160 && t <= 164).every((t) => frostTowersOf(slot).includes(t))).toBe(true);

    const throne = WASTELAND_SLOTS.find((one) => one.baseid === THRONE_BASEID)!;
    expect(servedWastelandYard(throne, wastelandYardOf(throne, ringPayout(null, throne.ring), OWNER), undefined).krampusHp).toBe(throneKrampusFullHp());
    const hurt = servedWastelandYard(throne, wastelandYardOf(throne, ringPayout(null, throne.ring), OWNER), {
      health: {},
      looted: { r1: 0, r2: 0, r3: 0, r4: 0 },
      monsters: { [THRONE_KRAMPUS_KEY]: 4000 },
    });
    expect(hurt.krampusHp).toBe(4000);
    expect(hurt.krampus).toEqual({ t: 6, l: 6, pl: 3, hp: 4000 });
    expect(hurt.yard.monsters).not.toHaveProperty(THRONE_KRAMPUS_KEY);
  });

  test("every ring's yards hold Krampus at the ring's level (owner, 11 Dec 2026)", () => {
    // Drift 2, Gate 3, Hollow 4, Keep 5, the Throne the level 6 boss with 3 crystals.
    const expected: Record<number, { l: number; pl: number }> = {
      0: { l: 2, pl: 0 },
      1: { l: 3, pl: 0 },
      2: { l: 4, pl: 0 },
      3: { l: 5, pl: 0 },
      4: { l: THRONE_KRAMPUS.level, pl: THRONE_KRAMPUS.powerLevel },
    };
    for (const slot of WASTELAND_SLOTS) {
      const { krampus, krampusHp } = servedWastelandYard(slot, wastelandYardOf(slot, ringPayout(null, slot.ring), OWNER), undefined);
      expect(krampus).toEqual({ t: 6, ...expected[slot.ring]!, hp: krampusHp });
      expect(wastelandKrampus(slot.ring)).toEqual({ t: 6, level: expected[slot.ring]!.l, powerLevel: expected[slot.ring]!.pl });
      expect(krampusHp).toBe(krampusFullHp(slot.ring));
      expect(krampusHp).toBeGreaterThan(0);
    }
    // Each level's health is his own: higher rings, more health.
    expect(krampusFullHp(0)).toBeLessThan(krampusFullHp(1));
    expect(krampusFullHp(1)).toBeLessThan(krampusFullHp(2));
    expect(krampusFullHp(2)).toBeLessThan(krampusFullHp(3));
    expect(krampusFullHp(3)).toBeLessThan(krampusFullHp(4));
  });

  test("each yard's Krampus keeps his own damage: one yard's health never reaches another's", () => {
    const [one, two] = [WASTELAND_SLOTS[0]!, WASTELAND_SLOTS[1]!];
    const kept = { health: {}, looted: { r1: 0, r2: 0, r3: 0, r4: 0 }, monsters: { [KRAMPUS_KEY]: 777 } };
    expect(servedWastelandYard(one, wastelandYardOf(one, ringPayout(null, one.ring), OWNER), kept).krampusHp).toBe(777);
    expect(servedWastelandYard(two, wastelandYardOf(two, ringPayout(null, two.ring), OWNER), undefined).krampusHp).toBe(krampusFullHp(two.ring));
    // Beaten to 0 he stays down; a yard's state from before every yard had a Krampus starts him full.
    expect(servedWastelandYard(one, wastelandYardOf(one, ringPayout(null, one.ring), OWNER), { ...kept, monsters: { [KRAMPUS_KEY]: 0 } }).krampusHp).toBe(0);
    expect(servedWastelandYard(one, wastelandYardOf(one, ringPayout(null, one.ring), OWNER), { ...kept, monsters: {} }).krampusHp).toBe(krampusFullHp(0));
  });
});

describe("the start", () => {
  test("asks the map's gate, serves the yard with frostmaw, and keeps the session and its facts", async () => {
    const answer = await start(LEAF);
    expect(gateCalls).toEqual([{ attackerId: ATTACKER, ownerId: ATTACKER, baseid: LEAF }]);
    expect(answer).toMatchObject({ kind: "wasteland", owner: null, throne: false, flingercapacity: 1000 });
    expect(answer.base.frostmaw).toBe(true);
    // An outer tip's Krampus, level 2, no crystals, at full health.
    expect(answer.defenderforces.defenderChampions).toEqual([{ t: 6, l: 2, pl: 0, hp: krampusFullHp(0) }]);
    const session = await readWastelandSession(ATTACKER);
    expect(session).toMatchObject({ baseid: LEAF });
    expect(session!.session.attackid).toBe(answer.attackid);
    const facts = await readWastelandFacts(ATTACKER, LEAF, answer.attackid);
    expect(facts).toMatchObject({ ownerId: ATTACKER, runStart: RUN_START, krampusHp: krampusFullHp(0) });
  });

  test("the Ice Throne's Krampus is in the defence, level 6 with 3 crystals", async () => {
    const answer = await start(THRONE_BASEID);
    expect(answer.throne).toBe(true);
    expect(answer.defenderforces.defenderChampions).toEqual([
      { t: THRONE_KRAMPUS.t, l: THRONE_KRAMPUS.level, pl: THRONE_KRAMPUS.powerLevel, hp: throneKrampusFullHp() },
    ]);
  });

  test("bunker defenders fight at their lab ranks: served in the defence, kept in the session, used by the landing's replay", async () => {
    // Owner, 11 Dec 2026: "give them the highest lab abilities they can get at those levels".
    for (const [baseid, ring] of [[LEAF, 0], [THRONE_BASEID, 4]] as const) {
      inputs.length = 0;
      const ranks = Object.fromEntries(Object.entries(wastelandBunkerAcademy(ring)).map(([id, entry]) => [id, entry.powerup ?? 0]));
      expect(Object.values(ranks)).toEqual(Object.values(ranks).map(() => (ring === 0 ? 1 : 3)));
      const answer = await start(baseid);
      expect(answer.defenderforces.defenderRanks).toEqual(ranks);
      const session = await readWastelandSession(ATTACKER);
      expect(session!.session.defenderForces?.defenderRanks).toEqual(ranks);
      canned = { damage: 10 };
      expect(await run(finalSave(baseid, answer.attackid))).toBeNull();
      expect(inputs).toHaveLength(1);
      expect(inputs[0]!.defence?.defenderRanks).toEqual(ranks);
    }
  });

  test("bunker defenders are the frost tribe's: served in the defence, kept in the session, used by the landing's replay", async () => {
    // Owner, 12 Dec 2026 (desk bunker-frost B): "for the monsters in the bunker i want them to be the frost variants".
    for (const baseid of [LEAF, THRONE_BASEID]) {
      inputs.length = 0;
      const answer = await start(baseid);
      expect(answer.defenderforces.frostBunkers).toBe(true);
      // Krampus is the yard's champion, not a bunker's: he is served as he was.
      expect(answer.defenderforces.defenderChampions.map((one) => one.t)).toEqual([THRONE_KRAMPUS.t]);
      const session = await readWastelandSession(ATTACKER);
      expect(session!.session.defenderForces?.frostBunkers).toBe(true);
      canned = { damage: 10 };
      expect(await run(finalSave(baseid, answer.attackid))).toBeNull();
      expect(inputs).toHaveLength(1);
      expect(inputs[0]!.defence?.frostBunkers).toBe(true);
    }
  });

  test("a friend's map: the gate is asked for the owner's yard, the answer names the owner", async () => {
    const answer = await start(LEAF, FRIEND);
    expect(gateCalls[0]).toEqual({ attackerId: ATTACKER, ownerId: FRIEND, baseid: LEAF });
    expect(answer.owner).toBe(FRIEND);
    // The caller's name, for the helper's "<name> lands the final blow" (owner, 13 Dec 2026).
    expect(answer.ownerName).toBe("FrostyHelperName2026");
  });

  test("the player's own map sends no owner name", async () => {
    const answer = await start(LEAF);
    expect(answer.owner).toBeNull();
    expect(answer.ownerName).toBeUndefined();
  });

  test("the gate's refusal comes back as is, and nothing is started", async () => {
    refuseGate = "ringLocked";
    const caught = await start(LEAF).catch((err) => err);
    expect(caught?.data?.reason).toBe("ringLocked");
    expect(store.has(wastelandSessionKey(ATTACKER))).toBe(false);
  });

  test("a refusal after the gate lets the yard's lock go again", async () => {
    // A wild monster raid being fought on the main yard holds it (`raidLock.ts`).
    userSave.aiattacks = { fight: { id: "raid-1", until: now() + 300 } };
    const caught = await start(LEAF).catch((err) => err);
    expect(caught).toBeTruthy();
    expect(released).toEqual([`${ATTACKER}:${LEAF}:${ATTACKER}`]);
    expect(store.has(wastelandSessionKey(ATTACKER))).toBe(false);
  });

  test("a new attack on another yard lets the last yard's lock go", async () => {
    await start(LEAF);
    const other = WASTELAND_SLOTS[1]!.baseid;
    await start(other);
    expect(released).toEqual([`${ATTACKER}:${LEAF}:${ATTACKER}`]);
  });
});

describe("the View (owner, 12 Dec 2026)", () => {
  const view = (baseid: string, ownerId = ATTACKER) => viewWastelandYard(em as never, user(), { baseid, ownerId, now: now() });
  /** A fresh yard's buildings as the attack serves them (frost towers on). */
  const attackBase = (fresh: { buildingdata?: unknown }) =>
    servedWastelandYard(WASTELAND_SLOTS.find((one) => one.baseid === LEAF)!, fresh as never, undefined).yard.buildingdata as Record<string, { t: number }>;
  /** A served yard's buildings that are Monster Bunkers. */
  const bunkersOf = (base: { buildingdata?: unknown }) =>
    Object.values(base.buildingdata as Record<string, { t: number; m?: unknown }>).filter((one) => one.t === 22);
  /** The fields the View leaves out or adds: the bunkers' contents, the traps, the ring's bunker academy, the caged Krampus. */
  const shared = (base: Record<string, any>) => {
    const { attackid: _attackid, academy: _academy, champion: _champion, ...rest } = base;
    const entries = Object.entries(rest.buildingdata as Record<string, Record<string, unknown>>);
    const traps = new Set(entries.filter(([, one]) => isTrap(Number(one.t))).map(([key, one]) => String(one.id ?? key)));
    return {
      ...rest,
      buildingdata: Object.fromEntries(
        entries
          .filter(([, one]) => !isTrap(Number(one.t)))
          .map(([key, one]) => {
            const { m: _m, ...left } = one;
            return [key, left];
          })
      ),
      buildinghealthdata: Object.fromEntries(Object.entries(rest.buildinghealthdata ?? {}).filter(([id]) => !traps.has(id))),
    };
  };

  test("serves the attack's own yard, kept damage and frost looks on, and the bunkers' contents left out", async () => {
    const slot = WASTELAND_SLOTS.find((one) => one.baseid === LEAF)!;
    const fresh = wastelandYardOf(slot, ringPayout(null, slot.ring), ATTACKER);
    const [first, second] = Object.keys(fresh.buildingdata as object);
    kept.set(LEAF, { health: { [first!]: 0, [second!]: 40 }, looted: { r1: 1000, r2: 0, r3: 0, r4: 0 }, damage: 45 });

    const looked = await view(LEAF);
    expect(viewCalls).toEqual([{ viewerId: ATTACKER, ownerId: ATTACKER, baseid: LEAF }]);
    expect(looked).toMatchObject({ kind: "wastelandView", owner: null, throne: false, status: "open", damage: 45 });
    expect(looked.base.frostmaw).toBe(true);
    // A destroyed building stays down, a damaged one damaged.
    expect(looked.base.buildinghealthdata).toEqual({ [first!]: 0, [second!]: 40 });
    // The bunkers are there, standing or down, but not what is inside them; nor the ring's bunker monsters.
    const bunkers = bunkersOf(looked.base);
    expect(bunkers.length).toBeGreaterThan(0);
    for (const bunker of bunkers) expect(bunker).not.toHaveProperty("m");
    expect(JSON.stringify(looked.base)).not.toContain('"m":');
    expect(looked.base.academy).toEqual({});
    // Nor its traps, which the attack shows only as they fire.
    const traps = Object.entries(attackBase(fresh)).filter(([, one]) => isTrap(Number(one.t)));
    expect(traps.length).toBeGreaterThan(0);
    for (const [key] of traps) {
      expect(looked.base.buildingdata as object).not.toHaveProperty(key);
      expect(looked.base.buildinghealthdata as object).not.toHaveProperty(key);
    }
    // Its Krampus waits in his cage, a Drift's: level 2, no crystals.
    expect(looked.base.champion as unknown).toEqual([{ t: THRONE_KRAMPUS.t, l: 2, pl: 0, status: 0 }]);

    // The very yard an attack starting now fights, field by field, but for what the View leaves out.
    const attack = await start(LEAF);
    expect(bunkersOf(attack.base).every((one) => one.m !== undefined)).toBe(true);
    expect(shared(looked.base)).toEqual(shared(attack.base));
  });

  test("changes nothing: no lock, no session, no attack, nothing written", async () => {
    viewStatus = "locked";
    const looked = await view(WASTELAND_SLOTS[20]!.baseid);
    expect(looked.status).toBe("locked");
    expect(gateCalls).toEqual([]);
    expect(store.size).toBe(0);
    expect(sets.size).toBe(0);
    expect(transactions).toBe(0);
    expect(landCalls).toEqual([]);
    expect(released).toEqual([]);
    expect(await readWastelandSession(ATTACKER)).toBeNull();
  });

  test("a Krampus the last attack killed is gone from his cage; the throne's is the boss", async () => {
    kept.set(LEAF, { health: {}, looted: { r1: 0, r2: 0, r3: 0, r4: 0 }, monsters: { [KRAMPUS_KEY]: 0 }, damage: 60 });
    expect((await view(LEAF)).base.champion).toEqual([]);
    const throne = await view(THRONE_BASEID);
    expect(throne.throne).toBe(true);
    expect(throne.base.champion as unknown).toEqual([{ t: THRONE_KRAMPUS.t, l: THRONE_KRAMPUS.level, pl: THRONE_KRAMPUS.powerLevel, status: 0 }]);
  });

  test("a friend's map: the gate is asked for the owner's yard; its refusal comes back as is", async () => {
    const looked = await view(LEAF, FRIEND);
    expect(viewCalls[0]).toEqual({ viewerId: ATTACKER, ownerId: FRIEND, baseid: LEAF });
    expect(looked.owner).toBe(FRIEND);
    refuseGate = "noCall";
    expect((await view(LEAF, FRIEND).catch((err) => err))?.data?.reason).toBe("noCall");
    refuseGate = "notFriend";
    expect((await view(LEAF, 9999).catch((err) => err))?.data?.reason).toBe("notFriend");
  });

  test("the route reads baseid and owner from the query", async () => {
    const ctx = { authUser: user(), query: { baseid: LEAF, owner: String(FRIEND) } } as unknown as Context & { body: Record<string, any> };
    await wastelandYardView(ctx, async () => {});
    expect(ctx.status).toBe(200);
    expect(ctx.body).toMatchObject({ error: 0, kind: "wastelandView", owner: FRIEND });
    expect(viewCalls[0]).toEqual({ viewerId: ATTACKER, ownerId: FRIEND, baseid: LEAF });
  });
});

describe("the landing", () => {
  test("hands the map the yard's damage, health and loot, once; a resent save is told it is saved", async () => {
    const { attackid } = await start(LEAF);
    canned = { buildinghealthdata: { "1": 0 }, damage: 55, attackloot: { r1: 5000, r2: 0, r3: 0, r4: 0 } };
    const ctx = finalSave(LEAF, attackid);
    expect(await run(ctx)).toBeNull();
    expect(landCalls).toHaveLength(1);
    expect(landCalls[0]).toMatchObject({
      attackerId: ATTACKER,
      ownerId: ATTACKER,
      runStart: RUN_START,
      baseid: LEAF,
      damage: 55,
      health: { "1": 0 },
      loot: { r1: 5000, r2: 0, r3: 0, r4: 0 },
    });
    // The leaf's Krampus, untouched in this replay, keeps his full health.
    expect(landCalls[0]!.monsters).toEqual({ [KRAMPUS_KEY]: krampusFullHp(0) });
    expect(ctx.body).toMatchObject({ frostmaw: true, wasteland: { baseid: LEAF, owner: null, damage: 55, cleared: false } });
    expect(userSave.resources.r1).toBe(5000);
    expect(store.has(wastelandSessionKey(ATTACKER))).toBe(false);

    const again = finalSave(LEAF, attackid);
    expect(await run(again)).toBeNull();
    expect(again.body).toMatchObject({ alreadysaved: 1, wasteland: ctx.body.wasteland });
    expect(landCalls).toHaveLength(1);
    expect(userSave.resources.r1).toBe(5000);
  });

  test("counts the army sent, once, by ring; a friend's help counts for the helper", async () => {
    usageRows = [];
    const { attackid } = await start(LEAF);
    canned = { damage: 55, flung: { C1: 5 }, destroyed: 0 };
    expect(await run(finalSave(LEAF, attackid))).toBeNull();
    expect(await run(finalSave(LEAF, attackid))).toBeNull();
    expect(usageRows).toHaveLength(1);
    expect(usageRows[0]).toMatchObject({
      attackerUserid: ATTACKER,
      attackId: attackid,
      arena: "frostmaw",
      mode: "camp",
      tribe: "frostmaw",
      campLevel: 1,
      damageBefore: 0,
      damageAfter: 55,
      defenderUserid: null,
      replayed: true,
    });
    expect(usageRows[0]!.monsters.C1).toMatchObject({ f: 5 });

    // The fight itself won (95%); the yard is held at 89% for its owner.
    const help = await start(THRONE_BASEID, FRIEND);
    canned = { damage: 95 };
    expect(await run(finalSave(THRONE_BASEID, help.attackid))).toBeNull();
    expect(usageRows[1]).toMatchObject({ attackerUserid: ATTACKER, campLevel: 5, damageAfter: 89, flattened: true });
  });

  test("replays under the Frostmaw rules on the yard as served, as a tribe", async () => {
    const { attackid } = await start(LEAF);
    canned = { damage: 10 };
    expect(await run(finalSave(LEAF, attackid))).toBeNull();
    expect(inputs).toHaveLength(1);
    expect(inputs[0]!.frostmaw).toBe(true);
    expect(inputs[0]!.defender.kind).toBe("tribe");
  });

  test("an outer tip keeps its own Krampus's health", async () => {
    const { attackid } = await start(LEAF);
    canned = { damage: 40, defenderChampions: [{ t: THRONE_KRAMPUS.t, hp: 5555 }] };
    expect(await run(finalSave(LEAF, attackid))).toBeNull();
    expect(landCalls[0]).toMatchObject({ baseid: LEAF, monsters: { [KRAMPUS_KEY]: 5555 } });
  });

  test("the throne keeps its Krampus's health; a helping friend's 95% is held at 89%, reports the Shiny, clears nothing", async () => {
    const { attackid } = await start(THRONE_BASEID, FRIEND);
    canned = { damage: 95, defenderChampions: [{ t: THRONE_KRAMPUS.t, hp: 1234 }] };
    const ctx = finalSave(THRONE_BASEID, attackid);
    expect(await run(ctx)).toBeNull();
    expect(landCalls[0]).toMatchObject({ ownerId: FRIEND, damage: 95, monsters: { [THRONE_KRAMPUS_KEY]: 1234 } });
    expect(ctx.body.wasteland).toMatchObject({ owner: FRIEND, damage: 89, capped: true, cleared: false, throneCleared: false, ring: 4, helperShiny: 3 });
    expect(ctx.body.wasteland.mapCleared).toBeUndefined();
  });

  test("a helper who flattens the yard: the map keeps health that says 89%, the helper keeps the fight's loot", async () => {
    const { attackid } = await start(LEAF, FRIEND);
    const served = (await readWastelandFacts(ATTACKER, LEAF, attackid))!.served;
    const yard = toCombatYard({ kind: "tribe", buildingdata: served.buildingdata as never });
    const flat = Object.fromEntries(yard.buildings.filter((b) => countsTowardDamage(b, {})).map((b) => [String(b.id), 0]));
    canned = { buildinghealthdata: flat, damage: 100, attackloot: { r1: 4000, r2: 0, r3: 0, r4: 0 } };
    const ctx = finalSave(LEAF, attackid);
    expect(await run(ctx)).toBeNull();
    const kept = landCalls[0]!.health as Record<string, number>;
    expect(Math.floor(damagePercent(yard, kept))).toBe(89);
    expect(landCalls[0]).toMatchObject({ damage: 100, loot: { r1: 4000 } });
    expect(userSave.resources.r1).toBe(4000);
    expect(ctx.body.wasteland).toMatchObject({ owner: FRIEND, damage: 89, capped: true, cleared: false });
  });

  test("the owner's own 100% is not held: it clears", async () => {
    const { attackid } = await start(LEAF);
    canned = { buildinghealthdata: { "1": 0 }, damage: 100 };
    const ctx = finalSave(LEAF, attackid);
    expect(await run(ctx)).toBeNull();
    expect(landCalls[0]).toMatchObject({ damage: 100, health: { "1": 0 } });
    expect(ctx.body.wasteland).toMatchObject({ owner: null, damage: 100, cleared: true });
    expect(ctx.body.wasteland.capped).toBeUndefined();
  });

  test("a throne save is not refused over his Krampus: a save's champion list cannot carry type 6", async () => {
    (combatConfig as { mode: typeof MODE }).mode = "reject";
    const { attackid } = await start(THRONE_BASEID);
    canned = { damage: 95, defenderChampions: [{ t: THRONE_KRAMPUS.t, hp: 0 }] };
    const ctx = finalSave(THRONE_BASEID, attackid);
    Object.assign(ctx.request.body as Record<string, unknown>, {
      damage: "95",
      destroyed: "1",
      buildinghealthdata: "{}",
      attackloot: JSON.stringify({ r1: 0, r2: 0, r3: 0, r4: 0 }),
    });
    expect(await run(ctx)).toBeNull();
    expect(landCalls[0]).toMatchObject({ monsters: { [THRONE_KRAMPUS_KEY]: 0 } });
    // Any other figure still has to agree.
    const other = await start(THRONE_BASEID);
    canned = { damage: 96, defenderChampions: [{ t: THRONE_KRAMPUS.t, hp: 0 }] };
    // The same yard and log as the first save: a real replay would answer it the
    // same and be shared (`sharedReplay.ts`); the stand-in answers otherwise.
    saveReplays.clear();
    const wrong = finalSave(THRONE_BASEID, other.attackid);
    Object.assign(wrong.request.body as Record<string, unknown>, { damage: "95", destroyed: "1", buildinghealthdata: "{}" });
    expect((await run(wrong))?.data?.reason).toBe("replayMismatch");
  });

  test("a save for another yard than the session's is refused, and nothing lands", async () => {
    const { attackid } = await start(LEAF);
    canned = { damage: 50 };
    const caught = await run(finalSave(WASTELAND_SLOTS[1]!.baseid, attackid));
    expect(caught).toBeTruthy();
    expect(landCalls).toHaveLength(0);
  });

  test("a final save whose replay is put off: its own battle is kept to land from (28 Dec 2026)", async () => {
    const { attackid } = await start(LEAF);
    const ref = { kind: "wasteland" as const, userid: ATTACKER, baseid: LEAF };
    const session = (await readWastelandSession(ATTACKER))!.session;
    const early = newCheckpoint(session, 0, { tick: 600, flinglog: FLINGS as never, sources: [MAIN_BASEID] }, now());
    await storeRowlessCheckpoint({ ...ref, flingerCapacity: 0, checkpoint: early });
    replayTimesOut = true;
    const caught = await afterPlaying(2_400, () => run(finalSave(LEAF, attackid)));
    replayTimesOut = false;
    expect(caught?.data?.reason).toBe("replayTimeout");
    const stored = (await readRowlessCheckpoint(ref))!;
    expect(stored.checkpoint).toMatchObject({ attackid, tick: 2_400, saved: "ended" });
    inputs.length = 0;
    canned = { damage: 30 };
    await landWastelandFromCheckpoint(user(), stored, now());
    expect(inputs[0]).toMatchObject({ tick: 2_400, left: false });
    expect(landCalls).toHaveLength(1);
  });

  test("the finaliser lands an attack left with a checkpoint", async () => {
    const { attackid } = await start(LEAF);
    const session = (await readWastelandSession(ATTACKER))!.session;
    expect(session.attackid).toBe(attackid);
    const ref = { kind: "wasteland" as const, userid: ATTACKER, baseid: LEAF };
    const checkpoint = newCheckpoint(session, 0, { tick: 600, flinglog: FLINGS as never, sources: [MAIN_BASEID] }, now());
    await storeRowlessCheckpoint({ ...ref, flingerCapacity: 0, checkpoint });
    const stored = (await readRowlessCheckpoint(ref))!;
    expect(stored).not.toBeNull();
    canned = { damage: 30 };
    await landWastelandFromCheckpoint(user(), stored, now());
    expect(landCalls).toHaveLength(1);
    expect(landCalls[0]).toMatchObject({ baseid: LEAF, damage: 30 });
    expect(await readRowlessCheckpoint(ref)).toBeNull();
    expect(store.has(wastelandSessionKey(ATTACKER))).toBe(false);
  });
});

describe("the replay itself", () => {
  test("a yard's bunker Fangs bite with frost in the landing's replay; an attack started before replays as it was fought", async () => {
    // The session and facts of a real start, on a pinned yard of its own, so no pool draw can move it:
    // a Monster Bunker of 20 level-6 Fangs, a Town Hall and a harvester, and no Krampus (his own frost bites too).
    const { attackid } = await start(LEAF);
    const stored = (await readWastelandSession(ATTACKER))!.session;
    const facts = (await readWastelandFacts(ATTACKER, LEAF, attackid))!;
    expect(stored.defenderForces?.frostBunkers).toBe(true);
    const pinned = {
      "900": { id: 900, t: 22, l: 3, X: 0, Y: 0 },
      "901": { id: 901, t: 14, l: 6, X: 300, Y: 300 },
      "902": { id: 902, t: 1, l: 10, X: 200, Y: -100 },
    };
    const yard = { ...facts, served: { ...facts.served, buildingdata: pinned, buildinghealthdata: {} } };
    const forces = { bunkers: { 900: { C8: 20 } }, defenderLevels: { C8: 6 }, defenderChampions: [], frostBunkers: true };
    const session = { ...stored, defenderForces: forces, attackerAcademy: { C12: 1 }, entryHoused: { [MAIN_BASEID]: { C12: 8 } } };
    const fling = { kind: "fling", t: 40, x: 100, y: 100, r: 30, monsters: { C12: 8 } } as const;
    const log = { v: 1, seed: 11, events: [fling] };
    const replayOf = (fought: typeof session) => wastelandReplayInput(user(), fought as never, yard as never, log, 6_000, true)!;
    const frosty = replayOf(session);
    expect(frosty.defence?.frostBunkers).toBe(true);
    // An attack started before holds a defence with no flag: its replay has plain Fangs.
    const { frostBunkers: _gone, ...before } = forces;
    const old = replayOf({ ...session, defenderForces: before as typeof forces });
    expect(old.defence).not.toHaveProperty("frostBunkers");

    // The frost itself: the battle each replay input sets up (its yard, its defence, the Frostmaw
    // rules, as `replayAbandonedAttack` builds it) frostbites the D.A.V.E.s only with the flag.
    const frostbitten = (input: typeof frosty): number => {
      const battle = createBattle(
        buildEngineYard({ buildingdata: input.defender.buildingdata as never, buildinghealthdata: {}, resources: null, kind: "tribe" }),
        { seed: log.seed, levels: { C12: 1 }, ...battleDefence(input.defence), frostmaw: true },
      );
      battle.runTo(fling.t);
      battle.apply(fling as never);
      let ticks = 0;
      while (battle.tick < 6_000 && !battle.over()) {
        battle.step();
        if (battle.creeps().some((creep) => !creep.friendly && creep.frostbitten === true)) ticks += 1;
      }
      return ticks;
    };
    expect(frostbitten(frosty)).toBeGreaterThan(0);
    expect(frostbitten(old)).toBe(0);

    // And it tells in the landing: the frostbitten D.A.V.E.s wreck less of the pinned yard.
    const frost = replayAbandonedAttack(frosty);
    const plain = replayAbandonedAttack(old);
    expect(frost.damage).toBeLessThan(plain.damage);
    // The old attack plays the same every time: the fight as it was fought.
    expect(replayAbandonedAttack(old)).toEqual(plain);
  });

  test("the replay puts the Ice Throne's Krampus in its Champion Cage, or the Throne when it has none", async () => {
    const throne = WASTELAND_SLOTS.find((one) => one.baseid === THRONE_BASEID)!;
    const { yard, krampusHp } = servedWastelandYard(throne, wastelandYardOf(throne, ringPayout(null, throne.ring), OWNER), undefined);
    const buildings = yard.buildingdata as Record<string, { t: number; X: number; Y: number }>;
    const cage = Object.values(buildings).find((one) => one.t === 114)!;
    expect(cage).toBeTruthy();
    const session = {
      attackerid: ATTACKER,
      attackid: 1,
      startedat: now(),
      entryHoused: { [MAIN_BASEID]: { C1: 40 } },
      defenderForces: {
        bunkers: {},
        defenderLevels: {},
        defenderChampions: [{ t: THRONE_KRAMPUS.t, l: THRONE_KRAMPUS.level, pl: THRONE_KRAMPUS.powerLevel, hp: krampusHp }],
      },
      attackerAcademy: {},
    };
    const log = { v: 1, seed: 7, events: [{ kind: "fling", t: 40, x: cage.X + 60, y: cage.Y + 60, r: 30, monsters: { C1: 40 } }] };
    const replayOf = (served: typeof yard) =>
      wastelandReplayInput(user(), session as never, { ownerId: ATTACKER, runStart: RUN_START, served, krampusHp }, log, 4_000, true);
    const input = replayOf(yard);
    expect(input).not.toBeNull();
    // His Champion Cage holds him, so the battle reports him, with or without the Frostmaw rules.
    expect(replayAbandonedAttack(input!).defenderChampions.map((one) => one.t)).toEqual([THRONE_KRAMPUS.t]);
    expect(replayAbandonedAttack({ ...input!, frostmaw: false }).defenderChampions.map((one) => one.t)).toEqual([THRONE_KRAMPUS.t]);
    // A yard the owner left without a cage: the Throne (Town Hall) stands in, under the Frostmaw rules only.
    const caged = Object.entries(buildings).find(([, one]) => one.t === 114)![0];
    const { [caged]: _gone, ...uncaged } = buildings;
    const bare = replayOf({ ...yard, buildingdata: uncaged } as typeof yard);
    expect(replayAbandonedAttack(bare!).defenderChampions.map((one) => one.t)).toEqual([THRONE_KRAMPUS.t]);
    expect(replayAbandonedAttack({ ...bare!, frostmaw: false }).defenderChampions).toEqual([]);
  });
});

const { answerFrostmaw, wastelandAnswer, wastelandLandingCleared } = await import("../../controllers/wasteland/wastelandAttack.js");
const { recordLandedResult } = await import("../base/landedResult.js");
const { ANGRY_TOWER_LEVELS, isAngryTower, readWastelandAngry, towerTopLevel, wastelandAngryKey } = await import("./frostmawAnswer.js");

describe("Frostmaw's answer after a battle (owner, 13 Dec 2026)", () => {

  /** An attack on `baseid` landed with `loot`, clearing the yard unless `damage` is under 90; its attack id. */
  const landedAttack = async (baseid: string, loot = { r1: 0, r2: 0, r3: 0, r4: 0 }, damage = 95): Promise<number> => {
    const { attackid } = await start(baseid);
    canned = { damage, attackloot: loot };
    const ctx = finalSave(baseid, attackid);
    expect(await run(ctx)).toBeNull();
    expect(ctx.body.wasteland.attackid).toBe(attackid);
    return attackid;
  };

  type Building = { t: number; l: number };
  const towersOf = (answer: { base: { buildingdata?: unknown } }): [string, Building][] =>
    Object.entries(answer.base.buildingdata as Record<string, Building>).filter(([, one]) => isAngryTower(one.t));

  test("the polite answer changes nothing: the next yard is served as before", async () => {
    const attackid = await landedAttack(LEAF);
    expect(await answerFrostmaw(ATTACKER, { baseid: LEAF, attackid, answer: "polite" })).toEqual({ answer: "polite", angry: false });
    expect(await readWastelandAngry(ATTACKER)).toBe(false);
    const next = await start(LEAF);
    expect(next.angry).toBeUndefined();
  });

  test("trash talk: the next attack's towers stand a level higher (held to their top), its facts say angry, then it is spent", async () => {
    const calm = await start(LEAF);
    const calmTowers = new Map(towersOf(calm));
    expect(calmTowers.size).toBeGreaterThan(0);
    store.clear();

    const attackid = await landedAttack(LEAF);
    expect(await answerFrostmaw(ATTACKER, { baseid: LEAF, attackid, answer: "trash" })).toEqual({ answer: "trash", angry: true });
    expect(store.has(wastelandAngryKey(ATTACKER))).toBe(true);

    const angry = await start(LEAF);
    expect(angry.angry).toBe(true);
    for (const [key, tower] of towersOf(angry)) {
      const before = Number(calmTowers.get(key)!.l ?? 1);
      expect(tower.l).toBe(Math.min(towerTopLevel(tower.t), before + ANGRY_TOWER_LEVELS));
    }
    // Something really went up (the leaf's towers are far below their tops).
    expect(towersOf(angry).some(([key, tower]) => tower.l > Number(calmTowers.get(key)!.l ?? 1))).toBe(true);
    // Non-towers are as they were.
    const calmAll = calm.base.buildingdata as Record<string, Building>;
    for (const [key, one] of Object.entries(angry.base.buildingdata as Record<string, Building>)) {
      if (!isAngryTower(one.t)) expect(one.l).toEqual(calmAll[key]!.l);
    }
    const facts = await readWastelandFacts(ATTACKER, LEAF, angry.attackid);
    expect(facts!.angry).toBe(true);
    // The replay fights the raised yard: the facts keep the yard as served.
    expect(Object.fromEntries(towersOf({ base: facts!.served as never }))).toEqual(Object.fromEntries(towersOf(angry)));
    // Spent: the attack after is calm again.
    expect(await readWastelandAngry(ATTACKER)).toBe(false);
  });

  test("the angry yard's landing banks 25% more loot; the yard's own pool only loses what the replay took", async () => {
    const first = await landedAttack(LEAF);
    await answerFrostmaw(ATTACKER, { baseid: LEAF, attackid: first, answer: "trash" });
    userSave.resources.r1 = 0;
    landCalls.length = 0;

    const { attackid } = await start(LEAF);
    // (The test main yard's storage holds 10,000 of each.)
    canned = { damage: 40, attackloot: { r1: 4000, r2: 400, r3: 0, r4: 0 } };
    const ctx = finalSave(LEAF, attackid);
    expect(await run(ctx)).toBeNull();
    expect(userSave.resources.r1).toBe(5000);
    expect(userSave.resources.r2).toBe(500);
    expect(ctx.body.lootcredited).toMatchObject({ r1: 5000, r2: 500 });
    expect(ctx.body.wasteland).toMatchObject({ angry: true, attackid });
    expect(landCalls[0]!.loot).toEqual({ r1: 4000, r2: 400, r3: 0, r4: 0 });

    // The attack after it is calm: normal loot. (Its stand-in battle answers
    // the same input otherwise than the one before: not shared, `sharedReplay.ts`.)
    saveReplays.clear();
    const calm = await landedAttack(LEAF, { r1: 4000, r2: 0, r3: 0, r4: 0 });
    expect(userSave.resources.r1).toBe(9000);
    expect(calm).toBeGreaterThan(0);
  });

  test("losing or leaving the angry attack spends the anger too", async () => {
    const first = await landedAttack(LEAF);
    await answerFrostmaw(ATTACKER, { baseid: LEAF, attackid: first, answer: "trash" });
    const angry = await start(LEAF);
    expect(angry.angry).toBe(true);
    // Left without a save: the next start (which lets the left yard go) is calm.
    const next = await start(WASTELAND_SLOTS[1]!.baseid);
    expect(next.angry).toBeUndefined();
  });

  test("a start the server refuses keeps the anger for the next attack", async () => {
    const first = await landedAttack(LEAF);
    await answerFrostmaw(ATTACKER, { baseid: LEAF, attackid: first, answer: "trash" });
    refuseGate = "ringLocked";
    await expect(start(LEAF)).rejects.toBeDefined();
    refuseGate = null;
    expect(await readWastelandAngry(ATTACKER)).toBe(true);
    expect((await start(LEAF)).angry).toBe(true);
  });

  test("an answer counts only after its attack has landed, and once", async () => {
    const { attackid } = await start(LEAF);
    await expect(answerFrostmaw(ATTACKER, { baseid: LEAF, attackid, answer: "trash" })).rejects.toMatchObject({
      data: { reason: "notLanded" },
    });
    expect(await readWastelandAngry(ATTACKER)).toBe(false);

    canned = { damage: 95 };
    expect(await run(finalSave(LEAF, attackid))).toBeNull();
    // Another attack's id, or another yard: not this landing.
    await expect(answerFrostmaw(ATTACKER, { baseid: LEAF, attackid: attackid + 1, answer: "trash" })).rejects.toBeDefined();
    await expect(answerFrostmaw(ATTACKER, { baseid: WASTELAND_SLOTS[1]!.baseid, attackid, answer: "trash" })).rejects.toBeDefined();

    expect(await answerFrostmaw(ATTACKER, { baseid: LEAF, attackid, answer: "polite" })).toEqual({ answer: "polite", angry: false });
    await expect(answerFrostmaw(ATTACKER, { baseid: LEAF, attackid, answer: "trash" })).rejects.toMatchObject({
      data: { reason: "answered" },
    });
    expect(await readWastelandAngry(ATTACKER)).toBe(false);
  });

  test("after a loss (the yard still stands) a trash talk is refused and sets no anger (owner, Patch 11.4 review)", async () => {
    const attackid = await landedAttack(LEAF, undefined, 30);
    await expect(answerFrostmaw(ATTACKER, { baseid: LEAF, attackid, answer: "trash" })).rejects.toMatchObject({
      data: { reason: "notCleared" },
    });
    expect(await readWastelandAngry(ATTACKER)).toBe(false);
    expect(store.has(wastelandAngryKey(ATTACKER))).toBe(false);
    // The refusal does not take the attack's one answer: a polite one (the client sends none) still counts, calmly.
    expect(await answerFrostmaw(ATTACKER, { baseid: LEAF, attackid, answer: "polite" })).toEqual({ answer: "polite", angry: false });
    // The next yard is calm.
    expect((await start(LEAF)).angry).toBeUndefined();
  });

  test("a replay that kept failing lands nothing cleared: a trash talk after it is refused too", async () => {
    const { attackid } = await start(LEAF);
    await recordLandedResult("wasteland", ATTACKER, LEAF, attackid, {
      credited: { r1: 0, r2: 0, r3: 0, r4: 0 },
      landed: { baseid: LEAF, owner: null, damage: 0, cleared: false, throneCleared: false, helperShiny: 0, attackid },
      health: {},
    });
    await expect(answerFrostmaw(ATTACKER, { baseid: LEAF, attackid, answer: "trash" })).rejects.toMatchObject({
      data: { reason: "notCleared" },
    });
    expect(await readWastelandAngry(ATTACKER)).toBe(false);
  });

  test("every clear takes a trash talk: a yard, a Keep, the Throne, the whole map", () => {
    const late = (landed: Record<string, unknown>) => ({ landed: { baseid: LEAF, owner: null, damage: 95, helperShiny: 0, ...landed } as never });
    expect(wastelandLandingCleared(late({ cleared: true, throneCleared: false }))).toBe(true);
    expect(wastelandLandingCleared(late({ cleared: true, throneCleared: false, ring: 3 }))).toBe(true);
    expect(wastelandLandingCleared(late({ cleared: true, throneCleared: true, ring: 4 }))).toBe(true);
    expect(wastelandLandingCleared(late({ cleared: true, throneCleared: true, mapCleared: true }))).toBe(true);
    expect(wastelandLandingCleared(late({ cleared: false, throneCleared: false }))).toBe(false);
    expect(wastelandLandingCleared({})).toBe(false);
  });

  test("the route reads baseid, attackid and answer, and refuses anything else", async () => {
    const attackid = await landedAttack(LEAF);
    const ctx = { authUser: { userid: ATTACKER }, request: { body: { baseid: LEAF, attackid, answer: "trash" } } } as unknown as Context & {
      body: Record<string, unknown>;
    };
    await wastelandAnswer(ctx, async () => {});
    expect(ctx.body).toEqual({ error: 0, answer: "trash", angry: true });
    const bad = { authUser: { userid: ATTACKER }, request: { body: { baseid: LEAF, attackid, answer: "rude" } } } as unknown as Context;
    await expect(wastelandAnswer(bad, async () => {})).rejects.toMatchObject({ data: { reason: "badRequest" } });
  });
});

/*
 * The shield (owner, 15 Dec 2026): a Frozen Wasteland attack never touches
 * the attacker's own damage protection (unlike a Map Room 2 camp or a player,
 * `baseModeAttack.ts`), so the page asks nothing before it.
 */
describe("the attacker's shield", () => {
  test("a Wasteland attack starts and the shield stays", async () => {
    const until = now() + 7 * 24 * 60 * 60;
    userSave.protected = until;
    await start(LEAF);
    expect(userSave.protected).toBe(until);
  });
});
