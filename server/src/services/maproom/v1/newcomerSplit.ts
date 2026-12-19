import type { EntityManager } from "@mikro-orm/postgresql";

import { Maproom } from "../../../database/models/maproom.model.js";
import type { Save } from "../../../database/models/save.model.js";
import { calculateBaseLevel } from "../../base/calculateBaseLevel.js";
import { logger } from "../../../utils/logger.js";
import { mainYardAttacksSince, recordSplit } from "./newcomerSplitStore.js";

/**
 * The newcomer split (owner's grilling, 14 Dec 2026, beta 12): a Map Room 1
 * player who lands {@link SPLIT_ATTACKS} attacks on the same newcomer within
 * {@link SPLIT_WINDOW_DAYS} days, one-sidedly, is split from them for good.
 *
 * - Newcomer: the victim's account (their main save's `createtime`) is under
 *   {@link NEWCOMER_DAYS} days old when the 3rd attack starts.
 * - One-sided: the attacker is {@link SPLIT_LEVEL_GAP} or more levels above
 *   the newcomer, and the newcomer did not attack them in those 7 days.
 * - For good: a row in `bym.mr1_split`. Each is taken off the other's
 *   neighbour list at once, and never put back: a re-search leaves them out
 *   (`getNeighbours.ts`), an attack never adds them (`registerAttacker.ts`),
 *   and the attack load refuses the pair both ways (`mr1AttackCheck.ts`) as
 *   it refuses anyone not on the list. The newcomer gets no revenge: their
 *   entry for the attacker, vengeance and all, goes with the list.
 * - Silent: nobody is told. One server log line (`mr1-newcomer-split`), and
 *   the dashboard's player page lists it (`services/admin/moderation.ts`).
 *
 * Attacks are counted as every other Map Room 1 count is (the 10 a day cap,
 * `attacksfrom`/`attacksto`, the daily quest's launch): once an attack load
 * on the main yard has passed every check and claimed the yard, which is
 * also when its `attack_logs` row is written. That attack is not stopped: it
 * is already on, and may finish.
 */

/** An account younger than this, in days, is a newcomer. */
export const NEWCOMER_DAYS = 14;
/** The attacks within the window that split a one-sided pair. */
export const SPLIT_ATTACKS = 3;
/** The window the attacks are counted in, in days. */
export const SPLIT_WINDOW_DAYS = 7;
/** How many levels above the newcomer the attacker must be. */
export const SPLIT_LEVEL_GAP = 3;

const DAY_MS = 24 * 60 * 60 * 1000;

/** What the rule looks at, at the moment an attack starts. */
export interface SplitFacts {
  /** The victim's account creation, unix seconds (main save `createtime`); 0 or less when unknown. */
  readonly victimCreatedAt: number;
  readonly attackerLevel: number;
  readonly victimLevel: number;
  /** The attacker's attacks on the victim's main yard in the window, this one included. */
  readonly attacksOnVictim: number;
  /** The victim's attacks on the attacker's main yard in the window. */
  readonly attacksBack: number;
  readonly now: Date;
}

/** Whether the victim's account is still a newcomer's at `now`. */
export const isNewcomer = (createdAt: number, now: Date): boolean =>
  createdAt > 0 && now.getTime() - createdAt * 1000 < NEWCOMER_DAYS * DAY_MS;

/** The rule itself, on facts already gathered. */
export const splitsPair = (facts: SplitFacts): boolean =>
  isNewcomer(facts.victimCreatedAt, facts.now) &&
  facts.attackerLevel - facts.victimLevel >= SPLIT_LEVEL_GAP &&
  facts.attacksOnVictim >= SPLIT_ATTACKS &&
  facts.attacksBack === 0;

type LevelSave = Pick<Save, "points" | "basevalue">;

export interface SplitAttack {
  readonly attackerId: number;
  readonly attackerSave: LevelSave;
  readonly victimId: number;
  readonly victimSave: LevelSave & Pick<Save, "createtime">;
  readonly now?: Date;
}

/**
 * Run once a Map Room 1 attack on a player's main yard has started and its
 * attack log row is written: splits the pair if this attack is the one that
 * makes it one-sided. Cheap for everyone else: the newcomer and level tests
 * come first and need no read.
 *
 * @param em - The entity manager to read and write with.
 * @param attack - Who attacks whom, with their saves.
 * @returns Whether the pair was split by this attack.
 */
export const splitOneSidedNewcomer = async (em: EntityManager, attack: SplitAttack): Promise<boolean> => {
  const now = attack.now ?? new Date();
  const attackerLevel = calculateBaseLevel(attack.attackerSave.points, attack.attackerSave.basevalue);
  const victimLevel = calculateBaseLevel(attack.victimSave.points, attack.victimSave.basevalue);
  const victimCreatedAt = Number(attack.victimSave.createtime) || 0;

  if (!isNewcomer(victimCreatedAt, now) || attackerLevel - victimLevel < SPLIT_LEVEL_GAP) return false;

  const since = new Date(now.getTime() - SPLIT_WINDOW_DAYS * DAY_MS);
  const attacksOnVictim = await mainYardAttacksSince(em, attack.attackerId, attack.victimId, since);
  if (attacksOnVictim < SPLIT_ATTACKS) return false;
  const attacksBack = await mainYardAttacksSince(em, attack.victimId, attack.attackerId, since);

  if (!splitsPair({ victimCreatedAt, attackerLevel, victimLevel, attacksOnVictim, attacksBack, now })) return false;

  const recorded = await recordSplit(em, {
    attackerId: attack.attackerId,
    victimId: attack.victimId,
    at: now,
    attacks: attacksOnVictim,
    attackerLevel,
    victimLevel,
  });

  await dropFromBothLists(em, attack.attackerId, attack.victimId);

  if (recorded) {
    logger.info("Split a Map Room 1 pair: one-sided attacks on a newcomer", {
      event: "mr1-newcomer-split",
      attackerid: attack.attackerId,
      victimid: attack.victimId,
      attacks: attacksOnVictim,
      attackerLevel,
      victimLevel,
    });
  }
  return recorded;
};

/** Takes each off the other's Map Room 1 list (the victim's vengeance on the attacker with it). */
const dropFromBothLists = async (em: EntityManager, a: number, b: number): Promise<void> => {
  const rows = await em.find(Maproom, { userid: { $in: [a, b] } });
  for (const row of rows) {
    const other = row.userid === a ? b : a;
    const kept = (row.neighbors ?? []).filter((entry) => entry.userid !== other);
    if (kept.length !== row.neighbors.length) {
      row.neighbors = kept;
      em.persist(row);
    }
  }
  await em.flush();
};

/**
 * A list with every split partner taken out.
 *
 * @param list - A Map Room 1 neighbour list.
 * @param partners - The player's split partners (`splitPartnersOf`).
 */
export const withoutSplitPartners = <T extends { userid: number }>(list: T[], partners: readonly number[]): T[] => {
  if (!partners.length) return list;
  const gone = new Set(partners);
  return list.filter((entry) => !gone.has(entry.userid));
};
