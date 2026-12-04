import { flingRoomAt } from "../../../game-rules/combat/index.js";
import { flingerLevelsNow } from "../../yard/flingerLevelsNow.js";

/**
 * The fling room an attack starts with (patch 10.1, owner 4 Dec 2026): one
 * fling carries what the highest Flinger among the attacker's yards that
 * reach the target holds (`flingRoomAt`: 500, 1,000, 1,750, 2,250).
 *
 * - Map Room 2 (a player's yard, a wild camp, an outpost): the yards whose
 *   own Flinger reaches the target, which the attack's roster sums
 *   (`catchUpArmiesForAttack`, `entryHoused`).
 * - Map Room 1 (tribes, neighbours) and the event yards: the main yard's.
 *
 * Each Flinger counts at its level as of now (`flingerLevelsNow`): an
 * upgrading one at the level it has (as in Flash), a damaged one at its level,
 * one on its first build at 0 (no room). The Inferno keeps its own Flinger.
 */

/** The slice of the attacker's main save the room falls back on. */
export interface FlingRoomMain {
  readonly baseid: string;
  /** The stored `flinger` column, read when the yard's own Flinger cannot be. */
  readonly flinger?: number | null;
}

/**
 * The highest Flinger level of `yards`, as of now, or undefined when none
 * can be read. The main yard falls back on its stored column, as the range
 * check does (`ownYardsInReach`).
 *
 * @param main - The attacker's main yard.
 * @param yards - The yards the attack can fling from; the main yard alone when empty.
 */
export const flingerLevelOfYards = async (
  main: FlingRoomMain,
  yards: readonly string[]
): Promise<number | undefined> => {
  const asked = yards.length > 0 ? yards : [main.baseid];
  const levels = await flingerLevelsNow(asked);
  let best: number | undefined;
  for (const baseid of asked) {
    const read = levels.get(baseid);
    const level = read ?? (baseid === main.baseid ? (main.flinger ?? undefined) : undefined);
    if (typeof level !== "number" || !Number.isFinite(level)) continue;
    best = Math.max(best ?? 0, level);
  }
  return best;
};

/**
 * The room to mint into the attack session (`AttackSession.flingRoom`), or
 * undefined when no Flinger level could be read: the session then holds
 * none and the attack is held to 2,250, as before 10.1 (`flingRoomOf`), so a
 * yard whose Flinger cannot be read is never refused for it.
 *
 * @param main - The attacker's main yard.
 * @param yards - The yards the attack can fling from (the session's
 *   `entryHoused` keys); the main yard alone when empty.
 */
export const flingRoomAtStart = async (
  main: FlingRoomMain,
  yards: readonly string[]
): Promise<number | undefined> => {
  const level = await flingerLevelOfYards(main, yards);
  return level === undefined ? undefined : flingRoomAt(level);
};
