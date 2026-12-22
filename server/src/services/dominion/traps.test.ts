import { expect, test } from "bun:test";

import { applyLayout } from "./blueprint.js";
import { construct, rebuildTraps } from "./construction.js";
import { armyView } from "./economy.js";
import { buildings, economySources, HOME, inspectYard, newWorld, type Site } from "./world.js";

const START = 1_900_000_000;
const TRAPS = new Set([24, 117]);

/** A home whose first five traps have fired, and the layout saved before the battle. */
const afterBattle = () => {
  const w = newWorld(START, [{ alias: "Amber Lynx", bot: false }]);
  const home = w.sites[HOME]!;
  const saved = Object.values(buildings(home)).map(b => ({ id: b.id!, x: Number(b.X), y: Number(b.Y) }));
  const fired = Object.values(home.buildings!).filter(b => TRAPS.has(b.t)).slice(0, 5);
  for (const { id } of fired) delete home.buildings![String(id)];
  home.firedTraps = fired.map(b => ({ id: b.id!, t: b.t, x: Number(b.X), y: Number(b.Y) }));
  return { w, home, saved, fired };
};
const placeOf = (home: Site, id: number) => {
  const b = home.buildings![String(id)]!;
  return { x: Number(b.X), y: Number(b.Y) };
};

test("fired home traps come back in their places, under their old numbers, for the build price", () => {
  const { w, home, saved, fired } = afterBattle();
  const shown = inspectYard(w, home, 0).firedTraps!;
  expect(shown.count).toBe(5);
  const before = { ...w.seats[0]!.economy.resources };
  expect(rebuildTraps(w, 0, home)).toBe("5 traps rebuilt.");
  expect(before.r1 - w.seats[0]!.economy.resources.r1).toBe(shown.cost.r1);
  expect(shown.cost.r1).toBeGreaterThan(0);
  expect(home.firedTraps).toBeUndefined();
  for (const { id, t } of fired) {
    expect(home.buildings![String(id)]!.t).toBe(t);
    expect(placeOf(home, id!)).toEqual((({ x, y }) => ({ x, y }))(saved.find(s => s.id === id)!));
  }
  expect(() => rebuildTraps(w, 0, home)).toThrow("No traps have fired");
});

test("a layout saved before the battle still applies and keeps the fired traps' places", () => {
  const { w, home, saved, fired } = afterBattle();
  // Swap a fired trap with one that still stands.
  const gone = saved.find(s => s.id === fired[0]!.id)!;
  const stands = saved.find(s => home.buildings![String(s.id)]?.t === fired[0]!.t)!;
  const layout = saved.map(s => s === gone ? { ...s, x: stands.x, y: stands.y } : s === stands ? { ...s, x: gone.x, y: gone.y } : s);
  applyLayout(home, layout);
  expect(placeOf(home, stands.id)).toEqual({ x: gone.x, y: gone.y });
  expect(rebuildTraps(w, 0, home)).toBe("5 traps rebuilt.");
  expect(placeOf(home, gone.id)).toEqual({ x: stands.x, y: stands.y });
  applyLayout(home, saved);
  expect(() => applyLayout(home, saved.slice(1))).toThrow("every building");
});

test("traps that can't be paid for wait for the next try", () => {
  const { w, home } = afterBattle();
  const e = w.seats[0]!.economy;
  e.resources = { r1: 0, r2: 0, r3: 0, r4: 0 };
  expect(() => rebuildTraps(w, 0, home)).toThrow("You need more resources");
  expect(home.firedTraps).toHaveLength(5);
});

test("outposts don't sell hatcheries, which would hatch nothing there", () => {
  const w = newWorld(START, [{ alias: "Amber Lynx", bot: false }]);
  const post: Site = { ...w.sites[HOME + 1]!, kind: "outpost", owner: 0, stock: undefined,
    buildings: { 1: { id: 1, t: 112, l: 1, x: -65, y: -65 }, 2: { id: 2, t: 13, l: 1, x: 200, y: 0 } } };
  w.sites[post.id] = post;
  // The one this outpost already has adds no hatchery to the queue.
  const working = () => armyView(w.seats[0]!.economy, 1, [0], economySources(w, 0)).hatcheries!.filter(h => h.working).length;
  const withPost = working();
  delete w.sites[post.id];
  expect(working()).toBe(withPost);
  const before = { ...w.seats[0]!.economy.resources };
  for (const type of [13, 16]) {
    expect(() => construct(w, 0, post, { kind: "build", cell: post.id, type, x: 300, y: 0 })).toThrow("only hatch in your Dominion Yard");
  }
  expect(() => construct(w, 0, post, { kind: "upgrade", cell: post.id, id: 2 })).toThrow("would do nothing");
  expect(w.seats[0]!.economy.resources).toEqual(before);
});
