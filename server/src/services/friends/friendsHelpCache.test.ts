import { afterEach, beforeEach, describe, expect, mock, setSystemTime, spyOn, test } from "bun:test";
import type { EntityManager } from "@mikro-orm/postgresql";

import { Save } from "../../database/models/save.model.js";
import type { User } from "../../database/models/user.model.js";
import { Bot } from "../../database/models/bot.model.js";
import { memoryRedis } from "../../testing/memoryRedis.js";
import { logger } from "../../utils/logger.js";
import * as helpRules from "./helpRules.js";
import * as yardAction from "../../controllers/yard/yardAction.js";
import * as achievements from "../achievements/record.js";
import * as achievementEvents from "../achievements/events.js";
import * as notices from "./friendNotifications.js";
import * as quests from "../quests/record.js";
import { lastActionKey, lastSeenKey } from "../user/online.js";

const redis = memoryRedis();
mock.module("../../server.js", () => ({ redis }));
const { cachedFriendsHelp, dropFriendsHelp, friendsHelpKey, FRIENDS_HELP_SECONDS } = await import("./friendsHelpCache.js");
const { friendsAnswer } = await import("../../controllers/friends/friends.js");
const { helpAnswer } = await import("../../controllers/friends/help.js");
const { helpAllAnswer } = await import("../../controllers/friends/helpAll.js");
const { sendGiftAnswer } = await import("../../controllers/friends/gift.js");
const { giftAllAnswer } = await import("../../controllers/friends/giftAll.js");

const T0 = Date.UTC(2026, 10, 29, 12) / 1000;
const HELPER = 100_001;
const F1 = 100_002;
const F2 = 100_003;
const asUser = { userid: HELPER } as User;
const YES = { speedup: true, repair: false };

/** Real help rules and SQL call sites, with only the database and Redis replaced. */
const fixture = () => {
  const state = {
    ids: [F1],
    gifted: [] as number[],
    requests: 0,
    waiting: 0,
    username: "fixture",
    pinned: null as Date | null,
    banned: new Set<number>(),
    beforeYards: null as (() => Promise<void>) | null,
  };
  const execute = mock(async (query: string, params: unknown[] = []): Promise<unknown[]> => {
    if (query.includes("jsonb_each")) {
      await state.beforeYards?.();
      return params.map((id) => ({
        userid: id, type: "main", savetime: T0, buildinghealthdata: {},
        buildings: { "1": { id: 1, t: 20, l: 2, cU: 10_000 } },
      }));
    }
    if (query.includes("u.banned, u.blocked_users")) return params.map((userid) => ({
      userid, username: "fixture", banned: state.banned.has(Number(userid)), blocked_users: [],
      basesaveid: userid, points: "20000", basevalue: "0",
    }));
    if (query.includes("SELECT friend_userid, created_at")) return params.slice(1).map((friend_userid) => ({
      friend_userid, created_at: new Date((T0 - 2 * 86400) * 1000),
    }));
    if (query.includes("FROM bym.friend_help")) return [];
    if (query.includes("f.created_at AS since")) return state.ids.map((userid) => ({
      userid, username: state.username, points: "20000", basevalue: "0", pic: null, photo: null,
      since: new Date((T0 - 2 * 86400) * 1000), pinned_at: state.pinned,
      hide_online: false, last_seen_at: null, gift_wishes: null, worldid: null,
    }));
    if (query.includes("SELECT s.worldid")) return [];
    if (query.includes("SELECT to_userid FROM bym.friend_gift")) return state.gifted.map((to_userid) => ({ to_userid }));
    if (query.includes("count(*)") && query.includes("friend_gift")) return [{ n: state.waiting }];
    if (query.includes("count(*)") && query.includes("friend_request")) return [{ n: state.requests }];
    throw new Error(`Unexpected SQL: ${query}`);
  });
  const em = { execute } as unknown as EntityManager;
  const read = (ids = state.ids, now = T0) => cachedFriendsHelp(em, HELPER, ids, now);
  const yardReads = () => execute.mock.calls.filter(([query]) => query.includes("jsonb_each"));
  return { state, em, execute, read, yardReads };
};

beforeEach(() => {
  redis.clear();
  setSystemTime(new Date(T0 * 1000));
  spyOn(logger, "warn").mockImplementation((() => undefined) as never);
  spyOn(logger, "info").mockImplementation((() => undefined) as never);
});
afterEach(() => {
  mock.restore();
  setSystemTime();
});

