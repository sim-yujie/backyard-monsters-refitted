import { describe, expect, test } from "bun:test";
import { HELPS_COUNTED_PER_FRIEND_DAY, helpsCounted } from "./friendCounts.js";

describe("helpsCounted (Good Neighbour, Yard Saint)", () => {
  test("at most 10 helps to one friend a UTC day count", () => {
    expect(HELPS_COUNTED_PER_FRIEND_DAY).toBe(10);
    expect(helpsCounted(0, 1)).toBe(1);
    expect(helpsCounted(9, 1)).toBe(1);
    expect(helpsCounted(10, 1)).toBe(0);
    expect(helpsCounted(7, 10)).toBe(3);
    expect(helpsCounted(0, 10)).toBe(10);
    expect(helpsCounted(25, 3)).toBe(0);
  });
});
