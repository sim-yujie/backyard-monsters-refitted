import { beforeEach, describe, expect, mock, test } from "bun:test";

/**
 * The fling room an attack starts with (patch 10.1, owner 4 Dec 2026): the
 * highest Flinger among the yards the attack flings from, 500 / 1,000 /
 * 1,750 / 2,250, read as of now (`flingerLevelsNow`, mocked here).
 */

let levels = new Map<string, number | undefined>();
const asked: string[][] = [];
mock.module("../../yard/flingerLevelsNow.js", () => ({
  flingerLevelsNow: async (baseids: readonly string[]) => {
    asked.push([...baseids]);
    return new Map([...levels].filter(([baseid]) => baseids.includes(baseid)));
  },
}));

const { flingRoomAtStart, flingerLevelOfYards } = await import("./flingRoomAtStart.js");

const MAIN = { baseid: "1000", flinger: 1 };

beforeEach(() => {
  levels = new Map();
  asked.length = 0;
});

describe("flingRoomAtStart", () => {
  test("follows the main yard's Flinger level, 1 to 4 (Map Room 1, event yards)", async () => {
    const rooms: (number | undefined)[] = [];
    for (const level of [1, 2, 3, 4]) {
      levels = new Map([["1000", level]]);
      rooms.push(await flingRoomAtStart(MAIN, ["1000"]));
    }
    expect(rooms).toEqual([500, 1000, 1750, 2250]);
  });

  test("takes the highest Flinger of the yards that reach the target (Map Room 2)", async () => {
    levels = new Map([
      ["1000", 1],
      ["2000", 3],
      ["3000", 4],
    ]);
    // The outpost at 3000 does not reach: it is not among the yards asked.
    expect(await flingRoomAtStart(MAIN, ["1000", "2000"])).toBe(1750);
    expect(asked.at(-1)).toEqual(["1000", "2000"]);
    // The main yard out of reach, one outpost in.
    expect(await flingRoomAtStart(MAIN, ["2000"])).toBe(1750);
  });

  test("asks the main yard alone when the attack names no yards", async () => {
    levels = new Map([["1000", 2]]);
    expect(await flingRoomAtStart(MAIN, [])).toBe(1000);
    expect(asked.at(-1)).toEqual(["1000"]);
  });

  test("a Flinger on its first build is level 0: no room", async () => {
    levels = new Map([["1000", 0]]);
    expect(await flingRoomAtStart({ baseid: "1000", flinger: 0 }, ["1000"])).toBe(0);
  });

  test("the main yard falls back on its stored column; nothing readable leaves no room (2,250)", async () => {
    levels = new Map([["1000", undefined]]);
    expect(await flingRoomAtStart({ baseid: "1000", flinger: 2 }, ["1000"])).toBe(1000);
    expect(await flingerLevelOfYards({ baseid: "1000", flinger: null }, ["1000"])).toBeUndefined();
    expect(await flingRoomAtStart({ baseid: "1000", flinger: null }, ["1000"])).toBeUndefined();
    // An outpost whose row is gone counts for nothing.
    expect(await flingRoomAtStart({ baseid: "1000", flinger: null }, ["2000"])).toBeUndefined();
  });

  test("a Flinger past level 4 never carries more than 2,250", async () => {
    levels = new Map([["1000", 6]]);
    expect(await flingRoomAtStart(MAIN, ["1000"])).toBe(2250);
  });
});
