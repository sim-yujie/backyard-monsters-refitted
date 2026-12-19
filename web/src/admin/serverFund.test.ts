import { describe, expect, it } from "vitest";
import type { ServerFundPanelView } from "./api";
import { fundSentence, monthWords } from "./serverFund";

/** The dashboard's Server fund tab (owner, 15 Dec 2026): what players see, in one line. */

const panel = (fund: ServerFundPanelView["fund"]): ServerFundPanelView => ({
  stored: { goal: fund?.goal ?? 0, donated: fund?.donated ?? 0, month: "2026-12" },
  month: "2026-12",
  fund,
  updatedAt: null,
  updatedBy: null,
  max: 100_000,
});

describe("the Server fund tab", () => {
  it("names the month", () => {
    expect(monthWords("2026-12")).toBe("December 2026");
    expect(monthWords("2027-01")).toBe("January 2027");
  });

  it("says what players see: hidden, short, or paid with the extra", () => {
    expect(fundSentence(panel(null))).toBe("Hidden: set a monthly cost to show the card on the News tab.");
    expect(fundSentence(panel({ goal: 30, donated: 18, month: "2026-12" }))).toBe("Players see: $18 of $30 this month — $12 short.");
    expect(fundSentence(panel({ goal: 30, donated: 42.5, month: "2026-12" }))).toBe(
      "Players see: paid for ($42.50 of $30), +$12.50 toward next month.",
    );
  });
});
