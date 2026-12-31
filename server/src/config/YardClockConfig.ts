import { isSwitchOn } from "./envValues.js";

const on = (name: string): boolean => isSwitchOn(process.env[name]);

/**
 * The yard clock's switches (`docs/design/yard-clock.md` §10), each off
 * unless `on`. Off is exactly the game without it; any of them may be turned
 * on or off at any restart, in any order, without losing anything.
 */
export const yardClockConfig = {
  /** Step 2: compares the clock with today's timers and logs the counts. Changes nothing a player sees. */
  compare: on("YARD_CLOCK_COMPARE"),
  /** Step 3, the map and armies: worker badge, Flinger sight and range, Housing room, hatching (W4-W7). */
  map: on("YARD_CLOCK_MAP"),
  /** Step 3, visits and small readers: another player's yard (busy buildings without their time, `viewMask.ts`), alliance gate, Baiter test, prices, levels (W8-W10, W12, W13). */
  visits: on("YARD_CLOCK_VISITS"),
  /** Step 5: a visit under way is told what changes in the yard, at the second it does (`chat/yardGateway.ts`). Needs `visits`. */
  push: on("YARD_CLOCK_PUSH"),
  /** Step 3, the Yard Planner on the main yard: Apply and the wall batch under the lock, caught up (W3). */
  planner: on("YARD_CLOCK_PLANNER"),
  /** Step 3, attacks: an outpost caught up and paid as an attack starts, damage freezing the time left then (W1, W2). */
  attacks: on("YARD_CLOCK_ATTACKS"),
  /** Step 6: opening the main yard finishes what ended on the player's outposts too, in the one "While you were away". Needs `store`. */
  away: on("YARD_CLOCK_AWAY"),
  /** Step 4: the clock is stored on each row as it is written (`save.yardclock`), read from there, and runs the catch-up. */
  store: on("YARD_CLOCK_STORE"),
};
