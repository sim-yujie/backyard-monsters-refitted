import type { EntityManager } from "@mikro-orm/core";
import type { EntityManager as SqlEntityManager } from "@mikro-orm/postgresql";
import type { AchievementStats } from "./state.js";

/**
 * Beta 13's achievements and the past (owner, 22 Dec 2026: "players who
 * already did it get theirs").
 *
 * Most of the twenty read what the main save already keeps (`evaluate.ts`
 * `deriveStats`). Five read tables whose old rows are deleted (`attack_logs`
 * after a year, `friend_help` and `friend_gift` after 90 days) or that a yard
 * action never reads (`event_progress`, `event_coins`). The migration
 * `20270120_CreateAchievementPast.ts` counted those once, for everyone, into
 * `bym.achievement_past`; {@link sqlReadPast} reads the player's row the first
 * time their record is evaluated after it (`needsPast`, `state.ts`). From
 * then on the record's own stats count.
 *
 * LOAD: one primary-key lookup per player, once.
 */

type PastStats = Pick<AchievementStats, "playerattacks" | "helps" | "gifts" | "eventsjoined" | "coinsspent">;

/** What the game had recorded of `userid` when the migration ran; null for a player with nothing (or a newer account). */
export const sqlReadPast = async (em: EntityManager, userid: number): Promise<PastStats | null> => {
  const [row] = await (em as SqlEntityManager).execute<Record<keyof PastStats, number | string>[]>(
    `SELECT playerattacks, helps, gifts, eventsjoined, coinsspent FROM bym.achievement_past WHERE userid = ?`,
    [userid]
  );
  if (!row) return null;
  return {
    playerattacks: Number(row.playerattacks),
    helps: Number(row.helps),
    gifts: Number(row.gifts),
    eventsjoined: Number(row.eventsjoined),
    coinsspent: Number(row.coinsspent),
  };
};

let read: typeof sqlReadPast = sqlReadPast;

/** Swaps the read (tests, whose entity managers have no SQL); returns the one it replaced. */
export const usePastReader = (next: typeof sqlReadPast): typeof sqlReadPast => {
  const previous = read;
  read = next;
  return previous;
};

/** {@link sqlReadPast}, or what a test put in its place. */
export const readPast: typeof sqlReadPast = (em, userid) => read(em, userid);
