/**
 * The player a neighbour map (Map Room 1's or the Inferno's) should open with
 * picked, by their yard's id: the attack list's Revenge (beta 13). Taken once,
 * as Map Room 2's `mapFocus.ts` is, so it never comes back on a later visit.
 */
let wanted: string | null = null;

export const setYardFocus = (baseid: string): void => {
  wanted = baseid;
};

export const takeYardFocus = (): string | null => {
  const baseid = wanted;
  wanted = null;
  return baseid;
};
