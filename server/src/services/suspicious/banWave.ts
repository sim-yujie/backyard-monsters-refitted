import type { EntityManager } from "@mikro-orm/postgresql";

import { isAdminUser } from "../../config/AdminConfig.js";
import { logger } from "../../utils/logger.js";
import { BOT_BAN_REASON, moderate, type ModerationEffects } from "../admin/moderation.js";
import { BOT_CHECK_LOG_MAX, type BotCheckLogRow } from "../user/botCheckLog.js";
import { MOUSE_CHECK } from "../watch/mouseCheck.js";
import { checkTimes, failedChecks } from "./checkTimes.js";

/**
 * The bot ban wave (patch 11.7; owner grilled 13 Dec 2026, decisions 1-7).
 *
 * 1. Silent record: a real action that reaches the server without the game
 *    page's note is counted per player and UTC day (`watch/noNote.ts`,
 *    `bym.play_mouse.unsigned`). Nothing is refused, no check is raised.
 * 2. Candidates ({@link findCandidates}): {@link BAN_WAVE}.minDays or more
 *    different days, in the last {@link BAN_WAVE}.windowDays, each with
 *    {@link BAN_WAVE}.minActions or more no-note real actions. One odd day
 *    never lists anyone. Not listed: a banned player, a game team account,
 *    and days up to a lifted wave ban (the owner cleared those).
 * 3. Every bot signal per candidate, one row each ({@link evidenceFor}), for
 *    the owner to judge.
 * 4-6. The owner ticks names and presses Ban wave (a confirm step on the
 *    dashboard); {@link banWave} bans exactly those, never anyone by itself.
 * 5. A ban: the account cannot sign in and reads "This account is
 *    suspended" with how to appeal on Discord (`admin/moderation.ts`
 *    {@link BOT_BAN_REASON}); the yard is left alone. Every ban is in the
 *    moderation log and in `bym.bot_ban` with the evidence as shown
 *    ({@link readBanLog}); {@link liftBotBan} undoes one.
 */

export const BAN_WAVE = {
  /** No-note real actions in a day for the day to count. */
  minActions: 20,
  /** Such days a player needs to be listed. */
  minDays: 3,
  /** The days looked back over (rows with {@link minActions}+ are kept this long, `scan.ts`). */
  windowDays: 30,
  /** Players one wave may ban, and the list's length. */
  maxPerWave: 200,
} as const;

/** Hours of real play in a day from which the day is a long one (owner 12 Dec, decision 5). */
export const LONG_DAY_HOURS = 12;
/** Hours of real play in a day from which no Turnstile result at all is worth showing (audit box 6). */
export const TURNSTILE_PLAY_HOURS = 2;
/** A picture check solved this fast (seconds from the check) is worth showing. */
export const FAST_SOLVE_SECS = 5;

const DAY_MS = 86_400_000;
const dayOf = (ms: number): string => new Date(ms).toISOString().slice(0, 10);

export type SignalKey = "noNote" | "robotBrowser" | "evenTiming" | "longDays" | "stillMouse" | "pictureChecks" | "noTurnstile";

/** One day of one signal: its words, and whether it looks like a bot. */
export interface EvidenceDay {
  readonly day: string;
  readonly value: string;
  readonly hot: boolean;
}

/** One signal's row: what it is, a line over the days kept, and the days. */
export interface EvidenceRow {
  readonly signal: SignalKey;
  readonly label: string;
  readonly summary: string;
  /** Newest first; only days the signal saw something. */
  readonly days: EvidenceDay[];
  /**
   * Set when some or all of the row's data could not be read (patch 11.8): what
   * is missing, for the reviewer. Missing data is unknown, never a mark
   * against the player.
   */
  readonly unavailable?: string;
}

export interface BanCandidate {
  readonly userid: number;
  readonly username: string;
  readonly level: number | null;
  /** When their main yard was made, ISO; null without one. */
  readonly madeAt: string | null;
  /** Days with {@link BAN_WAVE}.minActions+ no-note real actions in the window. */
  readonly noNoteDays: number;
  /** No-note real actions on those days. */
  readonly noNoteActions: number;
  readonly signals: EvidenceRow[];
}

