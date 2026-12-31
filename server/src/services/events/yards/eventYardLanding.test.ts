import { afterEach, beforeEach, describe, expect, mock, test } from "bun:test";
import { afterPlaying } from "../../../testing/afterPlaying.js";
import type { Context } from "koa";

import type { AbandonedOutcome } from "../../base/combat/abandonedAttack.js";

/**
 * The Brukkarg event yard landing (beta 10, `eventYardLanding.ts`), through
 * `/base/save`: bound to the attack the load minted, the server's battle
 * landed once; the yard is beaten when its Town Hall falls or the attack
 * wrecks it to 90%; the prize for that many yards is paid in the landing,
 * once; a resent save is told it is saved, with that landing (patch 10.2).
 * The yard store is in memory here
 * (`yardStore.db.test.ts` covers the SQL).
 */

const ATTACKER = 4401;
const MAIN_BASEID = "7000";
const ATTACK_ID = 7171;
const RUN_START = Math.floor(Date.now() / 1000) - 600;

const store = new Map<string, string>();
const sets = new Map<string, Set<string>>();
let userSave: Record<string, any>;
/**
 * The attacker's main row as the database holds it, which a locked read
 * returns: `userSave` itself unless a test saves something on it meanwhile.
 */
let mainRow: Record<string, any>;
/** The rows the landing handed to its flush. */
let persisted: unknown[] = [];
let transactions = 0;

const em = {
  populate: async (user: Record<string, unknown>) => {
    user.save = userSave;
  },
  findOne: async (entity: { name?: string }, where: Record<string, unknown>, options?: { lockMode?: unknown }) =>
    entity?.name === "Save" && options?.lockMode !== undefined && where.basesaveid === mainRow.basesaveid ? mainRow : null,
  persist: (row: unknown) => {
    persisted.push(row);
  },
  flush: async () => {},
  transactional: async (run: (tx: unknown) => Promise<unknown>) => {
    transactions += 1;
    return run(em);
  },
};

