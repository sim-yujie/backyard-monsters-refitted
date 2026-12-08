/**
 * The Frozen Wasteland's numbers (owner's grilling, 8 Dec 2026; the map and
 * its rules are `wastelandMap.ts` and `services/wasteland/`). Kept here, with
 * no imports, so the event catalogue (`eventCatalogue.ts`) can read them.
 *
 * Like the chain's, these are only the PRE-FILL of a new Frostmaw run on the
 * owner's Events page and the fallback when a run does not say: the game
 * reads each run's own numbers from the stored schedule
 * (`scheduleGame.ts`, `FrostWindow`). A running run is locked.
 *
 * Every number here is PROPOSED (not yet on the owner's numbers card).
 */

/** The map's five rings, outermost first: the order they open in. */
export const WASTELAND_RING_NAMES = ["Outer leaves", "Outer junctions", "Inner leaves", "Inner junctions", "Ice Throne"] as const;

/** How many rings. */
export const WASTELAND_RINGS = WASTELAND_RING_NAMES.length;

/**
 * The day of the run each ring opens on, day 1 being the run's first 24
 * hours (owner, 8 Dec 2026: "one ring per day, by the event calendar").
 * The chain's five steps are 23 hours apart, so a player who starts on day
 * 1 has the rift on day 5 at the earliest: the outer leaves open then.
 */
export const WASTELAND_RING_DAYS: readonly number[] = [5, 6, 7, 8, 9];

/**
 * Each ring's yard loot, in percent of an Abunakki Map Room 2 level 43
 * camp's (owner, 8 Dec 2026: "arm yard loot is about the Abunakki MR2 L43
 * level"): 19.9M Twigs, 19.8M Pebbles, 19.9M Putty, 10.45M Goo.
 */
export const WASTELAND_LOOT_PERCENT: readonly number[] = [100, 100, 100, 100, 150];

/** The Abunakki camp level the loot is measured by. */
export const WASTELAND_LOOT_LEVEL = 43;

/**
 * Shiny a friend earns when their attack clears a yard of a player who called
 * for help (owner, 8 Dec 2026: "a helper gets a small Shiny reward"). Once
 * per yard per friend.
 */
export const WASTELAND_HELPER_SHINY = 5;

/** The most helps a day (UTC) one helper is paid for, however many friends call. */
export const WASTELAND_HELPS_PER_DAY = 5;

/** A yard counts as cleared at this damage or more, as every attack's win (`ATTACK.as:970`). */
export const WASTELAND_CLEAR_DAMAGE = 90;

/**
 * The owned Krampus the Ice Throne pays (owner, 8 Dec 2026: "an OWNED
 * Krampus L1, nerfed to champion par"; the raid Krampus keeps its boss
 * numbers, `game-rules/combat/wildChampions.ts` G6). A champion type of its
 * own, so its numbers never mix with the boss's: G7.
 */
export const OWNED_KRAMPUS_TYPE = 7;

/**
 * The owned Krampus at level 1, PROPOSED at champion par: between Korath's
 * level 1 (28,000 health, 2,000 damage) and Gorgo's (40,000, 1,000), with
 * the frost aura at the boss's level 1 slow. The boss at level 1 is 46,750
 * health and 2,200 damage.
 */
export const OWNED_KRAMPUS_L1 = {
  health: 30000,
  damage: 1500,
  speed: 1.3,
  range: 35,
  auraSlowPercent: 15,
} as const;

/**
 * Whether the throne's Krampus can be claimed yet. Off until the fights
 * know an owned Krampus (G7: its fight numbers, the cage, the fling check):
 * till then a throne cleared is kept, and the claim says it comes soon.
 */
export const OWNED_KRAMPUS_READY = false;