describe("friends-list help copy", () => {
  test("a second call skips all help SQL and previewHelp; expiry computes again", async () => {
    const f = fixture();
    const preview = spyOn(helpRules, "previewHelp");
    expect((await f.read()).get(F1)).toEqual(YES);
    expect(f.execute).toHaveBeenCalledTimes(4);
    expect(preview).toHaveBeenCalledTimes(1);
    await f.read();
    expect(f.execute).toHaveBeenCalledTimes(4);
    expect(preview).toHaveBeenCalledTimes(1);
    setSystemTime(new Date((T0 + FRIENDS_HELP_SECONDS) * 1000));
    await f.read([F1], T0 + FRIENDS_HELP_SECONDS);
    expect(f.yardReads()).toHaveLength(2);
    expect(preview).toHaveBeenCalledTimes(2);
  });

  test("helpers have separate copies, including null gate results", async () => {
    const f = fixture();
    f.state.banned.add(F1);
    expect((await f.read()).get(F1)).toBeNull();
    f.state.banned.clear();
    expect((await f.read()).get(F1)).toBeNull();
    expect((await cachedFriendsHelp(f.em, F2, [F1], T0)).get(F1)).toEqual(YES);
    expect(f.yardReads()).toHaveLength(1);
  });

  test("new friends are computed at once, removed friends drop out, and adding never renews old facts", async () => {
    const f = fixture();
    await f.read();
    setSystemTime(new Date((T0 + 50) * 1000));
    const added = await f.read([F1, F2], T0 + 50);
    expect(added.get(F2)).toEqual(YES);
    expect(f.yardReads().map(([, ids]) => ids)).toEqual([[F1], [F2]]);
    expect(await redis.ttl(friendsHelpKey(HELPER, T0))).toBe(10);
    expect([...(await f.read([F2], T0 + 50)).keys()]).toEqual([F2]);
    setSystemTime(new Date((T0 + FRIENDS_HELP_SECONDS) * 1000));
    await f.read([F1, F2], T0 + FRIENDS_HELP_SECONDS);
    expect(f.yardReads().map(([, ids]) => ids)).toEqual([[F1], [F2], [F1, F2]]);
  });

  test("a new UTC day ignores the previous day's still-live copy", async () => {
    const f = fixture();
    const midnight = T0 + 12 * 3600;
    await f.read([F1], midnight - 1);
    expect(await redis.get(friendsHelpKey(HELPER, midnight - 1))).not.toBeNull();
    await f.read([F1], midnight);
    expect(f.yardReads()).toHaveLength(2);
  });

  test("a transaction crossing midnight drops both the action day's and current day's copies", async () => {
    const f = fixture();
    const midnight = T0 + 12 * 3600;
    setSystemTime(new Date((midnight - 1) * 1000));
    await f.read([F1], midnight - 1);
    setSystemTime(new Date(midnight * 1000));
    await f.read([F1], midnight);
    await dropFriendsHelp(HELPER, midnight - 1);
    expect(await redis.get(friendsHelpKey(HELPER, midnight - 1))).toBeNull();
    expect(await redis.get(friendsHelpKey(HELPER, midnight))).toBeNull();
  });

  test.each(["get", "set", "send"] as const)("Redis %s failure falls back to real facts", async (method) => {
    const f = fixture();
    spyOn(redis, method).mockRejectedValue(new Error("Redis unavailable"));
    expect((await f.read()).get(F1)).toEqual(YES);
    expect(f.yardReads()).toHaveLength(1);
    expect(logger.warn).toHaveBeenCalledTimes(1);
  });

  test.each(["broken json", "null", "[]", '{"token":3}', JSON.stringify({
    token: "x".repeat(36), expiresAt: T0 + 60, help: { [F1]: 4 },
  }), JSON.stringify({ token: "x".repeat(36), expiresAt: T0 - 1, help: { [F1]: 0 } })])(
    "bad stored value %s falls back to real facts", async (raw) => {
      const f = fixture();
      await redis.setex(friendsHelpKey(HELPER, T0), FRIENDS_HELP_SECONDS, raw);
      expect((await f.read()).get(F1)).toEqual(YES);
      expect(f.yardReads()).toHaveLength(1);
    }
  );

  test("an invalidation during a cold fill cannot be undone by that fill", async () => {
    const f = fixture();
    f.state.beforeYards = () => dropFriendsHelp(HELPER, T0);
    await f.read();
    expect(await redis.get(friendsHelpKey(HELPER, T0))).toBeNull();
    f.state.beforeYards = null;
    await f.read();
    expect(f.yardReads()).toHaveLength(2);
  });

  test("a late fill cannot overwrite a replacement copy", async () => {
    const f = fixture();
    await f.read();
    const replacement = fixture();
    replacement.state.banned.add(F1);
    f.state.beforeYards = async () => {
      await dropFriendsHelp(HELPER, T0);
      await replacement.read([F1, F2]);
    };
    await f.read([F1, F2]);
    expect((await replacement.read()).get(F1)).toBeNull();
  });

  test("Redis delete failure is logged and ignored", async () => {
    spyOn(redis, "del").mockRejectedValue(new Error("Redis unavailable"));
    await expect(dropFriendsHelp(HELPER, T0)).resolves.toBeUndefined();
  });

  test("the list keeps its response shape and refreshes names, pins, presence, counts, gift flags and membership", async () => {
    const f = fixture();
    const first = await friendsAnswer(f.em, asUser, T0);
    f.state.username = "updated fixture";
    f.state.pinned = new Date(T0 * 1000);
    f.state.gifted = [F1];
    f.state.requests = 2;
    f.state.waiting = 3;
    await redis.setex(lastSeenKey(F1), 120, String(T0));
    await redis.setex(lastActionKey(F1), 120, String(T0));
    const second = await friendsAnswer(f.em, asUser, T0);
    expect(Object.keys(second)).toEqual(Object.keys(first));
    expect(second).toMatchObject({ error: 0, requestsIn: 2, giftsWaiting: 3, friends: [{
      userid: F1, username: "updated fixture", pinnedAt: T0, giftSentToday: true, help: YES,
    }] });
    expect(f.yardReads()).toHaveLength(1);
    expect((second.friends as { online: string }[])[0].online).not.toEqual((first.friends as { online: string }[])[0].online);
    f.state.ids = [F2];
    const changed = await friendsAnswer(f.em, asUser, T0);
    expect((changed.friends as { userid: number }[]).map((friend) => friend.userid)).toEqual([F2]);
    expect(f.yardReads().map(([, ids]) => ids)).toEqual([[F1], [F2]]);
  });

  test("100 six-digit friends take 1,180 JSON bytes, or 1,280 when all gates refuse", async () => {
    const f = fixture();
    await f.read(Array.from({ length: 100 }, (_, i) => 100_100 + i));
    const raw = (await redis.get(friendsHelpKey(HELPER, T0)))!;
    expect(Buffer.byteLength(raw)).toBe(1180);
    await dropFriendsHelp(HELPER, T0);
    f.state.banned.add(HELPER);
    await f.read(Array.from({ length: 100 }, (_, i) => 100_100 + i));
    expect(Buffer.byteLength((await redis.get(friendsHelpKey(HELPER, T0)))!)).toBe(1280);
  });
});

