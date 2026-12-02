import { describe, expect, test } from "bun:test";

import { defenderForcesOf, type FlingLog } from "../../game-rules/combat/index.js";
import { newAttackSession } from "../base/attackSession.js";
import { replayAbandonedAttack } from "../base/combat/abandonedAttack.js";
import { battleReplayInput } from "../base/combat/battle.js";
import { housedDefenders } from "../base/combat/defenderForces.js";
import { descentFightableLog } from "./descent.js";
import { servedInfernoTribeYard } from "./infernoTribeMap.js";
import { defendersAfterBattle } from "./infernoPvp.js";
import { infernoTribeYardOf } from "./infernoTribes.js";

/**
 * Patch 9.7's survivors, checked on whole real battles over a real tribe
 * (lead's check, 2 Dec 2026): what the landing stores is exactly what the
 * battle left alive, never fewer. Tribe 231 holds 27 defenders in Housing
 * Bunker 123 (10 Spurtz, 12 of IC3, 5 Zagnoids).
 */

const TRIBE = "231";
const BUNKER = 123;

/** The tribe's first attack this life (nothing kept), replayed whole to `tick`. */
const fight = (events: FlingLog["events"], tick: number) => {
  const yard = servedInfernoTribeYard(infernoTribeYardOf(TRIBE)!, TRIBE, undefined);
  const defence = defenderForcesOf({
    buildingdata: yard.buildingdata,
    academy: yard.academy,
    champion: yard.champion,
    storedata: yard.storedata,
    now: 0,
    monsters: housedDefenders(yard.monsters),
    buildinghealthdata: yard.buildinghealthdata,
  });
  const session = newAttackSession(1, 1, { "1": { IC2: 60 } }, undefined, 38, undefined, defence, undefined, {}, {});
  const log = { v: 1, seed: 3747009992, events } as FlingLog;
  const input = battleReplayInput({
    flinglog: descentFightableLog(log, 1140, session.attackerAcademy),
    session,
    defender: { type: "iwm", kind: "inferno", buildingdata: yard.buildingdata as never, buildinghealthdata: {}, resources: {} },
    attacker: { champion: [], catapult: 0, siege: null } as never,
    tick,
    left: true,
  })!;
  const battle = replayAbandonedAttack(input);
  const total = (counts: Readonly<Record<string, number>> | undefined) =>
    Object.values(counts ?? {}).reduce((sum, count) => sum + count, 0);
  const kept = defendersAfterBattle(yard, battle);
  return { battle, kept, served: total(defence.bunkers[BUNKER]), keptTotal: total(kept), died: total(battle.bunkerLosses[BUNKER]) };
};

describe("a Moloch tribe keeps exactly the defenders the battle left alive (patch 9.7)", () => {
  test("the real game's 20 Zagnoids by the bunker, retreated at 1:29: all 27 died fighting, none is kept", () => {
    const { battle, kept, served, died } = fight(
      [
        { kind: "fling", t: 2777, x: 450, y: 252, r: 100, monsters: { IC2: 20 } },
        { kind: "retreat", t: 7171 },
      ] as FlingLog["events"],
      7171
    );
    expect(served).toBe(27);
    // Every one of them is counted dead by the battle itself, not lost on the way to the store.
    expect(died).toBe(27);
    expect(kept).toEqual({});
    expect(Number(battle.buildinghealthdata[String(BUNKER)] ?? 1)).toBeGreaterThan(0);
  });

  test.each([1, 2, 5, 20])("%p Zagnoid(s): what is kept plus what died is always the 27 served", (count) => {
    const { served, keptTotal, died } = fight(
      [
        { kind: "fling", t: 2777, x: 450, y: 252, r: 100, monsters: { IC2: count } },
        { kind: "retreat", t: 7171 },
      ] as FlingLog["events"],
      7171
    );
    expect(keptTotal + died).toBe(served);
  });

  test("one or two Zagnoids kill none: nothing but the attackers kills a defender", () => {
    for (const count of [1, 2]) {
      const { kept, died } = fight(
        [
          { kind: "fling", t: 2777, x: 450, y: 252, r: 100, monsters: { IC2: count } },
          { kind: "retreat", t: 7171 },
        ] as FlingLog["events"],
        7171
      );
      expect(died).toBe(0);
      expect(kept).toEqual({ IC1: 10, IC2: 5, IC3: 12 });
    }
  });

  test("an attack far from the bunker that retreats before any defender comes out keeps all 27", () => {
    const { kept, died } = fight(
      [
        { kind: "fling", t: 2777, x: 1400, y: -900, r: 100, monsters: { IC2: 20 } },
        { kind: "retreat", t: 2900 },
      ] as FlingLog["events"],
      2900
    );
    expect(died).toBe(0);
    expect(kept).toEqual({ IC1: 10, IC2: 5, IC3: 12 });
  });
});
