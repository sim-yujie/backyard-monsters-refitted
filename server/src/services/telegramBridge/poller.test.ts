import { describe, expect, test } from "bun:test";

import { failed, FakeTelegram, ok, settle } from "../../testing/fakeTelegram.js";
import type { TgUpdate } from "./botApi.js";
import { OFFSET_KEY, runPoller } from "./poller.js";

/** Telegram's long poll: the offset survives restarts, failures back off, it stops when told. */

const store = (initial: Record<string, string> = {}) => {
  const data = new Map(Object.entries(initial));
  const writes: string[] = [];
  return {
    data,
    writes,
    get: async (key: string) => data.get(key) ?? null,
    set: async (key: string, value: string) => {
      writes.push(value);
      data.set(key, value);
    },
  };
};

const upd = (id: number): TgUpdate => ({
  update_id: id,
  message: { message_id: id, date: 0, chat: { id: 1 }, text: `m${id}` },
});

describe("runPoller", () => {
  test("starts from the saved offset, saves the next one before handling, and handles in order", async () => {
    const telegram = new FakeTelegram();
    const saved = store({ [OFFSET_KEY]: "40" });
    const controller = new AbortController();
    const order: string[] = [];
    telegram.updateAnswers.push(ok([upd(41), upd(42)]));
    const done = runPoller({
      api: telegram,
      store: saved,
      signal: controller.signal,
      handle: async (update) => {
        order.push(`handled ${update.update_id} (offset ${saved.data.get(OFFSET_KEY)})`);
        if (update.update_id === 42) controller.abort();
      },
    });
    await done;
    expect(telegram.offsets[0]).toBe(40);
    expect(saved.writes).toEqual(["43"]);
    expect(order).toEqual(["handled 41 (offset 43)", "handled 42 (offset 43)"]);
  });

  test("a restart with no saved offset asks from the start; then from past the last update", async () => {
    const telegram = new FakeTelegram();
    const controller = new AbortController();
    telegram.updateAnswers.push(ok([upd(7)]), ok([]));
    let calls = 0;
    const sleeps: number[] = [];
    const done = runPoller({
      api: { getUpdates: async (...args) => {
        calls += 1;
        if (calls === 3) controller.abort();
        return telegram.getUpdates(...args);
      } },
      store: store(),
      signal: controller.signal,
      handle: async () => {},
      sleep: async (ms) => {
        sleeps.push(ms);
      },
    });
    await done;
    expect(telegram.offsets).toEqual([0, 8, 8]);
    expect(sleeps).toEqual([]);
  });

  test("failures wait 2 s, 4 s, ... or Telegram's retry_after, and are reported, then it carries on", async () => {
    const telegram = new FakeTelegram();
    const controller = new AbortController();
    telegram.updateAnswers.push(failed(0), failed(502), failed(429, 30), ok([upd(1)]));
    const sleeps: number[] = [];
    const failures: number[] = [];
    let handled = 0;
    await runPoller({
      api: telegram,
      store: store(),
      signal: controller.signal,
      handle: async () => {
        handled += 1;
        controller.abort();
      },
      sleep: async (ms) => {
        sleeps.push(ms);
      },
      onFailure: (_reason, count) => failures.push(count),
    });
    expect(sleeps).toEqual([2_000, 4_000, 30_000]);
    expect(failures).toEqual([1, 2, 3]);
    expect(handled).toBe(1);
  });

  test("a handler that throws or a Redis write that fails is reported, never thrown", async () => {
    const telegram = new FakeTelegram();
    const controller = new AbortController();
    telegram.updateAnswers.push(ok([upd(1), upd(2)]));
    const reasons: string[] = [];
    await runPoller({
      api: telegram,
      store: { get: async () => null, set: async () => Promise.reject(new Error("redis gone")) },
      signal: controller.signal,
      handle: async (update) => {
        if (update.update_id === 2) controller.abort();
        throw new Error("boom");
      },
      onFailure: (reason) => reasons.push(reason),
    });
    expect(reasons.some((r) => r.includes("redis gone"))).toBe(true);
    expect(reasons.some((r) => r.includes("boom"))).toBe(true);
  });

  test("aborting ends a long poll that is waiting", async () => {
    const telegram = new FakeTelegram();
    const controller = new AbortController();
    const done = runPoller({ api: telegram, store: store(), signal: controller.signal, handle: async () => {} });
    await settle();
    expect(telegram.offsets).toEqual([0]);
    controller.abort();
    await done;
    expect(telegram.offsets).toEqual([0]);
  });
});
