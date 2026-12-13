import { beforeEach, describe, expect, mock, test } from "bun:test";
import JWT from "jsonwebtoken";

/**
 * A ban wave's suspension (patch 11.5) on a game already open: the ban ends
 * every session (`endAllSessions`), and even a token somehow still stored is
 * refused on the next request, because `sessionUser` refuses a banned
 * player (every HTTP request through `verifyUserAuth`, and the chat socket's
 * presence ping).
 */

type Row = { userid: number; email: string; banned: boolean };
let player: Row;
const store = new Map<string, string>();

mock.module("../server.js", () => ({
  postgres: { em: { findOne: async () => player } },
  redis: {
    get: async (key: string) => store.get(key) ?? null,
    set: async (key: string, value: string) => void store.set(key, value),
    del: async (...keys: string[]) => keys.filter((key) => store.delete(key)).length,
  },
}));
mock.module("../utils/logger.js", () => ({
  logger: { warn: mock(() => {}), error: mock(() => {}), info: mock(() => {}), debug: mock(() => {}) },
}));

const { sessionUser } = await import("./auth.js");
const { endAllSessions, sessionTokenKey } = await import("../services/auth/sessions.js");

const tokenFor = (email: string) => JWT.sign({ user: { email, sessionType: "game" } }, process.env.SECRET_KEY ?? "", { expiresIn: "1h" });

beforeEach(() => {
  process.env.SECRET_KEY ||= "test-secret";
  player = { userid: 7, email: "player@example.com", banned: false };
  store.clear();
});

describe("an open game of a player banned in a wave", () => {
  test("its next request is refused once the ban is on, even with the token still stored", async () => {
    const token = tokenFor(player.email);
    store.set(sessionTokenKey("game" as never, player.email), token);
    expect((await sessionUser(token))?.user.userid).toBe(7);
    player.banned = true;
    expect(await sessionUser(token)).toBeNull();
  });

  test("the ban's end of every session takes the token away", async () => {
    const token = tokenFor(player.email);
    store.set(sessionTokenKey("game" as never, player.email), token);
    await endAllSessions(player);
    expect(store.size).toBe(0);
    player.banned = false;
    expect(await sessionUser(token)).toBeNull();
  });
});
