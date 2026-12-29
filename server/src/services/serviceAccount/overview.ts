import type { EntityManager } from "@mikro-orm/postgresql";

import { claudeApiKey, MONTHLY_LIMIT_MICROS, OTHERS_LIMIT_MICROS, serviceKeyHash } from "../../config/ServiceAccountConfig.js";
import { readAccount, type Actor, type Mode } from "./account.js";
import { monthOf, readSpent, usedUp, type UsedUp } from "./budget.js";
import { canSend, REPLIES, REPLY_IDS, type ReplyId } from "./replies.js";
import { CATEGORY_WORDS, type Category } from "./rules.js";
import { UNTOUCHED } from "./reportActions.js";

/** What the dashboard's Service account page shows (`controllers/admin/serviceAccount.ts`), and the key's own state. */

export interface ServiceState {
  readonly mode: Mode;
  readonly modeChangedAt: string | null;
  readonly setup: { readonly claudeKey: boolean; readonly serviceKey: boolean };
  readonly spend: {
    readonly month: string;
    readonly usedUsd: number;
    readonly limitUsd: number;
    /** Reports and suggestions together, and the most they may use. */
    readonly othersUsd: number;
    readonly othersLimitUsd: number;
    /** Either one stops the check: `share` is the reports' and suggestions' own limit, `limit` the whole. */
    readonly reached: UsedUp | null;
  };
  readonly lastCheckAt: string | null;
  readonly lastCheckResult: string;
  /** Reports that wait for Claude. */
  readonly waiting: number;
  readonly keyLastUsedAt: string | null;
  readonly replies: readonly { readonly id: ReplyId; readonly name: string; readonly text: string; readonly approved: boolean }[];
}

export const serviceState = async (em: EntityManager, now: number): Promise<ServiceState> => {
  const account = await readAccount(em);
  const spent = await readSpent(em, now);
  const claudeKey = claudeApiKey() !== null;
  const [waits] = await em.execute<{ n: string }[]>(`SELECT count(*) AS n FROM bym.desk_case WHERE ask_state = 'waiting' AND bug_report_id IS NOT NULL`);
  return {
    mode: account.mode,
    modeChangedAt: account.modeChangedAt,
    setup: { claudeKey, serviceKey: serviceKeyHash() !== null },
    spend: {
      month: monthOf(now),
      usedUsd: spent.all / 1_000_000,
      limitUsd: MONTHLY_LIMIT_MICROS / 1_000_000,
      othersUsd: spent.others / 1_000_000,
      othersLimitUsd: OTHERS_LIMIT_MICROS / 1_000_000,
      reached: usedUp(spent),
    },
    lastCheckAt: account.lastRunAt,
    lastCheckResult: account.lastRunResult,
    waiting: Number(waits?.n ?? 0),
    keyLastUsedAt: account.keyLastUsedAt,
    replies: REPLY_IDS.map((id) => ({ id, name: REPLIES[id].name, text: REPLIES[id].text, approved: canSend(REPLIES[id]) })),
  };
};

/** A report on the page: left for the owner, or suggested. */
export interface ServiceItem {
  readonly reportId: number;
  /** The first line of the player's words. */
  readonly preview: string;
  readonly category: string | null;
  /** Why it is the owner's, or what the account would do. */
  readonly reason: string;
  /** Claude's one-line note. */
  readonly note: string;
  readonly at: string;
}

const ITEMS_MAX = 50;

/** Reports the account left for the owner (`flagged`) or made a suggestion for, while nobody has touched them; newest first. */
export const openItems = async (em: EntityManager, state: "flagged" | "suggested"): Promise<ServiceItem[]> => {
  const rows = await em.execute<
    { id: string; message: string; category: string | null; reason: string; note: string; decided_at: Date | string }[]
  >(
    `SELECT r.id, left(r.message, 400) AS message, t.category, t.reason, t.note, t.decided_at
       FROM bym.service_triage t JOIN bym.bug_report r ON r.id = t.bug_report_id
      WHERE t.state = ? AND ${UNTOUCHED} ORDER BY r.id DESC LIMIT ${ITEMS_MAX}`,
    [state]
  );
  return rows.map((row) => {
    const line = (row.message.split(/\r?\n/).find((part) => part.trim() !== "") ?? "").trim();
    return {
      reportId: Number(row.id),
      preview: line.length > 140 ? `${line.slice(0, 139)}…` : line,
      category: row.category !== null && row.category in CATEGORY_WORDS ? CATEGORY_WORDS[row.category as Category] : null,
      reason: row.reason,
      note: row.note,
      at: new Date(row.decided_at).toISOString(),
    };
  });
};

export interface LogEntry {
  readonly id: number;
  readonly at: string;
  readonly actor: Actor;
  readonly action: string;
  readonly reportId: number | null;
  readonly summary: string;
}

export const LOG_PAGE = 15;

/** The log, newest first, a page at a time. */
export const readLog = async (em: EntityManager, before?: number): Promise<{ entries: LogEntry[]; nextBefore: number | null }> => {
  const rows = await em.execute<{ id: string; at: Date | string; actor: Actor; action: string; bug_report_id: string | null; summary: string }[]>(
    `SELECT id, at, actor, action, bug_report_id, summary FROM bym.service_account_log
      ${before === undefined ? "" : "WHERE id < ?"} ORDER BY id DESC LIMIT ${LOG_PAGE + 1}`,
    before === undefined ? [] : [before]
  );
  const entries = rows.slice(0, LOG_PAGE).map((row) => ({
    id: Number(row.id),
    at: new Date(row.at).toISOString(),
    actor: row.actor,
    action: row.action,
    reportId: row.bug_report_id === null ? null : Number(row.bug_report_id),
    summary: row.summary,
  }));
  return { entries, nextBefore: rows.length > LOG_PAGE ? entries[entries.length - 1]!.id : null };
};
