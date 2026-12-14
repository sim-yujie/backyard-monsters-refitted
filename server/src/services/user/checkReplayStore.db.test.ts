import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { MikroORM } from "@mikro-orm/postgresql";

import ormConfig from "../../mikro-orm.config.js";
import { pruneSuspiciousPlay, scanDay } from "../suspicious/scan.js";
import { readWatchFeed, startWatch, storeWatchEvent } from "../watch/watchStore.js";
import { PressCode } from "./checkReplay.js";
import {
  listPlayerReplays,
  pruneCheckReplays,
  readCheckReplay,
  REPLAY_KEEP_DAYS,
  type ReplayRowIn,
  robotLikeReplays,
  storeCheckReplay,
} from "./checkReplayStore.js";
import { ROBOT_LIKE_SCORE } from "./cursorScore.js";

/**
 * The picture checks' replays on a real Postgres (beta 12): an answer kept
 * whole and read back, a player's list newest first, the day's robot-like
 * answers in the Suspicious play report with their replays, the 30-day
 * clean-up (by the scan's prune), and the watch feed's map lines.
 *
 * Opt-in like the other dashboard database tests: only when DASHBOARD_TEST_DB
 * names a throwaway database with every migration applied (never `bym`).
 * Players are `crtest_*`, account numbers from 997601; the day is in 2032.
 */

const dbName = process.env.DASHBOARD_TEST_DB;

const BASE = 997601;
const HUMAN = BASE;
const BOT = BASE + 1;
const USERS = [HUMAN, BOT];
const LIST = USERS.join(",");
const DAY = "2032-05-10";
const T0 = Date.parse(`${DAY}T00:00:00Z`);
const DAY_MS = 86_400_000;

const row = (over: Partial<ReplayRowIn> = {}): ReplayRowIn => ({
  userid: HUMAN,
  challengeId: "abc123",
  answeredAtMs: T0 + 3_600_000,
  madeAtMs: T0 + 3_590_000,
  solveMs: 6_200,
  passed: true,
  target: "C3",
  count: 2,
  seed: "f".repeat(32),
  spots: [
    { x: 80, y: 70, r: 22 },
    { x: 260, y: 160, r: 22 },
  ],
  taps: [
    [82, 73],
    [255, 158],
  ],
  input: "m",
  device: "pc",
  replay: { v: 1, in: "m", si: 40, m: [300, 240, 330, 40, 200, 250], e: [2_000, PressCode.mark, 82, 73, 6_200, PressCode.done, 430, 340], ut: 0 },
  score: 0,
  reasons: [],
  ...over,
});

