import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { FlingEvent } from "../../../game-rules/combat/index.js";
import { MAX_CHECKPOINT_TICK } from "../attackCheckpoint.js";
import { engineWatch, replayAbandonedAttack, type AbandonedInput } from "./abandonedAttack.js";
import {
  checkedWatch,
  frozen94Watch,
  goldenRepeats,
  realStyleRepeat,
  type RepeatBattle,
} from "../../../testing/repeatBattles.js";

/**
 * Patch 9.5 made a Repeat attack's "is the fight over?" check (bug #77)
 * cheap; beta 10 reads it off the counts the engine keeps (`engineWatch`,
 * `sessionEnd.ts`). It must end every battle where patch 9.4's check, asked
 * in full on every tick, ended it. Each battle here is fought twice: once
 * with the engine's watch, asked alongside the frozen 9.4 check on every call
 * (any call where the two disagree is a failure, not only a different
 * outcome), and once with the frozen 9.4 check alone. The two outcomes must
 * be equal in full: end tick, damage, health, loot, traps, champions,
 * lessons, report.
 */

/** Every battle here runs the combat engine twice, which is slow under a loaded machine. */
const REPLAY_TIMEOUT_MS = 120_000;

const sameAsPatch94 = ({ input }: RepeatBattle) => {
  const { maker, disagreements } = checkedWatch(engineWatch);
  const engine = replayAbandonedAttack(input, maker);
  expect(disagreements).toEqual([]);
  expect(engine).toEqual(replayAbandonedAttack(input, frozen94Watch));
  // The watch a Repeat lands with by default is the engine's.
  expect(replayAbandonedAttack(input)).toEqual(engine);
  return engine;
};

describe("the golden replays, fought on as a Repeat (patch 9.5)", () => {
  for (const battle of goldenRepeats()) {
    test(battle.name, () => void sameAsPatch94(battle), REPLAY_TIMEOUT_MS);
  }
});

describe("real-style Repeat attacks on Map Room 2 camps, levels 25-44 (patch 9.5)", () => {
  for (let index = 0; index < 12; index++) {
    const battle = realStyleRepeat(index);
    test(battle.name, () => void sameAsPatch94(battle), REPLAY_TIMEOUT_MS);
  }
});

