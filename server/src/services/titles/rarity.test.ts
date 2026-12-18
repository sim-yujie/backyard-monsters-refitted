import { afterEach, describe, expect, test } from "bun:test";

import { rarityOf, setTitleHolders, titleRarity } from "./rarity.js";
import { shownTitleOf } from "./titles.js";

/** Title rarity's tiers (owner 18 Dec 2026): 100+ Common, 10-99 Rare, under 10 Legendary. */
describe("title rarity", () => {
  afterEach(() => setTitleHolders());

  test("the tiers' edges", () => {
    expect(rarityOf(0)).toBe("legendary");
    expect(rarityOf(9)).toBe("legendary");
    expect(rarityOf(10)).toBe("rare");
    expect(rarityOf(99)).toBe("rare");
    expect(rarityOf(100)).toBe("common");
    expect(rarityOf(5000)).toBe("common");
  });

  test("a title nobody holds, and every title before the first count, is Legendary", () => {
    expect(titleRarity("pumpkin-king")).toBe("legendary");
    setTitleHolders(new Map([["pumpkin-king", 242]]));
    expect(titleRarity("beastmaster")).toBe("legendary");
  });

  test("the shown title carries its rarity from the last count", () => {
    setTitleHolders(new Map([["pumpkin-king", 242], ["wave-breaker", 69], ["overtimer", 6]]), new Date());
    expect(shownTitleOf("pumpkin-king")).toEqual({ id: "pumpkin-king", name: "Pumpkin King", rarity: "common" });
    expect(shownTitleOf("wave-breaker")?.rarity).toBe("rare");
    expect(shownTitleOf("overtimer")).toEqual({ id: "overtimer", name: "Overtime", rarity: "legendary" });
  });
});
