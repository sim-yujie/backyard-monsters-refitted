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

/**
 * The map's five rings, outermost first: the order they open in, and the
 * order they get harder in (owner, 11 Dec 2026). Their names in the game:
 * Drift (the 18 outer leaves), Gate (the 6 outer junctions), Hollow (the 12
 * inner leaves), Keep (the 6 inner junctions) and the Ice Throne.
 */
export const WASTELAND_RING_NAMES = ["Drift", "Gate", "Hollow", "Keep", "Ice Throne"] as const;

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
 * Goo 1.6M per 4M), rising ring by ring as the rings get harder (owner, 11
 * Dec 2026, merge card wasteland-r2: "loot=rise"): Drift 3M, Gate 4M,
 * Hollow 5M, Keep 6M, the Ice Throne 8M.
 *
 * A yard's pool is set from its own layout so a flatten pays this
 * (`services/wasteland/wastelandLoot.ts`): the share each fallen building
 * takes depends on how many silos the yard has.
 */
export const WASTELAND_LOOT_EACH: readonly number[] = [3_000_000, 4_000_000, 5_000_000, 6_000_000, 8_000_000];

/** The same for Goo: 40% of {@link WASTELAND_LOOT_EACH} (1.2M, 1.6M, 2M, 2.4M, 3.2M). */
export const WASTELAND_LOOT_GOO: readonly number[] = [1_200_000, 1_600_000, 2_000_000, 2_400_000, 3_200_000];

/**
 * The level of the Krampus caged in each ring's yards (owner, 11 Dec 2026:
 * "Krampus in a normal Champion Cage on EVERY ring", one level more each ring
 * in): Drift 2, Gate 3, Hollow 4, Keep 5, the Ice Throne 6 (the boss,
 * `THRONE_KRAMPUS`, with his 3 crystals).
 */
export const WASTELAND_KRAMPUS_LEVELS: readonly number[] = [2, 3, 4, 5, 6];
/**
 * His crystals (power level) by ring: none in the arm yards, 3 on the Ice
 * Throne (the boss, `THRONE_KRAMPUS.powerLevel`).
 */
export const WASTELAND_KRAMPUS_CRYSTALS: readonly number[] = [0, 0, 0, 0, 3];

/** One group of buildings that stand at the same levels, ring by ring. */
export interface WastelandLevelGroup {
  /** The group in words, as the editor shows it ("Cannon/Sniper"). */
  readonly name: string;
  /** Its building types; `null` for every other building that takes a ring level (the last group). */
  readonly types: readonly number[] | null;
  /** Its level in each ring, Drift first; held to each type's own top level. */
  readonly levels: readonly number[];
  /** Its fortification in each ring, Drift first; only for a type that can be fortified (the main yard's fortify ladders). */
  readonly fortification: readonly number[];
}

/**
 * The level and fortification of each group of buildings, ring by ring
 * (owner, 11 Dec 2026, after finding the Wasteland "way too hard"):
 *
 * > Monster Bunker level 1, 2, 3, 4, 5.
 * > Tesla, Laser, Aerial Defense Tower, Railgun: 4, 4+F1, 6+F2, 6+F3, 8+F4.
 * > Cannon Tower, Sniper Tower: 4, 5+F1, 6+F2, 7+F3, 8+F4.
 *
 * Quake and Magma Towers, where they stay normal towers, 2 to 6 with no
 * fortification (the lead's proposal; the owner may change it). Every other
 * building that takes a ring level (the harvesters and the Storage Silo)
 * keeps Drift 6 ... the Ice Throne 10, and every other building that can be
 * fortified (the Town Hall, the Storage Silo) Drift 0 ... the Ice Throne 4.
 * The Spurtz cannons count as the Cannon (they have one level). The frost
 * towers stand at the ring's toughness (1-5, `wastelandMap.ts`); the bunker
 * defenders' levels are {@link WASTELAND_BUNKER_RINGS}.
 *
 * | group                      | Drift | Gate  | Hollow | Keep  | Ice Throne |
 * |----------------------------|-------|-------|--------|-------|------------|
 * | Cannon/Sniper              | 4     | 5+F1  | 6+F2   | 7+F3  | 8+F4       |
 * | Tesla/Laser/Aerial/Railgun | 4     | 4+F1  | 6+F2   | 6+F3  | 8+F4       |
 * | Quake/Magma                | 2     | 3     | 4      | 5     | 6          |
 * | Bunker                     | 1     | 2     | 3      | 4     | 5          |
 * | harvesters/silos (the rest)| 6     | 7     | 8      | 9     | 10         |
 * | (Silo, Town Hall fortify)  | F0    | F1    | F2     | F3    | F4         |
 */
export const WASTELAND_LEVEL_GROUPS: readonly WastelandLevelGroup[] = [
  { name: "Cannon/Sniper", types: [20, 21, 136, 137, 151], levels: [4, 5, 6, 7, 8], fortification: [0, 1, 2, 3, 4] },
  { name: "Tesla/Laser/Aerial/Railgun", types: [25, 23, 115, 118], levels: [4, 4, 6, 6, 8], fortification: [0, 1, 2, 3, 4] },
  { name: "Quake/Magma", types: [129, 132], levels: [2, 3, 4, 5, 6], fortification: [0, 0, 0, 0, 0] },
  { name: "Bunker", types: [22], levels: [1, 2, 3, 4, 5], fortification: [0, 0, 0, 0, 0] },
  { name: "harvesters/silos", types: null, levels: [6, 7, 8, 9, 10], fortification: [0, 1, 2, 3, 4] },
];

