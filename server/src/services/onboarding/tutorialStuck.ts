import type { EntityManager } from "@mikro-orm/postgresql";

import { alertConfig } from "../../config/AlertConfig.js";
import { logger } from "../../utils/logger.js";
import { sendTelegram, type SendTelegram } from "../alerts/telegram.js";
import { recordErrors } from "../errors/errorStore.js";
import { errorFingerprint } from "../errors/errorText.js";
import { realPlayerSql } from "../stats/realPlayers.js";
import { GUIDE_STEPS } from "./guidedStart.js";

/**
 * The stuck-step alarm (owner, 14 Dec 2026: the tutorial is the highest
 * priority; notes/decisions/tutorial.md). In beta 11 an upright-phone dead end
 * at the practice attack trapped 48 of 53 phone players for 30 hours. It made
 * no errors and no bug reports; only step counts show such a dead end.
 *
 * Four times a day it counts the real new players (bots and test accounts
 * left out, `stats/realPlayers.ts`) who signed up in the last
 * {@link StuckRules.windowHours} hours and were shown the guided start, and
 * those of them still inside it with nothing done for
 * {@link StuckRules.idleHours} hours, by the step they sit at
 * (`save.onboarding.guide.step`; `pending` is Bob's welcome) and by the
 * device they mostly sign in from (`bym.play_link`, kept 7 days).
 *
 * A step where at least {@link StuckRules.minPlayers} players and
 * {@link StuckRules.share} of the starters sit, over all devices or on one
 * device, raises an alarm: a row `Tutorial: stuck at <step>` among the
 * dashboard's recorded errors (server source; its details hold every step's
 * counts), and a Telegram message when Telegram alerts are on. Two servers
 * sharing a database run each check once between them (`bym.job_run`).
 *
 * Why these numbers (live, 14 Dec 2026, archive/funnel/queries.sql query 3):
 * normally 6 to 8% of sign-ups stop somewhere in the whole tutorial, spread
 * over its 19 steps, so no one step holds more than a few percent; the beta
 * 11 dead end held 90% of phone players at one step. One step holding 20% of
 * the starters (or of one device's) is far above the first and far below the
 * second; the floor of 5 players keeps a quiet day's two or three from
 * sounding it. The tutorial takes about eight minutes, so two hours with
 * nothing done means the player has left at that step.
 */

export interface StuckRules {
  /** Sign-ups of this many hours back are counted. */
  readonly windowHours: number;
  /** Nothing done for this long inside the guide counts as stuck. */
  readonly idleHours: number;
  /** An alarm needs at least this many players at the step. */
  readonly minPlayers: number;
  /** ...and at least this share of the starters (of all, or of the device's). */
  readonly share: number;
}

export const STUCK_RULES: StuckRules = { windowHours: 48, idleHours: 2, minPlayers: 5, share: 0.2 };

/** The rules, with TUTORIAL_STUCK_MIN_PLAYERS and TUTORIAL_STUCK_SHARE (0-1) overriding the floor and share. */
export const stuckRules = (env: Record<string, string | undefined> = process.env): StuckRules => {
  const min = Number(env.TUTORIAL_STUCK_MIN_PLAYERS);
  const share = Number(env.TUTORIAL_STUCK_SHARE);
  return {
    ...STUCK_RULES,
    ...(Number.isInteger(min) && min > 0 && { minPlayers: min }),
    ...(share > 0 && share <= 1 && { share }),
  };
};

/** One count from the database: players on a device, at a step (`null`: not stuck). */
export interface StuckCountRow {
  readonly device: string;
  readonly step: string | null;
  readonly players: number;
}

export interface StepCount {
  readonly step: string;
  readonly stuck: number;
  readonly byDevice: Readonly<Record<string, number>>;
}

/** One group over the line: all devices (`all`) or one device. */
export interface StuckAlarm {
  readonly step: string;
  readonly device: string;
  readonly stuck: number;
  readonly started: number;
  readonly share: number;
}

export interface StuckReport {
  readonly rules: StuckRules;
  /** Sign-ups in the window, old enough to be idle, who were shown the guide. */
  readonly started: number;
  readonly startedByDevice: Readonly<Record<string, number>>;
  /** The steps players are stuck at, in the guide's order. */
  readonly steps: readonly StepCount[];
  /** By step, then all devices before each device. */
  readonly alarms: readonly StuckAlarm[];
}

const order = (step: string): number => {
  const at = (GUIDE_STEPS as readonly string[]).indexOf(step);
  return at < 0 ? GUIDE_STEPS.length : at;
};

