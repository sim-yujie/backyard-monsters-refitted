import { describe, expect, mock, test } from "bun:test";

mock.module("../../server.js", () => ({ redis: {} }));

const { landedBattleOf } = await import("./landedBattle.js");

type Battle = Parameters<typeof landedBattleOf>[0];
type Log = Parameters<typeof landedBattleOf>[1];

const flung = { flinglog: { events: [{ kind: "fling", t: 14, x: 0, y: 0, monsters: { C1: 60 } }] } } as unknown as Log;

describe("what the attacker's page is told of a battle the server landed (owner, 28 Dec 2026)", () => {
  test("monsters still in the air as the battle stopped were sent, for they are spent", () => {
    const battle = { damage: 0, felled: 0, attackers: [], championsFlung: [], attackloot: { r1: 0, r2: 0, r3: 0, r4: 0 } } as unknown as Battle;
    expect(landedBattleOf(battle, flung)).toMatchObject({ damage: 0, sent: 60, lost: 0 });
  });

  test("a battle never worked out lost everything sent, and names no damage", () => {
    const landed = landedBattleOf(null, flung);
    expect(landed).toMatchObject({ calledoff: 1, sent: 60, lost: 60 });
    expect(landed.damage).toBeUndefined();
  });
});
