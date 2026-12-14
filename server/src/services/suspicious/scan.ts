import type { EntityManager } from "@mikro-orm/postgresql";

import { BOARD_SQL, OUTPOSTS_SQL, rankRows } from "../leaderboard/empireBoard.js";
import { tallyOutposts } from "../maproom/v2/outpostPoints.js";
import type { BotCheckLogRow } from "../user/botCheckLog.js";
import { checkTimes, failedChecks, scriptFlagBlocks, type ScanCheckTimes, type ScanFailed } from "./checkTimes.js";
import { turnstileDay, type ScanTurnstile } from "./turnstileDay.js";
import { refusedDropFlags, type RefusedDropsDay } from "./refusedDrops.js";
import type { PlayTurnstileCounts } from "../user/playTurnstile.js";
import { devicesOf, devicesWhy, mostDevices, type ScanDevices } from "./devices.js";
import { logger } from "../../utils/logger.js";
import {
  HEAVY_TOP,
  HOURS_IN_DAY,
  LONG_ACTION_HOURS,
  LOOP_REQUESTS,
  NEW_ACCOUNT_DAYS,
  NO_HOUSEKEEPING_WORK,
  SCRIPTED_MIN_REQUESTS,
  STORM_PEAK_HOUR,
  STORM_UNAUTH,
  TAB_OPEN_REQUEST_HOURS,
  bigClimbs,
  biggestGains,
  deviceWord,
  evenTimingFlags,
  heaviestAccounts,
  helpGroups,
  isFeedingGroup,
  lockstepPairs,
  longHoursFlags,
  newInTop,
  noHousekeepingFlags,
  scriptedAgentFlags,
  sharedGroups,
  signedOutLoops,
  type AccountFlag,
  type BoardPoint,
  type EmpireMove,
  type EvenRun,
  type HelpEdge,
  type LinkRow,
  type PlayDay,
  type SignedOutDay,
} from "./detectors.js";
import { ALL_CLIENTS, dayOf } from "./recorder.js";
import { mouseWhy, noNoteWhy, readMouseDay, readNoNoteDay } from "../watch/mouseCounts.js";
import { BAN_WAVE } from "./banWave.js";
import { prunePlayerWatches } from "../watch/watchStore.js";
import { pruneCheckReplays, robotLikeReplays } from "../user/checkReplayStore.js";
import { robotCursorFlags, type ScanRobotCursor } from "./robotCursor.js";

/**
 * The Suspicious play scan (sus-tab, owner 1 Dec 2026): reads one UTC day's
 * counters (`play_day`, `play_link`, `play_signedout`), the friend helps,
 * the empire snapshots and the in-game check's log, runs the checks
 * (`detectors.ts`) and stores the result as one row of `suspicious_scan`.
 *
 * - Daily, just after 00:00 UTC (08:00 in Singapore): yesterday, a full day,
 *   after the end-of-day empire snapshot. One server runs it: the day is
 *   claimed in `bym.job_run` first ({@link startSuspiciousScan}).
 * - Scan now (the tab's button): today so far, a part day, compared with
 *   the board as it is now. It never takes a snapshot and never claims the
 *   day, so it leaves the midnight scan alone.
 *
 * Report only: nothing here bans, mutes or checks a player. Networks and
 * devices get short labels ("Network N3", "Device D2") for this scan alone;
 * the hashes never leave the server.
 */

export const SCAN_JOB = "suspicious-scan";
/** How long each table keeps its rows, in days. */
export const KEEP_DAYS = { playDay: 14, playLink: 7, signedOut: 7, empire: 15, scans: 30 } as const;
/** The snapshot keeps every player seen in this many days, and the top {@link SNAPSHOT_TOP} whatever. */
export const SNAPSHOT_SEEN_DAYS = 8;
export const SNAPSHOT_TOP = 1_000;
/** Friend helps are looked at over this many days, ending with the scanned day. */
export const HELP_WINDOW_DAYS = 7;
/** The daily scan waits this long after midnight, so every server's last counts of the day are in. */
export const DAILY_AFTER_MS = 2 * 60_000;
/** How often the daily check runs. */
export const DAILY_CHECK_MS = 5 * 60_000;
/** A list keeps this many rows in a stored scan ... */
export const LIST_CAP = 100;
/** ... and a group this many members (its size stays in its words). */
export const GROUP_CAP = 50;

const DAY_MS = 86_400_000;

// ---- What a scan stores --------------------------------------------------------

export interface ScanPlayer {
  readonly userid: number;
  readonly username: string;
  readonly banned: boolean;
  readonly level: number | null;
  /** When their main yard was made, ISO; null without one. */
  readonly madeAt: string | null;
}

export interface ScanFlag {
  readonly userid: number;
  readonly check: string;
  readonly why: string;
  readonly flagged?: boolean;
}

/** One player's PC clicks in the mouse section (record-only, owner 12 Dec 2026; `watch/mouseCounts.ts`). */
export interface ScanMouse extends ScanFlag {
  readonly clicks: number;
  /** Clicks with no mouse movement just before. */
  readonly still: number;
  /** Touch taps (never judged). */
  readonly taps: number;
}

export interface ScanGroup {
  /** "Device D2", "Network N3", "Help group H1". */
  readonly label: string;
  readonly kind: "device" | "network" | "help";
  /** For a device: phone, tablet, PC... */
  readonly device: string | null;
  readonly userids: number[];
  /** Accounts in the group; more than `userids` holds when the group was cut to {@link GROUP_CAP}. */
  readonly size?: number;
  readonly why: string;
}

export interface ScanPair {
  readonly a: number;
  readonly b: number;
  readonly label: string;
  readonly why: string;
}

export interface ScanLoop {
  readonly label: string;
  readonly device: string;
  readonly kind: "loop" | "storm";
  readonly why: string;
  /** Accounts that signed in on the same device that day (the likely owner of the tab). */
  readonly signedInAs: number[];
}