/** The counts, per step and device, and which go over the line. Pure. */
export const assessStuck = (rows: readonly StuckCountRow[], rules: StuckRules = STUCK_RULES): StuckReport => {
  const startedByDevice: Record<string, number> = {};
  const byStep = new Map<string, Record<string, number>>();
  let started = 0;
  for (const row of rows) {
    const players = Math.max(0, Math.floor(row.players) || 0);
    started += players;
    startedByDevice[row.device] = (startedByDevice[row.device] ?? 0) + players;
    if (row.step === null) continue;
    const devices = byStep.get(row.step) ?? {};
    devices[row.device] = (devices[row.device] ?? 0) + players;
    byStep.set(row.step, devices);
  }
  const steps = [...byStep.entries()]
    .map(([step, byDevice]) => ({ step, byDevice, stuck: Object.values(byDevice).reduce((a, b) => a + b, 0) }))
    .sort((a, b) => order(a.step) - order(b.step) || a.step.localeCompare(b.step));

  const alarms: StuckAlarm[] = [];
  const over = (step: string, device: string, stuck: number, of: number): void => {
    if (of <= 0 || stuck < rules.minPlayers || stuck / of < rules.share) return;
    alarms.push({ step, device, stuck, started: of, share: stuck / of });
  };
  for (const one of steps) {
    over(one.step, "all", one.stuck, started);
    for (const device of Object.keys(one.byDevice).sort()) {
      // "unknown" (no sign-in kept) is not a device of its own; it still counts in "all".
      if (device === "unknown") continue;
      over(one.step, device, one.byDevice[device]!, startedByDevice[device] ?? 0);
    }
  }
  return { rules, started, startedByDevice, steps, alarms };
};

const percent = (share: number): string => `${Math.round(share * 100)}%`;

const deviceWord = (device: string): string => (device === "all" ? "all devices" : device === "pc" ? "PC" : device);

/** The alarm's dashboard line for one step: `Tutorial: stuck at attack: phone 10 of 12 new players (83%); ...`. */
export const alarmLine = (step: string, alarms: readonly StuckAlarm[]): string =>
  `Tutorial: stuck at ${step}: ` +
  alarms.map((a) => `${deviceWord(a.device)} ${a.stuck} of ${a.started} new players (${percent(a.share)})`).join("; ");

/** Every step's counts as plain text (the alarm's details on the dashboard, the log). */
export const reportTable = (report: StuckReport): string => {
  const { rules } = report;
  const devices = Object.keys(report.startedByDevice).sort();
  const head =
    `Real sign-ups of the last ${rules.windowHours} h shown the guided start: ${report.started} ` +
    `(${devices.map((d) => `${deviceWord(d)} ${report.startedByDevice[d]}`).join(", ") || "none"}). ` +
    `Stuck = still in the guide with nothing done for ${rules.idleHours} h. ` +
    `Alarm at ${rules.minPlayers}+ players and ${percent(rules.share)}+ of all or of one device.`;
  const lines = report.steps.map(
    (one) =>
      `${one.step.padEnd(15)} ${String(one.stuck).padStart(4)}  ` +
      Object.entries(one.byDevice)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([d, n]) => `${deviceWord(d)} ${n}`)
        .join(", "),
  );
  return [head, ...(lines.length ? lines : ["Nobody is stuck."])].join("\n");
};

/** Reads the counts. Sign-up time as the dashboard's new players: the main yard's or the terms', whichever came first. */
export const readStuckCounts = async (
  em: EntityManager,
  now: Date,
  rules: StuckRules = STUCK_RULES,
): Promise<StuckCountRow[]> => {
  const from = new Date(now.getTime() - rules.windowHours * 3_600_000);
  const idleSince = new Date(now.getTime() - rules.idleHours * 3_600_000);
  const rows = await em.execute<{ device: string; step: string | null; players: number | string }[]>(
    `WITH p AS (
       SELECT s.onboarding -> 'guide' ->> 'state' AS state,
              CASE WHEN s.onboarding -> 'guide' ->> 'state' = 'pending' THEN 'welcome'
                   ELSE coalesce(s.onboarding -> 'guide' ->> 'step', 'unknown') END AS step,
              GREATEST(u.last_seen_at, CASE WHEN s.savetime > 0 THEN to_timestamp(s.savetime) END,
                       LEAST(s.created_at, coalesce(u.terms_accepted_at, s.created_at))) AS last_act,
              coalesce((SELECT l.device FROM bym.play_link l WHERE l.userid = u.userid
                        GROUP BY l.device ORDER BY sum(l.logins) DESC, l.device LIMIT 1), 'unknown') AS device
         FROM bym."user" u
         JOIN bym.save s ON s.userid = u.userid AND s.type = 'main'
        WHERE ${realPlayerSql("u")}
          AND LEAST(s.created_at, coalesce(u.terms_accepted_at, s.created_at)) >= ?
          AND LEAST(s.created_at, coalesce(u.terms_accepted_at, s.created_at)) < ?
          AND s.onboarding -> 'guide' ->> 'state' IN ('pending', 'active', 'done', 'skipped')
     )
     SELECT device,
            CASE WHEN state IN ('pending', 'active') AND last_act < ? THEN step END AS step,
            count(*) AS players
       FROM p GROUP BY 1, 2`,
    [from, idleSince, idleSince],
  );
  return rows.map((row) => ({ device: row.device, step: row.step, players: Number(row.players) }));
};

