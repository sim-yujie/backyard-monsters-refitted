import { expect, test } from "bun:test";

import { applyLayout } from "./blueprint.js";
import { construct, rebuildTraps } from "./construction.js";
import { armiesView } from "./armies.js";
import { buildings, HOME, inspectYard, newWorld, type Site } from "./world.js";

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

test("outposts sell two Hatcheries, then a Control Center to level 2, and a Juicer, as in Map Room 2", () => {
  const w = newWorld(START, [{ alias: "Amber Lynx", bot: false }]);
  const post: Site = { ...w.sites[HOME + 1]!, kind: "outpost", owner: 0, stock: undefined,
    buildings: { 1: { id: 1, t: 112, l: 1, x: -65, y: -65, X: -65, Y: -65 }, 2: { id: 2, t: 15, l: 1, x: 200, y: 0, X: 200, Y: 0 } } };
  w.sites[post.id] = post;
  const { resources } = w.seats[0]!.economy;
  /** Builds on the first free spot, so only the limits can refuse. */
  const buy = (type: number) => {
    for (let x = -600; x <= 600; x += 100) for (let y = -400; y <= 400; y += 100) {
      try { return construct(w, 0, post, { kind: "build", cell: post.id, type, x, y }); }
      catch (error) { if (!/already built|outside|edge|plot/i.test((error as Error).message)) throw error; }
    }
    throw new Error("no free spot");
  };
  const upgrade = (id: number) => construct(w, 0, post, { kind: "upgrade", cell: post.id, id });
  const idsOf = (type: number) => Object.values(post.buildings!).filter(b => b.t === type).map(b => b.id);
  Object.assign(resources, { r1: 2e7, r2: 2e7, r3: 2e7 });
  expect(() => buy(16)).toThrow("needs other buildings");
  buy(13);
  buy(13);
  expect(() => buy(13)).toThrow();
  buy(16);
  expect(armiesView(w, 0)[1]).toMatchObject({ cell: post.id, hcc: { level: 1, stacks: 7, size: 20 }, hatcheries: [{ working: true }, { working: true }] });
  for (const id of idsOf(13)) { upgrade(id); upgrade(id); }
  upgrade(idsOf(16)[0]!);
  expect(() => upgrade(idsOf(16)[0]!)).toThrow();
  buy(9);
  expect(armiesView(w, 0)[1]!.hcc).toMatchObject({ level: 2, stacks: 10, size: 20, presets: 4 });
});
