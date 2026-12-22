import type { EntityManager } from "@mikro-orm/postgresql";

import {
  CHECK_EVERY_MS,
  claudeApiKey,
  REPLIES_PER_CHECK,
  REPORTS_PER_CHECK,
} from "../../config/ServiceAccountConfig.js";
import { logger } from "../../utils/logger.js";
import { getBugReportImage } from "../admin/bugReportsAdmin.js";
import { logAction, readAccount } from "./account.js";
import { reserveCall, settleCall } from "./budget.js";
import {
  claudeClient,
  costOf,
  readAnswer,
  readFailure,
  reserveFor,
  triageRequest,
  type ClaudeClient,
  type TriagePicture,
  type TriageReport,
} from "./claudeTriage.js";
import { REPLIES, type ReplyBook } from "./replies.js";
import { applyDecision, waitingReports } from "./reportActions.js";
import { decide, type Answer, type Decision } from "./rules.js";

/**
 * The 3-hourly bug report check (`server.ts` starts it). Every minute it
 * looks whether a check is due; the time of the last one is in the database,
 * so a restart neither repeats nor forgets it and two servers share it.
 *
 * Each report is claimed before Claude is asked and finished in one
 * transaction (`reportActions.ts`). A server that dies in between leaves a
 * claim that lapses, and the next check takes the report again; nothing had
 * been sent, or it would have been finished.
 */

const TICK_MS = 60_000;

/** How long a claim holds: longer than every try at one report together. */
const CLAIM_MS = 15 * 60_000;

/** After this many checks could not finish a report, it is the owner's. */
const MAX_ATTEMPTS = 3;

/** How many times one question is asked within a check. */
const TRIES = 2;

export interface CheckDeps {
  readonly em: () => EntityManager;
  /** Null without an API key: the check is then never due. */
  readonly claude: () => ClaudeClient | null;
  readonly now?: () => number;
  readonly replies?: ReplyBook;
  /** The wait before a second try, skipped in tests. */
  readonly pause?: () => Promise<void>;
}

/** Why a check ended before the last report. */
type Stop = "limit" | "setup" | "busy" | "off" | "replies";

const STOP_WORDS: Readonly<Record<Stop, string>> = {
  limit: "Stopped: this month's $10 limit is reached.",
  setup: "Stopped: Claude refused the API key or the account. Check the key and the credit in the Claude Console.",
  busy: "Stopped: Claude could not be reached. Trying again at the next check.",
  off: "Stopped: you switched it off.",
  replies: "Stopped at the most replies for one check. The rest wait for the next.",
};

/** Takes the turn when a check is due: true for exactly one server. */
const takeTurn = (em: EntityManager, now: number): Promise<boolean> =>
  em.transactional(async (tx) => {
    const account = await readAccount(tx, "UPDATE");
    if (account.mode === "off" || account.firstOnAt === null) return false;
    if (account.lastRunAt !== null && now - Date.parse(account.lastRunAt) < CHECK_EVERY_MS) return false;
    await tx.execute(`UPDATE bym.service_account SET last_run_at = ?, last_run_result = 'Checking now.'`, [new Date(now)]);
    return true;
  });

/** Claims a report; how many checks have now tried it, or null when another server has it. */
const claim = async (em: EntityManager, id: number, now: number): Promise<number | null> => {
  const [row] = await em.execute<{ attempts: number }[]>(
    `INSERT INTO bym.service_triage (bug_report_id, claimed_until) VALUES (?, ?)
     ON CONFLICT (bug_report_id) DO UPDATE SET attempts = service_triage.attempts + 1, claimed_until = EXCLUDED.claimed_until
       WHERE service_triage.state = 'pending' AND service_triage.claimed_until <= ?
     RETURNING attempts`,
    [id, new Date(now + CLAIM_MS), new Date(now)]
  );
  return row ? Number(row.attempts) : null;
};

