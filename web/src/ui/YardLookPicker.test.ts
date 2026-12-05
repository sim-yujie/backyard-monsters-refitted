// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { activeTake } from "@/game/yard/ambient/activeTake";
import { DEV_PICK_KEY, devPick, resetDevPickForTests } from "@/game/yard/ambient/devOverrides";
import { YardLookPicker } from "./YardLookPicker";

afterEach(() => {
  document.body.replaceChildren();
  localStorage.clear();
  resetDevPickForTests();
});

const option = (row: string, value: string): HTMLButtonElement =>
  document.querySelector<HTMLButtonElement>(`[aria-label="${row}"] .yard-look-picker__option[data-value="${value}"]`)!;

describe("YardLookPicker (dev only)", () => {
  it("opens from its chip and swaps the look, clock and weather at once, remembered in this browser", () => {
    const picker = new YardLookPicker(document.body);
    picker.mount();
    const chip = document.querySelector<HTMLButtonElement>(".yard-look-picker__chip")!;
    expect(picker.open).toBe(false);
    chip.click();
    expect(picker.open).toBe(true);
    option("Look", "c").click();
    option("Time", "22:00").click();
    option("Weather", "rain").click();
    expect(devPick()).toEqual({ look: "c", time: "22:00", weather: "rain" });
    expect(activeTake().id).toBe("c");
    expect(JSON.parse(localStorage.getItem(DEV_PICK_KEY)!)).toEqual({ look: "c", time: "22:00", weather: "rain" });
    expect(option("Look", "c").getAttribute("aria-pressed")).toBe("true");
    expect(option("Look", "a").getAttribute("aria-pressed")).toBe("false");
    expect(chip.textContent).toBe("Look C · Night · Rain");
    picker.destroy();
    expect(document.querySelector(".yard-look-picker")).toBeNull();
  });
});
