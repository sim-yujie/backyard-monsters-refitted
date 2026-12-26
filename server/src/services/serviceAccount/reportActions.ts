import type { EntityManager } from "@mikro-orm/postgresql";

import { MAX_REPORT_AGE_MS, REPLY_GAP_MS } from "../../config/ServiceAccountConfig.js";
import { changeBugReportTicket, MAX_OWNER_NOTES, type TicketStatus } from "../admin/bugReportsAdmin.js";
import { replyToReport } from "../admin/supportMail.js";
import { holdMode, logAction, SERVICE_ACCOUNT_ID, type Actor } from "./account.js";
import { canSend, REPLIES, type ReplyBook, type ReplyId } from "./replies.js";
import { CATEGORY_WORDS, type Decision } from "./rules.js";

/**
 * What the service account does to a bug report: the check's decision
 * ({@link applyDecision}) and the lead's commands with the key
 * ({@link keyTicket}, {@link keyReply}, {@link markFixed}).
 *
 * Each is one transaction that holds the switch and the report's row, so the
 * status, the note, the player's mail, the history and the log are all
 * written or none is. The dashboard's own changes lock the same row
 * (`changeBugReportTicket`, `replyToReport`), so the owner is always seen
 * either wholly before or wholly after.
 */

/**
 * SQL: the owner (or anyone) has not touched report `r`. Any status, note,
 * message, gift or history line means it is the owner's.
 */
export const UNTOUCHED = `r.status = 'new' AND r.status_changed_at IS NULL AND r.owner_notes = '' AND r.notes_changed_at IS NULL
  AND r.mail_thread_id IS NULL
  AND NOT EXISTS (SELECT 1 FROM bym.bug_report_change c WHERE c.bug_report_id = r.id)
  AND NOT EXISTS (SELECT 1 FROM bym.shiny_award a WHERE a.bug_report_id = r.id)`;

const day = (now: number): string => new Date(now).toISOString().slice(0, 10);

/** The notes with a dated line of ours after them. The owner's words are never cut: a full box gets nothing more. */
const withNote = (notes: string, note: string, now: number): string => {
  const line = `[Service account, ${day(now)}] ${note}`;
  const joined = notes === "" ? line : `${notes}\n${line}`;
  return joined.length <= MAX_OWNER_NOTES ? joined : notes;
};

type Sent = "sent" | "already" | "recent" | "signedOut" | "noPlayer";

/**
 * Sends one standard reply, once per report. The check also leaves a player
 * alone who had an automatic reply in the last day (`gap`).
 */
const sendReply = async (
  tx: EntityManager,
  reportId: number,
  userid: number | null,
  id: ReplyId,
  book: ReplyBook,
  now: number,
  gap: boolean
): Promise<Sent> => {
  if (!canSend(book[id])) throw new Error(`Reply "${id}" is not approved`);
  if (userid === null) return "signedOut";
  if (gap) {
    // Two reports of one player handled at once would each miss the other's reply.
    await tx.execute(`SELECT pg_advisory_xact_lock(hashtext('service_reply'), ?)`, [userid]);
    const [recent] = await tx.execute<{ found: number }[]>(
      `SELECT 1 AS found FROM bym.service_reply s JOIN bym.bug_report b ON b.id = s.bug_report_id
        WHERE b.userid = ? AND s.sent_at > ? LIMIT 1`,
      [userid, new Date(now - REPLY_GAP_MS)]
    );
    if (recent) return "recent";
  }
  const [fresh] = await tx.execute<{ template: string }[]>(
    `INSERT INTO bym.service_reply (bug_report_id, template, sent_at) VALUES (?, ?, ?)
     ON CONFLICT DO NOTHING RETURNING template`,
    [reportId, id, new Date(now)]
  );
  if (!fresh) return "already";
  const outcome = await replyToReport(tx, reportId, book[id].text, SERVICE_ACCOUNT_ID, Math.floor(now / 1000));
  if (outcome === "sent") return "sent";
  await tx.execute(`DELETE FROM bym.service_reply WHERE bug_report_id = ? AND template = ?`, [reportId, id]);
  return outcome === "signedOut" ? "signedOut" : "noPlayer";
};

const NOT_SENT: Readonly<Record<Exclude<Sent, "sent">, string>> = {
  already: "This reply was sent before, so it was not sent again.",
  recent: "The player had an automatic reply in the last day, so none was sent.",
  signedOut: "The player was signed out, so there is nobody to reply to.",
  noPlayer: "The player's account is gone, so there is nobody to reply to.",
};

const replyWords = (sent: Sent, book: ReplyBook, id: ReplyId): string =>
  sent === "sent" ? `Sent the reply "${book[id].name}".` : NOT_SENT[sent];

interface ReportRow {
  source: string;
  userid: number | null;
  status: TicketStatus;
  owner_notes: string;
  untouched: boolean;
}

