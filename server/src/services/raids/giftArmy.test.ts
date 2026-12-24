import { describe, expect, it } from "bun:test";
import { raidSpawnsUntilOf } from "../../game-rules/combat/index.js";
import { GIFT_GIANT, GIFT_LAST_SPAWN_TICK, GIFT_MAX_SECONDS, GIFT_SPAWN_TICK, giftArmy } from "./giftArmy.js";

describe("the Christmas present's army", () => {
  const army = giftArmy(1020, -70);
  const horde = army.filter((event) => event.giant === undefined && event.retreat !== true);

  it("lands one giant first, the one the view follows", () => {
    expect(army[0]).toMatchObject({ t: GIFT_SPAWN_TICK, monsters: { C1: 1 }, giant: GIFT_GIANT });
    expect(army.filter((event) => event.giant !== undefined)).toHaveLength(1);
  });

  it("sends 120 ordinary Pokeys with it, the first batch beside it", () => {
    expect(horde.reduce((sum, event) => sum + (event.monsters.C1 ?? 0), 0)).toBe(120);
    expect(horde[0]!.t).toBe(GIFT_SPAWN_TICK);
  });

  it("names the last batch's tick, which the page reads off the events, and calls everyone home after it", () => {
    expect(horde.at(-1)!.t).toBe(GIFT_LAST_SPAWN_TICK);
    expect(raidSpawnsUntilOf(army)).toBe(GIFT_LAST_SPAWN_TICK);
    expect(army.at(-1)).toMatchObject({ retreat: true, t: GIFT_SPAWN_TICK + GIFT_MAX_SECONDS * 80 });
  });
});
