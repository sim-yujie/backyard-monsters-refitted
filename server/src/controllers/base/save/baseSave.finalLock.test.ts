import { beforeEach, describe, expect, mock, test } from "bun:test";
import { RULES_VERSION } from "../../../services/defences/rulesVersion.js";
import { ATTACK_STATS_VERSION } from "../../../game-data/stats/attackStatsVersion.js";
import type { Context } from "koa";

/**
 * An attack's result lands once (issue #138). The save that ends an attack
 * takes the same lock as the server finishing an abandoned one, so a copy of
 * that save sent again as the page closes — or a save racing the server — is
 * asked to send again shortly (`replayTimeout`) before anything runs. A late
 * final save of an attack that has landed is told it is saved (patch 10.2).
 * `validateSave` is the first step after the lock; a stand-in that throws a
 * marker there says "got past the lock".
 */

const REACHED = "reached validateSave";
const OWNER = 1;
const ATTACKER = 2503;
const ATTACK_ID = 4242;

const store = new Map<string, string>();
/** The defender's row, as `findOne` serves it. */
let row: Record<string, unknown>;
/** When the attack's session started. */
let startedat = Math.floor(Date.now() / 1000);
const validateSave = mock(async () => {
  throw new Error(REACHED);
});

mock.module("../../../server.js", () => ({
  postgres: {
    em: {
      populate: async (user: Record<string, unknown>) => {
        user.save = { userid: user.userid, resources: {} };
      },
      findOne: async () => row,
      // The late answer reads the row afresh in a context of its own.
      fork() {
        return this;
      },
      persist: () => {},
      flush: async () => {},
      // The transaction the save that ends an attack lands in (audit P1, P2): the
      // stand-in rows change in place, so there is nothing to commit or roll back.
      begin: async () => {},
      commit: async () => {},
      rollback: async () => {},
      getTransactionContext: () => undefined,
    },
  },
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
    del: async (key: string) => (store.delete(key) ? 1 : 0),
    srem: async () => 0,
  },
}));

mock.module("../../../utils/logger.js", () => ({
  logger: { warn: mock(() => {}), error: mock(() => {}), info: mock(() => {}), debug: mock(() => {}) },
}));

mock.module("../../../scripts/anticheat/anticheat.js", () => ({
  initAnticheat: async () => {},
  validateSave,
}));

mock.module("../../../services/base/attackSessionStore.js", () => ({
  startAttackSession: async () => {},
  readAttackSession: async () => ({
    attackerid: ATTACKER,
    attackid: ATTACK_ID,
    startedat,
    // Started on a current page, so the save reaches the anticheat (beta 10).
    rules: RULES_VERSION,
    stats: ATTACK_STATS_VERSION,
  }),
  endAttackSession: async () => {},
}));

const { baseSave } = await import("./baseSave.js");
const { attackFinalLockKey } = await import("../../../services/base/attackCheckpoint.js");
const { landedResultKey } = await import("../../../services/base/landedResult.js");
const { attackWindowSeconds } = await import("../../../services/base/attackWindow.js");

const ctxFor = (over?: string, attackid = ATTACK_ID) =>
  ({
    authUser: { userid: ATTACKER, username: "attacker" },
    request: {
      body: { baseid: "1234", basesaveid: "9", attackid: String(attackid), ...(over ? { over } : {}) },
    },
    ip: "127.0.0.1",
    path: "/base/save",
  }) as unknown as Context & { body?: Record<string, unknown>; status?: number };

const run = async (ctx: Context): Promise<unknown> => {
  try {
    await baseSave(ctx, async () => {});
    return null;
  } catch (caught) {
    return caught;
  }
};

beforeEach(() => {
  store.clear();
  validateSave.mockClear();
  startedat = Math.floor(Date.now() / 1000);
  row = {
    basesaveid: 9,
    baseid: "1234",
    saveuserid: OWNER,
    type: "tribe",
    attackid: ATTACK_ID,
    savetime: 0,
    resources: {},
  };
});

/** What the finaliser kept of this attack's landing (`finaliseAttack.ts`). */
const LANDED = { lootcredited: { r1: 900, r2: 400, r3: 0, r4: 50 }, destroyed: 1 };
const keepLanded = (attackid = ATTACK_ID) =>
  store.set(landedResultKey("yard", ATTACKER, 9), JSON.stringify({ attackid, answer: LANDED }));

describe("baseSave final lock", () => {
  test("the save that ends an attack holds the lock while it runs, and lets go", async () => {
    const caught = (await run(ctxFor("1"))) as Error;
    expect(caught.message).toBe(REACHED);
    expect(store.has(attackFinalLockKey(9))).toBe(false);
  });

  test("a second copy while the first is landing is asked to send again, before anything runs", async () => {
    store.set(attackFinalLockKey(9), "1");
    const caught = (await run(ctxFor("1"))) as { data?: { reason?: string } };
    expect(caught.data?.reason).toBe("replayTimeout");
    expect(validateSave).not.toHaveBeenCalled();
    // The holder's lock is not the refused save's to release.
    expect(store.has(attackFinalLockKey(9))).toBe(true);
  });

  test("a save that does not end the attack takes no lock", async () => {
    store.set(attackFinalLockKey(9), "1");
    const caught = (await run(ctxFor())) as Error;
    expect(caught.message).toBe(REACHED);
  });
});

describe("a late final save of an attack that landed (owner's fix A, patch 10.2)", () => {
  test("on a row the landing freed, it is told it is saved, with what the landing kept", async () => {
    row.attackid = 0;
    keepLanded();
    const ctx = ctxFor("1");
    expect(await run(ctx)).toBeNull();
    expect(ctx.status).toBe(200);
    expect(ctx.body).toMatchObject({ error: 0, alreadysaved: 1, basesaveid: 9, ...LANDED });
    expect(validateSave).not.toHaveBeenCalled();
  });

  test("past its window, refused by its binding, it is told it is saved, and lets the lock go", async () => {
    startedat -= attackWindowSeconds() + 5;
    keepLanded();
    const ctx = ctxFor("1");
    expect(await run(ctx)).toBeNull();
    expect(ctx.body).toMatchObject({ alreadysaved: 1, lootcredited: LANDED.lootcredited });
    expect(validateSave).not.toHaveBeenCalled();
    expect(store.has(attackFinalLockKey(9))).toBe(false);
  });

  test("naming another attack, it keeps its refusal", async () => {
    row.attackid = 0;
    keepLanded(ATTACK_ID + 1);
    const caught = (await run(ctxFor("1"))) as { status?: number; message?: string };
    expect(caught.message).toMatch(/permission/);

    startedat -= attackWindowSeconds() + 5;
    row.attackid = ATTACK_ID;
    expect(((await run(ctxFor("1"))) as { data?: { reason?: string } }).data?.reason).toBe("expired");
  });

  test("a save without over is refused as before", async () => {
    row.attackid = 0;
    keepLanded();
    const caught = (await run(ctxFor())) as { message?: string };
    expect(caught.message).toMatch(/permission/);
  });
});
