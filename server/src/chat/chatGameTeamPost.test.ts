import { afterAll, beforeEach, describe, expect, mock, test } from "bun:test";

import { memoryRedis } from "../testing/memoryRedis.js";
import type { ChatSpeaker } from "./chatIdentity.js";

/**
 * The Telegram bridge's GM replies take the chat server's own path
 * (`chatGameTeamPost.ts` → `postMessage`): GM chip, room history, published
 * to every chat server, written to the chat log, the half-second limit kept.
 * Redis is an in-memory stand-in; publishing and the chat log are recorded.
 */

const redis = memoryRedis();
const published: { channel: string; payload: string }[] = [];
const watched: { userid: number; message: string; channel: string }[] = [];

mock.module("../server.js", () => ({
  postgres: { orm: { em: { fork: () => ({ execute: async () => [] }) } } },
  redis,
}));

mock.module("./chatTransport.js", () => ({
  publishToChannel: (channel: string, payload: string) => {
    published.push({ channel, payload });
  },
  subscribeToChannel: () => {},
  unsubscribeFromChannel: () => {},
}));

mock.module("./chatPhotos.js", () => ({
  speakerPhoto: async () => null,
  withCurrentPhotos: async <T>(entries: T) => entries,
}));

mock.module("./chatWatch.js", () => ({
  watchLine: (line: (typeof watched)[number]) => {
    watched.push(line);
  },
}));

const { forgetLastPosts, postAsGameTeam } = await import("./chatGameTeamPost.js");
const { getHistory } = await import("./chatHistory.js");

const GM = 2503;
const GLOBAL = "chat:mr2-global";
const savedAdmins = process.env.ADMIN_USER_IDS;

const gm = (extra: Partial<ChatSpeaker> = {}): ChatSpeaker => ({
  userId: GM,
  displayName: "[60] yardtester",
  username: "yardtester",
  picSquare: null,
  gm: true,
  mutedUntil: 0,
  yardCreatedAt: Date.now() - 100 * 24 * 3_600_000,
  ...extra,
});

const lines = () => published.map((p) => JSON.parse(p.payload)).filter((m) => m.type === "message");
const noSleep = { sleep: async () => {} };

beforeEach(() => {
  process.env.ADMIN_USER_IDS = String(GM);
  published.length = 0;
  watched.length = 0;
  forgetLastPosts();
});

afterAll(() => {
  if (savedAdmins === undefined) delete process.env.ADMIN_USER_IDS;
  else process.env.ADMIN_USER_IDS = savedAdmins;
});

describe("postAsGameTeam", () => {
  test("posts in global chat with the GM chip, into the room's history and the chat log", async () => {
    const result = await postAsGameTeam(GM, "hello from Telegram", GLOBAL, { speaker: async () => gm(), ...noSleep });
    expect(result.posted).toBe(true);
    const [line] = lines();
    expect(line).toMatchObject({ channel: GLOBAL, userId: GM, displayName: "[60] yardtester", body: "hello from Telegram", gm: true });
    expect(result.posted && result.id).toBe(line.id);
    expect((await getHistory(GLOBAL)).at(-1)).toMatchObject({ body: "hello from Telegram", gm: true, id: line.id });
    expect(watched[0]).toMatchObject({ userid: GM, channel: GLOBAL, message: "hello from Telegram" });
  });

  test("the word filter masks a GM line as it would one typed in the game", async () => {
    await postAsGameTeam(GM, "what the fuck", GLOBAL, { speaker: async () => gm(), ...noSleep });
    expect(lines()[0].body).not.toContain("fuck");
  });

  test("only a game team account may post this way", async () => {
    process.env.ADMIN_USER_IDS = "1";
    const result = await postAsGameTeam(GM, "hi", GLOBAL, { speaker: async () => gm(), ...noSleep });
    expect(result).toEqual({ posted: false, reason: "the account is not a game team account (ADMIN_USER_IDS)" });
    expect(published).toEqual([]);
  });

  test("a muted GM account is refused with the reason", async () => {
    const result = await postAsGameTeam(GM, "hi", GLOBAL, { speaker: async () => gm({ mutedUntil: Date.now() + 60_000 }), ...noSleep });
    expect(result).toEqual({ posted: false, reason: "the GM account is muted in chat" });
    expect(lines()).toEqual([]);
  });

  test("an unknown or banned account is refused", async () => {
    expect(await postAsGameTeam(GM, "hi", GLOBAL, { speaker: async () => null, ...noSleep })).toEqual({
      posted: false,
      reason: "the GM account was not found",
    });
  });

  test("two replies in a row wait out the half-second limit instead of being refused", async () => {
    const waits: number[] = [];
    const deps = { speaker: async () => gm(), sleep: async (ms: number) => void waits.push(ms) };
    const first = await postAsGameTeam(GM, "one", GLOBAL, deps);
    // The test's sleep does not really wait, so the chat server's own limit answers the second.
    const second = await postAsGameTeam(GM, "two", GLOBAL, deps);
    expect(first.posted).toBe(true);
    expect(waits).toHaveLength(1);
    expect(waits[0]).toBeGreaterThan(400);
    expect(second).toEqual({ posted: false, reason: "too fast; wait a moment" });
    // With a real wait both go.
    const third = await postAsGameTeam(GM, "three", GLOBAL, { speaker: async () => gm() });
    expect(third.posted).toBe(true);
  });
});
