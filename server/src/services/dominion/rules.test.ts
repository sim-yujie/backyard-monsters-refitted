import { describe, expect, test } from "bun:test";
import {
  DAILY_ATTACKS,
  DAY,
  dominionDailyBudget,
  dominionPhase,
  spendDominionAction,
  type DominionDailyUsage,
} from "./rules.js";

// Intentionally not midnight UTC. Each event day starts at the same time as Day 1.
const START = Date.UTC(2027, 1, 1, 12) / 1_000;
const END = START + 14 * DAY;

describe("Monster Dominion phase clock", () => {
  test("registration opens one week before play and closes at the start", () => {
    expect(dominionPhase(START, START - 7 * DAY - 1)).toBeNull();
    expect(dominionPhase(START, START - 7 * DAY)).toEqual({ phase: "registration", nextAt: START });
    expect(dominionPhase(START, START - 1)?.phase).toBe("registration");
    expect(dominionPhase(START, START)).toEqual({ phase: "expansion", nextAt: START + DAY });
  });

  test("PvP opens exactly 24 hours into the season and finale starts on day 12", () => {
    expect(dominionPhase(START, START + DAY - 1)?.phase).toBe("expansion");
    expect(dominionPhase(START, START + DAY)).toEqual({ phase: "battle", nextAt: START + 11 * DAY });
    expect(dominionPhase(START, START + 11 * DAY - 1)?.phase).toBe("battle");
    expect(dominionPhase(START, START + 11 * DAY)).toEqual({ phase: "finale", nextAt: END });
  });

  test("results open at the end of day 14 and remain on the event card for seven days", () => {
    expect(dominionPhase(START, END - 1)?.phase).toBe("finale");
    expect(dominionPhase(START, END)).toEqual({ phase: "results", nextAt: END + 7 * DAY });
    expect(dominionPhase(START, END + 7 * DAY - 1)?.phase).toBe("results");
    expect(dominionPhase(START, END + 7 * DAY)).toBeNull();
  });

  test("an invalid start time or clock does not open any phase", () => {
    expect(dominionPhase(Number.NaN, END)).toBeNull();
    expect(dominionPhase(START, Number.POSITIVE_INFINITY)).toBeNull();
    expect(dominionPhase(Number.MAX_SAFE_INTEGER, END)).toBeNull();
  });
});

describe("Monster Dominion action limits", () => {
  test("day 1 permits tribe attacks only", () => {
    expect(spendDominionAction(START, START, "attack-player")).toEqual({ ok: false, reason: "pvp-closed" });
    expect(spendDominionAction(START, START, "attack-tribe")).toEqual({
      ok: true,
      usage: { day: 1, attacks: 1, championSwitches: 0 },
    });
  });

  test("player and tribe attacks use the same pool and the next day starts with 100", () => {
    const state = { day: 2, attacks: DAILY_ATTACKS - 2, championSwitches: 1 };
    const now = START + DAY;
    const first = spendDominionAction(START, now, "attack-player", state);
    expect(first).toEqual({ ok: true, usage: { ...state, attacks: DAILY_ATTACKS - 1 } });
    if (!first.ok) throw new Error("Player attack should be accepted");
    const second = spendDominionAction(START, now, "attack-tribe", first.usage);
    expect(second).toEqual({ ok: true, usage: { ...state, attacks: DAILY_ATTACKS } });
    if (!second.ok) throw new Error("Tribe attack should be accepted");
    expect(spendDominionAction(START, START + 2 * DAY - 1, "attack-player", second.usage)).toEqual({
      ok: false,
      reason: "attack-limit",
    });
    expect(dominionDailyBudget(START, START + 2 * DAY, second.usage)).toMatchObject({
      day: 3, attacksLeft: DAILY_ATTACKS, championSwitchesLeft: 1, resetsAt: START + 3 * DAY,
    });
    expect(dominionDailyBudget(START, START + 2 * DAY, state)?.attacksLeft).toBe(DAILY_ATTACKS);
  });

  test("champion switch allowance is separate from the attack budget", () => {
    const usage: DominionDailyUsage = { day: 2, attacks: DAILY_ATTACKS, championSwitches: 0 };
    const now = START + DAY;
    const first = spendDominionAction(START, now, "switch-champion", usage);
    expect(first).toEqual({ ok: true, usage: { ...usage, championSwitches: 1 } });
    if (!first.ok) throw new Error("First champion switch should be accepted");
    expect(spendDominionAction(START, now, "switch-champion", first.usage)).toEqual({
      ok: false, reason: "champion-switch-limit",
    });
  });

  test("the daily budget is available only during the 14 days of play", () => {
    expect(dominionDailyBudget(START, Number.NaN)).toBeNull();
    expect(dominionDailyBudget(START, START - 1)).toBeNull();
    expect(dominionDailyBudget(START, END - 1)?.day).toBe(14);
    expect(dominionDailyBudget(START, END)).toBeNull();
    expect(spendDominionAction(START, END, "attack-player")).toEqual({ ok: false, reason: "event-closed" });
  });
});
