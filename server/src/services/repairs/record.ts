import { UniqueConstraintViolationException } from "@mikro-orm/core";
import type { EntityManager } from "@mikro-orm/postgresql";
import { createHash } from "node:crypto";

import { DAY_SECONDS } from "../../config/RepairConfig.js";
import { yardRefusedErr } from "../yard/yardErrors.js";
import type { RepairChange } from "./stuck.js";

/** `bym.player_repair`: what the owner repaired for a player, and the limits counted from it. */

export type RepairKind = "stuck" | "resources" | "monsters" | "shiny" | "resetEmail" | "changeEmail" | "signOut";

/** What the owner sees before confirming. */
export interface RepairPreview {
  readonly kind: RepairKind;
  /** "Give back resources". */
  readonly title: string;
  readonly yard: string | null;
  readonly changes: readonly RepairChange[];
  /** What stays as it is, one sentence. */
  readonly same: string;
  readonly warnings: readonly string[];
  /** The text the player could be sent, for the owner to edit; null when this repair has none. */
  readonly message: string | null;
  /** The confirm sends this back: a different one means something changed since. */
  readonly seen: string;
}

/** What was handed over, for the limits. */
export interface Given {
  readonly r1?: number;
  readonly r2?: number;
  readonly r3?: number;
  readonly r4?: number;
  /** Housing space. */
  readonly space?: number;
}

export interface RepairRecord {
  readonly id: number;
  readonly userid: number;
  readonly username: string;
  readonly kind: RepairKind;
  readonly yard: string | null;
  readonly title: string;
  readonly reason: string;
  readonly message: string | null;
  readonly changes: readonly RepairChange[];
  readonly bugReportId: number | null;
  readonly ticketId: string | null;
  /** The email it sent: null for a repair that sends none. */
  readonly delivery: "waiting" | "sent" | "failed" | null;
  readonly by: number | null;
  readonly at: string;
}

/** One press of Confirm. */
export interface RepairPress {
  readonly requestId: string;
  readonly seen: string;
  readonly reason: string;
  /** What to send the player, or null for nothing. */
  readonly message: string | null;
  readonly reportId: number | null;
  readonly ticketId: string | null;
  /** The owner's account number. */
  readonly by: number;
}

const COLUMNS = `id, userid, username, kind, yard, title, reason, message, changes, bug_report_id, ticket_id, delivery, repaired_by, repaired_at`;

const viewOf = (row: Record<string, any>): RepairRecord => ({
  id: Number(row.id),
  userid: Number(row.userid),
  username: row.username,
  kind: row.kind,
  yard: row.yard,
  title: row.title,
  reason: row.reason,
  message: row.message,
  changes: typeof row.changes === "string" ? JSON.parse(row.changes) : row.changes,
  bugReportId: row.bug_report_id === null ? null : Number(row.bug_report_id),
  ticketId: row.ticket_id,
  delivery: row.delivery,
  by: row.repaired_by === null ? null : Number(row.repaired_by),
  at: new Date(row.repaired_at).toISOString(),
});

/** Names what a preview showed; only what the confirm must find unchanged goes in. */
export const seenOf = (parts: unknown): string => createHash("sha256").update(JSON.stringify(parts)).digest("hex").slice(0, 32);

export const repairByRequest = async (em: EntityManager, requestId: string): Promise<RepairRecord | null> => {
  const [row] = await em.execute<Record<string, any>[]>(`SELECT ${COLUMNS} FROM bym.player_repair WHERE request_id = ?`, [requestId]);
  return row ? viewOf(row) : null;
};

/** Thrown to leave a transaction when this press already did its work. */
export const ALREADY = "alreadyDone";
export const alreadyErr = () => yardRefusedErr(ALREADY, "This repair is already done.");
/** Something the owner was shown is different now: nothing was done. */
export const changedErr = (preview: RepairPreview) =>
  yardRefusedErr("changed", "Something changed since you looked. Nothing was done. Check it again.", { preview });

/** Under the lock: refuses a press that already did its work, and one whose preview no longer holds. */
export const checkPress = async (tx: EntityManager, press: RepairPress, preview: RepairPreview): Promise<void> => {
  if (await repairByRequest(tx, press.requestId)) throw alreadyErr();
  if (press.seen !== preview.seen) throw changedErr(preview);
};

/**
 * Writes the record, in the repair's own transaction. A report or ticket must
 * be this player's.
 */
