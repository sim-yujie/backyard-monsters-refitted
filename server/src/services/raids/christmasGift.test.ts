import { afterEach, beforeEach, describe, expect, mock, setSystemTime, test } from "bun:test";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { LockMode, type EntityManager } from "@mikro-orm/core";
import type { User } from "../../database/models/user.model.js";
import { CHRISTMAS_GIFT_TYPE, TROJAN_HORSE_TYPE } from "../../game-data/buildingFootprints.js";
import { memoryRedis } from "../../testing/memoryRedis.js";
import type { BuildingDataMap } from "../../types/BuildingData.js";
import type { TrojanHorseSave } from "./trojanHorse.js";

/**
 * The Christmas present (beta 13, `docs/design/christmas-present.md`): placed
 * once on a listed player's yard and on nobody else's, gone after its week,
 * unwrapped into the giant Pokey through the raids' own start and finish, and
 * kept when the fight is quit. The list itself is `christmasGiftList.db.test.ts`.
 *
 * The harness is `trojanFight.test.ts`'s; the fight runs in the real worker.
 */

const strings = new Map<string, string>();
const redis = memoryRedis(strings);

mock.module("../../server.js", () => ({
  postgres: { em: {} },
  redis,
}));

const REAL_RUNNER = "../base/combat/replayRunner.ts?real";
const runner = (await import(REAL_RUNNER)) as typeof import("../base/combat/replayRunner.js");
const standIn = {
  slot: null as null | (() => Promise<(() => void) | null>),
  fight: null as null | ((input: unknown) => Promise<never>),
};
mock.module("../base/combat/replayRunner.js", () => ({
  ...runner,
  reserveReplaySlot: (...args: Parameters<typeof runner.reserveReplaySlot>) =>
    standIn.slot ? standIn.slot() : runner.reserveReplaySlot(...args),
  fightRaidInWorker: (...args: Parameters<typeof runner.fightRaidInWorker>) =>
    standIn.fight ? standIn.fight(args[0]) : runner.fightRaidInWorker(...args),
}));

const { unwrapChristmasGift } = await import("./trojanFight.js");
const { settleChristmasGift, giftView, CHRISTMAS_GIFT_SPOT } = await import("./christmasGift.js");
const { listedGift, setGiftListForTest, senderName, GIFT_SECONDS } = await import("./christmasGiftList.js");
const { withoutStaleGift } = await import("./giftFlag.js");
const { protectServerProps } = await import("./trojanHorse.js");
const { GIFT_GIANT } = await import("./giftArmy.js");
const { finishRaid } = await import("./raidFlow.js");
const { raidFighting } = await import("./raidLock.js");
const { readSchedule } = await import("./raidSchedule.js");
const { lastActionKey, lastSeenKey } = await import("../user/online.js");

type Row = Record<string, unknown>;

const db = {
  row: null as Row | null,
  tail: Promise.resolve() as Promise<void>,
  locks: 0,
};

const acquire = (): Promise<() => void> => {
  let release!: () => void;
  const held = new Promise<void>((resolve) => (release = resolve));
  const previous = db.tail;
  db.tail = previous.then(() => held);
  return previous.then(() => release);
};

const em = {
  async findOne(_entity: unknown, _where: unknown, _options?: { fields?: unknown }) {
    return db.row && structuredClone(db.row);
  },
  insertMany: async () => [],
  nativeDelete: async () => 0,
  getConnection: () => ({ execute: async () => [] }),
  count: async () => 0,
  async transactional<T>(cb: (fork: unknown) => Promise<T>): Promise<T> {
    let release: (() => void) | undefined;
    let entity: Row | null = null;
    let pending: Row | null = null;
    const fork = {
      async findOne(_entity: unknown, _where: unknown, options?: { lockMode?: LockMode }) {
        if (options?.lockMode === LockMode.PESSIMISTIC_WRITE && !release) {
          db.locks++;
          release = await acquire();
        }
        entity = db.row && structuredClone(db.row);
        return entity;
      },
      async flush() {
        if (entity) pending = structuredClone(entity);
      },
      transactional: (inner: (fork: unknown) => Promise<unknown>) => inner(fork),
      // The bell's notices for what a catch-up finished: not under test here.
      find: async () => [],
      insertMany: async () => [],
      nativeDelete: async () => 0,
      getConnection: () => ({ execute: async () => [] }),
    };
    try {
      const result = await cb(fork);
      if (pending) db.row = pending;
      return result;
    } finally {
      release?.();
    }
  },
} as unknown as EntityManager;

