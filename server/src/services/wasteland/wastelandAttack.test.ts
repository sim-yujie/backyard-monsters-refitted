import { afterAll, afterEach, beforeEach, describe, expect, mock, test } from "bun:test";
import type { Context } from "koa";

import type { AbandonedOutcome } from "../base/combat/abandonedAttack.js";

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
const { ringPayout } = await import("./wastelandLoot.js");
const { NORMAL_TOWER_FOR, frostTowersOf } = await import("../../game-data/events/wastelandArms.js");
type Kept = import("./wasteland.js").WastelandYardState;

/** What the map keeps of each yard (`baseid` -> state), as the gate hands it back. */
const kept = new Map<string, Kept>();
const gateCalls: { attackerId: number; ownerId: number; baseid: string }[] = [];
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
    return { slot, runStart: RUN_START, yard: wastelandYardOf(slot, ringPayout(null, slot.ring)), kept: kept.get(baseid) };
  },
  landWastelandYard: async (...args: Parameters<typeof realFight.landWastelandYard>) => {
    if (!standIn) return realFight.landWastelandYard(...args);
    const facts = args[1];
    landCalls.push(facts);
    const cleared = facts.damage >= 90;
    return { cleared, throneCleared: cleared && facts.baseid === THRONE_BASEID, helperShiny: cleared && facts.attackerId !== facts.ownerId ? 3 : 0 };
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
const inputs: import("../base/combat/abandonedAttack.js").AbandonedInput[] = [];
mock.module("../base/combat/replayRunner.js", () => ({
  ...realRunner,
  replayAbandonedInWorker: async (...args: Parameters<typeof realRunner.replayAbandonedInWorker>) => {
    if (!standIn) return realRunner.replayAbandonedInWorker(...args);
    inputs.push(args[0]);
    return canned ? outcome(canned) : realRunner.replayAbandonedInWorker(...args);
  },
}));

const { startWastelandAttack } = await import("../../controllers/wasteland/wastelandAttack.js");
const { baseSave } = await import("../../controllers/base/save/baseSave.js");
const { combatConfig } = await import("../../config/CombatConfig.js");
const MODE = combatConfig.mode;
const { wastelandSessionKey, readWastelandFacts, readWastelandSession } = await import("./wastelandSession.js");
const { rowlessKindOf, storeRowlessCheckpoint, readRowlessCheckpoint } = await import("../base/rowlessCheckpoint.js");
const { landWastelandFromCheckpoint, wastelandReplayInput } = await import("./wastelandLanding.js");
const { THRONE_KRAMPUS_KEY, servedWastelandYard, throneKrampusFullHp } = await import("./wastelandServe.js");
const { replayAbandonedAttack } = await import("../base/combat/abandonedAttack.js");
const { FROSTIFY, THRONE_KRAMPUS } = await import("../../game-rules/combat/index.js");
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
    const fresh = wastelandYardOf(slot, ringPayout(null, slot.ring));
    const first = Object.keys(fresh.buildingdata as object)[0]!;
    const { yard, throneKrampusHp } = servedWastelandYard(slot, fresh, {
      health: { [first]: 12 },
      looted: { r1: 1000, r2: 0, r3: 0, r4: 0 },
    });
    expect(throneKrampusHp).toBeNull();
    expect(yard.buildinghealthdata).toEqual({ [first]: 12 });
    expect((yard.resources as Record<string, number>).r1).toBe((fresh.resources as Record<string, number>).r1 - 1000);
    const types = Object.values(yard.buildingdata as Record<string, { t: number }>).map((one) => one.t);
    // Frostmaw's defences, the frost towers its arm does not hold standing as their normal towers (`wastelandArms.ts`).
    const standIns = Object.values(NORMAL_TOWER_FOR).map((one) => one.type);
    for (const from of Object.keys(FROSTIFY)) if (!standIns.includes(Number(from))) expect(types).not.toContain(Number(from));
    expect(types.filter((t) => t >= 160 && t <= 164).every((t) => frostTowersOf(slot).includes(t))).toBe(true);

    const throne = WASTELAND_SLOTS.find((one) => one.baseid === THRONE_BASEID)!;
    expect(servedWastelandYard(throne, wastelandYardOf(throne, ringPayout(null, throne.ring)), undefined).throneKrampusHp).toBe(throneKrampusFullHp());
    const hurt = servedWastelandYard(throne, wastelandYardOf(throne, ringPayout(null, throne.ring)), {
      health: {},
      looted: { r1: 0, r2: 0, r3: 0, r4: 0 },
      monsters: { [THRONE_KRAMPUS_KEY]: 4000 },
    });
    expect(hurt.throneKrampusHp).toBe(4000);
    expect(hurt.yard.monsters).not.toHaveProperty(THRONE_KRAMPUS_KEY);
  });
});

