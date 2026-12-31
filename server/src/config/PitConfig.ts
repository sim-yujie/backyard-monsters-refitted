import type { ResourceAmounts } from "../game-rules/combat/types.js";

/**
 * The Cinder Pit (beta 12, owner 5 Dec + 12 Dec 2026; numbers from the desk
 * card inferno-numbers, `review-desk/drafts/inferno-numbers.md` §6-§8):
 *
 * 1. The pit raid. At Under Hall 3 Moloch raids the Inferno yard once with
 *    a fixed army, the SAME for every player (owner 5 Dec: no scaling for
 *    bigger halls). The player WINS when at least 90% of the yard stands
 *    when the raid is over (owner 5 Dec, over the draft's 50%). A win opens
 *    the pit north of the Inferno yard. A loss changes nothing but the
 *    damage: nothing is stolen, no Shiny, the normal raid clock is not
 *    touched, and the raid comes back once the yard is repaired.
 * 2. The pit floors: designed yards fought in order from the Inferno yard,
 *    like the Descent (90% damage clears a floor; the damage and the
 *    defenders lost carry over between attacks). Each floor pays its loot
 *    once, and some floors pay a milestone.
 *
 * Change a number here and nothing else.
 */

/** The Under Hall level the pit raid comes at (draft §6). */
export const PIT_RAID_UNDER_HALL = 3;

/** The share of the yard's health that must stand when the raid is over (owner 5 Dec: 90%). */
export const PIT_RAID_WIN_SHARE = 0.9;

/** One wave of the pit raid: when it lands (seconds from the first) and what it brings. */
export interface PitRaidWave {
  readonly at: number;
  readonly army: Readonly<Record<string, number>>;
}

/**
 * The pit raid's army, every wave from the north, where the pit opens
 * (IC1 Spurtz, IC2 Zagnoid, IC3 Malphus, IC4 Valgos, IC7 Sabnox): 24
 * monsters, 520 housing space, as big as the Inferno housing a player can
 * have at Under Hall 3 (owner 13 Dec 2026, desk pit-pick2: "as big as
 * housing"): one Compound (`COMPOUND_QUANTITY` at UH3) at level 3, the most
 * UH3 allows, which houses 520 (`HOUSING_BUNKER_CAPACITY`; Housing
 * Expansion not counted).
 *
 * History: the draft (§6) had 78 monsters, 1,640 space, sized for a 50% win;
 * round 1 cut it to 320 (6 Spurtz + 3 Zagnoid / 3 Malphus + 1 Valgos / 2
 * Zagnoid + 1 Sabnox) because under the 90% rule 1,640 flattened every yard
 * tried. Round 3 keeps round 1's three-wave shape at the housing's size.
 * Every raid has its own seed, so a retry is a new fight.
 */
export const PIT_RAID_WAVES: readonly PitRaidWave[] = [
  { at: 0, army: { IC1: 9, IC2: 5 } },
  { at: 40, army: { IC3: 4, IC4: 2 } },
  { at: 80, army: { IC2: 2, IC7: 2 } },
];

/** The pit raid's size in housing space: Under Hall 3's Inferno housing (one level 3 Compound). */
export const PIT_RAID_SPACE = 520;

/** The raiders' level (draft §6: monster level 2, like a typical UH3 player's). */
export const PIT_RAID_LEVEL = 2;

/**
 * The bearing the waves come from, degrees in yard units: 270 is yard -y, the
 * top of the Yard Planner's flat view, north of the yard, where the pit is
 * (owner, 13 Dec 2026: north as the planner shows it, not the isometric view's
 * top corner).
 */
export const PIT_RAID_BEARING = 270;

/** Seconds after the last wave the raiders still standing go home, as the Inferno raids' `leave`. */
export const PIT_RAID_LEAVE_SECONDS = 180;

/** The first pit floor's base id: floors are 401, 402, … (Descent 201-213, Moloch 214-234, Wasteland 301-343). */
export const PIT_FIRST_BASEID = 401;

/**
 * How many floors are open (owner, 31 Dec 2026: the first 40, all for Under
 * Hall 4; later ones come in batches). A floor is also closed while its yard
 * file (`game-data/tribes/inferno/gauntlet/yard-NN.ts`) is missing.
 */
export const PIT_FLOORS_OPEN = 40;

