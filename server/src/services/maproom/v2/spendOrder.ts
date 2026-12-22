/**
 * Which of a player's yards pays for an attack first, and which shields it
 * costs (owner, 15 Dec 2026, desk card pvp-war1; the rules are in
 * `shieldedYards.ts`). Pure, so Monster Dominion's own worlds use it too.
 */

/** Whether a yard's damage protection runs at `now` (server seconds). */
export const isShieldUp = (protectedUntil: unknown, now: number): boolean => Number(protectedUntil) > now;

/**
 * The order an attack spends its sources in: the main yard first, then the
 * outposts without a shield, then the shielded ones, each group in the order
 * given.
 *
 * @param items - The sources.
 * @param idOf - Each one's base id.
 * @param mainBaseid - The player's main yard.
 * @param shielded - Whether a base id's shield runs now.
 */
export const spendOrder = <T>(
  items: readonly T[],
  idOf: (item: T) => string,
  mainBaseid: string,
  shielded: (baseid: string) => boolean
): T[] => {
  const rank = (item: T): number => {
    const baseid = idOf(item);
    if (baseid === mainBaseid) return 0;
    return shielded(baseid) ? 2 : 1;
  };
  return items
    .map((item, index) => ({ item, index, rank: rank(item) }))
    .sort((one, other) => one.rank - other.rank || one.index - other.index)
    .map(({ item }) => item);
};

/** True when `counts` holds at least one monster. */
export const gaveAny = (counts: Readonly<Record<string, number>> | undefined): boolean =>
  Object.values(counts ?? {}).some((count) => count > 0);