export const recordRepair = async (
  tx: EntityManager,
  player: { userid: number; username: string },
  preview: RepairPreview,
  press: RepairPress,
  now: number,
  extra: { given?: Given; delivery?: "waiting" } = {}
): Promise<RepairRecord> => {
  const [row] = await tx.execute<Record<string, any>[]>(
    `INSERT INTO bym.player_repair (request_id, userid, username, kind, yard, title, reason, message, changes, given, bug_report_id, ticket_id, delivery, repaired_by, repaired_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?::jsonb, ?::jsonb, ?, ?, ?, ?, to_timestamp(?)) RETURNING ${COLUMNS}`,
    [
      press.requestId,
      player.userid,
      player.username,
      preview.kind,
      preview.yard,
      preview.title,
      press.reason,
      press.message,
      JSON.stringify(preview.changes),
      JSON.stringify(extra.given ?? {}),
      press.reportId,
      press.ticketId,
      extra.delivery ?? null,
      press.by,
      now,
    ]
  );
  return viewOf(row!);
};

export const setDelivery = async (em: EntityManager, id: number, delivery: "sent" | "failed"): Promise<RepairRecord> => {
  const [row] = await em.execute<Record<string, any>[]>(`UPDATE bym.player_repair SET delivery = ? WHERE id = ? RETURNING ${COLUMNS}`, [delivery, id]);
  return viewOf(row!);
};

/** Whether the report and the ticket (when given) are about this player. */
export const caseIsTheirs = async (em: EntityManager, userid: number, reportId: number | null, ticketId: string | null): Promise<boolean> => {
  if (reportId !== null) {
    const [row] = await em.execute<unknown[]>(
      `SELECT 1 FROM bym.bug_report r WHERE r.id = ?
          AND (r.userid = ? OR EXISTS (SELECT 1 FROM bym.discord_ticket d WHERE d.bug_report_id = r.id AND d.player_userid = ?))`,
      [reportId, userid, userid]
    );
    if (!row) return false;
  }
  if (ticketId !== null) {
    const [row] = await em.execute<unknown[]>(`SELECT 1 FROM bym.discord_ticket WHERE channel_id = ? AND player_userid = ?`, [ticketId, userid]);
    if (!row) return false;
  }
  return true;
};

/** A player's repairs, or those done from one report or ticket; newest first. */
export const listRepairs = async (em: EntityManager, by: { userid: number } | { reportId: number } | { ticketId: string }, limit = 50): Promise<RepairRecord[]> => {
  const [where, value] =
    "userid" in by
      ? ["userid = ?", by.userid]
      : "reportId" in by
        ? ["bug_report_id = ?", by.reportId]
        : // A ticket that is a bug is opened, and repaired from, as its bug report.
          ["ticket_id = ? OR bug_report_id = (SELECT bug_report_id FROM bym.discord_ticket WHERE channel_id = ?)", by.ticketId];
  const rows = await em.execute<Record<string, any>[]>(`SELECT ${COLUMNS} FROM bym.player_repair WHERE ${where} ORDER BY id DESC LIMIT ${limit}`, "ticketId" in by ? [value, value] : [value]);
  return rows.map(viewOf);
};

export interface GivenToday {
  readonly r1: number;
  readonly r2: number;
  readonly r3: number;
  readonly r4: number;
  readonly space: number;
  /** Every Shiny gift, from the old dashboard too. */
  readonly shiny: number;
}

/** What the player was given in the 24 hours before `now`. Read under their main yard's lock when it decides. */
export const givenToday = async (em: EntityManager, userid: number, now: number): Promise<GivenToday> => {
  const since = now - DAY_SECONDS;
  const sum = (key: string): string => `coalesce(sum((given->>'${key}')::bigint), 0) AS ${key}`;
  const [row] = await em.execute<Record<string, string>[]>(
    `SELECT ${["r1", "r2", "r3", "r4", "space"].map(sum).join(", ")},
            (SELECT coalesce(sum(amount), 0) FROM bym.shiny_award WHERE userid = ? AND awarded_at > to_timestamp(?)) AS shiny
       FROM bym.player_repair WHERE userid = ? AND repaired_at > to_timestamp(?)`,
    [userid, since, userid, since]
  );
  const of = (key: string): number => Number(row?.[key] ?? 0);
  return { r1: of("r1"), r2: of("r2"), r3: of("r3"), r4: of("r4"), space: of("space"), shiny: of("shiny") };
};

/** Whether an error is this press's own second copy, whose first copy got there before it. */
export const isSecondPress = (err: unknown): boolean => err instanceof UniqueConstraintViolationException;