export interface ScanResult {
  readonly version: 1;
  readonly day: string;
  readonly partial: boolean;
  /** Hours of the day the counters cover: 24, or the hours so far. */
  readonly coveredHours: number;
  readonly totals: {
    readonly accounts: number;
    readonly requests: number;
    readonly actions: number;
    readonly signedOutRequests: number;
    readonly signedOutUnauth: number;
  };
  readonly players: Record<string, ScanPlayer>;
  readonly scripts: {
    readonly even: ScanFlag[];
    readonly noHousekeeping: ScanFlag[];
    readonly agents: ScanFlag[];
    readonly botChecks: ScanFlag[];
  };
  readonly hours: { readonly long: ScanFlag[]; readonly tabOpen: ScanFlag[] };
  readonly shared: { readonly groups: ScanGroup[]; readonly lockstep: ScanPair[]; readonly help: ScanGroup[] };
  readonly empire: {
    /** The snapshot days compared with; null when there is none yet (the first days). */
    readonly dayBase: string | null;
    readonly weekBase: string | null;
    readonly now: "snapshot" | "live";
    readonly dayGains: ScanFlag[];
    readonly weekGains: ScanFlag[];
    readonly climbs: ScanFlag[];
    readonly newInTop: ScanFlag[];
  };
  readonly load: { readonly loops: ScanLoop[]; readonly heaviest: ScanFlag[] };
  /**
   * The picture checks raised in the day with their solve times, and the
   * script-flag blocks (`checkTimes.ts`). Absent from scans before 12 Dec 2026.
   */
  readonly checks?: {
    readonly times: ScanCheckTimes[];
    readonly blocks: ScanFlag[];
    readonly failed?: ScanFailed[];
    /** Players whose picture check answers had a robot-like cursor (beta 12, `robotCursor.ts`); absent before. */
    readonly robotCursor?: ScanRobotCursor[];
  };
  /**
   * The invisible Turnstile check's day (record only, `turnstileDay.ts`).
   * Absent from scans before 12 Dec 2026 part 2.
   */
  readonly turnstile?: ScanTurnstile;
  /**
   * Devices and networks each named account signed in from that day, and the
   * accounts with the most (`devices.ts`). Absent from scans before 12 Dec 2026.
   */
  readonly devices?: { readonly perAccount: Record<string, ScanDevices>; readonly most: ScanFlag[] };
  /** PC clicks with and without mouse movement first, the stillest first; absent in scans before it. */
  readonly mouse?: ScanMouse[];
  /**
   * Drops on buildings the server refused (patch 11.4, `refusedDrops.ts`),
   * most first; absent in scans before it.
   */
  readonly drops?: ScanFlag[];
  /** Players with 20+ real actions that reached the server without the game's note (patch 11.7, `banWave.ts`); absent before. */
  readonly noNote?: ScanFlag[];
  /** For a list cut to {@link LIST_CAP} rows, how many it had ("hours.tabOpen": 2345). */
  readonly listTotals: Record<string, number>;
  /** Plain notes on what this scan could not see. */
  readonly notes: string[];
}

export interface ScanRow {
  readonly id: number;
  readonly day: string;
  readonly partial: boolean;
  readonly kind: "daily" | "manual";
  readonly ranAt: string;
  readonly byUser: number | null;
  readonly tookMs: number;
}

// ---- Reading -----------------------------------------------------------------------

type Num = number | string | null;
const n = (value: Num | undefined): number => (value === null || value === undefined ? 0 : Number(value));
const dayText = (value: Date | string): string => (typeof value === "string" ? value.slice(0, 10) : value.toISOString().slice(0, 10));
const addDays = (day: string, days: number): string => dayOf(Date.parse(`${day}T00:00:00Z`) + days * DAY_MS);

interface PlayDayRow {
  userid: Num;
  requests: Num;
  actions: Num;
  work: Num;
  housekeeping: Num;
  scripted: Num;
  busy_ms: Num;
  req_hours: Num;
  act_hours: Num;
  even_runs: Num;
  even_best: EvenRun | string | null;
}

const toPlayDay = (row: PlayDayRow): PlayDay => ({
  userid: n(row.userid),
  requests: n(row.requests),
  actions: n(row.actions),
  work: n(row.work),
  housekeeping: n(row.housekeeping),
  scripted: n(row.scripted),
  busyMs: n(row.busy_ms),
  reqHours: n(row.req_hours),
  actHours: n(row.act_hours),
  evenRuns: n(row.even_runs),
  evenBest: typeof row.even_best === "string" ? (JSON.parse(row.even_best) as EvenRun) : row.even_best,
});

/** The board as it is now: every ranked player (`empireBoard.ts`'s own query and order). */
export const liveBoard = async (em: EntityManager): Promise<BoardPoint[]> => {
  const conn = em.getConnection();
  const players = await conn.execute<Parameters<typeof rankRows>[0][number][]>(BOARD_SQL);
  const outposts = tallyOutposts(await conn.execute<Parameters<typeof tallyOutposts>[0][number][]>(OUTPOSTS_SQL));
  return rankRows(players, outposts).map((row) => ({
    userid: row.userId,
    points: row.empirePoints,
    rank: row.rank,
    outposts: row.outposts,
  }));
};

/** A snapshot day's board, or null when that day has none. */
const snapshotBoard = async (em: EntityManager, day: string): Promise<BoardPoint[] | null> => {
  const rows = await em.execute<{ userid: Num; points: Num; rank: Num; outposts: Num }[]>(
    `SELECT userid, points, rank, outposts FROM bym.empire_snapshot WHERE day = ?`,
    [day],
  );
  if (rows.length === 0) return null;
  return rows.map((row) => ({ userid: n(row.userid), points: n(row.points), rank: n(row.rank), outposts: n(row.outposts) }));
};

/** The newest snapshot day from `from` back to `to`, or null. */
const snapshotDayBetween = async (em: EntityManager, from: string, to: string): Promise<string | null> => {
  const [row] = await em.execute<{ day: Date | string | null }[]>(
    `SELECT max(day) AS day FROM bym.empire_snapshot WHERE day <= ? AND day >= ?`,
    [from, to],
  );
  return row?.day ? dayText(row.day) : null;
};

/**
 * Stores the board as the end of `day`: every player seen in the last
 * {@link SNAPSHOT_SEEN_DAYS} days, and the top {@link SNAPSHOT_TOP} whatever.
 * Taking it again replaces that day's rows.
 */
