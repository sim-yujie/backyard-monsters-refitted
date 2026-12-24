// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setClassicLook } from "@/game/classicLook";
import {
  damageCountText,
  devShowDamageWindow,
  openDamageWindow,
  type DamageWindow,
} from "./DamageWindow";

/** Flash's "Call the repairman!": its words, its picture per look, and no way out but an answer. */

let view: DamageWindow | null;
let onStart: ReturnType<typeof vi.fn>;

const open = (count = 48): DamageWindow =>
  (view = openDamageWindow({ container: document.body, count, onStart }));

const press = (key: string, target: EventTarget = document.activeElement ?? document.body): void => {
  target.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
};

beforeEach(() => {
  document.body.replaceChildren();
  onStart = vi.fn();
  view = null;
});

afterEach(() => {
  view?.close();
  setClassicLook(false);
});

describe("openDamageWindow", () => {
  it("has Flash's title, words and one answer", () => {
    open(48);
    expect(document.querySelector(".panel__title")?.textContent).toBe("Call the repairman!");
    // The count as a big number and two words; the sentence is its words for a screen reader.
    const count = document.querySelector(".damage-window__count")!;
    expect(count.getAttribute("aria-label")).toBe("Your base has 48 damaged buildings.");
    expect(document.querySelector(".damage-window__number")?.textContent).toBe("48");
    expect(document.querySelector(".damage-window__what")?.textContent).toBe("damaged buildings");
    expect(document.querySelector(".damage-window__reason")?.textContent).toBe(
      "Damaged buildings have reduced productivity or just don't work.",
    );
    // One free answer, nothing about paying (owner, 22 Dec 2026).
    const answers = [...document.querySelectorAll(".damage-window__actions button")];
    expect(answers.map((one) => one.textContent)).toEqual(["Repair now"]);
  });

  it("says one building in the singular", () => {
    expect(damageCountText(1)).toBe("Your base has 1 damaged building.");
  });

  it("has no close button, and Escape and the backdrop leave it open", () => {
    open();
    expect(document.querySelector('.damage-window [aria-label^="Close"]')).toBeNull();
    press("Escape");
    press("Escape", document.body);
    const backdrop = document.querySelector<HTMLElement>(".popup-backdrop")!;
    backdrop.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
    expect(document.querySelector(".damage-window")).not.toBeNull();
    expect(onStart).not.toHaveBeenCalled();
  });

  it("focuses the answer", () => {
    open();
    expect(document.activeElement?.classList.contains("damage-window__start")).toBe(true);
  });

  it("the answer closes it and runs once", () => {
    open();
    const start = document.querySelector<HTMLButtonElement>(".damage-window__start")!;
    start.click();
    start.click();
    expect(onStart).toHaveBeenCalledTimes(1);
    expect(document.querySelector(".damage-window")).toBeNull();
  });

  it("shows a new count while open", () => {
    open(48).setCount(3);
    expect(document.querySelector(".damage-window__count")?.getAttribute("aria-label")).toBe("Your base has 3 damaged buildings.");
    expect(document.querySelector(".damage-window__number")?.textContent).toBe("3");
  });

  it("shows Flash's duct-tape monster in both looks", () => {
    for (const classic of [true, false]) {
      setClassicLook(classic);
      open();
      const picture = document.querySelector<HTMLImageElement>(".damage-window__picture")!;
      expect(picture.src).toMatch(/popups\/duct-tape\.png$/);
      view?.close();
    }
  });

  it("the dev switch opens it under a quiet login only when asked", () => {
    expect(devShowDamageWindow("?damageWindow=1")).toBe(true);
    expect(devShowDamageWindow("?skin=auto")).toBe(false);
    expect(devShowDamageWindow("")).toBe(false);
  });
});
