/**
 * Moloch's Pit from the top down (owner, 31 Dec 2026): one table says what gets
 * stronger as players go deeper. Every column is exact and never goes down from
 * one floor to the next. The maker may only tune what is not in here: how many
 * towers, on which posts, the mix of the allowed types, walls, traps, and how
 * full the Compounds are. A row that cannot be as hard as its floors should be is the
 * owner's to change, never the maker's.
 *
 * About 300 floors in the end, forty for each Under Hall from 4 to 10 and then
 * twenty more. Only 1 to 40 are agreed; later floors are more rows.
 */
export interface Row {
  readonly from: number;
  readonly to: number;
  /** Every tower's level. */
  readonly towerLevel: number;
  /** The rune on every tower, 0 for none. */
  readonly rune: number;
  /** The types that stand on every one of these floors, and no other. */
  readonly towers: readonly number[];
  /** The Compounds' levels, the biggest first. */
  readonly compounds: readonly number[];
  /** Every defender's level. */
  readonly monsterLevel: number;
  /** How many Infernal Lab abilities the defenders have. */
  readonly lab: number;
  /** The healthy mix (`HEALTHY`): how many towers and resource buildings stand on these floors. */
  readonly mix?: Mix;
}

/** A healthy mix (owner, 31 Dec 2026): players should not complain about how many towers there are. */
export interface Mix {
  /** At most this many towers, always fewer than the resource buildings. */
  readonly towers: number;
  /** Exactly this many harvesters, spread evenly over the four types. */
  readonly resources: number;
}

const SHARPSHOOTER = 21, QUAKE = 129, BLAST = 130, MAGMA = 132;
const FOUR = [SHARPSHOOTER, BLAST, QUAKE, MAGMA] as const;

/** No type of tower makes up more of a floor's towers than this, or its even share when the floor has only two types. */
const MOST_OF_A_TYPE = 0.4;
const MOST_MAGMA = 0.25;
export const shareOf = (type: number, types: readonly number[]): number => (type === MAGMA ? MOST_MAGMA : Math.max(MOST_OF_A_TYPE, 1 / types.length));

/**
 * The new table (owner, 31 Dec 2026: "a relative healthy mix of resource and
 * towers"): fewer towers of a higher level, among more resource buildings.
 * A floor is made from it once it is in `HEALTHY_FLOORS`; the others keep the old `TABLE`.
 */
export const HEALTHY: readonly (Row & { readonly mix: Mix })[] = [
  // The Under Hall of floors 1 and 2 allows no better Compound.
  { from: 1, to: 2, towerLevel: 2, rune: 0, towers: [SHARPSHOOTER, BLAST], compounds: [2], monsterLevel: 1, lab: 0, mix: { towers: 10, resources: 16 } },
  { from: 3, to: 5, towerLevel: 2, rune: 0, towers: [SHARPSHOOTER, BLAST], compounds: [3], monsterLevel: 1, lab: 0, mix: { towers: 10, resources: 16 } },
  { from: 6, to: 10, towerLevel: 2, rune: 0, towers: [SHARPSHOOTER, BLAST, QUAKE], compounds: [3], monsterLevel: 1, lab: 0, mix: { towers: 12, resources: 18 } },
  { from: 11, to: 15, towerLevel: 3, rune: 0, towers: FOUR, compounds: [4], monsterLevel: 1, lab: 0, mix: { towers: 14, resources: 20 } },
  { from: 16, to: 20, towerLevel: 4, rune: 0, towers: FOUR, compounds: [3, 3], monsterLevel: 1, lab: 0, mix: { towers: 18, resources: 24 } },
  { from: 21, to: 25, towerLevel: 4, rune: 0, towers: FOUR, compounds: [3, 3], monsterLevel: 2, lab: 0, mix: { towers: 18, resources: 24 } },
  { from: 26, to: 30, towerLevel: 4, rune: 0, towers: FOUR, compounds: [3, 3], monsterLevel: 2, lab: 0, mix: { towers: 20, resources: 24 } },
  { from: 31, to: 35, towerLevel: 5, rune: 0, towers: FOUR, compounds: [4, 3], monsterLevel: 2, lab: 0, mix: { towers: 20, resources: 26 } },
  { from: 36, to: 40, towerLevel: 5, rune: 0, towers: FOUR, compounds: [4, 4], monsterLevel: 2, lab: 0, mix: { towers: 22, resources: 28 } },
];

/** The floors made from `HEALTHY`: five for the owner to look at first. All forty later, and then the old table goes. */
export const HEALTHY_FLOORS: readonly number[] = [5, 11, 20, 30, 40];

export const TABLE: readonly Row[] = [
  { from: 1, to: 5, towerLevel: 1, rune: 0, towers: [SHARPSHOOTER, BLAST], compounds: [2], monsterLevel: 1, lab: 0 },
  { from: 6, to: 10, towerLevel: 2, rune: 0, towers: [SHARPSHOOTER, BLAST, QUAKE], compounds: [3], monsterLevel: 1, lab: 0 },
  { from: 11, to: 15, towerLevel: 2, rune: 0, towers: FOUR, compounds: [4], monsterLevel: 1, lab: 0 },
  { from: 16, to: 20, towerLevel: 3, rune: 0, towers: FOUR, compounds: [3, 3], monsterLevel: 1, lab: 0 },
  { from: 21, to: 25, towerLevel: 3, rune: 0, towers: FOUR, compounds: [3, 3], monsterLevel: 2, lab: 0 },
  { from: 26, to: 30, towerLevel: 4, rune: 0, towers: FOUR, compounds: [3, 3], monsterLevel: 2, lab: 0 },
  { from: 31, to: 35, towerLevel: 4, rune: 0, towers: FOUR, compounds: [4, 3], monsterLevel: 2, lab: 0 },
  { from: 36, to: 40, towerLevel: 4, rune: 0, towers: FOUR, compounds: [4, 4], monsterLevel: 2, lab: 0 },
];

/** The last floor that has a row. */
export const LAST_FLOOR = TABLE.at(-1)!.to;

export const rowFor = (floor: number): Row => {
  const row = (HEALTHY_FLOORS.includes(floor) ? HEALTHY : TABLE).find((one) => floor >= one.from && floor <= one.to);
  if (!row) throw new RangeError(`floor ${floor} has no row in the table; floors go from 1 to ${LAST_FLOOR}`);
  return row;
};

/**
 * What a Compound holds, by level. The pit's own copy of the players' ladder,
 * so a change to theirs does not change finished floors.
 */
export const COMPOUND_ROOM: readonly number[] = [200, 300, 520, 640, 900, 1200];
export const roomOf = (compounds: readonly number[]): number => compounds.reduce((sum, level) => sum + (COMPOUND_ROOM[level - 1] ?? 0), 0);

/** The Under Hall a floor is built with. It must allow the row's levels, and decides the size of the town. */
const HALLS: readonly (readonly [from: number, hall: number])[] = [[1, 2], [3, 3], [6, 4], [12, 5]];
export const hallFor = (floor: number): number => HALLS.findLast(([from]) => floor >= from)![1];
