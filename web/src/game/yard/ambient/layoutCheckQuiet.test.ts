import { describe, expect, it } from "vitest";
import { SMOOTH_GUARD_KEY, YARD_QUIET } from "../../../../e2e/layout/quietYard";
import { SMOOTH_KEY, smoothKept } from "@/game/smooth/smoothMarks";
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

  it("leaves the smoothness guard alone, as a player who set both settings back (patch 11.6)", () => {
    expect(SMOOTH_GUARD_KEY).toBe(SMOOTH_KEY);
    const now = Date.now();
    const kept = new Map([[SMOOTH_KEY, JSON.stringify({ keptWeather: now, keptQuality: now })]]);
    const store = { getItem: (key: string) => kept.get(key) ?? null, setItem: () => undefined, removeItem: () => undefined };
    expect(smoothKept("weather", store, now)).toBe(true);
    expect(smoothKept("quality", store, now)).toBe(true);
  });

  it("sets nothing else", () => {
    expect(Object.keys(YARD_QUIET).sort()).toEqual([LOOK_KEY, REDUCE_EFFECTS_KEY, WEATHER_KEY].sort());
  });
});
