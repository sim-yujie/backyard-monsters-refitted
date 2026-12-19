import { Save } from "../../../database/models/save.model.js";
import type { User } from "../../../database/models/user.model.js";
import { BaseType } from "../../../enums/Base.js";
import { postgres } from "../../../server.js";

/**
 * Shielded outposts and an attack's sources (owner, 15 Dec 2026, desk card
 * pvp-war1).
 *
 * An outpost that flings in an attack loses its damage protection, as in
 * Flash. The web client used to list every own yard in range as a source,
 * and the server dropped the shield of each one it listed, even those that
 * flung nothing. Now:
 *
 * - The server spends what was flung from the main yard first (its shield
 *   is gone with any attack anyway), then from the outposts without a
 *   shield, and from a shielded outpost only when the others cannot pay
 *   ({@link spendOrder}).
 * - Only a yard that actually gave a monster loses its shield
 *   (`settleAttackArmies`, `finaliseAttack.ts`), whatever the client listed.
 * - An attack started with `shields: "keep"` never flings from a shielded
 *   outpost at all: they are left out of its roster (`catchUpArmiesForAttack`).
 * - Smart moving and Repeat attack gather their army into unshielded yards
 *   first (`shieldAwarePlan`), and only when that cannot work do they name
 *   the shielded outposts it would take: smart moving asks the player, Repeat
 *   attack refuses (`autoAttack.ts`).
 */

/** Whether a yard's damage protection runs at `now` (server seconds). */
export const isShieldUp = (protectedUntil: unknown, now: number): boolean => Number(protectedUntil) > now;

/** A shielded outpost in reach, as the warnings name it. */
export interface ShieldedYard {
  readonly baseid: string;
  readonly x: number;
  readonly y: number;
  /** When its shield ends, server seconds. */
  readonly ends: number;
}

/**
 * The player's own outposts among `baseids` whose shield runs now, with where
 * each sits. The main yard is never one: any attack ends its shield.
 *
 * @param user - The player, with their main save populated.
 * @param baseids - Their yards to look at (the ones in reach of a cell).
 * @param now - Server seconds.
 * @returns By base id, in `baseids` order.
 */
export const shieldedOutpostsAmong = async (
  user: User,
  baseids: readonly string[],
  now: number
): Promise<Map<string, ShieldedYard>> => {
  const mainSave = user.save!;
  const ids = baseids.filter((baseid) => baseid !== mainSave.baseid);
  const found = new Map<string, ShieldedYard>();
  if (ids.length === 0) return found;
  const rows = (await postgres.em.find(
    Save,
    { baseid: { $in: ids }, saveuserid: user.userid },
    { fields: ["baseid", "type", "protected"] as never, disableIdentityMap: true }
  )) as Save[];
  const byId = new Map(rows.map((row) => [String(row.baseid), row]));
  for (const baseid of ids) {
    const row = byId.get(baseid);
    if (!row || row.type !== BaseType.OUTPOST || !isShieldUp(row.protected, now)) continue;
    const entry = (mainSave.outposts ?? []).find(([, , id]) => String(id) === baseid);
    found.set(baseid, { baseid, x: Number(entry?.[0] ?? 0), y: Number(entry?.[1] ?? 0), ends: Number(row.protected) });
  }
  return found;
};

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
