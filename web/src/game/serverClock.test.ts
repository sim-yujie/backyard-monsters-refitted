import { describe, expect, it } from "vitest";
import { nearerOffset } from "./serverClock";

describe("the server's clock", () => {
  it("takes the first reading and any larger one", () => {
    expect(nearerOffset(null, -4)).toBe(-4);
    expect(nearerOffset(-4, -3.2)).toBe(-3.2);
  });

  it("a slower answer does not put it back", () => {
    expect(nearerOffset(-3.2, -9)).toBe(-3.2);
  });

  it("follows the device's clock when that was changed", () => {
    expect(nearerOffset(10, -3600)).toBe(-3600);
  });
});
