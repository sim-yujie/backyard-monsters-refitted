import { dominionPractice } from "@/api/dominion";
import type { PracticeView, YardArmy } from "@/api/dominionTypes";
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

/** An outpost with a full Housing and full queues. Without a Control Center each Hatchery has its own. */
const withArmy = (view: PracticeView, hcc: boolean): PracticeView => {
  const base = withOutpost(view);
  const yard = base.yard!;
  const built = [[15, 6], [13, 3], [13, 3], [9, 3], [22, 4], ...(hcc ? [[16, 2]] : [])] as const;
  const queue = ["C1", "C2", "C3", "C4", "C5", "C6", "C7", "C8", "C9", "C12"].map(id => ({ id, count: 20 }));
  const garrison = { C1: 40, C5: 10, C12: 1 };
  const housed = { C1: 30, C2: 25, C3: 8, C4: 6, C5: 12, C6: 5, C7: 4, C8: 3, C9: 3, C10: 2, C11: 2, C12: 3, C13: 2, C14: 2 };
  const army: YardArmy = {
    cell: yard.id, kind: "outpost", housed, capacity: 540, used: 1200, flinger: 4, range: 8, shieldUntil: 0, underAttack: false,
    hatcheries: [2, 3].map((id, at) => ({
      id, level: 3, working: true, queue: hcc ? [] : queue.slice(at * 4, at * 4 + 4), stacks: 4, size: 20,
      hatching: at ? { id: "C12", readyAt: view.now + 200 } : { id: "C1", readyAt: view.now, stalled: true as const },
    })),
    hcc: hcc ? { level: 2, working: true, queue, stacks: 10, size: 20, presets: 4 } : null,
  };
  return {
    ...base,
    yard: {
      ...yard,
      buildingdata: Object.fromEntries([[112, 1], ...built].map(([t, l], at) => {
        const id = at === 0 ? 1 : at === 1 ? 10 : at;
        return [id, { id, t, l, x: at % 3 * 120 - 120, y: Math.floor(at / 3) * 120 - 120, ...(t === 22 && { m: garrison }) }];
      })) as NonNullable<PracticeView["yard"]>["buildingdata"],
    },
    army: { ...view.army, outPresets: [[["C1", 60], ["C12", 20]], [["C5", 100]], [["C2", 200]], [["C14", 20]]] },
    armies: [...view.armies, army],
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
 * private practice: the event yard, its map, the map in move mode, a new outpost's yard, an outpost with a full army
 * ("army", or "queues" without a Control Center), or the damaged home yard.
 * Installed as `window.__dominionPreview(view)` in a dev build or one built
 * with VITE_LAYOUT_CHECK=1, never in a release build. Returns the way back.
 */
export const previewDominion = (view: "yard" | "map" | "move" | "outpost" | "army" | "queues" | "damaged"): (() => void) => {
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
    if (view === "army" || view === "queues") return withArmy(state, view === "army");
    return view === "outpost" ? withOutpost(state) : state;
  });
  game.open();
  return game.leave;
};
