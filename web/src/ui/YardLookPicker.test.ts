// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { activeTake } from "@/game/yard/ambient/activeTake";
import { resetWeatherForTests, WEATHER_KEY, weatherChoice } from "@/game/yard/ambient/weather";
import { LOOK_KEY, lookChoice, resetYardChoicesForTests, TIME_KEY, timePick } from "@/game/yard/ambient/yardChoice";
import { YardLookPicker } from "./YardLookPicker";

afterEach(() => {
  document.body.replaceChildren();
  localStorage.clear();
  resetYardChoicesForTests();
  resetWeatherForTests();
});

const option = (row: string, value: string): HTMLButtonElement | null =>
  document.querySelector<HTMLButtonElement>(`[aria-label="${row}"] .yard-look-picker__option[data-value="${value}"]`);

describe("YardLookPicker (dev only)", () => {
  it("opens from its chip and sets the player's Look, Time and Weather picks at once, remembered in this browser", () => {
    const picker = new YardLookPicker(document.body);
    picker.mount();
    const chip = document.querySelector<HTMLButtonElement>(".yard-look-picker__chip")!;
    expect(picker.open).toBe(false);
    chip.click();
    expect(picker.open).toBe(true);
    option("Look", "d")!.click();
    option("Time", "night")!.click();
    option("Weather", "snowstorm")!.click();
    expect(lookChoice()).toBe("d");
    expect(timePick()).toEqual({ choice: "night" });
    expect(weatherChoice()).toBe("snowstorm");
    expect(activeTake().id).toBe("d");
    expect(localStorage.getItem(LOOK_KEY)).toBe("d");
    expect(localStorage.getItem(TIME_KEY)).toBe("night");
    expect(localStorage.getItem(WEATHER_KEY)).toBe("snowstorm");
    expect(option("Look", "d")!.getAttribute("aria-pressed")).toBe("true");
    expect(option("Look", "a")!.getAttribute("aria-pressed")).toBe("false");
    expect(chip.textContent).toBe("Look D · Night · Storm");
    picker.destroy();
    expect(document.querySelector(".yard-look-picker")).toBeNull();
  });

  it("offers Plain, A, B, D (no C), the six times and Auto plus the eight weathers (no Mine)", () => {
    new YardLookPicker(document.body).mount();
    const values = (row: string): string[] =>
      [...document.querySelectorAll<HTMLButtonElement>(`[aria-label="${row}"] .yard-look-picker__option`)].map((one) => one.dataset["value"]!);
    expect(values("Look")).toEqual(["placeholder", "a", "b", "d"]);
    expect(values("Time")).toEqual(["real", "dawn", "day", "dusk", "night", "fast"]);
    expect(values("Weather")).toEqual(["auto", "clear", "sunny", "cloudy", "windy", "drizzle", "rain", "snow", "snowstorm"]);
    expect(option("Weather", "")).toBeNull();
  });
});
