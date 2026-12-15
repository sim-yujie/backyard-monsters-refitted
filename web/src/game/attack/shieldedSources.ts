import { monstersOf } from "./attackEntry";
import type { AttackRoster, RosterSource } from "./attackTarget";

/**
 * Shielded outposts and an attack's sources (owner, 15 Dec 2026, desk card
 * pvp-war1): "Algo should account for outposts with protection and
 * deprioritise those when moving monsters before an attack. Only if its not
 * possible, throw a warning to user, then proceed with movement and attack
 * only upon user approval."
 *
 * An outpost that flings loses its damage protection, as in Flash. So a hand
 * attack leaves the player's shielded outposts in reach out of its roster
 * whenever the other yards in reach have something to send
 * ({@link rosterKeepingShields}; the server leaves them out too, `shields:
 * "keep"`), and the Attack window says so with a "Use them" button. When only
 * the shielded outposts hold anything, or the player taps "Use them", the
 * warning names them and the attack goes on only on the player's yes
 * (`ui/attack/ShieldedOutpostsWarning.ts`). Even then the server spends the
 * unshielded yards first, and only an outpost that really flung loses its
 * shield.
 */

/** Monsters a source houses, all types together. */
const housedCount = (source: RosterSource): number =>
  Object.values(monstersOf([source])).reduce((sum, count) => sum + count, 0);

/** The roster's shielded outposts that hold monsters: the ones whose shield the attack could cost. */
export const shieldedSources = (roster: Pick<AttackRoster, "sources">): RosterSource[] =>
  roster.sources.filter((source) => source.shield !== undefined && housedCount(source) > 0);

/** The roster without its shielded outposts: they sit this attack out and keep their shield. */
export const rosterKeepingShields = (roster: AttackRoster): AttackRoster => {
  if (roster.sources.every((source) => source.shield === undefined)) return roster;
  const sources = roster.sources.filter((source) => source.shield === undefined);
  return { ...roster, sources, monsters: monstersOf(sources), keepShields: true };
};

/** What the attack load says of the shields: `keep`, `use` when shielded outposts may fling, else nothing. */
export const shieldsField = (roster: Pick<AttackRoster, "sources" | "keepShields">): "keep" | "use" | undefined => {
  if (roster.keepShields) return "keep";
  return roster.sources.some((source) => source.shield !== undefined) ? "use" : undefined;
};