export const takeEmpireSnapshot = async (em: EntityManager, day: string, nowMs = Date.now()): Promise<number> => {
  const board = await liveBoard(em);
  const seen = new Set(
    (
      await em.execute<{ userid: Num }[]>(`SELECT userid FROM bym."user" WHERE last_seen_at >= ?`, [
        new Date(nowMs - SNAPSHOT_SEEN_DAYS * DAY_MS),
      ])
    ).map((row) => n(row.userid)),
  );
  const keep = board.filter((row) => row.rank <= SNAPSHOT_TOP || seen.has(row.userid));
  await em.execute(`DELETE FROM bym.empire_snapshot WHERE day = ?`, [day]);
  for (let i = 0; i < keep.length; i += 2_000) {
    await em.execute(
      `INSERT INTO bym.empire_snapshot (day, userid, points, rank, outposts)
       SELECT ?::date, v.userid, v.points, v.rank, v.outposts
         FROM jsonb_to_recordset(?::jsonb) AS v(userid int, points bigint, rank int, outposts int)
         JOIN bym."user" u ON u.userid = v.userid
       ON CONFLICT (day, userid) DO NOTHING`,
      [day, JSON.stringify(keep.slice(i, i + 2_000))],
    );
  }
  return keep.length;
};

// ---- The scan ------------------------------------------------------------------------

export interface ScanOptions {
  readonly day: string;
  readonly partial: boolean;
  /** Hours the day's counters cover; 24 for a full day. */
  readonly coveredHours: number;
  readonly nowMs?: number;
  /** The in-game check's log rows (Redis); the stored log by default. */
  readonly botCheckLog?: () => Promise<BotCheckLogRow[]>;
  /** The invisible Turnstile check's counts for the day (Redis); the stored ones by default. */
  readonly turnstileCounts?: (day: string) => Promise<Record<string, PlayTurnstileCounts>>;
  /** Drops on buildings the server refused that day (Redis, patch 11.4); the stored ones by default. */
  readonly refusedDrops?: (day: string) => Promise<Record<string, RefusedDropsDay>>;
}

const labeller = (prefix: string) => {
  const labels = new Map<string, string>();
  return (key: string): string => {
    let label = labels.get(key);
    if (!label) {
      label = `${prefix}${labels.size + 1}`;
      labels.set(key, label);
    }
    return label;
  };
};

const fmt = (value: number): string => Math.round(value).toLocaleString("en-US");
const points = (value: number): string =>
  Math.abs(value) >= 1e9 ? `${(value / 1e9).toFixed(2)} B` : Math.abs(value) >= 1e6 ? `${(value / 1e6).toFixed(1)} M` : fmt(value);

const flag = (f: AccountFlag & { flagged?: boolean }): ScanFlag => ({
  userid: f.userid,
  check: f.check,
  why: f.why,
  ...(f.flagged !== undefined && { flagged: f.flagged }),
});

const moveWhy = (move: EmpireMove, span: string): string => {
  const rank =
    move.rankBefore === null
      ? `now rank ${move.rank} (new on the board)`
      : move.rankBefore === move.rank
        ? `rank ${move.rank} (same)`
        : `rank ${move.rankBefore} → ${move.rank}`;
  const outposts =
    move.outpostsBefore === null || move.outpostsBefore === move.outposts
      ? `${move.outposts} outposts`
      : `outposts ${move.outpostsBefore} → ${move.outposts}`;
  return `+${points(move.gain)} empire points ${span} (now ${points(move.points)}), ${rank}, ${outposts}`;
};

/** Sums the in-game check's log for the day, per player. */
const botCheckFlags = (rows: readonly BotCheckLogRow[], day: string, coveredHours: number): ScanFlag[] => {
  const start = Date.parse(`${day}T00:00:00Z`) / 1000;
  const end = start + coveredHours * 3600;
  const per = new Map<number, { trigger: number; solved: number; wrong: number; rules: Map<string, number> }>();
  for (const row of rows) {
    if (row.at < start || row.at >= end) continue;
    const p = per.get(row.userid) ?? { trigger: 0, solved: 0, wrong: 0, rules: new Map<string, number>() };
    if (row.event === "trigger") {
      p.trigger++;
      const rule = row.rule ?? "-";
      p.rules.set(rule, (p.rules.get(rule) ?? 0) + 1);
    } else if (row.event === "solved") p.solved++;
    else if (row.event === "wrong") p.wrong++;
    per.set(row.userid, p);
  }
  const RULE_WORDS: Record<string, string> = {
    regular: "even timing",
    repeat: "one action 200 times an hour",
    stay: "Stay protected only",
    admin: "sent from the dashboard",
    longday: "12+ hours of play in a day",
    mouse: "clicks with no mouse movement",
    dev: "dev test",
  };
  return [...per]
    .filter(([, p]) => p.trigger > 0 || p.wrong > 0)
    .sort((a, b) => b[1].trigger - a[1].trigger || b[1].wrong - a[1].wrong)
    .map(([userid, p]) => ({
      userid,
      check: "botcheck",
      why:
        `${p.trigger} in-game check${p.trigger === 1 ? "" : "s"} raised (` +
        [...p.rules].map(([rule, k]) => `${RULE_WORDS[rule] ?? rule}${k > 1 ? ` x${k}` : ""}`).join(", ") +
        `), ${p.solved} solved, ${p.wrong} wrong answer${p.wrong === 1 ? "" : "s"}`,
    }));
};

