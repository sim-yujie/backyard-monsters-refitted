import { describe, expect, it } from "vitest";
import {
  INVITE_PRICE,
  LEGACY_INVITE_PRICE,
  OWN_MOVE_PRICE,
  invitedMovePrice,
  movePriceText,
  storageTooSmall,
  storageBelowText,
} from "./movePrice";

describe("the price of moving a main yard", () => {
  it("is flat: 30M or 1,500 Shiny, 15M or 750 Shiny a side, 10M or 1,200 Shiny where only the invited player pays", () => {
    expect(OWN_MOVE_PRICE).toEqual({ resources: 30_000_000, shiny: 1_500 });
    expect(INVITE_PRICE).toEqual({ resources: 15_000_000, shiny: 750 });
    expect(LEGACY_INVITE_PRICE).toEqual({ resources: 10_000_000, shiny: 1_200 });
    expect(invitedMovePrice(true)).toBe(INVITE_PRICE);
    expect(invitedMovePrice(false)).toBe(LEGACY_INVITE_PRICE);
  });

  it("says the price", () => {
    expect(movePriceText(30_000_000)).toBe("30,000,000 of each resource");
    expect(movePriceText(1_500, "shiny")).toBe("1,500 Shiny");
  });

  it("names the storage only when it is why the player cannot pay", () => {
    const held = { r1: 60_000_000, r2: 60_000_000, r3: 60_000_000, r4: 5 };
    expect(storageTooSmall(held, 30_000_000, 23_050_000)).toBe(true);
    // They hold enough already, over their storage.
    expect(storageTooSmall({ ...held, r4: 60_000_000 }, 30_000_000, 23_050_000)).toBe(false);
    // They only need to collect more.
    expect(storageTooSmall(held, 15_000_000, 23_050_000)).toBe(false);
    // Not known.
    expect(storageTooSmall(held, 30_000_000, 0)).toBe(false);
    expect(storageBelowText("The move", 30_000_000, 23_050_000)).toBe(
      "The move costs 30,000,000 of each resource, but you can store only 23,050,000 of each.",
    );
  });
});