/** Gives a claim back for the next check. `counts` false when it was not the report's fault. */
const release = async (em: EntityManager, id: number, now: number, counts: boolean): Promise<void> => {
  await em.execute(
    `UPDATE bym.service_triage SET claimed_until = ?, attempts = attempts - ? WHERE bug_report_id = ? AND state = 'pending'`,
    [new Date(now), counts ? 0 : 1, id]
  );
};

const readReport = async (em: EntityManager, id: number): Promise<TriageReport | null> => {
  const [row] = await em.execute<
    {
      message: string;
      username: string | null;
      game_version: string;
      screen: string;
      device: string;
      user_agent: string;
      errors: unknown;
      has_picture: boolean;
    }[]
  >(
    `SELECT message, username, game_version, screen, device, user_agent, errors,
            (picture IS NOT NULL OR screenshot IS NOT NULL) AS has_picture
       FROM bym.bug_report WHERE id = ?`,
    [id]
  );
  if (!row) return null;
  const errors = typeof row.errors === "string" ? (JSON.parse(row.errors) as unknown) : row.errors;
  return {
    id,
    message: row.message,
    username: row.username,
    gameVersion: row.game_version,
    screen: row.screen,
    device: row.device,
    userAgent: row.user_agent,
    errors: Array.isArray(errors) ? errors.filter((line): line is string => typeof line === "string") : [],
    hasPicture: Boolean(row.has_picture),
  };
};

/** The picture the player added, or else the automatic screenshot. */
const readPicture = async (em: EntityManager, id: number): Promise<TriagePicture | null> => {
  const image = (await getBugReportImage(em, id, "picture")) ?? (await getBugReportImage(em, id, "screenshot"));
  if (!image) return null;
  const { type, bytes } = image;
  return type === "image/jpeg" || type === "image/png" || type === "image/webp" ? { type, bytes } : null;
};

type Asked =
  | { readonly kind: "answer"; readonly answer: Answer }
  | { readonly kind: "unreadable"; readonly why: string }
  | { readonly kind: "stop"; readonly stop: "limit" | "setup" | "busy" };

/** Asks Claude, twice at most; every try is reserved before and settled after. */
const ask = async (
  em: EntityManager,
  claude: ClaudeClient,
  report: TriageReport,
  picture: TriagePicture | null,
  now: () => number,
  pause: () => Promise<void>
): Promise<Asked> => {
  const request = triageRequest(report, picture);
  let last: Asked = { kind: "stop", stop: "busy" };
  for (let attempt = 1; attempt <= TRIES; attempt++) {
    if (attempt > 1) await pause();
    const usage = await reserveCall(em, report.id, reserveFor(request), now());
    if (usage === null) return { kind: "stop", stop: "limit" };
    let message;
    try {
      message = await claude.create(request);
    } catch (error) {
      const failure = readFailure(error);
      await settleCall(em, usage, failure.why, failure.unbilled ? { micros: 0, input: 0, output: 0 } : null);
      logger.warn(`Service account: Claude call for report ${report.id} failed (${failure.why})`);
      // Our own text is always well formed, so a refused request without a picture is the account's trouble.
      if (failure.kind === "setup" || (failure.kind === "report" && !picture)) return { kind: "stop", stop: "setup" };
      if (failure.kind === "report") return { kind: "unreadable", why: failure.why };
      last = { kind: "stop", stop: "busy" };
      continue;
    }
    const result = readAnswer(message);
    await settleCall(em, usage, result.kind === "answer" ? "answered" : result.why, {
      micros: costOf(message.usage),
      input: message.usage.input_tokens,
      output: message.usage.output_tokens,
    });
    if (result.kind === "answer") return result;
    last = { kind: "unreadable", why: result.why };
    if (!result.again) return last;
  }
  return last;
};

const ownerDecision = (reason: string): Decision => ({ kind: "owner", category: null, reason, note: "" });

