import { describe, expect, it } from "vitest";
import { YARD_QUIET } from "../../../../e2e/layout/quietYard";
import { REDUCE_EFFECTS_KEY } from "@/game/attack/juice";
import { ambientDetail } from "./ambientRules";
import { WEATHER_CHOICES, WEATHER_KEY } from "./weather";
import { LOOK_CHOICES, LOOK_KEY } from "./yardChoice";

/**
 * The layout check holds the living yard still (e2e/layout/quietYard.ts, 9 Dec
 * 2026): without it CI drew a swaying Buttercup yard on the processor behind
 * every window and ran out of time. Its keys must stay the game's own.
 */
describe("the layout check's quiet yard", () => {
  it("turns on Reduce effects, which holds the living yard still", () => {
    expect(YARD_QUIET[REDUCE_EFFECTS_KEY]).toBe("1");
    expect(ambientDetail("high", false, true)).toBe("still");
  });

  it("picks the code-drawn Light look by its saved id", () => {
    expect(LOOK_CHOICES.find((one) => one.id === YARD_QUIET[LOOK_KEY])?.label).toBe("Light");
  });

  it("picks Clear weather by its saved id", () => {
    expect(YARD_QUIET[WEATHER_KEY]).toBe("clear");
    expect(WEATHER_CHOICES).toContain("clear");
  });

  it("sets nothing else", () => {
    expect(Object.keys(YARD_QUIET).sort()).toEqual([LOOK_KEY, REDUCE_EFFECTS_KEY, WEATHER_KEY].sort());
  });
});
