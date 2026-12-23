import { describe, expect, it } from "vitest";
import {
  OWN_MOVE_BASE,
  invitedMovePrice,
  inviteMovePrice,
  movePriceReason,
  movePriceText,
  ownMovePrice,
  priceWithOutposts,
  storageBelowPrice,
  storageBelowText,
} from "./movePrice";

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
    const reason = (outposts: number) => movePriceReason(OWN_MOVE_BASE, ownMovePrice(outposts));
    expect(reason(0)).toBe("30M + 1% for each outpost you own");
    expect(reason(1)).toBe("30M + 1% for your 1 outpost");
    expect(reason(1_259)).toBe("30M + 1% for each of your 1,259 outposts");
  });

  it("names the storage only when it is why the player cannot pay", () => {
    const caps = { r1max: 23_050_000, r2max: 23_050_000, r3max: 23_050_000, r4max: 23_050_000 };
    const held = { r1: 60_000_000, r2: 60_000_000, r3: 60_000_000, r4: 5, ...caps };
    expect(storageBelowPrice(held, 30_300_000)).toBe(23_050_000);
    // They hold enough already, over their storage.
    expect(storageBelowPrice({ ...held, r4: 60_000_000 }, 30_300_000)).toBeNull();
    // They only need to collect more.
    expect(storageBelowPrice(held, 15_000_000)).toBeNull();
    // Not known.
    expect(storageBelowPrice({ r1: 1 }, 30_300_000)).toBeNull();
    expect(storageBelowPrice(null, 30_300_000)).toBeNull();
    expect(storageBelowText("The move", 30_300_000, 23_050_000)).toBe(
      "The move costs 30,300,000 of each resource, but you can store only 23,050,000 of each.",
    );
  });
});
