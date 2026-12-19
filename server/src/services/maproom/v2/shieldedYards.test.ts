import { describe, expect, mock, test } from "bun:test";

mock.module("../../../server.js", () => ({ postgres: { em: {} }, redis: {} }));

const { gaveAny, isShieldUp, spendOrder } = await import("./shieldedYards.js");

/** Desk card pvp-war1 (owner, 15 Dec 2026): which of an attack's sources pays first. */
describe("spendOrder", () => {
  const MAIN = "m";
  const shielded = new Set(["s1", "s2"]);
  const order = (ids: string[]) => spendOrder(ids, (id) => id, MAIN, (id) => shielded.has(id));

  test("the main yard first, then the outposts without a shield, then the shielded ones", () => {
    expect(order(["s1", "o1", "s2", MAIN, "o2"])).toEqual([MAIN, "o1", "o2", "s1", "s2"]);
  });

  test("each group keeps the order it came in", () => {
    expect(order(["o2", "s2", "o1", "s1"])).toEqual(["o2", "o1", "s2", "s1"]);
  });
});

describe("isShieldUp / gaveAny", () => {
  test("a shield is up only while its end is still ahead", () => {
    expect(isShieldUp(1001, 1000)).toBe(true);
    expect(isShieldUp(1000, 1000)).toBe(false);
    expect(isShieldUp(0, 1000)).toBe(false);
    expect(isShieldUp(null, 1000)).toBe(false);
  });

  test("a yard gave something only with a monster in it", () => {
    expect(gaveAny({ C1: 1 })).toBe(true);
    expect(gaveAny({ C1: 0 })).toBe(false);
    expect(gaveAny(undefined)).toBe(false);
  });
});
