import { describe, expect, test } from "bun:test";
import { MR1_TRIBE_IDS } from "../../game-data/tribes/v1/index.js";
import { BaseType } from "../../enums/Base.js";
import { lowLevelLootBonus } from "../../game-rules/combat/index.js";
import { lootExtrasOf } from "./lootExtras.js";

const NOW = Date.UTC(2026, 11, 23) / 1000;
const ten = async () => 10;
const none = async () => 0;

describe("lootExtrasOf: what each landing adds", () => {
  test("a player's main yard: the alliance alone, and nothing without one", async () => {
    const yard = { baseid: "2291380241207", type: BaseType.MAIN as string };
    expect(await lootExtrasOf(yard, 2, NOW, ten)).toEqual({ alliance: 10 });
    expect(await lootExtrasOf(yard, 2, NOW, none)).toBeUndefined();
  });

  test("a player's outpost also sends the most it pays of one resource, a low level's bonus counted", async () => {
    const outpost = { baseid: "2291380241207", type: BaseType.OUTPOST as string };
    expect(await lootExtrasOf(outpost, 2, NOW, ten, 41)).toEqual({ alliance: 10, most: 10_000_000 });
    expect((await lootExtrasOf(outpost, 2, NOW, none, 1))!.most).toBe(Math.floor(10_000_000 * lowLevelLootBonus(1)));
  });

  test("a Map Room 2 camp adds its 15%, a Map Room 3 one does not", async () => {
    const camp = { baseid: "2291380241209", type: BaseType.TRIBE as string };
    expect(await lootExtrasOf(camp, 2, NOW, ten)).toEqual({ alliance: 10, camp: 15 });
    expect(await lootExtrasOf(camp, 3, NOW, ten)).toEqual({ alliance: 10 });
  });

  test("a Map Room 1 tribe counts no alliance, as its landing does not", async () => {
    const baseid = String([...MR1_TRIBE_IDS][0]);
    expect(await lootExtrasOf({ baseid, type: BaseType.TRIBE }, 1, NOW, ten)).toBeUndefined();
  });
});