const lockReport = async (tx: EntityManager, id: number): Promise<ReportRow | null> => {
  const [row] = await tx.execute<ReportRow[]>(
    `SELECT r.source, r.userid, r.status, r.owner_notes, (${UNTOUCHED}) AS untouched FROM bym.bug_report r WHERE r.id = ? FOR UPDATE OF r`,
    [id]
  );
  return row ? { ...row, userid: row.userid === null ? null : Number(row.userid) } : null;
};

/* ── The 3-hourly check ─────────────────────────────────────────────── */

export type ApplyOutcome =
  | "applied"
  | "suggested"
  | "flagged"
  /** The owner got there first; nothing was done. */
  | "skipped"
  /** The switch is off, or the report was already handled; nothing was done. */
  | "stopped";

/** Carries out (or, on suggest only, records) what was decided for a claimed report. `replied`: a reply went out. */
export const applyDecision = (
  em: EntityManager,
  id: number,
  decided: Decision,
  now: number,
  book: ReplyBook = REPLIES
): Promise<{ outcome: ApplyOutcome; replied: boolean }> =>
  em.transactional(async (tx) => {
    const done = (outcome: ApplyOutcome, replied = false) => ({ outcome, replied });
    const mode = await holdMode(tx);
    if (mode === "off") return done("stopped");
    const report = await lockReport(tx, id);
    const [claim] = await tx.execute<{ state: string }[]>(
      `SELECT state FROM bym.service_triage WHERE bug_report_id = ? FOR UPDATE`,
      [id]
    );
    if (!report || claim?.state !== "pending") return done("stopped");

    const finish = async (state: "suggested" | "applied" | "flagged" | "skipped", decision: Decision | null, reason: string) => {
      const acts = decision?.kind === "act" ? decision : null;
      await tx.execute(
        `UPDATE bym.service_triage SET state = ?, category = ?, status = ?, template = ?, reason = ?, note = ?, decided_at = ?
          WHERE bug_report_id = ?`,
        [state, decision?.category ?? null, acts?.status ?? null, acts?.reply ?? null, reason, decision?.note ?? "", new Date(now), id]
      );
    };
    const log = (action: string, summary: string) => logAction(tx, { actor: "check", action, reportId: id, summary, now });

    if (!report.untouched) {
      await finish("skipped", null, "You had already dealt with it.");
      await log("skipped", "Left alone: you had already dealt with it.");
      return done("skipped");
    }

    // On suggest only the wording may still wait for approval; when on, such a report is the owner's.
    const decision: Decision =
      decided.kind === "act" && decided.reply && mode === "on" && !canSend(book[decided.reply])
        ? { kind: "owner", category: decided.category, reason: `The reply "${book[decided.reply].name}" is not approved yet.`, note: decided.note }
        : decided;

    if (decision.kind === "owner") {
      await finish("flagged", decision, decision.reason);
      await log("flagged", `Left for you. ${decision.reason}`);
      return done("flagged");
    }

    const kind = `Sorted as ${CATEGORY_WORDS[decision.category]}.`;
    const status = decision.status === "working" ? "working" : null;
    if (mode === "suggest") {
      const would = [status ? 'set it to "Working"' : null, decision.reply ? `send "${book[decision.reply].name}"` : null].filter(Boolean).join(" and ");
      await finish("suggested", decision, `Would ${would}.`);
      await log("suggested", `${kind} Would ${would}. Nothing was changed.`);
      return done("suggested");
    }

    const sent = decision.reply ? await sendReply(tx, id, report.userid, decision.reply, book, now, true) : null;
    await changeBugReportTicket(
      tx,
      id,
      { ...(status && { status }), notes: withNote(report.owner_notes, decision.note || kind, now) },
      SERVICE_ACCOUNT_ID
    );
    const words = [status ? 'Set to "Working".' : null, sent && decision.reply ? replyWords(sent, book, decision.reply) : null].filter(Boolean).join(" ");
    await finish("applied", decision, words);
    await log("applied", `${kind} ${words}`);
    return done("applied", sent === "sent");
  });

/** Reports the check may take now, oldest first: sent in the game (Discord's are read by the Discord bot), new since it was first switched on, recent, untouched and not taken. */
export const waitingReports = async (em: EntityManager, firstOnAt: string, now: number, limit: number): Promise<number[]> => {
  const rows = await em.execute<{ id: string }[]>(
    `SELECT r.id FROM bym.bug_report r
       LEFT JOIN bym.service_triage t ON t.bug_report_id = r.id
      WHERE r.created_at >= ? AND r.created_at > ? AND r.source = 'game' AND ${UNTOUCHED}
        AND (t.bug_report_id IS NULL OR (t.state = 'pending' AND t.claimed_until <= ?))
      ORDER BY r.id LIMIT ?`,
    [new Date(firstOnAt), new Date(now - MAX_REPORT_AGE_MS), new Date(now), limit]
  );
  return rows.map((row) => Number(row.id));
};

