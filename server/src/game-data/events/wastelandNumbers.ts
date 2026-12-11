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
 * The owner approved the ring days, the help and the loot (desk wl-numbers and
 * wl-loot-r3, 9 Dec 2026).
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
 * What a player BANKS from one of the ring's yards beaten flat (100%), each
 * of Twigs, Pebbles and Putty (owner, 9 Dec 2026, desk wl-loot-r3: "climb",
 * Goo 1.6M per 4M). In ring order: outer leaves (the outer tips) 3M, outer
 * junctions (outer forks) 5M, inner leaves (inner tips) 4M, inner junctions
 * (inner forks) 6M, the Ice Throne 8M.
 *
 * A yard's pool is set from its own layout so a flatten pays this
 * (`services/wasteland/wastelandLoot.ts`): the share each fallen building
 * takes depends on how many silos the yard has.
 */
export const WASTELAND_LOOT_EACH: readonly number[] = [3_000_000, 5_000_000, 4_000_000, 6_000_000, 8_000_000];

/** The same for Goo: 40% of {@link WASTELAND_LOOT_EACH} (1.2M, 2M, 1.6M, 2.4M, 3.2M). */
export const WASTELAND_LOOT_GOO: readonly number[] = [1_200_000, 2_000_000, 1_600_000, 2_400_000, 3_200_000];

/**
 * The level of the Krampus caged in each ring's yards (owner, 11 Dec 2026,
 * desk wasteland-wmi-yards: "Krampus in a normal Champion Cage on EVERY
 * ring"). In ring order: outer leaves (outer tips) 2, outer junctions (outer
 * forks) 4, inner leaves (inner tips) 3, inner junctions (inner forks) 5, the
 * Ice Throne 6 (the boss, `THRONE_KRAMPUS`, with his 3 crystals).
 */
export const WASTELAND_KRAMPUS_LEVELS: readonly number[] = [2, 4, 3, 5, 6];
/**
 * His crystals (power level) by ring: none in the arm yards, 3 on the Ice
 * Throne (the boss, `THRONE_KRAMPUS.powerLevel`).
 */
export const WASTELAND_KRAMPUS_CRYSTALS: readonly number[] = [0, 0, 0, 0, 3];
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
 * own, so its numbers never mix with the boss's: G7, whose numbers (level 1
 * the owner's proposal, 2-6 PROPOSED) live in `game-data/stats/championStats.ts`.
 */
export const OWNED_KRAMPUS_TYPE = 7;

/**
 * Whether the throne's Krampus can be claimed. On since the fights know an
 * owned Krampus (G7: his numbers in `game-data/stats/championStats.ts`, the
 * cage's catalogue, the fling check); off, a throne cleared is kept and the
 * claim says it comes soon.
 */
export const OWNED_KRAMPUS_READY = true;