/** Runs the checks over one day's counters and returns the result (stored by {@link storeScan}). */
export const scanDay = async (em: EntityManager, options: ScanOptions): Promise<ScanResult> => {
  const { day, partial, coveredHours } = options;
  const notes: string[] = [];
  const longFloor = Math.min(
    Math.ceil((LONG_ACTION_HOURS / HOURS_IN_DAY) * coveredHours),
    Math.ceil((TAB_OPEN_REQUEST_HOURS / HOURS_IN_DAY) * coveredHours),
  );

  // Section 1, 2, 5: the day's accounts, only the rows some check could flag.
  const [totalsRow] = await em.execute<{ accounts: Num; requests: Num; actions: Num }[]>(
    `SELECT count(*) AS accounts, coalesce(sum(requests), 0) AS requests, coalesce(sum(actions), 0) AS actions
       FROM bym.play_day WHERE day = ?`,
    [day],
  );
  const candidates = (
    await em.execute<PlayDayRow[]>(
      `SELECT * FROM bym.play_day
        WHERE day = ?
          AND (even_best IS NOT NULL OR work > ? OR scripted >= ?
               OR bit_count(act_hours::bit(24)) >= ? OR bit_count(req_hours::bit(24)) >= ?)`,
      [day, NO_HOUSEKEEPING_WORK, SCRIPTED_MIN_REQUESTS, longFloor, longFloor],
    )
  ).map(toPlayDay);
  const heavyRows = (
    await em.execute<PlayDayRow[]>(`SELECT * FROM bym.play_day WHERE day = ? ORDER BY requests DESC, userid LIMIT ?`, [
      day,
      HEAVY_TOP,
    ])
  ).map(toPlayDay);

  // Section 3: sign-ins on networks with two or more accounts.
  const links: LinkRow[] = (
    await em.execute<{ userid: Num; net: string; dev: string; device: string; logins: Num; login_secs: number[] | string }[]>(
      // One pass (min and max account per network differ = two or more accounts), so a planner
      // working from stale row counts after a busy day can never turn it into a nested loop.
      `SELECT userid, net, dev, device, logins, login_secs FROM (
         SELECT l.userid, l.net, l.dev, l.device, l.logins, l.login_secs,
                min(l.userid) OVER (PARTITION BY l.net) AS lo, max(l.userid) OVER (PARTITION BY l.net) AS hi
           FROM bym.play_link l WHERE l.day = ?
       ) x WHERE lo <> hi`,
      [day],
    )
  ).map((row) => ({
    userid: n(row.userid),
    net: row.net,
    dev: row.dev,
    device: row.device,
    logins: n(row.logins),
    loginSecs: (typeof row.login_secs === "string"
      ? row.login_secs.replace(/[{}]/g, "").split(",").filter(Boolean).map(Number)
      : row.login_secs
    ).sort((a, b) => a - b),
  }));

  // Section 3: friend helps over the window, only the helpers any strong link could pull into a group.
  const helpEnd = new Date(Date.parse(`${day}T00:00:00Z`) + (partial ? coveredHours * 3_600_000 : DAY_MS));
  const helpStart = new Date(Date.parse(`${day}T00:00:00Z`) - (HELP_WINDOW_DAYS - 1) * DAY_MS);
  const helpEdges: HelpEdge[] = (
    await em.execute<{ h: Num; o: Num; helps: Num }[]>(
      `WITH e AS (
         SELECT helper_userid AS h, owner_userid AS o, count(*) AS helps
           FROM bym.friend_help WHERE created_at >= ? AND created_at < ? GROUP BY 1, 2
       ), t AS (SELECT h, sum(helps) AS total FROM e GROUP BY h),
       strong AS (SELECT e.h, e.o FROM e JOIN t USING (h) WHERE e.helps >= 2 AND e.helps >= 0.25 * t.total)
       SELECT e.h, e.o, e.helps FROM e WHERE e.h IN (SELECT h FROM strong UNION SELECT o FROM strong)`,
      [helpStart, helpEnd],
    )
  ).map((row) => ({ helper: n(row.h), owner: n(row.o), helps: n(row.helps) }));

  // Section 5: signed-out clients past the loop or storm lines, and the day's totals.
  const signedOutRows = await em.execute<
    { client: string; net: string; device: string; requests: Num; unauth: Num; hours: Num; peak_hour: Num; top_path: string }[]
  >(
    `SELECT client, net, device, requests, unauth, hours, peak_hour, top_path FROM bym.play_signedout
      WHERE day = ? AND (client = ? OR requests >= ? OR unauth >= ? OR peak_hour >= ?)`,
    [day, ALL_CLIENTS, LOOP_REQUESTS, STORM_UNAUTH, STORM_PEAK_HOUR],
  );
  const signedOut: SignedOutDay[] = signedOutRows.map((row) => ({
    client: row.client,
    net: row.net,
    device: row.device,
    requests: n(row.requests),
    unauth: n(row.unauth),
    hours: n(row.hours),
    peakHour: n(row.peak_hour),
    topPath: row.top_path,
  }));
  const all = signedOut.find((c) => c.client === ALL_CLIENTS);
  const signedInRequests = n(totalsRow?.requests);
  const allRequests = signedInRequests + (all?.requests ?? 0);

  // Section 4: the board now against the snapshots.
  const nowBoard = partial ? await liveBoard(em) : await snapshotBoard(em, day);
  const dayBase = await snapshotDayBetween(em, addDays(day, -1), addDays(day, -1));
  const weekBase = await snapshotDayBetween(em, addDays(day, -7), addDays(day, -9));
  const dayBefore = dayBase ? await snapshotBoard(em, dayBase) : null;
  const weekBefore = weekBase ? await snapshotBoard(em, weekBase) : null;
  if (!nowBoard) notes.push(`No empire snapshot for ${day}, so section 4 is empty.`);
  if (nowBoard && !dayBefore) notes.push("No snapshot from the day before yet: daily gains start the day after the first snapshot.");
  if (nowBoard && !weekBefore) notes.push("No snapshot from a week before yet: weekly gains start a week after the first snapshot.");

  // Board players missing from a baseline count from 0 only when their account is newer than it.
  const madeOnBoard = new Map<number, number>();
  if (nowBoard && (dayBefore || weekBefore)) {
    const known = new Set([...(dayBefore ?? []), ...(weekBefore ?? [])].map((row) => row.userid));
    const missing = nowBoard.filter((row) => !known.has(row.userid)).map((row) => row.userid);
    for (let i = 0; i < missing.length; i += 5_000) {
      const rows = await em.execute<{ userid: Num; createtime: Num }[]>(
        `SELECT u.userid, s.createtime FROM bym."user" u JOIN bym.save s ON s.basesaveid = u.save_basesaveid
          WHERE u.userid = ANY(?::int[])`,
        [`{${missing.slice(i, i + 5_000).join(",")}}`],
      );
      for (const row of rows) madeOnBoard.set(n(row.userid), n(row.createtime) * 1000);
    }
  }
  const newSince = (base: string | null) => (userid: number) =>
    base !== null && (madeOnBoard.get(userid) ?? 0) >= Date.parse(`${base}T00:00:00Z`) + DAY_MS;

  // Players named anywhere, for names, bans and account age.
  const boardIds = new Set<number>();
  const dayGains = nowBoard && dayBefore ? biggestGains(nowBoard, dayBefore, newSince(dayBase)) : [];
  const weekGains = nowBoard && weekBefore ? biggestGains(nowBoard, weekBefore, newSince(weekBase)) : [];
  const climbs = nowBoard
    ? [
        ...(dayBefore ? bigClimbs(nowBoard, dayBefore).map((move) => ({ move, since: partial ? "since yesterday" : "in the day" })) : []),
        ...(weekBefore ? bigClimbs(nowBoard, weekBefore).map((move) => ({ move, since: `since ${weekBase}` })) : []),
      ]
    : [];
  for (const move of [...dayGains, ...weekGains, ...climbs.map((c) => c.move)]) boardIds.add(move.userid);
  const top100 = (nowBoard ?? []).filter((row) => row.rank <= 100);
  for (const row of top100) boardIds.add(row.userid);

  const groups = sharedGroups(links);
  const pairs = lockstepPairs(links);
  const helps = helpGroups(helpEdges);
  const loops = signedOutLoops(
    signedOut.filter((c) => c.client !== ALL_CLIENTS),
    allRequests,
  );
  const loopOwners = new Map<string, number[]>();
  if (loops.length) {
    const rows = await em.execute<{ dev: string; userid: Num }[]>(
      `SELECT DISTINCT dev, userid FROM bym.play_link WHERE day = ? AND dev = ANY(?::text[])`,
      [day, `{${loops.map((l) => l.client).join(",")}}`],
    );
    for (const row of rows) loopOwners.set(row.dev, [...(loopOwners.get(row.dev) ?? []), n(row.userid)]);
  }

  const ids = new Set<number>([
    ...candidates.map((d) => d.userid),
    ...heavyRows.map((d) => d.userid),
    ...links.map((l) => l.userid),
    ...helpEdges.flatMap((e) => [e.helper, e.owner]),
    ...boardIds,
    ...[...loopOwners.values()].flat(),
  ]);
  // Loaded when needed: the log module reaches the server's Redis client, which a script importing this file must not start.
  const readLog = options.botCheckLog ?? (async () => (await import("../user/botCheckLog.js")).readBotCheckLog(5_000));
  const log = await readLog().catch((err) => {
    notes.push("The in-game check's log could not be read.");
    logger.warn(`Suspicious play scan: bot check log not read: ${err}`);
    return [] as BotCheckLogRow[];
  });
  const botChecks = botCheckFlags(log, day, coveredHours);
  for (const row of botChecks) ids.add(row.userid);
  const times = checkTimes(log, day, coveredHours);
  const blocks: ScanFlag[] = scriptFlagBlocks(log, day, coveredHours);
  const failed = failedChecks(log, day, coveredHours);
  for (const row of [...times, ...blocks, ...failed]) ids.add(row.userid);
  // The invisible Turnstile check (record only): the day's counts per player.
  const readTurnstile =
    options.turnstileCounts ?? (async (d: string) => (await import("../user/playTurnstile.js")).readPlayTurnstileDay(d));
  const turnstileCounts = await readTurnstile(day).catch((err) => {
    notes.push("The Turnstile check's counts could not be read.");
    logger.warn(`Suspicious play scan: Turnstile counts not read: ${err}`);
    return {} as Record<string, PlayTurnstileCounts>;
  });
  for (const row of turnstileDay(turnstileCounts, new Set(), LIST_CAP).result.trouble) ids.add(row.userid);
  // Drops on buildings the server refused (patch 11.4): the day's count per player.
  const readDrops =
    options.refusedDrops ?? (async (d: string) => (await import("./refusedDropsStore.js")).readRefusedDropsDay(d));
  const dropCounts = await readDrops(day).catch((err) => {
    notes.push("The refused drops could not be read.");
    logger.warn(`Suspicious play scan: refused drops not read: ${err}`);
    return {} as Record<string, RefusedDropsDay>;
  });
  const drops: ScanFlag[] = refusedDropFlags(dropCounts);
  for (const row of drops) ids.add(row.userid);
  // Section 3: the accounts that signed in from the most networks and devices (sharing is allowed: report only).
  const many = await mostDevices(em, day, LIST_CAP);
  for (const row of many.rows) ids.add(row.userid);
  // The mouse section (record-only): players with enough PC clicks, the stillest first.
  const mouseDay = await readMouseDay(em, day, LIST_CAP);
  for (const row of mouseDay.rows) ids.add(row.userid);
  // Real actions with no note from the game (record only; the ban wave lists a player after three such days).
  const noNoteDay = await readNoNoteDay(em, day, LIST_CAP);
  for (const row of noNoteDay.rows) ids.add(row.userid);
  // Picture checks answered with a robot-like cursor (beta 12, record only: nobody is acted on).
  const dayStartMs = Date.parse(`${day}T00:00:00Z`);
  const robotCursor = robotCursorFlags(
    await robotLikeReplays(em, dayStartMs, dayStartMs + coveredHours * 3_600_000).catch((err) => {
      notes.push("The picture checks' cursor replays could not be read.");
      logger.warn(`Suspicious play scan: check replays not read: ${err}`);
      return [];
    }),
  );
  for (const row of robotCursor) ids.add(row.userid);

  const players: Record<string, ScanPlayer> = {};
  const idList = [...ids].filter((id) => Number.isSafeInteger(id) && id > 0);
  for (let i = 0; i < idList.length; i += 5_000) {
    const rows = await em.execute<
      { userid: Num; username: string; banned: boolean; level: Num; createtime: Num; bot: boolean }[]
    >(
      `SELECT u.userid, u.username, u.banned, s.level, s.createtime,
              EXISTS (SELECT 1 FROM bym.bot b WHERE b.userid = u.userid) AS bot
         FROM bym."user" u LEFT JOIN bym.save s ON s.basesaveid = u.save_basesaveid
        WHERE u.userid = ANY(?::int[])`,
      [`{${idList.slice(i, i + 5_000).join(",")}}`],
    );
    for (const row of rows) {
      const created = n(row.createtime);
      players[String(n(row.userid))] = {
        userid: n(row.userid),
        username: row.username,
        banned: Boolean(row.banned),
        level: row.level === null ? null : n(row.level),
        madeAt: created > 0 ? new Date(created * 1000).toISOString() : null,
      };
    }
  }
  const madeMs = (userid: number): number | null => {
    const madeAt = players[String(userid)]?.madeAt;
    return madeAt ? Date.parse(madeAt) : null;
  };
  const dayEndMs = Date.parse(`${day}T00:00:00Z`) + DAY_MS;
  const isNew = (userid: number): boolean => {
    const made = madeMs(userid);
    return made !== null && dayEndMs - made <= NEW_ACCOUNT_DAYS * DAY_MS;
  };

  // Labels: devices D1.., networks N1.., help groups H1.., in the order they are listed.
  const devLabel = labeller("D");
  const netLabel = labeller("N");
  const helpLabel = labeller("H");
  const sharedOut: ScanGroup[] = groups.map((group) =>
    group.kind === "device"
      ? {
          label: `Device ${devLabel(group.key)}`,
          kind: "device",
          device: group.device,
          userids: group.userids,
          why: `${group.userids.length} accounts signed in on one ${deviceWord(group.device ?? "other")} (same network and browser), ${fmt(group.logins)} sign-ins`,
        }
      : {
          label: `Network ${netLabel(group.key)}`,
          kind: "network",
          device: null,
          userids: group.userids,
          why: `${group.userids.length} accounts signed in from one network, ${fmt(group.logins)} sign-ins`,
        },
  );
  const lockstep: ScanPair[] = pairs.map((pair) => ({
    a: pair.a,
    b: pair.b,
    label: `Network ${netLabel(pair.net)}`,
    why:
      `${pair.together} of ${pair.of} sign-ins within 30 s of each other` +
      (pair.sameDevice ? " on the same device" : " on one network"),
  }));
  const netsOf = new Map<number, Set<string>>();
  for (const link of links) netsOf.set(link.userid, (netsOf.get(link.userid) ?? new Set<string>()).add(link.net));
  const help: ScanGroup[] = helps.flatMap((group) => {
    const fresh = group.userids.filter(isNew).length;
    const shared = new Map<string, number>();
    for (const userid of group.userids) for (const net of netsOf.get(userid) ?? []) shared.set(net, (shared.get(net) ?? 0) + 1);
    const sameNet = [...shared].filter(([, k]) => k >= 2).sort((a, b) => b[1] - a[1])[0];
    if (!isFeedingGroup(group.userids.length, fresh, sameNet?.[1] ?? 0)) return [];
    return {
      label: `Help group ${helpLabel(group.userids.join(","))}`,
      kind: "help",
      device: null,
      userids: group.userids,
      why:
        `${group.inside} of the ${group.given} helps they gave in ${HELP_WINDOW_DAYS} days went to each other ` +
        `(${Math.round((group.inside / group.given) * 100)}%); ${fresh} of ${group.userids.length} accounts made in the last ${NEW_ACCOUNT_DAYS} days` +
        (sameNet ? `; ${sameNet[1]} of them signed in on Network ${netLabel(sameNet[0])}` : ""),
    } satisfies ScanGroup;
  });
  const loopsOut: ScanLoop[] = loops.map((loop) => ({
    label: `Device ${devLabel(loop.client)}`,
    device: loop.device,
    kind: loop.kind,
    why: loop.why,
    signedInAs: [...new Set(loopOwners.get(loop.client) ?? [])],
  }));

  const { long, tabOpen } = longHoursFlags(candidates, coveredHours);
  const span = partial ? "today so far" : "in the day";
  const empire = {
    dayBase,
    weekBase,
    now: partial ? ("live" as const) : ("snapshot" as const),
    dayGains: dayGains.map((m) => ({ userid: m.userid, check: "gain", why: moveWhy(m, span) })),
    weekGains: weekGains.map((m) => ({ userid: m.userid, check: "gain", why: moveWhy(m, `since ${weekBase}`) })),
    climbs: climbs.map(({ move: m, since }) => ({
      userid: m.userid,
      check: "climb",
      why: `up ${m.rankBefore! - m.rank} places ${since}, rank ${m.rankBefore} → ${m.rank} (+${points(m.gain)} empire points)`,
    })),
    newInTop: nowBoard
      ? newInTop(nowBoard, isNew).map((row) => ({
          userid: row.userid,
          check: "new",
          why: `rank ${row.rank} with ${points(row.points)} empire points, account made ${players[String(row.userid)]?.madeAt?.slice(0, 10) ?? "?"}`,
        }))
      : [],
  };

  if (partial) notes.push(`Today so far: ${coveredHours} of 24 hours; the hour checks are scaled to that.`);

  // Each list keeps its first LIST_CAP rows and a group its first GROUP_CAP members, so a scan
  // stays a few hundred kB at any size; `listTotals` says how many there were.
  const listTotals: Record<string, number> = {};
  const cap = <T>(key: string, rows: T[]): T[] => {
    if (rows.length <= LIST_CAP) return rows;
    listTotals[key] = rows.length;
    return rows.slice(0, LIST_CAP);
  };
  const capGroup = <T extends { userids: number[] }>(group: T): T =>
    group.userids.length <= GROUP_CAP ? group : { ...group, size: group.userids.length, userids: group.userids.slice(0, GROUP_CAP) };
  const lists = {
    scripts: {
      even: cap("scripts.even", evenTimingFlags(candidates).map(flag)),
      noHousekeeping: cap("scripts.noHousekeeping", noHousekeepingFlags(candidates).map(flag)),
      agents: cap("scripts.agents", scriptedAgentFlags(candidates).map(flag)),
      botChecks: cap("scripts.botChecks", botChecks),
    },
    hours: { long: cap("hours.long", long.map(flag)), tabOpen: cap("hours.tabOpen", tabOpen.map(flag)) },
    shared: {
      groups: cap("shared.groups", sharedOut).map(capGroup),
      lockstep: cap("shared.lockstep", lockstep),
      help: cap("shared.help", help).map(capGroup),
    },
    empire: {
      ...empire,
      climbs: cap("empire.climbs", empire.climbs),
      newInTop: cap("empire.newInTop", empire.newInTop),
    },
    load: {
      loops: cap("load.loops", loopsOut).map((loop) => ({ ...loop, signedInAs: loop.signedInAs.slice(0, GROUP_CAP) })),
      heaviest: heaviestAccounts(heavyRows, allRequests).map(flag),
    },
    checks: {
      times: cap("checks.times", times),
      blocks: cap("checks.blocks", blocks),
      failed: cap("checks.failed", failed),
      robotCursor: cap("checks.robotCursor", robotCursor),
    },
    mouse: mouseDay.rows.map((row): ScanMouse => ({ ...row, check: "mouse", why: mouseWhy(row) })),
    drops: cap("drops", drops),
    noNote: noNoteDay.rows.map((row): ScanFlag => ({ userid: row.userid, check: "noNote", why: noNoteWhy(row) })),
  };
  if (mouseDay.total > LIST_CAP) listTotals["mouse"] = mouseDay.total;
  if (noNoteDay.total > LIST_CAP) listTotals["noNote"] = noNoteDay.total;
  if (many.total > many.rows.length) listTotals["devices.most"] = many.total;
  const most: ScanFlag[] = many.rows.map((row) => ({ userid: row.userid, check: "devices", why: devicesWhy(row.devices) }));

  // Only the players a list names are kept with the scan.
  const named = new Set<number>();
  const flagsIn = (rows: readonly { userid: number }[]) => rows.forEach((row) => named.add(row.userid));
  for (const rows of [
    ...Object.values(lists.scripts),
    ...Object.values(lists.hours),
    lists.empire.dayGains,
    lists.empire.weekGains,
    lists.empire.climbs,
    lists.empire.newInTop,
    lists.load.heaviest,
    lists.checks.times,
    lists.checks.blocks,
    lists.checks.failed,
    lists.checks.robotCursor,
    most,
    lists.mouse,
    lists.drops,
    lists.noNote,
  ]) {
    flagsIn(rows);
  }
  for (const group of [...lists.shared.groups, ...lists.shared.help]) group.userids.forEach((id) => named.add(id));
  for (const pair of lists.shared.lockstep) named.add(pair.a).add(pair.b);
  for (const loop of lists.load.loops) loop.signedInAs.forEach((id) => named.add(id));
  const keptPlayers: Record<string, ScanPlayer> = {};
  for (const id of named) if (players[String(id)]) keptPlayers[String(id)] = players[String(id)]!;
  const turnstile = turnstileDay(turnstileCounts, named, LIST_CAP);
  if (turnstile.troubleTotal > LIST_CAP) listTotals["turnstile.trouble"] = turnstile.troubleTotal;
  for (const row of turnstile.result.trouble) if (players[String(row.userid)]) keptPlayers[String(row.userid)] = players[String(row.userid)]!;
  const perAccount = await devicesOf(em, day, [...named]);

  return {
    version: 1,
    day,
    partial,
    coveredHours,
    totals: {
      accounts: n(totalsRow?.accounts),
      requests: allRequests,
      actions: n(totalsRow?.actions),
      signedOutRequests: all?.requests ?? 0,
      signedOutUnauth: all?.unauth ?? 0,
    },
    players: keptPlayers,
    ...lists,
    devices: { perAccount, most },
    turnstile: turnstile.result,
    listTotals,
    notes,
  };
};

