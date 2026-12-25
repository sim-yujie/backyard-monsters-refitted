import { describe, expect, it } from "vitest";
import type { ServerFundPanelView, ServerFundSource } from "./api";
import { convertedLine, fundSentence, monthWords, skippedLine, sourceLine } from "./serverFund";

/** The dashboard's Server fund tab (owner, 15 Dec 2026): what players see, in one line. */

const panel = (fund: ServerFundPanelView["fund"]): ServerFundPanelView => ({
  stored: { goal: fund?.goal ?? 0, donated: fund?.donated ?? 0, month: "2026-12" },
  month: "2026-12",
  fund,
  auto: null,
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

  const source = (rest: Partial<ServerFundSource>): ServerFundSource => ({
    id: "stripe",
    state: "ready",
    total: { amount: 22.01, gross: 26, payments: 3, skipped: [] },
    readAt: null,
    problem: null,
    problemAt: null,
    ...rest,
  });

  it("says a card hidden for want of a first read is not missing its cost", () => {
    const waiting = { ...panel(null), auto: { keepShare: 0.8, sources: [source({ total: null })] } };
    expect(fundSentence({ ...waiting, stored: { ...waiting.stored, goal: 30 } })).toBe("Hidden: this month's donations have not been read yet.");
    expect(fundSentence(waiting)).toBe("Hidden: set a monthly cost to show the card on the News tab.");
  });

  it("says what each source gave, and that Patreon's is an estimate", () => {
    expect(sourceLine(source({}), 0.8)).toBe("3 payments, $26 before fees.");
    expect(sourceLine(source({ id: "patreon", total: { amount: 0.8, gross: 1, payments: 1, skipped: [] } }), 0.8)).toBe(
      "1 payment, $1 before fees. Estimate: 80% is kept.",
    );
    expect(sourceLine(source({ total: null }), 0.8)).toBe("Not read yet this month.");
    expect(sourceLine(source({ state: "off", total: null }), 0.8)).toBe("Not set up on this server.");
  });

  it("names what was left out", () => {
    expect(skippedLine({ why: "currency", currency: "EUR", cents: 800, count: 2 })).toBe(
      "Not counted: 2 payments, EUR 8.00 (not in US dollars).",
    );
    expect(skippedLine({ why: "noRate", currency: "TWD", cents: 9000, count: 1 })).toBe("Not counted: 1 payment, TWD 90.00 (no exchange rate).");
    expect(skippedLine({ why: "noCents", currency: "JPY", cents: 500, count: 1 })).toBe(
      "Not counted: 1 payment in JPY (Patreon's amounts are unclear for a currency without cents).",
    );
  });

  it("says what was changed to dollars", () => {
    expect(convertedLine({ currency: "EUR", cents: 1350, dollars: 14.4, count: 2 })).toBe("Includes EUR 13.50, about $14.40.");
  });
});
