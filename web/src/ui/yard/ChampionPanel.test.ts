// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { BaseLoadResponse, BuildingData, ChampionSaveEntry, YardResponse } from "@/api/types";
import type { YardApi } from "@/api/yard";
import type { ChampionActions } from "@/api/yardChampion";
import { setClassicLook } from "@/game/classicLook";
import { YardStore } from "@/game/yard/YardStore";
import { ChampionPanel, feedGate, hungerText } from "./ChampionPanel";
import { cageView } from "@/game/yard/championModel";

/**
 * The Champion Cage's controls as a player meets them: the raise cards, the
 * champion's health, growth and hunger in plain words, the feed recipe and
 * its buttons, rename, and Freeze as the only act (no Juice). The rules are
 * `game/yard/championModel.test.ts`'s; this checks the drawing and the wiring.
 */

const T0 = 2_000_000;
const HOUR = 3_600;

const CAGE: BuildingData = { id: 3, t: 114, l: 1, X: 0, Y: 0 };
const JUICER: BuildingData = { id: 9, t: 9, l: 1, X: 200, Y: 0 };

const gorgo = (overrides: Partial<ChampionSaveEntry> = {}): ChampionSaveEntry => ({
  t: 1,
  hp: 40_000,
  l: 1,
  ft: T0 + 14 * HOUR,
  fd: 1,
  fb: 0,
  pl: 1,
  status: 0,
  ...overrides,
});

const loadOf = (champion: ChampionSaveEntry[], buildings: BuildingData[] = [CAGE]): BaseLoadResponse =>
  ({
    error: 0,
    currenttime: T0,
    savetime: T0,
    resources: { r1: 0, r2: 0, r3: 0, r4: 0 },
    credits: 500,
    buildingdata: Object.fromEntries(buildings.map((one) => [String(one.id), one])),
    buildinghealthdata: {},
    storedata: {},
    monsters: { housed: { C2: 40 } },
    lockerdata: {},
    academy: {},
    champion,
  }) as unknown as BaseLoadResponse;

const never = <R>() => new Promise<R>(() => undefined);

const setup = (
  champion: ChampionSaveEntry[],
  buildings?: BuildingData[],
  actions: Partial<ChampionActions> = {},
) => {
  const api = { state: vi.fn(() => never<YardResponse<null>>()) } as unknown as YardApi;
  const store = new YardStore({
    save: loadOf(champion, buildings),
    api,
    clock: () => T0,
    timers: { set: () => 0, clear: () => undefined },
  });
  const spies = {
    raise: vi.fn(actions.raise ?? (() => never())),
    feed: vi.fn(actions.feed ?? (() => never())),
    evolve: vi.fn(actions.evolve ?? (() => never())),
    heal: vi.fn(actions.heal ?? (() => never())),
    rename: vi.fn(actions.rename ?? (() => never())),
    forget: vi.fn(actions.forget ?? (() => never())),
    freeze: vi.fn(actions.freeze ?? (() => never())),
    thaw: vi.fn(actions.thaw ?? (() => never())),
    healSpecial: vi.fn(actions.healSpecial ?? (() => never())),
    freezeSpecial: vi.fn(actions.freezeSpecial ?? (() => never())),
    crystal: vi.fn(actions.crystal ?? (() => never())),
  };
  const openChamber = vi.fn();
  const panel = new ChampionPanel({ store, actions: spies as ChampionActions, openChamber });
  document.body.replaceChildren(panel.element);
  panel.show();
  return { panel, store, spies, element: panel.element, openChamber };
};

afterEach(() => {
  document.body.replaceChildren();
});

const buttonNamed = (root: HTMLElement, text: string) =>
  [...root.querySelectorAll<HTMLButtonElement>("button")].find((one) => one.textContent?.startsWith(text));
const textOf = (root: HTMLElement, selector: string) => root.querySelector(selector)?.textContent ?? "";

