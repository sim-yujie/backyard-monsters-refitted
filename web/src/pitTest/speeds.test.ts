import { describe, expect, it } from "vitest";
import type { BaseLoadResponse } from "@/api/types";
import type { AttackTarget } from "@/game/attack/attackTarget";
import { AttackSession, fightSpeeds, LIVE_SPEEDS, type AttackSpeed } from "@/game/attack/AttackSession";
import floor from "./fixtures/floor-20.json";

/**
 * 4x on the Pit test page fights the same battle as 1x: floor 20 as the test
 * server served it, one seed, the same drops at the same battle times, run at
 * each speed by frames of different lengths. Live attacks keep 1x and 2x.
 */

const targetOf = (pitTest: boolean): AttackTarget => ({
  baseid: floor.base.baseid,
  kind: "wild",
  name: "The Cinder Pit, floor 20",
  roster: {
    monsters: floor.army,
    levels: floor.attackeracademy,
    champions: [],
    flingerLevel: 6,
    flingCapacity: floor.flingercapacity,
    catapultLevel: 0,
    sources: [],
    siege: null,
    resources: null,
  },
  infernoTribe: true,
  pitFloor: 20,
  ...(pitTest ? { pitTest: true as const } : {}),
  load: {
    ...floor.base,
    type: "inferno",
    attackid: 1,
    defenderforces: floor.defenderforces,
    attackeracademy: floor.attackeracademy,
  } as unknown as BaseLoadResponse,
});

/** Battle ticks the frames below land on at every speed (80 a second at 1x). */
const DROPS = [
  { t: 128, x: -700, y: 0, monsters: { IC4: 32, IC1: 10 } },
  { t: 960, x: -700, y: 0, monsters: { IC7: 12 } },
  { t: 2368, x: 0, y: 700, monsters: { IC7: 8 } },
];

/** Fights it out at a speed, one frame of `frame` seconds at a time. */
const fight = (speed: AttackSpeed, frame = 1 / 60) => {
  const session = new AttackSession({ target: targetOf(true), seed: 20 });
  session.start();
  session.setSpeed(speed);
  expect(session.speed).toBe(speed);
  const drops = [...DROPS];
  for (let frames = 0; frames < 200_000 && !session.ended; frames++) {
    const next = drops[0];
    if (next && session.battle()!.tick === next.t) {
      session.appendFling(drops.shift()!);
      continue;
    }
    session.advance(frame);
  }
  const state = session.battle()!.state();
  return {
    reason: session.endedBy,
    log: session.flingLog(),
    tick: state.tick,
    damage: session.state().damagePercent,
    health: state.health,
    firedTraps: state.firedTraps,
    garrisons: state.bunkerGarrisons,
    attackers: state.attackers,
    loot: state.loot,
  };
};

describe("The Pit test page's speeds", () => {
  it("offers 4x on a test fight only: a live pit attack keeps 1x and 2x", () => {
    expect(fightSpeeds(targetOf(true))).toEqual([1, 2, 4]);
    expect(fightSpeeds(targetOf(false))).toBe(LIVE_SPEEDS);
    const live = new AttackSession({ target: targetOf(false), seed: 20 });
    live.setSpeed(4);
    expect(live.speed).toBe(1);
  });

  it("fights floor 20 to the same end at 1x, 2x and 4x, to the last health point and tick", () => {
    const real = fight(1);
    expect(real.log.events).toHaveLength(DROPS.length);
    expect(real.damage).toBeGreaterThan(5);
    expect(real.damage).toBeLessThan(100);
    expect(fight(2)).toEqual(real);
    expect(fight(4)).toEqual(real);
    // Slow frames, 15 a second: 21 battle ticks at a time.
    expect(fight(4, 1 / 15)).toEqual(real);
  }, 60_000);
});
