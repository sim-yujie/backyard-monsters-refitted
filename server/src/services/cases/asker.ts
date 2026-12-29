import type { EntityManager } from "@mikro-orm/postgresql";

import { CASE_ATTEMPTS, CASE_RETRY_MS } from "../../config/CaseConfig.js";
import { claudeApiKey } from "../../config/ServiceAccountConfig.js";
import { logger } from "../../utils/logger.js";
import { getBugReportImage } from "../admin/bugReportsAdmin.js";
import { readSupportThread } from "../admin/supportMail.js";
import { plainLine } from "../discordBot/words.js";
import { holdMode, logAction, readAccount } from "../serviceAccount/account.js";
import { askClaude, type Asked } from "../serviceAccount/askClaude.js";
import { nextMonth, type UsedUp } from "../serviceAccount/budget.js";
import { triageRequest, type ClaudeClient, type TriagePicture, type TriageReport } from "../serviceAccount/claudeTriage.js";
import { answerSchema, CATEGORY_WORDS, NOTE_MAX, type Answer } from "../serviceAccount/rules.js";
import { realClock, type Clock } from "../telegramBridge/outbox.js";
import { checkCase } from "./answer.js";
import type { CaseSubject } from "./subject.js";
import { prepareQuestion } from "./question.js";
import { joinCases } from "./repeats.js";
import { askLater, askNoMore, claimDue, nextDue, noteDue, overPlayersShare, readCase, saveAnswer, type DueCase } from "./store.js";

/**
 * Asks Claude about bug reports from the game (docs/design/new-dashboard.md).
 * Discord tickets are asked about by the Discord bot, which reads them there
 * (`discordBot/reader.ts`).
 *
 * It wakes when the database says a report, its mail or a repair changed
 * (`bym_desk`) and when the next question falls due: one timer, set only
 * while something waits. What waits is in `bym.desk_case`, so a restart
 * carries on, and a claim there keeps two servers off the same report.
 *
 * It writes nothing to a player and changes no report: the answer is for the
 * owner to read.
 */

export interface AskerDeps {
  readonly em: () => EntityManager;
  /** Null without an API key. */
  readonly claude: () => ClaudeClient | null;
  readonly clock?: Clock;
}

const LONGEST_TIMER_MS = 20 * 24 * 3_600_000;
const TALK_KEPT = 6;

const readPicture = async (em: EntityManager, id: number): Promise<TriagePicture | null> => {
  // The picture the player added, or else the automatic screenshot.
  const image = (await getBugReportImage(em, id, "picture")) ?? (await getBugReportImage(em, id, "screenshot"));
  if (!image) return null;
  const { type, bytes } = image;
  return type === "image/jpeg" || type === "image/png" || type === "image/webp" ? { type, bytes } : null;
};

const readReport = async (em: EntityManager, subject: CaseSubject, names: readonly string[], earlierDraft: string): Promise<TriageReport | null> => {
  const id = Number(subject.ref.id);
  const [row] = await em.execute<{ user_agent: string; mail_thread_id: number | null; has_picture: boolean }[]>(
    `SELECT user_agent, mail_thread_id, (picture IS NOT NULL OR screenshot IS NOT NULL) AS has_picture FROM bym.bug_report WHERE id = ?`,
    [id]
  );
  if (!row) return null;
  const talk = row.mail_thread_id === null ? [] : await readSupportThread(em, Number(row.mail_thread_id), false);
  return {
    id,
    message: subject.words,
    username: subject.player?.username ?? null,
    gameVersion: subject.gameVersion,
    screen: subject.screen,
    device: subject.device,
    userAgent: row.user_agent,
    errors: subject.errors,
    hasPicture: Boolean(row.has_picture),
    talk: talk.slice(-TALK_KEPT).map(({ from, text }) => ({ from, text })),
    names,
    earlierDraft,
  };
};

