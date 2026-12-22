import { describe, expect, it } from "vitest";
import { whyNoFame } from "./fameText";

const at = (iso: string): number => Date.parse(iso) / 1000;

describe("why fame cannot be given now", () => {
  const monday = at("2026-12-28T12:00:00Z");

  it("names the day of the next one, or the hours when it is close", () => {
    expect(whyNoFame({ can: false, reason: "usedThisWeek", nextAt: monday }, at("2026-12-23T12:00:00Z"))).toBe("Next fame Monday");
    expect(whyNoFame({ can: false, reason: "usedThisWeek", nextAt: monday }, at("2026-12-28T07:30:00Z"))).toBe("Next fame in 5 h");
  });

  it("names the date for the same player again, and the level", () => {
    expect(whyNoFame({ can: false, reason: "recently", nextAt: at("2027-01-19T12:00:00Z") })).toBe("Fame again 19 Jan");
    expect(whyNoFame({ can: false, reason: "lowLevel" })).toBe("Level 20 to give fame");
  });

  it("never says that a block is why", () => {
    expect(whyNoFame({ can: false, reason: "unavailable" })).toBe("Can't give fame");
  });
});
