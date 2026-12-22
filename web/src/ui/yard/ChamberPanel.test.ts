// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import type { BaseLoadResponse, BuildingData, ChampionSaveEntry, YardResponse } from "@/api/types";
import type { YardApi } from "@/api/yard";
import type { ChampionActions } from "@/api/yardChampion";
import { setClassicLook } from "@/game/classicLook";
import { YardStore } from "@/game/yard/YardStore";
import { ChamberPanel } from "./ChamberPanel";

/**
 * The Champion Chamber's controls (#125): the champion in the cage with
 * Freeze, the frozen ones with Thaw, and the reasons either cannot run. The
 * rules are `game/yard/championModel.test.ts`'s; this checks the wiring.
 */

const T0 = 2_000_000;
const HOUR = 3_600;

const CAGE: BuildingData = { id: 3, t: 114, l: 1, X: 0, Y: 0 };
const CHAMBER: BuildingData = { id: 4, t: 119, l: 1, X: 200, Y: 0 };

const champ = (overrides: Partial<ChampionSaveEntry> = {}): ChampionSaveEntry => ({
  t: 1,
  hp: 40_000,
  l: 1,
  ft: T0 + 5 * HOUR,
  fd: 0,
  fb: 0,
  pl: 1,
  status: 0,
  ...overrides,
});

const never = <R>() => new Promise<R>(() => undefined);

const setup = (champion: ChampionSaveEntry[], buildings: BuildingData[] = [CAGE, CHAMBER]) => {
  const store = new YardStore({
    save: {
      error: 0,
      currenttime: T0,
      savetime: T0,
      resources: {},
      credits: 0,
      buildingdata: Object.fromEntries(buildings.map((one) => [String(one.id), one])),
      buildinghealthdata: {},
      storedata: {},
      monsters: { housed: {} },
      champion,
    } as unknown as BaseLoadResponse,
    api: { state: vi.fn(() => never<YardResponse<null>>()) } as unknown as YardApi,
    clock: () => T0,
    timers: { set: () => 0, clear: () => undefined },
  });
  const freeze = vi.fn(() => never());
  const thaw = vi.fn(() => never());
  const panel = new ChamberPanel({ store, actions: { freeze, thaw } as unknown as ChampionActions });
  document.body.replaceChildren(panel.head, panel.element);
  panel.show();
  return { element: panel.element, head: panel.head, panel, freeze, thaw };
};

afterEach(() => {
  document.body.replaceChildren();
  setClassicLook(false);
});

/** A card's compact Freeze or Thaw. */
const act = (root: HTMLElement, champion: string, which: "freeze" | "thaw") =>
  root.querySelector<HTMLButtonElement>(`[data-champion="${champion}"] .chamber-card__act--${which}`)!;

/** Opens a card's details (a pop-up on the page) and returns them. */
const details = (root: HTMLElement, champion: string): HTMLElement => {
  root.querySelector<HTMLButtonElement>(`[data-champion="${champion}"] .chamber-card__open`)!.click();
  return document.querySelector<HTMLElement>(".chamber-detail")!;
};

const locked = (button: HTMLButtonElement) => button.getAttribute("aria-disabled") === "true";

const order = (root: HTMLElement) =>
  [...root.querySelectorAll<HTMLElement>(".chamber-card")].map((one) => one.dataset["champion"]);

