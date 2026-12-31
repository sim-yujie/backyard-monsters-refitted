import { describe, expect, test } from "bun:test";

import { mostHeld, planGiftAll, type GiftAllCandidate } from "./giftAll.js";

const friend = (userid: number, wishes: GiftAllCandidate["wishes"], amount = 100): GiftAllCandidate => ({
  userid,
  username: `f${userid}`,
  wishes,
  amount,
});

describe("planGiftAll", () => {
  test("each friend gets their first wish; no wish gets the sender's pick; nobody is left out", () => {
    const gifts = planGiftAll([friend(1, ["r4", "r1"]), friend(2, []), friend(3, ["r2"], 50)], "r3");
    expect(gifts.map((g) => [g.userid, g.resource, g.amount, g.wish])).toEqual([
      [1, "r4", 100, 1],
      [2, "r3", 100, 0],
      [3, "r2", 50, 1],
    ]);
  });
});

describe("mostHeld", () => {
  test("the resource held most, the first on a tie", () => {
    expect(mostHeld({ r1: 5, r2: 9, r3: 9, r4: 1 })).toBe("r2");
    expect(mostHeld({ r1: 0, r2: 0, r3: 0, r4: 0 })).toBe("r1");
  });
});
