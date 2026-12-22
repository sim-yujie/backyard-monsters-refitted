// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BaseLoadResponse, BuildingData, YardResponse } from "@/api/types";
import type { YardApi } from "@/api/yard";
import { DEV_DETAILS_KEY, setDevDetails } from "@/app/devDetails";
import { YardStore, type YardUiBinding } from "@/game/yard/YardStore";
import { resetWeekend, setWeekend, type WeekendRun } from "@/game/weekend";
import { topUpPrice } from "@/game/yard/resourcePacks";
import { INFERNO_YARD, type OwnYardTarget } from "@/game/yard/ownYards";
import { buttonUrl } from "@/game/yard/buildButtonArt";
import { panelModel } from "./buildingActions";
import type { Notices } from "@/ui/maproom/Notices";
import { spokenText } from "@/ui/resourceIcon";
import { BuildingPanel, recycledMessage, unusedText, type BuildingPanelOptions } from "./BuildingPanel";
import type * as maproomApi from "@/api/maproom";
import { moveToRandomSpot } from "@/api/maproom";

vi.mock("@/api/maproom", async (original) => ({
  ...(await original<typeof maproomApi>()),
  moveToRandomSpot: vi.fn(),
}));

/**
 * The panel as a player meets it: which buttons each building shows, what
 * the gate line and the Cancel confirmation say, and that each button calls
 * the store's route. The rules behind them are `buildingActions.test.ts`'s;
 * this checks the drawing and the wiring.
 */

const T0 = 2_000_000;

const building = (id: number, t: number, l: number, extra: Partial<BuildingData> = {}): BuildingData => ({
  id,
  t,
  l,
  X: id * 40,
  Y: 0,
  ...extra,
});

const loadOf = (buildings: BuildingData[], extra: Partial<BaseLoadResponse> = {}): BaseLoadResponse =>
  ({
    error: 0,
    currenttime: T0,
    savetime: T0,
    resources: { r1: 1e8, r2: 1e8, r3: 1e8, r4: 1e8 },
    credits: 1_000,
    caps: { r1: 5e8, r2: 5e8, r3: 5e8, r4: 5e8 },
    buildingdata: Object.fromEntries(buildings.map((one) => [String(one.id), one])),
    buildinghealthdata: {},
    storedata: { BEW: { q: 4 } },
    ...extra,
  }) as unknown as BaseLoadResponse;

/** A request that never answers, so the test can look at the panel mid-flight. */
const pendingForever = <R>() => new Promise<YardResponse<R>>(() => undefined);

const fakeApi = () =>
  ({
    state: vi.fn(() => pendingForever<null>()),
    upgrade: vi.fn(() => pendingForever()),
    cancelUpgrade: vi.fn(() => pendingForever()),
    instantUpgrade: vi.fn(() => pendingForever()),
    speedUp: vi.fn(() => pendingForever()),
    shopBuy: vi.fn(() => pendingForever()),
  }) as unknown as YardApi & Record<keyof YardApi, ReturnType<typeof vi.fn>>;

const setup = (
  buildings: BuildingData[],
  id: number,
  options: {
    load?: Partial<BaseLoadResponse>;
    own?: boolean;
    panel?: Partial<BuildingPanelOptions>;
    scene?: Partial<YardUiBinding["scene"]>;
    modal?: HTMLElement;
    target?: OwnYardTarget;
  } = {},
) => {
  const api = fakeApi();
  const store = new YardStore({
    save: loadOf(buildings, options.load),
    ...(options.target ? { target: options.target } : {}),
    api,
    clock: () => T0,
    timers: { set: () => 0, clear: () => undefined },
  });
  const binding: YardUiBinding = {
    store,
    scene: { selectBuilding: vi.fn(), ...options.scene },
    notices: {} as Notices,
    ...(options.modal ? { modal: options.modal } : {}),
  };
  const panel = new BuildingPanel({
    onClose: vi.fn(),
    ...(options.own === false ? {} : { yard: binding }),
    ...options.panel,
  }).mount(document.body);
  const shown = store.building(id);
  if (!shown) throw new Error(`no building ${id}`);
  panel.show(shown);
  return { panel, api, store, element: panel.element };
};

const buttons = (root: HTMLElement): HTMLButtonElement[] => [
  ...root.querySelectorAll<HTMLButtonElement>(".building-panel__health button, .building-panel__actions button, .building-foot button"),
];
const buttonNamed = (root: HTMLElement, text: string): HTMLButtonElement | undefined =>
  buttons(root).find((one) => one.textContent?.startsWith(text));

const HALL = building(1, 14, 5);

/** The footer's Recycle (or Put in storage): the small red plate (desk win-layout1). */
const recycleButton = (root: HTMLElement): HTMLButtonElement | null =>
  root.querySelector<HTMLButtonElement>(".building-foot .building-recycle__open");

/** The health block's bar: its words and its screen-reader value. */
const healthBar = (root: HTMLElement): HTMLElement | null =>
  root.querySelector<HTMLElement>(".building-panel__health .building-health__bar");

/** The info rows as "Label value" lines. */
const infoLines = (root: HTMLElement): string[] =>
  [...root.querySelectorAll(".building-panel__info dt")].map(
    (term) => `${spokenText(term)} ${spokenText(term.nextElementSibling!)}`,
  );