/** What the evidence reads from outside Postgres. */
export interface BanWaveDeps {
  /** The bot-check log (`user/botCheckLog.ts`), newest first. */
  readonly botLog: () => Promise<BotCheckLogRow[]>;
  /** Each player's Turnstile results of any kind that day (`user/playTurnstile.ts`). */
  readonly turnstile: (day: string, userids: readonly number[]) => Promise<Map<number, number>>;
}

type Num = number | string | null;
const n = (value: Num | undefined): number => (value === null || value === undefined ? 0 : Number(value));
const dayText = (value: Date | string): string => (typeof value === "string" ? value.slice(0, 10) : value.toISOString().slice(0, 10));
const fmt = (value: number): string => Math.round(value).toLocaleString("en-US");
const plural = (count: number, word: string): string => `${fmt(count)} ${word}${count === 1 ? "" : "s"}`;
const idArray = (ids: readonly number[]): string => `{${ids.join(",")}}`;
/** Hours set in a 24-bit hour mask. */
const hoursIn = (mask: number): number => {
  let count = 0;
  for (let bits = mask >>> 0; bits; bits &= bits - 1) count++;
  return count;
};

/** The window's first day: {@link BAN_WAVE}.windowDays days up to and with today. */
export const windowStart = (nowMs: number): string => dayOf(nowMs - (BAN_WAVE.windowDays - 1) * DAY_MS);

// ---- Candidates ----------------------------------------------------------------------

/** The players to list, most no-note days first. Never a banned player or a game team account. */
export const findCandidates = async (
  em: EntityManager,
  nowMs: number = Date.now(),
): Promise<{ userid: number; days: number; actions: number }[]> => {
  const rows = await em.execute<{ userid: Num; days: Num; actions: Num }[]>(
    `SELECT pm.userid, count(*) AS days, sum(pm.unsigned) AS actions
       FROM bym.play_mouse pm
       JOIN bym."user" u ON u.userid = pm.userid
      WHERE pm.day >= ? AND pm.unsigned >= ? AND NOT u.banned
        AND pm.day > coalesce((SELECT max(b.lifted_at)::date FROM bym.bot_ban b WHERE b.userid = pm.userid), '-infinity'::date)
      GROUP BY pm.userid
     HAVING count(*) >= ?
      ORDER BY count(*) DESC, sum(pm.unsigned) DESC, pm.userid
      LIMIT ?`,
    [windowStart(nowMs), BAN_WAVE.minActions, BAN_WAVE.minDays, BAN_WAVE.maxPerWave + 50],
  );
  return rows
    .map((row) => ({ userid: n(row.userid), days: n(row.days), actions: n(row.actions) }))
    .filter((row) => !isAdminUser(row.userid))
    .slice(0, BAN_WAVE.maxPerWave);
};

// ---- Evidence --------------------------------------------------------------------------

interface MouseRow {
  day: string;
  userid: number;
  clicks: number;
  still: number;
  taps: number;
  unsigned: number;
  oldpage: number;
  nopress: number;
}

interface PlayRow {
  day: string;
  userid: number;
  requests: number;
  scripted: number;
  hours: number;
  evenRuns: number;
}

const byDayDesc = (a: EvidenceDay, b: EvidenceDay): number => (a.day < b.day ? 1 : a.day > b.day ? -1 : 0);

const row = (
  signal: SignalKey,
  label: string,
  days: EvidenceDay[],
  summary: (hot: number) => string,
  unavailable?: string,
): EvidenceRow => {
  const sorted = [...days].sort(byDayDesc);
  return { signal, label, summary: summary(sorted.filter((day) => day.hot).length), days: sorted, ...(unavailable ? { unavailable } : {}) };
};

