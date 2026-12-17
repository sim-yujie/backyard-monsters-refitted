import type { WastelandView } from "./wastelandView.js";

/**
 * A friend's call (`GET /bm/wasteland/state?owner=`), trimmed to what a
 * helper may see (owner, 16 Dec 2026: "Don't let players see other players'
 * Frozen Wasteland ... What they can see is their own Frozen Wasteland + the
 * yard which is requested by their friends"): the called yard alone, none of
 * the friend's other yards, their throne, their own friends' calls or who
 * helped them. The run's calendar (the rings) is everyone's and stays, for the
 * called yard's ring and loot. No call: no yard. Pure.
 */
export const friendCallView = (view: WastelandView): WastelandView => {
  const called = view.call?.baseid;
  return {
    ...view,
    yards: called === undefined ? [] : view.yards.filter((yard) => yard.baseid === called),
    friendCalls: [],
    helped: [],
    throne: { cleared: false, claimed: false, claimable: false },
  };
};
