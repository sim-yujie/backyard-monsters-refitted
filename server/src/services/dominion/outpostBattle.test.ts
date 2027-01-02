import { afterEach, beforeEach, expect, test } from "bun:test";

import { maxTrainingLevel } from "../../game-data/monsterCatalogue.js";
import { ALL_CAMPS, madeUpPlan, studied } from "../../testing/dominionPlans.js";
import type { AttackPlan } from "../base/autoAttack/attackPlan.js";
import { setBotBook } from "./botBook.js";
import { botTurn } from "./bots.js";
import { KIT_TARGETS, kitYard } from "./botTargets.js";
import { practiceDropPoints } from "./layout.js";
import { attackWithPlan, beginLiveAttack, closeExpiredAttacks, nextAttackExpiry, openWithPlan } from "./liveAttack.js";
import { capture, play, settleSharedWorld } from "./play.js";
import { DAY, dominionEndsAt, HOUR } from "./rules.js";
import { buildings, combatantBusy, HOME, newWorld, takeAlerts, viewWorld, wild, yardUnderAttack, type Site, type World } from "./world.js";

/**
 * An attack on an outpost whose whole plan is known from the start, as a
 * bot's: it holds the outpost until the battle would have ended, and only it.
 */

const START = 1_900_000_000;
const NOW = START + 2 * DAY;
const BOT = 1;
const OWNER = 0;
const THIRD = 2;

const post = (w: World, id: number, owner: number): Site => w.sites[id] = {
  ...wild(id, 1), kind: "outpost", owner, kit: 1, stock: undefined, buildings: kitYard(1),
};
const makeWorld = () => {
  const w = newWorld(START, ["Amber Lynx", "Bronze Newt", "Copper Wren"].map((alias, slot) => ({ alias, bot: slot === BOT })));
  w.now = w.elapsedAt = NOW;
  w.nextBotAt = START + 100 * DAY;
  for (const seat of w.seats) {
    seat.economy.lastAt = seat.economy.incomeAt = NOW;
    seat.economy.housed = { C12: 20 };
  }
  const target = post(w, w.seats[BOT]!.home + 2, OWNER);
  const other = post(w, HOME + 2, OWNER);
  return { w, target, other };
};
const planFor = (site: Site, count = 10): AttackPlan => {
  const [drop] = practiceDropPoints(buildings(site), { monsters: { C12: count } }, { C12: maxTrainingLevel("C12") }, site.health, "outpost");
  return { v: 1, tick: 30, events: [{ kind: "fling", t: 0, r: 0, monsters: { C12: count }, ...drop! }] };
};
const reread = (w: World): World => JSON.parse(JSON.stringify(w)) as World;

beforeEach(() => setBotBook([...ALL_CAMPS, ...KIT_TARGETS].map((target) => studied(target, madeUpPlan({ C12: 10 })))));
afterEach(() => setBotBook([]));

test("the outpost is under attack until the battle's own length has passed, then it settles once", async () => {
  const { w, target } = makeWorld();
  const { settlesAt } = await openWithPlan(w, BOT, target, planFor(target));
  expect(settlesAt).toBeGreaterThan(NOW + 2);
  expect(nextAttackExpiry(w)).toBe(settlesAt);
  expect(yardUnderAttack(w, target.id)).toBeDefined();
  expect(w.seats[BOT]!.usage!.attacks).toBe(1);
  expect(w.seats[BOT]!.economy.housed.C12).toBe(20);
  // Players see the longest the battle can last, as for an attack played by hand.
  const shown = viewWorld(w, target, "", OWNER).yard!.battleEndsAt!;
  expect(shown).toBeGreaterThanOrEqual(settlesAt);

  w.now = settlesAt - 1;
  await closeExpiredAttacks(w);
  expect(target.lastHit).toBe(0);
  expect(takeAlerts(w)).toEqual([]);

  w.now = settlesAt;
  await closeExpiredAttacks(w);
  await closeExpiredAttacks(w);
  expect(target.lastHit).toBe(settlesAt);
  expect(target.damage).toBeGreaterThan(0);
  expect(w.seats[BOT]!.combat).toBeUndefined();
  expect(w.seats[BOT]!.economy.housed.C12 ?? 0).toBeLessThanOrEqual(10);
  expect(w.seats[BOT]!.usage!.attacks).toBe(1);
  expect(takeAlerts(w)).toHaveLength(1);
  expect(w.seats[BOT]!.plans).toBeUndefined();
});

test("a restart in the middle changes nothing about the outcome", async () => {
  const { w, target } = makeWorld();
  const { settlesAt } = await openWithPlan(w, BOT, target, planFor(target));
  const restarted = reread(w);
  for (const world of [w, restarted]) await settleSharedWorld(world, settlesAt + 30);
  const outcome = (world: World) => ({
    damage: world.sites[target.id]!.damage, health: world.sites[target.id]!.health, lastHit: world.sites[target.id]!.lastHit,
    army: world.seats[BOT]!.economy.housed, log: world.seats[OWNER]!.log,
  });
  expect(outcome(restarted)).toEqual(outcome(w));
  expect(restarted.sites[target.id]!.lastHit).toBe(settlesAt);
});

