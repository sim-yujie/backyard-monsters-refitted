import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { MikroORM } from "@mikro-orm/postgresql";

import ormConfig from "../../mikro-orm.config.js";
import { BOT_BAN_REASON, SUSPENDED_TEXT, type ModerationEffects } from "../admin/moderation.js";
import type { BotCheckLogRow } from "../user/botCheckLog.js";
import { MouseCounter, readNoNoteDay, writeMouseSums } from "../watch/mouseCounts.js";
import { BAN_WAVE, banWave, banWaveList, findCandidates, liftBotBan, readBanLog, type BanWaveDeps } from "./banWave.js";
import { pruneSuspiciousPlay } from "./scan.js";

/**
 * The bot ban wave against a real Postgres (patch 11.5): the no-note counts
 * written by the mouse counter's upsert, the three-days rule (one odd day,
 * two days, an old tab and a banned player are never listed), every signal's
 * row, the wave (only ticked candidates, the suspension, the log with its
 * evidence), the lift, and the keep.
 *
 * Opt-in, like the other database tests: runs only when DASHBOARD_TEST_DB
 * names a throwaway database with every migration applied (never `bym`).
 * Players are `bwtest_*`, account numbers from 997601; days are in 2031.
 */

const dbName = process.env.DASHBOARD_TEST_DB;

const BASE = 997601;
const BOT = BASE; // 4 days with 20+ no-note actions, and every other signal
const TWO_DAYS = BASE + 1; // 2 days with 20+, one with 19
const ONE_BIG_DAY = BASE + 2; // one glitchy day of 900
const OLD_TAB = BASE + 3; // a tab from before 11.5: only `oldpage`
const ALREADY_BANNED = BASE + 4; // 3 days, banned already
const PHONE = BASE + 5; // a phone player: taps and the game's own no-press writes
const SECOND = BASE + 6; // 3 days, not ticked
const USERS = [BOT, TWO_DAYS, ONE_BIG_DAY, OLD_TAB, ALREADY_BANNED, PHONE, SECOND];
const LIST = USERS.join(",");
const ADMIN = 997699;

const NOW = Date.parse("2031-03-20T12:00:00Z");
const DAY_MS = 86_400_000;
const at = (day: string, hour = 10) => Date.parse(`${day}T${String(hour).padStart(2, "0")}:00:00Z`);
const sec = (day: string, hour = 10) => at(day, hour) / 1000;