/**
 * Every bot signal for each player, one row each (owner decision 3). Days
 * newest first; each source keeps its own days: no-note and mouse counts
 * {@link BAN_WAVE}.windowDays (14 for days under the line), play hours and
 * timing 14, the bot-check log 30 (5,000 rows), Turnstile 35.
 */
export const evidenceFor = async (
  em: EntityManager,
  deps: BanWaveDeps,
  picks: readonly { userid: number; days: number; actions: number }[],
  nowMs: number = Date.now(),
): Promise<BanCandidate[]> => {
  if (picks.length === 0) return [];
  const ids = picks.map((pick) => pick.userid);
  const from = windowStart(nowMs);
  const fromSec = Date.parse(`${from}T00:00:00Z`) / 1000;

  const facts = await em.execute<{ userid: Num; username: string; level: Num; createtime: Num }[]>(
    `SELECT u.userid, u.username, s.level, s.createtime
       FROM bym."user" u LEFT JOIN bym.save s ON s.basesaveid = u.save_basesaveid
      WHERE u.userid = ANY(?::int[])`,
    [idArray(ids)],
  );
  const mouse = (
    await em.execute<{ day: Date | string; userid: Num; clicks: Num; still: Num; taps: Num; unsigned: Num; oldpage: Num; nopress: Num }[]>(
      `SELECT day, userid, clicks, still, taps, unsigned, oldpage, nopress FROM bym.play_mouse
        WHERE userid = ANY(?::int[]) AND day >= ?`,
      [idArray(ids), from],
    )
  ).map(
    (r): MouseRow => ({
      day: dayText(r.day),
      userid: n(r.userid),
      clicks: n(r.clicks),
      still: n(r.still),
      taps: n(r.taps),
      unsigned: n(r.unsigned),
      oldpage: n(r.oldpage),
      nopress: n(r.nopress),
    }),
  );
  const play = (
    await em.execute<{ day: Date | string; userid: Num; requests: Num; scripted: Num; act_hours: Num; even_runs: Num }[]>(
      `SELECT day, userid, requests, scripted, act_hours, even_runs FROM bym.play_day
        WHERE userid = ANY(?::int[]) AND day >= ?`,
      [idArray(ids), from],
    )
  ).map(
    (r): PlayRow => ({
      day: dayText(r.day),
      userid: n(r.userid),
      requests: n(r.requests),
      scripted: n(r.scripted),
      hours: hoursIn(n(r.act_hours)),
      evenRuns: n(r.even_runs),
    }),
  );
  const wanted = new Set(ids);
  let log: BotCheckLogRow[] = [];
  /** False when the bot-check log could not be read: its signals are unknown, not clean. */
  let logRead = true;
  /** The log's first day when its row cap dropped rows inside the window; earlier days are unknown. */
  let logFrom: string | null = null;
  try {
    const all = await deps.botLog();
    log = all.filter((entry) => wanted.has(entry.userid) && entry.at >= fromSec);
    const oldest = all.reduce((min, entry) => Math.min(min, entry.at), Infinity);
    if (all.length >= BOT_CHECK_LOG_MAX && oldest > fromSec) logFrom = dayOf(oldest * 1000);
  } catch (err) {
    logRead = false;
    logger.warn(`Ban wave: bot-check log not read: ${err}`);
  }
  const logGap = !logRead
    ? "The bot-check log could not be read, so its part of this row is missing. Not counted against the player."
    : logFrom
      ? `The bot-check log keeps its newest ${fmt(BOT_CHECK_LOG_MAX)} rows: it covers ${logFrom} on; days before are unknown.`
      : undefined;

  // Turnstile: only the days a candidate played long enough for a missing result to mean something.
  const turnstileAsk = new Map<string, number[]>();
  for (const p of play) if (p.hours >= TURNSTILE_PLAY_HOURS) turnstileAsk.set(p.day, [...(turnstileAsk.get(p.day) ?? []), p.userid]);
  const turnstile = new Map<string, Map<number, number>>();
  /** Days whose Turnstile results could not be read: unknown, never "no result". */
  const turnstileMissed = new Set<string>();
  for (const [day, users] of turnstileAsk) {
    try {
      turnstile.set(day, await deps.turnstile(day, users));
    } catch (err) {
      turnstileMissed.add(day);
      logger.warn(`Ban wave: Turnstile day ${day} not read: ${err}`);
    }
  }

  // The picture checks, per day of the log.
  const logDays = [...new Set(log.map((entry) => dayOf(entry.at * 1000)))];
  const checksPer = new Map<string, Map<number, ReturnType<typeof checkTimes>[number]>>();
  const failedPer = new Map<string, Map<number, number>>();
  for (const day of logDays) {
    checksPer.set(day, new Map(checkTimes(log, day, 24).map((c) => [c.userid, c])));
    failedPer.set(day, new Map(failedChecks(log, day, 24).map((f) => [f.userid, f.at.length])));
  }

  const factsOf = new Map(facts.map((f) => [n(f.userid), f]));
  return picks.map((pick): BanCandidate => {
    const userid = pick.userid;
    const myMouse = mouse.filter((m) => m.userid === userid);
    const myPlay = play.filter((p) => p.userid === userid);
    const myLog = log.filter((entry) => entry.userid === userid);

    const oldPage = myMouse.reduce((sum, m) => sum + m.oldpage, 0);
    const noNote = row(
      "noNote",
      "No-note actions",
      myMouse.filter((m) => m.unsigned > 0).map((m) => ({ day: m.day, value: fmt(m.unsigned), hot: m.unsigned >= BAN_WAVE.minActions })),
      (hot) =>
        `${plural(hot, "day")} with ${BAN_WAVE.minActions}+ real actions that reached the server without the game's note` +
        (oldPage ? ` (and ${fmt(oldPage)} from a page from before 11.7, not counted)` : "") +
        ".",
    );

    const blocksPer = new Map<string, number>();
    for (const entry of myLog) {
      if (entry.event === "blocked" && entry.rule === "script-flag") blocksPer.set(dayOf(entry.at * 1000), (blocksPer.get(dayOf(entry.at * 1000)) ?? 0) + 1);
    }
    const robotDays = new Set([...blocksPer.keys(), ...myPlay.filter((p) => p.scripted > 0).map((p) => p.day)]);
    const robot = row(
      "robotBrowser",
      "Robot browser",
      [...robotDays].map((day) => {
        const blocks = blocksPer.get(day) ?? 0;
        const scripted = myPlay.find((p) => p.day === day)?.scripted ?? 0;
        const parts = [blocks ? `webdriver flag ${plural(blocks, "time")}` : "", scripted ? `${plural(scripted, "request")} from a script agent` : ""];
        return { day, value: parts.filter(Boolean).join(", "), hot: true };
      }),
      (hot) =>
        hot
          ? `${plural(hot, "day")} with the robot-browser (webdriver) flag or requests from a script agent.`
          : "None in the days kept (webdriver flag, script agents).",
      logGap,
    );

    const regularPer = new Map<string, number>();
    for (const entry of myLog) {
      if (entry.event === "trigger" && entry.rule === "regular") regularPer.set(dayOf(entry.at * 1000), (regularPer.get(dayOf(entry.at * 1000)) ?? 0) + 1);
    }
    const evenDays = new Set([...regularPer.keys(), ...myPlay.filter((p) => p.evenRuns > 0).map((p) => p.day)]);
    const even = row(
      "evenTiming",
      "Even timing",
      [...evenDays].map((day) => {
        const runs = myPlay.find((p) => p.day === day)?.evenRuns ?? 0;
        const checks = regularPer.get(day) ?? 0;
        const parts = [runs ? `${plural(runs, "even run")}` : "", checks ? `picture check ${plural(checks, "time")}` : ""];
        return { day, value: parts.filter(Boolean).join(", "), hot: true };
      }),
      (hot) =>
        hot
          ? `${plural(hot, "day")} with runs of actions at steady gaps, or a picture check for it.`
          : "None in the days kept (runs of actions at steady gaps).",
      logGap,
    );

    const long = row(
      "longDays",
      "Long days",
      myPlay.filter((p) => p.hours > 0).map((p) => ({ day: p.day, value: `${p.hours} h`, hot: p.hours >= LONG_DAY_HOURS })),
      (hot) => (hot ? `${plural(hot, "day")} with ${LONG_DAY_HOURS}+ hours of real play.` : `No day with ${LONG_DAY_HOURS}+ hours of real play.`),
    );

    const still = row(
      "stillMouse",
      "Still-mouse clicks",
      myMouse
        .filter((m) => m.clicks > 0)
        .map((m) => {
          const share = m.still / m.clicks;
          return {
            day: m.day,
            value: `${Math.round(share * 100)}% of ${fmt(m.clicks)}`,
            hot: m.clicks >= BAN_WAVE.minActions && share >= MOUSE_CHECK.stillShare,
          };
        }),
      (hot) =>
        hot
          ? `${plural(hot, "day")} with ${Math.round(MOUSE_CHECK.stillShare * 100)}%+ of PC clicks made with no mouse movement first.`
          : "PC clicks with no mouse movement first (a tap on a phone is never judged).",
    );

    const checkDays: EvidenceDay[] = [];
    for (const day of logDays) {
      const c = checksPer.get(day)?.get(userid);
      const failed = failedPer.get(day)?.get(userid) ?? 0;
      if (!c && !failed) continue;
      const parts = [
        c ? plural(c.raised, "check") : "",
        c && c.medianSecs !== null ? `median ${c.medianSecs} s` : "",
        c && c.fastestSecs !== null ? `fastest ${c.fastestSecs} s` : "",
        c?.wrong ? plural(c.wrong, "wrong answer") : "",
        failed ? `failed ${plural(failed, "time")}` : "",
      ];
      checkDays.push({
        day,
        value: parts.filter(Boolean).join(", "),
        hot: failed > 0 || (c?.medianSecs !== null && c?.medianSecs !== undefined && c.medianSecs <= FAST_SOLVE_SECS),
      });
    }
    const pictures = row(
      "pictureChecks",
      "Picture checks",
      checkDays,
      (hot) =>
        !logRead
          ? "Unavailable: the picture-check log could not be read."
          : checkDays.length === 0
            ? logFrom
              ? `No picture check since ${logFrom}.`
              : "No picture check in the days kept."
            : `${plural(checkDays.length, "day")} with checks; ${plural(hot, "day")} solved in ${FAST_SOLVE_SECS} s or less (median) or failed.`,
      logGap,
    );

    const turnstileAsked = myPlay.filter((p) => p.hours >= TURNSTILE_PLAY_HOURS);
    const turnstileUnread = turnstileAsked.filter((p) => turnstileMissed.has(p.day));
    const noTurnstile = row(
      "noTurnstile",
      "No Turnstile result",
      [
        ...turnstileAsked
          .filter((p) => turnstile.get(p.day)?.has(userid) === false)
          .map((p) => ({ day: p.day, value: `${p.hours} h play, no result`, hot: true })),
        ...turnstileUnread.map((p) => ({ day: p.day, value: `${p.hours} h play, unavailable`, hot: false })),
      ],
      (hot) =>
        turnstileUnread.length > 0 && turnstileUnread.length === turnstileAsked.length
          ? "Unavailable: the Turnstile results could not be read."
          : hot
            ? `${plural(hot, "day")} with ${TURNSTILE_PLAY_HOURS}+ hours of play and no Cloudflare check sent at all.`
            : turnstileUnread.length
              ? `Every day read with 2+ hours of play sent Cloudflare checks.`
              : "Every day with 2+ hours of play sent Cloudflare checks.",
      turnstileUnread.length
        ? `Turnstile results could not be read for ${plural(turnstileUnread.length, "day")}: those days are unknown. Not counted against the player.`
        : undefined,
    );

    const f = factsOf.get(userid);
    const created = n(f?.createtime);
    return {
      userid,
      username: f?.username ?? `#${userid}`,
      level: f?.level === null || f?.level === undefined ? null : n(f.level),
      madeAt: created > 0 ? new Date(created * 1000).toISOString() : null,
      noNoteDays: pick.days,
      noNoteActions: pick.actions,
      signals: [noNote, robot, even, long, still, pictures, noTurnstile],
    };
  });
};

