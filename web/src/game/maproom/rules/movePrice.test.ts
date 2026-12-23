import { describe, expect, it } from "vitest";
import { invitedMovePrice, inviteMovePrice, movePriceReason, movePriceText, ownMoveBase, ownMovePrice, priceWithOutposts } from "./movePrice";

describe("the price of moving a main yard (Beta 13)", () => {
  it.each([
    [0, 30_000_000],
    [1, 30_300_000],
    [4, 31_200_000],
    [300, 120_000_000],
    [1_259, 407_700_000],
  ])("own move with %i outposts: %i of each resource", (outposts, price) => {
    expect(ownMovePrice(outposts)).toBe(price);
  });

  it.each([
    [0, 15_000_000],
    [1, 15_150_000],
    [300, 60_000_000],
    [1_259, 203_850_000],
  ])("a share of an invitation with %i outposts: %i of each resource", (outposts, price) => {
    expect(inviteMovePrice(outposts)).toBe(price);
    expect(invitedMovePrice(true, outposts)).toBe(price);
  });

  it("an invitation where only the invited player pays keeps its 10M base", () => {
    expect(invitedMovePrice(false, 0)).toBe(10_000_000);
    expect(invitedMovePrice(false, 50)).toBe(15_000_000);
  });

  it("stays a whole number at every count, and never drops below its base", () => {
    for (let outposts = 0; outposts <= 2_000; outposts += 1) {
      expect(Number.isInteger(ownMovePrice(outposts))).toBe(true);
      expect(Number.isInteger(inviteMovePrice(outposts))).toBe(true);
    }
    expect(priceWithOutposts(100, -5)).toBe(100);
    expect(priceWithOutposts(100, Number.NaN)).toBe(100);
  });

  it("says the price and why", () => {
    expect(movePriceText(30_300_000)).toBe("30,300,000 of each resource");
    expect(movePriceReason(ownMoveBase(3))).toBe("30M + 1% for each outpost you own");
  });
});