describe("ChampionPanel: no champion", () => {
  it("offers Gorgo, Drull and Fomor, each with its own art and a Raise", () => {
    const { element, spies } = setup([]);
    const cards = [...element.querySelectorAll<HTMLElement>(".champion-card")];
    expect(cards.map((card) => card.dataset["champion"])).toEqual(["G1", "G2", "G3"]);
    // The creature-cut icon, so Fomor shows as big as Gorgo and Drull.
    expect(cards[1]!.querySelector("img")!.getAttribute("src")).toBe("/portraits/G2-L1-icon.webp");
    expect(cards[2]!.querySelector("img")!.getAttribute("src")).toBe("/portraits/G3-L1-icon.webp");
    buttonNamed(element, "Raise Drull")!.click();
    expect(spies.raise).toHaveBeenCalledWith(2);
  });

  it("says nothing about eggs or hatching: raising is instant (owner, 2026-10-28)", () => {
    const { element } = setup([]);
    expect(element.textContent).toContain("Free to raise.");
    expect(element.textContent).not.toMatch(/egg|hatch/i);
    expect(element.querySelector(".champion-card__hatch")).toBeNull();
  });

  it("says the champion is in the cage once raised", async () => {
    const raised = gorgo({ t: 2, hp: 12_000 });
    const answer = { ok: true, report: { champion: raised } } as never;
    const { element } = setup([], undefined, { raise: () => Promise.resolve(answer) });
    buttonNamed(element, "Raise Drull")!.click();
    await new Promise((done) => setTimeout(done, 0));
    expect(textOf(element, ".champion__status")).toBe("Drull is in your cage.");
  });

  it("shows no egg card for an older save's egg (the server hatches it before any answer)", () => {
    const { element } = setup([gorgo({ t: 2, status: 3, ft: T0 + HOUR })]);
    expect(element.querySelector(".champion__egg-picture")).toBeNull();
    expect(buttonNamed(element, "Cancel egg")).toBeUndefined();
  });

  it("leaves a frozen champion out of the raise cards, and says it waits in the Chamber (owner, 30 Nov 2026)", () => {
    const CHAMBER = { id: 4, t: 119, l: 1, X: 400, Y: 0 };
    const { element, openChamber } = setup([gorgo({ status: 1, ft: HOUR })], [CAGE, CHAMBER]);
    expect(buttonNamed(element, "Raise Gorgo")).toBeUndefined();
    expect([...element.querySelectorAll<HTMLElement>(".champion-card")].map((card) => card.dataset["champion"])).toEqual([
      "G2",
      "G3",
    ]);
    expect(element.querySelector(".champion__gate")).toBeNull();
    const strip = element.querySelector<HTMLElement>(".champion__chamber-strip")!;
    expect(strip.querySelector<HTMLImageElement>(".champion__chamber-face")!.alt).toBe("Gorgo");
    strip.querySelector<HTMLButtonElement>(".champion__chamber-open")!.click();
    expect(openChamber).toHaveBeenCalledTimes(1);
  });

  it("with every champion frozen, shows one card: the cage is empty, thaw one from the Chamber", () => {
    const CHAMBER = { id: 4, t: 119, l: 1, X: 400, Y: 0 };
    const frozen = [gorgo({ status: 1 }), gorgo({ t: 2, status: 1 }), gorgo({ t: 3, status: 1 }), gorgo({ t: 5, l: 1, status: 1 })];
    const { element, openChamber } = setup(frozen, [CAGE, CHAMBER]);
    expect(element.querySelector(".champion-card")).toBeNull();
    expect(element.textContent).not.toContain("Raise a champion");
    const card = element.querySelector<HTMLElement>(".champion__thaw-instead")!;
    expect(card.textContent).toContain("The cage is empty");
    expect(card.textContent).toContain("Your 4 champions are frozen in the Chamber");
    expect(card.querySelectorAll(".champion__chamber-face")).toHaveLength(4);
    buttonNamed(card, "Open Chamber")!.click();
    expect(openChamber).toHaveBeenCalledTimes(1);
    // Without a Chamber there is nowhere to go: no button, and what to build.
    const none = setup(frozen);
    expect(none.element.querySelector(".champion__thaw-instead button")).toBeNull();
    expect(none.element.textContent).toContain("Build a Champion Chamber to thaw one");
  });

  it("says so while the cage is being built", () => {
    const { element } = setup([], [{ ...CAGE, l: 0, cB: 500 }]);
    expect(element.textContent).toContain("once it is built");
  });
});

describe("ChampionPanel: whose health each number is", () => {
  it("names the champion's live health and calls the card's figure its max health", () => {
    // Level 1 Gorgo, hurt: the live line is its own, the card's 40,000 → 80,000 its full health now and at level 2.
    const { element } = setup([gorgo({ hp: 1_200, nm: "Gorgy" })]);
    // The bar says whose health it is, for screen readers, with the numbers on it (window layout rule 3).
    const bar = element.querySelector(".champion__health-bar .building-health__bar")!;
    expect(bar.getAttribute("aria-label")).toBe("Gorgy's health");
    expect(textOf(element, ".champion__health-bar .building-health__words")).toBe("1,200 / 40,000");
    const stats = [...element.querySelectorAll<HTMLElement>(".champion__stat")].map((item) => item.title);
    expect(stats).toContain("Max health 40,000 → 80,000");
    expect(stats.some((line) => line.startsWith("Health"))).toBe(false);
  });
});