describe("BuildingPanel: a tower at rest", () => {
  it("titles itself with name and level and shows the tower numbers", () => {
    const { element } = setup([HALL, building(2, 20, 4)], 2);
    expect(element.querySelector(".panel__title")?.textContent).toBe("Cannon Tower · Level 4");
    // Health is ONE bar with its numbers (owner, desk win-layout1); what
    // level 5 changes sits in the upgrade plate and nowhere else.
    expect(healthBar(element)?.textContent).toBe("17,640 / 17,640");
    expect(healthBar(element)?.getAttribute("aria-label")).toBe("Health");
    expect(infoLines(element)).toEqual([]);
    expect(element.querySelector<HTMLElement>(".building-panel__info")!.hidden).toBe(true);
    // No INTACT pill.
    expect(element.querySelector(".cell-kind")).toBeNull();
  });

  it("at the top level says nothing about it: the numbers as they are, no upgrade plate", () => {
    const { element } = setup([building(1, 14, 10), building(2, 20, 10)], 2);
    expect(element.querySelector(".building-upgrade")).toBeNull();
    expect(element.textContent).not.toMatch(/highest level/);
    expect(infoLines(element)[0]).toMatch(/^Range /);
  });

  it("the health gain is the maximum's, even on a damaged building, and never an info row", () => {
    const { element } = setup([HALL, building(2, 20, 4, { hp: 5_000 })], 2);
    expect(spokenText(element.querySelector('.building-upgrade__gain[data-row="Health"]')!)).toBe(
      "Health 17,640 → 26,460",
    );
    expect(infoLines(element).some((line) => line.startsWith("Health"))).toBe(false);
  });

  it("no health gain, and no Health row, at the top level", () => {
    const { element } = setup([building(1, 14, 10), building(2, 20, 10)], 2);
    expect(element.querySelector('.building-upgrade__gain[data-row="Health"]')).toBeNull();
    expect(infoLines(element).some((line) => line.startsWith("Health"))).toBe(false);
  });

  it("a harvester's rate and a silo's room as resource icons and numbers", () => {
    const snapper = setup([HALL, building(2, 1, 1)], 2).element;
    expect(infoLines(snapper)).not.toContain("Makes Twigs 720/h");
    expect(spokenText(snapper.querySelector(".building-upgrade__gains")!)).toContain("Makes Twigs 720/h → 1,440/h");
    const silo = setup([HALL, building(2, 6, 1)], 2).element;
    expect(infoLines(silo)).not.toContain("Storage added Twigs Pebbles Putty Goo +7,500");
    expect(spokenText(silo.querySelector(".building-upgrade__gains")!)).toBe(
      "Storage added +7,500 → +15,000 Health 750 → 1,400",
    );
  });

  it("offers Upgrade with its cost and time, and Instant", () => {
    const { element } = setup([HALL, building(2, 20, 4)], 2);
    const block = element.querySelector(".building-upgrade")!;
    const words = spokenText(block);
    expect(block.querySelector(".building-panel__heading")?.textContent).toBe("Lv 4 → 5");
    expect(words).toContain("Upgrade time · 1 worker 6h 45m");
    // The gains, beside the button: icon or word, "now → next".
    // The maximum health's gain comes last, with the heart (owner, 18 Dec).
    expect(spokenText(block.querySelector(".building-upgrade__gains")!)).toBe(
      "Range 190 → 200 Damage 80/s → 100/s Health 17,640 → 26,460",
    );
    expect(block.querySelector('.building-upgrade__gain[data-row="Damage"] img')?.getAttribute("aria-label")).toBe(
      "Damage",
    );
    expect(block.querySelector('.building-upgrade__gain[data-row="Health"] img')?.getAttribute("aria-label")).toBe(
      "Health",
    );
    expect(words).toContain("Twigs");
    expect(words).toContain("Pebbles");
    expect(buttonNamed(element, "Upgrade")?.disabled).toBe(false);
    expect(buttonNamed(element, "Instant")).toBeDefined();
    // Every cost chip is held in full here, so every one reads green, never
    // the gold that read backwards to the owner (#278).
    const chips = block.querySelectorAll(".build-info__fact");
    expect(chips.length).toBeGreaterThan(0);
    expect(block.querySelectorAll(".build-info__fact--ok")).toHaveLength(chips.length);
    expect(block.querySelector(".build-info__fact--short")).toBeNull();
  });

  it("marks only the short resource red on an upgrade the yard cannot afford (#278)", () => {
    const { element } = setup([HALL, building(2, 20, 4)], 2, {
      load: { resources: { r1: 500, r2: 1e8, r3: 1e8, r4: 1e8 } },
    });
    const block = element.querySelector(".building-upgrade")!;
    expect(spokenText(block.querySelector(".build-info__fact--short")!)).toBe("Twigs 1,250,000");
    expect(spokenText(block.querySelector(".build-info__fact--ok")!)).toBe("Pebbles 937,500");
    expect(buttonNamed(element, "Upgrade")?.disabled).toBe(true);
  });

  it("Upgrade calls the upgrade route and is disabled while it runs", () => {
    const { element, api } = setup([HALL, building(2, 20, 4)], 2);
    buttonNamed(element, "Upgrade")!.click();
    expect(api.upgrade).toHaveBeenCalledWith(2);
    expect(buttonNamed(element, "Upgrade")?.disabled).toBe(true);
  });

  it("Instant needs a second tap before it calls the route", () => {
    const { element, api } = setup([HALL, building(2, 20, 4)], 2);
    const instant = buttonNamed(element, "Instant")!;
    instant.click();
    expect(api.instantUpgrade).not.toHaveBeenCalled();
    expect(instant.textContent).toContain("Tap again");
    instant.click();
    expect(api.instantUpgrade).toHaveBeenCalledWith(2);
  });

  it("a shortfall disables Upgrade and says how much more, with the resource icon", () => {
    const { element } = setup([HALL, building(2, 20, 4)], 2, {
      load: { resources: { r1: 1_000_000, r2: 1e8, r3: 1e8, r4: 1e8 } },
    });
    expect(buttonNamed(element, "Upgrade")?.disabled).toBe(true);
    const gate = element.querySelector(".building-panel__gate")!;
    expect(spokenText(gate)).toMatch(/^Need Twigs [\d.,K]+ more\.$/);
  });

  it("a shortfall that fits in storage offers Top up: tap twice to buy it and start (issue #393)", () => {
    const { element, api, store } = setup([HALL, building(2, 20, 4)], 2, {
      load: { resources: { r1: 1_000_000, r2: 1e8, r3: 1e8, r4: 1e8 } },
    });
    const gate = panelModel(store.building(2)!, store).upgrade?.gate;
    if (gate?.reason !== "shortfall") throw new Error("expected a shortfall");
    const price = topUpPrice(gate.shortfall);
    const topUp = buttonNamed(element, "Top up")!;
    expect(topUp.disabled).toBe(false);
    expect(spokenText(topUp.querySelector(".shiny-button__price")!)).toContain(String(price));
    topUp.click();
    expect(api.upgrade).not.toHaveBeenCalled();
    topUp.click();
    expect(api.upgrade).toHaveBeenCalledWith(2, undefined, { topUp: price });
  });

  it("offers no Top up when a cost is over the storage cap, or with too little Shiny to pay it", () => {
    const over = setup([HALL, building(2, 20, 4)], 2, {
      load: { resources: { r1: 0, r2: 1e8, r3: 1e8, r4: 1e8 }, caps: { r1: 10, r2: 5e8, r3: 5e8, r4: 5e8 } },
    }).element;
    expect(buttonNamed(over, "Top up")).toBeUndefined();
    document.body.replaceChildren();
    const poor = setup([HALL, building(2, 20, 4)], 2, {
      load: { resources: { r1: 0, r2: 1e8, r3: 1e8, r4: 1e8 }, credits: 0 },
    }).element;
    expect(buttonNamed(poor, "Top up")?.disabled).toBe(true);
  });

  it("a Town Hall gate reads as one sentence", () => {
    const { element } = setup([building(1, 14, 4), building(2, 21, 4)], 2);
    expect(element.querySelector(".building-panel__gate")?.textContent).toBe("Needs Town Hall 5.");
  });

  it("keeps Details folded behind the footer's Details button, with the full field list inside", () => {
    setDevDetails(true);
    try {
      const { element } = setup([HALL, building(2, 20, 4)], 2);
      const details = element.querySelector<HTMLElement>(".building-panel__details")!;
      const toggle = element.querySelector<HTMLButtonElement>(".building-foot__details")!;
      expect(details.hidden).toBe(true);
      expect(toggle.getAttribute("aria-expanded")).toBe("false");
      expect(details.textContent).toContain("Type id");
      expect(details.textContent).toContain("Footprint");
      toggle.click();
      expect(details.hidden).toBe(false);
      expect(toggle.getAttribute("aria-expanded")).toBe("true");
      toggle.click();
      expect(details.hidden).toBe(true);
    } finally {
      setDevDetails(null);
    }
  });

  it("hides the developer rows by default, the dev server included, and shows them once bymr.devDetails is set (owner, 18 Dec)", () => {
    const devRows = ["Type id", "Footprint", "Position", "Building id", "Art"];
    const detailsText = (): string =>
      setup([HALL, building(2, 20, 4)], 2).element.querySelector(".building-panel__details")!.textContent ?? "";
    try {
      const plain = detailsText();
      for (const row of devRows) expect(plain).not.toContain(row);
      localStorage.setItem(DEV_DETAILS_KEY, "1");
      const opted = detailsText();
      for (const row of devRows) expect(opted).toContain(row);
    } finally {
      localStorage.removeItem(DEV_DETAILS_KEY);
    }
  });

  it("puts Details on the footer's left and the small red Recycle on its right", () => {
    const { element } = setup([HALL, building(2, 20, 4)], 2);
    const foot = element.querySelector<HTMLElement>(".building-foot")!;
    expect(foot.hidden).toBe(false);
    expect(foot.firstElementChild?.classList.contains("building-foot__details")).toBe(true);
    expect(foot.lastElementChild?.querySelector(".building-recycle__open")?.textContent).toBe("Recycle");
    // It comes after the plates.
    expect(element.querySelector(".building-panel__actions")!.compareDocumentPosition(foot) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("shows a player's Details without the developer fields (#150)", () => {
    setDevDetails(false);
    try {
      const { element } = setup([HALL, building(2, 20, 4)], 2);
      const text = element.querySelector(".building-panel__details")!.textContent ?? "";
      for (const field of ["Type id", "Footprint", "Position", "Building id", "Art", "save omits"]) {
        expect(text).not.toContain(field);
      }
      // Fortification is the bar's "F" mark or the Fortify plate, never a row.
      expect(text).not.toContain("Fortification");
    } finally {
      setDevDetails(null);
    }
  });
});

/**
 * Details hold only what the panel does not already show (owner, 10 Nov: an
 * upgrading Flinger's Details repeated "Level 2" from the title, "Health
 * 8,000 / 8,000" from the heart row and "Upgrading 7h 10m" from the job box).
 */
describe("BuildingPanel: Details repeat nothing shown above them", () => {
  const detailTerms = (root: HTMLElement): string[] =>
    [...root.querySelectorAll(".building-panel__details dt")].map((term) => term.textContent ?? "");
  const asPlayer = <T,>(run: () => T): T => {
    setDevDetails(false);
    try {
      return run();
    } finally {
      setDevDetails(null);
    }
  };

  it("an upgrading building: no Level, Health or Upgrading row, so no Details at all", () => {
    asPlayer(() => {
      const { element } = setup([HALL, building(2, 20, 4, { cU: 5_400 })], 2);
      expect(element.querySelector(".panel__title")?.textContent).toMatch(/Level 4$/);
      expect(healthBar(element)?.textContent).toBe("17,640 / 17,640");
      expect(element.querySelector(".building-job .building-panel__heading")?.textContent).toMatch(/^Upgrading/);
      expect(detailTerms(element)).toEqual([]);
      expect(element.querySelector<HTMLElement>(".building-foot__details")!.hidden).toBe(true);
    });
  });

  it("a building under construction: no 'Still being built' or Building row", () => {
    asPlayer(() => {
      const { element } = setup([HALL, building(2, 20, 0, { cB: 20 })], 2);
      expect(element.querySelector(".building-job .building-panel__heading")?.textContent).toMatch(/^Building/);
      const terms = detailTerms(element);
      expect(terms).not.toContain("Level");
      expect(terms).not.toContain("Building");
    });
  });

  it("a building being repaired: no Repairing or Health row", () => {
    asPlayer(() => {
      const { element } = setup([HALL, building(2, 20, 4, { hp: 8_820, rE: 1 })], 2);
      expect(element.querySelector(".building-repair .building-panel__heading")?.textContent).toBe("Repairing");
      const terms = detailTerms(element);
      expect(terms).not.toContain("Repairing");
      expect(terms).not.toContain("Health");
    });
  });

  it("a foreign yard's building still says its level is hidden (its title has no level)", () => {
    asPlayer(() => {
      const { element } = setup([building(1, 14, 5)], 1, { own: false });
      expect(element.querySelector(".panel__title")?.textContent).toBe("Town Hall");
      expect(detailTerms(element)).toContain("Level");
    });
  });
});

describe("BuildingPanel: an upgrade running", () => {
  const upgrading = () => setup([HALL, building(2, 20, 4, { cU: 5_400 })], 2);

  it("shows the countdown, the bar and the three speed-ups, and no Upgrade", () => {
    const { element } = upgrading();
    expect(element.querySelector(".building-job__countdown")?.textContent).toBe("1h 30m");
    expect(element.querySelector('.building-job [role="progressbar"]')?.getAttribute("aria-valuenow")).toBe("78");
    expect(buttonNamed(element, "Finish now")?.disabled).toBe(false);
    expect(buttonNamed(element, "−1 h")?.disabled).toBe(false);
    // Under two hours left: −2 h is refused, with the reason on the button.
    expect(buttonNamed(element, "−2 h")?.disabled).toBe(true);
    expect(buttonNamed(element, "−2 h")?.title).toMatch(/two hours/);
    expect(buttonNamed(element, "Upgrade")).toBeUndefined();
  });

  it("Cancel asks once, stating the refund, then calls the cancel route", () => {
    const { element, api } = upgrading();
    buttonNamed(element, "Cancel upgrade")!.click();
    const confirm = element.querySelector(".building-cancel--confirming")!;
    expect(spokenText(confirm)).toMatch(/^Cancel and get back Twigs .+ Pebbles .+ Putty .+\? Progress is lost\./);
    expect(api.cancelUpgrade).not.toHaveBeenCalled();
    element.querySelector<HTMLButtonElement>(".building-cancel__confirm")!.click();
    expect(api.cancelUpgrade).toHaveBeenCalledWith(2);
  });

  it("Keep upgrading closes the confirmation without calling anything", () => {
    const { element, api } = upgrading();
    buttonNamed(element, "Cancel upgrade")!.click();
    element.querySelector<HTMLButtonElement>(".building-cancel__keep")!.click();
    expect(element.querySelector(".building-cancel--confirming")).toBeNull();
    expect(api.cancelUpgrade).not.toHaveBeenCalled();
  });

  it("Finish now spends only on the second tap, through SP4", () => {
    const { element, api } = upgrading();
    const finish = buttonNamed(element, "Finish now")!;
    finish.click();
    expect(api.speedUp).not.toHaveBeenCalled();
    finish.click();
    expect(api.speedUp).toHaveBeenCalledWith(2, "SP4");
  });
});

describe("BuildingPanel: a held speed-up on a shorter job (patch 6.3)", () => {
  const heldOn = (seconds: number) =>
    setup([HALL, building(2, 20, 4, { cU: seconds })], 2, {
      load: { storedata: { BEW: { q: 4 }, FREESP2: { q: 2 }, FREESP3: { q: 1 } } } as Partial<BaseLoadResponse>,
    });

  it("−1 h and −2 h stay pressable and say the job finishes and what is lost", () => {
    const { element } = heldOn(1_500);
    const minusOne = buttonNamed(element, "−1 h")!;
    const minusTwo = buttonNamed(element, "−2 h")!;
    expect(minusOne.disabled).toBe(false);
    const lines = (button: HTMLElement) =>
      [...button.querySelectorAll(".shiny-button__note-line")].map((line) => line.textContent);
    expect(lines(minusOne)).toEqual(["Finishes now", "35 min unused"]);
    expect(minusOne.getAttribute("aria-label")).toMatch(/Finishes now, 35 min unused/);
    expect(minusOne.classList.contains("shiny-button--noted")).toBe(true);
    expect(minusTwo.disabled).toBe(false);
    expect(lines(minusTwo)).toEqual(["Finishes now", "1 h 35 min unused"]);
  });

  it("the second tap spends the held −1 h, with the note still on the armed button", () => {
    const { element, api } = heldOn(1_500);
    const minusOne = buttonNamed(element, "−1 h")!;
    minusOne.click();
    expect(minusOne.textContent).toContain("Tap again");
    expect(minusOne.textContent).toContain("35 min unused");
    expect(api.speedUp).not.toHaveBeenCalled();
    minusOne.click();
    expect(api.speedUp).toHaveBeenCalledWith(2, "SP2");
  });

  it("a long job shows no note: the hour comes off as before", () => {
    const { element } = heldOn(9_000);
    const minusOne = buttonNamed(element, "−1 h")!;
    expect(minusOne.querySelector<HTMLElement>(".shiny-button__note")?.hidden).toBe(true);
    expect(minusOne.classList.contains("shiny-button--noted")).toBe(false);
  });

  it("five minutes or less: the held ones wait, finishing is free", () => {
    const { element } = heldOn(200);
    const minusOne = buttonNamed(element, "−1 h")!;
    expect(minusOne.disabled).toBe(true);
    expect(minusOne.title).toBe("Five minutes or less left: finish it free.");
  });

  it("unusedText spells whole minutes and hours", () => {
    expect(unusedText(2_100)).toBe("35 min");
    expect(unusedText(5_700)).toBe("1 h 35 min");
    expect(unusedText(3_600)).toBe("1 h");
    expect(unusedText(10)).toBe("1 min");
  });
});

describe("BuildingPanel: buildings without an Upgrade here", () => {
  /** Owner, beta 8: every player upgrades a wall one at a time, like any building. */
  it("a wall without a Yard Planner offers its own Upgrade and no wall picking", () => {
    const upgradeWalls = vi.fn();
    const { element, api } = setup([HALL, building(2, 17, 1)], 2, { panel: { upgradeWalls } });
    expect(buttonNamed(element, "Pick more walls")).toBeUndefined();
    expect(element.querySelector(".building-panel__note")).toBeNull();
    expect(element.querySelector(".building-panel__time")).toBeNull();
    expect(buttonNamed(element, "Instant")).toBeUndefined();
    const upgrade = buttonNamed(element, "Upgrade")!;
    upgrade.click();
    expect(api.upgrade).toHaveBeenCalledWith(2);
    expect(upgradeWalls).not.toHaveBeenCalled();
  });

  it("with a built Yard Planner it also offers the planner's wall picking, this wall picked", () => {
    const upgradeWalls = vi.fn();
    const { element } = setup([HALL, building(2, 17, 1), building(3, 10, 1)], 2, { panel: { upgradeWalls } });
    expect(buttonNamed(element, "Upgrade")).toBeDefined();
    buttonNamed(element, "Pick more walls")!.click();
    expect(upgradeWalls).toHaveBeenCalledWith(2);
  });

  it("a Yard Planner still being built does not offer wall picking yet", () => {
    const upgradeWalls = vi.fn();
    const { element } = setup([HALL, building(2, 17, 1), building(3, 10, 0, { cB: 600 })], 2, {
      panel: { upgradeWalls },
    });
    expect(buttonNamed(element, "Upgrade")).toBeDefined();
    expect(buttonNamed(element, "Pick more walls")).toBeUndefined();
  });

  it("an armed trap offers no Upgrade and no Arm", () => {
    const { element } = setup([HALL, building(2, 24, 1)], 2);
    expect(buttonNamed(element, "Upgrade")).toBeUndefined();
    expect(buttonNamed(element, "Arm")).toBeUndefined();
    expect(element.textContent).not.toMatch(/Used|re-arm/i);
  });

  /** Used traps (owner, 22 Dec 2026). */
  const used = (...ids: number[]) => ids.map((id) => ({ t: 24, X: id * 40, Y: 0, at: 1, id }));

  it("a used trap says so, with Arm at its price, Arm all with the sum, and Recycle; no health, no Upgrade", () => {
    const { element } = setup([HALL], 5, { load: { firedtraps: used(5, 6, 7) } });
    expect(element.textContent).toContain("Used");
    expect(buttonNamed(element, "Arm")!.disabled).toBe(false);
    expect(element.querySelector(".building-used .building-panel__cost")!.textContent).toContain("1,000");
    expect(buttonNamed(element, "Arm all 3 traps")!.textContent).toContain("3,000");
    expect(buttonNamed(element, "Upgrade")).toBeUndefined();
    expect(buttonNamed(element, "Repair")).toBeUndefined();
    expect(buttonNamed(element, "Recycle")!.disabled).toBe(false);
    expect(element.querySelector(".building-repair, .health-bar")).toBeNull();
  });

  it("recycling a used trap says it gives nothing back", () => {
    const { element } = setup([HALL], 5, { load: { firedtraps: used(5) } });
    buttonNamed(element, "Recycle")!.click();
    expect(element.querySelector(".building-recycle__question")!.textContent).toContain("get back nothing?");
    expect(element.querySelector(".building-recycle__warning")).toBeNull();
  });

  it("the only used trap has just its own Arm", () => {
    const { element } = setup([HALL], 5, { load: { firedtraps: used(5) } });
    expect(element.querySelector(".arm-all")).toBeNull();
  });

  it("short of the whole price greys Arm all and says to tap one; short of one greys Arm", () => {
    const some = { r1: 1_500, r2: 1_500, r3: 1_500, r4: 0 };
    const { element } = setup([HALL], 5, { load: { firedtraps: used(5, 6), resources: some } });
    expect(buttonNamed(element, "Arm")!.disabled).toBe(false);
    const all = element.querySelector<HTMLButtonElement>(".arm-all")!;
    expect(all.disabled).toBe(true);
    expect(all.title).toMatch(/arm just that one/);
    document.body.replaceChildren();
    const poor = setup([HALL], 5, { load: { firedtraps: used(5), resources: { r1: 0, r2: 0, r3: 0, r4: 0 } } });
    expect(buttonNamed(poor.element, "Arm")!.disabled).toBe(true);
  });

  it("a damaged building's repair has Arm all beside it", () => {
    const { element } = setup([HALL, building(2, 20, 1, { hp: 5 })], 2, { load: { firedtraps: used(5) } });
    expect(element.querySelector(".building-repair .arm-all")!.textContent).toContain("Arm 1 trap");
  });

  it("a Map Room 2 opens the map", () => {
    const openMap = vi.fn();
    const { element } = setup([building(1, 14, 6), building(2, 11, 2)], 2, {
      panel: { openMap },
    });
    expect(buttonNamed(element, "Upgrade")).toBeUndefined();
    buttonNamed(element, "Open map")!.click();
    expect(openMap).toHaveBeenCalled();
  });

  it("a level 1 Map Room offers Upgrade without Instant, and opens its map (Map Room 1, #162)", () => {
    const openMap = vi.fn();
    const { element } = setup([building(1, 14, 6), building(2, 11, 1)], 2, {
      panel: { openMap },
    });
    expect(buttonNamed(element, "Upgrade")).toBeDefined();
    expect(buttonNamed(element, "Instant")).toBeUndefined();
    const open = buttonNamed(element, "Open map")!;
    expect(open.disabled).toBe(false);
    open.click();
    expect(openMap).toHaveBeenCalledTimes(1);
  });

  it("the Yard Planner opens the planner", () => {
    const open = vi.fn();
    const { element } = setup([HALL, building(2, 10, 1)], 2, {
      panel: { planner: { label: "Open layout planner", title: "", open } },
    });
    buttonNamed(element, "Open layout planner")!.click();
    expect(open).toHaveBeenCalled();
  });

  it("a foreign yard shows no level, no numbers and no actions (owner report 2026-10-22)", () => {
    setDevDetails(false);
    try {
      const { element } = setup([HALL, building(2, 20, 4, { hp: 9000 })], 2, { own: false });
      // Only the footer's Details.
      expect(buttons(element).map((one) => one.textContent)).toEqual(["Details"]);
      expect(element.querySelector(".panel__title")?.textContent).toBe("Cannon Tower");
      expect(infoLines(element)).toEqual([]);
      expect(element.querySelector<HTMLElement>(".building-panel__info")!.hidden).toBe(true);
      const details = element.querySelector(".building-panel__details")!.textContent ?? "";
      expect(details).toContain("LevelHidden");
      expect(element.querySelector(".building-panel__health")!.childElementCount).toBe(0);
      for (const word of ["Health", "Fortification", "9,000", "17,640", "Range", "Damage"]) {
        expect(element.textContent).not.toContain(word);
      }
    } finally {
      setDevDetails(null);
    }
  });

  it("an own Town Hall shows the next level's unlocks as pictures with +1 or NEW", () => {
    const { element } = setup([building(1, 14, 1)], 1);
    const unlocks = element.querySelector<HTMLElement>(".building-panel__unlocks")!;
    expect(unlocks.hidden).toBe(false);
    expect(unlocks.querySelector(".building-panel__label")!.textContent).toBe("Lv 2 unlocks");
    expect(unlocks.querySelector(".building-panel__label")!.getAttribute("title")).toBe("Town Hall 2 unlocks");
    const silo = [...unlocks.querySelectorAll<HTMLElement>(".unlock-tile")].find(
      (tile) => tile.getAttribute("aria-label") === "Storage Silo +1",
    )!;
    expect(silo.querySelector("img")!.getAttribute("src")).toBe("/assets/buildingbuttons/6.jpg");
    expect(silo.querySelector(".unlock-tile__badge")!.textContent).toBe("+1");
    expect(silo.querySelector(".unlock-tile__name")!.textContent).toBe("Storage Silo");
    const fresh = unlocks.querySelector<HTMLElement>(".unlock-tile--new");
    if (fresh) expect(fresh.querySelector(".unlock-tile__badge")!.textContent).toBe("NEW");
  });

  it("the Under Hall adds what its next level lets the main yard build, by main-yard pictures", () => {
    const { element } = setup([building(1, 14, 2)], 1, { load: { type: "inferno" }, target: INFERNO_YARD });
    const unlocks = element.querySelector<HTMLElement>(".building-panel__unlocks")!;
    const labels = [...unlocks.querySelectorAll(".building-panel__label")].map((one) => one.textContent);
    expect(labels).toEqual(["Lv 3 unlocks", "Main yard"]);
    expect(unlocks.querySelector(".building-panel__label--sub")!.getAttribute("title")).toBe(
      "Under Hall 3 unlocks on your main yard",
    );
    const [inferno, yard] = [...unlocks.querySelectorAll<HTMLElement>(".building-panel__unlock-list")];
    // The Inferno's own Quake Tower is new there; the main yard's gets one more.
    expect([...inferno!.querySelectorAll(".unlock-tile")].map((one) => one.getAttribute("aria-label"))).toContain(
      "Quake Tower new",
    );
    const tiles = [...yard!.querySelectorAll<HTMLElement>(".unlock-tile")];
    expect(tiles.map((one) => one.getAttribute("aria-label"))).toEqual(["Quake Tower +1"]);
    expect(tiles[0]!.querySelector("img")!.getAttribute("src")).toBe(buttonUrl(129, "main"));
    expect(tiles[0]!.querySelector(".unlock-tile__badge")!.textContent).toBe("+1");
  });

  it("the Under Hall shows no main-yard group when its next level adds nothing there", () => {
    const { element } = setup([building(1, 14, 1)], 1, { load: { type: "inferno" }, target: INFERNO_YARD });
    const unlocks = element.querySelector<HTMLElement>(".building-panel__unlocks")!;
    expect(unlocks.querySelector(".building-panel__label--sub")).toBeNull();
    expect(unlocks.querySelectorAll(".building-panel__unlock-list")).toHaveLength(1);
    expect(unlocks.querySelector(".building-panel__none")).toBeNull();
  });

  it("a foreign Town Hall lists no unlocks and a running upgrade shows no countdown", () => {
    const { element } = setup([building(1, 14, 5, { cU: 3_600 })], 1, { own: false });
    expect(element.querySelector(".panel__title")?.textContent).toBe("Town Hall");
    expect(element.querySelector<HTMLElement>(".building-panel__unlocks")?.hidden ?? true).toBe(true);
    expect(element.textContent).not.toContain("unlocks");
    expect(element.textContent).not.toContain("Upgrading");
  });
});

describe("BuildingPanel: the General Store (§8.2)", () => {
  it("opens the Shop from Open Shop", () => {
    const openShop = vi.fn();
    const { element } = setup([HALL, building(2, 12, 1)], 2, { scene: { openShop } });
    buttonNamed(element, "Open Shop")!.click();
    expect(openShop).toHaveBeenCalledOnce();
  });

  it("offers no Open Shop where the scene has no Shop", () => {
    const { element } = setup([HALL, building(2, 12, 1)], 2);
    expect(buttonNamed(element, "Open Shop")).toBeUndefined();
  });
});

describe("BuildingPanel: the Observatory (alliances, beta 7)", () => {
  it("opens the alliance window from its Alliance button", () => {
    const openAlliance = vi.fn();
    const { element } = setup([HALL, building(2, 150, 1)], 2, { scene: { openAlliance } });
    buttonNamed(element, "Alliance")!.click();
    expect(openAlliance).toHaveBeenCalledOnce();
  });

  it("offers no Alliance button where the scene has no window", () => {
    const { element } = setup([HALL, building(2, 150, 1)], 2);
    expect(buttonNamed(element, "Alliance")).toBeUndefined();
  });
});

describe("BuildingPanel: the monster buildings (owner, 15 Dec 2026)", () => {
  // Each has its own window now, with this card as its Upgrade tab: no Open button to a Monsters screen.
  it.each([8, 13, 16, 9, 22, 26, 116, 114, 119])("type %i shows its plain card with no Open button", (type) => {
    const openMonsters = vi.fn();
    const { element } = setup([HALL, building(2, type, 1)], 2, { scene: { openMonsters } });
    expect(element.querySelector(".champion, .chamber, .bunker")).toBeNull();
    expect(element.querySelector('[role="tablist"]')).toBeNull();
    expect(buttonNamed(element, "Open")).toBeUndefined();
    expect(openMonsters).not.toHaveBeenCalled();
  });
});

describe("BuildingPanel: the Wild Monster Baiter (#126, #22, #308)", () => {
  // The window opens on the page, outside the panel: start each test on a clean one.
  beforeEach(() => document.body.replaceChildren());

  it("Test attack opens the test window on the modal layer, and its close button closes it", () => {
    const modal = document.body.appendChild(document.createElement("div"));
    const { element } = setup([HALL, building(2, 19, 3)], 2, { modal });
    expect(modal.querySelector(".baiter")).toBeNull();
    const open = buttonNamed(element, "Test attack")!;
    expect(open.getAttribute("aria-haspopup")).toBe("dialog");
    open.click();
    const window = modal.querySelector<HTMLElement>(".baiter-window")!;
    expect(window.getAttribute("role")).toBe("dialog");
    expect(window.querySelector(".panel__title")!.textContent).toBe("Baiter: test attack");
    expect(element.querySelector(".baiter")).toBeNull();
    // A second press does not stack a second window.
    open.click();
    expect(modal.querySelectorAll(".baiter")).toHaveLength(1);
    window.querySelector<HTMLButtonElement>(".panel__titlebar button[aria-label='Close']")!.click();
    expect(modal.querySelector(".baiter")).toBeNull();
    open.click();
    expect(modal.querySelectorAll(".baiter")).toHaveLength(1);
  });

  it("one window at a time: the side panel and its close button step out of sight under the test window (beta 9 #4)", () => {
    const modal = document.body.appendChild(document.createElement("div"));
    const { element, panel, store } = setup([HALL, building(2, 19, 3)], 2, { modal });
    expect(element.classList.contains("building-panel--under-window")).toBe(false);
    buttonNamed(element, "Test attack")!.click();
    expect(element.classList.contains("building-panel--under-window")).toBe(true);
    // Shut by its own close button: the side panel is back.
    modal.querySelector<HTMLButtonElement>(".baiter-window .panel__titlebar button[aria-label='Close']")!.click();
    expect(element.classList.contains("building-panel--under-window")).toBe(false);
    // Shut by the panel moving on to another building: back too.
    panel.openBaiter("results");
    expect(element.classList.contains("building-panel--under-window")).toBe(true);
    panel.show(store.building(1)!);
    expect(element.classList.contains("building-panel--under-window")).toBe(false);
  });

  it("closes the test window when another building is shown", () => {
    const { panel, store } = setup([HALL, building(2, 19, 3)], 2);
    buttonNamed(panel.element, "Test attack")!.click();
    expect(document.querySelector(".baiter")).not.toBeNull();
    panel.show(store.building(1)!);
    expect(document.querySelector(".baiter")).toBeNull();
  });

  it("opens the test window when a test's Change army asks, but not on a damaged Baiter (#22, WP4)", () => {
    const { panel } = setup([HALL, building(2, 19, 3)], 2);
    panel.openBaiter();
    expect(document.querySelector(".baiter")).not.toBeNull();
    panel.openBaiter();
    expect(document.querySelectorAll(".baiter")).toHaveLength(1);

    document.body.replaceChildren();
    const damaged = setup([HALL, building(2, 19, 3)], 2, { load: { buildinghealthdata: { "2": 100 } } });
    damaged.panel.openBaiter();
    expect(document.querySelector(".baiter")).toBeNull();
    expect(damaged.element.textContent).toContain("Repair the Baiter to run a test attack.");
  });
});

describe("BuildingPanel: a building under construction (§5.3)", () => {
  it("offers Cancel build, which asks once and calls build/cancel", () => {
    const fetch = vi.fn(() => new Promise<Response>(() => undefined));
    vi.stubGlobal("fetch", fetch);
    try {
      const { element, api } = setup([HALL, building(2, 20, 0, { cB: 20 })], 2);
      buttonNamed(element, "Cancel build")!.click();
      const confirm = element.querySelector(".building-cancel--confirming")!;
      expect(spokenText(confirm)).toMatch(/^Cancel and get back Twigs 2,000 Pebbles 1,500 Putty 500\?/);
      expect(element.querySelector(".building-cancel__keep")?.textContent).toBe("Keep building");

      element.querySelector<HTMLButtonElement>(".building-cancel__confirm")!.click();
      expect(api.cancelUpgrade).not.toHaveBeenCalled();
      expect(String((fetch.mock.calls[0] as unknown[] | undefined)?.[0])).toMatch(/\/bm\/yard\/build\/cancel$/);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe("BuildingPanel: a damaged building", () => {
  it("offers a free Repair above the upgrade, and Repair now over every damaged building", () => {
    // A Cannon Tower at half health and a snapper nobody is repairing.
    const { element } = setup(
      [HALL, building(2, 20, 4, { hp: 8_820 }), building(3, 1, 1, { hp: 100 })],
      2,
    );
    const block = element.querySelector(".building-repair")!;
    expect(block.querySelector(".building-panel__heading")?.textContent).toBe("Damaged");
    // The card's one health block: the state, the bar with its numbers, Repair.
    expect(block.parentElement?.classList.contains("building-panel__health")).toBe(true);
    expect(block.querySelector(".building-repair__bar [role='progressbar']")?.getAttribute("aria-valuetext")).toBe(
      "8,820 of 17,640 health",
    );
    expect(block.querySelector(".building-health__words")?.textContent).toBe("8,820 / 17,640");
    expect(element.querySelectorAll(".building-health")).toHaveLength(1);
    expect(buttonNamed(element, "Repair")?.disabled).toBe(false);
    expect(buttonNamed(element, "Repair all 2 now")).toBeDefined();
    // Upgrade is greyed with no line about it; a tap on it says why (desk win-layout1).
    expect(element.querySelector(".building-upgrade .building-panel__gate")).toBeNull();
    expect(element.textContent).not.toContain("Repair first");
    const upgrade = buttonNamed(element, "Upgrade")!;
    expect(upgrade.disabled).toBe(true);
    upgrade.parentElement!.click();
    expect(document.querySelector(".why-bubble")?.textContent).toBe("Repair first.");
  });

  it("shows a running repair's countdown and no Repair button", () => {
    const { element } = setup([HALL, building(2, 20, 4, { hp: 8_820, rE: 1 })], 2);
    const block = element.querySelector(".building-repair")!;
    expect(block.querySelector(".building-panel__heading")?.textContent).toBe("Repairing");
    expect(block.querySelector(".building-repair__time")?.textContent).not.toBe("");
    // Its health once, on the bar: no "Healed to" line.
    expect(block.querySelector(".building-health__words")?.textContent).toBe("8,820 / 17,640");
    expect(element.textContent).not.toContain("Healed to");
    expect(buttons(element).some((one) => one.textContent === "Repair")).toBe(false);
  });

  it("offers Finish free in a repair's last five minutes, which sends SP1 (#279)", () => {
    const fetch = vi.fn(() => new Promise<Response>(() => undefined));
    vi.stubGlobal("fetch", fetch);
    try {
      // A snapper repairing with 24 s to go, the only damaged building.
      const { element } = setup([HALL, building(3, 1, 1, { hp: 100, rE: 1 })], 3);
      const finish = buttonNamed(element, "Finish free")!;
      expect(finish.disabled).toBe(false);
      // Repair now would heal only this building, so it steps aside.
      expect(buttonNamed(element, "Repair now")).toBeUndefined();

      finish.click();
      const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
      expect(url).toMatch(/\/bm\/yard\/speedup$/);
      const body = new URLSearchParams(String(init.body));
      expect(body.get("id")).toBe("3");
      expect(body.get("item")).toBe("SP1");
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("keeps Repair all now beside Finish free while other buildings are damaged", () => {
    const { element } = setup(
      [HALL, building(2, 20, 4, { hp: 8_820 }), building(3, 1, 1, { hp: 100, rE: 1 })],
      3,
    );
    expect(buttonNamed(element, "Finish free")).toBeDefined();
    expect(buttonNamed(element, "Repair all 2 now")).toBeDefined();
  });

  it("offers no Finish free on a repair with more than five minutes left, or one not started", () => {
    const long = setup([HALL, building(2, 20, 4, { hp: 100, rE: 1 })], 2);
    expect(buttonNamed(long.element, "Finish free")).toBeUndefined();
    const idle = setup([HALL, building(3, 1, 1, { hp: 100 })], 3);
    expect(buttonNamed(idle.element, "Finish free")).toBeUndefined();
  });

  it("draws no repair block for a building at full health", () => {
    const { element } = setup([HALL, building(2, 20, 4)], 2);
    expect(element.querySelector(".building-repair")).toBeNull();
  });
});

describe("BuildingPanel: recycle", () => {
  it("offers Recycle, and one confirmation that says what comes back", () => {
    // Twig Snapper level 2 refunds half of 750 + 1,575 pebbles.
    const { element } = setup([HALL, building(2, 1, 2)], 2);
    buttonNamed(element, "Recycle")!.click();
    const question = element.querySelector(".building-recycle__question")!;
    expect(spokenText(question)).toContain("Recycle this Twig Snapper and get back");
    expect(spokenText(question)).toContain("1,162");
    expect(element.querySelector(".building-recycle__confirm")?.textContent).toBe("Yes, recycle");
    buttonNamed(element, "Keep it")!.click();
    expect(element.querySelector(".building-recycle--confirming")).toBeNull();
  });

  it("shows the Housing cull before confirming", () => {
    const housing = [building(2, 15, 1), building(3, 15, 1)];
    const { element } = setup([HALL, ...housing], 3, {
      load: { monsters: { housed: { C1: 10_000 } } } as Partial<BaseLoadResponse>,
    });
    // A Housing keeps Recycle in its "···" menu (#170).
    element.querySelector<HTMLButtonElement>(".building-panel__more-button")!.click();
    [...element.querySelectorAll<HTMLButtonElement>(".building-panel__menu-item")]
      .find((item) => item.textContent === "Recycle this Housing")!
      .click();
    expect(element.querySelector(".building-recycle__cull")?.textContent).toMatch(
      /^Your monsters will no longer fit\. These are lost: \d+ × /,
    );
  });

  it("lists a Monster Bunker's contents as lost before confirming", () => {
    const { element } = setup([HALL, building(2, 22, 1, { m: { C1: 4, C5: 2 } })], 2);
    buttonNamed(element, "Recycle")!.click();
    expect(element.querySelector(".building-recycle__cull")?.textContent).toBe(
      "The monsters in this bunker go with it. These are lost: 4 × Pokey, 2 × Eye-ra.",
    );
  });

  it("says nothing about monsters for an empty bunker", () => {
    const { element } = setup([HALL, building(2, 22, 1)], 2);
    buttonNamed(element, "Recycle")!.click();
    expect(element.querySelector(".building-recycle--confirming")).not.toBeNull();
    expect(element.querySelector(".building-recycle__cull")).toBeNull();
  });

  it("names a bunker's lost monsters in the notice after recycling", () => {
    const report = { id: 2, t: 22, refund: { r1: 10, r2: 0, r3: 0, r4: 0 }, lost: {}, stored: null, culled: {} };
    const line = recycledMessage("Monster Bunker", report as never, { C1: 4 });
    expect(spokenText(line!)).toMatch(/Monster Bunker recycled for .*\. 4 × Pokey lost with it\.$/);
  });

  it("a plain recycle raises no notice (the refund floats on the bar); storage still says where it went", () => {
    const report = { id: 2, t: 22, refund: { r1: 10, r2: 0, r3: 0, r4: 0 }, lost: {}, stored: null, culled: {} };
    expect(recycledMessage("Monster Bunker", report as never)).toBeNull();
    const stored = recycledMessage("Gnome", { ...report, refund: {}, stored: { t: 28 } } as never);
    expect(stored?.textContent).toBe("Gnome put in storage. Place it again from Build, Decorations.");
  });

  it("stores a decoration instead, and offers nothing on the Town Hall", () => {
    const { element } = setup([HALL, building(2, 28, 1)], 2);
    expect(buttonNamed(element, "Put in storage")).toBeDefined();
    const hall = setup([HALL], 1);
    expect(buttonNamed(hall.element, "Recycle")).toBeUndefined();
  });

  it("disables Recycle, with the reason, where the server would refuse", () => {
    const { element } = setup([HALL, building(2, 13, 1)], 2, {
      load: { monsters: { h: [["C1", 10, [], 1]], hid: [2], hstage: [1] } } as Partial<BaseLoadResponse>,
    });
    const recycle = recycleButton(element)!;
    expect(recycle.disabled).toBe(true);
    // Greyed, with no line on the card: a tap says why in a short bubble (desk win-layout1).
    expect(element.querySelector(".building-foot .building-panel__gate")).toBeNull();
    expect(element.textContent).not.toContain("Take the monsters out");
    recycle.parentElement!.click();
    expect(document.querySelector(".why-bubble")?.textContent).toBe("Take the monsters out first.");
  });
});

describe("BuildingPanel: the Housing panel (#170)", () => {
  const HOUSINGS = [building(2, 15, 6), building(3, 15, 6), building(4, 15, 6), building(5, 15, 6)];
  const WAITING = {
    monsters: {
      housed: { C14: 10, C15: 2, C12: 2, C8: 8, C5: 3, C1: 16, C3: 10 },
      h: [["C14", 0], ["C3", 0]],
      hid: [20, 21],
      hstage: [2, 2],
    },
  } as unknown as Partial<BaseLoadResponse>;

  it("is one panel: Housing, its level as a chip, what lives there, and no plain card", () => {
    const { element } = setup([HALL, ...HOUSINGS], 3, { load: WAITING });
    expect(element.classList.contains("building-panel--housing")).toBe(true);
    expect(element.querySelector(".panel__title")!.textContent).toBe("Housing");
    const chip = element.querySelector<HTMLElement>(".building-panel__chip")!;
    expect(chip.hidden).toBe(false);
    expect(chip.textContent).toBe("Level 6 · max");
    expect(element.querySelector(".building-panel__blurb")!.textContent).toBe(
      "Where your monsters live. Your 4 Housings share one space: bigger space, bigger army.",
    );
    expect(element.querySelector<HTMLElement>(".building-panel__info")!.hidden).toBe(true);
    expect(element.querySelector(".cell-kind")).toBeNull();
    expect(element.querySelector<HTMLElement>(".building-foot")!.hidden).toBe(true);
    expect(element.querySelector<HTMLElement>(".building-panel__details")!.hidden).toBe(true);
    // The plain card's Open and Recycle and its "highest level" note are gone.
    expect(buttonNamed(element, "Open")).toBeUndefined();
    expect(buttonNamed(element, "Recycle")).toBeUndefined();
    expect(element.querySelector(".building-panel__actions .building-panel__note")).toBeNull();

    expect(element.querySelector(".housing-space__figures")!.textContent).toBe("2,150/2,160");
    expect(element.querySelector<HTMLElement>(".housing-space__block--this")!.dataset["building"]).toBe("3");
    // No card for the hatched monsters waiting for room (owner, 16 Dec 2026).
    expect(element.querySelector(".housing-waiting")).toBeNull();
    expect(
      [...element.querySelectorAll(".housing-living__name")].map((name) => name.textContent),
    ).toEqual(["Teratorn", "Zafreeti", "D.A.V.E.", "Fang", "Eye-ra", "Pokey", "Bolt"]);
    expect(element.querySelector(".housing-living__title")!.getAttribute("title")).toBe("51 monsters · 7 kinds");
  });

  it("a Housing still on its first build shows the plain construction card, not the Housing panel (#281)", () => {
    const { element } = setup([HALL, building(3, 15, 0, { cB: 600 })], 3);
    expect(element.classList.contains("building-panel--housing")).toBe(false);
    expect(element.querySelector(".panel__title")!.textContent).toBe("Housing");
    expect(element.querySelector<HTMLElement>(".building-panel__chip")!.hidden).toBe(true);
    expect(element.querySelector<HTMLElement>(".building-panel__housing")!.hidden).toBe(true);
    expect(element.querySelector<HTMLElement>(".building-foot")!.hidden).toBe(false);
    // The construction info: a running "build" job with its Cancel.
    expect(buttonNamed(element, "Cancel build")).toBeDefined();
    expect(buttonNamed(element, "Open")).toBeUndefined();
  });

  it("opens Monsters on Housing, Hatch more on Hatch, and a picture on its card", () => {
    const openMonsters = vi.fn();
    const selectBuilding = vi.fn();
    const { element } = setup([HALL, ...HOUSINGS], 3, { load: WAITING, scene: { openMonsters, selectBuilding } });
    element.querySelector<HTMLButtonElement>(".building-panel__open-monsters")!.click();
    expect(openMonsters).toHaveBeenLastCalledWith("housing", { buildingId: 3 });
    element.querySelector<HTMLButtonElement>(".housing-living__hatch")!.click();
    expect(openMonsters).toHaveBeenLastCalledWith("hatch");
    element.querySelector<HTMLButtonElement>(".housing-living__tile")!.click();
    expect(openMonsters).toHaveBeenLastCalledWith("unlock", { monster: "C14" });
    element.querySelectorAll<HTMLButtonElement>(".housing-space__block")[0]!.click();
    expect(selectBuilding).toHaveBeenCalledWith(2);
  });

  it("keeps Recycle and the Details behind the ··· menu", () => {
    const { element } = setup([HALL, ...HOUSINGS], 3);
    const more = element.querySelector<HTMLButtonElement>(".building-panel__more-button")!;
    expect(more.getAttribute("aria-label")).toBe("More: Recycle this Housing");
    more.click();
    expect(more.getAttribute("aria-expanded")).toBe("true");
    const items = () => [...element.querySelectorAll<HTMLButtonElement>(".building-panel__menu-item")];
    expect(items().map((item) => item.textContent)).toEqual(["Recycle this Housing", "Show details"]);
    items()[1]!.click();
    expect(element.querySelector<HTMLElement>(".building-panel__details")!.hidden).toBe(false);
    expect(more.getAttribute("aria-expanded")).toBe("false");
    more.click();
    items()[0]!.click();
    expect(element.querySelector(".building-recycle--confirming")).not.toBeNull();
    buttonNamed(element, "Keep it")!.click();
    expect(element.querySelector(".building-recycle")).toBeNull();
  });

  it("still offers the upgrade of a Housing that is not at the top", () => {
    const { element } = setup([HALL, building(2, 15, 2)], 2);
    expect(element.querySelector(".building-panel__chip")!.textContent).toBe("Level 2");
    expect(element.querySelector(".building-upgrade")).not.toBeNull();
    expect(element.querySelector(".building-panel__blurb")!.textContent).toMatch(/^Where your monsters live\./);
  });

  it("is the plain card on a foreign yard, and again for the next building", () => {
    const foreign = setup([HALL, ...HOUSINGS], 3, { own: false });
    expect(foreign.element.classList.contains("building-panel--housing")).toBe(false);
    expect(foreign.element.querySelector(".housing-view")).toBeNull();

    const { panel, store, element } = setup([HALL, ...HOUSINGS], 3);
    panel.show(store.building(1)!);
    expect(element.classList.contains("building-panel--housing")).toBe(false);
    expect(element.querySelector<HTMLElement>(".building-panel__chip")!.hidden).toBe(true);
    expect(element.querySelector(".panel__title")!.textContent).toBe("Town Hall · Level 5");
  });
});

describe("BuildingPanel: fortifying an outpost (#191)", () => {
  const OUTPOST = "2000242209";
  const CORE = building(1, 112, 1, { X: 0, Y: -50 });

  const onOutpost = (buildings: BuildingData[], id: number) => {
    const sent: { url: string; body: URLSearchParams }[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn((url: string, init: RequestInit) => {
        sent.push({ url, body: new URLSearchParams(String(init.body ?? "")) });
        return new Promise(() => undefined);
      }),
    );
    const store = new YardStore({
      save: loadOf(buildings, { type: "outpost", storedata: {} } as Partial<BaseLoadResponse>),
      target: { baseid: OUTPOST, kind: "outpost" },
      api: fakeApi(),
      clock: () => T0,
      timers: { set: () => 0, clear: () => undefined },
    });
    const binding: YardUiBinding = { store, scene: { selectBuilding: vi.fn() }, notices: {} as Notices };
    const panel = new BuildingPanel({ onClose: vi.fn(), yard: binding }).mount(document.body);
    panel.show(store.building(id)!);
    return { element: panel.element, sent, panel };
  };

  it("offers the core's next fortification with its price and time, and sends it for the outpost", async () => {
    const { element, sent, panel } = onOutpost([CORE], 1);
    const block = element.querySelector<HTMLElement>(".building-fortify")!;
    expect(block.querySelector("h3")?.textContent).toBe("Fortify to F1");
    expect(block.querySelector(".building-panel__time")?.textContent).toBe("4h 0m");
    // Plenty of every resource: every cost chip reads green, same as the
    // build tab's own chips (#278).
    const chips = block.querySelectorAll(".build-info__fact");
    expect(chips.length).toBeGreaterThan(0);
    expect(block.querySelectorAll(".build-info__fact--ok")).toHaveLength(chips.length);

    buttonNamed(element, "Fortify")!.click();
    await vi.waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]!.url).toMatch(/\/bm\/yard\/fortify$/);
    expect(Object.fromEntries(sent[0]!.body)).toEqual({ id: "1", baseid: OUTPOST });
    panel.close();
    vi.unstubAllGlobals();
  });

  it("fully fortified: no plate and no sentence, the small F4 at the health bar's end (owner pick 'bar')", () => {
    const { element, panel } = onOutpost([{ ...CORE, fort: 4 }], 1);
    expect(element.querySelector(".building-fortify")).toBeNull();
    expect(element.textContent).not.toContain("Fully fortified");
    const mark = element.querySelector(".building-health__bar .building-health__fortify")!;
    expect(mark.textContent).toBe("F4");
    expect(mark.getAttribute("aria-label")).toBe("Fortified F4 of 4");
    panel.close();
    vi.unstubAllGlobals();
  });

  it("stops a running fortification after one confirmation, for the step's price back", async () => {
    const { element, sent, panel } = onOutpost([{ ...CORE, cF: 3_600 }], 1);
    buttonNamed(element, "Stop fortifying")!.click();
    expect(element.textContent).toContain("Stop fortifying and get back");
    buttonNamed(element, "Yes, stop")!.click();
    await vi.waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]!.url).toMatch(/\/bm\/yard\/fortify\/cancel$/);
    panel.close();
    vi.unstubAllGlobals();
  });
});

describe("BuildingPanel: Move to a random spot on the Map Room (#366)", () => {
  const DAY = 24 * 60 * 60;
  const MAP_ROOM_2 = [building(1, 14, 6), building(2, 11, 2)];
  const onMap = { homebase: [241, 207], outposts: [[241, 208, "a"], [243, 210, "b"]] } as Partial<BaseLoadResponse>;

  it("sits under Open map on a Map Room 2 main yard and opens the warning", () => {
    const modal = document.createElement("div");
    document.body.append(modal);
    const { element } = setup(MAP_ROOM_2, 2, { load: onMap, panel: { openMap: vi.fn() }, modal });
    const move = buttonNamed(element, "Move to a random spot")!;
    expect(move.disabled).toBe(false);
    expect(move.getAttribute("aria-haspopup")).toBe("dialog");
    move.click();
    const dialog = modal.querySelector(".random-move-dialog")!;
    expect(dialog.textContent).toContain("All 2 of your outposts will be lost.");
    modal.remove();
  });

  it("is not there before Map Room 2", () => {
    const { element } = setup([building(1, 14, 6), building(2, 11, 1)], 2, {
      load: onMap,
      panel: { openMap: vi.fn() },
    });
    expect(buttonNamed(element, "Move to a random spot")).toBeUndefined();
  });

  it("inside the week after a move, is greyed out with when it opens again", () => {
    const { element } = setup(MAP_ROOM_2, 2, {
      load: { ...onMap, randommoveat: T0 - 3 * DAY },
      panel: { openMap: vi.fn() },
    });
    expect(buttonNamed(element, "Move to a random spot")!.disabled).toBe(true);
    expect(element.querySelector(".building-panel__random-move-wait")?.textContent).toBe(
      "Available again in 4 days.",
    );
  });

  it("after the move, the yard knows its new home, its outposts are gone and the week starts", async () => {
    vi.mocked(moveToRandomSpot).mockResolvedValueOnce({
      error: 0,
      coords: [50, 60],
      outpostsLost: 2,
      randommoveat: T0,
    });
    const modal = document.createElement("div");
    document.body.append(modal);
    const { element, store } = setup(MAP_ROOM_2, 2, { load: onMap, panel: { openMap: vi.fn() }, modal });
    buttonNamed(element, "Move to a random spot")!.click();
    [...modal.querySelectorAll<HTMLButtonElement>("button")].find((one) => one.textContent === "Move my yard")!.click();
    for (let i = 0; i < 4; i += 1) await Promise.resolve();
    expect(moveToRandomSpot).toHaveBeenCalledTimes(1);
    expect(store.save.homebase).toEqual([50, 60]);
    expect(store.save.outposts).toEqual([]);
    expect(store.save.randommoveat).toBe(T0);
    expect(modal.textContent).toContain("Your main yard has moved to 50, 60.");
    expect(buttonNamed(element, "Move to a random spot")!.disabled).toBe(true);
    expect(element.querySelector(".building-panel__random-move-wait")?.textContent).toBe(
      "Available again in 7 days.",
    );
    modal.remove();
  });
});

/**
 * Builder's Weekend discounts Fortify too (owner, 7 Nov): the home-yard
 * Fortify block shows the lowered price with the −30% chip, and the
 * resources check is against that price. Cannon Tower F0 → F1 is
 * 50,000 / 37,500 / 12,500 in full, 35,000 / 26,250 / 8,750 at 30% off.
 */
describe("BuildingPanel: fortifying in a Builder's Weekend", () => {
  const BUILDERS: WeekendRun = {
    id: "builders",
    title: "Builder's Weekend",
    line: "Upgrades cost 30% less",
    percent: 30,
    key: "2026-11-14",
    startsAt: T0 - 60,
    endsAt: T0 + 3_600,
    announceAt: T0 - 86_460,
    forced: false,
  };
  afterEach(() => {
    resetWeekend();
    document.body.replaceChildren();
  });

  const fortifyBlock = (resources?: Record<string, number>) => {
    const { element } = setup([HALL, building(2, 20, 4)], 2, resources ? { load: { resources } as Partial<BaseLoadResponse> } : {});
    return element.querySelector<HTMLElement>(".building-fortify")!;
  };

  it("shows the lowered price and the −30% chip", () => {
    setWeekend({ active: BUILDERS, next: null }, T0);
    const block = fortifyBlock();
    expect(block.querySelector(".building-panel__head .weekend-chip")?.textContent).toBe("−30%");
    const cost = spokenText(block.querySelector(".building-panel__cost")!);
    expect(cost).toContain("35,000");
    expect(cost).toContain("26,250");
    expect(cost).toContain("8,750");
    expect(cost).not.toContain("50,000");
  });

  it("is not short with just the lowered price in storage", () => {
    setWeekend({ active: BUILDERS, next: null }, T0);
    const block = fortifyBlock({ r1: 35_000, r2: 26_250, r3: 8_750, r4: 0 });
    expect(block.querySelectorAll(".build-info__fact--ok")).toHaveLength(block.querySelectorAll(".build-info__fact").length);
    expect(block.querySelector<HTMLButtonElement>(".building-panel__buttons button")?.disabled).toBe(false);
  });

  it("no weekend: the full price and no chip", () => {
    const block = fortifyBlock();
    expect(block.querySelector(".weekend-chip")).toBeNull();
    expect(spokenText(block.querySelector(".building-panel__cost")!)).toContain("50,000");
  });
});

describe("BuildingPanel: the upgrade preview (beta 8)", () => {
  it("asks the yard for the next level's look while Upgrade is offered, and puts it back on close", () => {
    const previewUpgrade = vi.fn();
    const { panel } = setup([HALL, building(2, 4, 5)], 2, { scene: { previewUpgrade } });
    expect(previewUpgrade).toHaveBeenLastCalledWith(expect.objectContaining({ id: 2, level: 5 }), 6);
    panel.close();
    expect(previewUpgrade).toHaveBeenLastCalledWith(null, null);
  });

  it("asks even when the upgrade is gated (short of the Town Hall level)", () => {
    const previewUpgrade = vi.fn();
    setup([building(1, 14, 1), building(2, 4, 5)], 2, { scene: { previewUpgrade } });
    expect(previewUpgrade).toHaveBeenLastCalledWith(expect.objectContaining({ id: 2 }), 6);
  });

  it("asks for nothing on a maxed building or one already upgrading", () => {
    const previewUpgrade = vi.fn();
    setup([building(1, 14, 10), building(2, 4, 10)], 2, { scene: { previewUpgrade } });
    expect(previewUpgrade).toHaveBeenLastCalledWith(expect.objectContaining({ id: 2 }), null);
    const busy = vi.fn();
    setup([HALL, building(2, 4, 5, { cU: 5_400 })], 2, { scene: { previewUpgrade: busy } });
    expect(busy).toHaveBeenLastCalledWith(expect.objectContaining({ id: 2 }), null);
  });
});
