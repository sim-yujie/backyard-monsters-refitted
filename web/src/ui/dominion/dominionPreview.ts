import { dominionPractice } from "@/api/dominion";
import type { PracticeView } from "@/api/dominionTypes";
import { Dominion } from "./Dominion";

/** The player's first neighbour as a new outpost of theirs, with only its Outpost Hall. */
const withOutpost = (view: PracticeView): PracticeView => {
  const cell = view.cells.find(({ kind, inRange }) => kind === "wild" && inRange)!;
  const outpost = { ...cell, kind: "outpost" as const, name: view.alias, mine: true, canCapture: false, damage: 0, flinger: 0 };
  return {
    ...view,
    cells: view.cells.map(each => (each.id === cell.id ? outpost : each)),
    yard: {
      ...outpost,
      buildingdata: { 1: { id: 1, t: 112, l: 1, X: 0, Y: 0 } },
      buildinghealthdata: {},
      champion: [],
    } as unknown as PracticeView["yard"],
  };
};

/**
 * Monster Dominion for the layout check (`web/e2e/layout`), over the server's
 * private practice: the event yard, its map, or a new outpost's yard.
 * Installed as `window.__dominionPreview(view)` in a dev build or one built
 * with VITE_LAYOUT_CHECK=1, never in a release build. Returns the way back.
 */
export const previewDominion = (view: "yard" | "map" | "outpost"): (() => void) => {
  let mapped = view !== "map";
  const game = new Dominion("practice", async (action, revision, options) => {
    let state = await dominionPractice(action, revision, options);
    if (state.preparing) state = await dominionPractice({ kind: "start" }, state.revision, options);
    if (!mapped) {
      mapped = true;
      window.setTimeout(game.map, 500);
    }
    return view === "outpost" ? withOutpost(state) : state;
  });
  game.open();
  return game.leave;
};