const USER = 2505;
const BASESAVEID = 7;
const NOW = 1_900_000_000;
const DAY = 24 * 60 * 60;
const EXPIRES = NOW + 3 * DAY;
const user = { userid: USER, save: { basesaveid: BASESAVEID } } as unknown as User;

const SANDBOX = JSON.parse(
  readFileSync(fileURLToPath(new URL("../../../../web/test/fixtures/baseload-sandbox-yard.json", import.meta.url)), "utf8")
) as { buildingdata: Row; resources: Row };

/** The sandbox yard, with a present from Moloch waiting. */
const rowOf = (extra: Row = {}, scheduleExtra: Row = {}): Row => ({
  basesaveid: BASESAVEID,
  userid: USER,
  type: "main",
  mapversion: 2,
  mr2upgraded: true,
  wmid: 0,
  points: String(1_000_000),
  basevalue: "0",
  attackid: 0,
  attacks: [],
  protected: 0,
  savetime: NOW,
  credits: 100,
  damage: 0,
  aiattacks: {
    v: 2,
    lastattack: NOW - 3 * DAY,
    nextAttack: NOW - 10,
    sessionsSinceLastAttack: 4,
    attackPreference: 0,
    recent: [],
    gift: { tribe: "moloch", placedAt: NOW - 1000, expiresAt: EXPIRES },
    ...scheduleExtra,
  },
  buildingdata: {
    ...structuredClone(SANDBOX.buildingdata),
    "900": { id: 900, t: CHRISTMAS_GIFT_TYPE, X: CHRISTMAS_GIFT_SPOT.x, Y: CHRISTMAS_GIFT_SPOT.y },
  },
  buildinghealthdata: {},
  resources: { r1: 100_000, r2: 100_000, r3: 100_000, r4: 100_000 },
  firedtraps: [],
  storedata: {},
  monsters: {},
  lockerdata: {},
  academy: {},
  champion: [],
  mushrooms: {},
  researchdata: {},
  outposts: [],
  ...extra,
});

const at = (seconds: number) => setSystemTime(new Date(seconds * 1000));

/** The game open on the yard, as the presence ping and the real-action tracker leave it. */
const present = async (now: number) => {
  await redis.set(lastSeenKey(USER), String(now));
  await redis.set(lastActionKey(USER), String(now));
};

const refusal = async (call: Promise<unknown>): Promise<Record<string, unknown>> => {
  try {
    await call;
  } catch (err) {
    return (err as { data: Record<string, unknown> }).data;
  }
  throw new Error("the call was not refused");
};

beforeEach(() => {
  redis.clear();
  db.row = rowOf();
  db.locks = 0;
  standIn.slot = null;
  standIn.fight = null;
  at(NOW);
});

afterEach(() => setSystemTime());

const FIGHT_TIMEOUT_MS = 60_000;

const presentsIn = (buildingdata: unknown) =>
  Object.values((buildingdata ?? {}) as BuildingDataMap).filter((building) => Number(building?.t) === CHRISTMAS_GIFT_TYPE);

const yardOf = (overrides: Partial<TrojanHorseSave> = {}): TrojanHorseSave =>
  ({
    type: "main",
    mapversion: 2,
    points: "0",
    basevalue: "0",
    aiattacks: {},
    buildingdata: {},
    buildinghealthdata: {},
    ...overrides,
  }) as TrojanHorseSave;

const LISTED = { tribe: "abunakki", expiresAt: EXPIRES };

describe("the list in memory", () => {
  afterEach(() => setGiftListForTest(null));

  test("a listed player has a present until the week is over, nobody else has one", () => {
    expect(listedGift(USER, NOW)).toBeNull();
    setGiftListForTest({ savedAt: NOW, expiresAt: NOW + GIFT_SECONDS, senders: new Map([[USER, "kozu"]]) });
    expect(listedGift(USER, NOW)).toEqual({ tribe: "kozu", expiresAt: NOW + 7 * DAY });
    expect(listedGift(USER, NOW + 7 * DAY - 1)).not.toBeNull();
    expect(listedGift(USER, NOW + 7 * DAY)).toBeNull();
    expect(listedGift(USER + 1, NOW)).toBeNull();
  });
});