/** The list the dashboard shows: candidates with their evidence. */
export const banWaveList = async (em: EntityManager, deps: BanWaveDeps, nowMs: number = Date.now()): Promise<BanCandidate[]> =>
  evidenceFor(em, deps, await findCandidates(em, nowMs), nowMs);

// ---- The wave ---------------------------------------------------------------------------

export type WaveSkip = "notCandidate" | "noPlayer" | "gameTeam" | "longerBan" | "notBanned" | "notMuted" | "failed";

export interface WaveOutcome {
  readonly waveAt: string;
  readonly banned: { userid: number; username: string }[];
  readonly skipped: { userid: number; why: WaveSkip }[];
}

/**
 * Reads `{ userids: number[], count }`: the ticked players and how many the
 * confirm step showed. A JSON body's array arrives as its JSON text
 * (`middleware/jsonBody.ts`), so both are read.
 */
export const parseWave = (raw: unknown): { ok: true; userids: number[] } | { ok: false; message: string } => {
  const body = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  let list: unknown = body.userids;
  if (typeof list === "string") {
    try {
      list = JSON.parse(list);
    } catch {
      list = null;
    }
  }
  if (!Array.isArray(list) || list.length === 0) return { ok: false, message: "Tick at least one player." };
  const userids = [...new Set(list)];
  if (!userids.every((id) => typeof id === "number" && Number.isSafeInteger(id) && id > 0)) return { ok: false, message: "Player ids are whole numbers." };
  if (userids.length > BAN_WAVE.maxPerWave) return { ok: false, message: `A wave bans at most ${BAN_WAVE.maxPerWave} players.` };
  if (Number(body.count) !== userids.length) return { ok: false, message: "The wave changed since you confirmed it. Look again." };
  return { ok: true, userids: userids as number[] };
};