describe.skipIf(!dbName)("picture check replays on a real database", () => {
  let orm: MikroORM;
  const sql = <R = Record<string, any>>(text: string, params: unknown[] = []) => orm.em.fork().execute<R[]>(text, params);

  const clean = async () => {
    await sql(`DELETE FROM bym.bot_check_replay WHERE userid IN (${LIST})`);
    await sql(`DELETE FROM bym.player_watch WHERE userid IN (${LIST})`);
    await sql(`DELETE FROM bym."user" WHERE userid IN (${LIST})`);
  };

  beforeAll(async () => {
    if (dbName === "bym") throw new Error("DASHBOARD_TEST_DB must be a throwaway database, not bym");
    orm = await MikroORM.init({ ...ormConfig, dbName, debug: false, pool: { min: 0, max: 4 } });
    await clean();
    for (const userid of USERS) {
      const name = `crtest_${userid}`;
      await sql(
        `INSERT INTO bym."user" (userid, username, email, password, blocked_users, banned) VALUES (?, ?, ?, 'x', '[]', false)`,
        [userid, name, `${name}@test.invalid`],
      );
    }
  });

  afterAll(async () => {
    if (!orm) return;
    await clean();
    await orm.close(true);
  });

  test("an answer is kept whole and read back; a player's list is newest first", async () => {
    const em = orm.em.fork();
    await storeCheckReplay(em, row());
    await storeCheckReplay(em, row({ answeredAtMs: T0 + 3_700_000, passed: false, replay: null, input: "none", score: null, solveMs: null }));
    const list = await listPlayerReplays(em, HUMAN);
    expect(list.map((r) => [r.passed, r.hasReplay, r.input, r.taps])).toEqual([
      [false, false, "none", 2],
      [true, true, "m", 2],
    ]);
    const full = await readCheckReplay(em, list[1]!.id);
    expect(full?.replay).toEqual(row().replay);
    expect(full?.spots).toEqual([...row().spots]);
    expect(full?.tapList).toEqual([
      [82, 73],
      [255, 158],
    ]);
    expect(full?.username).toBe(`crtest_${HUMAN}`);
    expect(full?.solveMs).toBe(6_200);
    expect(await readCheckReplay(em, 999_999_999)).toBeNull();
  });

  test("the day's robot-like answers reach the Suspicious play report with their replays", async () => {
    const em = orm.em.fork();
    const reasons = ["the pointer jumped onto 4 of 5 presses with no movement on the way"];
    await storeCheckReplay(em, row({ userid: BOT, score: 65, reasons }));
    await storeCheckReplay(em, row({ userid: BOT, score: 85, reasons: [...reasons, "all 2 taps on monsters landed on their exact middles"] }));
    await storeCheckReplay(em, row({ userid: BOT, score: ROBOT_LIKE_SCORE - 1, reasons }));
    // The day after: not in this day's list.
    await storeCheckReplay(em, row({ userid: BOT, answeredAtMs: T0 + DAY_MS + 1, score: 90, reasons }));
    const robots = await robotLikeReplays(em, T0, T0 + DAY_MS);
    expect(robots.map((r) => r.score)).toEqual([85, 65]);

    const scan = await scanDay(em, {
      day: DAY,
      partial: false,
      coveredHours: 24,
      botCheckLog: async () => [],
      turnstileCounts: async () => ({}),
      refusedDrops: async () => ({}),
    });
    const flagged = scan.checks?.robotCursor ?? [];
    expect(flagged.map((f) => [f.userid, f.score, f.replays.length])).toEqual([[BOT, 85, 2]]);
    expect(flagged[0]!.why).toStartWith("robot-like cursor in bot check: the pointer jumped onto 4 of 5 presses");
    expect(flagged[0]!.why).toContain("2 answers like this that day");
    expect(scan.players[String(BOT)]?.username).toBe(`crtest_${BOT}`);
  });

  test(`answers are kept ${REPLAY_KEEP_DAYS} days, then the daily clean-up deletes them`, async () => {
    const em = orm.em.fork();
    const now = Date.now();
    await storeCheckReplay(em, row({ userid: HUMAN, challengeId: "old", answeredAtMs: now - (REPLAY_KEEP_DAYS + 1) * DAY_MS }));
    await storeCheckReplay(em, row({ userid: HUMAN, challengeId: "recent", answeredAtMs: now - (REPLAY_KEEP_DAYS - 1) * DAY_MS }));
    await pruneSuspiciousPlay(em, new Date(now).toISOString().slice(0, 10), now);
    const ids = (await sql<{ challenge_id: string }>(`SELECT challenge_id FROM bym.bot_check_replay WHERE userid = ? AND challenge_id IN ('old', 'recent')`, [HUMAN])).map(
      (r) => r.challenge_id,
    );
    expect(ids).toEqual(["recent"]);
    expect(await pruneCheckReplays(em, now)).toBe(0);
  });

  test("the watch feed keeps map lines as map lines", async () => {
    const em = orm.em.fork();
    const started = await startWatch(em, HUMAN, 1);
    if (started.outcome === "noPlayer") throw new Error("no player");
    const base = { route: "POST /worldmapv2/getarea", device: "pc", dev: "a", net: "b", input: "" };
    await storeWatchEvent(em, started.watch.id, { ...base, at: T0 + 1_000, kind: "map", detail: "map area read at 120,40" });
    await storeWatchEvent(em, started.watch.id, {
      ...base,
      at: T0 + 9_000,
      kind: "action",
      route: "POST /api/:apiVersion/bm/base/load",
      detail: "attack start on a tribe: cell 120,45, tribe camp Kozu L22",
      input: "m1",
    });
    const feed = await readWatchFeed(em, started.watch.id);
    expect(feed.map((e) => [e.kind, e.detail])).toEqual([
      ["map", "map area read at 120,40"],
      ["action", "attack start on a tribe: cell 120,45, tribe camp Kozu L22"],
    ]);
  });
});
