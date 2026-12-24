import { afterEach, beforeEach, describe, expect, mock, test } from "bun:test";

/**
 * Brukkarg War's prizes as a landing pays them (owner, 30 Nov 2026): Glimmers
 * for yards 1-4, and the 5th yard clears the run, once, its prize waiting for
 * the pick. The yard store's prize marks in memory (the SQL is
 * `yardStore.db.test.ts`), the coins and clears in their memory stores.
 */

const marks = new Set<string>();
mock.module("./yardStore.js", () => ({
  markPrizePaid: async (_em: unknown, userid: number, run: string, count: number) => {
    const key = `${userid}:${run}:${count}`;
    if (marks.has(key)) return false;
    marks.add(key);
    return true;
  },
}));

const { payYardPrizes } = await import("./yardPrizes.js");
const { BRUKWAR_GLIMMERS, CARNAGE_GLIMMERS, yardEventByKey } = await import("../../../game-data/events/yardEvents.js");
const { memoryCoinStore, useCoinStore } = await import("../eventCoins.js");
const { memoryClearStore, useClearStore } = await import("../eventClears.js");

const em = {} as never;
const NOW = 1_900_000_000;
const RUN = "brukwar-1899990000";
const brukwar = yardEventByKey("brukwar")!;
const carnage = yardEventByKey("carnage")!;

let coins = memoryCoinStore();
let clears = memoryClearStore();
let restore: (() => void)[] = [];
beforeEach(() => {
  marks.clear();
  coins = memoryCoinStore();
  clears = memoryClearStore();
  const before = [useCoinStore(coins), useClearStore(clears)] as const;
  restore = [() => useCoinStore(before[0]), () => useClearStore(before[1])];
});
afterEach(() => restore.forEach((undo) => undo()));

describe("Brukkarg War's prizes", () => {
  test("yards 1-4 pay their Glimmers; the 5th clears the run, its prize waiting; a replay pays nothing", async () => {
    for (let beaten = 1; beaten <= 4; beaten++) {
      const paid = await payYardPrizes(em, 7, RUN, brukwar, beaten, {}, NOW);
      expect(paid).toEqual([{ yards: beaten, glimmers: BRUKWAR_GLIMMERS[beaten - 1] }]);
    }
    expect(coins.balances.get(7)).toBe(BRUKWAR_GLIMMERS.reduce((sum, one) => sum + one, 0));
    expect((await clears.read(em, 7)).total).toBe(0);

    expect(await payYardPrizes(em, 7, RUN, brukwar, 5, {}, NOW)).toEqual([{ yards: 5, clear: true }]);
    expect((await clears.read(em, 7)).waiting).toEqual([{ run: RUN, event: "brukwar", clearedAt: NOW, pick: null }]);

    // The same landing again, or a second tab's: nothing more.
    expect(await payYardPrizes(em, 7, RUN, brukwar, 5, {}, NOW)).toEqual([]);
    expect((await clears.read(em, 7)).total).toBe(1);
  });

  test("the bonus yards pay 40, 60 and 80, once each, and never a second clear", async () => {
    for (let beaten = 1; beaten <= 5; beaten++) await payYardPrizes(em, 7, RUN, brukwar, beaten, {}, NOW);
    const before = coins.balances.get(7)!;
    const paid = [];
    for (const beaten of [6, 7, 8, 8]) paid.push(await payYardPrizes(em, 7, RUN, brukwar, beaten, {}, NOW));
    expect(paid).toEqual([[{ yards: 6, glimmers: 40 }], [{ yards: 7, glimmers: 60 }], [{ yards: 8, glimmers: 80 }], []]);
    expect(coins.balances.get(7)! - before).toBe(180);
    expect((await clears.read(em, 7)).total).toBe(1);
  });

  test("a later run clears again; Creature Carnage never clears", async () => {
    await payYardPrizes(em, 7, RUN, brukwar, 5, {}, NOW);
    await payYardPrizes(em, 7, "brukwar-1900990000", brukwar, 5, {}, NOW + 1_000_000);
    expect((await clears.read(em, 7)).waiting.map((one) => one.run)).toEqual([RUN, "brukwar-1900990000"]);

    const paid = await payYardPrizes(em, 8, "carnage-1899990000", carnage, 10, {}, NOW);
    expect(paid.map((one) => one.glimmers)).toEqual([...CARNAGE_GLIMMERS]);
    expect(paid.some((one) => one.clear)).toBe(false);
    expect((await clears.read(em, 8)).total).toBe(0);
  });
});
