import type { EntityManager } from "@mikro-orm/postgresql";

import { changeBugReportTicket, MAX_OWNER_NOTES, type TicketStatus } from "../admin/bugReportsAdmin.js";
import { replyToReport } from "../admin/supportMail.js";
import { holdMode, logAction, SERVICE_ACCOUNT_ID, type Actor } from "./account.js";
import { canSend, REPLIES, type ReplyBook, type ReplyId } from "./replies.js";

/**
 * What the lead's commands with the key do to a bug report ({@link keyTicket},
 * {@link keyReply}, {@link markFixed}).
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

type Sent = "sent" | "already" | "signedOut" | "noPlayer";

/** Sends one standard reply, once per report. */
const sendReply = async (
  tx: EntityManager,
  reportId: number,
  userid: number | null,
  id: ReplyId,
  book: ReplyBook,
  now: number
): Promise<Sent> => {
  if (!canSend(book[id])) throw new Error(`Reply "${id}" is not approved`);
  if (userid === null) return "signedOut";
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
    const sent = await sendReply(tx, id, report.userid, reply, book, now);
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
    const sent = await sendReply(tx, id, report.userid, "fixed", book, now);
    await changeBugReportTicket(tx, id, { status: "fixed" }, SERVICE_ACCOUNT_ID);
    return { ok: true, summary: `Set to "Fixed". ${replyWords(sent, book, "fixed")}` };
  });
