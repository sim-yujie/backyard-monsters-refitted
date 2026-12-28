import { beforeEach, describe, expect, mock, setSystemTime, test } from "bun:test";
import type { Context } from "koa";
import { BaseType } from "../../enums/Base.js";
import { TICKS_PER_SECOND } from "../../game-rules/combat/index.js";

/**
 * `POST /base/checkpoint` (issue #138): bound like the attack save, kept only
 * when it adds to the record, and nothing kept for an attack with no drop.
 */

const ATTACKER = 2503;
const OWNER = 1;
const ATTACK_ID = 4242;
const BASESAVEID = 77;

const store = new Map<string, string>();
const sets = new Map<string, Set<string>>();
/** Runs as a key is written, before the write: a save landing the attack meanwhile. */
let onSetex: ((key: string) => void) | null = null;
const fakeRedis = {
  get: async (key: string) => store.get(key) ?? null,
  setex: async (key: string, _ttl: number, value: string) => {
    onSetex?.(key);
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
};

let row: Record<string, unknown> | null = null;

mock.module("../../server.js", () => ({
  redis: fakeRedis,
  postgres: { em: { findOne: async () => row } },
}));

// The Flagged list's rows (`recordFlingRoom.ts`), kept here rather than in a database.
const reports: string[] = [];
mock.module("../../services/base/reportManager.js", () => ({
  logReport: async (_user: unknown, message: string) => {
    reports.push(message);
  },
  logAttackViolation: async () => {},
  logBanReport: async () => {},
}));

const { attackCheckpoint } = await import("./attackCheckpoint.js");
const { combatConfig } = await import("../../config/CombatConfig.js");
const { attackCheckpointKey } = await import("../../services/base/attackCheckpoint.js");
const { attackSessionKey, serialiseAttackSession } = await import("../../services/base/attackSession.js");
const { mr1TribeSessionKey } = await import("../../services/maproom/v1/mr1TribeSession.js");
const { ROWLESS_CHECKPOINT_INDEX, readRowlessCheckpoint, rowlessCheckpointKey } = await import(
  "../../services/base/rowlessCheckpoint.js"
);
const { infernoConfig } = await import("../../config/InfernoConfig.js");
const { infernoPlayerCheckpointKey, startInfernoPlayerSession } = await import(
  "../../services/inferno/infernoPlayerSession.js"
);

const fling = (t: number) => ({ kind: "fling", t, x: -600, y: 100, r: 100, monsters: { C1: 10 } });

const ctxFor = (userid: number, events: unknown[], tick = 900, mark: Record<string, unknown> = {}) =>
  ({
    authUser: { userid, username: `u${userid}` },
    request: {
      body: {
        basesaveid: String(BASESAVEID),
        attackid: String(ATTACK_ID),
        tick: String(tick),
        flinglog: JSON.stringify({ v: 1, seed: 5, events, ...mark }),
        sources: JSON.stringify(["1000239208"]),
      },
    },
    ip: "127.0.0.1",
  }) as unknown as Context & { body: Record<string, unknown> };

const run = async (ctx: Context): Promise<unknown> => {
  try {
    await attackCheckpoint(ctx);
    return null;
  } catch (caught) {
    return caught;
  }
};

const stored = () => {
  const raw = store.get(attackCheckpointKey(BASESAVEID));
  return raw ? JSON.parse(raw) : null;
};

beforeEach(() => {
  reports.length = 0;
  (combatConfig as { mode: string }).mode = "reject";
  store.clear();
  sets.clear();
  onSetex = null;
  row = { basesaveid: BASESAVEID, attackid: ATTACK_ID, saveuserid: OWNER };
  store.set(attackSessionKey(BASESAVEID), `${ATTACKER}:${ATTACK_ID}:${Math.floor(Date.now() / 1000) - 20}`);
});

describe("attackCheckpoint", () => {
  test("keeps the attacker's checkpoint", async () => {
    const ctx = ctxFor(ATTACKER, [fling(400)]);
    expect(await run(ctx)).toBeNull();
    expect(ctx.body).toEqual({ error: 0, stored: true, tick: 900 });
    expect(stored()).toMatchObject({ attackerid: ATTACKER, defenderid: OWNER, attackid: ATTACK_ID, tick: 900 });
  });

  test("keeps nothing for an attack with no drop (#79)", async () => {
    const ctx = ctxFor(ATTACKER, []);
    expect(await run(ctx)).toBeNull();
    expect(ctx.body).toEqual({ error: 0, stored: false });
    expect(stored()).toBeNull();
  });

  test("another account cannot checkpoint someone else's attack", async () => {
    const caught = (await run(ctxFor(31337, [fling(400)]))) as { data?: { reason?: string } };
    expect(caught?.data?.reason).toBe("wrong-attacker");
    expect(stored()).toBeNull();
  });

  test("an attack whose session has ended takes no checkpoint", async () => {
    store.delete(attackSessionKey(BASESAVEID));
    const caught = (await run(ctxFor(ATTACKER, [fling(400)]))) as { data?: { reason?: string } };
    expect(caught?.data?.reason).toBe("no-session");
  });

  test("a checkpoint cannot take a drop back out of the record", async () => {
    await run(ctxFor(ATTACKER, [fling(400), fling(800)], 1000));
    const caught = (await run(ctxFor(ATTACKER, [fling(400)], 1200))) as { data?: { reason?: string } };
    expect(caught?.data?.reason).toBe("rewound");
    expect(stored().flinglog.events).toHaveLength(2);
  });

  test("a row no longer under attack refuses it, with the reason that stops the page's battle", async () => {
    row = { basesaveid: BASESAVEID, attackid: 0, saveuserid: OWNER };
    const caught = (await run(ctxFor(ATTACKER, [fling(400)]))) as { data?: { reason?: string } };
    expect(caught?.data?.reason).toBe("no-session");
    expect(stored()).toBeNull();
  });
});

describe("checkpoint spacing", () => {
  test("a checkpoint of more battle than the clock allows, at 2x, is refused: left there, it would land it", async () => {
    // The session began 20 s ago: 40 s of battle at 2x, and 5 s to spare.
    const caught = (await run(ctxFor(ATTACKER, [fling(400)], 60 * TICKS_PER_SECOND))) as { data?: { reason?: string } };
    expect(caught?.data?.reason).toBe("ahead");
    expect(stored()).toBeNull();
    expect(await run(ctxFor(ATTACKER, [fling(400)], 40 * TICKS_PER_SECOND))).toBeNull();
    expect(stored()).toMatchObject({ tick: 40 * TICKS_PER_SECOND });
  });

  for (const kind of ["surface", "rowless", "inferno"] as const) {
    test.each([5, 10, 17])(`keeps ${kind} checkpoints %i seconds apart`, async (gap) => {
      const startedat = Math.floor(Date.now() / 1000);
      const session = { attackerid: ATTACKER, attackid: ATTACK_ID, startedat };
      const ref = { kind: "mr1" as const, userid: ATTACKER, baseid: "2" };
      if (kind === "rowless") {
        store.set(mr1TribeSessionKey(ATTACKER, ref.baseid), serialiseAttackSession(session));
      } else if (kind === "inferno") {
        row = { ...row, type: BaseType.INFERNO, baseid: "5001" };
        expect(await startInfernoPlayerSession(BASESAVEID, { baseid: "5001", flingerCapacity: 100, session })).toBe(true);
      } else {
        store.set(attackSessionKey(BASESAVEID), serialiseAttackSession(session));
      }

      try {
        // The log stays the same while quiet battle progress advances. A late
        // request still carries the tick captured before its round trip.
        for (let elapsed = 0; elapsed <= gap * 3; elapsed += gap) {
          setSystemTime(new Date((startedat + elapsed + 7) * 1000));
          const tick = elapsed * TICKS_PER_SECOND;
          const ctx = ctxFor(ATTACKER, [fling(0)], tick);
          if (kind === "rowless") {
            Object.assign(ctx.request.body as Record<string, unknown>, { basesaveid: "0", baseid: ref.baseid });
          }
          expect(await run(ctx)).toBeNull();
          expect(ctx.body).toEqual({ error: 0, stored: true, tick });
          const kept = kind === "rowless"
            ? (await readRowlessCheckpoint(ref))?.checkpoint
            : JSON.parse(store.get(kind === "inferno" ? infernoPlayerCheckpointKey(BASESAVEID) : attackCheckpointKey(BASESAVEID))!);
          expect(kept).toMatchObject({ attackid: ATTACK_ID, startedat, at: startedat + elapsed + 7, tick });
        }
      } finally {
        setSystemTime();
      }
    });
  }
});

/**
 * A yard with no row — a Map Room 1 tribe, a Descent yard, a Moloch tribe
 * (owner, 2 Nov 2026) — is named by `baseid` with `basesaveid` 0 and bound to
 * the attacker's own session for that yard.
 */
describe("attackCheckpoint on a yard with no row", () => {
  const TRIBE = "2";
  const ref = { kind: "mr1" as const, userid: ATTACKER, baseid: TRIBE };

  const startTribe = () =>
    store.set(
      mr1TribeSessionKey(ATTACKER, TRIBE),
      serialiseAttackSession({
        attackerid: ATTACKER,
        attackid: ATTACK_ID,
        startedat: Math.floor(Date.now() / 1000) - 20,
        entryHoused: { "5000": { C1: 10 } },
      })
    );

  const tribeCtx = (userid: number, events: unknown[], baseid = TRIBE, tick = 900) => {
    const ctx = ctxFor(userid, events, tick);
    Object.assign(ctx.request.body as Record<string, unknown>, { basesaveid: "0", baseid });
    return ctx;
  };

  test("keeps a Map Room 1 tribe attack's checkpoint under the attacker and the yard", async () => {
    startTribe();
    const ctx = tribeCtx(ATTACKER, [fling(400)]);
    expect(await run(ctx)).toBeNull();
    expect(ctx.body).toEqual({ error: 0, stored: true, tick: 900 });
    expect((await readRowlessCheckpoint(ref))?.checkpoint).toMatchObject({ attackid: ATTACK_ID, tick: 900 });
    expect([...(sets.get(ROWLESS_CHECKPOINT_INDEX) ?? [])]).toEqual([`mr1:${ATTACKER}:${TRIBE}`]);
  });

  test("another account, or no attack open on that yard, keeps nothing", async () => {
    startTribe();
    const caught = (await run(tribeCtx(31337, [fling(400)]))) as { data?: { reason?: string } };
    expect(caught?.data?.reason).toBe("no-session");
    store.delete(mr1TribeSessionKey(ATTACKER, TRIBE));
    expect(((await run(tribeCtx(ATTACKER, [fling(400)]))) as { data?: { reason?: string } })?.data?.reason).toBe(
      "no-session"
    );
    expect(store.has(rowlessCheckpointKey(ref))).toBe(false);
  });

  test("a base id that is no rowless yard is refused", async () => {
    startTribe();
    expect(await run(tribeCtx(ATTACKER, [fling(400)], "1000239208"))).toBeTruthy();
    expect(sets.get(ROWLESS_CHECKPOINT_INDEX)?.size ?? 0).toBe(0);
  });

  test("a Descent yard or Moloch tribe is refused while the Inferno is off", async () => {
    const saved = process.env.INFERNO_ENABLED;
    process.env.INFERNO_ENABLED = "off";
    try {
      expect(infernoConfig.enabled).toBe(false);
      expect(await run(tribeCtx(ATTACKER, [fling(400)], "201"))).toBeTruthy();
      expect(sets.get(ROWLESS_CHECKPOINT_INDEX)?.size ?? 0).toBe(0);
    } finally {
      if (saved === undefined) delete process.env.INFERNO_ENABLED;
      else process.env.INFERNO_ENABLED = saved;
    }
  });

  test("a checkpoint stored as the save lands the attack is dropped again, so it never lands twice", async () => {
    startTribe();
    // The save ends the session while this checkpoint is on its way (its
    // binding was read before), then drops the checkpoint it found: none yet.
    onSetex = (key) => {
      if (key === rowlessCheckpointKey(ref)) store.delete(mr1TribeSessionKey(ATTACKER, TRIBE));
    };
    const caught = (await run(tribeCtx(ATTACKER, [fling(400)]))) as { data?: { reason?: string } };
    expect(caught?.data?.reason).toBe("no-session");
    expect(store.has(rowlessCheckpointKey(ref))).toBe(false);
    expect(sets.get(ROWLESS_CHECKPOINT_INDEX)?.size ?? 0).toBe(0);
  });
});

/**
 * An over-full fling (owner, 12 Nov 2026, `recordFlingRoom.ts`) is never kept,
 * so the finaliser lands an attack left without a save as it stood before it.
 */
describe("attackCheckpoint and the Flinger's room", () => {
  const MARK = { championRoom: 1 };
  const GORGO = { t: 1, l: 6 };
  /** One fling of `monsters` and maybe Gorgo (240). */
  const full = (t: number, monsters: Record<string, number>, champion?: typeof GORGO) => ({
    ...fling(t),
    monsters,
    ...(champion && { champion }),
  });

  beforeEach(() => {
    row = { ...row, baseid: "1234" };
  });

  test("refuses a fling over the room, keeps the record before it, and reports the attack once", async () => {
    expect(await run(ctxFor(ATTACKER, [fling(400)], 900, MARK))).toBeNull();

    // 150 C3 is the Flinger's 2,250; Gorgo on top is over it.
    const over = [fling(400), full(800, { C3: 150 }, GORGO)];
    for (const tick of [1000, 1100]) {
      const caught = (await run(ctxFor(ATTACKER, over, tick, MARK))) as { data?: { reason?: string } };
      expect(caught?.data?.reason).toBe("flingOverRoom");
    }

    expect(stored().flinglog.events).toHaveLength(1);
    expect(reports).toEqual([
      "Attack save on base 1234 rejected (reject): fling over Flinger room, 2490 of 2250 in fling 2 [save 77]",
    ]);
  });

  test("keeps a champion and monsters that fill the room exactly, and keeps the mark", async () => {
    // Gorgo's 240 and 134 C3 (2,010).
    expect(await run(ctxFor(ATTACKER, [full(400, { C3: 134 }, GORGO)], 900, MARK))).toBeNull();
    expect(stored().flinglog.championRoom).toBe(1);
    expect(reports).toEqual([]);
  });

  test("keeps a page from before the release, its champion on top of a full Flinger", async () => {
    expect(await run(ctxFor(ATTACKER, [full(400, { C3: 150 }, GORGO)]))).toBeNull();
    expect(stored().flinglog.events).toHaveLength(1);
    expect(stored().flinglog.championRoom).toBeUndefined();
  });

  test("log mode keeps it and reports it", async () => {
    (combatConfig as { mode: string }).mode = "log";
    expect(await run(ctxFor(ATTACKER, [full(400, { C3: 151 })], 900, MARK))).toBeNull();
    expect(stored().flinglog.events).toHaveLength(1);
    expect(reports).toHaveLength(1);
  });

  /** The attack's session as patch 10.1 mints it: with the room of the attacker's Flinger. */
  const sessionWithRoom = (flingRoom: number) =>
    store.set(
      attackSessionKey(BASESAVEID),
      serialiseAttackSession({
        attackerid: ATTACKER,
        attackid: ATTACK_ID,
        startedat: Math.floor(Date.now() / 1000) - 20,
        flingRoom,
      })
    );

  test("holds a fling to the room its session was minted with: a level 2 Flinger's 1,000 (patch 10.1)", async () => {
    sessionWithRoom(1000);
    // 50 C4 (20 each) is 1,000: a full level 2 Flinger.
    expect(await run(ctxFor(ATTACKER, [full(400, { C4: 50 })], 900, MARK))).toBeNull();
    expect(stored().flingRoom).toBe(1000);
    const caught = (await run(ctxFor(ATTACKER, [full(400, { C4: 50 }), full(800, { C4: 51 })], 1000, MARK))) as {
      data?: { reason?: string };
    };
    expect(caught?.data?.reason).toBe("flingOverRoom");
    expect(stored().flinglog.events).toHaveLength(1);
    expect(reports).toEqual([
      "Attack save on base 1234 rejected (reject): fling over Flinger room, 1020 of 1000 in fling 2 [save 77]",
    ]);
  });

  test("counts the champion in the session's room as in the old one", async () => {
    sessionWithRoom(1000);
    // Gorgo's 240 and 38 C4 (760) fill 1,000; one C4 more is over.
    expect(await run(ctxFor(ATTACKER, [full(400, { C4: 38 }, GORGO)], 900, MARK))).toBeNull();
    const over = [full(400, { C4: 38 }, GORGO), full(800, { C4: 39 }, GORGO)];
    const caught = (await run(ctxFor(ATTACKER, over, 1000, MARK))) as {
      data?: { reason?: string };
    };
    expect(caught?.data?.reason).toBe("flingOverRoom");
  });

  test("lets a level 4 Flinger's session fling 2,250", async () => {
    sessionWithRoom(2250);
    expect(await run(ctxFor(ATTACKER, [full(400, { C3: 150 })], 900, MARK))).toBeNull();
    expect(reports).toEqual([]);
  });

  test("an old tab's attack, started before patch 10.1, is held to 2,250 and never refused for it", async () => {
    // The session the beforeEach stores is a pre-10.1 one: no room in it.
    expect(await run(ctxFor(ATTACKER, [full(400, { C3: 150 }), full(800, { C3: 150 })], 900, MARK))).toBeNull();
    expect(stored().flinglog.events).toHaveLength(2);
    expect(stored().flingRoom).toBeUndefined();
    expect(reports).toEqual([]);
  });

  test("refuses one on a Map Room 1 tribe too", async () => {
    store.set(
      mr1TribeSessionKey(ATTACKER, "2"),
      serialiseAttackSession({
        attackerid: ATTACKER,
        attackid: ATTACK_ID,
        startedat: Math.floor(Date.now() / 1000) - 20,
        entryHoused: { "5000": { C3: 200 } },
      })
    );
    const ctx = ctxFor(ATTACKER, [full(400, { C3: 151 })], 900, MARK);
    Object.assign(ctx.request.body as Record<string, unknown>, { basesaveid: "0", baseid: "2" });

    const caught = (await run(ctx)) as { data?: { reason?: string } };
    expect(caught?.data?.reason).toBe("flingOverRoom");
    expect(await readRowlessCheckpoint({ kind: "mr1", userid: ATTACKER, baseid: "2" })).toBeNull();
    expect(reports).toEqual([
      "Attack save on base 2 rejected (reject): fling over Flinger room, 2265 of 2250 in fling 1 [mr1-tribe]",
    ]);
  });
});
