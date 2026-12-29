import type { EntityManager } from "@mikro-orm/postgresql";

import { MONTHLY_LIMIT_MICROS, OTHERS_LIMIT_MICROS } from "../../config/ServiceAccountConfig.js";

/**
 * The owner's $20 a month (UTC calendar month) for the bug report check and the
 * Discord bot together, kept in `bym.service_usage`. Reports and suggestions
 * may use $15 of it together; tickets may use whatever is left.
 * The most a call can cost is reserved before it is made, and replaced by
 * what it did cost once Claude answers. A call that never says (a timeout, a
 * crash, a server error) keeps its whole reservation, so the total can be
 * too high but never too low.
 */

/** `discord`: suggestions, and every call of the Discord bot before migration 20270216. */
export type UsedFor = "reports" | "discord" | "tickets";

/** Which limit is used up: `share` is the $15 for everything but tickets, `limit` the whole $20. */
export type UsedUp = "share" | "limit";

export const monthOf = (now: number): string => new Date(now).toISOString().slice(0, 7);

export const nextMonth = (now: number): number => {
  const day = new Date(now);
  return Date.UTC(day.getUTCFullYear(), day.getUTCMonth() + 1, 1);
};

/** Any number: the lock every reservation takes, so two servers cannot both spend the last cents. */
const BUDGET_LOCK = 7_202_612;

export interface Spent {
  /** Everything under the $20. */
  readonly all: number;
  /** Everything that is not about a ticket. */
  readonly others: number;
}

export const readSpent = async (em: EntityManager, now: number): Promise<Spent> => {
  const [row] = await em.execute<{ spent: string | null; others: string | null }[]>(
    `SELECT sum(coalesce(actual_micros, reserved_micros)) AS spent,
            sum(coalesce(actual_micros, reserved_micros)) FILTER (WHERE used_for <> 'tickets') AS others
       FROM bym.service_usage WHERE month = ?`,
    [monthOf(now)]
  );
  return { all: Number(row?.spent ?? 0), others: Number(row?.others ?? 0) };
};

export const spentMicros = async (em: EntityManager, now: number): Promise<number> => (await readSpent(em, now)).all;

/** Reserves a call's highest cost; the usage row's id, or the limit it would pass (nothing is written). */
export const reserveCall = (
  em: EntityManager,
  reportId: number | null,
  micros: number,
  now: number,
  usedFor: UsedFor = "reports"
): Promise<number | UsedUp> =>
  em.transactional(async (tx) => {
    await tx.execute(`SELECT pg_advisory_xact_lock(?)`, [BUDGET_LOCK]);
    const { all, others } = await readSpent(tx, now);
    if (all + micros > MONTHLY_LIMIT_MICROS) return "limit";
    if (usedFor !== "tickets" && others + micros > OTHERS_LIMIT_MICROS) return "share";
    const [row] = await tx.execute<{ id: string }[]>(
      `INSERT INTO bym.service_usage (at, month, bug_report_id, reserved_micros, used_for) VALUES (?, ?, ?, ?, ?) RETURNING id`,
      [new Date(now), monthOf(now), reportId, micros, usedFor]
    );
    return Number(row!.id);
  });

/** Records how a reserved call ended. `actual` null keeps the reservation as its cost. */
export const settleCall = async (
  em: EntityManager,
  id: number,
  outcome: string,
  actual: { micros: number; input: number; output: number } | null
): Promise<void> => {
  await em.execute(
    `UPDATE bym.service_usage SET outcome = ?, actual_micros = ?, input_tokens = ?, output_tokens = ? WHERE id = ?`,
    [outcome, actual?.micros ?? null, actual?.input ?? null, actual?.output ?? null, id]
  );
};

/** Below this much left, no call fits any more: a plain report reserves about $0.20. */
const TOO_LITTLE_MICROS = 250_000;

/** What is used up: `limit` stops tickets too, `share` only the rest. */
export const usedUp = ({ all, others }: Spent): UsedUp | null =>
  MONTHLY_LIMIT_MICROS - all < TOO_LITTLE_MICROS ? "limit" : OTHERS_LIMIT_MICROS - others < TOO_LITTLE_MICROS ? "share" : null;

/** The limit a report or a suggestion meets first. */
export const nearestLimit = ({ all, others }: Spent): UsedUp => (MONTHLY_LIMIT_MICROS - all < OTHERS_LIMIT_MICROS - others ? "limit" : "share");

export const USED_UP_WORDS: Readonly<Record<UsedUp, string>> = {
  limit: `This month's $${MONTHLY_LIMIT_MICROS / 1e6} for Claude is used up. It goes on by itself next month.`,
  share: `This month's $${OTHERS_LIMIT_MICROS / 1e6} for reports and suggestions is used up. It goes on by itself next month. Discord tickets are still read.`,
};
