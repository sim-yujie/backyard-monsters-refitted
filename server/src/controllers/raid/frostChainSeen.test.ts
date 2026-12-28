import { beforeEach, describe, expect, mock, test } from "bun:test";
import type { Context } from "koa";

/**
 * `POST /bm/raid/frostchain/seen` (live patch 11.1): marks the scene step the
 * client saw, for the signed-in account, in the Frostmaw run on now; refused
 * with no run on or a step that is not a scene. The SQL's own guards (only
 * the step done now, in that run) are `frostChainStore.db.test.ts`'s.
 */

const executed: { query: string; params: unknown[] }[] = [];
/** Rows the UPDATE hands back: one when the step is the one done now. */
let matched = 1;
const em = {
  execute: async (query: string, params: unknown[]) => {
    executed.push({ query, params });
    return matched > 0 ? [{ step: params[2] }] : [];
  },
};
mock.module("../../server.js", () => ({ postgres: { em }, redis: {} }));

const RUN = 1_797_609_600;
let runOn = true;
mock.module("../../services/raids/frostRaid.js", () => ({
  frostWindowAt: () => (runOn ? { startsAt: RUN, endsAt: RUN + 14 * 86_400, gapHours: 23 } : null),
}));

const { raidFrostChainSeen } = await import("./frostChainSeen.js");

const ctxOf = (body: unknown): Context => ({ authUser: { userid: 504 }, request: { body } }) as unknown as Context;

const refusal = (ctx: Context) =>
  raidFrostChainSeen(ctx, async () => {}).then(
    () => null,
    (err: { status?: number; data?: { reason?: string } }) => err
  );

beforeEach(() => {
  executed.length = 0;
  matched = 1;
  runOn = true;
});

describe("POST /bm/raid/frostchain/seen", () => {
  test("marks the scene step seen for the signed-in account, in the run on now", async () => {
    const ctx = ctxOf({ step: 1 });
    await raidFrostChainSeen(ctx, async () => {});
    expect(ctx.status).toBe(200);
    expect(ctx.body).toEqual({ error: 0, seen: true });
    expect(executed).toHaveLength(1);
    expect(executed[0]!.query).toContain("SET seen_step = step");
    expect(executed[0]!.params).toEqual([504, RUN, 1]);
  });

  test("again is no harm; a step no longer the one done now answers seen: false", async () => {
    const ctx = ctxOf({ step: 2 });
    await raidFrostChainSeen(ctx, async () => {});
    await raidFrostChainSeen(ctx, async () => {});
    expect(ctx.body).toEqual({ error: 0, seen: true });
    matched = 0;
    const late = ctxOf({ step: 1 });
    await raidFrostChainSeen(late, async () => {});
    expect(late.status).toBe(200);
    expect(late.body).toEqual({ error: 0, seen: false });
  });

  test("refused with no Frostmaw run on, before it writes anything", async () => {
    runOn = false;
    const err = await refusal(ctxOf({ step: 1 }));
    expect(err?.status).toBe(409);
    expect(err?.data?.reason).toBe("noRaid");
    // Only the everyday Wasteland's switch was read, and it is off.
    expect(executed.filter((one) => !one.query.startsWith("SELECT"))).toHaveLength(0);
  });

  test("refused for a step that is not a scene, or none", async () => {
    for (const body of [{ step: 3 }, { step: 0 }, { step: "x" }, { step: 1.5 }, {}, undefined]) {
      const err = await refusal(ctxOf(body));
      expect(err?.status).toBe(400);
    }
    expect(executed).toHaveLength(0);
  });
});
