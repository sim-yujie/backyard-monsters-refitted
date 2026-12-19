import { describe, expect, it } from "vitest";
import type { BaseLoadResponse } from "@/api/types";
import { AttackSession, type AttackSpeed } from "./AttackSession";
import type { AttackTarget } from "./attackTarget";

/**
 * 2x is the same battle, only sooner (player report, Dec 2026: "2x speeds up
 * the towers' attacks and not the troops'"). The session hands the engine
 * twice the ticks a frame at 2x and the engine counts every swing, shot and
 * step in ticks, so the same attack run for the same battle seconds at 1x and
 * at 2x must deal the same blows on both sides: an Inferno tribe's and a main
 * yard's alike. (What did not keep up were the sounds and the hit-stops, on
 * the wall clock: `AttackBattleLayer.speed.test.ts`.)
 */

/** Two level 6 towers and a Silo: a fight that lasts past ten seconds. */
const yard = (): BaseLoadResponse =>
  ({
    error: 0,
    id: 1,
    baseid: "219",
    basesaveid: 1,
    worldsize: [800, 800],
    currenttime: 1_700_000_000,
    buildingdata: {
      "1": { id: 1, t: 20, l: 6, X: 0, Y: 0 },
      "2": { id: 2, t: 21, l: 6, X: 120, Y: 0 },
      "3": { id: 3, t: 6, l: 2, X: 0, Y: 120 },
    },
    buildinghealthdata: {},
    resources: { r1: 1000, r2: 0, r3: 0, r4: 0 },
    attackid: 77,
  }) as unknown as BaseLoadResponse;

const ARMIES = {
  inferno: { IC2: 2, IC4: 2, IC7: 2 },
  main: { C2: 2, C4: 2, C5: 2 },
} as const;

const targetOf = (kind: keyof typeof ARMIES): AttackTarget => ({
  baseid: "219",
  kind: "wild",
  name: "Moloch's Minions",
  ...(kind === "inferno" ? { infernoTribe: true } : {}),
  roster: {
    monsters: { ...ARMIES[kind] },
    levels: {},
    champions: [],
    flingerLevel: 4,
    catapultLevel: 0,
    sources: [],
    siege: null,
    resources: null,
  },
});

/** The attack at `speed` for `seconds` of battle time, a frame each 1/60 s; the blows each side dealt. */
const fight = (kind: keyof typeof ARMIES, speed: AttackSpeed, seconds: number) => {
  const session = new AttackSession({ target: targetOf(kind), seed: 7 });
  session.load(yard());
  session.start();
  session.setSpeed(speed);
  session.appendFling({ x: -200, y: -200, monsters: { ...ARMIES[kind] } });
  const blows: Record<string, number> = {};
  let last = -1;
  const frames = Math.round((seconds * 60) / speed);
  for (let frame = 0; frame < frames; frame += 1) {
    session.advance(1 / 60);
    const battle = session.battle()!;
    for (const event of battle.recentEvents(last)) blows[event.kind] = (blows[event.kind] ?? 0) + 1;
    last = battle.tick;
  }
  const state = session.state();
  return {
    phase: state.phase,
    tick: state.tick,
    remainingSeconds: state.remainingSeconds,
    damage: state.damagePercent,
    health: session.battle()!.state().health,
    blows,
  };
};

describe("2x is the same battle, only sooner", () => {
  for (const kind of ["inferno", "main"] as const) {
    it(`deals the same blows on both sides at 1x and 2x (${kind})`, () => {
      const one = fight(kind, 1, 10);
      const two = fight(kind, 2, 10);
      expect(one.phase).toBe("running");
      expect(one.tick).toBe(800);
      // Monsters swung (`hit`) and towers fired (`shot`) in the time.
      expect(one.blows["hit"]).toBeGreaterThan(0);
      expect(one.blows["shot"]).toBeGreaterThan(0);
      expect(two).toEqual(one);
    });
  }
});
