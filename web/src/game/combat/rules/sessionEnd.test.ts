import { expect, it } from "vitest";
import { createBattle } from "./engine.js";
import { buildEngineYard, buildingClass } from "./yard.js";
import { toCombatYard } from "./types.js";
import { damagePercent, healthOf } from "./damagePercent.js";
import { sessionEnd } from "./sessionEnd.js";

const excluded = new Set([
  "mushroom",
  "wall",
  "trap",
  "enemy",
  "decoration",
  "cage",
]);
const data = {
  "1": { id: 1, t: 20, l: 6, X: 0, Y: 0 },
  "2": { id: 2, t: 20, l: 6, X: 100, Y: 0 },
  "3": { id: 3, t: 20, l: 6, X: 0, Y: 100 },
  "5": { id: 5, t: 20, l: 6, X: 100, Y: 100 },
  "4": { id: 4, t: 1, l: 1, X: 150, Y: 150 },
};
for (const wholeHealth of [true, false]) {
  it(`facts match snapshots through splits, raises and retreats (whole=${wholeHealth})`, () => {
    const yard = toCombatYard({ buildingdata: data });
    const battle = createBattle(buildEngineYard({ buildingdata: data }), {
      seed: 2,
      levels: { C6: 6, C16: 4, C19: 2, C17: 3 },
      wholeHealth,
      wholeZombieHealth: wholeHealth,
    });
    const check = () => {
      const state = battle.state();
      const facts = battle.endFacts();
      expect(facts.attackers).toBe(state.creepsAlive);
      const standing = yard.buildings.filter(
        (b) =>
          !excluded.has(buildingClass(b.type)) && healthOf(b, state.health) > 0,
      ).length;
      expect(facts.standingBuildings).toBe(standing);
      const damage = damagePercent(
        yard,
        state.health,
        new Set(state.firedTraps),
      );
      const projected =
        facts.totalMaxHealth <= 0
          ? 0
          : 100 - (100 / facts.totalMaxHealth) * facts.totalHealth;
      expect(projected).toBe(damage);
      const old =
        damage >= 100 || standing === 0
          ? "destroyed"
          : state.creepsAlive === 0
            ? "exhausted"
            : state.over
              ? "expired"
              : undefined;
      expect(sessionEnd(facts, battle.over(), true, true)).toBe(old);
    };
    battle.apply({
      kind: "fling",
      t: 0,
      x: 150,
      y: 150,
      r: 0,
      monsters: { C6: 8, C16: 6, C19: 1, C17: 1 },
      champion: { t: 1, l: 1 },
    });
    check();
    let zombies = false;

    for (let tick = 0; tick < 9600; tick++) {
      battle.step();
      check();
      if (tick % 20 === 0)
        for (const c of battle.creeps()) {
          if (c.zombie) zombies = true;
        }
      if (tick === 10) {
        battle.apply({ kind: "championRetreat", t: battle.tick, c: 1 });
        check();
      }
    }
    expect(zombies).toBe(true);
    // An isolated Slimeattikus is killed before healers can keep it alive.
    const split = createBattle(buildEngineYard({ buildingdata: data }), {
      seed: 3,
      levels: { C17: 3 },
      wholeHealth,
    });
    split.apply({
      kind: "fling",
      t: 0,
      x: 150,
      y: 150,
      r: 0,
      monsters: { C17: 1 },
    });
    let minis = false;
    for (let tick = 0; tick < 4000; tick++) {
      split.step();
      expect(split.endFacts().attackers).toBe(split.state().creepsAlive);
      if (split.creeps().some((c) => c.monsterId === "C18")) minis = true;
    }
    expect(minis).toBe(true);
    battle.apply({ kind: "retreat", t: battle.tick });
    check(); // `gone` still counts until the next compaction.
    battle.step();
    check();
  });
}
it("projects fractional HP, spent traps/type 53, unfinished levels and empty denominators", () => {
  for (const t of [1, 7, 17, 24, 117, 53, 112])
    for (const hp of [0, 0.4, 0.5, 1.9]) {
      const input = {
        buildingdata: { "1": { id: 1, t, l: 0, cB: 10, X: 0, Y: 0 } },
        buildinghealthdata: { "1": hp },
      };
      const yard = toCombatYard(input);
      const battle = createBattle(buildEngineYard(input), { seed: 1 });
      const state = battle.state();
      const damage = damagePercent(
        yard,
        state.health,
        new Set(state.firedTraps),
      );
      const standing = yard.buildings.some(
        (b) =>
          !excluded.has(buildingClass(b.type)) && healthOf(b, state.health) > 0,
      );
      expect(sessionEnd(battle.endFacts(), false, true, false)).toBe(
        damage >= 100 || !standing ? "destroyed" : undefined,
      );
    }
});