/** The report's line on the old dashboard's Service account page. */
const noteKind = async (tx: EntityManager, id: number, answer: Answer | null, note: string, now: number): Promise<void> => {
  const kind = answer ? `Sorted as ${CATEGORY_WORDS[answer.category]}${answer.sure ? "" : ", not sure"}.` : "Claude gave no usable answer.";
  await tx.execute(
    `INSERT INTO bym.service_triage (bug_report_id, state, claimed_until, category, reason, note, decided_at) VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (bug_report_id) DO UPDATE SET state = EXCLUDED.state, category = EXCLUDED.category, reason = EXCLUDED.reason, note = EXCLUDED.note, decided_at = EXCLUDED.decided_at
      WHERE service_triage.state <> 'applied'`,
    [id, answer?.sure ? "suggested" : "flagged", new Date(now), answer?.category ?? null, kind, note, new Date(now)]
  );
  await tx.execute(`UPDATE bym.service_account SET last_run_at = ?, last_run_result = ?`, [new Date(now), `Report ${id}: ${answer ? "a suggestion is ready" : "no usable answer"}.`]);
  await logAction(tx, { actor: "check", action: answer ? "suggested" : "flagged", reportId: id, summary: `${kind} Nothing was changed.`, now });
};

export class CaseAsker {
  private running = false;
  private again = false;
  private stopped = false;
  private timer: unknown = null;
  private failures = 0;
  private haltedUntil = 0;
  private haltedWhy: "limit" | "setup" | "busy" = "busy";
  private readonly clock: Clock;

  constructor(private readonly deps: AskerDeps) {
    this.clock = deps.clock ?? realClock;
  }

  stop(): void {
    this.stopped = true;
    if (this.timer !== null) this.clock.clearTimeout(this.timer);
    this.timer = null;
  }

  /** Something may be due. Never throws. */
  wake(): void {
    if (this.stopped) return;
    if (this.running) {
      this.again = true;
      return;
    }
    this.running = true;
    void this.run()
      .catch((error) => {
        logger.error(`Cases: asking failed: ${error}`);
        this.halt("busy", this.clock.now() + CASE_RETRY_MS[0]);
      })
      .finally(() => {
        this.running = false;
        if (this.again) {
          this.again = false;
          this.wake();
        } else void this.plan();
      });
  }

  private halt(why: "limit" | "setup" | "busy", until: number): void {
    this.haltedWhy = why;
    this.haltedUntil = until;
  }

  /** Whether the switch and the key let it ask at all. */
  private async allowed(): Promise<string | null> {
    if (!this.deps.claude()) return null;
    const { mode, firstOnAt } = await readAccount(this.deps.em());
    return mode === "off" ? null : firstOnAt;
  }

  private async plan(): Promise<void> {
    let due: number | null;
    try {
      // Off: switching it on is what wakes it again.
      due = (await this.allowed()) === null ? null : await nextDue(this.deps.em());
    } catch {
      due = this.clock.now() + CASE_RETRY_MS[0];
    }
    if (this.stopped || this.running) return;
    if (this.timer !== null) this.clock.clearTimeout(this.timer);
    this.timer = null;
    if (due === null) return;
    const wait = Math.max(due, this.haltedUntil) - this.clock.now();
    this.timer = this.clock.setTimeout(() => {
      this.timer = null;
      this.wake();
    }, Math.min(Math.max(wait, 0), LONGEST_TIMER_MS));
  }

  /** Asks about everything that is due now ({@link wake} calls it; tests do too). */
  async run(): Promise<void> {
    const { em } = this.deps;
    const firstOnAt = await this.allowed();
    if (firstOnAt === null) return;
    await noteDue(em(), firstOnAt, this.clock.now());
    while (!this.stopped) {
      const now = this.clock.now();
      const due = await claimDue(em(), now);
      if (!due) return;
      // While Claude is away, only the owner's own press is tried.
      if (now < this.haltedUntil && !due.byOwner) return askLater(em(), due.key, this.haltedWhy, this.haltedUntil);
      const stop = await this.ask(due);
      if (stop) {
        // Only the reports wait: the Discord bot asks about tickets by itself, and they have money of their own.
        if (stop === "limit" || stop === "share") this.halt("limit", nextMonth(now));
        else this.halt(stop, this.clock.now() + (stop === "setup" ? CASE_RETRY_MS.at(-1)! : CASE_RETRY_MS[Math.min(this.failures++, CASE_RETRY_MS.length - 1)]!));
        return askLater(em(), due.key, this.haltedWhy, this.haltedUntil);
      }
      this.failures = 0;
      this.haltedUntil = 0;
    }
  }