/** One check, if one is due. Answers what it did in words, or null when it was not its turn. */
export const runCheck = async (deps: CheckDeps): Promise<string | null> => {
  const now = deps.now ?? Date.now;
  const pause = deps.pause ?? (() => new Promise<void>((resolve) => setTimeout(resolve, 20_000)));
  const claude = deps.claude();
  if (!claude) return null;
  if (!(await takeTurn(deps.em(), now()))) return null;

  const counts = { applied: 0, suggested: 0, flagged: 0, skipped: 0, stopped: 0 };
  let replies = 0;
  let stop: Stop | null = null;

  const work = async (): Promise<void> => {
    const { firstOnAt } = await readAccount(deps.em());
    if (firstOnAt === null) return;
    for (const id of await waitingReports(deps.em(), firstOnAt, now(), REPORTS_PER_CHECK)) {
      if (stop) return;
      if (replies >= REPLIES_PER_CHECK) stop = "replies";
      else if ((await readAccount(deps.em())).mode === "off") stop = "off";
      if (stop) return;

      const attempts = await claim(deps.em(), id, now());
      if (attempts === null) continue;
      let decision: Decision;
      if (attempts > MAX_ATTEMPTS) decision = ownerDecision("Claude could not sort it after several tries.");
      else {
        const report = await readReport(deps.em(), id);
        if (!report) continue;
        let asked = await ask(deps.em(), claude, report, null, now, pause);
        if (asked.kind === "answer" && asked.answer.needs_picture && report.hasPicture) {
          const picture = await readPicture(deps.em(), id);
          if (picture) asked = await ask(deps.em(), claude, report, picture, now, pause);
        }
        if (asked.kind === "stop") {
          await release(deps.em(), id, now(), asked.stop === "busy");
          stop = asked.stop;
          return;
        }
        decision = asked.kind === "answer" ? decide(asked.answer) : ownerDecision("Claude gave no usable answer.");
      }
      const { outcome, replied } = await applyDecision(deps.em(), id, decision, now(), deps.replies ?? REPLIES);
      counts[outcome]++;
      if (replied) replies++;
      if (outcome === "stopped") {
        await release(deps.em(), id, now(), false);
        if ((await readAccount(deps.em())).mode === "off") stop = "off";
      }
    }
  };

  let failed = false;
  try {
    await work();
  } catch (error) {
    failed = true;
    logger.error(`Service account: the check failed: ${error}`);
  }

  const did = [
    counts.applied ? `${counts.applied} handled` : null,
    counts.suggested ? `${counts.suggested} suggested` : null,
    counts.flagged ? `${counts.flagged} left for you` : null,
    counts.skipped ? `${counts.skipped} you had already dealt with` : null,
  ].filter(Boolean);
  const stopped = stop as Stop | null;
  const result = [
    did.length ? `${did.join(", ")}.` : stopped || failed ? null : "No new reports.",
    stopped ? STOP_WORDS[stopped] : null,
    failed ? "Stopped by an error on the game server. Trying again at the next check." : null,
  ]
    .filter(Boolean)
    .join(" ");
  await deps.em().execute(`UPDATE bym.service_account SET last_run_result = ?`, [result]);
  // A check that found nothing is only the "last check" line, not 8 log lines a day.
  if (result !== "No new reports.") {
    await logAction(deps.em(), { actor: "check", action: stopped ?? (failed ? "error" : "checked"), summary: result, now: now() });
  }
  logger.info(`Service account: check done: ${result}`);
  return result;
};

/** Starts the check's clock; returns its stop. */
export const startServiceAccount = (em: () => EntityManager): (() => void) => {
  logger.info(`Service account: bug report check ${claudeApiKey() ? "set up (the dashboard switch decides)" : "off (ANTHROPIC_API_KEY not set)"}`);
  let running = false;
  const timer = setInterval(async () => {
    if (running) return;
    running = true;
    try {
      await runCheck({
        em,
        claude: () => {
          const key = claudeApiKey();
          return key ? claudeClient(key) : null;
        },
      });
    } catch (error) {
      logger.error(`Service account: the check could not start: ${error}`);
    } finally {
      running = false;
    }
  }, TICK_MS);
  timer.unref?.();
  return () => clearInterval(timer);
};