/**
 * Bans the ticked players (owner decision 4: only those, only when pressed).
 * Each must still be a candidate now; anyone else is skipped. Each ban is
 * the dashboard's own (`moderate`, for good, {@link BOT_BAN_REASON}): signed
 * out at once, chat closed, sign-in refused as suspended, the yard left
 * alone; logged with the evidence as it stood.
 */
export const banWave = async (
  em: EntityManager,
  deps: BanWaveDeps,
  adminId: number,
  userids: readonly number[],
  effects: ModerationEffects,
  nowMs: number = Date.now(),
): Promise<WaveOutcome> => {
  const now = new Date(nowMs);
  const candidates = await findCandidates(em, nowMs);
  const listed = new Map(candidates.map((c) => [c.userid, c]));
  const picks = userids.map((id) => listed.get(id)).filter((c): c is NonNullable<typeof c> => c !== undefined);
  const evidence = new Map((await evidenceFor(em, deps, picks, nowMs)).map((c) => [c.userid, c]));
  const banned: WaveOutcome["banned"] = [];
  const skipped: WaveOutcome["skipped"] = [];
  for (const userid of userids) {
    const shown = evidence.get(userid);
    if (!shown) {
      skipped.push({ userid, why: "notCandidate" });
      continue;
    }
    try {
      const done = await moderate(em, userid, { kind: "ban", reason: BOT_BAN_REASON, length: null, chatReportId: null }, adminId, effects, now);
      if (done.outcome !== "done") {
        skipped.push({ userid, why: done.outcome });
        continue;
      }
      await em.execute(
        `INSERT INTO bym.bot_ban (userid, wave_at, banned_by, action_id, evidence, lifted_at, lifted_by)
         VALUES (?, ?, ?, ?, ?::jsonb, NULL, NULL)`,
        [userid, now, adminId, done.actionId, JSON.stringify(shown)],
      );
      banned.push({ userid, username: shown.username });
    } catch (err) {
      logger.error(`Ban wave: user ${userid} not banned: ${err}`);
      skipped.push({ userid, why: "failed" });
    }
  }
  logger.info(`Ban wave by ${adminId}: ${banned.length} banned, ${skipped.length} skipped`);
  return { waveAt: now.toISOString(), banned, skipped };
};

