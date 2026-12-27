import { afterAll, beforeEach, describe, expect, mock, test } from "bun:test";

/**
 * The start of an attack on a Brukkarg event yard (`eventYardAttack.ts`,
 * through the attack load): the levels the army fights at, frozen into the
 * session, and the refusal while a fight holds the player's own yard.
 *
 * The event's rules, the catch-up and the defence are stand-ins here
 * (`yardEvents.test.ts` and `armies.test.ts` cover them); the session is
 * written to an in-memory Redis.
 */

const ATTACKER = 4402;
const MAIN_BASESAVEID = 12;
const MAIN_BASEID = "7100";
const INFERNO_BASEID = "7101";
const YARD = "906";

const store = new Map<string, string>();
let userSave: Record<string, any>;
/** The main row as the database holds it now, which a locked read returns. */
let mainRow: Record<string, any>;
let infernoAcademy: Record<string, unknown> | null;
/** What the attacker's yards house as the attack starts (`catchUpArmiesForAttack`). */
let entryHoused: Record<string, Record<string, number>>;
let caughtUp = 0;

const em = {
  findOne: async (entity: { name: string }, where: Record<string, unknown>) => {
    if (entity.name !== "Save") return null;
    if (where.basesaveid === MAIN_BASESAVEID) return mainRow;
    if (where.baseid === INFERNO_BASEID) return infernoAcademy ? { academy: infernoAcademy } : null;
    return null;
  },
  persist: () => {},
  flush: async () => {},
  transactional: async (run: (tx: unknown) => Promise<unknown>) => run(em),
};

mock.module("../../../server.js", () => ({
  postgres: { em, orm: { em: {} } },
  redis: {
    get: async (key: string) => store.get(key) ?? null,
    setex: async (key: string, _ttl: number, value: string) => {
      store.set(key, value);
      return "OK";
    },
    del: async (key: string) => (store.delete(key) ? 1 : 0),
  },
}));

mock.module("../../../utils/logger.js", () => ({
  logger: { warn: mock(() => {}), error: mock(() => {}), info: mock(() => {}), debug: mock(() => {}) },
}));

// Bun keeps a module mock for every file that runs after this one, so each
// stand-in below hands over to the real module once this file is done.
let standIn = true;
afterAll(() => {
  standIn = false;
});

const REAL = {
  gate: "./yardEventGate.ts?real",
  armies: "../../yard/armies.ts?real",
  defence: "../../base/combat/defenderForces.ts?real",
  room: "../../base/combat/flingRoomAtStart.ts?real",
};

const realGate = (await import(REAL.gate)) as typeof import("./yardEventGate.js");
mock.module("./yardEventGate.js", () => ({
  ...realGate,
  requireAttackableEventYard: async (...args: Parameters<typeof realGate.requireAttackableEventYard>) =>
    standIn
      ? ({ yard: { baseid: YARD, type: "tribe", buildingdata: {}, buildinghealthdata: {}, resources: {} } } as never)
      : realGate.requireAttackableEventYard(...args),
}));

const realArmies = (await import(REAL.armies)) as typeof import("../../yard/armies.js");
mock.module("../../yard/armies.js", () => ({
  ...realArmies,
  catchUpArmiesForAttack: async (...args: Parameters<typeof realArmies.catchUpArmiesForAttack>) => {
    if (!standIn) return realArmies.catchUpArmiesForAttack(...args);
    caughtUp += 1;
    return { defender: args[0].defender, entryHoused, attackerHatched: {}, defenderHatched: {} };
  },
}));

const realDefence = (await import(REAL.defence)) as typeof import("../../base/combat/defenderForces.js");
mock.module("../../base/combat/defenderForces.js", () => ({
  ...realDefence,
  servedDefenderForces: async (...args: Parameters<typeof realDefence.servedDefenderForces>) =>
    standIn ? ({ bunkers: {}, defenderLevels: {}, defenderChampions: [] } as never) : realDefence.servedDefenderForces(...args),
}));

// The main yard's Flinger (patch 10.1): level 2 here, 1,000 a fling.
const roomAsked: string[][] = [];
const realRoom = (await import(REAL.room)) as typeof import("../../base/combat/flingRoomAtStart.js");
mock.module("../../base/combat/flingRoomAtStart.js", () => ({
  ...realRoom,
  flingRoomAtStart: async (...args: Parameters<typeof realRoom.flingRoomAtStart>) => {
    if (!standIn) return realRoom.flingRoomAtStart(...args);
    roomAsked.push([...args[1]]);
    return 1000;
  },
}));

const { startEventYardAttack } = await import("./eventYardAttack.js");
const { eventYardSessionKey, readEventYardSession } = await import("./eventYardSession.js");

const user = () => ({ userid: ATTACKER, username: "raider", save: userSave });

