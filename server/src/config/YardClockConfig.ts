import { isSwitchOn } from "./envValues.js";

/** The yard clock's switches (`docs/design/yard-clock.md` §10), each off unless `on`. */
export const yardClockConfig = {
  /** Step 2: compares the clock with today's timers and logs the counts. Changes nothing a player sees. */
  compare: isSwitchOn(process.env.YARD_CLOCK_COMPARE),
};
