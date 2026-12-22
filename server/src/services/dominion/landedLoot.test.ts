import { describe, expect, test } from "bun:test";

import { housingSpace, maxTrainingLevel } from "../../game-data/monsterCatalogue.js";
import { lootPoints } from "../base/combat/lootPoints.js";
import { kitBuildings, starterKit } from "../yard/starterKit.js";
import { fight } from "./fight.js";
import { landLoot } from "./landedLoot.js";
import { practiceDropPoints } from "./layout.js";
import { DAY, HOUR } from "./rules.js";
import { advanceEconomy, buildings, campStock, HOME, newWorld, wild, type Site, type World } from "./world.js";

const START = 1_900_000_000;
const DAVE = "C12";
const amounts = (r1: number, r2: number, r3: number, r4: number) => ({ r1, r2, r3, r4 });
const producers = (site: Site) => Object.values(buildings(site)).filter(({ t }) => t >= 1 && t <= 4)
  .reduce((sum, { st }) => sum + Number(st ?? 0), 0);

const makeWorld = () => {
  const w = newWorld(START, ["Amber Lynx", "Bronze Newt"].map(alias => ({ alias, bot: false })));
  w.now = w.elapsedAt = START + DAY;
  for (const seat of w.seats) Object.assign(seat.economy, { lastAt: w.now, incomeAt: w.now });
  return w;
};
const hit = async (w: World, site: Site) => {
  const { economy } = w.seats[0]!;
  const count = Math.floor(2160 / housingSpace(DAVE, maxTrainingLevel(DAVE))!);
  economy.housed = { [DAVE]: count };
  economy.resources = amounts(0, 0, 0, 0);
  const [point] = practiceDropPoints(buildings(site), { monsters: { [DAVE]: count } }, { [DAVE]: maxTrainingLevel(DAVE) }, site.health, site.kind);
  const points = economy.points;
  await fight(w, 0, site, [{ id: DAVE, count, ...point! }]);
  return { got: { ...economy.resources }, points: economy.points - points };
};

describe("loot lands as in Map Room 2", () => {
  test("an outpost pays per resource what its owner holds, and the owner loses exactly that", () => {
    const loot = amounts(500, 500, 500, 500);
    const battle = { loot, defenderDelta: amounts(-550, -550, -550, -550), harvesterLoss: undefined };
    const { paid, bankDelta } = landLoot("outpost", amounts(1_000, 300.9, 0, 500), battle);
    expect(paid).toEqual(amounts(500, 300, 0, 500));
    expect(bankDelta).toEqual(amounts(-500, -300, 0, -500));
  });

  test("a producer pays what it gave, the stock only the rest", () => {
    const battle = { loot: amounts(500, 90, 0, 0), defenderDelta: amounts(-500, -90, 0, 0), harvesterLoss: { 7: 200, 8: 90, 9: 40 } };
    const yard = { 7: { id: 7, t: 1, l: 1, st: 150 }, 8: { id: 8, t: 2, l: 1, st: 90 }, 9: { id: 9, t: 6, l: 1, st: 40 } } as unknown as Parameters<typeof landLoot>[3];
    const { paid, bankDelta } = landLoot("wild", amounts(0, 0, 0, 0), battle, yard);
    expect(paid).toEqual(battle.loot);
    // Producer 7 held only 150 by then, so the stock pays the other 50 too.
    expect(bankDelta).toEqual(amounts(-350, 0, 0, 0));
  });

  test("an attack on an owned outpost moves resources and never makes them", async () => {
    for (const held of [amounts(0, 0, 0, 0), amounts(3, 1e8, 0, 40)]) {
      const w = makeWorld();
      const post = w.sites[HOME + 3] = {
        ...wild(HOME + 3, 1), kind: "outpost", owner: 1, kit: 3, buildings: kitBuildings(starterKit(3)!, "shiny", {}).buildingdata,
      } satisfies Site;
      w.seats[1]!.economy.resources = { ...held };
      const { got, points } = await hit(w, post);
      const left = w.seats[1]!.economy.resources;
      for (const key of ["r1", "r2", "r3", "r4"] as const) expect(got[key]).toBe(held[key] - left[key]);
      expect(points).toBe(lootPoints(got));
      expect(got.r1).toBeLessThanOrEqual(held.r1);
      if (held.r2) expect(got.r2).toBeGreaterThan(0);
      else expect(got).toEqual(held);
    }
  });

  test("a camp's producer loot is won once, and a regrown camp has it again", async () => {
    const w = makeWorld();
    const camp = w.sites[HOME + 1]!;
    const full = producers(camp);
    expect(full).toBeGreaterThan(0);
    // Nothing in stock: all there is to win sits in the producers.
    Object.assign(camp, { lastHit: w.now, stock: amounts(0, 0, 0, 0) });
    const first = await hit(w, camp);
    const taken = full - producers(camp);
    expect(taken).toBeGreaterThan(0);
    expect(first.got.r1 + first.got.r2 + first.got.r3 + first.got.r4).toBeGreaterThan(0);
    expect(campStock(camp)).toEqual(amounts(0, 0, 0, 0));

    // The same battle again finds only what was left.
    camp.health = {};
    camp.damage = 0;
    const left = producers(camp);
    const second = await hit(w, camp);
    expect(left).toBeLessThan(full);
    expect(second.got.r1 + second.got.r2 + second.got.r3 + second.got.r4).toBeLessThanOrEqual(left * 1.5);

    advanceEconomy(w, w.now + 12 * HOUR);
    expect(producers(w.sites[HOME + 1]!)).toBe(full);
  });

  test("a home yard has nothing in its producers to win", () => {
    expect(producers(makeWorld().sites[HOME]!)).toBe(0);
  });
});