/** The refusal's reason, from a `ClientSafeError`. */
const refusal = async (run: Promise<unknown>): Promise<string | undefined> => {
  try {
    await run;
  } catch (err) {
    return (err as { data?: { reason?: string } }).data?.reason ?? String(err);
  }
  throw new Error("expected a refusal");
};

beforeEach(() => {
  store.clear();
  caughtUp = 0;
  userSave = {
    userid: ATTACKER,
    saveuserid: ATTACKER,
    basesaveid: MAIN_BASESAVEID,
    baseid: MAIN_BASEID,
    baseid_inferno: INFERNO_BASEID,
    type: "main",
    resources: { r1: 0, r2: 0, r3: 0, r4: 0 },
    academy: { C1: { level: 3 } },
    champion: [],
    storedata: {},
    aiattacks: null,
  };
  mainRow = userSave;
  infernoAcademy = { IC1: { level: 4 } };
  entryHoused = { [MAIN_BASEID]: { C1: 10, IC1: 3 } };
});

describe("an event yard attack's start", () => {
  test("an Inferno monster brought up from the Inferno fights at its Inferno Academy level (B10-08)", async () => {
    const started = await startEventYardAttack({ user: user() as never, baseid: YARD });

    expect(started.attackerAcademy).toMatchObject({ C1: 3, IC1: 4 });
    // The session the landing replays the battle with holds the same levels.
    const session = await readEventYardSession(ATTACKER, YARD);
    expect(session?.attackerAcademy).toMatchObject({ C1: 3, IC1: 4 });
  });

  test("an Inferno monster brings its Infernal Lab rank; a main monster keeps its main rank (inferno-ranks1)", async () => {
    userSave = { ...userSave, academy: { C1: { level: 3, powerup: 2 } } };
    mainRow = userSave;
    // The main Academy's stray entry for IC1 is never what it fights with.
    infernoAcademy = { IC1: { level: 4, powerup: 3 }, C1: { level: 6, powerup: 1 } };
    const started = await startEventYardAttack({ user: user() as never, baseid: YARD });

    expect(started.attackerRanks).toEqual({ C1: 2, IC1: 3 });
    // Frozen into the session the landing replays the battle with.
    expect((await readEventYardSession(ATTACKER, YARD))?.attackerRanks).toEqual({ C1: 2, IC1: 3 });
  });

  test("with no Inferno yard an Inferno monster fights unranked at level 1, main ranks as they are", async () => {
    userSave = { ...userSave, baseid_inferno: 0, academy: { C1: { level: 3, powerup: 2 } } };
    mainRow = userSave;
    const started = await startEventYardAttack({ user: user() as never, baseid: YARD });
    expect(started.attackerRanks).toEqual({ C1: 2 });
    expect(started.attackerAcademy).toEqual({ C1: 3 });
  });

  test("fixes the main yard's Flinger room into the session and the load (patch 10.1)", async () => {
    const started = await startEventYardAttack({ user: user() as never, baseid: YARD });
    expect(started.flingRoom).toBe(1000);
    expect(roomAsked.at(-1)).toEqual([MAIN_BASEID]);
    expect((await readEventYardSession(ATTACKER, YARD))?.flingRoom).toBe(1000);
  });

  test("an army with no Inferno monster reads the main Academy alone", async () => {
    entryHoused = { [MAIN_BASEID]: { C1: 10 } };
    infernoAcademy = null;
    const started = await startEventYardAttack({ user: user() as never, baseid: YARD });
    // The army the page is told is the one the replay holds it to.
    expect(started.attackerHoused).toEqual({ [MAIN_BASEID]: { C1: 10 } });
    expect(started.attackerAcademy).toEqual({ C1: 3 });
  });

  test("is refused while a wild monster raid or a wave holds the player's yard, before anything is written (B10-01)", async () => {
    // The fight lock as the raid's start wrote it, after this request had loaded its save.
    mainRow = { ...userSave, aiattacks: { v: 2, fight: { id: "r_1", until: Math.floor(Date.now() / 1000) + 300 } } };

    expect(await refusal(startEventYardAttack({ user: user() as never, baseid: YARD }))).toBe("raidInProgress");
    expect(caughtUp).toBe(0);
    expect(store.has(eventYardSessionKey(ATTACKER, YARD))).toBe(false);
  });

  test("a fight lock that has lapsed holds nothing: the attack starts", async () => {
    mainRow = { ...userSave, aiattacks: { v: 2, fight: { id: "r_1", until: Math.floor(Date.now() / 1000) - 5 } } };
    await startEventYardAttack({ user: user() as never, baseid: YARD });
    expect(caughtUp).toBe(1);
    expect(store.has(eventYardSessionKey(ATTACKER, YARD))).toBe(true);
  });
});
