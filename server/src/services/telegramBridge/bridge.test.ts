import { describe, expect, test } from "bun:test";

import { wrapExcept } from "../../chat/chatExcept.js";
import { GLOBAL_CHAT_CHANNEL } from "../../config/ChatConfig.js";
import { FakeClock, FakeTelegram, ok, settle } from "../../testing/fakeTelegram.js";
import { forwardLineOf, LEASE_KEY, LEASE_MS, RENEW_MS, RETRY_LEAD_MS, startTelegramBridge, telegramBridgeStatus, type BridgeRedis } from "./bridge.js";
import type { GmPostResult } from "./inbound.js";
import { MIN_GAP_MS } from "./outbox.js";

/**
 * The bridge put together with a fake Telegram, a fake Redis and a fake
 * chat: a global line reaches the owner, the owner's reply is posted as the
 * GM and not sent back, one server at a time runs it.
 */

const OWNER = "777";
const GM = 2503;
const config = { token: "1:tok", chatId: OWNER, gmUserid: GM, apiUrl: "http://stub" };

const fakeRedis = (clock: FakeClock) => {
  const data = new Map<string, { value: string; until: number | null }>();
  const live = (key: string) => {
    const row = data.get(key);
    if (row && row.until !== null && row.until <= clock.now()) data.delete(key);
    return data.get(key);
  };
  const redis: BridgeRedis & { data: typeof data } = {
    data,
    get: async (key) => live(key)?.value ?? null,
    set: async (key, value) => data.set(key, { value, until: null }),
    send: async (command, args) => {
      const [key, value] = args as [string, string];
      switch (command) {
        case "GET":
          return live(key)?.value ?? null;
        case "SET": {
          if (args.includes("NX") && live(key)) return null;
          const px = Number(args[args.indexOf("PX") + 1]);
          data.set(key, { value, until: clock.now() + px });
          return "OK";
        }
        case "PEXPIRE": {
          const row = live(key);
          if (row) row.until = clock.now() + Number(args[1]);
          return row ? 1 : 0;
        }
        case "DEL":
          return data.delete(key) ? 1 : 0;
      }
      throw new Error(`unexpected ${command}`);
    },
  };
  return redis;
};

const fakeChat = () => {
  const listeners = new Map<string, (payload: string) => void>();
  let closed = 0;
  return {
    say: (payload: object | string) => listeners.get(GLOBAL_CHAT_CHANNEL)?.(typeof payload === "string" ? payload : JSON.stringify(payload)),
    get closed() {
      return closed;
    },
    subscriber: async () => ({
      subscribe: async (channel: string, listener: (payload: string) => void) => listeners.set(channel, listener),
      close: () => {
        closed += 1;
        listeners.clear();
      },
    }),
  };
};

const chatLine = (extra: Record<string, unknown> = {}) => ({
  type: "message",
  channel: GLOBAL_CHAT_CHANNEL,
  id: "line1",
  userId: 7,
  displayName: "[12] Ann",
  body: "hello",
  messageType: 0,
  ts: 1,
  ...extra,
});

const start = (clock: FakeClock, redis: BridgeRedis, chat: ReturnType<typeof fakeChat>, telegram: FakeTelegram, posted: string[] = [], on = () => true) =>
  startTelegramBridge({
    redis,
    subscriber: chat.subscriber,
    postAsGm: async (userid, text): Promise<GmPostResult> => {
      posted.push(`${userid}: ${text}`);
      // The chat server publishes the line to the room, as the real path does.
      chat.say(chatLine({ id: `own${posted.length}`, userId: userid, displayName: "[60] Sim", body: text, gm: true }));
      return { posted: true, id: `own${posted.length}` };
    },
    setup: { config, off: null },
    api: telegram,
    clock,
    enabled: on,
  });

describe("forwardLineOf", () => {
  test("reads a published chat line, marks and all", () => {
    expect(forwardLineOf(JSON.stringify(chatLine({ mod: true })))).toEqual({ userId: 7, displayName: "[12] Ann", body: "hello", mod: true, id: "line1" });
  });

  test("a cut line published for everyone but its sender is read as the room sees it", () => {
    expect(forwardLineOf(wrapExcept(JSON.stringify(chatLine({ body: "[link removed]" })), 7))?.body).toBe("[link removed]");
  });

  test("joins, leaves, removals and junk are not lines", () => {
    expect(forwardLineOf(JSON.stringify({ type: "user_enter", userId: 7 }))).toBeNull();
    expect(forwardLineOf(JSON.stringify({ type: "removed", userId: 7, ts: 1 }))).toBeNull();
    expect(forwardLineOf("not json")).toBeNull();
    expect(forwardLineOf(JSON.stringify(chatLine({ body: "  " })))).toBeNull();
  });
});