/** The group a building of `type` stands in ({@link WASTELAND_LEVEL_GROUPS}): its own, or the last. */
export const wastelandLevelGroup = (type: number): WastelandLevelGroup =>
  WASTELAND_LEVEL_GROUPS.find((group) => group.types?.includes(type)) ?? WASTELAND_LEVEL_GROUPS[WASTELAND_LEVEL_GROUPS.length - 1]!;

/**
 * Shiny a friend earns when their attack on a yard of a player who called for
 * help deals at least {@link WASTELAND_HELPER_MIN_DAMAGE} points of damage
 * (owner, 8 Dec 2026: "a helper gets a small Shiny reward"; 12 Dec 2026:
 * "helpers earn shiny if they deal at least 20% damage [...] Each yard pays a
 * given helper once. Yes max 25 shiny a day"). Once per yard per friend. The
 * clear no longer pays a helper: since 13 Dec 2026 only the caller can clear
 * (a helper's attack stops at 89%, `wasteland.ts` `HELPER_MAX_DAMAGE`).
 */
export const WASTELAND_HELPER_SHINY = 5;

/**
 * The most helps a day (UTC) one helper is paid for, however many friends
 * call (owner, 12 Dec 2026: "Reduce to max 3 rewards. So a player can get
 * max 15 shiny a day"): 3 x 5 = 15 Shiny a day at most.
 */
export const WASTELAND_HELPS_PER_DAY = 3;

/**
 * The damage, in percentage points of the yard, a helper's attack must add
 * itself to earn {@link WASTELAND_HELPER_SHINY} (owner, 12 Dec 2026:
 * "helpers earn shiny if they deal at least 20% damage"). This attack's own
 * share: the yard's damage at the fight's end less the damage earlier attacks
 * left, not the yard's total.
 */
export const WASTELAND_HELPER_MIN_DAMAGE = 20;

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

/** One ring's bunker defenders: the monsters its Monster Bunkers hold, and their level ("top": each one's highest). */
export interface WastelandBunkerRing {
  readonly monsters: readonly string[];
  readonly level: number | "top";
}

/**
 * What the Monster Bunkers of each ring's yards hold (owner, 11 Dec 2026,
 * merge card wasteland-r2: "add monsters to the bunkers appropriate to their
 * rings. Outer ring weaker monsters and inner rings higher level"). Defaults
 * the owner may still tweak. Each bunker is filled to its capacity at its
 * (ring-evened) level with a mix of these, the same mix every visit to the
 * same yard (`services/wasteland/wastelandBunkers.ts`); levels are held to each
 * monster's own top level. The bunkers' own levels are {@link WASTELAND_LEVEL_GROUPS}
 * (Drift 1 ... the Ice Throne 5).
 *
 * Each defender fights with the highest Monster Lab rank it could have at its
 * level (owner, 11 Dec 2026: "give them the highest lab abilities they can get
 * at those levels"): rank N needs monster level N+1 (`services/yard/lab.ts`),
 * so rank 1 on Drift, 2 on Gate, 3 from Hollow in, held to the monster's own
 * top rank, for every monster that has a lab ability.
 *
 * - Drift: Pokey, Octo-ooze, Bolt, Fink, Eye-ra (C1-C5), level 2
 * - Gate: C1-C8 (adds Ichi, Bandito, Fang), level 3
 * - Hollow: C3-C10 (adds Brain, Crabatron), level 4
 * - Keep: C6-C12 and C17 (adds Project X, D.A.V.E., Slimeattikus), level 5
 * - Ice Throne: C9-C13 and C17 (adds Wormzer), each at its top level
 */
export const WASTELAND_BUNKER_RINGS: readonly WastelandBunkerRing[] = [
  { monsters: ["C1", "C2", "C3", "C4", "C5"], level: 2 },
  { monsters: ["C1", "C2", "C3", "C4", "C5", "C6", "C7", "C8"], level: 3 },
  { monsters: ["C3", "C4", "C5", "C6", "C7", "C8", "C9", "C10"], level: 4 },
  { monsters: ["C6", "C7", "C8", "C9", "C10", "C11", "C12", "C17"], level: 5 },
  { monsters: ["C9", "C10", "C11", "C12", "C13", "C17"], level: "top" },
];

/** What clearing one yard pays the map's owner, on top of its loot. */
export interface WastelandClearPrize {
  readonly glimmers: number;
  readonly shiny: number;
}

/**
 * The prize for clearing a yard of each ring, paid once per yard per run to
 * the player whose map it is (owner, 11 Dec 2026, merge card wasteland-r2:
 * "grant glimmer the fringe nodes and shiny for inner"; then "145 per map too
 * generous": Hollow 1, Keep 3, Ice Throne 10 Shiny, 40 a full map). Defaults
 * the owner may still change:
 *
 * - Drift 10 Glimmers, Gate 15 Glimmers (270 a map, the event coins);
 * - Hollow 1 Shiny, Keep 3 Shiny, the Ice Throne 10 Shiny (on top of the
 *   owned Krampus).
 *
 * A friend helping on it earns the helper's Shiny ({@link WASTELAND_HELPER_SHINY})
 * and nothing more (`services/wasteland/wastelandFight.ts`).
 */
export const WASTELAND_CLEAR_PRIZES: readonly WastelandClearPrize[] = [
  { glimmers: 10, shiny: 0 },
  { glimmers: 15, shiny: 0 },
  { glimmers: 0, shiny: 1 },
  { glimmers: 0, shiny: 3 },
  { glimmers: 0, shiny: 10 },
];
