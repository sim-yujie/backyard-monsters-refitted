// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BaseLoadResponse } from "@/api/types";
import { TEST_ROSTER, emptyArmy } from "@/game/baiter/baiterSession";
import { clearTestHistory, recordTest, replayOf } from "@/game/baiter/testHistory";
import type { TestReport } from "@/game/baiter/testReport";
import { BaiterPanel, resetBaiterMemory, type BaiterPanelOptions } from "./BaiterPanel";
import { resetArenaMemory } from "./ArenaView";
import { scrollLikeBrowser } from "../scrollLikeBrowser";

/**
 * The Baiter's test setup (issue #22, WP2, `docs/design/baiter-simulator.md`
 * §5.1 and §6 steps 1-5): a row for each of the 18 surface monsters with its
 * own level picker, unlocked ones first and locked ones tagged; the shortcuts;
 * the army size against the level's cap; the champions; and Start test
 * handing the test army over.
 */

const save = {
  error: 0,
  baseid: "3510",
  buildingdata: {},
  academy: { C1: { level: 6 } },
  lockerdata: { C1: { t: 2 }, C4: { t: 2 }, C2: { t: 1 } },
  monsters: { housed: { C1: 40, C4: 3 } },
} as unknown as BaseLoadResponse;

let host: HTMLElement;

const open = (overrides: Partial<BaiterPanelOptions> = {}) => {
  const options: BaiterPanelOptions = {
    level: 1,
    save: () => save,
    blocked: null,
    onRun: vi.fn(),
    ...overrides,
  };
  const panel = new BaiterPanel(options).mount(host);
  return { panel, options };
};

const rows = (): HTMLElement[] => [...host.querySelectorAll<HTMLElement>(".baiter__row")];

const nameOf = (row: HTMLElement): string => row.querySelector(".baiter__monster")?.textContent ?? "";

const rowOf = (name: string): HTMLElement => rows().find((row) => nameOf(row) === name)!;

const fillRow = (name: string): void => {
  rowOf(name).querySelector<HTMLButtonElement>(".baiter__fill")!.click();
};

const pickLevel = (name: string, level: number): void => {
  const picker = rowOf(name).querySelector<HTMLSelectElement>(".baiter__level")!;
  picker.value = String(level);
  picker.dispatchEvent(new Event("change"));
};

const shortcut = (label: string): void => {
  [...host.querySelectorAll<HTMLButtonElement>(".baiter__shortcut")]
    .find((button) => button.textContent === label)!
    .click();
};

const choose = (selector: string, value: string, which = 0): void => {
  const picker = host.querySelectorAll<HTMLSelectElement>(selector)[which]!;
  picker.value = value;
  picker.dispatchEvent(new Event("change"));
};

const krallenBox = (): HTMLInputElement => host.querySelector<HTMLInputElement>(".baiter-champion__krallen")!;

const figures = (): string => host.querySelector(".baiter__figures")!.textContent ?? "";

const run = (): HTMLButtonElement => host.querySelector<HTMLButtonElement>(".baiter__run")!;

beforeEach(() => {
  resetBaiterMemory();
  resetArenaMemory();
  host = document.body.appendChild(document.createElement("div"));
});

afterEach(() => host.remove());