/** The dashboard rows for the alarms, one per step (its counts in the details). */
export const alarmEntries = (report: StuckReport, now: Date) => {
  const steps = [...new Set(report.alarms.map((a) => a.step))];
  const table = reportTable(report);
  return steps.map((step) => {
    const place = `tutorial/${step}`;
    return {
      source: "server" as const,
      // By the step alone, so each run counts on the same row whatever the numbers.
      fingerprint: errorFingerprint("server", `Tutorial: stuck at ${step}`, place),
      message: alarmLine(step, report.alarms.filter((a) => a.step === step)).slice(0, 500),
      place,
      stack: table,
      count: 1,
      at: now,
    };
  });
};

export const TUTORIAL_STUCK_JOB = "tutorial-stuck";

/** How often the check looks whether a run is due (each due once per {@link SLOT_HOURS}). */
const CHECK_MS = 60 * 60 * 1000;
const SLOT_HOURS = 6;

/** The run's period in `bym.job_run`: the UTC day and its six-hour slot, e.g. `2026-12-14T12`. */
export const stuckPeriod = (now: Date): string => {
  const hour = Math.floor(now.getUTCHours() / SLOT_HOURS) * SLOT_HOURS;
  return `${now.toISOString().slice(0, 10)}T${String(hour).padStart(2, "0")}`;
};

export interface StuckCheckOptions {
  readonly now?: Date;
  readonly rules?: StuckRules;
  /** Telegram, or a fake for tests; none when alerts are off. */
  readonly send?: SendTelegram | null;
}

/**
 * One check, if no server has run this slot yet: counts, records each alarm
 * on the dashboard and says it on Telegram. Returns the report, or null when
 * the slot was already claimed. A failed run gives the claim back.
 */
export const runTutorialStuckCheck = async (
  em: EntityManager,
  { now = new Date(), rules = stuckRules(), send }: StuckCheckOptions = {},
): Promise<StuckReport | null> => {
  const period = stuckPeriod(now);
  const claimed = await em.fork().execute<{ job: string }[]>(
    `INSERT INTO bym.job_run (job, period, ran_at) VALUES (?, ?, ?) ON CONFLICT DO NOTHING RETURNING job`,
    [TUTORIAL_STUCK_JOB, period, now],
  );
  if (claimed.length === 0) return null;
  try {
    const report = assessStuck(await readStuckCounts(em.fork(), now, rules), rules);
    const entries = alarmEntries(report, now);
    if (entries.length) {
      await recordErrors(em.fork(), entries);
      const tell = send === undefined ? (alertConfig().telegram ? (text: string) => sendTelegram(text) : null) : send;
      if (tell) {
        const text = `Tutorial alarm: new players are stuck.\n${entries.map((e) => e.message).join("\n")}\n\n${reportTable(report)}`;
        const result = await tell(text);
        if (!result.sent) logger.warn(`Tutorial alarm: Telegram message failed: ${result.reason}`);
      }
      logger.warn(`Tutorial alarm: ${entries.map((e) => e.message).join(" | ")}`);
    }
    return report;
  } catch (err) {
    await em.fork().execute(`DELETE FROM bym.job_run WHERE job = ? AND period = ?`, [TUTORIAL_STUCK_JOB, period]);
    throw err;
  }
};

/**
 * Starts the check (`server.ts`): at boot, then hourly, running once per
 * six-hour slot. Off on a local server unless `TUTORIAL_STUCK_CHECK=on`;
 * `TUTORIAL_STUCK_CHECK=off` turns it off anywhere.
 */
export const startTutorialStuckCheck = (em: EntityManager): (() => void) => {
  let running = false;
  const check = async () => {
    if (running) return;
    running = true;
    try {
      const report = await runTutorialStuckCheck(em);
      if (report) logger.info(`Tutorial stuck check: ${report.alarms.length} alarm(s)\n${reportTable(report)}`);
    } catch (err) {
      logger.error(`Tutorial stuck check failed: ${err}`);
    } finally {
      running = false;
    }
  };
  void check();
  const timer = setInterval(check, CHECK_MS);
  return () => clearInterval(timer);
};
