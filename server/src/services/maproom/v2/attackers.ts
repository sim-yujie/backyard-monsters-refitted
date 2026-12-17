import type { EntityManager } from "@mikro-orm/postgresql";

/**
 * Which of `ownerIds` have ever attacked `userid` (`bym.attack_logs`,
 * `defender_userid = userid`), for the red "attacked you" plate on the Map
 * Room 2 map. No time window, the same rule as the fog of war's revealed
 * attackers (`docs/design/fog-of-war.md` §3.4): once an attacker, always one.
 * An outpost attack logs the owner's main yard as defender, so those count.
 *
 * Each attacker once, as plain rows (it read one entity per attack), from the
 * `(defender_userid, attacker_userid)` index alone.
 */
export const attackersAmong = async (
  em: EntityManager,
  userid: number,
  ownerIds: number[],
): Promise<Set<number>> => {
  const others = [...new Set(ownerIds)].filter((id) => id !== userid);
  if (others.length === 0) return new Set();
  const marks = others.map(() => "?").join(", ");
  const rows = await em.execute<{ attacker_userid: number }[]>(
    `SELECT DISTINCT attacker_userid FROM bym.attack_logs WHERE defender_userid = ? AND attacker_userid IN (${marks})`,
    [userid, ...others],
  );
  return new Set(rows.map((row) => Number(row.attacker_userid)));
};