describe("BaiterPanel", () => {
  it("is a large window titled for the test, which its close button closes (#308)", () => {
    const onClose = vi.fn();
    const { panel } = open({ onClose });
    const window = host.querySelector<HTMLElement>(".baiter-window")!;
    expect(host.firstElementChild!.classList.contains("popup-backdrop")).toBe(true);
    expect(window.getAttribute("role")).toBe("dialog");
    expect(window.querySelector(".panel__title")!.textContent).toBe("Baiter: test attack");
    // Every card in one grid.
    expect(host.querySelectorAll(".baiter__list > .baiter__row")).toHaveLength(18);
    window.querySelector<HTMLButtonElement>(".panel__titlebar button[aria-label='Close']")!.click();
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(host.querySelector(".baiter")).toBeNull();
    panel.destroy();
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("closes without telling its owner when its owner closes it", () => {
    const onClose = vi.fn();
    const { panel } = open({ onClose });
    panel.destroy();
    expect(host.querySelector(".baiter")).toBeNull();
    expect(onClose).not.toHaveBeenCalled();
  });

  it("lists the 18 surface monsters, unlocked ones first, locked ones tagged", () => {
    const { panel } = open();
    expect(rows()).toHaveLength(18);
    expect(TEST_ROSTER).toHaveLength(18);
    expect(rows().slice(0, 2).map(nameOf)).toEqual(["Pokey", "Fink"]);
    expect(rowOf("Pokey").querySelector(".baiter__tag")).toBeNull();
    expect(rowOf("Octo-ooze").querySelector(".baiter__tag")!.textContent).toBe("Not unlocked");
    expect(host.querySelectorAll(".baiter__tag")).toHaveLength(16);
    expect(panel.army.monsters.C1).toEqual({ count: 0, level: 6 });
    expect(rowOf("Pokey").querySelector<HTMLSelectElement>(".baiter__level")!.value).toBe("6");
    expect(rowOf("Pokey").querySelector(".baiter__each")!.textContent).toBe("7 space each");
    expect(run().textContent).toBe("Start test");
    expect(run().disabled).toBe(true);
  });

  it("offers a locked monster like any other", () => {
    const { panel } = open();
    fillRow("Octo-ooze");
    expect(panel.army.monsters.C2!.count).toBeGreaterThan(0);
    expect(run().disabled).toBe(false);
  });

  it("fills a row only as far as the level's cap", () => {
    const { panel } = open({ level: 1 });
    fillRow("Pokey");
    // 600 space at Baiter level 1; a level-6 Pokey takes 7, so 85 fit.
    expect(panel.army.monsters.C1).toEqual({ count: 85, level: 6 });
    expect(figures()).toBe("Army size 595 / 600");
    expect(run().disabled).toBe(false);
    host.replaceChildren();
    resetBaiterMemory();
    const bigger = open({ level: 3 });
    fillRow("Pokey");
    // 1,200 at level 3.
    expect(bigger.panel.army.monsters.C1!.count).toBe(171);
  });

  it("changes a row's size with its level picker, cutting the count to what still fits", () => {
    const { panel } = open({ level: 1 });
    fillRow("Pokey");
    pickLevel("Pokey", 1);
    // A level-1 Pokey takes 10: 85 no longer fit, 60 do.
    expect(panel.army.monsters.C1).toEqual({ count: 60, level: 1 });
    expect(figures()).toBe("Army size 600 / 600");
    expect(rowOf("Pokey").querySelector(".baiter__each")!.textContent).toBe("10 space each");
    pickLevel("Pokey", 6);
    // Smaller again: the count stays.
    expect(panel.army.monsters.C1).toEqual({ count: 60, level: 6 });
    expect(figures()).toBe("Army size 420 / 600");
  });

  it("changes every level with a shortcut, and cuts the army back to what fits", () => {
    const { panel } = open({ level: 1 });
    fillRow("Pokey");
    shortcut("All level 1");
    expect(panel.army.monsters.C1).toEqual({ count: 60, level: 1 });
    expect(rowOf("Pokey").querySelector<HTMLSelectElement>(".baiter__level")!.value).toBe("1");
    shortcut("All max");
    expect(panel.army.monsters.C1!.level).toBe(6);
    expect(panel.army.monsters.C2!.level).toBeGreaterThan(1);
    shortcut("My levels");
    expect(panel.army.monsters.C1!.level).toBe(6);
    expect(panel.army.monsters.C2!.level).toBe(1);
  });

  it("copies the housed monsters with My army", () => {
    const { panel } = open({ level: 3 });
    fillRow("Octo-ooze");
    shortcut("My army");
    expect(panel.army.monsters.C1).toEqual({ count: 40, level: 6 });
    expect(panel.army.monsters.C4!.count).toBe(3);
    expect(panel.army.monsters.C2!.count).toBe(0);
  });

  it("offers the player's own Krampus like the others, his crystal unlocks capped by level (owner, 20 Dec 2026)", () => {
    const { panel } = open();
    const choices = [...host.querySelectorAll<HTMLOptionElement>(".baiter-champion__type option")];
    expect(choices.map((one) => one.textContent)).toEqual(["No champion", "Gorgo", "Drull", "Fomor", "Korath", "Krampus"]);
    // The player's own Krampus (G7), never the raid's (6).
    expect(choices.map((one) => one.value)).toEqual(["", "1", "2", "3", "4", "7"]);
    choose(".baiter-champion__type", "7");
    // He hatches at power 0, as Korath does.
    expect(panel.army.champions).toEqual([{ t: 7, l: 1, pl: 0 }]);
    const levels = host.querySelector<HTMLSelectElement>(".baiter-champion__level")!;
    expect([...levels.options].map((one) => one.value)).toEqual(["1", "2", "3", "4", "5", "6"]);
    const unlocks = host.querySelector<HTMLSelectElement>(".baiter-champion__power")!;
    const abilities = (): string => host.querySelector(".baiter-champion__abilities")!.textContent ?? "";
    expect(unlocks.disabled).toBe(true);
    expect(abilities()).toBe("Abilities: none before level 3");
    choose(".baiter-champion__level", "4");
    expect([...unlocks.options].map((one) => one.value)).toEqual(["0", "1", "2"]);
    choose(".baiter-champion__power", "2");
    expect(abilities()).toBe("Abilities: Frostbite · Ice Shards");
    // He has Modes, as the others.
    expect(host.querySelector<HTMLSelectElement>(".baiter-champion__mode")!.value).toBe("hybrid");
    choose(".baiter-champion__mode", "offensive");
    expect(panel.army.champions).toEqual([{ t: 7, l: 4, pl: 2, s: "offensive" }]);
    choose(".baiter-champion__level", "5");
    choose(".baiter-champion__power", "3");
    expect(abilities()).toBe("Abilities: Frostbite · Ice Shards · Blizzard Stomp");
    // Krallen may join him.
    krallenBox().click();
    expect(panel.army.champions.map((one) => one.t)).toEqual([7, 5]);
  });

  it("picks an ordinary champion at a level, crystal unlocks and Mode, and Krallen besides", () => {
    const { panel } = open();
    const details = (): HTMLElement[] => [...host.querySelectorAll<HTMLElement>(".baiter-champion__details")];
    expect(details().every((one) => one.hidden)).toBe(true);
    // And hidden on screen too: the details' own display must not override it
    // (#308). jsdom does no layout, so the rule itself is pinned.
    const css = readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), "../styles/baiter.css"), "utf8");
    expect(css).toMatch(/\.baiter-champion__details\[hidden\]\s*\{\s*display:\s*none;/);
    choose(".baiter-champion__type", "4");
    expect(panel.army.champions).toEqual([{ t: 4, l: 1, pl: 0 }]);
    expect(details()[0]!.hidden).toBe(false);
    expect(host.querySelector<HTMLSelectElement>(".baiter-champion__mode")!.value).toBe("hybrid");
    choose(".baiter-champion__level", "4");
    // Crystal unlocks, not a raw power level (owner, 30 Nov 2026): Korath's unlocks are his power.
    // Level 4 allows two of them (owner, 20 Dec 2026: a crystal is spent at level 3, 4, 5).
    const unlocks = host.querySelector<HTMLSelectElement>(".baiter-champion__power")!;
    expect([...unlocks.options].map((one) => one.value)).toEqual(["0", "1", "2"]);
    choose(".baiter-champion__power", "2");
    choose(".baiter-champion__mode", "defensive");
    expect(panel.army.champions).toEqual([{ t: 4, l: 4, pl: 2, s: "defensive" }]);
    const abilities = (): string => host.querySelector(".baiter-champion__abilities")!.textContent ?? "";
    expect(abilities()).toBe("Abilities: Burn · Breath of Fire");
    // A champion alone is a test.
    expect(run().disabled).toBe(false);

    // Another ordinary champion takes the slot, keeping its level and its 2
    // unlocks: power 3 for Gorgo, who hatches at 1.
    choose(".baiter-champion__type", "1");
    expect(panel.army.champions).toEqual([{ t: 1, l: 4, pl: 3, s: "defensive" }]);
    expect(unlocks.value).toBe("2");
    expect(abilities()).toBe("Abilities: Stone Skin · Chest Pound");
    choose(".baiter-champion__power", "0");
    expect(panel.army.champions[0]).toMatchObject({ t: 1, pl: 1 });
    expect(abilities()).toBe("Abilities: none unlocked");
    choose(".baiter-champion__power", "2");
    expect(panel.army.champions[0]).toMatchObject({ t: 1, pl: 3 });
    expect(abilities()).toBe("Abilities: Stone Skin · Chest Pound");

    // Krallen as well, with her own ranges: levels 1-5, power 0-2.
    krallenBox().click();
    expect(panel.army.champions.map((one) => one.t)).toEqual([1, 5]);
    expect(details()[1]!.hidden).toBe(false);
    expect(host.querySelectorAll<HTMLSelectElement>(".baiter-champion__level")[1]!.options).toHaveLength(5);
    expect(host.querySelectorAll<HTMLSelectElement>(".baiter-champion__power")[1]!.options).toHaveLength(3);
    choose(".baiter-champion__level", "5", 1);
    expect(panel.army.champions[1]).toEqual({ t: 5, l: 5, pl: 0 });
    // Krallen has no Mode (owner, 25 Nov 2026, patch 8.7): no picker on her
    // row, and her drop carries none; the ordinary champion keeps his.
    expect(details()[1]!.querySelector(".baiter-champion__mode")).toBeNull();
    expect([...details()[1]!.querySelectorAll(".baiter-champion__caption")].map((one) => one.textContent)).toEqual([
      "Level",
      "Power level",
    ]);
    expect([...details()[0]!.querySelectorAll(".baiter-champion__caption")].map((one) => one.textContent)).toEqual([
      "Level",
      "Crystal unlocks",
      "Mode",
    ]);
    expect(host.querySelectorAll(".baiter-champion__mode")).toHaveLength(1);
    expect(panel.army.champions).toEqual([
      { t: 1, l: 4, pl: 3, s: "defensive" },
      { t: 5, l: 5, pl: 0 },
    ]);

    choose(".baiter-champion__type", "");
    expect(panel.army.champions.map((one) => one.t)).toEqual([5]);
    krallenBox().click();
    expect(panel.army.champions).toEqual([]);
    expect(run().disabled).toBe(true);
  });

  it("offers only the crystal unlocks the champion's level allows, and its Abilities line matches (owner, 20 Dec 2026)", () => {
    const { panel } = open();
    const unlocks = host.querySelector<HTMLSelectElement>(".baiter-champion__power")!;
    const values = (): string[] => [...unlocks.options].map((one) => one.value);
    const abilities = (): string => host.querySelector(".baiter-champion__abilities")!.textContent ?? "";
    choose(".baiter-champion__type", "1");
    // Level 1 and 2: no crystal can be spent yet, so 0 only and the picker is off.
    expect(values()).toEqual(["0"]);
    expect(unlocks.disabled).toBe(true);
    expect(unlocks.title).toContain("at level 3, 4 and 5");
    expect(abilities()).toBe("Abilities: none before level 3");
    choose(".baiter-champion__level", "2");
    expect(values()).toEqual(["0"]);
    choose(".baiter-champion__level", "3");
    expect(values()).toEqual(["0", "1"]);
    expect(unlocks.disabled).toBe(false);
    expect(abilities()).toBe("Abilities: none unlocked");
    choose(".baiter-champion__level", "6");
    expect(values()).toEqual(["0", "1", "2", "3"]);
    choose(".baiter-champion__power", "3");
    expect(abilities()).toBe("Abilities: Stone Skin · Chest Pound · Ground Slam");
    // Lowering the level lowers the unlocks to its cap ...
    choose(".baiter-champion__level", "4");
    expect(panel.army.champions[0]).toMatchObject({ t: 1, l: 4, pl: 3 });
    expect(values()).toEqual(["0", "1", "2"]);
    expect(unlocks.value).toBe("2");
    expect(abilities()).toBe("Abilities: Stone Skin · Chest Pound");
    // ... raising it again does not raise them by itself.
    choose(".baiter-champion__level", "6");
    expect(unlocks.value).toBe("2");
    expect(abilities()).toBe("Abilities: Stone Skin · Chest Pound");
    choose(".baiter-champion__level", "1");
    expect(panel.army.champions[0]).toMatchObject({ t: 1, l: 1, pl: 1 });
    expect(abilities()).toBe("Abilities: none before level 3");
  });

  it("starts the own yard against the test army, at the Baiter's level", () => {
    const { options } = open({ level: 3 });
    shortcut("All level 1");
    fillRow("Pokey");
    choose(".baiter-champion__type", "4");
    choose(".baiter-champion__level", "4");
    run().click();
    expect(options.onRun).toHaveBeenCalledTimes(1);
    const handed = vi.mocked(options.onRun).mock.calls[0]![0];
    expect(handed.save).toBe(save);
    expect(handed.baiterLevel).toBe(3);
    expect(handed.army.monsters.C1).toEqual({ count: 120, level: 1 });
    expect(handed.army.champions).toEqual([{ t: 4, l: 4, pl: 0 }]);
  });

  it("clears the monsters and the champions", () => {
    const { panel } = open();
    fillRow("Pokey");
    choose(".baiter-champion__type", "2");
    host.querySelector<HTMLButtonElement>(".baiter__actions .btn--ghost")!.click();
    expect(panel.army.monsters.C1).toEqual({ count: 0, level: 6 });
    expect(panel.army.champions).toEqual([]);
    expect(host.querySelector<HTMLSelectElement>(".baiter-champion__type")!.value).toBe("");
    expect(run().disabled).toBe(true);
  });

  it("keeps the army for the next panel this session, cut to that panel's cap", () => {
    open({ level: 3 });
    fillRow("Pokey");
    pickLevel("Fink", 2);
    choose(".baiter-champion__type", "3");
    host.replaceChildren();
    const { panel } = open({ level: 1 });
    expect(panel.army.monsters.C1).toEqual({ count: 85, level: 6 });
    expect(panel.army.monsters.C4!.level).toBe(2);
    // Fomor hatches at power 1: no unlocks.
    expect(panel.army.champions).toEqual([{ t: 3, l: 1, pl: 1 }]);
    expect(host.querySelector<HTMLSelectElement>(".baiter-champion__type")!.value).toBe("3");
  });

  it("says why no test can start, and will not start", () => {
    const { options } = open({ blocked: "Repair the Baiter to run a test attack." });
    fillRow("Pokey");
    expect(host.textContent).toContain("Repair the Baiter to run a test attack.");
    expect(run().disabled).toBe(true);
    run().click();
    expect(options.onRun).not.toHaveBeenCalled();
  });

  describe("Recent tests (WP5)", () => {
    afterEach(() => clearTestHistory());

    const keep = (resultLine: string) =>
      recordTest({
        run: { save, army: emptyArmy(save), baiterLevel: 1 },
        seed: 1,
        events: [],
        endTick: 80,
        report: { resultLine, damagePercent: 42.7, time: "1:05" } as unknown as TestReport,
      });

    it("is not shown before any test has finished", () => {
      open();
      expect(host.querySelector(".baiter__recent")).toBeNull();
    });

    it("lists the kept tests newest first, each with Watch and Report", () => {
      const first = keep("Your yard held");
      const second = keep("Flattened");
      const onWatch = vi.fn();
      const onReport = vi.fn();
      open({ onWatch, onReport });
      const items = [...host.querySelectorAll<HTMLElement>(".baiter__recent-row")];
      expect(items.map((item) => item.querySelector(".baiter__recent-line")!.textContent)).toEqual([
        "Flattened · 42% damage · 1:05",
        "Your yard held · 42% damage · 1:05",
      ]);
      items[1]!.querySelector<HTMLButtonElement>(".baiter__recent-watch")!.click();
      expect(onWatch).toHaveBeenCalledWith(replayOf(first));
      items[0]!.querySelector<HTMLButtonElement>(".baiter__recent-report")!.click();
      expect(onReport).toHaveBeenCalledWith(second);
    });

    it("keeps them on a tab beside the army", () => {
      keep("Your yard held");
      open();
      const tabs = [...host.querySelectorAll<HTMLButtonElement>(".baiter__tab")];
      expect(tabs.map((tab) => tab.textContent)).toEqual(["Army", "Recent tests (1)"]);
      const army = host.querySelector<HTMLElement>(".baiter__view--army")!;
      const recent = host.querySelector<HTMLElement>(".baiter__view--recent")!;
      expect([army.hidden, recent.hidden]).toEqual([false, true]);
      expect(tabs[0]!.getAttribute("aria-selected")).toBe("true");
      tabs[1]!.click();
      expect([army.hidden, recent.hidden]).toEqual([true, false]);
      expect(tabs[1]!.getAttribute("aria-selected")).toBe("true");
      tabs[1]!.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
      expect([army.hidden, recent.hidden]).toEqual([false, true]);
    });

    it("keeps the tab row out of the views, which scroll under it; a new tab opens at its top (owner, 6 Nov 2026)", () => {
      keep("Your yard held");
      open();
      const row = host.querySelector<HTMLElement>(".baiter__tabs")!;
      const army = host.querySelector<HTMLElement>(".baiter__view--army")!;
      const recent = host.querySelector<HTMLElement>(".baiter__view--recent")!;
      expect(row.nextElementSibling).toBe(army);
      expect(army.nextElementSibling).toBe(recent);
      expect(army.contains(row) || recent.contains(row)).toBe(false);
      // As a browser: a hidden view keeps its scroll and ignores a reset.
      scrollLikeBrowser(army);
      scrollLikeBrowser(recent);
      const [armyTab, recentTab] = host.querySelectorAll<HTMLButtonElement>(".baiter__tab");
      army.scrollTop = 1237;
      recentTab!.click();
      recent.scrollTop = 90;
      armyTab!.click();
      expect(army.scrollTop).toBe(0);
      recentTab!.click();
      expect(recent.scrollTop).toBe(0);
    });

    it("shows no tabs before any test has finished", () => {
      open();
      expect(host.querySelector(".baiter__tabs")).toBeNull();
      expect(host.querySelector<HTMLElement>(".baiter__view--army")!.hidden).toBe(false);
    });
  });

  describe("for friends (beta 9 #4, design A)", () => {
    it("with the friend tabs: Army, Invite, Invited me and Results, in the window's fixed head", async () => {
      const api = {
        list: vi.fn(async () => ({
          error: 0,
          now: 1,
          baiterLevel: 3,
          cap: 1_200,
          inviteSeconds: 86_400,
          keepSeconds: 604_800,
          maxPerSend: 25,
          candidates: [],
          invited: [],
          invitedMe: [{ userid: 9, username: "VorgLord", pic: null, level: 30, expiresAt: 99_999, cap: 900 }],
          results: [],
        })),
      };
      open({ level: 3, friends: { onTest: vi.fn(), api: api as never }, view: "invitedMe" });
      await vi.waitFor(() => expect(api.list).toHaveBeenCalledTimes(1));
      const head = host.querySelector(".panel__head, .panel__header") ?? host;
      const tabs = [...head.querySelectorAll<HTMLButtonElement>(".baiter__tab")];
      await vi.waitFor(() => expect(tabs.map((tab) => tab.textContent)).toEqual(["Army", "Invite", "Invited me 1", "Results"]));
      expect(tabs[2]!.getAttribute("aria-selected")).toBe("true");
      expect(host.querySelector<HTMLElement>(".baiter-friends--received")!.hidden).toBe(false);
      expect(host.querySelector<HTMLElement>(".baiter__view--army")!.hidden).toBe(true);
    });

    it("a friend's yard: titled for them, capped by THEIR Baiter, and Start asks for their yard", async () => {
      let answer: (words: string | null) => void = () => {};
      const start = vi.fn((_army: unknown) => new Promise<string | null>((resolve) => (answer = resolve)));
      const { options } = open({
        level: 7,
        host: { inviter: 21, name: "VorgLord", cap: 600, expiresAt: 1_000 + 2 * 3_600, start, now: () => 1_000 },
      });
      expect(host.querySelector(".panel__title")!.textContent).toBe("Test VorgLord's yard");
      expect(host.querySelector(".baiter__host")!.textContent).toContain("VorgLord invited you to test their main yard.");
      expect(host.querySelector(".baiter__host-cap")!.textContent).toContain("max");
      expect(host.querySelector(".baiter__host")!.textContent).toContain("2h left");
      expect(host.querySelector(".baiter__tabs")).toBeNull();
      shortcut("All level 1");
      fillRow("Pokey");
      expect(figures()).toBe("Army size 600 / 600");
      run().click();
      expect(start).toHaveBeenCalledTimes(1);
      expect(start.mock.calls[0]![0]).toMatchObject({ monsters: { C1: { count: 60, level: 1 } } });
      expect(options.onRun).not.toHaveBeenCalled();
      expect(run().disabled).toBe(true);
      expect(run().textContent).toBe("Starting…");
      answer("That invite has ended.");
      await vi.waitFor(() => expect(run().textContent).toBe("Start test"));
      expect(host.querySelector<HTMLElement>(".baiter__gate")!.hidden).toBe(false);
      expect(host.querySelector(".baiter__gate")!.textContent).toBe("That invite has ended.");
      expect(run().disabled).toBe(false);
    });
  });

  describe("the Champion Arena tab (local test game only, ?arena=1)", () => {
    const caged = {
      ...save,
      buildingdata: { "1": { id: 1, t: 114, l: 1, X: 0, Y: 0 }, "2": { id: 2, t: 14, l: 5, X: 200, Y: 200 } },
    } as unknown as BaseLoadResponse;
    const tabs = (): string[] => [...host.querySelectorAll(".baiter__tab")].map((tab) => tab.textContent ?? "");
    const arenaTab = (): HTMLButtonElement =>
      [...host.querySelectorAll<HTMLButtonElement>(".baiter__tab")].find((tab) => tab.textContent === "Arena")!;
    const side = (which: "attacker" | "defender"): HTMLElement => host.querySelector<HTMLElement>(`.arena-side--${which}`)!;
    const chip = (which: "attacker" | "defender", name: string): HTMLButtonElement =>
      [...side(which).querySelectorAll<HTMLButtonElement>(".arena-chip")].find((one) => one.textContent === name)!;
    const segmentOf = (which: "attacker" | "defender", row: number, label: string): HTMLButtonElement =>
      [...side(which).querySelectorAll(".arena-seg")[row]!.querySelectorAll<HTMLButtonElement>("button")].find(
        (one) => one.textContent === label,
      )!;
    const start = (): HTMLButtonElement => host.querySelector<HTMLButtonElement>(".arena__start")!;

    it("is not there without the flag: the Baiter is as it was", () => {
      expect(window.location.search).toBe("");
      open();
      expect(host.querySelector(".arena")).toBeNull();
      expect(tabs()).toEqual([]);
      host.replaceChildren();
      open({ arena: false });
      expect(host.querySelector(".arena")).toBeNull();
    });

    it("is a tab after the Army, which still opens first", () => {
      open({ arena: true, save: () => caged });
      expect(tabs()).toEqual(["Army", "Arena"]);
      expect(host.querySelector<HTMLElement>(".baiter__view--army")!.hidden).toBe(false);
      expect(host.querySelector<HTMLElement>(".arena")!.hidden).toBe(true);
      arenaTab().click();
      expect(host.querySelector<HTMLElement>(".arena")!.hidden).toBe(false);
    });

    it("opens on the Arena when a fight's Change fighters asks for it", () => {
      open({ arena: true, save: () => caged, view: "arena" });
      expect(host.querySelector<HTMLElement>(".arena")!.hidden).toBe(false);
    });

    it("never shows for a friend's yard", () => {
      const start = vi.fn(() => Promise.resolve(null));
      open({ arena: true, host: { inviter: 21, name: "VorgLord", cap: 600, expiresAt: 9_999, start, now: () => 1 } });
      expect(host.querySelector(".arena")).toBeNull();
    });

    it("offers seven champions a side, and unlocks 0 to 3 for the crystal ones only", () => {
      open({ arena: true, save: () => caged });
      for (const which of ["attacker", "defender"] as const) {
        expect([...side(which).querySelectorAll(".arena-chip")].map((one) => one.textContent)).toEqual([
          "Gorgo",
          "Drull",
          "Fomor",
          "Korath",
          "Krallen",
          "Krampus",
          "Krampus (own)",
        ]);
      }
      const unlocks = side("attacker").querySelectorAll(".arena-seg")[1]!;
      expect([...unlocks.querySelectorAll("button")].map((one) => one.textContent)).toEqual(["0", "1", "2", "3"]);
      expect(side("attacker").querySelector(".arena-side__abilities")!.textContent).toBe(
        "Abilities: Stone Skin · Chest Pound · Ground Slam",
      );
      segmentOf("attacker", 1, "1").click();
      expect(side("attacker").querySelector(".arena-side__abilities")!.textContent).toBe("Abilities: Stone Skin");
      // Krampus: no unlock switch, his level's abilities.
      chip("attacker", "Krampus").click();
      expect((unlocks.parentElement as HTMLElement).hidden).toBe(true);
      expect(side("attacker").querySelector(".arena-side__abilities")!.textContent).toBe(
        "Abilities: Unstoppable · Frostbite · Ice Shards · Blizzard Stomp",
      );
      expect(side("attacker").querySelector(".arena-side__none")!.textContent).toBe("Abilities come with his level.");
      // A player's own Krampus: his abilities come with his crystal unlocks (patch 12.4).
      chip("attacker", "Krampus (own)").click();
      expect((unlocks.parentElement as HTMLElement).hidden).toBe(false);
      segmentOf("attacker", 1, "1").click();
      expect(side("attacker").querySelector(".arena-side__abilities")!.textContent).toBe("Abilities: Unstoppable · Frostbite");
      // Krallen goes to level 5, and says once that she has no abilities.
      chip("defender", "Krallen").click();
      expect(side("defender").querySelector(".arena-side__none")!.textContent).toBe("Krallen has no special abilities.");
      expect(side("defender").querySelector<HTMLElement>(".arena-side__abilities")!.hidden).toBe(true);
      expect(side("defender").querySelectorAll(".arena-seg")[0]!.querySelectorAll("button")).toHaveLength(5);
    });

    it("starts the picked fight on the own yard as it stands, with no test army", () => {
      const { options } = open({ arena: true, level: 4, save: () => caged });
      chip("attacker", "Korath").click();
      segmentOf("attacker", 1, "2").click();
      chip("defender", "Gorgo").click();
      segmentOf("defender", 0, "5").click();
      segmentOf("defender", 1, "0").click();
      host.querySelector<HTMLInputElement>(".arena__empty-box")!.click();
      start().click();
      expect(options.onRun).toHaveBeenCalledTimes(1);
      const handed = vi.mocked(options.onRun).mock.calls[0]![0];
      expect(handed.save).toBe(caged);
      expect(handed.baiterLevel).toBe(4);
      expect(handed.army.champions).toEqual([]);
      expect(Object.values(handed.army.monsters).every((row) => row.count === 0)).toBe(true);
      expect(handed.arena).toEqual({
        attacker: { t: 4, l: 6, unlocks: 2 },
        defender: { t: 1, l: 5, unlocks: 0 },
        emptyYard: false,
      });
    });

    it("keeps the picks for the next window, to run the same fight again", () => {
      open({ arena: true, save: () => caged });
      chip("attacker", "Krampus").click();
      chip("defender", "Fomor").click();
      host.replaceChildren();
      const { options } = open({ arena: true, save: () => caged });
      expect(chip("attacker", "Krampus").getAttribute("aria-checked")).toBe("true");
      expect(chip("defender", "Fomor").getAttribute("aria-checked")).toBe("true");
      start().click();
      expect(vi.mocked(options.onRun).mock.calls[0]![0].arena).toMatchObject({ attacker: { t: 6 }, defender: { t: 3 } });
    });

    it("will not start without a cage, or while the Baiter cannot test", () => {
      const first = open({ arena: true });
      expect(start().disabled).toBe(true);
      expect(host.querySelector(".arena__gate")!.textContent).toContain("Champion Cage");
      start().click();
      expect(first.options.onRun).not.toHaveBeenCalled();
      host.replaceChildren();
      open({ arena: true, save: () => caged, blocked: "Repair the Baiter to run a test attack." });
      expect(start().disabled).toBe(true);
      expect(host.querySelector(".arena__gate")!.textContent).toBe("Repair the Baiter to run a test attack.");
    });
  });
});