/** The actions run their real gates, help rules, payments and inserts inside a fake transaction. */
const actionFixture = () => {
  const f = fixture();
  const rows = new Map([HELPER, F1].map((userid) => [userid, {
    basesaveid: userid, userid, saveuserid: userid, baseid: `${userid}00`, type: "main",
    points: "20000", basevalue: "0", savetime: T0, attackid: 0, attacks: [], outposts: [],
    buildingdata: { "1": { id: 1, t: 20, l: 2, cU: 10_000 } }, buildinghealthdata: {},
    resources: { r1: 10000, r2: 10000, r3: 10000, r4: 10000 },
  } as unknown as Save]));
  const state = { committed: false, failCommit: false };
  const execute = mock(async (query: string, params: unknown[] = []): Promise<unknown[]> => {
    if (query.includes("INSERT INTO bym.friend_help")) return [];
    if (query.includes("INSERT INTO bym.friend_gift")) return [{ id: 1, to_userid: F1 }];
    if (query.includes("SELECT basesaveid, buildingdata, storedata, outposts")) return [...rows.values()];
    if (query.includes("SELECT u.userid, u.username, u.gift_wishes")) return [{ userid: F1, username: "fixture", gift_wishes: null }];
    if (query.includes("FROM bym.bot")) return [];
    if (query.includes("SELECT resources FROM bym.save")) return [{ resources: rows.get(Number(params[0]))?.resources ?? null }];
    return f.execute(query, params);
  });
  const em = {
    execute,
    getContext: () => em,
    findOne: async (entity: unknown, where: { basesaveid: number }) => {
      if (entity === Bot) return null;
      if (entity === Save) return rows.get(where.basesaveid) ?? null;
      throw new Error("Unexpected entity");
    },
    flush: async () => {},
    transactional: async <T>(work: (tx: unknown) => Promise<T>): Promise<T> => {
      const result = await work(em);
      expect(await redis.get(friendsHelpKey(HELPER, T0))).not.toBeNull();
      if (state.failCommit) throw new Error("commit failed");
      state.committed = true;
      return result;
    },
  };
  return { ...f, em: em as unknown as EntityManager, rows, transaction: state, actionSQL: execute };
};