/** The most floors the pit will have (owner, 31 Dec 2026: a few hundred; `DESIGNED_SLOT_MAX.gauntlet` is the same). */
export const PIT_FLOORS_MAX = 300;

/** A floor is cleared at this damage or more, as a Descent yard (`DESCENT_WIN_DAMAGE`). */
export const PIT_WIN_DAMAGE = 90;

/**
 * Each floor's loot, every resource alike (Bone, Coal, Sulfur, Magma), paid
 * once in all: what the attacks on it take, and the rest when it is cleared.
 * It rises evenly from a band's `first` floor to its `last`.
 *
 * Floors 11 to 20 pay 1.5M to 2.5M (owner, 31 Dec 2026, desk pitfloors2: "as
 * before"), more than the usual Under Hall 4 yard can store (1.57M of each), so
 * part of it is lost for most players. Floors 21 to 40 pay 2.5M to 3M (owner,
 * 31 Dec 2026). Floors 41 and up are still guesses: never less than the floor before.
 */
export const PIT_FLOOR_LOOT_BANDS: readonly { readonly upTo: number; readonly first: number; readonly last: number }[] = [
  { upTo: 5, first: 100_000, last: 200_000 },
  { upTo: 10, first: 240_000, last: 360_000 },
  { upTo: 15, first: 1_500_000, last: 1_900_000 },
  { upTo: 20, first: 2_000_000, last: 2_500_000 },
  { upTo: 40, first: 2_525_000, last: 3_000_000 },
  { upTo: 60, first: 3_025_000, last: 6_900_000 },
  { upTo: 80, first: 7_000_000, last: 9_000_000 },
  { upTo: 100, first: 9_200_000, last: 12_000_000 },
];

/** Floor `floor`'s loot (1-based), each resource, in whole 5,000s. */
export const pitFloorLoot = (floor: number): ResourceAmounts => {
  const found = PIT_FLOOR_LOOT_BANDS.findIndex((one) => floor <= one.upTo);
  const at = found < 0 ? PIT_FLOOR_LOOT_BANDS.length - 1 : found;
  const { upTo, first, last } = PIT_FLOOR_LOOT_BANDS[at]!;
  const from = (PIT_FLOOR_LOOT_BANDS[at - 1]?.upTo ?? 0) + 1;
  const each = Math.round((first + ((last - first) * (Math.min(floor, upTo) - from)) / (upTo - from)) / 5_000) * 5_000;
  return { r1: each, r2: each, r3: each, r4: each };
};

/**
 * New Inferno monster 1: GOBBARD (owner's pick, 12 Dec 2026), a siege
 * mortar that lobs magma at any building from range 240, 80 space. Wired in
 * on 13 Dec 2026 (level 1 only): stats in `game-data/stats/monsterStats.ts`,
 * the catalogue row (`pitFloor: 20`) in `web/tools/gen-monster-catalogue.mjs`,
 * the mortar in the combat rules (`GOBBARD_ID`). The unlock hook is
 * `pitMonsterUnlocks` (`services/inferno/pit.ts`): the floor 20 landing
 * (`pitLanding.ts`) unlocks IC9 in the Inferno yard's Strongbox at once.
 */
export const PIT_MONSTER_1 = { id: "IC9", name: "Gobbard" } as const;

/** What each storage milestone adds to everything the Inferno yard can store, whole percent, for good. */
export const PIT_STORAGE_PERCENT = 10;

/** One milestone: what clearing a floor pays once, besides its loot. */
export interface PitMilestone {
  readonly floor: number;
  readonly shiny: number;
  /** A new Inferno monster unlocked (its id). */
  readonly monster?: string;
  /** Inferno storage raised for good, whole percent ({@link PIT_STORAGE_PERCENT}). */
  readonly storage?: number;
}

/**
 * The milestones of the open floors (owner, 31 Dec 2026): a big reward and 100
 * Shiny every 20 floors, 50 Shiny halfway. The later ones are planned (a tower
 * at 60, a monster at 80, a Champion Gem at 100, …) and come with their floors.
 */
export const PIT_MILESTONES: readonly PitMilestone[] = [
  { floor: 10, shiny: 50 },
  { floor: 20, shiny: 100, monster: PIT_MONSTER_1.id },
  { floor: 30, shiny: 50 },
  { floor: 40, shiny: 100, storage: PIT_STORAGE_PERCENT },
];