/** Stores a scan; returns its row. */
export const storeScan = async (
  em: EntityManager,
  result: ScanResult,
  meta: { kind: "daily" | "manual"; byUser: number | null; ranAt: Date; tookMs: number },
): Promise<ScanRow> => {
  const [row] = await em.execute<{ id: Num }[]>(
    `INSERT INTO bym.suspicious_scan (day, partial, kind, ran_at, by_user, took_ms, result)
     VALUES (?, ?, ?, ?, ?, ?, ?::jsonb) RETURNING id`,
    [result.day, result.partial, meta.kind, meta.ranAt, meta.byUser, meta.tookMs, JSON.stringify(result)],
  );
  return {
    id: n(row!.id),
    day: result.day,
    partial: result.partial,
    kind: meta.kind,
    ranAt: meta.ranAt.toISOString(),
    byUser: meta.byUser,
    tookMs: meta.tookMs,
  };
};

interface ScanSqlRow {
  id: Num;
  day: Date | string;
  partial: boolean;
  kind: "daily" | "manual";
  ran_at: Date | string;
  by_user: Num;
  took_ms: Num;
}

const toScanRow = (row: ScanSqlRow): ScanRow => ({
  id: n(row.id),
  day: dayText(row.day),
  partial: Boolean(row.partial),
  kind: row.kind,
  ranAt: new Date(row.ran_at).toISOString(),
  byUser: row.by_user === null ? null : n(row.by_user),
  tookMs: n(row.took_ms),
});