const actions = [
  { name: "help", run: (em: EntityManager) => helpAnswer(em, asUser, { userid: F1, buildingId: 1, kind: "speedup" }, T0) },
  { name: "help-all", run: (em: EntityManager) => helpAllAnswer(em, asUser, { userid: F1, targets: [{ buildingId: 1, kind: "speedup" }] }, T0) },
  { name: "gift", run: (em: EntityManager) => sendGiftAnswer(em, asUser, { userid: F1, resource: "r1" }, T0) },
  { name: "gifts-all", run: (em: EntityManager) => giftAllAnswer(em, asUser, { fallback: "r1" }, T0, true) },
];

describe("help and gift actions drop only the display copy after commit", () => {
  beforeEach(() => {
    // Catch-up and notification engines have their own tests. Keep all friend action checks real here.
    spyOn(yardAction, "catchUpLockedRow").mockResolvedValue([]);
    spyOn(achievements, "recordAchievements").mockResolvedValue({} as never);
    spyOn(achievementEvents, "recordAchievementEvents").mockResolvedValue(undefined as never);
    spyOn(notices, "notifyFriend").mockResolvedValue(undefined);
    spyOn(notices, "notifyFriendOfAll").mockResolvedValue(undefined);
    spyOn(quests, "recordQuestEvents").mockResolvedValue(true);
  });

  for (const action of actions) {
    test(`${action.name} ignores cached refusals, checks live state and deletes after commit`, async () => {
      const f = actionFixture();
      f.state.banned.add(F1);
      expect((await f.read()).get(F1)).toBeNull();
      f.state.banned.clear();
      const get = spyOn(redis, "get");
      const del = spyOn(redis, "del");
      const result = await action.run(f.em);
      expect(result.error).toBe(0);
      // The only GET is the transaction stand-in checking that commit precedes deletion.
      expect(get.mock.calls).toEqual([[friendsHelpKey(HELPER, T0)]]);
      expect(f.transaction.committed).toBe(true);
      expect(del.mock.calls).toContainEqual([friendsHelpKey(HELPER, T0)]);
      expect(await redis.get(friendsHelpKey(HELPER, T0))).toBeNull();
      expect(f.actionSQL.mock.calls.some(([query]) => query.includes("u.banned, u.blocked_users"))).toBe(true);
      if (action.name.startsWith("help")) {
        expect(f.rows.get(F1)!.buildingdata!["1"].cU).toBe(9500);
        expect(f.actionSQL.mock.calls.some(([query]) => query.includes("INSERT INTO bym.friend_help"))).toBe(true);
      } else {
        expect(f.rows.get(HELPER)!.resources!.r1).toBe(10000);
        expect(f.actionSQL.mock.calls.some(([query]) => query.includes("INSERT INTO bym.friend_gift"))).toBe(true);
      }
    });

    test(`${action.name} keeps the copy when commit fails`, async () => {
      const f = actionFixture();
      await f.read();
      f.transaction.failCommit = true;
      const del = spyOn(redis, "del");
      await expect(action.run(f.em)).rejects.toThrow("commit failed");
      expect(del).not.toHaveBeenCalled();
      expect(await redis.get(friendsHelpKey(HELPER, T0))).not.toBeNull();
    });

    test(`${action.name} checks a new live ban even with a cached open icon`, async () => {
      const f = actionFixture();
      expect((await f.read()).get(F1)).toEqual(YES);
      f.state.banned.add(F1);
      const get = spyOn(redis, "get");
      if (action.name === "gifts-all") {
        expect(await action.run(f.em)).toMatchObject({ error: 0, gifts: [] });
        // Only the stand-in checking that commit precedes deletion.
        expect(get.mock.calls).toEqual([[friendsHelpKey(HELPER, T0)]]);
      } else {
        await expect(action.run(f.em)).rejects.toMatchObject({ status: 409, data: { reason: "cannotSend" } });
        expect(get).not.toHaveBeenCalled();
      }
      expect(f.rows.get(HELPER)!.resources!.r1).toBe(10000);
      expect(f.rows.get(F1)!.buildingdata!["1"].cU).toBe(10000);
    });

    test(`${action.name} still succeeds when post-commit cache deletion fails`, async () => {
      const f = actionFixture();
      await f.read();
      spyOn(redis, "del").mockRejectedValue(new Error("Redis unavailable"));
      expect((await action.run(f.em)).error).toBe(0);
      expect(f.transaction.committed).toBe(true);
    });
  }
});