describe("placing it", () => {
  test("once, east of the yard, with its sender and its end on the row", () => {
    const yard = yardOf();
    expect(settleChristmasGift(yard, NOW, LISTED)).toBe(true);
    expect(presentsIn(yard.buildingdata)).toMatchObject([{ t: CHRISTMAS_GIFT_TYPE, X: CHRISTMAS_GIFT_SPOT.x, Y: CHRISTMAS_GIFT_SPOT.y }]);
    expect(readSchedule(yard.aiattacks).gift).toEqual({ tribe: "abunakki", placedAt: NOW, expiresAt: EXPIRES });
    expect(giftView(yard, NOW)).toEqual({ from: "Abunakki", until: EXPIRES });

    expect(settleChristmasGift(yard, NOW + 60, LISTED)).toBe(false);
    expect(presentsIn(yard.buildingdata)).toHaveLength(1);
  });

  test("never a second one after it was unwrapped", () => {
    const yard = yardOf({
      aiattacks: { v: 2, gift: { tribe: "kozu", placedAt: NOW - 100, expiresAt: EXPIRES, doneAt: NOW - 50 } },
    });
    expect(settleChristmasGift(yard, NOW, LISTED)).toBe(false);
    expect(presentsIn(yard.buildingdata)).toHaveLength(0);
  });

  test("beside a waiting Trojan Horse, which stays", () => {
    const yard = yardOf({
      aiattacks: { v: 2, trojan: { placedAt: NOW - 100 } },
      buildingdata: { "5": { id: 5, t: TROJAN_HORSE_TYPE, X: -70, Y: -800 } } as unknown as BuildingDataMap,
    });
    expect(settleChristmasGift(yard, NOW, LISTED)).toBe(true);
    expect(Object.values(yard.buildingdata as BuildingDataMap).map((building) => Number(building?.t)).sort((a, b) => a - b)).toEqual([
      TROJAN_HORSE_TYPE,
      CHRISTMAS_GIFT_TYPE,
    ]);
    expect(readSchedule(yard.aiattacks).trojan).toEqual({ placedAt: NOW - 100 });
  });

  test("not on an unlisted player's yard, an outpost, or a Map Room 3 yard", () => {
    for (const [yard, listed] of [
      [yardOf(), null],
      [yardOf({ type: "outpost" }), LISTED],
      [yardOf({ mapversion: 3 }), LISTED],
    ] as const) {
      const before = structuredClone(yard);
      expect(settleChristmasGift(yard, NOW, listed)).toBe(false);
      expect(yard).toEqual(before);
    }
  });

  test("an unopened one is gone when the week is over: for a visitor at once, off the row at the owner's load", () => {
    const yard = yardOf();
    settleChristmasGift(yard, NOW, LISTED);
    const shown = (now: number) => presentsIn(withoutStaleGift(yard.buildingdata, yard.aiattacks, now)).length;
    expect(shown(EXPIRES - 1)).toBe(1);
    expect(shown(EXPIRES)).toBe(0);
    expect(giftView(yard, EXPIRES)).toBeNull();

    expect(settleChristmasGift(yard, EXPIRES, null)).toBe(false);
    expect(presentsIn(yard.buildingdata)).toHaveLength(0);
  });

  test("a save from the game can neither move it, drop it nor forge one", () => {
    const yard = yardOf();
    settleChristmasGift(yard, NOW, LISTED);
    const stored = yard.buildingdata as BuildingDataMap;
    const [id] = Object.keys(stored);
    const moved = { [id!]: { ...stored[id!], X: 0, Y: 0 } } as unknown as BuildingDataMap;
    for (const incoming of [moved, {} as BuildingDataMap]) {
      expect(presentsIn(protectServerProps(stored, incoming))).toMatchObject([{ X: CHRISTMAS_GIFT_SPOT.x, Y: CHRISTMAS_GIFT_SPOT.y }]);
    }
    const forged = { "77": { id: 77, t: CHRISTMAS_GIFT_TYPE, X: 0, Y: 0 } } as unknown as BuildingDataMap;
    expect(presentsIn(protectServerProps({}, forged))).toHaveLength(0);
  });

  test("an unknown sender is named as Kozu", () => expect(senderName("practice")).toBe("Kozu"));
});

