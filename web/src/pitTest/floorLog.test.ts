import { describe, expect, it } from "vitest";
import { damageOf, landAttack, logText, openRun, resetFloor, type FloorLog, type LandedAttack } from "./floorLog";
import { armyOf, freshSetup, levelsOf } from "./setup";

const setup = freshSetup(14);
const landed = (damage: number, won = false): LandedAttack => ({
  setup,
  levels: levelsOf(setup),
  sent: armyOf(setup),
  died: { IC1: 5 },
  damage,
  won,
  kept: won ? null : { health: { "3": damage }, looted: { r1: 0, r2: 0, r3: 0, r4: 0 } },
  seconds: 95,
});

describe("The Pit test page's log", () => {
  it("carries a floor's damage into the next attack, and starts afresh after a clear", () => {
    const one = landAttack([], landed(40));
    const two = landAttack(one.log, landed(95, true));
    expect(openRun(one.log, 14)?.kept?.health).toEqual({ "3": 40 });
    expect(openRun(one.log, 13)).toBeUndefined();
    expect(two.run.attacks.map(({ before, after }) => [before, after])).toEqual([[0, 40], [40, 95]]);
    expect(openRun(two.log, 14)).toBeUndefined();
    expect(landAttack(two.log, landed(10)).log).toHaveLength(2);
  });

  it("makes the floor fresh on a reset and keeps what was fought", () => {
    const log = resetFloor(landAttack([], landed(40)).log, 14);
    expect(damageOf(openRun(log, 14))).toBe(0);
    expect(logText(log)).toContain("Floor 14: 40% after 1 attack, then reset");
  });

  it("copies as plain text: floor, player, damage after each attack, and the cost", () => {
    const log: FloorLog = landAttack(landAttack([], landed(40)).log, landed(95, true)).log;
    const text = logText(log);
    expect(text).toContain("Floor 14: cleared in 2 attacks");
    expect(text).toContain("Under Hall 4, 2 Compounds (level 4, 4), room 1,280");
    expect(text).toContain("Attack 2: 95% (+55%) in 2m. 35 Spurtz (level 2)");
    expect(text).toContain("72 monsters lost (5 died), 983,000 Magma");
  });
});
