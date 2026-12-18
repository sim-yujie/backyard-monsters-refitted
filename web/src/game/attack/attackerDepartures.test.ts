import { describe, expect, it } from "vitest";
import {
  VISUAL_MEMORY_TICKS,
  buildEngineYard,
  createBattle,
  type AttackEvent,
  type Battle,
  type CombatBuildingDataMap,
} from "@/game/combat/rules";
import { departuresOf, keepDepartures } from "./attackerDepartures";

/**
 * Bug #110: the battle keeps how each attacker went, for the drawing, past the
 * {@link VISUAL_MEMORY_TICKS} the engine's own events last, and the kept battle
 * plays exactly as the engine's own.
 */

/** Cannon towers round a Town Hall: Pokeys flung among them die. */
const FORT: CombatBuildingDataMap = {
  "1": { id: 1, t: 14, l: 1, X: 0, Y: 0 },
  "2": { id: 2, t: 21, l: 5, X: -120, Y: -60 },
  "3": { id: 3, t: 21, l: 5, X: -60, Y: -120 },
  "4": { id: 4, t: 21, l: 5, X: 60, Y: -120 },
};

const battleOf = (): Battle =>
  createBattle(
    buildEngineYard({ buildingdata: FORT, buildinghealthdata: {}, resources: { r1: 100000, r2: 0, r3: 0, r4: 0 } }),
    { seed: 7 },
  );

const FLING: AttackEvent = { kind: "fling", t: 0, x: -140, y: -140, r: 0, monsters: { C1: 6 } };

/** The attackers on the field now, by id. */
const attackerIds = (battle: Battle): number[] =>
  battle
    .creeps()
    .filter((creep) => !creep.friendly)
    .map((creep) => creep.id);

describe("the attackers' kept departures", () => {
  it("plays the battle tick for tick as the engine alone does", () => {
    const plain = battleOf();
    const kept = keepDepartures(battleOf());
    plain.apply(FLING);
    kept.apply(FLING);
    // One long run against the kept battle's cut-up one, then single steps.
    plain.runTo(1_000);
    kept.runTo(1_000);
    expect(kept.tick).toBe(plain.tick);
    expect(kept.checkpoint()).toEqual(plain.checkpoint());
    for (let step = 0; step < 300; step += 1) {
      plain.step();
      kept.step();
    }
    expect(kept.tick).toBe(plain.tick);
    expect(kept.checkpoint()).toEqual(plain.checkpoint());
    expect(kept.state()).toEqual(plain.state());
  });

  it("remembers every death long after the engine's events have let it go", () => {
    const battle = keepDepartures(battleOf());
    battle.apply(FLING);
    battle.runTo(5);
    const flung = attackerIds(battle);
    expect(flung).toHaveLength(6);
    battle.runTo(3_000);
    expect(attackerIds(battle)).toEqual([]);
    expect(battle.state().creepsKilled).toBe(6);
    // The engine's own events no longer reach back to most of the deaths.
    const remembered = battle.recentEvents(-1).filter((event) => event.kind === "death").length;
    expect(remembered).toBeLessThan(6);
    const departures = departuresOf(battle)!;
    for (const id of flung) {
      const death = departures.deathOf(id);
      expect(death?.creepId).toBe(id);
      expect(death?.monsterId).toBe("C1");
    }
  });

  it("holds no death for an attacker still on the field", () => {
    const battle = keepDepartures(battleOf());
    battle.apply({ ...FLING, x: 900, y: 900 });
    battle.runTo(VISUAL_MEMORY_TICKS * 3);
    const alive = attackerIds(battle);
    expect(alive.length).toBeGreaterThan(0);
    for (const id of alive) expect(departuresOf(battle)!.deathOf(id)).toBeUndefined();
  });

  it("is kept only for a battle made to keep it", () => {
    expect(departuresOf(battleOf())).toBeNull();
  });
});
