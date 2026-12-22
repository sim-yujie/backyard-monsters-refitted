import { describe, expect, test } from "bun:test";

import { housingSpace, maxTrainingLevel } from "../../game-data/monsterCatalogue.js";
import { queuedProduction } from "../monsters/transferRules.js";
import { kitBuildings, starterKit } from "../yard/starterKit.js";
import { adoptArmies, armiesView, housedIn, ownYards } from "./armies.js";
import { practiceDropPoints } from "./layout.js";
import { closeExpiredAttacks } from "./liveAttack.js";
import { play } from "./play.js";
import { DAY, HOUR } from "./rules.js";
import { buildings, HOME, newWorld, STARTER, viewWorld, wild, type World } from "./world.js";

const START = 1_900_000_000;
const DAVE = "C12";

/**
 * A world as it was stored with one pooled army per seat: the home Hatcheries
 * numbered 1 to 5, and nothing on the outposts.
 */
const pooledWorld = (shared: boolean, kits: readonly number[], housed: Record<string, number>, queue: Record<string, unknown> = {}): World => {
  const w = newWorld(START, shared ? ["Amber Lynx", "Bronze Newt"].map(alias => ({ alias, bot: false })) : undefined);
  w.now = w.elapsedAt = START + DAY;
  // Quiet rivals, so that only the test touches the army.
  w.nextBotAt = w.raidAt = START + 100 * DAY;
  for (const seat of w.seats) {
    Object.assign(seat.economy, { lastAt: w.now, incomeAt: w.now, housed: {}, monsters: { housed: {}, h: Array(5).fill(["", 0, []]), hid: [1, 2, 3, 4, 5], hstage: Array(5).fill(0), hcc: [], hcount: 5 } });
  }
  kits.forEach((kit, index) => {
    const id = HOME + 40 + index;
    w.sites[id] = { ...wild(id, 1), kind: "outpost", owner: 0, kit, buildings: kit ? kitBuildings(starterKit(kit)!, "shiny", {}).buildingdata : {} };
  });
  Object.assign(w.seats[0]!.economy, { housed });
  Object.assign(w.seats[0]!.economy.monsters, { housed, ...queue });
  delete w.armyVersion;
  return JSON.parse(JSON.stringify(w)) as World;
};

/** Every monster a seat owns: housed anywhere, hatching or waiting. */
const owned = (w: World, slot = 0): Record<string, number> => {
  const total: Record<string, number> = {};
  for (const site of w.armyVersion ? ownYards(w, slot) : [w.sites[w.seats[slot]!.home]!]) {
    const blob = site.kind === "main" ? w.seats[slot]!.economy.monsters : site.monsters;
    for (const counts of [housedIn(w, site), queuedProduction(blob)]) {
      for (const [id, count] of Object.entries(counts)) total[id] = (total[id] ?? 0) + count;
    }
  }
  return total;
};
const QUEUE = {
  h: [[DAVE, 900, [], 6], ["C1", 0, [], 6], ["", 0, []], ["C5", 40, [], 6], ["", 0, []]], hstage: [1, 2, 0, 1, 0], hcc: [[DAVE, 3, 6], ["C1", 17, 6]],
};