describe("unwrapping it", () => {
  test("refused with no present, one already unwrapped, or one whose week is over", async () => {
    await present(NOW);
    for (const gift of [
      undefined,
      { tribe: "kozu", placedAt: NOW - 1000, expiresAt: EXPIRES, doneAt: NOW - 10 },
      { tribe: "kozu", placedAt: NOW - 1000, expiresAt: NOW },
    ]) {
      db.row = rowOf({}, { gift });
      expect(await refusal(unwrapChristmasGift(em, user, NOW))).toEqual({ reason: "noGift" });
    }
    const { "900": _gift, ...bare } = rowOf().buildingdata as Row;
    db.row = rowOf({ buildingdata: bare });
    expect(await refusal(unwrapChristmasGift(em, user, NOW))).toEqual({ reason: "noGift" });
  });

  test("refused offline and under attack, as the horse is", async () => {
    expect(await refusal(unwrapChristmasGift(em, user, NOW))).toEqual({ reason: "offline" });
    await present(NOW);
    db.row = rowOf({ attackid: 42, protected: 0, attacks: [{ attackID: 42, state: 0, starttime: NOW - 30 }] });
    expect(await refusal(unwrapChristmasGift(em, user, NOW))).toEqual({ reason: "underAttack" });
  });

  test(
    "two taps at once open one fight with one giant Pokey",
    async () => {
      await present(NOW);
      const both = await Promise.allSettled([unwrapChristmasGift(em, user, NOW), unwrapChristmasGift(em, user, NOW)]);
      const won = both.flatMap((settled) => (settled.status === "fulfilled" ? [settled.value] : []));
      expect(won).toHaveLength(1);
      expect(won[0]!.raid).toMatchObject({ phase: "fighting", tribe: "gift", startedAt: NOW });
      const giants = won[0]!.fight.events.filter((event) => (event as { giant?: unknown }).giant !== undefined);
      expect(giants).toMatchObject([{ monsters: { C1: 1 }, giant: GIFT_GIANT }]);
      expect(raidFighting(db.row!, NOW)).toBe(true);
    },
    FIGHT_TIMEOUT_MS
  );

  test(
    "lands once: no Shiny, the present gone for good, the horse's flag and the wild raids' clock as the horse leaves them",
    async () => {
      db.row = rowOf({}, { trojan: { placedAt: NOW - 1000 } });
      await present(NOW);
      const start = await unwrapChristmasGift(em, user, NOW);
      const finishFrom = start.raid.finishFrom!;
      at(finishFrom);
      await present(finishFrom);

      const result = await finishRaid(em, user, start.raid.id, finishFrom);
      expect(result).toMatchObject({ shiny: 0, tribe: "gift", from: "Moloch" });
      expect(db.row!.credits).toBe(100);
      expect(presentsIn(db.row!.buildingdata)).toHaveLength(0);

      const schedule = readSchedule(db.row!.aiattacks);
      expect(schedule.gift).toMatchObject({ tribe: "moloch", doneAt: finishFrom });
      expect(schedule.trojan).toEqual({ placedAt: NOW - 1000 });
      expect(schedule.lastattack).toBe(NOW - 3 * DAY);
      expect(schedule.fight).toBeUndefined();
      expect(await refusal(unwrapChristmasGift(em, user, finishFrom))).toMatchObject({ reason: "noGift" });

      const before = structuredClone(db.row!);
      // A finish sent twice, or the yard load that landed it, still names the sender for the closing letter.
      expect(await finishRaid(em, user, start.raid.id, finishFrom + 5)).toMatchObject({ from: "Moloch" });
      expect(db.row).toEqual(before);
    },
    FIGHT_TIMEOUT_MS
  );

  test(
    "quitting changes nothing: the present stays and can be unwrapped again",
    async () => {
      await present(NOW);
      const start = await unwrapChristmasGift(em, user, NOW);
      const before = structuredClone(db.row!);
      const finishFrom = start.raid.finishFrom!;
      at(finishFrom);
      await redis.del(lastSeenKey(USER));
      expect(await refusal(finishRaid(em, user, start.raid.id, finishFrom))).toEqual({ reason: "cancelled" });
      expect(db.row!.buildingdata).toEqual(before.buildingdata);
      expect(db.row!.resources).toEqual(before.resources);
      expect(readSchedule(db.row!.aiattacks).gift).toEqual({ tribe: "moloch", placedAt: NOW - 1000, expiresAt: EXPIRES });

      await present(finishFrom);
      expect((await unwrapChristmasGift(em, user, finishFrom)).raid.phase).toBe("fighting");
    },
    FIGHT_TIMEOUT_MS
  );
});