describe("ChamberPanel: one row, the caged champion first (owner, 30 Nov 2026)", () => {
  it("freezes the champion in the cage in one tap", () => {
    const { element, freeze } = setup([champ()]);
    const card = element.querySelector<HTMLElement>(".chamber-card--caged")!;
    expect(card.dataset["champion"]).toBe("G1");
    const button = act(element, "G1", "freeze");
    expect(locked(button)).toBe(false);
    expect(button.querySelector(".chamber-card__act-need")).toBeNull();
    button.click();
    expect(freeze).toHaveBeenCalledTimes(1);
  });

  it("will not freeze an injured or hungry champion: its need on the button, the sentence on tap", () => {
    const hurt = setup([champ({ hp: 100 })]);
    const button = act(hurt.element, "G1", "freeze");
    expect(locked(button)).toBe(true);
    expect(button.querySelector(".chamber-card__act-need")!.textContent).toBe("Heal it first");
    expect(button.title).toContain("Heal Gorgo to full health");
    button.click();
    expect(hurt.freeze).not.toHaveBeenCalled();
    expect(hurt.head.hidden).toBe(false);
    expect(hurt.head.textContent).toContain("Heal Gorgo to full health");
    const hungry = setup([champ({ ft: T0 - 1 })]);
    expect(act(hungry.element, "G1", "freeze").title).toBe("Feed Gorgo before you freeze it.");
    expect(details(hungry.element, "G1").querySelector(".chamber-card__fed--hungry")!.textContent).toContain("Hungry");
  });

  it("shows a frozen champion iced over with two numbers and Thaw; the details have every stat and the clock", () => {
    const { element, thaw } = setup([champ({ t: 2, status: 1, ft: 5 * HOUR, hp: 12_000, nm: "Rex" })]);
    const card = element.querySelector<HTMLElement>(".chamber-card--frozen")!;
    expect(card.dataset["champion"]).toBe("G2");
    expect(card.querySelector(".chamber-card__picture")!.getAttribute("src")).toBe("/portraits/G2-L1.webp");
    expect(card.querySelector(".chamber-card__level")!.textContent).toBe("L1");
    expect(card.querySelector(".chamber-card__name")!.textContent).toBe("Rex");
    expect([...card.querySelectorAll<HTMLElement>(".champion__stat")].map((one) => one.dataset["stat"])).toEqual([
      "health",
      "damage",
    ]);
    expect(card.querySelector(".chamber-card__fed")).toBeNull();
    const sheet = details(element, "G2");
    expect(sheet.querySelector(".panel__title, h2")?.textContent ?? sheet.textContent).toContain("Rex");
    expect([...sheet.querySelectorAll<HTMLElement>(".champion__stat")].map((one) => one.dataset["stat"])).toEqual(
      expect.arrayContaining(["health", "damage", "speed"]),
    );
    expect(sheet.querySelector(".chamber-card__fed")!.textContent).toContain("5h 0m");
    expect(sheet.querySelector(".champion-act--thaw .champion-act__short")!.textContent).toBe("Into the cage");
    act(element, "G2", "thaw").click();
    expect(thaw).toHaveBeenCalledWith(2);
  });

  it("shows a buffing champion's buff in place of its damage", () => {
    const { element } = setup([champ({ t: 3, status: 1, ft: HOUR, hp: 9_000, l: 6 })]);
    const stats = [...element.querySelectorAll<HTMLElement>('[data-champion="G3"] .champion__stat')];
    expect(stats.map((one) => one.dataset["stat"])).toEqual(["health", "buff"]);
    expect(stats[1]!.textContent).toMatch(/^Buff /);
  });

  it("calls Krampus's chill a Debuff on his card and in his details", () => {
    const { element } = setup([champ({ t: 7, status: 1, ft: HOUR, hp: 9_000, l: 6 })]);
    const words = '[data-stat="buff"]';
    expect(element.querySelector(`[data-champion="G7"] ${words}`)!.textContent).toBe("Debuff 30%");
    expect(details(element, "G7").querySelector(words)!.textContent).toBe("Debuff 30%");
  });

  it("cuts each picture to the creature, so a level-1 Korath is no speck; Krallen keeps her frame", () => {
    const { element } = setup([champ({ t: 4, status: 1, ft: HOUR, hp: 9_000 }), champ({ t: 5, status: 1, ft: HOUR, hp: 9_000 })]);
    const korath = element.querySelector<HTMLElement>('[data-champion="G4"] .chamber-card__frame')!;
    expect(korath.classList.contains("chamber-card__frame--cut")).toBe(true);
    expect(Number.parseFloat(korath.style.getPropertyValue("--crop-size"))).toBeGreaterThan(150);
    const krallen = element.querySelector<HTMLElement>('[data-champion="G5"] .chamber-card__frame')!;
    expect(krallen.classList.contains("chamber-card__frame--cut")).toBe(false);
  });

  it("shows Flash's own champion pictures with the Classic look on", () => {
    setClassicLook(true);
    const { element } = setup([champ({ l: 3 }), champ({ t: 2, status: 1, ft: HOUR, hp: 12_000, l: 5 })]);
    const picture = (champion: string) =>
      element.querySelector(`[data-champion="${champion}"] .chamber-card__picture`)!.getAttribute("src");
    expect(picture("G1")).toBe("/assets/monsters/G1_L3-150.png");
    expect(picture("G2")).toBe("/assets/monsters/G2_L5-150.png");
    expect(element.querySelector('img[src*="/portraits/"]')).toBeNull();
  });

  it("lists the caged champion first, then the frozen ones in catalogue order", () => {
    const { element } = setup([
      champ({ t: 5, status: 1, ft: HOUR, hp: 9_000 }),
      champ({ t: 3, status: 1, ft: HOUR, hp: 9_000 }),
      champ({ t: 2, status: 0 }),
      champ({ t: 1, status: 1, ft: HOUR, hp: 12_000 }),
    ]);
    expect(order(element)).toEqual(["G2", "G1", "G3", "G5"]);
  });

  it("says once, over the row, that the cage is full; the Thaws are locked without a line each", () => {
    const full = setup([champ(), champ({ t: 2, status: 1, ft: HOUR, hp: 12_000 }), champ({ t: 3, status: 1, ft: HOUR, hp: 9_000 })]);
    expect(full.head.hidden).toBe(false);
    expect(full.head.textContent).toBe("Cage is full: freeze Gorgo to thaw another.");
    expect(full.element.textContent).not.toContain("Cage is full");
    const blocked = act(full.element, "G2", "thaw");
    expect(locked(blocked)).toBe(true);
    expect(blocked.title).toContain("Freeze Gorgo first");
    blocked.click();
    expect(full.thaw).not.toHaveBeenCalled();
    expect(full.head.textContent).toContain("Freeze Gorgo first");
    expect(full.head.classList.contains("chamber__head--flash")).toBe(true);
    const damaged = setup([champ({ t: 2, status: 1, ft: HOUR, hp: 12_000 })], [CAGE, { ...CHAMBER, hp: 500 }]);
    expect(locked(act(damaged.element, "G2", "thaw"))).toBe(true);
    expect(damaged.head.textContent).toContain("damaged");
  });

  it("lets Krallen thaw while the cage is full, and says so", () => {
    const { element, head, thaw } = setup([champ(), champ({ t: 5, status: 1, ft: HOUR, hp: 9_000, l: 3 })]);
    // Only Krallen on ice: nothing is locked, so no line.
    expect(head.hidden).toBe(true);
    const krallen = act(element, "G5", "thaw");
    expect(locked(krallen)).toBe(false);
    expect(krallen.title).toBe("Thaw Krallen to wake beside the cage.");
    krallen.click();
    expect(thaw).toHaveBeenCalledWith(5);
    const both = setup([champ(), champ({ t: 2, status: 1, ft: HOUR, hp: 12_000 }), champ({ t: 5, status: 1, ft: HOUR, hp: 9_000 })]);
    expect(both.head.textContent).toBe("Cage is full: freeze Gorgo to thaw another. Krallen doesn't need the cage.");
  });

  it("keeps the row's scroll and the open details over a redraw", () => {
    const { element, panel } = setup([champ(), champ({ t: 2, status: 1, ft: HOUR, hp: 12_000 })]);
    const row = element.querySelector<HTMLElement>(".chamber__row")!;
    row.scrollLeft = 120;
    details(element, "G2");
    panel.show();
    expect(element.querySelector(".chamber__row")).toBe(row);
    expect(row.scrollLeft).toBe(120);
    expect(document.querySelectorAll(".chamber-detail")).toHaveLength(1);
    expect(document.querySelector(".chamber-detail")!.textContent).toContain("Drull");
  });

  it("shows the chamber's own picture when no champion is in it or the cage", () => {
    const { element } = setup([]);
    expect(element.querySelector(".chamber-card")).toBeNull();
    expect(element.querySelector(".chamber__empty-art")).not.toBeNull();
    expect(element.textContent).toContain("No champion on ice yet");
  });
});