/** The newest scans, newest first. */
export const listScans = async (em: EntityManager, limit = 30): Promise<ScanRow[]> =>
  (
    await em.execute<ScanSqlRow[]>(
      `SELECT id, day, partial, kind, ran_at, by_user, took_ms FROM bym.suspicious_scan ORDER BY ran_at DESC, id DESC LIMIT ?`,
      [limit],
    )
  ).map(toScanRow);

/** One scan with its result, or the newest when `id` is null; null when there is none. */
export const readScan = async (em: EntityManager, id: number | null): Promise<(ScanRow & { result: ScanResult }) | null> => {
  const [row] = await em.execute<(ScanSqlRow & { result: ScanResult | string })[]>(
    id === null
      ? `SELECT * FROM bym.suspicious_scan ORDER BY ran_at DESC, id DESC LIMIT 1`
      : `SELECT * FROM bym.suspicious_scan WHERE id = ?`,
    id === null ? [] : [id],
  );
  if (!row) return null;
  return { ...toScanRow(row), result: typeof row.result === "string" ? (JSON.parse(row.result) as ScanResult) : row.result };
};

/** Deletes rows past their keep ({@link KEEP_DAYS}), counted back from `day`. */
export const pruneSuspiciousPlay = async (em: EntityManager, day: string, nowMs = Date.now()): Promise<void> => {
  await em.execute(`DELETE FROM bym.play_day WHERE day < ?`, [addDays(day, -KEEP_DAYS.playDay)]);
  await em.execute(`DELETE FROM bym.play_link WHERE day < ?`, [addDays(day, -KEEP_DAYS.playLink)]);
  await em.execute(`DELETE FROM bym.play_signedout WHERE day < ?`, [addDays(day, -KEEP_DAYS.signedOut)]);
  await em.execute(`DELETE FROM bym.empire_snapshot WHERE day < ?`, [addDays(day, -KEEP_DAYS.empire)]);
  await em.execute(`DELETE FROM bym.suspicious_scan WHERE ran_at < ?`, [new Date(nowMs - KEEP_DAYS.scans * DAY_MS)]);
  // The mouse counts are kept as the day rows are, but a day with enough no-note actions for the ban
  // wave as long as the wave looks back (`banWave.ts`); stopped player watches 14 days (`watch/watchStore.ts`).
  await em.execute(`DELETE FROM bym.play_mouse WHERE day < ? AND (unsigned < ? OR day < ?)`, [
    addDays(day, -KEEP_DAYS.playDay),
    BAN_WAVE.minActions,
    addDays(day, -BAN_WAVE.windowDays),
  ]);
  await prunePlayerWatches(em, nowMs);
  // The picture checks' replays, 30 days (`user/checkReplayStore.ts`).
  await pruneCheckReplays(em, nowMs);
};

