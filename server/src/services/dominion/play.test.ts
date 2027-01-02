import { expect, test } from "bun:test";

import { Tribe } from "../../enums/Tribes.js";
import { maxTrainingLevel } from "../../game-data/monsterCatalogue.js";
import { calculateTribeLevel } from "../maproom/v2/calculateTribeLevel.js";
import { practiceDropPoints } from "./layout.js";
import { play } from "./play.js";
import { DAY, HOUR } from "./rules.js";
import { advanceEconomy, buildings, distance, groundAt, HOME, newWorld, reachOf, saveBattleSite, SIZE, siteAt, STARTER, territory, wild } from "./world.js";

const start = 1_900_000_000;

test.each([false, true])("uses the same hatchery controls in private and shared worlds (shared = %p)", async (shared) => {
  const w = newWorld(start, shared ? [{ alias: "Iron Mantis", bot: false }] : undefined);
  const opened = await play(w, { kind: "open" }, start);
  const initialGoo = opened.resources.r4;
  await play(w, { kind: "hatch-preset-save", slot: 2, stacks: [["C1", 7], ["C2", 3]] }, start);
  const order = await play(w, { kind: "hatch-preset-send", slot: 2 }, start);
  const first = order.army.hatcheries?.[0];
  expect(first?.id).toBeDefined();
  expect(order.army.hatchPresets?.[2]).toEqual([["C1", 7], ["C2", 3]]);
  expect(order.hatchPresetResult).toMatchObject({ slot: 2, added: 10, requested: 10, stoppedBy: null });

  // Never cancel the replacement monster if the slot changed since it was drawn.
  await expect(play(w, { kind: "hatch-remove", hatchery: first!.id!, slot: 0, count: 1, monster: "C2" }, start))
    .rejects.toThrow("Refresh and try again");
  const cancelled = await play(w, { kind: "hatch-remove", hatchery: first!.id!, slot: 0, count: 1, monster: "C1" }, start);
  expect(cancelled.hatchRemoveResult).toMatchObject({ hatchery: first!.id, monster: "C1", removed: 1 });
  expect(cancelled.army.hatcheries?.[0]?.occupied).toBe(true);
  expect(cancelled.army.queue.slice(5).map(({ id, count }) => [id, count])).toEqual([["C1", 1], ["C2", 3]]);
  const removed = await play(w, { kind: "hatch-remove", hatchery: "hcc", slot: 2, count: 2, monster: "C2" }, start);
  expect(removed.hatchRemoveResult).toMatchObject({ hatchery: "hcc", monster: "C2", removed: 2 });
  const cleared = await play(w, { kind: "hatch-clear" }, start);
  expect(cleared.hatchClearResult?.removed).toEqual({ C1: 1, C2: 1 });
  expect(cleared.army.queue).toHaveLength(5);
  const price = order.hatchPresetResult!.cost.r4;
  const credited = [cancelled.hatchRemoveResult, removed.hatchRemoveResult, cleared.hatchClearResult]
    .reduce((sum, report) => sum + (report?.refund.r4 ?? 0), 0);
  expect(cleared.resources.r4).toBe(initialGoo - price + credited);
});

test("32 × 32 practice wraps even at a corner", () => {
  expect(distance(0, 31)).toBe(1);
  expect(distance(0, 31 * 32)).toBe(1);
  expect(distance(0, 1023)).toBe(1);
  expect(distance(HOME, HOME + 8)).toBe(8);
});

test.each([false, true])("projects and scouts ordinary MR2 tribes in previously empty cells (shared = %p)", async (shared) => {
  const w = newWorld(start, shared ? [{ alias: "Iron Mantis", bot: false }] : undefined);
  const savedSites = JSON.stringify(w.sites);
  const opening = await play(w, { kind: "open" }, start);
  const reach = reachOf(w, 0);
  const exposedLand = Array.from({ length: SIZE * SIZE }, (_, id) => id)
    .filter(id => reach(id, 2) && groundAt(id).height > 99);
  expect(opening.cells.map(({ id }) => id)).toEqual(exposedLand);
  const water = Array.from({ length: SIZE * SIZE }, (_, id) => id)
    .filter(id => reach(id, 2) && groundAt(id).height <= 99);
  expect(water.length).toBeGreaterThan(0);
  expect(opening.ground).toEqual(water.map(id => groundAt(id)));
  expect(siteAt(w, water[0]!)).toBeUndefined();
  for (const kind of ["scout", "begin-attack", "capture"] as const) {
    await expect(play(w, { kind, cell: water[0]! }, start)).rejects.toThrow();
  }
  expect(w.seats[0]!.usage).toBeUndefined();
  expect(opening.cells.find(({ id }) => id === HOME)?.kind).toBe("main");
  expect(opening.cells.find(({ id }) => id === STARTER)).toMatchObject({
    name: "Legionnaire · Training camp", level: 25,
  });
  const id = HOME + SIZE; // 4,5: (x + y) % 4 selects Kozu.
  const level = calculateTribeLevel(4, 5, Tribe.KOZU);
  expect(w.sites[id]).toBeUndefined();
  const scout = await play(w, { kind: "scout", cell: id }, start);
  expect(scout.yard).toMatchObject({ id, name: "Kozu", level, kind: "wild", damage: 0 });
  expect(Object.keys(scout.yard!.buildingdata).length).toBeGreaterThan(0);
  expect((await play(w, { kind: "refresh", inspect: id }, start)).yard?.buildingdata).toEqual(scout.yard!.buildingdata);
  expect(JSON.stringify(w.sites)).toBe(savedSites);
  const hidden = Array.from({ length: SIZE * SIZE }, (_, id) => id).find(id => !reach(id, 2))!;
  await expect(play(w, { kind: "scout", cell: hidden }, start)).rejects.toThrow("beyond your sight");
  await expect(play(w, { kind: "scout", cell: SIZE * SIZE }, start)).rejects.toThrow("beyond your sight");
});

