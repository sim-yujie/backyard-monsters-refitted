import { isSwitchOn } from "./envValues.js";

/**
 * The Inferno's switch.
 *
 * `enabled` is the new Inferno (`docs/design/inferno.md` §3.1): the cave on
 * the main yard, the emergence raids, and every `/bm/inferno/*` route. Off
 * unless `INFERNO_ENABLED` is `on` (or `true`), so a server turns it on while
 * the Inferno is built and tested, and production waits until it ships. Read
 * on each use, so tests can flip it.
 *
 * The Flash Inferno's routes are gone (Inferno WP 7.1). What is left of it on
 * the shared routes is refused whatever this says
 * (`services/inferno/infernoGate.ts`, `refuseOldInferno`).
 */
export const infernoConfig = {
  /** True turns the new Inferno on (`INFERNO_ENABLED`); off by default. */
  get enabled(): boolean {
    return infernoEnabled();
  },
  /**
   * True turns on the Inferno's next part (`INFERNO_NEXT`); off by default.
   * Beta 12 ships with it off (owner, 18 Dec 2026, desk inferno-hide1): the
   * bigger yard (Under Hall 7-10, more Compounds, Pods and Blocks), Brimstone
   * runes, the Compound's 1,500 room and its one-time Housing Expansion
   * grant, Moloch's pit raid, the pit and its floors, and Gobbard. Off, the
   * Inferno plays as beta 11 left it (Under Hall 6 at the top, Blocks at 3,
   * no runes, a level 6 Compound holds 1,820, no pit). Read on each use, so
   * a server turns it on with a restart and tests can flip it. Sent to the
   * page as `flags.infernoNext`.
   */
  get next(): boolean {
    return infernoNextEnabled();
  },
};

/** Whether the new Inferno is on: `INFERNO_ENABLED` is `on` or `true`. */
export const infernoEnabled = (env: Record<string, string | undefined> = process.env): boolean =>
  isSwitchOn(env.INFERNO_ENABLED);

/** Whether the Inferno's next part is on: `INFERNO_NEXT` is `on` or `true`. */
export const infernoNextEnabled = (env: Record<string, string | undefined> = process.env): boolean =>
  isSwitchOn(env.INFERNO_NEXT);