describe("ChampionPanel: a fed champion", () => {
  it("zooms a level-1 Krampus in the picture's box, keeping the box (patch 11.10)", () => {
    const { element } = setup([gorgo({ t: 7, hp: 30_000 })]);
    const box = element.querySelector<HTMLElement>(".champion__header--hero > .champion__picture")!;
    expect(box.classList.contains("champion__picture--zoom")).toBe(true);
    expect(box.style.getPropertyValue("--crop-size")).toBe("150%");
    expect(box.querySelector(".champion__picture-art")!.getAttribute("src")).toBe("/portraits/G6-L1.webp");
  });

  it("shows name, level, health, feeds and the time to hunger", () => {
    const { element } = setup([gorgo({ hp: 20_000 })]);
    expect(textOf(element, ".champion__name")).toBe("Gorgo");
    expect(textOf(element, ".champion__level")).toBe("Level 1 of 6 · High Defense");
    expect(element.querySelector(".champion__picture")!.getAttribute("src")).toBe("/portraits/G1-L1.webp");
    expect(textOf(element, ".champion__health-bar .building-health__words")).toBe("20,000 / 40,000");
    expect(element.textContent).toContain("Feeds 1 / 3 to level 2");
    expect(textOf(element, ".champion__hunger").trim()).toBe("Fed. Hungry in 14h 0m.");
  });

  it("Feed now waits for hunger; Evolve now is on offer at the doubled price", () => {
    const { element } = setup([gorgo()]);
    const feed = buttonNamed(element, "Feed now")!;
    expect(feed.disabled).toBe(true);
    // The hunger clock already says when: the reason is on hover, not another line.
    expect(feed.title).toContain("Not hungry yet.");
    expect(element.textContent).not.toContain("Not hungry yet.");
    expect(buttonNamed(element, "Feed with Shiny")).toBeUndefined();
    expect(buttonNamed(element, "Evolve now")!.textContent).toContain("104");
  });

  it("shows the new level's picture as soon as Evolve now is done (#311)", async () => {
    const evolved = gorgo({ l: 2, fd: 0 });
    const cage = setup([gorgo()], undefined, {
      evolve: async () => {
        cage.store.mergeWrite({ champion: [evolved] });
        return { ok: true, report: { champion: evolved, credits: 104 }, completed: [] };
      },
    });
    const picture = () => cage.element.querySelector(".champion__picture")!.getAttribute("src");
    expect(picture()).toBe("/portraits/G1-L1.webp");
    const evolve = buttonNamed(cage.element, "Evolve now")!;
    evolve.click();
    evolve.click();
    await vi.waitFor(() => expect(cage.spies.evolve).toHaveBeenCalled());
    await vi.waitFor(() => expect(picture()).toBe("/portraits/G1-L2.webp"));
    expect(textOf(cage.element, ".champion__level")).toContain("Level 2 of 6");
  });

  it("Heal is two taps and hidden at full health", () => {
    const hurt = setup([gorgo({ hp: 20_000 })]);
    const heal = buttonNamed(hurt.element, "Heal now")!;
    expect(heal.hidden).toBe(false);
    heal.click();
    expect(hurt.spies.heal).not.toHaveBeenCalled();
    heal.click();
    expect(hurt.spies.heal).toHaveBeenCalledTimes(1);
    const full = setup([gorgo()]);
    expect(buttonNamed(full.element, "Heal now")!.hidden).toBe(true);
  });
});

