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
    expect(badges).toHaveLength(40);
    expect(PIT_FLOOR_SPOTS).toHaveLength(10);
    expect(badges.slice(0, 10).map((badge) => badge.className.match(/pit-floor--(\w+)/)?.[1])).toEqual([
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
    expect(document.querySelector(".pit-window__progress")!.textContent).toContain("Floors cleared: 4 of 40");
    expect(document.querySelectorAll(".pit-window__pip")).toHaveLength(10);
  });

  it("opens the next floor's card by itself, with its loot, reward and Attack", () => {
    const attack = vi.fn();
    const screen = new PitScreen(host(), { attack });
    screen.setData(previewPit(39));
    const card = document.querySelector<HTMLElement>(".pit-card")!;
    expect(card.dataset["floor"]).toBe("40");
    expect(card.querySelectorAll(".pit-card__loot .pit-card__amount")).toHaveLength(4);
    expect(card.querySelector(".pit-card__reward")!.textContent).toContain("100 Shiny+ 10% more storage");
    const go = card.querySelector<HTMLButtonElement>(".pit-floor__attack")!;
    go.click();
    go.click();
    expect(attack).toHaveBeenCalledTimes(1);
    expect(go.disabled).toBe(true);
    screen.enableAttack();
    expect(go.disabled).toBe(false);
  });

  it("shows a locked floor's loot on tap, without Attack, and shows only a shape in the cage until it is cleared", () => {
    const screen = new PitScreen(host(), { attack: () => undefined });
    screen.setData(previewPit(4));
    document.querySelector<HTMLButtonElement>('.pit-floor[data-floor="20"]')!.click();
    const card = document.querySelector<HTMLElement>(".pit-card")!;
    expect(card.dataset["floor"]).toBe("20");
    expect(card.querySelector(".pit-floor__attack")).toBeNull();
    expect(document.querySelectorAll(".pit-card")).toHaveLength(1);
    expect(document.querySelectorAll(".pit-map__caged")).toHaveLength(1);
    expect(document.body.textContent).not.toContain("Gobbard");
    screen.setData(previewPit(20));
    expect(document.querySelector(".pit-map__caged")).toBeNull();
  });

  it("lays a second painting under the first for floors 11 to 20", () => {
    const pit = previewPit(4);
    const floors = Array.from({ length: 20 }, (_, i) => ({ floor: i + 1, baseid: String(401 + i), cleared: false, best: 0, loot: 1 }));
    new PitScreen(host(), { attack: () => undefined }).setData({ ...pit, floors, floorsOpen: 20, next: 11 });
    expect(document.querySelectorAll(".pit-map__art")).toHaveLength(2);
    const top = (floor: number) => parseFloat(document.querySelector<HTMLElement>(`.pit-floor[data-floor="${floor}"]`)!.style.top);
    expect(top(11)).toBeCloseTo(top(1) + 50, 2);
    expect(top(20)).toBeLessThan(100);
  });

  it("draws the Classic painting and badges with the Classic look", () => {
    setClassicLook(true);
    const screen = new PitScreen(host(), { attack: () => undefined });
    screen.setData(previewPit(0));
    expect(document.querySelector<HTMLImageElement>(".pit-map__art")!.src).toContain("pit-map-classic");
    expect(document.querySelector<HTMLElement>(".pit-floor--next")!.style.backgroundImage).toContain("badge-next-classic");
  });
});