export type LiftOutcome = "done" | "notFound" | "alreadyLifted";

/** Lifts one wave ban (the ban log's Lift): the account can sign in again; the row keeps who lifted it and when. */
export const liftBotBan = async (
  em: EntityManager,
  id: number,
  adminId: number,
  effects: ModerationEffects,
  nowMs: number = Date.now(),
): Promise<LiftOutcome> => {
  const [ban] = await em.execute<{ userid: Num; lifted_at: Date | string | null }[]>(
    `SELECT userid, lifted_at FROM bym.bot_ban WHERE id = ?`,
    [id],
  );
  if (!ban) return "notFound";
  if (ban.lifted_at) return "alreadyLifted";
  const userid = n(ban.userid);
  // Lifted elsewhere already (`notBanned`) is fine: the row only records it.
  await moderate(em, userid, { kind: "unban", reason: "Ban wave ban lifted", length: null, chatReportId: null }, adminId, effects, new Date(nowMs));
  await em.execute(`UPDATE bym.bot_ban SET lifted_at = ?, lifted_by = ? WHERE id = ? AND lifted_at IS NULL`, [new Date(nowMs), adminId, id]);
  return "done";
};

export interface BanLogRow {
  readonly id: number;
  readonly userid: number;
  readonly username: string;
  readonly waveAt: string;
  readonly bannedBy: number;
  readonly bannedByName: string | null;
  readonly liftedAt: string | null;
  readonly liftedBy: number | null;
  readonly liftedByName: string | null;
  /** Whether the account is banned now (a lift elsewhere shows here too). */
  readonly bannedNow: boolean;
  /** The evidence as the owner saw it when pressing Ban wave. */
  readonly evidence: BanCandidate;
}