describe("ChampionPanel: Modes, instincts and habits (champion modes round 2)", () => {
  const tabs = (root: HTMLElement) => [...root.querySelectorAll<HTMLButtonElement>(".champion__mode-tab")];
  const rows = (root: HTMLElement, kind: "instinct" | "habit") =>
    [...root.querySelectorAll<HTMLElement>(`.champion__trait--${kind}`)].map((row) => [
      row.querySelector(".champion__trait-name")!.textContent,
      kind === "habit" ? (row.dataset["event"] ?? row.dataset["state"]) : "always",
    ]);
  const shown = (root: HTMLElement) => root.querySelector<HTMLElement>(".champion__mode")!.dataset["stance"];

  it("says what it is under its level, and opens on the Mode it last attacked in", () => {
    const { element } = setup([gorgo({ s: "offensive" })]);
    expect(textOf(element, ".champion__nature")).toBe("Walks · melee · tank · can't hit fliers");
    expect(element.querySelector(".champion__part--brain")).toBeNull();
    expect(tabs(element).map((tab) => tab.textContent)).toEqual(["Offensive×0", "Defensive×0", "Hybrid×0"]);
    expect(shown(element)).toBe("offensive");
    expect(rows(element, "instinct")).toEqual([
      ["Goes for towers", "always"],
      ["Finishes hurt buildings", "always"],
    ]);
    // Owner's pick B: nothing learned yet, every habit Unproven; a two-ended
    // one is named by what it is about until it leans a way.
    expect(rows(element, "habit")).toEqual([
      ["Guards its monsters", "unproven"],
      ["Aerial Defense first", "unproven"],
      ["Gun size", "unproven"],
    ]);
  });

  it("shows each Mode's own habits and attacks, a two-ended one by the side it leans to", () => {
    const { element } = setup([
      gorgo({
        h: { off: { aerial: 80, gun: 30 }, hyb: { tower: -120, loot: 50 } },
        hs: { n: 40, off: { n: 12, u: {} }, hyb: { n: 3, u: {} } },
      }),
    ]);
    // No saved Mode: Hybrid, which has no instincts.
    expect(shown(element)).toBe("hybrid");
    expect(tabs(element).map((tab) => tab.textContent)).toEqual(["Offensive×12", "Defensive×0", "Hybrid×3"]);
    expect(rows(element, "instinct")).toEqual([["Nearest target", "always"]]);
    // Old weights migrate (B): 2+ pips (75 in Hybrid) Active, the rest Unproven.
    expect(rows(element, "habit")).toEqual([
      ["Steers clear of towers", "active"],
      ["Loot preference", "unproven"],
      ["Town Hall first", "unproven"],
      ["Stays close", "unproven"],
    ]);
    // Attack counts are on the tabs alone.
    expect(textOf(element, ".champion__mode-foot")).toContain("Habits can be learned or lost.");
    expect(textOf(element, ".champion__mode-foot")).not.toContain("attacks");

    tabs(element)[0]!.click();
    expect(shown(element)).toBe("offensive");
    expect(rows(element, "habit")).toEqual([
      ["Guards its monsters", "unproven"],
      ["Aerial Defense first", "active"],
      ["Gun size", "unproven"],
    ]);
    expect(tabs(element)[0]!.getAttribute("aria-selected")).toBe("true");
  });

  it("keeps the picked tab over a redraw", () => {
    const { element, panel } = setup([gorgo({ s: "offensive" })]);
    tabs(element)[1]!.click();
    panel.show();
    expect(shown(element)).toBe("defensive");
  });

  it("marks its icons as placeholders until the painted ones come", () => {
    const { element } = setup([gorgo()]);
    const icons = [...element.querySelectorAll<HTMLElement>(".champion__part--modes .champion__trait-icon")];
    expect(icons.length).toBeGreaterThan(0);
    for (const icon of icons) {
      expect(icon.classList.contains("champion__trait-icon--placeholder")).toBe(true);
      expect(icon.dataset["placeholder"]).toBeTruthy();
    }
  });

  it("forgets the shown Mode's habits after asking once", () => {
    const { element, spies } = setup([gorgo({ s: "offensive", h: { off: { guard: 60 } } })]);
    const forget = element.querySelector<HTMLButtonElement>(".champion__forget")!;
    expect(forget.disabled).toBe(false);
    forget.click();
    expect(spies.forget).not.toHaveBeenCalled();
    expect(forget.textContent).toBe("Sure?");
    forget.click();
    expect(spies.forget).toHaveBeenCalledWith(1, "offensive");
  });

  it("has nothing to forget in a Mode with no habit yet", () => {
    const { element } = setup([gorgo({ s: "defensive", h: { off: { guard: 60 } } })]);
    expect(element.querySelector<HTMLButtonElement>(".champion__forget")!.disabled).toBe(true);
  });

  it("redraws when a habit is learned", () => {
    const { element, panel, store } = setup([gorgo({ s: "offensive" })]);
    store.save.champion![0]!.h = { off: { guard: 100 } };
    panel.tick();
    expect(rows(element, "habit")[0]).toEqual(["Guards its monsters", "active"]);
  });

  it("shows the last attack's change in place of the badge, in its own Mode only", () => {
    const hl = {
      v: 1,
      off: { guard: { o: 8, d: 1 }, aerial: { o: 8 } },
      hyb: { tower: { o: 8, d: -1 } },
      r: { m: "off", n: 20, e: { guard: "learned" } },
    };
    const { element } = setup([gorgo({ s: "offensive", hl, hs: { n: 20, off: { n: 12, u: {} }, hyb: { n: 8, u: {} } } })]);
    expect(rows(element, "habit")).toEqual([
      ["Guards its monsters", "learned"],
      ["Aerial Defense first", "unproven"],
      ["Gun size", "unproven"],
    ]);
    const row = element.querySelector<HTMLElement>(".champion__trait--habit")!;
    // One line in the badge's place: never "Active" beside "Learned".
    expect(row.querySelector(".champion__habit-badge")!.textContent).toBe("Last attackLearned");
    expect(row.classList.contains("champion__trait--active")).toBe(true);
    expect(row.querySelector("img")!.dataset["icon"]).toBe("habitactive");
    tabs(element)[2]!.click();
    expect(rows(element, "habit")[0]).toEqual(["Steers clear of towers", "active"]);
    // A receipt older than the last attack is not shown.
    const stale = setup([gorgo({ s: "offensive", hl, hs: { n: 21, off: { n: 13, u: {} } } })]);
    expect(rows(stale.element, "habit")[0]).toEqual(["Guards its monsters", "active"]);
  });

  it("paints each badge the same in both looks (owner, 17 Dec 2026: one interface)", () => {
    const hl = { v: 1, off: { guard: { o: 8, d: 1 }, aerial: { o: 8 } }, r: { m: "off", n: 5, e: { aerial: "faded" } } };
    const icons = (root: HTMLElement) =>
      [...root.querySelectorAll<HTMLImageElement>(".champion__habit-icon")].map((img) => img.dataset["icon"]);
    expect(icons(setup([gorgo({ s: "offensive", hl, hs: { n: 5 } })]).element)).toEqual([
      "habitactive",
      "habitfaded",
      "habitunproven",
    ]);
    setClassicLook(true);
    try {
      expect(icons(setup([gorgo({ s: "offensive", hl, hs: { n: 5 } })]).element)).toEqual([
        "habitactive",
        "habitfaded",
        "habitunproven",
      ]);
    } finally {
      setClassicLook(false);
    }
  });

  it("leaves Krallen's card as it was: no Modes, no habits", () => {
    const { element } = setup(
      [gorgo(), gorgo({ t: 5, l: 5, hp: 30_000, h: { off: { guard: 100 } } })],
      [CAGE, { id: 4, t: 119, l: 1, X: 400, Y: 0 }],
    );
    const card = element.querySelector<HTMLElement>(".champion__part--special")!;
    expect(card.querySelector(".champion__mode-tab, .champion__trait, .champion__nature")).toBeNull();
  });

  it("shows nothing Krallen learned: she has no Mode (owner, 25 Nov 2026, patch 8.7)", () => {
    // An old save still carries her learned brain; the card ignores it.
    const krallen = gorgo({
      t: 5,
      l: 5,
      hp: 30_000,
      s: "offensive",
      b: { tower: 0, loot: 140, finish: 0, focus: 70, threat: 95 },
      bs: { n: 18, hyb: 0.6 },
    });
    const { element } = setup([gorgo(), krallen], [CAGE, { id: 4, t: 119, l: 1, X: 400, Y: 0 }]);
    const card = element.querySelector<HTMLElement>(".champion__part--special")!;
    expect(card.querySelector(".champion__part--brain, .champion__tendency")).toBeNull();
    expect(card.textContent).not.toMatch(/How it fights|Mode|learn|Loves loot|Still learning/i);
    // Her stats, health and Freeze stay.
    expect(card.querySelector('[data-stat="buff"]')!.textContent).toBe("Storage +30% in attacks");
    expect(card.textContent).toMatch(/Krallen's health/);
    expect(buttonNamed(card, "Freeze")).not.toBeNull();
    // Only Gorgo's card says how it fights.
    expect([...element.querySelectorAll(".champion__heading")].filter((one) => one.textContent === "How it fights")).toHaveLength(1);
  });
});

describe("ChampionPanel: a hungry champion", () => {
  it("says it is hungry and when it starves, and feeds from housing", () => {
    const { element, spies } = setup([gorgo({ ft: T0 - HOUR })]);
    expect(textOf(element, ".champion__hunger").trim()).toBe("Hungry! Feed within 23h 0m or it loses a feed.");
    expect(element.querySelector(".champion__hunger--hungry")).not.toBeNull();
    expect(textOf(element, ".champion__recipe")).toBe("15 Octo-oozeyou have 40");
    const feed = buttonNamed(element, "Feed now")!;
    expect(feed.disabled).toBe(false);
    feed.click();
    expect(spies.feed).toHaveBeenCalledWith("monsters");
    expect(buttonNamed(element, "Feed with Shiny")!.textContent).toContain("26");
  });

  it("names the monster that is short", () => {
    const { element } = setup([gorgo({ ft: T0 - HOUR, l: 2 })]);
    // Level 2 Gorgo eats 10 Octo-ooze and 5 Wormzer; housing has no Wormzer.
    expect(buttonNamed(element, "Feed now")!.disabled).toBe(true);
    expect(element.textContent).toMatch(/Not enough \w+ \(0 of 5\)/);
  });
});

describe("ChampionPanel: rename, and no juice", () => {
  it("renames inline", () => {
    const { element, spies } = setup([gorgo()]);
    buttonNamed(element, "Rename")!.click();
    const input = element.querySelector<HTMLInputElement>(".champion__name-input")!;
    expect(input.value).toBe("Gorgo");
    input.value = "Kong";
    input.dispatchEvent(new Event("input"));
    element.querySelector("form")!.dispatchEvent(new Event("submit", { cancelable: true }));
    expect(spies.rename).toHaveBeenCalledWith("Kong");
  });

  it("offers no Juice tile, even with a working Juicer (owner, 2026-10-28)", () => {
    const { element } = setup([gorgo()], [CAGE, JUICER]);
    expect(buttonNamed(element, "Juice")).toBeUndefined();
    expect(element.querySelector(".champion-act--juice")).toBeNull();
    expect(element.textContent).not.toMatch(/juice/i);
  });
});

describe("ChampionPanel: one screen at 1280x800 (lead, 28 Oct)", () => {
  // jsdom lays nothing out: these pin the order and the rules that keep the
  // cage on one desktop screen; the screenshots show it at 1280x800 and 390x844.
  const here = dirname(fileURLToPath(import.meta.url));
  const css = readFileSync(resolve(here, "../styles/champion.css"), "utf8").replace(/\r\n/g, "\n");

  it("puts Freeze beside the champion's picture and the hunger clock under the feeds bar", () => {
    const { element } = setup([gorgo()], [CAGE, JUICER]);
    const hero = element.querySelector<HTMLElement>(".champion__header--hero")!;
    const order = [".champion__picture", ".champion__who", ".champion__about", ".champion__acts", ".champion__act-hint"];
    expect([...hero.children].map((child, i) => child.matches(order[i] ?? "-"))).toEqual(order.map(() => true));
    expect(element.querySelectorAll(".champion-act")).toHaveLength(1);
    expect(element.querySelector(".champion__part--acts")).toBeNull();
    expect(element.querySelector(".champion__track-bar > .champion__hunger")).not.toBeNull();
    // Evolution and Feed name their parts for screen readers only.
    const shown = [...element.querySelectorAll<HTMLElement>(".champion__heading")].filter(
      (heading) => !heading.classList.contains("u-visually-hidden"),
    );
    expect(shown.map((heading) => heading.textContent)).toEqual([]);
  });

  it("lays the champion out in three columns, Freeze in a row under it on a phone", () => {
    expect(css).toMatch(
      /\.champion__header--hero \{\s*display: grid;\s*grid-template-columns: 128px minmax\(0, 1fr\) 184px;/,
    );
    expect(css).toMatch(/\.champion__header--hero > \.champion__acts \{\s*grid-row: 1;\s*grid-column: 3;/);
    const phone = css.slice(css.indexOf("@media (max-width: 620px)"));
    expect(phone).toMatch(/\.champion__header--hero \{\s*grid-template-columns: 104px minmax\(0, 1fr\);/);
    expect(phone).toMatch(
      /\.champion__header--hero > \.champion__acts \{\s*grid-row: auto;\s*grid-column: 1 \/ -1;\s*grid-template-columns: minmax\(0, 1fr\);/,
    );
  });
});

describe("ChampionPanel: freeze (#125)", () => {
  const CHAMBER: BuildingData = { id: 4, t: 119, l: 1, X: 400, Y: 0 };

  it("freezes a fed, healthy champion in one tap when there is a chamber", () => {
    const { element, spies } = setup([gorgo()], [CAGE, CHAMBER]);
    const freeze = buttonNamed(element, "Freeze")!;
    expect(freeze.hasAttribute("aria-disabled")).toBe(false);
    expect(freeze.querySelector<HTMLImageElement>(".champion-act__art")!.getAttribute("src")).toBe(
      "/assets/buildingbuttons/119.jpg",
    );
    freeze.click();
    expect(spies.freeze).toHaveBeenCalledTimes(1);
  });

  it("shows the Chamber's silhouette and a few words while there is none, the sentence on hover and tap", () => {
    const { element, spies } = setup([gorgo()]);
    const freeze = buttonNamed(element, "Freeze")!;
    expect(freeze.getAttribute("aria-disabled")).toBe("true");
    // Flash's refusal sound as the tap explains (`uiSounds.ts`).
    expect(freeze.dataset["uiSound"]).toBe("error");
    expect(freeze.querySelector<HTMLImageElement>(".champion-act__art")!.getAttribute("src")).toBe(
      "/assets/buildingbuttons/119.silhouette.jpg",
    );
    expect(textOf(freeze, ".champion-act__short")).toBe("Needs a Chamber");
    expect(freeze.title).toContain("Build a Champion Chamber");
    expect(textOf(freeze, ".u-visually-hidden")).toContain("Build a Champion Chamber");
    const hint = element.querySelector<HTMLElement>(".champion__act-hint")!;
    expect(hint.hidden).toBe(true);
    freeze.click();
    expect(spies.freeze).not.toHaveBeenCalled();
    expect(hint.hidden).toBe(false);
    expect(hint.textContent).toContain("Build a Champion Chamber");
  });

  it("says what stands in the way", () => {
    const hurt = setup([gorgo({ hp: 10 })], [CAGE, CHAMBER]);
    const freeze = buttonNamed(hurt.element, "Freeze")!;
    expect(freeze.getAttribute("aria-disabled")).toBe("true");
    expect(textOf(freeze, ".champion-act__short")).toBe("Heal it first");
    expect(freeze.title).toBe("Heal Gorgo to full health before you freeze it.");
    freeze.click();
    expect(hurt.spies.freeze).not.toHaveBeenCalled();
  });
});

describe("hunger words", () => {
  const view = (champion: ChampionSaveEntry, now = T0) => {
    const cage = cageView(loadOf([champion]), now);
    if (cage.kind !== "active") throw new Error("no champion");
    return cage.view;
  };

  it("at the top level talks about the food bonus", () => {
    const top = view(gorgo({ l: 6, fb: 2, hp: 227_500, ft: T0 - HOUR }));
    expect(hungerText(top, T0).detail).toBe("Feed within 23h 0m or it loses a food bonus.");
  });

  it("with nothing to lose it just asks for food", () => {
    expect(hungerText(view(gorgo({ fd: 0, ft: T0 - HOUR })), T0).title).toBe("Hungry!");
    expect(feedGate(view(gorgo({ ft: T0 - HOUR })))).toBeNull();
  });

  it("starving says what it cost", () => {
    const starving = view(gorgo({ fd: 2, ft: T0 - 25 * HOUR }));
    expect(hungerText(starving, T0)).toEqual({
      title: "Starving!",
      detail: "It loses a feed.",
    });
  });
});

describe("ChampionPanel: stats and Krallen", () => {
  const krallen = (overrides: Partial<ChampionSaveEntry> = {}) =>
    gorgo({ t: 5, l: 5, hp: 30_000, ft: T0 + 14 * HOUR, ...overrides });

  it("shows speed and range with a level preview on the champion's card", () => {
    const { element } = setup([gorgo()]);
    const stats = element.querySelector(".champion__stats")!;
    expect(stats.querySelector(".game-icon--speed")!.getAttribute("aria-label")).toBe("Speed");
    expect(stats.querySelector<HTMLElement>('[data-stat="speed"]')!.title).toMatch(/^Speed .+ → /);
    // Range has no painted icon yet: it keeps its word.
    expect(stats.textContent).toMatch(/Range/);
    expect(stats.textContent).toMatch(/→/);
    expect(element.textContent).toMatch(/Arrows show level 2/);
  });

  it("at the top level shows what the next food-bonus rank adds as arrows on the chips", () => {
    const { element } = setup([gorgo({ l: 6, fb: 1, hp: 227_500 })]);
    const stats = element.querySelector(".champion__stats")!;
    expect(stats.querySelectorAll(".champion__stat-next").length).toBeGreaterThan(0);
    expect(element.textContent).toMatch(/Arrows show food bonus 2 \/ 3\./);
    expect(element.textContent).not.toMatch(/Next food-bonus rank/);
  });

  it("at the top level with every food bonus shows no arrows", () => {
    const { element } = setup([gorgo({ l: 6, fb: 3, hp: 227_500 })]);
    expect(element.querySelectorAll(".champion__stat-next").length).toBe(0);
    expect(element.textContent).not.toMatch(/Arrows show/);
  });

  it("shows Krallen under the cage and heals him with the special action", () => {
    const { element, spies } = setup([gorgo(), krallen()], [CAGE, { id: 4, t: 119, l: 1, X: 400, Y: 0 }]);
    const card = element.querySelector<HTMLElement>(".champion__part--special")!;
    expect(card.textContent).toMatch(/Krallen/);
    expect(card.textContent).toMatch(/Level 5 of 5/);
    expect(card.querySelector(".champion__heal--special")).not.toBeNull();
    // Hurt, he cannot be frozen yet: the tile says so and does nothing.
    const locked = buttonNamed(card, "Freeze")!;
    expect(textOf(locked, ".champion-act__short")).toBe("Heal it first");
    locked.click();
    expect(spies.freezeSpecial).not.toHaveBeenCalled();

    const healed = setup([gorgo(), krallen({ hp: 10_000_000 })], [CAGE, { id: 4, t: 119, l: 1, X: 400, Y: 0 }]);
    buttonNamed(healed.element.querySelector<HTMLElement>(".champion__part--special")!, "Freeze")!.click();
    expect(healed.spies.freezeSpecial).toHaveBeenCalled();
  });

  it("shows no Krallen card in the cage view while she is frozen: the Chamber view has hers", () => {
    const { element } = setup([gorgo(), krallen({ status: 1 })]);
    expect(element.querySelector(".champion__part--special")).toBeNull();
  });

  it("shows no Krallen card before he is granted", () => {
    const { element } = setup([gorgo()]);
    expect(element.querySelector(".champion__part--special")).toBeNull();
  });

  it("labels Krallen's buff as what it is: more storage for loot in attacks (owner, 15 Nov 2026)", () => {
    const stat = (champions: ChampionSaveEntry[]) =>
      setup(champions, [CAGE, { id: 4, t: 119, l: 1, X: 400, Y: 0 }])
        .element.querySelector<HTMLElement>('.champion__part--special [data-stat="buff"]');
    const one = stat([gorgo(), krallen({ l: 1 })])!;
    // Level 1, with her level 2 after the arrow.
    expect(one.textContent).toBe("Storage +20% → +22% in attacks");
    expect(one.title).toBe("Storage +20% → +22% in attacks");
    expect(stat([gorgo(), krallen({ l: 5 })])!.textContent).toBe("Storage +30% in attacks");
    expect(stat([gorgo(), krallen({ l: 5 })])!.textContent).not.toMatch(/Buff/);
  });

  it("calls Krampus's chill on enemies a Debuff (owner, 22 Dec 2026)", () => {
    const { element } = setup([gorgo({ t: 7, l: 6 })]);
    expect(element.querySelector<HTMLElement>('[data-stat="buff"]')!.textContent).toBe("Debuff 30%");
  });

  it("keeps Fomor's buff (its enrage) as Buff", () => {
    const { element } = setup([gorgo({ t: 3, l: 1 })]);
    expect(element.querySelector<HTMLElement>('[data-stat="buff"]')!.title).toMatch(/^Buff 10%/);
  });

  describe("her Krallen Hunt loot aura (owner, 13 Nov 2026)", () => {
    const UNTIL = T0 + 20 * 86_400;
    const auraLines = (champions: ChampionSaveEntry[]) =>
      setup(champions, [CAGE, { id: 4, t: 119, l: 1, X: 400, Y: 0 }])
        .element.querySelectorAll<HTMLElement>(".champion__part--special .champion__aura");
    const auraLine = (champions: ChampionSaveEntry[]) => auraLines(champions)[0] ?? null;

    it("while it runs at level 3 to 5: x2, x2.8 or x3.6 and until when", () => {
      expect(auraLine([gorgo(), krallen({ l: 4, la: UNTIL })])?.textContent).toMatch(/^Loot aura · until .+$/);
      expect(auraLines([gorgo(), krallen({ l: 4, la: UNTIL })])[1]?.textContent).toBe("Monsters x2.8 · Resource hunters x1.45");
      expect(auraLines([gorgo(), krallen({ l: 3, la: UNTIL })])[1]?.textContent).toBe("Monsters x2 · Resource hunters x1.25");
      expect(auraLines([gorgo(), krallen({ l: 5, la: UNTIL })])[1]?.textContent).toBe("Monsters x3.6 · Resource hunters x1.65");
    });

    it("at levels 1 and 2 too: x1.4 or x1.7 (levels 1-2 added 15 Nov 2026)", () => {
      expect(auraLines([gorgo(), krallen({ l: 1, la: UNTIL })])[1]?.textContent).toBe("Monsters x1.4 · Resource hunters x1.1");
      expect(auraLines([gorgo(), krallen({ l: 2, la: UNTIL })])[1]?.textContent).toBe("Monsters x1.7 · Resource hunters x1.18");
    });

    it("none without the 3x claim, or once it has run out", () => {
      expect(auraLine([gorgo(), krallen({ l: 5 })])).toBeNull();
      expect(auraLine([gorgo(), krallen({ l: 5, la: T0 })])).toBeNull();
      expect(auraLine([gorgo(), krallen({ l: 1 })])).toBeNull();
    });
  });
});

describe("ChampionPanel: Stats | Story (owner, 13 Dec 2026, beta 12)", () => {
  const about = (root: HTMLElement) => root.querySelector<HTMLElement>(".champion__header--hero .champion__about")!;
  const tab = (root: HTMLElement, pick: "stats" | "story") =>
    root.querySelector<HTMLButtonElement>(`[data-about="${pick}"][role="tab"]`)!;

  it("opens on Stats, and Story shows the champion's story in their place", () => {
    const { element } = setup([gorgo()]);
    expect([...about(element).querySelectorAll('[role="tab"]')].map((one) => one.textContent)).toEqual(["Stats", "Story"]);
    expect(tab(element, "stats").getAttribute("aria-selected")).toBe("true");
    expect(about(element).querySelector(".champion__stats")).not.toBeNull();
    expect(element.querySelector(".champion__story")).toBeNull();

    tab(element, "story").click();
    expect(tab(element, "story").getAttribute("aria-selected")).toBe("true");
    expect(about(element).querySelector(".champion__stats")).toBeNull();
    expect(textOf(element, ".champion__story")).toMatch(/^Sailors who cross the Bermuda Triangle .*giant ape/);

    tab(element, "stats").click();
    expect(about(element).querySelector(".champion__stats")).not.toBeNull();
    expect(element.querySelector(".champion__story")).toBeNull();
  });

  it("keeps Story over a redraw, and the same words in the Classic look", () => {
    const { element, panel } = setup([gorgo({ t: 2 })]);
    tab(element, "story").click();
    const modern = textOf(element, ".champion__story");
    panel.show();
    expect(textOf(element, ".champion__story")).toBe(modern);
    setClassicLook(true);
    try {
      panel.show();
      expect(textOf(element, ".champion__story")).toBe(modern);
    } finally {
      setClassicLook(false);
    }
  });

  it("gives Krallen's card its own switch and story", () => {
    const { element } = setup([gorgo(), gorgo({ t: 5, l: 5, hp: 30_000 })], [CAGE, { id: 4, t: 119, l: 1, X: 400, Y: 0 }]);
    const card = element.querySelector<HTMLElement>(".champion__part--special")!;
    card.querySelector<HTMLButtonElement>('[data-about="story"]')!.click();
    const fresh = element.querySelector<HTMLElement>(".champion__part--special")!;
    expect(textOf(fresh, ".champion__story")).toContain("blood-soaked grasslands of southeast Asia");
    // The cage's own champion stays on Stats.
    expect(tab(element, "stats").getAttribute("aria-selected")).toBe("true");
  });
});

describe("ChampionPanel: unlocked champions not raised yet (owner, 1 Jan 2027, patch 14.2)", () => {
  const CHAMBER: BuildingData = { id: 7, t: 119, l: 1, X: 100, Y: 0 };
  const unlock = (champion: ChampionSaveEntry[], buildings: BuildingData[], korath = true, krampus = true) => {
    const made = setup(champion, buildings);
    Object.assign(made.store.save, { infernostate: { korathUnlocked: korath }, krampusunlocked: krampus });
    made.panel.show();
    return made;
  };
  const words = (element: HTMLElement) => element.querySelector(".champion__unlocked")?.textContent ?? null;

  it("an empty cage offers both to raise, once unlocked", () => {
    const names = (element: HTMLElement) => [...element.querySelectorAll(".champion-card__name")].map((one) => one.textContent);
    expect(names(setup([]).element)).toEqual(["Gorgo", "Drull", "Fomor"]);
    const { element, spies } = unlock([], [CAGE]);
    expect(names(element)).toEqual(["Gorgo", "Drull", "Fomor", "Korath", "Krampus"]);
    (element.querySelector('[data-champion="G7"] button') as HTMLButtonElement).click();
    expect(spies.raise).toHaveBeenCalledWith(7);
  });

  it("beside a champion in the cage: who waits, and the next step", () => {
    const fed = gorgo({ nm: "Jeff" });
    expect(words(unlock([fed], [CAGE, CHAMBER], true, false).element)).toBe("Korath is unlocked. Freeze Jeff first.");
    expect(words(unlock([fed], [CAGE, CHAMBER]).element)).toBe("Korath and Krampus are unlocked. Freeze Jeff first.");
    expect(words(unlock([fed], [CAGE]).element)).toContain("Build a Champion Chamber, then freeze Jeff.");
    expect(words(unlock([fed], [CAGE, { ...CHAMBER, cB: 500 }]).element)).toContain("Freeze Jeff once your Champion Chamber is built.");
    expect(words(unlock([{ ...fed, ft: T0 - 1 }], [CAGE, CHAMBER]).element)).toContain("Feed Jeff, then freeze it.");
    expect(words(unlock([{ ...fed, hp: 1 }], [CAGE, CHAMBER]).element)).toContain("Heal Jeff, then freeze it.");
  });

  it("nothing once raised (in the cage or frozen), or with nothing unlocked", () => {
    const korath = gorgo({ t: 4, status: 1 });
    expect(words(unlock([gorgo(), korath], [CAGE, CHAMBER], true, false).element)).toBeNull();
    expect(words(unlock([gorgo({ t: 7 })], [CAGE, CHAMBER], false, true).element)).toBeNull();
    expect(words(unlock([gorgo()], [CAGE, CHAMBER], false, false).element)).toBeNull();
  });
});
