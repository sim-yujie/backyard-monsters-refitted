import { describe, expect, it } from "vitest";
import type { AutoAttackPlanResponse, PlanSummary } from "@/api/autoAttack";
import { ApiError, NetworkError } from "@/api/http";
import {
  agoText,
  autoAttackErrorText,
  capReachedText,
  repeatsLeftLabel,
  movesLineText,
  nextRepeatBackText,
  nextRepeatButtonText,
  noPlanHint,
  planMissedText,
  planSourceText,
  repeatRefusal,
  SHIELDED_REPEAT_TEXT,
  shortfallText,
  waitText,
  yardName,
  yardPlace,
} from "./autoAttackText";

/** What auto-attack says (issue #221). */

const PLAN: PlanSummary = {
  tribe: "Kozu",
  level: 35,
  recordedOn: { baseid: "1000240208", x: 240, y: 208 },
  recordedAt: 1_000_000,
  monsters: { C1: 300, C5: 40 },
  champions: [{ t: 1, l: 5 }],
  bombs: ["tw1", "pb1", "pu0"],
  siege: false,
};

const answer = (overrides: Partial<AutoAttackPlanResponse> = {}): AutoAttackPlanResponse => ({
  error: 0,
  baseid: "1000241208",
  plan: PLAN,
  missing: [],
  outOfRange: false,
  underAttack: false,
  damage: 41,
  ...overrides,
});

describe("autoAttackText", () => {
  it("says which attack a camp repeats, and when", () => {
    expect(planSourceText(PLAN, "1000241208", 1_000_000 + 7_300)).toBe(
      "Repeats your attack on the Kozu camp at 240, 208, 2 h ago",
    );
    expect(planSourceText(PLAN, "1000240208", 1_000_030)).toBe("Repeats your attack on this camp, just now");
    expect(agoText(90)).toBe("1 min ago");
    expect(agoText(86_400 * 3)).toBe("3 days ago");
  });

  it("lists exactly what is missing", () => {
    expect(shortfallText({ kind: "monster", id: "C1", need: 300, have: 288 })).toBe(
      "Pokey: 12 short",
    );
    expect(shortfallText({ kind: "champion", t: 1, reason: "hurt" })).toBe("Gorgo has no health left");
    expect(shortfallText({ kind: "bomb", id: "tw1", reason: "catapult" })).toBe("Catapult, big twigs: your Catapult is too low");
  });

  it("greys Repeat attack out for what the server says", () => {
    expect(repeatRefusal(answer())).toBeNull();
    expect(repeatRefusal(answer({ plan: null }))).toBeNull();
    expect(repeatRefusal(answer({ underAttack: true }))).toContain("attacking this camp");
    expect(repeatRefusal(answer({ outOfRange: true }))).toContain("out of your Flingers' range");
    const missing = [{ kind: "monster" as const, id: "C1", need: 2, have: 1 }];
    expect(repeatRefusal(answer({ missing }))).toBe("Not enough monsters for that attack.");
    expect(repeatRefusal(answer({ missing }), "panel")).toBe("Missing monsters for that attack:");
    expect(repeatRefusal(answer({ missing, underAttack: true }), "panel")).toContain("attacking this camp");
  });

  it("refuses a plan only the shielded outposts could fling: Repeat never ends a shield (desk card pvp-war1)", () => {
    const shielded = [{ baseid: "o", x: 242, y: 208, ends: 9_000 }];
    expect(repeatRefusal(answer({ shielded }))).toBe(SHIELDED_REPEAT_TEXT);
    expect(repeatRefusal(answer({ shielded: [] }))).toBeNull();
  });

  it("refuses a plan whose biggest fling is more than the Flinger holds now (patch 10.1)", () => {
    const overRoom = { biggest: 1750, room: 1000 };
    const text = "This plan flings 1,750 but your Flinger holds 1,000. Attack a fresh camp once by hand to record a new plan.";
    expect(repeatRefusal(answer({ overRoom }))).toBe(text);
    expect(repeatRefusal(answer({ overRoom }), "panel")).toBe(text);
    // Ahead of what is missing; behind someone attacking and out of range.
    expect(repeatRefusal(answer({ overRoom, missing: [{ kind: "monster", id: "C1", need: 2, have: 1 }] }))).toBe(text);
    expect(repeatRefusal(answer({ overRoom, outOfRange: true }))).toContain("out of your Flingers' range");
    expect(repeatRefusal(answer({ overRoom: null }))).toBeNull();
  });

  it("Smart Repeat attack: no room in range is its own refusal, and moves alone refuse nothing", () => {
    expect(repeatRefusal(answer({ noRoom: { need: 900, free: [{ baseid: "1", free: 40 }] } }))).toBe(
      "Not enough Monster Housing in range.",
    );
    expect(repeatRefusal(answer({ moves: [{ from: "a", to: "b", monsters: { C1: 4 } }], movesKey: "a>b:C1=4" }))).toBeNull();
    expect(yardName({ main: true, x: 1, y: 2 })).toBe("Main yard");
    expect(yardName({ main: false, x: 1, y: 2 })).toBe("Outpost");
    expect(yardPlace({ main: false, x: 244, y: 208 })).toBe("244, 208");
    expect(movesLineText(1)).toBe("1 move needed");
    expect(movesLineText(3)).toBe("3 moves needed");
  });

  it("turns the server's refusal into words, with the missing list", () => {
    const refused = new ApiError("You do not have everything that attack used.", {
      status: 409,
      details: { data: { reason: "missing", missing: [{ kind: "monster", id: "C1", need: 2, have: 1 }] } } as never,
    });
    expect(autoAttackErrorText(refused)).toEqual({
      message: "Not enough monsters for that attack.",
      missing: [{ kind: "monster", id: "C1", need: 2, have: 1 }],
    });
    expect(autoAttackErrorText(new ApiError("slow", { status: 429 })).message).toContain("ten auto-attacks");
    expect(autoAttackErrorText(new NetworkError("down", null)).message).toContain("Nothing was spent");
  });
});

