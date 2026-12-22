import { expect, test } from "bun:test";

import { withCampLootBonus } from "../base/campLootBonus.js";
import { withTribeGooBonus } from "../base/tribeGooBonus.js";
import { TRIBE_IDS, TRIBE_OF, tribeLayoutFor } from "../maproom/v2/tribeLayouts.js";
import type { DominionBattleResult } from "./battle.js";
import { settleBattle } from "./fight.js";
import { beginLiveAttack } from "./liveAttack.js";
import { DAY, HOUR } from "./rules.js";
import { advanceEconomy, campStock, HOME, newWorld, siteAt, wild, viewWorld, type Site } from "./world.js";

const START = 1_900_000_000;
const amounts = (level: number, tribe: (typeof TRIBE_IDS)[number]) => {
  const { r1, r2, r3, r4 } = tribeLayoutFor(tribe, level).save.resources as Record<string, number>;
  return { r1: r1!, r2: r2!, r3: r3!, r4: r4! };
};

test("every wild camp holds the resources of its Map Room 2 save", () => {
  const w = newWorld(START);
  expect(campStock(w.sites[HOME + 1]!)).toEqual(amounts(25, "legionnaire"));
  expect(campStock(w.sites[HOME + 1]!)).toEqual({ r1: 5_100_000, r2: 5_100_000, r3: 5_100_000, r4: 1_950_000 });
  const seen = new Set<number>();
  for (const slot of w.seats.keys()) {
    for (const cell of viewWorld(w, undefined, "", slot).cells) {
      if (cell.kind !== "wild" || cell.level === undefined) continue;
      // The tribe and level the map and the scouted camp show.
      const tribe = TRIBE_IDS.find(id => cell.name.startsWith(TRIBE_OF[id]))!;
      expect(campStock(siteAt(w, cell.id)!), `${cell.name} ${cell.level}`).toEqual(amounts(cell.level, tribe));
      seen.add(cell.id);
    }
  }
  expect(seen.size).toBeGreaterThan(700);
});

test("an untouched camp from an older world pays its Map Room 2 amounts, a hit one keeps what is left until it regrows", () => {
  const w = newWorld(START);
  const flat = { r1: 15_000_000, r2: 15_000_000, r3: 15_000_000, r4: 15_000_000 };
  const camp: Site = { ...wild(HOME + 2, 3), stock: { ...flat } };
  w.sites[camp.id] = camp;
  const full = campStock({ ...wild(HOME + 2, 3) });
  expect(campStock(camp)).toEqual(full);
  expect(full).not.toEqual(flat);

  Object.assign(camp, { lastHit: w.now, damage: 60, stock: { r1: 7, r2: 6, r3: 5, r4: 4 } });
  expect(campStock(camp)).toEqual({ r1: 7, r2: 6, r3: 5, r4: 4 });
  advanceEconomy(w, w.now + 12 * HOUR);
  expect(w.sites[camp.id]!.damage).toBe(0);
  expect(campStock(w.sites[camp.id]!)).toEqual(full);
});

test("an attack opens on the camp's amounts", () => {
  const w = newWorld(START);
  const camp = w.sites[HOME + 1]!;
  beginLiveAttack(w, 0, camp);
  expect(w.seats[0]!.combat!.view.resources).toEqual(campStock(camp));
});

test("camp loot gets the Goo bonus, then the camp bonus, as Map Room 2 banks it", () => {
  // Before the Goo bonus stepped down, so both bonuses show.
  const w = newWorld(Date.UTC(2026, 10, 1) / 1000);
  const camp = w.sites[HOME + 1]!;
  const { economy } = w.seats[0]!;
  economy.resources = { r1: 0, r2: 0, r3: 0, r4: 0 };
  const loot = { r1: 1_001, r2: 10, r3: 10, r4: 1_003 };
  const outcome = {
    loot, damage: 10, defenderDelta: {}, firedTraps: [], bunkerGarrisons: {}, flung: {}, attackerChampions: [],
    defenderChampions: [], buildinghealthdata: {}, bombSpend: {}, refusedBombs: [], refusedDrops: [],
    replay: { events: [] },
  } as unknown as DominionBattleResult;
  settleBattle(w, 0, camp, outcome, campStock(camp), []);
  expect(economy.resources).toMatchObject({ r1: 1_151, r4: Math.floor(Math.floor(1_003 * 1.25) * 1.15) });
  expect(economy.resources).toMatchObject(withCampLootBonus(withTribeGooBonus(loot, true, w.now), true));

  // A player's outpost pays neither.
  const post: Site = { ...wild(HOME + 3, 1), kind: "outpost", owner: 1, buildings: { 1: { id: 1, t: 112, l: 1, x: 0, y: 0 } } };
  w.sites[post.id] = post;
  w.now += DAY;
  economy.resources = { r1: 0, r2: 0, r3: 0, r4: 0 };
  settleBattle(w, 0, post, outcome, { ...loot }, []);
  expect(economy.resources).toMatchObject({ r1: 1_001, r4: 1_003 });
});