describe("every way a Repeat ends, as patch 9.4 ended it (patch 9.5)", () => {
  const SANDBOX = fileURLToPath(new URL("../../../../../web/test/fixtures/baseload-sandbox-yard.json", import.meta.url));
  const sandbox = JSON.parse(readFileSync(SANDBOX, "utf8"));
  /** Two Cannon Towers and a Town Hall (`abandonedAttack.test.ts`'s camp). */
  const CAMP = {
    "1": { id: 1, t: 20, l: 1, X: 0, Y: 0 },
    "2": { id: 2, t: 20, l: 1, X: 200, Y: 200 },
    "3": { id: 3, t: 14, l: 1, X: -200, Y: 100 },
  };
  const DROPS: FlingEvent[] = [
    { kind: "fling", t: 80, x: -400, y: 100, r: 100, monsters: { C1: 20 } },
    { kind: "fling", t: 900, x: 400, y: 300, r: 100, monsters: { C1: 15 } },
  ];
  const COUNTDOWN = 300 * 80;

  const camp = (
    name: string,
    events: FlingEvent[],
    {
      buildingdata = CAMP as Record<string, unknown>,
      buildinghealthdata = {} as Record<string, number>,
      level = 3,
      tick = MAX_CHECKPOINT_TICK,
      extra = {} as Partial<AbandonedInput>,
    } = {}
  ): RepeatBattle => ({
    name,
    input: {
      defender: {
        type: "tribe",
        kind: "wild",
        buildingdata: buildingdata as never,
        buildinghealthdata,
        resources: { r1: 100_000, r2: 100_000, r3: 0, r4: 0 },
      },
      attacker: { academy: { C1: { level }, C5: { level }, C17: { level }, C19: { level } }, champion: [], siege: null },
      log: { v: 1, seed: 4242, events },
      tick,
      declareWar: false,
      left: false,
      fightOn: true,
      ...extra,
    },
  });

  /** The sandbox yard: 400 walls, 93 traps, towers, a champion cage. */
  const onSandbox = (
    name: string,
    events: FlingEvent[],
    extra: Partial<AbandonedInput> = {},
    buildinghealthdata: Record<string, number> = sandbox.buildinghealthdata
  ): RepeatBattle => ({
    name,
    input: {
      defender: { type: "main", buildingdata: sandbox.buildingdata, buildinghealthdata, resources: sandbox.resources },
      attacker: {
        academy: { C1: { level: 6 }, C5: { level: 6, powerup: 2 }, C12: { level: 6 }, C17: { level: 6, powerup: 1 }, C19: { level: 6 } },
        champion: [{ t: 5, l: 5, hp: 62000, status: 0 }] as never,
        siege: { vacuum: { level: 1, quantity: 1 }, jars: { quantity: 2 } },
      },
      log: { v: 1, seed: 1834027731, events },
      tick: MAX_CHECKPOINT_TICK,
      declareWar: false,
      left: false,
      fightOn: true,
      ...extra,
    },
  });

  test("the camp falls: 100%, then a later drop never made", () => {
    expect(sameAsPatch94(camp("100%", DROPS)).damage).toBe(100);
    const late: FlingEvent[] = [...DROPS, { kind: "fling", t: 2_300, x: 400, y: 300, r: 100, monsters: { C1: 5 } }];
    expect(sameAsPatch94(camp("before the last drop", late)).damage).toBe(100);
  }, REPLAY_TIMEOUT_MS);

  test("under 100% with only a building nobody attacks standing (an unfired trap)", () => {
    const withTrap = { ...CAMP, "9": { id: 9, t: 24, l: 1, X: 900, Y: -900 } };
    const outcome = sameAsPatch94(camp("trap left", DROPS, { buildingdata: withTrap }));
    expect(outcome.damage).toBeLessThan(100);
    expect(outcome.tick).toBeLessThan(COUNTDOWN);
  }, REPLAY_TIMEOUT_MS);

  test("the army is all dead, a recorded Retreat, the countdown's retreat, the checkpoint cap", () => {
    const one: FlingEvent[] = [{ kind: "fling", t: 80, x: -400, y: 100, r: 100, monsters: { C1: 1 } }];
    expect(sameAsPatch94(camp("army dead", one)).tick).toBeLessThan(COUNTDOWN);
    expect(sameAsPatch94(camp("retreat", [...DROPS, { kind: "retreat", t: 1_200 }])).tick).toBe(1_200);
    const hall = { "3": { id: 3, t: 14, l: 10, X: -200, Y: 100 } };
    const stuck: FlingEvent[] = [
      one[0]!,
      { kind: "fling", t: COUNTDOWN + 80, x: -400, y: 100, r: 100, monsters: { C1: 5 } },
    ];
    expect(sameAsPatch94(camp("countdown", stuck, { buildingdata: hall, level: 1 })).tick).toBeGreaterThan(COUNTDOWN);
    expect(sameAsPatch94(camp("cap", DROPS, { tick: 1_000 })).tick).toBe(1_000);
  }, REPLAY_TIMEOUT_MS);

  test("no event at all, events on the same tick, the end on an event's own tick", () => {
    sameAsPatch94(camp("empty log", []));
    const together: FlingEvent[] = [
      { kind: "fling", t: 80, x: -400, y: 100, r: 100, monsters: { C1: 10 } },
      { kind: "fling", t: 80, x: 400, y: 300, r: 100, monsters: { C1: 10 } },
      { kind: "bomb", t: 80, x: -200, y: 100, id: "pb3" },
      { kind: "fling", t: 900, x: 400, y: 300, r: 100, monsters: { C1: 15 } },
      { kind: "fling", t: 900, x: -400, y: 100, r: 100, monsters: { C1: 1 } },
    ];
    sameAsPatch94(camp("same tick", together));
    // A bomb that brings the last building down ends it on the bomb's tick.
    const hallOnly = { "3": { id: 3, t: 14, l: 1, X: -200, Y: 100 } };
    const bombs: FlingEvent[] = [
      { kind: "fling", t: 80, x: -400, y: 100, r: 100, monsters: { C1: 1 } },
      ...[200, 240, 280, 320, 360, 400].map((t) => ({ kind: "bomb" as const, t, x: -200, y: 100, id: "pb3" })),
    ];
    sameAsPatch94(camp("bombed down", bombs, { buildingdata: hallOnly, buildinghealthdata: { "3": 900 } }));
  }, REPLAY_TIMEOUT_MS);

  test("a yard that opens damaged, health with a fraction (old rules), births and raised zombies", () => {
    // Fractional health under the old rules: a building on 0.6 reads 0 from the start.
    const fractional = Object.fromEntries(
      Object.keys(sandbox.buildingdata)
        .slice(0, 60)
        .map((id, at) => [id, at % 3 === 0 ? 0.6 : 40.5 + at])
    );
    const army: FlingEvent[] = [
      { kind: "fling", t: 80, x: -615, y: 115, r: 300, monsters: { C1: 60, C17: 6, C19: 4, C5: 6 }, champion: { t: 5, l: 5 } },
      { kind: "fling", t: 600, x: 615, y: -115, r: 300, monsters: { C12: 10, C17: 4, C19: 2 } },
    ];
    sameAsPatch94(onSandbox("fractional, old rules", army, { wholeHealth: false, wholeZombieHealth: false }, fractional));
    sameAsPatch94(onSandbox("opens damaged", army, {}, fractional));
    // Slimeattikus splits, Rezghul raises the dead, a ranked Eye-ra blasts, then a Retreat.
    sameAsPatch94(onSandbox("births and zombies", [...army, { kind: "retreat", t: 9_000 }]));
  }, REPLAY_TIMEOUT_MS);

  test("old rules: a hit that leaves the last building on a fraction below 1 ends it then", () => {
    const hall = { "3": { id: 3, t: 14, l: 1, X: -200, Y: 100 } };
    const one: FlingEvent[] = [{ kind: "fling", t: 80, x: -400, y: 100, r: 100, monsters: { C1: 1 } }];
    const oldRules = { wholeHealth: false };
    // One Pokey's blow on the hall, read off the yard the engine changes.
    const seen: number[] = [];
    replayAbandonedAttack(camp("probe", one, { buildingdata: hall, buildinghealthdata: { "3": 500 }, extra: oldRules }).input, (battle, yard, engineYard) => {
      const watch = engineWatch(battle, yard, engineYard);
      return (allIn) => {
        const hp = engineYard.buildings[0]!.hp;
        if (seen.at(-1) !== hp) seen.push(hp);
        return watch(allIn);
      };
    });
    const blow = seen[0]! - seen[1]!;
    expect(blow).toBeGreaterThan(1);
    // Three blows leave it on 0.5, which reads 0: the camp has fallen there, a blow before 0.
    const outcome = sameAsPatch94(
      camp("a fraction left", one, { buildingdata: hall, buildinghealthdata: { "3": 3 * blow + 0.5 }, extra: oldRules })
    );
    expect(outcome.damage).toBe(100);
    expect(outcome.buildinghealthdata).toEqual({ "3": 0 });
  }, REPLAY_TIMEOUT_MS);

  test("traps, the champion's own Retreat and siege weapons", () => {
    sameAsPatch94(
      onSandbox("siege and champion retreat", [
        { kind: "fling", t: 80, x: -615, y: 115, r: 300, monsters: { C1: 120 }, champion: { t: 5, l: 5 } },
        { kind: "siege", t: 120, x: 0, y: 0, weapon: "vacuum" } as FlingEvent,
        { kind: "championRetreat", t: 2_000, c: 5 } as FlingEvent,
        { kind: "fling", t: 2_400, x: 615, y: -115, r: 300, monsters: { C12: 12 } },
      ])
    );
  }, REPLAY_TIMEOUT_MS);
});