test("only the attacked outpost is locked for its owner", async () => {
  const { w, target, other } = makeWorld();
  await openWithPlan(w, BOT, target, planFor(target));
  expect(combatantBusy(w, OWNER)).toBe(false);
  // Everything at the outpost waits.
  await expect(play(w, { kind: "kit", kit: 2, cell: target.id }, NOW, OWNER)).rejects.toThrow("under attack");
  await expect(play(w, { kind: "repair", cell: target.id }, NOW, OWNER)).rejects.toThrow("under attack");
  const [id, building] = Object.entries(target.buildings!)[3]!;
  await expect(play(w, { kind: "move", cell: target.id, id: Number(id), x: Number(building.x) + 10, y: Number(building.y) }, NOW, OWNER))
    .rejects.toThrow("under attack");
  // The rest of the empire goes on, attacks included.
  await play(w, { kind: "hatch", id: "C1", count: 1 }, NOW, OWNER);
  const camp = w.sites[HOME + 1]!;
  await attackWithPlan(w, OWNER, camp, planFor(camp, 5));
  expect(w.seats[OWNER]!.usage!.attacks).toBe(1);
  // And so can another of its yards be attacked.
  post(w, other.id + 1, THIRD);
  beginLiveAttack(w, THIRD, other);
  expect(w.seats[THIRD]!.combat).toBeDefined();
});

test("an outpost takes one attack at a time, and its monsters stay for the battle", async () => {
  const { w, target } = makeWorld();
  target.monsters = { ...target.monsters, housed: { C1: 5 } } as Site["monsters"];
  post(w, target.id + 1, THIRD);
  await openWithPlan(w, BOT, target, planFor(target));
  expect(() => beginLiveAttack(w, THIRD, target)).toThrow("already in a battle");
  await expect(openWithPlan(w, THIRD, target, planFor(target))).rejects.toThrow("already in a battle");
  // Bots and people wait alike while a battle of their own goes on.
  await expect(openWithPlan(w, BOT, w.sites[HOME + 2]!, planFor(w.sites[HOME + 2]!))).rejects.toThrow("already in a battle");
});

test("a main yard under attack keeps its owner from fighting, as before", async () => {
  const { w } = makeWorld();
  const home = w.sites[w.seats[OWNER]!.home]!;
  await openWithPlan(w, BOT, home, planFor(home)).catch(() => undefined);
  if (!yardUnderAttack(w, home.id)) {
    w.seats[BOT]!.home = home.id + 3;
    w.sites[home.id + 3] = { ...home, id: home.id + 3, owner: BOT };
    await openWithPlan(w, BOT, home, planFor(home));
  }
  expect(combatantBusy(w, OWNER)).toBe(true);
  expect(() => beginLiveAttack(w, OWNER, w.sites[HOME + 1]!)).toThrow("already in a battle");
});

test("a battle still on when the season ends is settled by then", async () => {
  const { w, target } = makeWorld();
  const end = dominionEndsAt(START);
  w.now = w.elapsedAt = end - 5;
  const { settlesAt } = await openWithPlan(w, BOT, target, planFor(target));
  expect(settlesAt).toBeLessThanOrEqual(end);
  await settleSharedWorld(w, end + HOUR);
  expect(w.seats[BOT]!.combat).toBeUndefined();
  expect(target.lastHit).toBeLessThanOrEqual(end);
});

test("an outpost that stands open can't be claimed while it is under attack", async () => {
  const { w, target } = makeWorld();
  post(w, target.id + 1, THIRD);
  Object.assign(w.seats[THIRD]!.economy.resources, { r1: 1e8, r2: 1e8, r3: 1e8, r4: 1e8 });
  await openWithPlan(w, BOT, target, planFor(target));
  Object.assign(target, { damage: 95, grant: THIRD, lastHit: NOW });
  expect(() => capture(w, THIRD, target)).toThrow("battle");
  expect(target.owner).toBe(OWNER);
});

test("camps still settle at once, and nothing else does", async () => {
  const { w, target } = makeWorld();
  await expect(attackWithPlan(w, BOT, target, planFor(target))).rejects.toThrow("Only an attack on a camp");
  const camp = w.sites[w.seats[BOT]!.home + 1]!;
  await attackWithPlan(w, BOT, camp, planFor(camp));
  expect(camp.lastHit).toBe(NOW);
  expect(w.seats[BOT]!.combat).toBeUndefined();
});

test("a bot does nothing else during its battle, and comes back once it is over", async () => {
  const { w, target } = makeWorld();
  Object.assign(w.seats[BOT]!.economy.resources, { r1: 3e7, r2: 3e7, r3: 3e7, r4: 3e7 });
  // Nothing else to attack: the book knows only outposts.
  setBotBook(KIT_TARGETS.map((kit) => studied(kit, planFor(target))));
  await botTurn(w, { slot: BOT, at: w.now });
  const seat = w.seats[BOT]!;
  if (!seat.combat || seat.combat.view.cell !== target.id) return expect(seat.usage?.attacks).toBe(1);
  const { at, cell } = seat.errand!;
  expect(cell).toBe(target.id);
  expect(at).toBeGreaterThan(seat.combat.settlesAt!);
  const before = JSON.stringify(seat);
  await botTurn(w, { slot: BOT, at: w.now });
  expect(JSON.stringify(seat)).toBe(before);
});

