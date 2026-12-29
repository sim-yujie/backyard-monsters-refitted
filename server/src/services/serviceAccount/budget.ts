import type { EntityManager } from "@mikro-orm/postgresql";

import { MONTHLY_LIMIT_MICROS } from "../../config/ServiceAccountConfig.js";

/**
 * The owner's $20 a month (UTC calendar month) for the bug report check and the
 * Discord bot together, kept in `bym.service_usage`.
 * The most a call can cost is reserved before it is made, and replaced by
 * what it did cost once Claude answers. A call that never says (a timeout, a
 * crash, a server error) keeps its whole reservation, so the total can be
 * too high but never too low.
 */

export const monthOf = (now: number): string => new Date(now).toISOString().slice(0, 7);

/** Any number: the lock every reservation takes, so two servers cannot both spend the last cents. */
const BUDGET_LOCK = 7_202_612;

export const spentMicros = async (em: EntityManager, now: number): Promise<number> => {
  const [row] = await em.execute<{ spent: string | null }[]>(
    `SELECT sum(coalesce(actual_micros, reserved_micros)) AS spent FROM bym.service_usage WHERE month = ?`,
    [monthOf(now)]
  );
  return Number(row?.spent ?? 0);
};

/** Reserves a call's highest cost; the usage row's id, or null when it would pass the limit (nothing is written). */
export const reserveCall = (
  em: EntityManager,
  reportId: number | null,
  micros: number,
  now: number,
  usedFor: "reports" | "discord" = "reports"
): Promise<number | null> =>
  em.transactional(async (tx) => {
    await tx.execute(`SELECT pg_advisory_xact_lock(?)`, [BUDGET_LOCK]);
    if ((await spentMicros(tx, now)) + micros > MONTHLY_LIMIT_MICROS) return null;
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
export const budgetReached = async (em: EntityManager, now: number, spent?: number): Promise<boolean> => MONTHLY_LIMIT_MICROS - (spent ?? (await spentMicros(em, now))) < TOO_LITTLE_MICROS;
