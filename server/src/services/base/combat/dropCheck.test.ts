import { afterEach, describe, expect, test } from "bun:test";
import { dropObstaclesOf, type FlingEvent } from "../../../game-rules/combat/index.js";
import { dropCheckConfig } from "../../../config/CombatConfig.js";
import { refusedDropOf } from "./abandonedAttack.js";
import { battleReplayInput } from "./battle.js";

/**
 * Which landings hold drops to the game's drop rule (patch 11.4, owner's fix
 * 1 on desk card sec-audit), and the rule itself on a building the battle has
 * flattened. The drops the game takes are in `tappedDrops.test.ts`; the save
 * and the finaliser in `baseSave.attack.test.ts` and `finaliseAttack.test.ts`.
 */

/** A Town Hall at the yard's centre and a Cannon Tower beside it. */
const YARD = {
  "1": { id: 1, t: 14, l: 1, X: 0, Y: 0 },
  "2": { id: 2, t: 20, l: 1, X: 300, Y: 0 },
};
const LOG = { v: 1, seed: 3, events: [{ kind: "fling", t: 40, x: 0, y: 0, r: 100, monsters: { C1: 3 } }] };
const SESSION = { attackerid: 2503, attackid: 97695, startedat: 0, entryHoused: { "3458": { C1: 3 } } };

const inputOf = (serverPlan?: boolean) =>
  battleReplayInput({
    flinglog: LOG,
    session: SESSION as never,
    defender: { type: "tribe", buildingdata: YARD as never, buildinghealthdata: {}, resources: {} as never },
    attacker: { academy: {}, champion: [] } as never,
    tick: 4000,
    fightOn: true,
    ...(serverPlan !== undefined && { serverPlan }),
  })!;

afterEach(() => {
  dropCheckConfig.on = false;
});

describe("which landings check drops", () => {
  test("every landing of a player's log, noted against its attacker and attack", () => {
    dropCheckConfig.on = true;
    const input = inputOf();
    expect(input.checkDrops).toBe(true);
    expect(input.dropsBy).toEqual({ userid: 2503, attackid: 97695 });
  });

  test("not a Repeat attack's own plan, which its plan check held to the rule before it ran", () => {
    dropCheckConfig.on = true;
    const input = inputOf(true);
    expect(input.checkDrops).toBeUndefined();
    expect(input.dropsBy).toBeUndefined();
  });

  test("none while COMBAT_DROP_CHECK=off, the way back", () => {
    dropCheckConfig.on = false;
    expect(inputOf().checkDrops).toBeUndefined();
  });
});

describe("refusedDropOf", () => {
  const standing = dropObstaclesOf(YARD as never);
  const onHall = LOG.events[0] as Extract<FlingEvent, { kind: "fling" }>;

  test("a drop on a standing building names it", () => {
    expect(refusedDropOf(onHall, standing, {}, () => [])).toEqual([1]);
  });

  test("on a building the battle has flattened, the ground is free again", () => {
    expect(refusedDropOf(onHall, standing, {}, () => [1])).toEqual([]);
  });

  test("on open ground nothing is touched, and the battle is not even asked", () => {
    const open = { ...onHall, x: -600, y: 600 };
    let asked = false;
    expect(
      refusedDropOf(open, standing, {}, () => {
        asked = true;
        return [];
      })
    ).toEqual([]);
    expect(asked).toBe(false);
  });
});
