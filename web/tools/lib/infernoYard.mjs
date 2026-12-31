/**
 * The bigger Inferno yard (beta 12): the Under Hall to level 10, up to four
 * Compounds, more Resource Pods, and more and stronger walls.
 *
 * Owner, 5 Dec 2026 (desk card inferno-numbers, on the draft
 * `review-desk/drafts/inferno-numbers.md`): more Compounds (their number
 * and room as the owner settled them on 31 Dec, below); Under Hall 7-9 at the draft's 11M / 14M / 17M Bone and Coal and
 * Under Hall 10 at the Town Hall's 25M, with the Town Hall 7-10 times and
 * health; Resource Pods added so the 25M can be paid (a 6th Pod at Under Hall
 * 7 and a 7th at 9: 7 x 3,840,000 + 10,000 = 26,890,000); walls at the
 * surface's prices, 260 / 280 / 300 / 320 Blocks at Under Hall 7-10, Block
 * level 4 from Under Hall 8 and level 5 from Under Hall 10.
 *
 * One source for the three generators that write these numbers out
 * (`gen-building-costs.mjs` for the cost and trait rows, `gen-combat-stats.mjs`
 * for the battle's health and Compound room, `gen-building-art.mjs` for the
 * health the yard draws), so they cannot drift apart. Each reads the Flash
 * props table first and then applies these on top, checking that Flash's
 * numbers are still the ones this was written against.
 */

/** The Under Hall's (and Town Hall's) type. */
export const UNDER_HALL = 14;

/** The Compound, Flash's Housing Bunker (`INFERNOYARDPROPS.as:5995`). */
export const COMPOUND = 128;

/** The Resource Pod, the Inferno's Storage Silo. */
export const RESOURCE_POD = 6;

/** The Block, the Inferno's wall. */
export const BLOCK = 17;

const DAY = 86_400;

/**
 * The Under Hall's new upgrades, to level 7, 8, 9 and 10: Bone and Coal each,
 * the build time (the Town Hall's, `YARD_PROPS.as:1312`) and the health at the
 * new level (the Town Hall's 300,000 to 600,000). Each needs the Under Hall at
 * the level below, as Flash's own steps do.
 */
export const UNDER_HALL_7_10 = [
  { level: 7, cost: 11_000_000, time: 6 * DAY, hp: 300_000 },
  { level: 8, cost: 14_000_000, time: 8 * DAY, hp: 400_000 },
  { level: 9, cost: 17_000_000, time: 12 * DAY, hp: 500_000 },
  { level: 10, cost: 25_000_000, time: 14 * DAY, hp: 600_000 },
];

/** The Under Hall's health at levels 1-6 as Flash has it, which the extension follows. */
export const UNDER_HALL_FLASH_HP = [4000, 8800, 20000, 42000, 94000, 200000];

/**
 * How many Compounds a yard may hold, by Under Hall level 0 to 10 (owner, 30
 * Dec 2026: a second at 4 and a third at 7; 31 Dec: a fourth at 9; the second
 * does not wait for `INFERNO_NEXT`).
 */
export const COMPOUND_QUANTITY = [0, 1, 1, 1, 2, 2, 2, 3, 3, 4, 4];

/**
 * Flash's Compound room by level (`INFERNOYARDPROPS.as:6067`), which this
 * replaces. A Compound from before the change keeps it while the yard's
 * Compounds do not hold more together (`bunkerRoom`, transferRules.ts).
 */
export const COMPOUND_FLASH_CAPACITY = [200, 300, 520, 780, 1140, 1820];

/**
 * The Compound's room by level, the same for every Compound of a yard (owner,
 * 31 Dec 2026, desk infbal1). Every Compound at its hall's best level holds
 * 1,280 / 1,800 / 2,400 / 3,600 / 4,800 at Under Hall 4 / 5 / 6 / 7 / 9.
 */
export const COMPOUND_CAPACITY = [200, 300, 520, 640, 900, 1200];

/** How many Resource Pods a yard may hold, by Under Hall level 0 to 10. */
export const RESOURCE_POD_QUANTITY = [0, 2, 2, 3, 4, 5, 5, 6, 6, 7, 7];

/** How many Blocks a yard may hold, by Under Hall level 0 to 10. */
export const BLOCK_QUANTITY = [0, 0, 30, 60, 120, 200, 220, 260, 280, 300, 320];

/**
 * The Block's new upgrades, to level 4 and 5: the surface Block's prices
 * (`YARD_PROPS.as:1722`, 200,000 and 400,000 each of Bone and Coal here), 5
 * seconds like every Block step, and the Under Hall each needs. The health
 * (18,000 and 27,000) is already Flash's (`INFERNOYARDPROPS.as:1343`).
 */
export const BLOCK_4_5 = [
  { level: 4, cost: 200_000, time: 5, hall: 8 },
  { level: 5, cost: 400_000, time: 5, hall: 10 },
];

/**
 * Where the Inferno stops while the server's `INFERNO_NEXT` switch is off:
 * beta 12 ships the bigger yard hidden (owner, 18 Dec 2026, desk
 * inferno-hide1), so the Under Hall tops out at 6 and the Block at 3, as in
 * beta 11. Written into the cost data as `INFERNO_TOPS_BEFORE_NEXT`.
 */
export const TOPS_BEFORE_NEXT = { [UNDER_HALL]: 6, [BLOCK]: 3 };

/** Whether two integer lists are the same. */
const same = (a, b) => a.length === b.length && a.every((one, i) => one === b[i]);

/**
 * The Under Hall's health ladder with levels 7-10, from Flash's six.
 *
 * @param {number[]} flash - The ladder as the props table reads.
 * @param {string} where - For the error.
 */
export const underHallHp = (flash, where) => {
  if (!same(flash, UNDER_HALL_FLASH_HP)) {
    throw new Error(`${where}: the Under Hall's hp reads [${flash}], not [${UNDER_HALL_FLASH_HP}]; re-read infernoYard.mjs`);
  }
  return [...flash, ...UNDER_HALL_7_10.map((one) => one.hp)];
};

/**
 * The Compound's room, after checking Flash's ladder is still the one it replaces.
 *
 * @param {number[]} flash - The ladder as the props table reads.
 * @param {string} where - For the error.
 */
export const compoundCapacity = (flash, where) => {
  if (!same(flash, COMPOUND_FLASH_CAPACITY)) {
    throw new Error(`${where}: the Compound's capacity reads [${flash}], not [${COMPOUND_FLASH_CAPACITY}]; re-read infernoYard.mjs`);
  }
  return [...COMPOUND_CAPACITY];
};