describe.skipIf(!dbName)("the bot ban wave on a real database", () => {
  let orm: MikroORM;
  const sql = <R = Record<string, any>>(text: string, params: unknown[] = []) => orm.em.fork().execute<R[]>(text, params);
  const effectsLog: string[] = [];
  const effects: ModerationEffects = {
    endSessions: async (user) => void effectsLog.push(`end ${user.userid}`),
    kickFromChat: async (userid, until, text, reason) => void effectsLog.push(`kick ${userid} ${until} ${text} [${reason}]`),
    muteInChat: async () => undefined,
    nudge: async () => undefined,
  };
  const log: BotCheckLogRow[] = [
    { at: sec("2031-03-18", 3), userid: BOT, event: "blocked", rule: "script-flag", detail: "sign-in refused" },
    { at: sec("2031-03-18", 4), userid: BOT, event: "trigger", rule: "regular", detail: "30 real actions 2.5 s apart" },
    { at: sec("2031-03-18", 4) + 3, userid: BOT, event: "solved", detail: "solved" },
    { at: sec("2031-03-19", 5), userid: BOT, event: "trigger", rule: "longday", detail: "12 h" },
    { at: sec("2031-03-19", 5) + 1, userid: BOT, event: "wrong", detail: "wrong" },
    { at: sec("2031-03-19", 5) + 2, userid: BOT, event: "wrong", detail: "wrong" },
    { at: sec("2031-03-19", 5) + 3, userid: BOT, event: "failed", detail: "3 wrong" },
    { at: sec("2031-03-18", 6), userid: PHONE, event: "blocked", rule: "script-flag", detail: "someone else" },
  ];
  const deps: BanWaveDeps = {
    botLog: async () => [...log].reverse(),
    // The bot sent no Turnstile result on 18 Mar; on 19 Mar it did.
    turnstile: async (day, userids) => new Map(userids.filter((id) => !(id === BOT && day === "2031-03-18")).map((id) => [id, 3])),
  };

  const clean = async () => {
    await sql(`DELETE FROM bym.bot_ban WHERE userid IN (${LIST})`);
    await sql(`DELETE FROM bym.moderation_action WHERE userid IN (${LIST})`);
    await sql(`DELETE FROM bym.play_mouse WHERE userid IN (${LIST})`);
    await sql(`DELETE FROM bym.play_day WHERE userid IN (${LIST})`);
    await sql(`DELETE FROM bym."user" WHERE userid IN (${LIST})`);
  };

  const count = (counter: MouseCounter, userid: number, day: string, note: Parameters<MouseCounter["note"]>[2], times: number) => {
    for (let i = 0; i < times; i++) counter.note(userid, at(day), note);
  };

  beforeAll(async () => {
    if (dbName === "bym") throw new Error("DASHBOARD_TEST_DB must be a throwaway database, not bym");
    process.env.ADMIN_USER_IDS = process.env.ADMIN_USER_IDS ?? "";
    orm = await MikroORM.init({ ...ormConfig, dbName, debug: false, pool: { min: 0, max: 4 } });
    await clean();
    for (const userid of USERS) {
      const name = `bwtest_${userid}`;
      await sql(
        `INSERT INTO bym."user" (userid, username, email, password, blocked_users, banned) VALUES (?, ?, ?, 'x', '[]', ?)`,
        [userid, name, `${name}@test.invalid`, userid === ALREADY_BANNED],
      );
    }
    // Two flushes, so the upsert adds up.
    const first = new MouseCounter();
    const second = new MouseCounter();
    count(first, BOT, "2031-03-16", "unsigned", 15);
    count(second, BOT, "2031-03-16", "unsigned", 15);
    count(first, BOT, "2031-03-17", "unsigned", 40);
    count(first, BOT, "2031-03-18", "unsigned", 400);
    count(first, BOT, "2031-03-19", "unsigned", 25);
    count(first, BOT, "2031-03-19", "m0", 40);
    count(first, BOT, "2031-03-19", "m1", 1);
    count(first, BOT, "2031-03-19", "oldpage", 2);
    count(first, TWO_DAYS, "2031-03-17", "unsigned", 20);
    count(first, TWO_DAYS, "2031-03-18", "unsigned", 20);
    count(first, TWO_DAYS, "2031-03-19", "unsigned", 19);
    count(first, ONE_BIG_DAY, "2031-03-18", "unsigned", 900);
    for (const day of ["2031-03-15", "2031-03-16", "2031-03-17", "2031-03-18"]) count(first, OLD_TAB, day, "oldpage", 300);
    for (const day of ["2031-03-16", "2031-03-17", "2031-03-18"]) count(first, ALREADY_BANNED, day, "unsigned", 50);
    for (const day of ["2031-03-16", "2031-03-17", "2031-03-18", "2031-03-19"]) {
      count(first, PHONE, day, "t", 300);
      count(first, PHONE, day, "n", 200);
    }
    for (const day of ["2031-03-17", "2031-03-18", "2031-03-19"]) count(first, SECOND, day, "unsigned", 30);
    const em = orm.em.fork();
    await writeMouseSums(em, first.take());
    await writeMouseSums(em, second.take());
    // Play hours (bits), even runs and script-agent requests.
    const hours = (n: number) => (1 << n) - 1;
    await sql(
      `INSERT INTO bym.play_day (day, userid, requests, actions, work, housekeeping, scripted, busy_ms, req_hours, act_hours, even_runs)
       VALUES ('2031-03-18', ?, 5000, 4000, 0, 0, 120, 0, ?, ?, 3), ('2031-03-19', ?, 900, 800, 0, 0, 0, 0, ?, ?, 0)`,
      [BOT, hours(20), hours(20), BOT, hours(4), hours(4)],
    );
  });

  afterAll(async () => {
    await clean();
    await orm?.close(true);
  });

  test("the no-note counts add up per day, apart from old tabs and the game's own no-press writes", async () => {
    const rows = await sql<{ day: string; unsigned: number; oldpage: number; nopress: number; taps: number }>(
      `SELECT to_char(day, 'YYYY-MM-DD') AS day, unsigned, oldpage, nopress, taps FROM bym.play_mouse WHERE userid = ? ORDER BY day`,
      [BOT],
    );
    expect(rows.map((r) => [r.day, r.unsigned, r.oldpage])).toEqual([
      ["2031-03-16", 30, 0],
      ["2031-03-17", 40, 0],
      ["2031-03-18", 400, 0],
      ["2031-03-19", 25, 2],
    ]);
    const phone = await sql<{ unsigned: number; nopress: number }>(`SELECT sum(unsigned)::int AS unsigned, sum(nopress)::int AS nopress FROM bym.play_mouse WHERE userid = ?`, [PHONE]);
    expect(phone[0]).toEqual({ unsigned: 0, nopress: 800 });
    // The daily report's list (one day).
    const day = await readNoNoteDay(orm.em.fork(), "2031-03-18", 100);
    expect(day.rows.map((r) => r.userid)).toEqual([ONE_BIG_DAY, BOT, ALREADY_BANNED, SECOND, TWO_DAYS]);
  });

  test("3+ days with 20+ lists a player; one big day, two days, an old tab, a phone and a banned player never", async () => {
    const found = await findCandidates(orm.em.fork(), NOW);
    expect(found).toEqual([
      { userid: BOT, days: 4, actions: 495 },
      { userid: SECOND, days: 3, actions: 90 },
    ]);
  });

  test("a game team account is never listed", async () => {
    const saved = process.env.ADMIN_USER_IDS;
    process.env.ADMIN_USER_IDS = String(SECOND);
    try {
      expect((await findCandidates(orm.em.fork(), NOW)).map((c) => c.userid)).toEqual([BOT]);
    } finally {
      process.env.ADMIN_USER_IDS = saved;
    }
  });

  test("the days fall out of the window", async () => {
    // 16 Mar leaves a 30-day window on 15 Apr: 3 days are left, still listed; on 17 Apr only 2.
    expect((await findCandidates(orm.em.fork(), Date.parse("2031-04-15T12:00:00Z"))).map((c) => c.userid)).toContain(BOT);
    expect((await findCandidates(orm.em.fork(), Date.parse("2031-04-17T12:00:00Z"))).map((c) => c.userid)).not.toContain(BOT);
  });

  test("every signal has its row, with the days that show it", async () => {
    const list = await banWaveList(orm.em.fork(), deps, NOW);
    const bot = list.find((c) => c.userid === BOT)!;
    expect(bot.username).toBe(`bwtest_${BOT}`);
    expect(bot.signals.map((s) => s.signal)).toEqual(["noNote", "robotBrowser", "evenTiming", "longDays", "stillMouse", "pictureChecks", "noTurnstile"]);
    const signal = (key: string) => bot.signals.find((s) => s.signal === key)!;
    expect(signal("noNote").days.map((d) => [d.day, d.value, d.hot])).toEqual([
      ["2031-03-19", "25", true],
      ["2031-03-18", "400", true],
      ["2031-03-17", "40", true],
      ["2031-03-16", "30", true],
    ]);
    expect(signal("noNote").summary).toContain("4 days");
    expect(signal("noNote").summary).toContain("2 from a page from before 11.5");
    expect(signal("robotBrowser").days).toEqual([{ day: "2031-03-18", value: "webdriver flag 1 time, 120 requests from a script agent", hot: true }]);
    expect(signal("evenTiming").days).toEqual([{ day: "2031-03-18", value: "3 even runs, picture check 1 time", hot: true }]);
    expect(signal("longDays").days.map((d) => [d.day, d.value, d.hot])).toEqual([
      ["2031-03-19", "4 h", false],
      ["2031-03-18", "20 h", true],
    ]);
    expect(signal("stillMouse").days).toEqual([{ day: "2031-03-19", value: "98% of 41", hot: true }]);
    const pictures = signal("pictureChecks").days;
    expect(pictures.find((d) => d.day === "2031-03-18")).toMatchObject({ value: "1 check, median 3 s, fastest 3 s", hot: true });
    expect(pictures.find((d) => d.day === "2031-03-19")?.value).toContain("2 wrong answers, failed 1 time");
    expect(signal("noTurnstile").days).toEqual([{ day: "2031-03-18", value: "20 h play, no result", hot: true }]);
    // Another player's log rows stay theirs.
    const second = list.find((c) => c.userid === SECOND)!;
    expect(second.signals.find((s) => s.signal === "robotBrowser")!.days).toEqual([]);
    expect(second.signals.find((s) => s.signal === "robotBrowser")!.summary).toContain("None in the days kept");
  });

  test("a wave bans only the ticked candidates, as suspended, and logs the evidence", async () => {
    effectsLog.length = 0;
    const outcome = await banWave(orm.em.fork(), deps, ADMIN, [BOT, TWO_DAYS], effects, NOW);
    expect(outcome.banned).toEqual([{ userid: BOT, username: `bwtest_${BOT}` }]);
    expect(outcome.skipped).toEqual([{ userid: TWO_DAYS, why: "notCandidate" }]);
    const [user] = await sql<{ banned: boolean; ban_until: unknown; ban_reason: string }>(
      `SELECT banned, ban_until, ban_reason FROM bym."user" WHERE userid = ?`,
      [BOT],
    );
    expect(user).toEqual({ banned: true, ban_until: null, ban_reason: BOT_BAN_REASON });
    // Signed out at once, and the chat told the suspension with no reason.
    expect(effectsLog).toEqual([`end ${BOT}`, `kick ${BOT} null ${SUSPENDED_TEXT} []`]);
    const [action] = await sql<{ action: string; admin_id: number }>(`SELECT action, admin_id FROM bym.moderation_action WHERE userid = ?`, [BOT]);
    expect(action).toEqual({ action: "ban", admin_id: ADMIN });
    // The yard is untouched: SECOND is still listed, BOT no longer.
    expect((await findCandidates(orm.em.fork(), NOW)).map((c) => c.userid)).toEqual([SECOND]);
    const bans = await readBanLog(orm.em.fork());
    const mine = bans.find((b) => b.userid === BOT)!;
    expect(mine).toMatchObject({ bannedBy: ADMIN, bannedNow: true, liftedAt: null });
    expect(mine.evidence.noNoteDays).toBe(4);
    expect(mine.evidence.signals.length).toBe(7);
  });

  test("a lift lets the player in again, and the days before it never list them again", async () => {
    const [ban] = (await readBanLog(orm.em.fork())).filter((b) => b.userid === BOT);
    expect(await liftBotBan(orm.em.fork(), ban!.id, ADMIN, effects, NOW + 1000)).toBe("done");
    const [user] = await sql<{ banned: boolean }>(`SELECT banned FROM bym."user" WHERE userid = ?`, [BOT]);
    expect(user!.banned).toBe(false);
    expect(await liftBotBan(orm.em.fork(), ban!.id, ADMIN, effects, NOW + 2000)).toBe("alreadyLifted");
    expect(await liftBotBan(orm.em.fork(), 2_000_000_000, ADMIN, effects, NOW)).toBe("notFound");
    const [lifted] = (await readBanLog(orm.em.fork())).filter((b) => b.userid === BOT);
    expect(lifted).toMatchObject({ bannedNow: false, liftedBy: ADMIN });
    expect((await findCandidates(orm.em.fork(), NOW)).map((c) => c.userid)).not.toContain(BOT);
  });

  test("days with enough no-note actions are kept for the window; other mouse rows 14 days", async () => {
    // The scan's clean-up as on 2 Apr (14 days after 19 Mar): only rows with 20+ no-note actions stay.
    await pruneSuspiciousPlay(orm.em.fork(), "2031-04-02", Date.parse("2031-04-02T00:05:00Z"));
    const left = await sql<{ userid: number; n: number }>(
      `SELECT userid, count(*)::int AS n FROM bym.play_mouse WHERE userid IN (${LIST}) AND day < '2031-03-19' GROUP BY userid ORDER BY userid`,
    );
    expect(left.find((r) => r.userid === PHONE)).toBeUndefined();
    expect(left.find((r) => r.userid === OLD_TAB)).toBeUndefined();
    expect(left.find((r) => r.userid === BOT)?.n).toBe(3);
    // And past the window, they go too.
    await pruneSuspiciousPlay(orm.em.fork(), "2031-04-20", Date.parse("2031-04-20T00:05:00Z"));
    const later = await sql(`SELECT 1 FROM bym.play_mouse WHERE userid IN (${LIST}) AND day < ?`, [new Date(Date.parse("2031-04-20") - BAN_WAVE.windowDays * DAY_MS)]);
    expect(later.length).toBe(0);
  });
});
