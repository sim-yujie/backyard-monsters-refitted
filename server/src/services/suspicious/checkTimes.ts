import type { BotCheckLogRow } from "../user/botCheckLog.js";
import { CHALLENGE_PENDING_TTL_SECONDS } from "../user/online.js";

/**
 * The picture checks' solve times and the script-flag blocks, per player, for
 * the Suspicious play report (owner, 12 Dec 2026, decisions 7 and 10), read
 * from the in-game check's log (`user/botCheckLog.ts`, the Redis list
 * `bot-check:log`: 30 days, 5,000 rows).
 *
 * A check is a `trigger` row; its solve time is the seconds from it to the
 * player's next `solved` row, and its wrong answers the `wrong` rows between.
 * A check raised on the scan's day counts there even when it was solved after
 * midnight. A check still open (or whose answer fell off the log) has no time.
 * A check left unanswered for {@link CHALLENGE_PENDING_TTL_SECONDS} ran out
 * (the pending flag expired): it is closed there with no time, so a later
 * answer goes to the check raised after it. The log rows carry no check id,
 * so this is how a run-out check is told apart from the next one. Rows in the
 * same second keep the log's order (an answer, then the next trigger).
 * Nothing is flagged on these numbers: the owner reads them (decision 10, no
 * automatic flag on fast solvers).
 */

/** Solve times kept per player, newest last. */
export const SOLVE_TIMES_KEPT = 30;

export interface ScanCheckTimes {
  readonly userid: number;
  /** Checks raised in the day. */
  readonly raised: number;
  /** Of those, solved (at any time since). */
  readonly solved: number;
  /** Wrong answers to the day's checks. */
  readonly wrong: number;
  /** Seconds from each check to its solve, oldest first, the last {@link SOLVE_TIMES_KEPT}. */
  readonly solveSecs: number[];
  readonly medianSecs: number | null;
  readonly fastestSecs: number | null;
  /** Rule -> checks raised by it. */
  readonly rules: Record<string, number>;
}

/** The middle value (the lower of the two middles for an even count); null for none. */
export const median = (values: readonly number[]): number | null => {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor((sorted.length - 1) / 2)]!;
};

/** The day's window, unix seconds. */
const windowOf = (day: string, coveredHours: number): { start: number; end: number } => {
  const start = Date.parse(`${day}T00:00:00Z`) / 1000;
  return { start, end: start + coveredHours * 3600 };
};

/**
 * Each player's checks raised in the day, with solve times and wrong answers,
 * most checks first. `rows` is the log as read (newest first).
 */
export const checkTimes = (rows: readonly BotCheckLogRow[], day: string, coveredHours: number): ScanCheckTimes[] => {
  const { start, end } = windowOf(day, coveredHours);
  // The log is newest first: reverse it, then a stable sort by time keeps the
  // order of rows written in the same second (an answer before the next trigger).
  const oldestFirst = [...rows].reverse().sort((a, b) => a.at - b.at);
  interface Open {
    at: number;
    inDay: boolean;
  }
  const per = new Map<number, { raised: number; solved: number; wrong: number; secs: number[]; rules: Map<string, number>; open: Open | null }>();
  const of = (userid: number) => {
    let p = per.get(userid);
    if (!p) {
      p = { raised: 0, solved: 0, wrong: 0, secs: [], rules: new Map(), open: null };
      per.set(userid, p);
    }
    return p;
  };
  for (const row of oldestFirst) {
    const waiting = per.get(row.userid);
    // An unanswered check runs out when its pending flag expires: closed, no time.
    if (waiting?.open && row.at - waiting.open.at >= CHALLENGE_PENDING_TTL_SECONDS) waiting.open = null;
    if (row.at >= end && !per.get(row.userid)?.open?.inDay) continue;
    if (row.event === "trigger") {
      const p = of(row.userid);
      const inDay = row.at >= start && row.at < end;
      // A second trigger while one waits is the same check (the player still has one picture to solve).
      if (p.open) continue;
      p.open = { at: row.at, inDay };
      if (inDay) {
        p.raised++;
        const rule = row.rule ?? "-";
        p.rules.set(rule, (p.rules.get(rule) ?? 0) + 1);
      }
    } else if (row.event === "wrong") {
      const p = per.get(row.userid);
      if (p?.open?.inDay) p.wrong++;
    } else if (row.event === "solved") {
      const p = per.get(row.userid);
      if (!p?.open) continue;
      if (p.open.inDay) {
        p.solved++;
        p.secs.push(Math.max(0, row.at - p.open.at));
      }
      p.open = null;
    }
  }
  return [...per]
    .filter(([, p]) => p.raised > 0)
    .map(([userid, p]) => {
      const solveSecs = p.secs.slice(-SOLVE_TIMES_KEPT);
      return {
        userid,
        raised: p.raised,
        solved: p.solved,
        wrong: p.wrong,
        solveSecs,
        medianSecs: median(p.secs),
        fastestSecs: p.secs.length ? Math.min(...p.secs) : null,
        rules: Object.fromEntries(p.rules),
      };
    })
    .sort((a, b) => b.raised - a.raised || b.wrong - a.wrong || a.userid - b.userid);
};