test("can reserve combat on a previously empty tile without storing an unplayed attack's camp", async () => {
  const w = newWorld(start);
  const cell = HOME + SIZE;
  const started = await play(w, { kind: "begin-attack", cell }, start);
  expect(started.attack?.yard).toMatchObject({ id: cell, name: "Kozu", kind: "wild" });
  // Nothing is reserved until monsters land.
  expect(w.sites[cell]).toBeUndefined();
  expect(started.cells.find(({ id }) => id === cell)?.battleEndsAt).toBeUndefined();
  const attackId = started.attack!.id;
  // The open attack survives the same JSON round trip used by storage.
  const loaded = JSON.parse(JSON.stringify(w)) as typeof w;
  const finished = await play(loaded, {
    kind: "attack-progress", cell, attackId, tick: 0, events: [], finish: true,
  }, start);
  expect(finished.attacksLeft).toBe(99);
  expect(finished.yard?.id).toBe(cell);
  expect(loaded.sites[cell]).toBeUndefined();
  expect(finished.cells.find(({ id }) => id === cell)?.battleEndsAt).toBeUndefined();
});

test("a real attack on a generated Kozu camp persists the damage and repeat plan", async () => {
  const w = newWorld(start, [{ alias: "Iron Mantis", bot: false }]);
  const cell = HOME + SIZE;
  const scout = (await play(w, { kind: "scout", cell }, start)).yard!;
  const id = "C12";
  const count = 7;
  w.seats[0]!.economy.housed[id] = count;
  const [point] = practiceDropPoints(buildings(siteAt(w, cell)!), { monsters: { [id]: count } },
    { [id]: maxTrainingLevel(id) }, undefined, "wild");
  expect(point).toBeDefined();
  const attack = await play(w, { kind: "attack", cell, drops: [{ id, count, ...point! }] }, start);
  expect(attack.attacksLeft).toBe(99);
  expect(Object.values(w.seats[0]!.plans ?? {})).toMatchObject([{ cell, plan: { events: [{ kind: "fling" }] } }]);
  expect(attack.lastBattle?.yard.buildingdata).toEqual(scout.buildingdata);
  expect(w.sites[cell]).toMatchObject({ seed: 2, generated: true, level: scout.level, lastHit: start });
  expect((await play(w, { kind: "scout", cell }, start)).yard?.damage).toBe(attack.yard?.damage);
}, 10000);

test("a generated camp can be captured or respawn while legacy damaged yards keep their layouts", async () => {
  const w = newWorld(start, [{ alias: "Iron Mantis", bot: false }]);
  const cell = HOME + SIZE;
  const damaged = siteAt(w, cell)!;
  damaged.buildings = buildings(damaged);
  damaged.damage = 100;
  damaged.lastHit = start;
  saveBattleSite(w, damaged);
  const claimed = await play(w, { kind: "capture", cell }, start);
  expect(claimed.yard).toMatchObject({ id: cell, kind: "outpost", mine: true });
  expect(claimed.yard?.level).toBeUndefined();
  const vacant = HOME + 2 * SIZE + 1;
  const respawning = siteAt(w, vacant)!;
  respawning.damage = 100;
  respawning.lastHit = start;
  saveBattleSite(w, respawning);
  const legacyId = HOME + 2 * SIZE - 1;
  const legacy = {
    ...wild(legacyId, 2), lastHit: start, damage: 50,
    buildings: { "1": { id: 1, t: 14, l: 3, X: 0, Y: 0, x: 0, y: 0 } },
  };
  w.sites[legacyId] = legacy;
  const scout = await play(w, { kind: "scout", cell: legacyId }, start);
  expect(scout.yard).toMatchObject({ name: "Kozu", level: 35, buildingdata: { "1": { t: 14, l: 3 } } });
  const profile = { seed: respawning.seed, level: respawning.level };
  advanceEconomy(w, start + 12 * HOUR);
  expect(w.sites[vacant]).toBeUndefined();
  expect(siteAt(w, vacant)).toMatchObject({ ...profile, damage: 0 });
  expect(siteAt(w, cell)?.kind).toBe("outpost");
  expect((await play(w, { kind: "scout", cell: legacyId }, start + 12 * HOUR)).yard)
    .toMatchObject({ name: "Kozu", level: calculateTribeLevel(3, 6, Tribe.KOZU), damage: 0 });
});