describe.each([["practice", false], ["shared", true]])("a pooled army in a %s world", (_, shared) => {
  test.each([
    ["idle", [1, 3], {}, {}],
    ["hatching", [1, 3], { C1: 4 }, QUEUE],
    ["no outposts", [], { [DAVE]: 13 }, QUEUE],
    ["full", [1, 0, 2, 3], { [DAVE]: 17, C1: 12, IC5: 3 }, QUEUE],
    ["over capacity", [1], { [DAVE]: 20, C5: 9 }, QUEUE],
    ["many outposts", Array(12).fill(1), { [DAVE]: 33 }, QUEUE],
  ] as const)("keeps every monster: %s", async (_name, kits, housed, queue) => {
    const w = pooledWorld(shared, [...kits], { ...housed }, structuredClone(queue));
    const before = owned(w);
    const stored = structuredClone(w.seats[0]!.economy);
    adoptArmies(w);
    expect(owned(w)).toEqual(before);
    const yards = armiesView(w, 0);
    // Home fills first. An outpost never holds more than its room, and home is only over it once they are full.
    for (const { capacity, used } of yards.slice(1)) expect(used).toBeLessThanOrEqual(capacity);
    const smallest = Math.min(...Object.keys(housed).map(id => housingSpace(id, maxTrainingLevel(id))!));
    if (yards.slice(1).some(({ used }) => used > 0)) expect(yards[0]!.capacity - yards[0]!.used).toBeLessThan(smallest);
    if (yards[0]!.used > yards[0]!.capacity) for (const { capacity, used } of yards.slice(1)) expect(capacity - used).toBeLessThan(smallest);
    expect(yards[0]!.hatcheries.map(({ hatching }) => hatching?.id ?? null))
      .toEqual("h" in queue ? [DAVE, "C1", null, "C5", null] : Array(5).fill(null));
    expect(w.pooledArmies!.seats[0]).toEqual({ housed: stored.housed, monsters: stored.monsters });

    // A second time, or after a round trip, changes nothing.
    const once = JSON.stringify(w);
    adoptArmies(w);
    expect(JSON.stringify(w)).toBe(once);
    const again = JSON.parse(once) as World;
    adoptArmies(again);
    expect(JSON.stringify(again)).toBe(once);

    // Nothing is culled later either, and players never see the old numbers.
    const view = await play(w, { kind: "refresh" }, w.elapsedAt + DAY);
    expect(owned(w)).toEqual(before);
    expect(JSON.stringify(view)).not.toMatch(/pooledArmies|armyVersion/);
  });

  test("the first command converts before the clock moves", async () => {
    const w = pooledWorld(shared, [2], { [DAVE]: 14 }, structuredClone(QUEUE));
    const before = owned(w);
    await play(w, { kind: "hatch", id: "C1", count: 2 }, w.elapsedAt + HOUR);
    expect(w.pooledArmies!.at).toBe(START + DAY);
    expect(owned(w)).toEqual({ ...before, C1: before.C1! + 2 });
  });

  test("an attack in progress is paid by home first, then the outposts, and only once", async () => {
    const w = pooledWorld(shared, [1, 1], { [DAVE]: 15 });
    const camp = w.sites[STARTER]!;
    const point = practiceDropPoints(buildings(camp), { monsters: { [DAVE]: 7 } }, { [DAVE]: maxTrainingLevel(DAVE) }, {}, "wild");
    await play(w, { kind: "begin-attack", cell: STARTER }, w.elapsedAt);
    // Put the seat back as the old server stored it: the whole pool in the attack, and no yards.
    const { combat, economy } = w.seats[0]!;
    combat!.view.housed = { [DAVE]: 15 };
    combat!.view.events = [0, 1].map(n => ({ kind: "fling" as const, t: 10 + n, r: 0, monsters: { [DAVE]: 7 }, ...point[n * 2]! }));
    combat!.view.tick = 100;
    delete combat!.view.landBy;
    delete combat!.view.flingerLevel;
    delete (combat as { sources?: unknown }).sources;
    for (const site of ownYards(w, 0)) delete site.monsters;
    economy.housed = { [DAVE]: 15 };
    Object.assign(economy.monsters, { hid: [1, 2, 3, 4, 5] });
    delete w.armyVersion;
    const stored = JSON.parse(JSON.stringify(w)) as World;

    adoptArmies(stored);
    expect(owned(stored)).toEqual({ [DAVE]: 15 });
    expect(housedIn(stored, stored.sites[HOME]!)).toEqual({ [DAVE]: 13 });
    stored.now = combat!.view.endsAt;
    await closeExpiredAttacks(stored);
    expect(stored.seats[0]!.combat).toBeUndefined();
    expect(owned(stored)).toEqual({ [DAVE]: 1 });
    expect(housedIn(stored, stored.sites[HOME]!)).toEqual({});
  }, 20_000);
});

test("a new world has nothing to convert", () => {
  const w = newWorld(START);
  const before = JSON.stringify(w);
  adoptArmies(w);
  expect(JSON.stringify(w)).toBe(before);
  expect(viewWorld(w, undefined, "").armies).toHaveLength(1);
});