/** The ban log, newest wave first. */
export const readBanLog = async (em: EntityManager, limit = 300): Promise<BanLogRow[]> => {
  const rows = await em.execute<
    {
      id: Num;
      userid: Num;
      username: string | null;
      wave_at: Date | string;
      banned_by: Num;
      by_name: string | null;
      lifted_at: Date | string | null;
      lifted_by: Num;
      lifted_name: string | null;
      banned: boolean | null;
      evidence: BanCandidate | string;
    }[]
  >(
    `SELECT b.id, b.userid, u.username, b.wave_at, b.banned_by, a.username AS by_name,
            b.lifted_at, b.lifted_by, l.username AS lifted_name, u.banned, b.evidence
       FROM bym.bot_ban b
       LEFT JOIN bym."user" u ON u.userid = b.userid
       LEFT JOIN bym."user" a ON a.userid = b.banned_by
       LEFT JOIN bym."user" l ON l.userid = b.lifted_by
      ORDER BY b.wave_at DESC, b.id DESC
      LIMIT ?`,
    [limit],
  );
  const iso = (value: Date | string | null): string | null => (value ? new Date(value).toISOString() : null);
  return rows.map((r) => ({
    id: n(r.id),
    userid: n(r.userid),
    username: r.username ?? `#${n(r.userid)}`,
    waveAt: iso(r.wave_at)!,
    bannedBy: n(r.banned_by),
    bannedByName: r.by_name,
    liftedAt: iso(r.lifted_at),
    liftedBy: r.lifted_by === null ? null : n(r.lifted_by),
    liftedByName: r.lifted_name,
    bannedNow: Boolean(r.banned),
    evidence: typeof r.evidence === "string" ? (JSON.parse(r.evidence) as BanCandidate) : r.evidence,
  }));
};