describe("the start", () => {
  test("asks the map's gate, serves the yard with frostmaw, and keeps the session and its facts", async () => {
    const answer = await start(LEAF);
    expect(gateCalls).toEqual([{ attackerId: ATTACKER, ownerId: ATTACKER, baseid: LEAF }]);
    expect(answer).toMatchObject({ kind: "wasteland", owner: null, throne: false, flingercapacity: 1000 });
    expect(answer.base.frostmaw).toBe(true);
    expect(answer.defenderforces.defenderChampions).toEqual([]);
    const session = await readWastelandSession(ATTACKER);
    expect(session).toMatchObject({ baseid: LEAF });
    expect(session!.session.attackid).toBe(answer.attackid);
    const facts = await readWastelandFacts(ATTACKER, LEAF, answer.attackid);
    expect(facts).toMatchObject({ ownerId: ATTACKER, runStart: RUN_START, throneKrampusHp: null });
  });

  test("the Ice Throne's Krampus is in the defence, level 6 with 3 crystals", async () => {
    const answer = await start(THRONE_BASEID);
    expect(answer.throne).toBe(true);
    expect(answer.defenderforces.defenderChampions).toEqual([
      { t: THRONE_KRAMPUS.t, l: THRONE_KRAMPUS.level, pl: THRONE_KRAMPUS.powerLevel, hp: throneKrampusFullHp() },
    ]);
  });

  test("a friend's map: the gate is asked for the owner's yard, the answer names the owner", async () => {
    const answer = await start(LEAF, FRIEND);
    expect(gateCalls[0]).toEqual({ attackerId: ATTACKER, ownerId: FRIEND, baseid: LEAF });
    expect(answer.owner).toBe(FRIEND);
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
    expect(landCalls[0]!.monsters).toBeUndefined();
    expect(ctx.body).toMatchObject({ frostmaw: true, wasteland: { baseid: LEAF, owner: null, damage: 55, cleared: false } });
    expect(userSave.resources.r1).toBe(5000);
    expect(store.has(wastelandSessionKey(ATTACKER))).toBe(false);

    const again = finalSave(LEAF, attackid);
    expect(await run(again)).toBeNull();
    expect(again.body).toMatchObject({ alreadysaved: 1, wasteland: ctx.body.wasteland });
    expect(landCalls).toHaveLength(1);
    expect(userSave.resources.r1).toBe(5000);
  });

  test("replays under the Frostmaw rules on the yard as served, as a tribe", async () => {
    const { attackid } = await start(LEAF);
    canned = { damage: 10 };
    expect(await run(finalSave(LEAF, attackid))).toBeNull();
    expect(inputs).toHaveLength(1);
    expect(inputs[0]!.frostmaw).toBe(true);
    expect(inputs[0]!.defender.kind).toBe("tribe");
  });

  test("the throne keeps its Krampus's health; a helping friend's clear reports the Shiny", async () => {
    const { attackid } = await start(THRONE_BASEID, FRIEND);
    canned = { damage: 95, defenderChampions: [{ t: THRONE_KRAMPUS.t, hp: 1234 }] };
    const ctx = finalSave(THRONE_BASEID, attackid);
    expect(await run(ctx)).toBeNull();
    expect(landCalls[0]).toMatchObject({ ownerId: FRIEND, monsters: { [THRONE_KRAMPUS_KEY]: 1234 } });
    expect(ctx.body.wasteland).toMatchObject({ owner: FRIEND, cleared: true, throneCleared: true, helperShiny: 3 });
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
  test("the replay puts the Ice Throne's Krampus in the Throne under the Frostmaw rules, and only under them", async () => {
    const throne = WASTELAND_SLOTS.find((one) => one.baseid === THRONE_BASEID)!;
    const { yard, throneKrampusHp } = servedWastelandYard(throne, wastelandYardOf(throne, ringPayout(null, throne.ring)), undefined);
    const hall = Object.values(yard.buildingdata as Record<string, { t: number; X: number; Y: number }>).find((one) => one.t === 14)!;
    const session = {
      attackerid: ATTACKER,
      attackid: 1,
      startedat: now(),
      entryHoused: { [MAIN_BASEID]: { C1: 40 } },
      defenderForces: {
        bunkers: {},
        defenderLevels: {},
        defenderChampions: [{ t: THRONE_KRAMPUS.t, l: THRONE_KRAMPUS.level, pl: THRONE_KRAMPUS.powerLevel, hp: throneKrampusHp! }],
      },
      attackerAcademy: {},
    };
    const log = { v: 1, seed: 7, events: [{ kind: "fling", t: 40, x: hall.X + 60, y: hall.Y + 60, r: 30, monsters: { C1: 40 } }] };
    const input = wastelandReplayInput(
      user(),
      session as never,
      { ownerId: ATTACKER, runStart: RUN_START, served: yard, throneKrampusHp },
      log,
      4_000,
      true
    );
    expect(input).not.toBeNull();
    const fought = replayAbandonedAttack(input!);
    // The Throne holds him (no cage in a Frostmaw yard: the Town Hall stands in), so the battle reports him.
    expect(fought.defenderChampions.map((one) => one.t)).toEqual([THRONE_KRAMPUS.t]);
    // Without the Frostmaw rules there is no cage for him: he is not in the battle at all.
    expect(replayAbandonedAttack({ ...input!, frostmaw: false }).defenderChampions).toEqual([]);
  });
});