describe("why an attack would not save a Repeat plan (patch 8.3)", () => {
  it("a fresh camp says how to save one, without a warning", () => {
    expect(noPlanHint("Abunakki", 35, true)).toEqual({
      text: "Attack a full-health camp with monsters to save a Repeat plan.",
      warn: false,
    });
  });

  it("a camp that is not fresh warns, and names the camp to pick", () => {
    expect(noPlanHint("Abunakki", 35, false)).toEqual({
      text: "Won't save a Repeat plan. Pick a full-health Lv 35 Abunakki camp.",
      warn: true,
    });
  });

  it("an older server sends no flag: the camp reads as fresh", () => {
    expect(noPlanHint("Abunakki", 35, undefined)).toEqual(noPlanHint("Abunakki", 35, true));
  });

  it("the Attack over line, for bombs alone and for a damaged camp", () => {
    expect(planMissedText("no-monsters", "Abunakki", 35)).toBe(
      "Repeat plan not saved: bombs alone won't save. Send monsters too on a full-health camp.",
    );
    expect(planMissedText("camp-damaged", "Abunakki", 35)).toBe(
      "Repeat plan not saved: camp was damaged (heals in 12 h). Attack a full-health Lv 35 Abunakki camp.",
    );
    expect(planMissedText("camp-damaged", "Abunakki", null)).toBe(
      "Repeat plan not saved: camp was damaged (heals in 12 h). Attack a full-health Abunakki camp.",
    );
  });
});

describe("Repeat attack's cap (beta 12)", () => {
  it("a wait in hours and minutes, rounded up so it never reads 0", () => {
    expect(waitText(2 * 3_600 + 600)).toBe("2h 10m");
    expect(waitText(2 * 3_600 + 599)).toBe("2h 10m");
    expect(waitText(3 * 3_600)).toBe("3h");
    expect(waitText(47 * 60)).toBe("47m");
    expect(waitText(5)).toBe("1m");
    expect(waitText(-30)).toBe("1m");
    expect(waitText(23 * 3_600 + 59 * 60 + 1)).toBe("24h");
  });

  it("the meter's line and the greyed button's words", () => {
    const now = 1_000;
    expect(nextRepeatBackText({ left: 73, cap: 100, nextBackAt: now + 7_800 }, now)).toBe("Next one back in 2h 10m");
    expect(nextRepeatBackText({ left: 100, cap: 100, nextBackAt: null }, now)).toBeNull();
    expect(nextRepeatButtonText({ left: 0, cap: 100, nextBackAt: now + 7_800 }, now)).toBe("Next Repeat in 2h 10m");
    expect(capReachedText({ cap: 100 })).toBe("All 100 Repeats used. Attack by hand.");
  });

  it("Monster Dominion counts the day's attacks, which come back together", () => {
    const repeats = { left: 40, cap: 100, nextBackAt: 7_800, daily: true } as const;
    expect(repeatsLeftLabel(repeats)).toBe("Attacks left today");
    expect(nextRepeatBackText(repeats, 0)).toBe("Resets in 2h 10m");
    expect(capReachedText(repeats)).toBe("All 100 attacks used today.");
    expect(repeatsLeftLabel({})).toBe("Repeats left");
  });

  it("the server's capReached refusal says when the next one comes back", () => {
    const refused = new ApiError("You have used all your Repeat attacks for the last 24 hours.", {
      status: 409,
      details: { data: { reason: "capReached", repeats: { left: 0, cap: 100, nextBackAt: Date.now() / 1000 + 600 } } },
    });
    expect(autoAttackErrorText(refused).message).toBe("All 100 Repeats used in the last 24 hours. Next one back in 10m.");
  });
});