describe("startTelegramBridge", () => {
  test("not configured: off, and says why", () => {
    const clock = new FakeClock();
    const stop = startTelegramBridge({
      redis: fakeRedis(clock),
      subscriber: fakeChat().subscriber,
      postAsGm: async () => ({ posted: true }),
      setup: { config: null, off: "not set up" },
    });
    expect(stop).toBeNull();
    expect(telegramBridgeStatus()).toMatchObject({ configured: false, off: "not set up", running: false });
  });

  test("a global line reaches the owner; the owner's reply is posted as the GM and not sent back", async () => {
    const clock = new FakeClock();
    const redis = fakeRedis(clock);
    const chat = fakeChat();
    const telegram = new FakeTelegram();
    const posted: string[] = [];
    const stop = start(clock, redis, chat, telegram, posted)!;
    await clock.advance(0);
    expect(telegramBridgeStatus().running).toBe(true);

    chat.say(chatLine());
    await clock.advance(0);
    expect(telegram.sent).toEqual([{ chatId: OWNER, text: "<b>Ann</b> (Lv 12): hello", parseMode: "HTML" }]);

    // The owner replies to that message in Telegram.
    telegram.updateAnswers.push(
      ok([{ update_id: 1, message: { message_id: 90, date: clock.now() / 1000, chat: { id: 777 }, from: { id: 777 }, text: "hi Ann", reply_to_message: { message_id: 500 } } }])
    );
    // The poll that was waiting ends (as a real long poll answers at once) and the next one takes the update.
    await stop();
    const stop2 = start(clock, redis, chat, telegram, posted)!;
    await clock.advance(MIN_GAP_MS * 3);
    expect(posted).toEqual([`${GM}: hi Ann`]);
    expect(telegram.reactions).toEqual([{ messageId: 90, emoji: "👍" }]);
    // Only the first forwarded line went out: the GM's own posted line was not sent back.
    expect(telegram.sent.map((m) => m.text)).toEqual(["<b>Ann</b> (Lv 12): hello"]);
    // The offset is past the update, for the next restart.
    expect(redis.data.get("telegram-bridge:offset")?.value).toBe("2");
    await stop2();
  });

  test("the GM's own lines typed in the game are still sent, marked (GM)", async () => {
    const clock = new FakeClock();
    const chat = fakeChat();
    const telegram = new FakeTelegram();
    const stop = start(clock, fakeRedis(clock), chat, telegram)!;
    await clock.advance(0);
    chat.say(chatLine({ id: "typed", userId: GM, displayName: "[60] Sim", gm: true, body: "server restart in 5" }));
    await clock.advance(0);
    expect(telegram.sent[0]!.text).toBe("<b>Sim</b> (Lv 60, GM): server restart in 5");
    await stop();
  });

  test("one server at a time: a second waits, and takes over when the first stops", async () => {
    const clock = new FakeClock();
    const redis = fakeRedis(clock);
    const chatA = fakeChat();
    const chatB = fakeChat();
    const telegram = new FakeTelegram();
    const stopA = start(clock, redis, chatA, telegram)!;
    await clock.advance(0);
    const stopB = start(clock, redis, chatB, telegram)!;
    await clock.advance(0);

    chatB.say(chatLine());
    chatA.say(chatLine({ id: "a", body: "from A" }));
    await clock.advance(0);
    expect(telegram.sent.map((m) => m.text)).toEqual(["<b>Ann</b> (Lv 12): from A"]);

    // A keeps its lease past its first life.
    await clock.advance(LEASE_MS + RENEW_MS);
    expect(redis.data.get(LEASE_KEY)).toBeDefined();
    await stopA();
    expect(chatA.closed).toBe(1);
    expect(redis.data.get(LEASE_KEY)).toBeUndefined();

    await clock.advance(RETRY_LEAD_MS);
    chatB.say(chatLine({ id: "b", body: "from B" }));
    await clock.advance(MIN_GAP_MS);
    expect(telegram.sent.map((m) => m.text)).toEqual(["<b>Ann</b> (Lv 12): from A", "<b>Ann</b> (Lv 12): from B"]);
    await stopB();
  });

  test("a server whose lease lapsed (stalled) steps down", async () => {
    const clock = new FakeClock();
    const redis = fakeRedis(clock);
    const chat = fakeChat();
    const stop = start(clock, redis, chat, new FakeTelegram())!;
    await clock.advance(0);
    redis.data.set(LEASE_KEY, { value: "someone-else", until: null });
    await clock.advance(RENEW_MS);
    expect(chat.closed).toBe(1);
    expect(telegramBridgeStatus().running).toBe(false);
    await stop();
    // Another server's lease is left alone.
    expect(redis.data.get(LEASE_KEY)?.value).toBe("someone-else");
  });

  test("Telegram down while forwarding: nothing throws, the problem shows on the dashboard without the token", async () => {
    const clock = new FakeClock();
    const chat = fakeChat();
    const telegram = new FakeTelegram();
    telegram.sendAnswers.push({ ok: false, status: 0, reason: "Telegram could not be reached: 1:tok", retryAfterS: null });
    const stop = start(clock, fakeRedis(clock), chat, telegram)!;
    await clock.advance(0);
    chat.say(chatLine());
    await clock.advance(0);
    expect(telegramBridgeStatus().lastError?.reason).toContain("sending chat lines");
    expect(telegramBridgeStatus().lastError?.reason).not.toContain("1:tok");
    await clock.advance(2_000);
    expect(telegram.sent).toHaveLength(2);
    await stop();
    await settle();
  });
});
