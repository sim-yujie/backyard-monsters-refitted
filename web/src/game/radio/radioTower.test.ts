import { describe, expect, it } from "vitest";
import { opensRadio, RADIO_TOWER_TYPE } from "./radioTower";

describe("a tap on the Radio Tower", () => {
  const tower = { type: RADIO_TOWER_TYPE, level: 1, hp: null, maxHp: 3400, countdown: null };
  it("opens its window when it is built and whole", () => {
    expect(opensRadio(tower)).toBe(true);
    expect(opensRadio({ ...tower, hp: 3400 })).toBe(true);
  });
  it("opens its card, with Repair, when it is hurt, and when it is being built", () => {
    expect(opensRadio({ ...tower, hp: 0 })).toBe(false);
    expect(opensRadio({ ...tower, level: 0, countdown: { kind: "build", endsAt: 5, seconds: 5 } as never })).toBe(false);
    expect(opensRadio({ ...tower, type: 150 })).toBe(false);
  });
});
