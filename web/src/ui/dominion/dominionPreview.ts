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

/** Two yards with monsters, for the map's move mode. */
const withArmies = (view: PracticeView): PracticeView => {
  const outpost = withOutpost(view);
  const [home] = view.armies;
  if (!home) return view;
  return {
    ...outpost,
    armies: [
      { ...home, housed: { C1: 20, C2: 12, C5: 8, C12: 7 } },
      { ...home, cell: outpost.yard!.id, kind: "outpost", housed: { C1: 5 }, capacity: 540 },
    ],
  };
};

/** The home yard after an attack: every building down. */
const withDamage = (view: PracticeView): PracticeView => {
  const yard = view.yard!;
  const hurt = Object.fromEntries(Object.values(yard.buildingdata).map(({ id }) => [id, 1]));
  return { ...view, yard: { ...yard, damage: 100, buildinghealthdata: hurt } };
};

/**
 * Monster Dominion for the layout check (`web/e2e/layout`), over the server's
 * private practice: the event yard, its map, the map in move mode, a new outpost's yard, or the damaged home yard.
 * Installed as `window.__dominionPreview(view)` in a dev build or one built
 * with VITE_LAYOUT_CHECK=1, never in a release build. Returns the way back.
 */
export const previewDominion = (view: "yard" | "map" | "move" | "outpost" | "damaged"): (() => void) => {
  let mapped = view !== "map" && view !== "move";
  const game = new Dominion("practice", async (action, revision, options) => {
    let state = await dominionPractice(action, revision, options);
    if (state.preparing) state = await dominionPractice({ kind: "start" }, state.revision, options);
    if (!mapped) {
      mapped = true;
      window.setTimeout(view === "move" ? () => game.moveMonsters(state.home, "out") : game.map, 500);
    }
    if (view === "damaged") return withDamage(state);
    if (view === "move") return withArmies(state);
    return view === "outpost" ? withOutpost(state) : state;
  });
  game.open();
  return game.leave;
};