  /** Asks about one report. Answers why Claude cannot be asked now, or null when this one is dealt with. */
  private async ask(due: DueCase): Promise<UsedUp | "setup" | "busy" | null> {
    const { em } = this.deps;
    const now = this.clock.now();
    const ref = { kind: "report", id: due.reportId } as const;
    const about = await prepareQuestion(em(), ref, now);
    if (!about) return null;
    const { subject, question, names } = about;
    // Closed while it waited, or a player who sends one report after another.
    if (!due.byOwner && !subject.open) {
      await askNoMore(em(), due.key, "");
      return null;
    }
    if (!due.byOwner && (await overPlayersShare(em(), subject.player?.userid ?? null, now))) {
      await askNoMore(em(), due.key, "many");
      return null;
    }
    const before = await readCase(em(), due.key);
    const report = await readReport(em(), subject, names, due.byOwner ? (before.answer?.draft?.text ?? "") : "");
    const claude = this.deps.claude();
    if (!report) return null;
    if (!claude) return "setup";
    const put = (picture: TriagePicture | null): Promise<Asked<Answer>> => askClaude(em, claude, triageRequest(report, picture, question), answerSchema, () => this.clock.now(), { usedFor: "reports", reportId: due.reportId });

    let asked = await put(null);
    if (asked.kind === "answer" && asked.answer.needs_picture && report.hasPicture) {
      const picture = await readPicture(em(), due.reportId);
      // Without the picture its first answer still stands.
      const second = picture ? await put(picture) : null;
      if (second?.kind === "answer") asked = second;
    }
    if (asked.kind === "stop") return asked.stop;
    if (asked.kind === "unreadable") {
      if (due.attempts + 1 < CASE_ATTEMPTS && !asked.refused) {
        await askLater(em(), due.key, "unreadable", this.clock.now() + CASE_RETRY_MS[1], true);
        return null;
      }
      await em().transactional(async (tx) => {
        await askNoMore(tx, due.key, "unreadable");
        await noteKind(tx, due.reportId, null, "", now);
      });
      return null;
    }
    const { answer } = asked;
    const checked = checkCase(answer, question, names);
    const saved = await em().transactional(async (tx) => {
      // Switched off while Claude thought: nothing is kept.
      if ((await holdMode(tx)) === "off") return false;
      if (!(await saveAnswer(tx, ref, checked.answer, now))) return false;
      await noteKind(tx, due.reportId, answer, plainLine(answer.note, NOTE_MAX), now);
      return true;
    });
    if (!saved) await askNoMore(em(), due.key, "");
    else if (checked.sameAs !== null) await joinCases(em(), due.key, checked.sameAs, "claude");
    return null;
  }
}

export interface AskerStart extends AskerDeps {
  /** Hears `bym_desk`; answers its stop. `heard` also runs after each (re)connect. */
  readonly listen: (heard: (topic: string | null) => void) => () => Promise<void>;
}

const TOPICS: ReadonlySet<string | null> = new Set(["reports", "repairs", null]);

/** Starts the helper; answers its stop. */
export const startCaseAsker = (deps: AskerStart): (() => Promise<void>) => {
  logger.info(`Cases: suggestions for bug reports ${claudeApiKey() ? "set up (the dashboard switch decides)" : "off (ANTHROPIC_API_KEY not set)"}`);
  const asker = new CaseAsker(deps);
  const unlisten = deps.listen((topic) => {
    if (TOPICS.has(topic)) asker.wake();
  });
  return async () => {
    asker.stop();
    await unlisten();
  };
};