// ---- Running -----------------------------------------------------------------------

export interface ScanDeps {
  readonly em: () => EntityManager;
  /** Adds this server's counts so far to the database (`playStore.ts`). */
  readonly flush: () => Promise<void>;
  readonly botCheckLog?: () => Promise<BotCheckLogRow[]>;
  readonly turnstileCounts?: (day: string) => Promise<Record<string, PlayTurnstileCounts>>;
  readonly refusedDrops?: (day: string) => Promise<Record<string, RefusedDropsDay>>;
}

/**
 * The daily scan, if no server has run it for yesterday yet: claims the day
 * in `bym.job_run`, takes yesterday's end-of-day empire snapshot, scans the
 * day and prunes old rows. A failure gives the claim back, so the next check
 * tries again.
 *
 * @returns The stored scan, or null when it was not due or already claimed.
 */
export const runDailySuspiciousScan = async (deps: ScanDeps, nowMs = Date.now()): Promise<ScanRow | null> => {
  if (nowMs % DAY_MS < DAILY_AFTER_MS) return null;
  const day = dayOf(nowMs - DAY_MS);
  const claimed = await deps.em().execute<{ job: string }[]>(
    `INSERT INTO bym.job_run (job, period, ran_at) VALUES (?, ?, ?) ON CONFLICT DO NOTHING RETURNING job`,
    [SCAN_JOB, day, new Date(nowMs)],
  );
  if (claimed.length === 0) return null;
  try {
    const started = Date.now();
    await deps.flush();
    const em = deps.em();
    await takeEmpireSnapshot(em, day, nowMs);
    const result = await scanDay(em, { day, partial: false, coveredHours: HOURS_IN_DAY, nowMs, botCheckLog: deps.botCheckLog, turnstileCounts: deps.turnstileCounts, refusedDrops: deps.refusedDrops });
    const row = await storeScan(em, result, { kind: "daily", byUser: null, ranAt: new Date(nowMs), tookMs: Date.now() - started });
    await pruneSuspiciousPlay(em, day, nowMs);
    return row;
  } catch (err) {
    await deps.em().execute(`DELETE FROM bym.job_run WHERE job = ? AND period = ?`, [SCAN_JOB, day]);
    throw err;
  }
};