export interface ScanBlock {
  readonly userid: number;
  readonly check: "scriptFlag";
  readonly why: string;
}

/** Each player's refused sign-ins and requests for the script flag in the day, most first. */
export const scriptFlagBlocks = (rows: readonly BotCheckLogRow[], day: string, coveredHours: number): ScanBlock[] => {
  const { start, end } = windowOf(day, coveredHours);
  const per = new Map<number, { signIns: number; requests: number; first: number; last: number; agent: string }>();
  for (const row of rows) {
    if (row.event !== "blocked" || row.at < start || row.at >= end) continue;
    const p = per.get(row.userid) ?? { signIns: 0, requests: 0, first: row.at, last: row.at, agent: "" };
    if (row.detail.startsWith("sign-in")) p.signIns++;
    else p.requests++;
    if (row.at <= p.first) p.first = row.at;
    if (row.at >= p.last) {
      p.last = row.at;
      p.agent = row.detail.split("agent: ")[1] ?? "";
    }
    per.set(row.userid, p);
  }
  const hhmm = (at: number) => new Date(at * 1000).toISOString().slice(11, 16);
  return [...per]
    .sort((a, b) => b[1].signIns + b[1].requests - (a[1].signIns + a[1].requests) || a[0] - b[0])
    .map(([userid, p]) => ({
      userid,
      check: "scriptFlag",
      why:
        `${p.signIns} sign-in${p.signIns === 1 ? "" : "s"} refused` +
        (p.requests ? `, signed out ${p.requests} time${p.requests === 1 ? "" : "s"} mid-game` : "") +
        ` (${hhmm(p.first)}${p.last !== p.first ? `-${hhmm(p.last)}` : ""} UTC)` +
        (p.agent ? `; browser: ${p.agent}` : ""),
    }));
};

export interface ScanFailed {
  readonly userid: number;
  readonly check: "failedCheck";
  readonly why: string;
  /** Unix seconds of each failed check in the day, oldest first. */
  readonly at: number[];
}

/**
 * Each player marked "failed check" in the day: three wrong answers in a row,
 * then the 10-minute wait (owner, 12 Dec 2026, decision 15; the log's
 * `failed` rows), most first, with the times, for the owner to review.
 */
export const failedChecks = (rows: readonly BotCheckLogRow[], day: string, coveredHours: number): ScanFailed[] => {
  const { start, end } = windowOf(day, coveredHours);
  const per = new Map<number, number[]>();
  for (const row of rows) {
    if (row.event !== "failed" || row.at < start || row.at >= end) continue;
    per.set(row.userid, [...(per.get(row.userid) ?? []), row.at]);
  }
  const hhmm = (at: number) => new Date(at * 1000).toISOString().slice(11, 16);
  return [...per]
    .map(([userid, times]) => ({ userid, at: times.sort((a, b) => a - b) }))
    .sort((a, b) => b.at.length - a.at.length || a.userid - b.userid)
    .map(({ userid, at }) => ({
      userid,
      check: "failedCheck" as const,
      at,
      why: `Failed check ${at.length === 1 ? "once" : `${at.length} times`} (3 wrong answers in a row, then a 10-minute wait): ${at.map(hhmm).join(", ")} UTC`,
    }));
};