/* ── The lead's commands ────────────────────────────────────────────── */

export type KeyRefusal =
  | "switchedOff"
  | "suggestOnly"
  | "notFound"
  | "ownerStatus"
  | "closed"
  | "notApproved"
  | "alreadySent"
  | "signedOut"
  | "noPlayer"
  | "notesFull"
  /** From a Discord ticket: the owner answers it there, and closes it. */
  | "fromDiscord";

export type KeyResult = { readonly ok: true; readonly summary: string } | { readonly ok: false; readonly reason: KeyRefusal };

const refused = (reason: KeyRefusal): KeyResult => ({ ok: false, reason });

/** Runs one command on a locked report while the switch is on. */
const command = (
  em: EntityManager,
  id: number,
  action: string,
  now: number,
  run: (tx: EntityManager, report: ReportRow) => Promise<KeyResult>
): Promise<KeyResult> =>
  em.transactional(async (tx) => {
    const mode = await holdMode(tx);
    if (mode !== "on") return refused(mode === "off" ? "switchedOff" : "suggestOnly");
    const report = await lockReport(tx, id);
    if (!report) return refused("notFound");
    const result = await run(tx, report);
    if (result.ok) await logAction(tx, { actor: "key" satisfies Actor, action, reportId: id, summary: result.summary, now });
    return result;
  });

const STATUS_WORDS: Readonly<Record<TicketStatus, string>> = { new: "New", working: "Working", fixed: "Fixed", wontfix: "Won't fix" };

/** Whether the report's status was last set by someone other than the service account. */
const ownerSetStatus = async (tx: EntityManager, id: number): Promise<boolean> => {
  const [last] = await tx.execute<{ changed_by: number | null }[]>(
    `SELECT changed_by FROM bym.bug_report_change WHERE bug_report_id = ? AND new_status IS NOT NULL ORDER BY id DESC LIMIT 1`,
    [id]
  );
  return last !== undefined && last.changed_by !== SERVICE_ACCOUNT_ID;
};

/** Sets a status (never "fixed": see {@link markFixed}) and adds a note. A status the owner set stays. */
export const keyTicket = (
  em: EntityManager,
  id: number,
  change: { status?: Exclude<TicketStatus, "fixed">; note?: string },
  now: number
): Promise<KeyResult> =>
  command(em, id, "ticket", now, async (tx, report) => {
    const status = change.status !== undefined && change.status !== report.status ? change.status : undefined;
    if (status && (await ownerSetStatus(tx, id))) return refused("ownerStatus");
    const notes = change.note ? withNote(report.owner_notes, change.note, now) : undefined;
    if (notes === report.owner_notes) return refused("notesFull");
    await changeBugReportTicket(tx, id, { ...(status && { status }), ...(notes !== undefined && { notes }) }, SERVICE_ACCOUNT_ID);
    const words = [status ? `Set to "${STATUS_WORDS[status]}".` : null, notes !== undefined ? "Added a note." : null].filter(Boolean).join(" ");
    return { ok: true, summary: words || "Nothing to change." };
  });

/** Sends one approved standard reply (never "fixed"). */
export const keyReply = (
  em: EntityManager,
  id: number,
  reply: Exclude<ReplyId, "fixed">,
  now: number,
  book: ReplyBook = REPLIES
): Promise<KeyResult> =>
  command(em, id, "reply", now, async (tx, report) => {
    if (report.source === "discord") return refused("fromDiscord");
    if (!canSend(book[reply])) return refused("notApproved");
    const sent = await sendReply(tx, id, report.userid, reply, book, now, false);
    if (sent === "sent") return { ok: true, summary: replyWords(sent, book, reply) };
    return refused(sent === "already" ? "alreadySent" : sent === "noPlayer" ? "noPlayer" : "signedOut");
  });

/**
 * After a patch is live: sets a report the team is working on to Fixed and
 * tells its player, together. Running it again does nothing. A report the
 * owner closed another way stays as it is.
 */
export const markFixed = (em: EntityManager, id: number, now: number, book: ReplyBook = REPLIES): Promise<KeyResult> =>
  command(em, id, "fixed", now, async (tx, report) => {
    if (report.source === "discord") return refused("fromDiscord");
    if (report.status === "fixed") {
      if (await ownerSetStatus(tx, id)) return refused("closed");
      return { ok: true, summary: "Already marked fixed. Nothing was changed or sent again." };
    }
    if (report.status === "wontfix") return refused("closed");
    if (!canSend(book.fixed)) return refused("notApproved");
    const sent = await sendReply(tx, id, report.userid, "fixed", book, now, false);
    await changeBugReportTicket(tx, id, { status: "fixed" }, SERVICE_ACCOUNT_ID);
    return { ok: true, summary: `Set to "Fixed". ${replyWords(sent, book, "fixed")}` };
  });
