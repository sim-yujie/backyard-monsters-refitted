/**
 * The everyday Frozen Wasteland's numbers (owner, 27 Dec 2026,
 * `docs/design/everyday-wasteland.md`): Frostmaw's Christmas map as a solo
 * goal that opens at Town Hall 7 once the event is over. Everything not here
 * (the 43 yards, their difficulty, loot and clear prizes) is the event's own
 * (`wastelandNumbers.ts`, `wastelandMap.ts`).
 */

/** A finished Town Hall of this level or more starts it. */
export const EVERYDAY_TOWN_HALL = 7;

/** The day each ring opens on, day 1 the 24 hours from the player's own portal opening: one ring a day. */
export const EVERYDAY_RING_DAYS: readonly number[] = [1, 2, 3, 4, 5];

/**
 * What stands for a run's start in the everyday chain, which has no run (its
 * raids carry it as `RaidPlan.chainRun`): no real run starts in 1970.
 */
export const EVERYDAY_RUN = 0;
