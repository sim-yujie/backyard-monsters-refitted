import type { EntityManager } from "@mikro-orm/postgresql";

import { logger } from "../../utils/logger.js";

/**
 * The server fund (owner, 15 Dec 2026): the Notice Board's News tab shows how
 * much of this month's server bill the donations cover ("$18 of $30 this
 * month — $12 short"), to encourage donations. No Patreon or Ko-fi API: the
 * owner types both numbers on the dashboard (Announcements → Server fund).
 *
 * Kept in `bym.game_setting` under {@link SETTING_KEY} as one JSON object
 * ({@link StoredServerFund}):
 *
 *   { "goal": 30, "donated": 18, "month": "2026-12" }
 *
 * - `goal`: the monthly cost in US dollars. It carries over from month to
 *   month. 0 (or no row) hides the card.
 * - `donated`: the donations the owner typed, in US dollars, for `month`.
 * - `month`: the Philippine month (`Asia/Manila`, "YYYY-MM") `donated` was
 *   typed for. A new month starts at midnight on the 1st, Philippine time:
 *   from then the game shows $0 until the owner types a new number (no
 *   carry-over of anything over the goal).
 *
 * Amounts are dollars with at most two decimals (cents).
 */

export const SETTING_KEY = "server_fund";

/** The month's clock: the owner's (Philippine time). */
export const FUND_TIME_ZONE = "Asia/Manila";

/** The biggest amount the dashboard takes, in dollars (a typo guard). */
export const MAX_AMOUNT = 100_000;

/** What the row holds. */
export interface StoredServerFund {
  readonly goal: number;
  readonly donated: number;
  /** "YYYY-MM", Philippine time; null when no donations were ever typed. */
  readonly month: string | null;
}

/** What the game gets: this month's figures, or null when the card is hidden (no goal). */
export interface ServerFundView {
  readonly goal: number;
  /** This month's donations: 0 when the stored figure is for an earlier month. */
  readonly donated: number;
  /** This month, "YYYY-MM" (Philippine time). */
  readonly month: string;
}

export const NO_FUND: StoredServerFund = { goal: 0, donated: 0, month: null };

const monthFormat = new Intl.DateTimeFormat("en-CA", { timeZone: FUND_TIME_ZONE, year: "numeric", month: "2-digit" });

/** The Philippine month of a moment, "YYYY-MM" (the 1st starts at 00:00 Manila time = 16:00 UTC the day before). */
export const fundMonth = (nowMs: number): string => {
  const parts = monthFormat.formatToParts(new Date(nowMs));
  const year = parts.find((part) => part.type === "year")?.value ?? "1970";
  const month = parts.find((part) => part.type === "month")?.value ?? "01";
  return `${year}-${month}`;
};

/** Dollars to cents and back: two decimals at most. */
const cents = (value: number): number => Math.round(value * 100) / 100;

/** An amount the row or the owner gave, or null when it is not one. */
const amountOf = (raw: unknown): number | null => {
  const value = typeof raw === "string" && raw.trim() !== "" ? Number(raw) : raw;
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0 || value > MAX_AMOUNT) return null;
  return cents(value);
};

/** The row's value, whatever it holds: a broken row hides the card rather than breaking the board. */
export const readServerFund = (raw: unknown): StoredServerFund => {
  if (!raw || typeof raw !== "object") return NO_FUND;
  const row = raw as Record<string, unknown>;
  const month = typeof row["month"] === "string" && /^\d{4}-\d{2}$/.test(row["month"]) ? row["month"] : null;
  return { goal: amountOf(row["goal"]) ?? 0, donated: month ? (amountOf(row["donated"]) ?? 0) : 0, month };
};

/** What the game shows now: this month's donations (0 after the 1st until the owner types again), or null without a goal. */
export const serverFundView = (stored: StoredServerFund, nowMs: number): ServerFundView | null => {
  if (stored.goal <= 0) return null;
  const month = fundMonth(nowMs);
  return { goal: stored.goal, donated: stored.month === month ? stored.donated : 0, month };
};

/** The dashboard's change: both numbers, typed for this month. */
export interface ServerFundChange {
  readonly goal: number;
  readonly donated: number;
}

export const parseServerFundChange = (
  body: unknown
): { ok: true; value: ServerFundChange } | { ok: false; message: string } => {
  const raw = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
  const goal = amountOf(raw["goal"]);
  const donated = amountOf(raw["donated"]);
  if (goal === null) return { ok: false, message: `The monthly cost must be a number from 0 to ${MAX_AMOUNT}.` };
  if (donated === null) return { ok: false, message: `The donations must be a number from 0 to ${MAX_AMOUNT}.` };
  return { ok: true, value: { goal, donated } };
};

/** The row as the change leaves it: the donations are this (Philippine) month's. */
export const applyServerFundChange = (change: ServerFundChange, nowMs: number): StoredServerFund => ({
  goal: change.goal,
  donated: change.donated,
  month: fundMonth(nowMs),
});

/** How long a read is reused for the game's requests (each player's News tab asks every couple of minutes). */
export const FUND_CACHE_MS = 60_000;

let cached: { value: StoredServerFund; readAt: number; updatedAt: string | null; updatedBy: number | null } | null = null;

/** Reads the row (or the last read, if under {@link FUND_CACHE_MS} old). A failed read keeps the last one, or no card. */
export const loadServerFund = async (
  em: EntityManager,
  options: { fresh?: boolean; now?: number } = {}
): Promise<{ value: StoredServerFund; updatedAt: string | null; updatedBy: number | null }> => {
  const now = options.now ?? Date.now();
  if (!options.fresh && cached && now - cached.readAt < FUND_CACHE_MS) return cached;
  try {
    const [row] = await em.execute<{ value: unknown; updated_at: Date | string | null; updated_by: number | null }[]>(
      `SELECT value, updated_at, updated_by FROM bym.game_setting WHERE key = ?`,
      [SETTING_KEY]
    );
    cached = {
      value: row ? readServerFund(row.value) : NO_FUND,
      readAt: now,
      updatedAt: row?.updated_at ? new Date(row.updated_at).toISOString() : null,
      updatedBy: row?.updated_by ?? null,
    };
  } catch (error) {
    logger.warn("Server fund not read, keeping the last figures: {error}", { error: String(error) });
    if (!cached) return { value: NO_FUND, updatedAt: null, updatedBy: null };
  }
  return cached!;
};

/** Writes the row; the game's next read shows it at once. */
export const saveServerFund = async (em: EntityManager, value: StoredServerFund, by: number, now = Date.now()): Promise<void> => {
  await em.execute(
    `INSERT INTO bym.game_setting (key, value, updated_at, updated_by) VALUES (?, ?::jsonb, now(), ?)
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now(), updated_by = EXCLUDED.updated_by`,
    [SETTING_KEY, JSON.stringify(value), by]
  );
  cached = { value, readAt: now, updatedAt: new Date(now).toISOString(), updatedBy: by };
};

/** Forgets the cached read, for tests. */
export const resetServerFundCache = (): void => {
  cached = null;
};