mock.module("../../../server.js", () => ({
  postgres: { em, orm: { em: {} } },
  redis: {
    get: async (key: string) => store.get(key) ?? null,
    mget: async (...keys: string[]) => keys.map((key) => store.get(key) ?? null),
    setex: async (key: string, _ttl: number, value: string) => {
      store.set(key, value);
      return "OK";
    },
    set: async (key: string, value: string, ...options: string[]) => {
      if (options.includes("NX") && store.has(key)) return null;
      store.set(key, value);
      return "OK";
    },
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
mock.module("../../stats/monsterUsageStore.js", () => ({
  insertUsageRow: async (row: Record<string, any>) => {
    usageRows.push(row);
  },
}));

mock.module("../../../utils/logger.js", () => ({
  logger: { warn: mock(() => {}), error: mock(() => {}), info: mock(() => {}), debug: mock(() => {}) },
}));

mock.module("../../base/reportManager.js", () => ({
  logReport: async () => {},
  logAttackViolation: async () => {},
  logBanReport: async () => {},
}));

// The real replay runner unless a test cans the battle (Bun keeps module mocks across files).
const REAL_RUNNER = "../../base/combat/replayRunner.ts?real";
const realRunner = (await import(REAL_RUNNER)) as typeof import("../../base/combat/replayRunner.js");
let canned: Partial<AbandonedOutcome> | null = null;
let replayTimesOut = false;
/** Every battle the landings fought. */
const inputs: import("../../base/combat/abandonedAttack.js").AbandonedInput[] = [];
mock.module("../../base/combat/replayRunner.js", () => ({
  ...realRunner,
  replayAbandonedInWorker: async (...args: Parameters<typeof realRunner.replayAbandonedInWorker>) => {
    inputs.push(args[0]);
    if (replayTimesOut) throw new realRunner.ReplayTimeoutError(5_000);
    return canned ? outcome(canned) : realRunner.replayAbandonedInWorker(...args);
  },
}));

// The yard store in memory; its pure rules (repair, landed state) stay real.
const REAL_STORE = "./yardStore.ts?real";
const realStore = (await import(REAL_STORE)) as typeof import("./yardStore.js");
const yards = new Map<string, import("./yardStore.js").YardState>();
const prizes = new Set<number>();
mock.module("./yardStore.js", () => ({
  ...realStore,
  readYardStates: async () => new Map(yards),
  readYardState: async (_em: unknown, _userid: number, _run: string, baseid: string) => yards.get(baseid) ?? null,
  writeYardState: async (_em: unknown, _userid: number, _run: string, baseid: string, state: import("./yardStore.js").YardState) => {
    yards.set(baseid, state);
  },
  readYardCopy: async () => null,
  // Any yard with buildings does for a stored bonus copy.
  readBonusCopy: async () => EVENT_YARDS_MAP.get("904"),
  markPrizePaid: async (_em: unknown, _userid: number, _run: string, count: number) => {
    if (prizes.has(count)) return false;
    prizes.add(count);
    return true;
  },
}));

const { baseSave } = await import("../../../controllers/base/save/baseSave.js");
const { combatConfig } = await import("../../../config/CombatConfig.js");
const MODE = combatConfig.mode;
const { serialiseAttackSession } = await import("../../base/attackSession.js");
const { eventYardSessionKey } = await import("./eventYardSession.js");
const { setYardEventRuns } = await import("./yardEventRun.js");
const { memoryCoinStore, useCoinStore } = await import("../eventCoins.js");
const { EVENT_YARDS_MAP } = await import("../../../game-data/tribes/events/index.js");
const { CARNAGE_GLIMMERS } = await import("../../../game-data/events/yardEvents.js");
const { attackCheckpoint } = await import("../../../controllers/base/attackCheckpoint.js");
const { readRowlessCheckpoint } = await import("../../base/rowlessCheckpoint.js");
const { landEventYardFromCheckpoint } = await import("./eventYardLanding.js");
const { RULES_VERSION } = await import("../../defences/rulesVersion.js");
const { MAX_CHECKPOINT_TICK } = await import("../../base/attackCheckpoint.js");
const { replayAbandonedAttack } = await import("../../base/combat/abandonedAttack.js");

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

const startSession = (baseid: string, rules?: string) =>
  store.set(
    eventYardSessionKey(ATTACKER, baseid),
    serialiseAttackSession({
      attackerid: ATTACKER,
      attackid: ATTACK_ID,
      startedat: now(),
      entryHoused: { [MAIN_BASEID]: { C1: 20 } },
      defenderForces: { bunkers: {}, defenderLevels: {}, defenderChampions: [] } as never,
      attackerAcademy: {},
      ...(rules && { rules }),
    })
  );

const FLINGS = { v: 1, seed: 3, events: [{ kind: "fling", t: 40, x: 500, y: 0, r: 100, monsters: { C1: 5 } }] };

const finalSave = (baseid: string) =>
  ({
    authUser: { userid: ATTACKER, username: "raider" },
    request: {
      body: {
        baseid,
        basesaveid: "0",
        over: "1",
        attackid: String(ATTACK_ID),
        tick: "2400",
        flinglog: JSON.stringify(FLINGS),
        monsterupdate: JSON.stringify([{ baseid: MAIN_BASEID, m: { housed: { C1: 15 } } }]),
      },
    },
    ip: "127.0.0.1",
    path: "/base/save",
  }) as unknown as Context & { body: { eventyard?: Record<string, any> } };

const run = async (ctx: Context): Promise<{ data?: { reason?: string } } | null> => {
  try {
    await baseSave(ctx, async () => {});
    return null;
  } catch (caught) {
    return caught as { data?: { reason?: string } };
  }
};

const hallOf = (baseid: string): string =>
  String(Object.values(EVENT_YARDS_MAP.get(baseid)!.buildingdata as Record<string, { t: number; id: number }>).find((b) => b.t === 14)!.id);

let coins: ReturnType<typeof memoryCoinStore>;
let previousCoins: ReturnType<typeof useCoinStore>;

beforeEach(() => {
  (combatConfig as { mode: typeof MODE }).mode = "log";
  canned = null;
  inputs.length = 0;
  store.clear();
  yards.clear();
  prizes.clear();
  transactions = 0;
  coins = memoryCoinStore();
  previousCoins = useCoinStore(coins);
  setYardEventRuns([{ event: "carnage", startsAt: RUN_START, endsAt: RUN_START + 7 * 86_400 }]);
  userSave = {
    userid: ATTACKER,
    baseid: MAIN_BASEID,
    basesaveid: 11,
    resources: { r1: 0, r2: 0, r3: 0, r4: 0, r1max: 1_000_000, r2max: 1_000_000, r3max: 1_000_000, r4max: 1_000_000 },
    savetime: now(),
    buildingdata: {},
    storedata: {},
    academy: {},
    champion: [],
    rewards: {},
    researchdata: {},
    monsters: { housed: { C1: 20 } },
  };
  mainRow = userSave;
  persisted = [];
});

afterEach(() => {
  canned = null;
  useCoinStore(previousCoins);
  setYardEventRuns([]);
  (combatConfig as { mode: typeof MODE }).mode = MODE;
});

describe("an event yard's landing", () => {
  test("the Town Hall falls below 90%: the yard is beaten, its Glimmers paid once, the session ended", async () => {
    startSession("906");
    canned = { buildinghealthdata: { [hallOf("906")]: 0 }, damage: 40 };
    const ctx = finalSave("906");
    expect(await run(ctx)).toBeNull();
    expect(ctx.body.eventyard).toMatchObject({ event: "carnage", won: true, beaten: 1, prizes: [{ yards: 1, glimmers: CARNAGE_GLIMMERS[0] }] });
    expect(yards.get("906")).toMatchObject({ destroyed: true });
    expect(coins.balances.get(ATTACKER)).toBe(CARNAGE_GLIMMERS[0]);
    expect(transactions).toBe(1);
    expect(store.has(eventYardSessionKey(ATTACKER, "906"))).toBe(false);

    // The same save again: the attack is over, nothing lands twice, and it
    // is told it is saved, with the landing's result (patch 10.2).
    const again = finalSave("906");
    expect(await run(again)).toBeNull();
    expect(again.body).toMatchObject({ alreadysaved: 1, eventyard: ctx.body.eventyard });
    expect(coins.balances.get(ATTACKER)).toBe(CARNAGE_GLIMMERS[0]);
    expect(transactions).toBe(1);
  });

  test("counts the army sent, once, with the event, the yard and its damage", async () => {
    usageRows = [];
    startSession("907");
    canned = { buildinghealthdata: { "28": 0 }, damage: 30, flung: { C1: 5 }, destroyed: 0 };
    expect(await run(finalSave("907"))).toBeNull();
    expect(await run(finalSave("907"))).toBeNull();
    expect(usageRows).toHaveLength(1);
    expect(usageRows[0]).toMatchObject({
      attackerUserid: ATTACKER,
      attackId: ATTACK_ID,
      arena: "event",
      mode: "camp",
      tribe: "carnage",
      campLevel: 2,
      damageBefore: 0,
      damageAfter: 30,
      replayed: true,
    });
    expect(usageRows[0]!.monsters.C1).toMatchObject({ f: 5 });
  });

  test("90% wrecked with the Town Hall standing is a win too (the end panel's Victory)", async () => {
    startSession("906");
    canned = { buildinghealthdata: { "28": 0 }, damage: 92 };
    const ctx = finalSave("906");
    expect(await run(ctx)).toBeNull();
    expect(ctx.body.eventyard).toMatchObject({ won: true, beaten: 1 });
  });

  test("Brukkarg War: the Town Hall down is not a win, 90% damage is (owner, 23 Dec 2026)", async () => {
    setYardEventRuns([{ event: "brukwar", startsAt: RUN_START, endsAt: RUN_START + 7 * 86_400 }]);
    startSession("902");
    canned = { buildinghealthdata: { [hallOf("902")]: 0 }, damage: 60 };
    const short = finalSave("902");
    expect(await run(short)).toBeNull();
    expect(short.body.eventyard).toMatchObject({ event: "brukwar", won: false, beaten: 0, prizes: [] });
    // Its damage stays, for a day.
    expect(yards.get("902")).toMatchObject({ destroyed: false, damage: 60 });

    startSession("901");
    canned = { buildinghealthdata: { "28": 0 }, damage: 90 };
    const won = finalSave("901");
    expect(await run(won)).toBeNull();
    expect(won.body.eventyard).toMatchObject({ won: true, beaten: 1 });
  });

  test("Brukkarg's champion keeps its wounds from one attack to the next", async () => {
    setYardEventRuns([{ event: "brukwar", startsAt: RUN_START, endsAt: RUN_START + 7 * 86_400 }]);
    for (const [hp, left] of [[900, 900], [0, 0]] as const) {
      store.clear();
      startSession("903");
      canned = { damage: 20, buildinghealthdata: { "28": 0 }, defenderChampions: [{ t: 3, hp }] };
      expect(await run(finalSave("903"))).toBeNull();
      expect(yards.get("903")).toMatchObject({ destroyed: false, champions: { 3: left } });
    }
    // Beaten, it sits the next attack out: nothing of it to report, and it stays down.
    store.clear();
    startSession("903");
    canned = { damage: 30, buildinghealthdata: { "28": 0 } };
    expect(await run(finalSave("903"))).toBeNull();
    expect(yards.get("903")!.champions).toEqual({ 3: 0 });
  });

  test("a Brukkarg War yard is replayed with its powers, an attack from before them without", async () => {
    setYardEventRuns([{ event: "brukwar", startsAt: RUN_START, endsAt: RUN_START + 7 * 86_400 }]);
    for (const [rules, powers] of [
      [RULES_VERSION, { twinTesla: true, burningLaser: true, rootTraps: true, mist: 0.02 }],
      ["6911a2cd02932ea0", undefined],
    ] as const) {
      yards.clear();
      inputs.length = 0;
      startSession("902", rules);
      canned = { damage: 5 };
      expect(await run(finalSave("902"))).toBeNull();
      expect(inputs.at(-1)!.brukkarg).toEqual(powers as never);
    }
    setYardEventRuns([{ event: "carnage", startsAt: RUN_START, endsAt: RUN_START + 7 * 86_400 }]);
    startSession("906", RULES_VERSION);
    canned = { damage: 5 };
    expect(await run(finalSave("906"))).toBeNull();
    expect(inputs.at(-1)!.brukkarg).toBeUndefined();
  });

  test("the fifth Brukkarg yard beaten opens Bonus 1; a bonus yard pays its own and opens the next", async () => {
    setYardEventRuns([{ event: "brukwar", startsAt: RUN_START, endsAt: RUN_START + 7 * 86_400 }]);
    const down = { health: {}, champions: {}, destroyed: true, damage: 95, firstAttackedAt: 1, looted: {} };
    for (const id of ["901", "902", "903", "905"]) yards.set(id, down);
    for (let count = 1; count <= 4; count += 1) prizes.add(count);
    const land = async (baseid: string) => {
      startSession(baseid, RULES_VERSION);
      canned = { damage: 95 };
      const ctx = finalSave(baseid);
      expect(await run(ctx)).toBeNull();
      return ctx.body.eventyard as { bonusOpen?: number; prizes: unknown };
    };
    prizes.add(5); // The clear itself is `yardPrizes.test.ts`'s.
    expect(await land("904")).toMatchObject({ won: true, beaten: 5, total: 5, bonusOpen: 1 });
    expect(coins.balances.get(ATTACKER) ?? 0).toBe(0);
    const paid = [];
    for (const [index, id] of ["916", "917", "918"].entries()) {
      const landed = await land(id);
      expect(landed).toMatchObject({ won: true, beaten: 5, total: 5, bonus: index + 1 });
      expect(landed.bonusOpen).toBe(index < 2 ? index + 2 : undefined);
      expect(inputs.at(-1)!.brukkarg).toEqual({ twinTesla: true, burningLaser: true, rootTraps: true, mist: 0.025 });
      paid.push(landed.prizes);
    }
    expect(paid).toEqual([[{ yards: 6, glimmers: 40 }], [{ yards: 7, glimmers: 60 }], [{ yards: 8, glimmers: 80 }]]);
    expect(coins.balances.get(ATTACKER)).toBe(180);
  });

  test("short of both: the yard keeps its damage for a day, no prize", async () => {
    startSession("906");
    canned = { buildinghealthdata: { "28": 0 }, damage: 30 };
    const ctx = finalSave("906");
    expect(await run(ctx)).toBeNull();
    expect(ctx.body.eventyard).toMatchObject({ won: false, beaten: 0, prizes: [] });
    expect(yards.get("906")).toMatchObject({ destroyed: false, damage: 30, health: { "28": 0 } });
    expect(coins.balances.get(ATTACKER) ?? 0).toBe(0);
  });

  test("a prize already paid this run is not paid again", async () => {
    prizes.add(1);
    startSession("906");
    canned = { buildinghealthdata: { [hallOf("906")]: 0 }, damage: 50 };
    const ctx = finalSave("906");
    expect(await run(ctx)).toBeNull();
    expect(ctx.body.eventyard).toMatchObject({ won: true, prizes: [] });
    expect(coins.balances.get(ATTACKER) ?? 0).toBe(0);
  });

  test("the client's destroyed figure is the camp threshold's, so reject mode takes an honest save", async () => {
    (combatConfig as { mode: typeof MODE }).mode = "reject";
    startSession("906");
    canned = { buildinghealthdata: { [hallOf("906")]: 0 }, damage: 95 };
    const ctx = finalSave("906");
    (ctx.request.body as Record<string, string>).destroyed = "1";
    (ctx.request.body as Record<string, string>).damage = "95";
    (ctx.request.body as Record<string, string>).buildinghealthdata = JSON.stringify({ [hallOf("906")]: 0 });
    expect(await run(ctx)).toBeNull();
    expect(ctx.body.eventyard).toMatchObject({ won: true });
  });

  test("lands on the main row as it stands now: what was saved on it during the replay stays (B10-01)", async () => {
    startSession("906");
    canned = { buildinghealthdata: { "28": 0 }, damage: 30, attackloot: { r1: 4_000, r2: 0, r3: 0, r4: 0 } };
    // While the replay ran, the player banked pebbles and bought a speed-up:
    // saved on the row, after this request had loaded its copy.
    mainRow = { ...structuredClone(userSave), resources: { ...userSave.resources, r2: 7_000 }, credits: 40 };

    expect(await run(finalSave("906"))).toBeNull();

    // The newer row took the attack's results on top of its own change.
    expect(persisted).toContain(mainRow);
    expect(mainRow.resources).toMatchObject({ r1: 4_000, r2: 7_000 });
    expect(mainRow.credits).toBe(40);
    expect(mainRow.monsters.housed).toEqual({ C1: 15 });
    // The stale copy was not written back over it.
    expect(persisted).not.toContain(userSave);
  });

  test("a save with no attack behind it is refused and writes nothing", async () => {
    expect((await run(finalSave("906")))?.data?.reason).toBeDefined();
    expect(transactions).toBe(0);
    expect(yards.size).toBe(0);
  });
});

describe("an event yard attack left mid-fight, its page back after it landed (owner, 28 Dec 2026)", () => {
  /** Twenty Pokeys: the whole army, flung at once. */
  const ARMY_LOG = { v: 1, seed: 5, events: [{ kind: "fling", t: 40, x: 500, y: 0, r: 100, monsters: { C1: 20 } }] };
  const ASLEEP_TICK = 100;

  /** The phone's last checkpoint (`POST /base/checkpoint`). */
  const checkpoint = async (baseid: string) => {
    const ctx = {
      authUser: { userid: ATTACKER, username: "raider" },
      request: {
        body: {
          basesaveid: "0",
          baseid,
          attackid: String(ATTACK_ID),
          tick: String(ASLEEP_TICK),
          flinglog: JSON.stringify(ARMY_LOG),
          sources: JSON.stringify([MAIN_BASEID]),
        },
      },
      ip: "127.0.0.1",
    } as unknown as Context & { body: Record<string, unknown> };
    await afterPlaying(ASLEEP_TICK, async () => attackCheckpoint(ctx, async () => {}));
    return ctx.body;
  };

  test("the finaliser lands the battle to its last checkpoint, never what the page played on, and its late save is told so", async () => {
    startSession("906");
    expect(await checkpoint("906")).toMatchObject({ stored: true });
    const stored = await readRowlessCheckpoint({ kind: "event", userid: ATTACKER, baseid: "906" });
    expect(stored).not.toBeNull();

    // As the finaliser lands it (`finaliseRowlessAttack.ts`, holding the lock).
    const landing = await landEventYardFromCheckpoint({ userid: ATTACKER, username: "raider", save: userSave } as never, stored!, now());
    expect(inputs).toHaveLength(1);
    expect(inputs[0]).toMatchObject({ tick: ASLEEP_TICK, left: true });
    const plain = inputs[0]!;
    const whole = replayAbandonedAttack({ ...plain, tick: MAX_CHECKPOINT_TICK });
    const cut = replayAbandonedAttack({ ...plain, tick: ASLEEP_TICK });
    expect(cut.damage).toBeLessThan(whole.damage);
    expect(landing.landed.damage).toBe(Math.floor(cut.damage));
    expect(yards.get("906")).toMatchObject({ health: cut.buildinghealthdata });
    const landed = structuredClone({ resources: userSave.resources, monsters: userSave.monsters, yard: yards.get("906") });

    // The woken phone's save, its battle played on: told it is saved, nothing more lands.
    const late = finalSave("906");
    expect(await run(late)).toBeNull();
    expect(late.body).toMatchObject({
      error: 0,
      alreadysaved: 1,
      lootcredited: landing.credited,
      eventyard: { damage: landing.landed.damage, won: landing.landed.won },
      landedbattle: { damage: cut.damage, sent: 20, loot: cut.attackloot },
    });
    expect(structuredClone({ resources: userSave.resources, monsters: userSave.monsters, yard: yards.get("906") })).toEqual(
      landed
    );
    expect(inputs).toHaveLength(1);
  });

  test("a final save whose replay is put off: its own battle is kept to land from (28 Dec 2026)", async () => {
    startSession("906");
    await checkpoint("906");
    const finished = finalSave("906");
    Object.assign(finished.request.body as object, { tick: "24000", flinglog: JSON.stringify(ARMY_LOG) });
    replayTimesOut = true;
    const caught = await afterPlaying(24_000, () => run(finished));
    replayTimesOut = false;
    expect(caught?.data?.reason).toBe("replayTimeout");
    const stored = await readRowlessCheckpoint({ kind: "event", userid: ATTACKER, baseid: "906" });
    expect(stored?.checkpoint).toMatchObject({ tick: 24_000, saved: "ended", flinglog: ARMY_LOG });
    inputs.length = 0;
    const landing = await landEventYardFromCheckpoint({ userid: ATTACKER, username: "raider", save: userSave } as never, stored!, now());
    expect(inputs[0]).toMatchObject({ tick: 24_000, left: false });
    expect(landing.landed.damage).toBe(Math.floor(replayAbandonedAttack(inputs[0]!).damage));
    expect(landing.landed.damage).toBeGreaterThan(Math.floor(replayAbandonedAttack({ ...inputs[0]!, tick: ASLEEP_TICK }).damage));
  });

  test("a late save naming another attack keeps its refusal", async () => {
    startSession("906");
    canned = { damage: 20 };
    await checkpoint("906");
    const stored = await readRowlessCheckpoint({ kind: "event", userid: ATTACKER, baseid: "906" });
    await landEventYardFromCheckpoint({ userid: ATTACKER, username: "raider", save: userSave } as never, stored!, now());

    const other = finalSave("906");
    (other.request.body as Record<string, string>).attackid = String(ATTACK_ID + 1);
    expect((await run(other))?.data?.reason).toBe("no-session");
  });
});