let manualRunning = false;

/** Whether a Scan now is running on this server. */
export const scanNowRunning = (): boolean => manualRunning;

/**
 * Scan now: today so far, as a part day, against the live board. One at a
 * time per server (`busy` otherwise). Never claims the day or takes a
 * snapshot.
 */
export const runScanNow = async (
  deps: ScanDeps,
  byUser: number,
  nowMs = Date.now(),
): Promise<{ busy: true } | { busy: false; row: ScanRow }> => {
  if (manualRunning) return { busy: true };
  manualRunning = true;
  try {
    const started = Date.now();
    await deps.flush();
    const em = deps.em();
    const day = dayOf(nowMs);
    const coveredHours = Math.max(1, Math.ceil((nowMs % DAY_MS) / 3_600_000));
    const result = await scanDay(em, { day, partial: true, coveredHours, nowMs, botCheckLog: deps.botCheckLog, turnstileCounts: deps.turnstileCounts, refusedDrops: deps.refusedDrops });
    const row = await storeScan(em, result, { kind: "manual", byUser, ranAt: new Date(nowMs), tookMs: Date.now() - started });
    return { busy: false, row };
  } finally {
    manualRunning = false;
  }
};

/** When the next daily scan is due, unix ms: today's or tomorrow's 00:02 UTC. */
export const nextDailyAt = (nowMs = Date.now()): number => {
  const today = nowMs - (nowMs % DAY_MS) + DAILY_AFTER_MS;
  return nowMs < today ? today : today + DAY_MS;
};

/**
 * Starts the daily scan (`server.ts`): a check at boot, then every
 * {@link DAILY_CHECK_MS}, which runs it once per UTC day. Returns the stop.
 */
export const startSuspiciousScan = (deps: ScanDeps): (() => void) => {
  let running = false;
  const check = async () => {
    if (running) return;
    running = true;
    try {
      const row = await runDailySuspiciousScan(deps);
      if (row) logger.info("Suspicious play: scanned {day} in {ms} ms", { day: row.day, ms: row.tookMs });
    } catch (err) {
      logger.error(`Suspicious play scan failed: ${err}`);
    } finally {
      running = false;
    }
  };
  void check();
  const timer = setInterval(check, DAILY_CHECK_MS);
  return () => clearInterval(timer);
};