test("one human can hatch, take the training camp, build, face a bot and repair", async () => {
  const w = newWorld(start);
  const opening = await play(w, { kind: "open" }, start);
  expect(opening.standings).toHaveLength(16);
  expect(opening.yard?.mine).toBe(true);
  expect(opening.army.housed).toEqual({});
  expect(opening.resources.r4).toBe(23_050_000);
  expect(opening.ground!.length).toBeLessThan(1024);
  expect(opening.cells.some(s => s.id === STARTER && s.inRange)).toBe(true);
  const drops = [{ id: "C12", count: 7, x: 450, y: 0 }];
  await play(w, { kind: "hatch", id: "C12", count: 7 }, start);
  const ready = await play(w, { kind: "advance", seconds: 480 }, start);
  expect(ready.army.housed.C12).toBe(7);
  await expect(play(w, { kind: "attack", cell: HOME + 8, drops }, start)).rejects.toThrow();
  const victory = await play(w, { kind: "attack", cell: STARTER, drops }, start);
  expect(victory.attacksLeft).toBe(99);
  expect(victory.yard?.canCapture).toBe(true);
  expect(victory.lastBattle?.yard.damage).toBe(0);
  expect(victory.army.housed.C12 ?? 0).toBe(0);
  const claimed = await play(w, { kind: "capture", cell: STARTER }, start);
  expect(claimed.cap).toBe(33_050_000);
  expect(claimed.yard?.kind).toBe("outpost");
  const built = await play(w, { kind: "kit", kit: 1, cell: STARTER }, start);
  expect(built.yard?.kit).toBe(1);
  expect(Object.values(built.yard!.buildingdata).every(b => Number.isFinite(b.x) && Number.isFinite(b.y))).toBe(true);
  expect(built.yard?.shieldUntil).toBe(built.now + 12 * HOUR);
  // The kit's Housing is the outpost's own.
  expect(built.army.capacity).toBe(opening.army.capacity);
  expect(built.armies.map(({ cell, capacity }) => [cell, capacity > 0])).toEqual([[HOME, true], [STARTER, true]]);
  await play(w, { kind: "hatch", id: "C12", count: 7 }, start);
  const day2 = await play(w, { kind: "advance", seconds: DAY - 480 }, start);
  expect(day2.attacksLeft).toBe(100);
  expect(day2.day).toBe(2);
  expect(day2.standings.some(p => !p.you && p.outposts > 0)).toBe(true);
  expect(territory(w, 0)).toHaveLength(1);
  const attack = await play(w, { kind: "attack", cell: HOME + 8, drops: [{ ...drops[0]!, x: 1050 }] }, start);
  expect(attack.attacksLeft).toBe(99);
  // Only the raid from here on, with an army ready for it.
  w.nextBotAt = Infinity;
  for (const slot of [1, 4, 3, 12]) w.seats[slot]!.economy.housed = { C12: 28 };
  const raid = await play(w, { kind: "advance", seconds: HOUR, inspect: HOME }, start);
  expect(raid.yard?.damage).toBe(w.sites[HOME]!.damage);
  expect(raid.lastBattle?.cell).toBe(HOME);
  const hidden = Object.values(w.sites).find(s => !raid.cells.some(c => c.id === s.id))!;
  expect((await play(w, { kind: "refresh", inspect: hidden.id }, start)).yard).toBeNull();
  expect(raid.log.some(event => event.message.includes("attacked your yard"))).toBe(true);
  const home = await play(w, { kind: "scout", cell: HOME }, start);
  expect(home.lastBattle?.cell).toBe(HOME);
  const damage = w.sites[HOME]!.damage;
  if (damage > 0) {
    const fixing = await play(w, { kind: "repair", cell: HOME }, start);
    expect(fixing.yard!.repairAt).toBeGreaterThan(w.now);
    await play(w, { kind: "advance", seconds: HOUR }, start);
    expect(w.sites[HOME]!.damage).toBe(0);
  }
}, 90000);

test("all new human and bot seats start with identical positions, and edits remain private", () => {
  const rooms = [newWorld(start), newWorld(start, [{ alias: "Rook", bot: false }, { alias: "Swift", bot: false }])];
  const coordinates = (w: ReturnType<typeof newWorld>, n: number) =>
    Object.values(buildings(w.sites[w.seats[n]!.home]!)).map(b => [b.id, b.t, b.X, b.Y, b.l, b.fort]);
  const expected = coordinates(rooms[0]!, 0);
  for (const w of rooms) {
    expect(coordinates(w, 1)).toEqual(expected);
    expect(coordinates(w, 0)).toEqual(expected);
    expect(buildings(w.sites[w.seats[1]!.home]!)).not.toBe(buildings(w.sites[w.seats[0]!.home]!));
  }
});
