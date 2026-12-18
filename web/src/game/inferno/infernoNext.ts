/**
 * The Inferno's next part (beta 12): the bigger yard (Under Hall 7-10, more
 * Compounds, Resource Pods and Blocks, Block levels 4 and 5), Brimstone runes,
 * the level 6 Compound at 1,500, Moloch's Pit and Gobbard.
 *
 * Beta 12 ships it hidden behind the server's `INFERNO_NEXT` switch, off by
 * default, so it can be opened later without a new release (owner, 18 Dec
 * 2026, desk inferno-hide1). The server says which with `flags.infernoNext`
 * (1 or 0) on every `/base/load` and on the Inferno load; the page keeps the
 * last answer here. Off, the Inferno looks as beta 11 left it: Under Hall 6
 * and Block 3 at the top, no rune block, a level 6 Compound holds 1,820, no
 * pit and no Gobbard. The server refuses all of it on its own as well
 * (`server/src/config/InfernoConfig.ts` `next`), so this only keeps the page
 * from offering what the server would refuse.
 *
 * Off until a load says otherwise. This module imports nothing, so the test
 * setup can open it without loading the game (`src/testing/infernoNextOn.ts`).
 */

let next = false;

/** Whether the Inferno's next part is open (the last load's `flags.infernoNext`). */
export const infernoNextOn = (): boolean => next;

/**
 * Takes a load's answer: `flags.infernoNext` 1 opens it, 0 closes it. An
 * answer without the flag changes nothing.
 */
export const setInfernoNextFrom = (load: { flags?: Record<string, unknown> | null } | null | undefined): void => {
  const flag = load?.flags?.["infernoNext"];
  if (flag === undefined || flag === null) return;
  next = flag === 1 || flag === true || flag === "1";
};

/** Sets it outright, for tests and the test setup. */
export const setInfernoNext = (on: boolean): void => {
  next = on;
};

