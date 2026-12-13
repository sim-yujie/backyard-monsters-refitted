// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { setClassicLook } from "@/game/classicLook";
import { PIT_FLOOR_SPOTS } from "@/game/inferno/pitMap";
import { PitScreen } from "./PitScreen";
import { previewPit } from "./pitPreview";

/** Moloch's Pit's painted map (beta 12, round 2), as the DOM shows it. */

const host = (): HTMLElement => {
  const node = document.createElement("div");
  document.body.append(node);
  return node;
};

afterEach(() => {
  document.body.replaceChildren();
  setClassicLook(false);
});

describe("PitScreen: the pit's map", () => {
  it("puts one badge per floor on its landing: cleared, next, locked", () => {
    const screen = new PitScreen(host(), { attack: () => undefined });
    screen.setData(previewPit(4));
    const badges = [...document.querySelectorAll<HTMLButtonElement>(".pit-floor")];
    expect(badges).toHaveLength(10);
    expect(PIT_FLOOR_SPOTS).toHaveLength(10);
    expect(badges.map((badge) => badge.className.match(/pit-floor--(\w+)/)?.[1])).toEqual([
      "cleared",
      "cleared",
      "cleared",
      "cleared",
      "next",
      "locked",
      "locked",
      "locked",
      "locked",
      "locked",
    ]);
    expect(badges[4]!.textContent).toBe("5");
    expect(badges[4]!.style.backgroundImage).toContain("badge-next-modern");
    expect(document.querySelector<HTMLImageElement>(".pit-map__art")!.src).toContain("pit-map-modern");
    expect(document.querySelector(".pit-window__progress")!.textContent).toContain("Floors cleared: 4 of 10");
  });

  it("opens the next floor's card by itself, with its loot, reward and Attack", () => {
    const attack = vi.fn();
    const screen = new PitScreen(host(), { attack });
    screen.setData(previewPit(4));
    const card = document.querySelector<HTMLElement>(".pit-card")!;
    expect(card.dataset["floor"]).toBe("5");
    expect(card.querySelectorAll(".pit-card__loot .pit-card__amount")).toHaveLength(4);
    expect(card.querySelector(".pit-card__reward")!.textContent).toContain("Pit Lantern");
    const go = card.querySelector<HTMLButtonElement>(".pit-floor__attack")!;
    go.click();
    go.click();
    expect(attack).toHaveBeenCalledTimes(1);
    expect(go.disabled).toBe(true);
    screen.enableAttack();
    expect(go.disabled).toBe(false);
  });

  it("shows a locked floor's loot on tap, without Attack, and the cage names Gobbard", () => {
    const screen = new PitScreen(host(), { attack: () => undefined });
    screen.setData(previewPit(4));
    document.querySelector<HTMLButtonElement>('.pit-floor[data-floor="10"]')!.click();
    const card = document.querySelector<HTMLElement>(".pit-card")!;
    expect(card.dataset["floor"]).toBe("10");
    expect(card.querySelector(".pit-floor__attack")).toBeNull();
    expect(card.textContent).toContain("Gobbard");
    expect(document.querySelectorAll(".pit-card")).toHaveLength(1);
    expect(document.querySelector(".pit-map__prize")!.textContent).toContain("Gobbard");
  });

  it("draws the Classic painting and badges with the Classic look", () => {
    setClassicLook(true);
    const screen = new PitScreen(host(), { attack: () => undefined });
    screen.setData(previewPit(0));
    expect(document.querySelector<HTMLImageElement>(".pit-map__art")!.src).toContain("pit-map-classic");
    expect(document.querySelector<HTMLElement>(".pit-floor--next")!.style.backgroundImage).toContain("badge-next-classic");
  });
});
