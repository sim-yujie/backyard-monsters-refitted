// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ResourceCaps } from "@/api/types";
import type { YardJob } from "@/game/yard/jobs";
import type { YardChange, YardListener, YardStore, YardUiBinding } from "@/game/yard/YardStore";
import { capState, exactLabel, formatDelta, formatRate, FULL_NOTE, fullText, Hud, INFERNO_FULL_NOTE, NAMELESS_CLASS, TABLET_ROWS_QUERY, workersText } from "./Hud";
import { Notices } from "./maproom/Notices";
import { noteShinyLock, resetShinyLockForTests, SHINY_LOCK_TEXT } from "@/game/shinyLock";
import { setResourceRealm, spokenText } from "./resourceIcon";
import { forgetCoinBalance, noteCoins } from "@/game/eventCoins";

/**
 * The HUD's readouts: icons for the words (#93), and every change visible
 * however big the pool (#92) — the exact figure on hover and on a tap, and a
 * short float of the difference.
 */

describe("the HUD", () => {
  let hud: Hud;

  beforeEach(() => {
    vi.useFakeTimers();
    hud = new Hud({ scenes: [{ id: "yard", label: "Yard" }], onSceneSelect: () => {} }).mount(document.body);
  });

  afterEach(() => {
    hud.destroy();
    vi.useRealTimers();
  });

  const button = (key: string): HTMLButtonElement =>
    hud.element.querySelector<HTMLButtonElement>(`.hud__resource-button[data-resource="${key}"]`)!;
  const floats = (): HTMLElement[] => [...document.querySelectorAll<HTMLElement>(".hud__delta")];
  const bubble = (): HTMLElement | null => document.querySelector(".hud__exact");

  it("shows each resource as its icon and the amount, short past 99,999, with the word and full figure kept for hover and screen readers", () => {
    hud.setResources({ r1: 11_163_050_000, r2: 2_500, r3: 0, r4: 99_999 }, 475_920);
    expect(hud.element.textContent).not.toMatch(/twigs|pebbles|putty|goo|shiny/i);
    const readouts = [...hud.element.querySelectorAll<HTMLButtonElement>(".hud__resource-button[data-resource]")];
    expect(readouts.map((one) => one.textContent)).toEqual(["11.1B", "2,500", "0", "99,999", "475.9K"]);
    expect(readouts.map((one) => one.querySelectorAll(".res-icon").length)).toEqual([1, 1, 1, 1, 1]);
    // The button's own name carries the word and the exact amount; the icon is
    // decorative inside it so the name is not read twice.
    expect(button("r1").getAttribute("aria-label")).toBe("Twigs: 11,163,050,000");
    expect(button("r1").title).toBe("Twigs: 11,163,050,000");
    expect(button("shiny").title).toBe("Shiny: 475,920");
    expect(button("r1").querySelector(".res-icon")?.getAttribute("aria-hidden")).toBe("true");
  });

  it("starts as dashes and leaves a readout alone when its amount is missing", () => {
    expect(button("r2").textContent).toBe("—");
    expect(button("r2").title).toBe("Pebbles: not known yet");
    hud.setResources({ r1: 5 });
    expect(button("r2").textContent).toBe("—");
    expect(button("shiny").textContent).toBe("—");
  });

  it("floats the difference when an amount changes, but not when it first arrives", () => {
    hud.setResources({ r1: 11_163_050_000, r2: 100 });
    expect(floats()).toHaveLength(0);

    hud.setResources({ r1: 11_158_050_000, r2: 100 });
    expect(button("r1").textContent).toBe("11.1B");
    expect(button("r1").title).toBe("Twigs: 11,158,050,000");
    const [float] = floats();
    expect(floats()).toHaveLength(1);
    expect(float?.textContent).toBe("−5.0M");
    expect(float?.classList.contains("hud__delta--down")).toBe(true);
    expect(float?.getAttribute("aria-hidden")).toBe("true");

    // A float lives briefly, then goes on its own.
    vi.advanceTimersByTime(2_000);
    expect(floats()).toHaveLength(0);

    hud.setResources({ r2: 350 });
    expect(floats().map((one) => one.textContent)).toEqual(["+250"]);
    expect(floats()[0]?.classList.contains("hud__delta--up")).toBe(true);
  });

  it("floats a Glimmers gain or spend beside the Glimmers readout, as the resources do (owner, 13 Nov 2026)", () => {
    forgetCoinBalance();
    // The load's purse arrives: no float.
    noteCoins(25);
    expect(floats()).toHaveLength(0);
    const value = hud.element.querySelector(".hud__coins-button .hud__resource-value");
    expect(value?.textContent).toBe("25");

    // A check-in pays 50: the readout climbs and "+50" floats up beside it.
    noteCoins(75);
    expect(hud.element.querySelector(".hud__coins-button .hud__resource-value")?.textContent).toBe("75");
    expect(floats().map((one) => one.textContent)).toEqual(["+50"]);
    expect(floats()[0]?.dataset["resource"]).toBe("coins");
    expect(floats()[0]?.classList.contains("hud__delta--up")).toBe(true);
    expect(floats()[0]?.getAttribute("aria-hidden")).toBe("true");

    // A decoration bought: "−40" floats down, replacing the last float.
    noteCoins(35);
    expect(floats().map((one) => one.textContent)).toEqual(["−40"]);
    expect(floats()[0]?.classList.contains("hud__delta--down")).toBe(true);
    vi.advanceTimersByTime(2_000);
    expect(floats()).toHaveLength(0);

    // A sign-out: the next account's first purse floats nothing.
    forgetCoinBalance();
    noteCoins(500);
    expect(floats()).toHaveLength(0);
    forgetCoinBalance();
  });

  it("counts a bank up as its balls land, ahead of the server's credit (#208)", () => {
    hud.setResources({ r1: 1_000, r4: 50 });
    // The press: balls fly, the pool has not moved.
    hud.expectBank("r1", 1);
    hud.showChange("r1", 1_200);
    expect(floats().map((one) => one.textContent)).toEqual(["+1.2K"]);
    hud.deliver("r1", 400);
    vi.advanceTimersByTime(250);
    expect(hud.shownOf("r1")).toBeGreaterThan(1_000);
    expect(hud.shownOf("r1")).toBeLessThan(1_400);
    vi.advanceTimersByTime(300);
    expect(button("r1").textContent).toBe("1,400");

    // The answer credits 1,200 and the store raises the pool: held back in
    // the same task, it neither jumps the readout nor floats again.
    hud.setResources({ r1: 2_200, r4: 50 });
    hud.hold("r1", 1_200);
    hud.expectBank("r1", -1);
    expect(button("r1").textContent).toBe("1,400");
    expect(floats()).toHaveLength(1);
    // The tooltip and the tap bubble keep the whole, exact pool.
    expect(button("r1").title).toBe("Twigs: 2,200");

    hud.deliver("r1", 400);
    hud.deliver("r1", 400);
    vi.advanceTimersByTime(600);
    expect(button("r1").textContent).toBe("2,200");
    expect(hud.shownOf("r1")).toBe(2_200);
  });

  it("counts a bank across its whole flight, through the answer, without a jump (#208)", () => {
    hud.setResources({ r1: 1_000 });
    hud.expectBank("r1", 1);
    hud.deliver("r1", 1_000, 2_000);
    vi.advanceTimersByTime(500);
    const quarter = hud.shownOf("r1")!;
    expect(quarter).toBeGreaterThan(1_150);
    expect(quarter).toBeLessThan(1_350);
    // The answer lands mid-count: pool up, credit held, same task.
    hud.setResources({ r1: 2_000 });
    hud.hold("r1", 1_000);
    hud.expectBank("r1", -1);
    expect(hud.shownOf("r1")).toBe(quarter);
    vi.advanceTimersByTime(1_000);
    expect(hud.shownOf("r1")).toBeGreaterThan(1_650);
    expect(hud.shownOf("r1")).toBeLessThan(1_850);
    vi.advanceTimersByTime(600);
    expect(button("r1").textContent).toBe("2,000");
  });

  it("counts back down from mid-count when a bank is refused", () => {
    hud.setResources({ r1: 1_000 });
    hud.expectBank("r1", 1);
    hud.deliver("r1", 1_000, 2_000);
    vi.advanceTimersByTime(1_000);
    const reached = hud.shownOf("r1")!;
    expect(reached).toBeGreaterThan(1_300);
    hud.expectBank("r1", -1);
    hud.deliver("r1", -1_000);
    // No jump: it starts from where it was and heads back down.
    expect(hud.shownOf("r1")).toBe(reached);
    vi.advanceTimersByTime(250);
    expect(hud.shownOf("r1")).toBeLessThan(reached);
    expect(hud.shownOf("r1")).toBeGreaterThan(1_000);
    vi.advanceTimersByTime(300);
    expect(button("r1").textContent).toBe("1,000");
  });

  it("still floats a spend while a bank is in flight", () => {
    hud.setResources({ r1: 1_000 });
    hud.expectBank("r1", 1);
    hud.setResources({ r1: 700 });
    expect(floats().map((one) => one.textContent)).toEqual(["−300"]);
  });

  it("puts landed balls back at once, and lets go of everything on unbind", () => {
    hud.setResources({ r1: 1_000 });
    hud.expectBank("r1", 1);
    hud.deliver("r1", 500);
    vi.advanceTimersByTime(600);
    expect(button("r1").textContent).toBe("1,500");
    // Refused: the pool never moved, and the readout goes straight back to it.
    hud.hold("r1", 500);
    expect(button("r1").textContent).toBe("1,000");

    hud.deliver("r1", 300);
    hud.bindYard(null);
    expect(button("r1").textContent).toBe("1,000");
  });

  it("climbs without a float when asked, as outpost income ticks do (#207)", () => {
    hud.setResources({ r1: 1_000 });
    hud.setResources({ r1: 1_010 }, undefined, { float: false });
    expect(button("r1").textContent).toBe("1,010");
    expect(floats()).toHaveLength(0);
  });

  it("replaces a readout's float rather than stacking them, and takes them away with the bar", () => {
    hud.setResources({ r1: 1_000, r2: 10 });
    hud.setResources({ r1: 900, r2: 20 });
    hud.setResources({ r1: 800 });
    expect(floats().map((one) => one.textContent)).toEqual(["+10", "−100"]);
    hud.destroy();
    expect(floats()).toHaveLength(0);
  });

  it("opens the exact amount on a tap, follows changes, and closes on a second tap or Escape", () => {
    hud.setResources({ r1: 11_163_050_000 });
    button("r1").click();
    expect(spokenText(bubble()!)).toBe("Twigs 11,163,050,000");
    expect(button("r1").getAttribute("aria-expanded")).toBe("true");

    hud.setResources({ r1: 11_158_040_000 });
    expect(spokenText(bubble()!)).toBe("Twigs 11,158,040,000");

    button("r1").click();
    expect(bubble()).toBeNull();
    expect(button("r1").hasAttribute("aria-expanded")).toBe(false);

    button("r1").click();
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    expect(bubble()).toBeNull();
  });

  it("moves the bubble to another readout, and closes it on its own after a while", () => {
    hud.setResources({ r1: 1, r2: 2 });
    button("r1").click();
    button("r2").click();
    expect(document.querySelectorAll(".hud__exact")).toHaveLength(1);
    expect(spokenText(bubble()!)).toBe("Pebbles 2");
    vi.advanceTimersByTime(6_000);
    expect(bubble()).toBeNull();
  });

  /**
   * jsdom lays nothing out, so the list reports the widths a browser would:
   * the brand gives the list 100 px when it goes, and short amounts need
   * less room than full ones.
   */
  const lay = (widths: { room: number; full: number; compact: number }): void => {
    const list = hud.element.querySelector<HTMLElement>(".hud__resources")!;
    const fit = (): string | undefined => hud.element.dataset["fit"];
    Object.defineProperty(list, "clientWidth", {
      configurable: true,
      get: () => widths.room + (fit() === "full" ? 0 : 100),
    });
    Object.defineProperty(list, "scrollWidth", {
      configurable: true,
      get: () => (fit() === "compact" ? widths.compact : widths.full),
    });
  };

  it("drops the brand, then the caps, keeping the top bar's spelling, rather than overflow (#134)", () => {
    lay({ room: 600, full: 550, compact: 300 });
    hud.setResources({ r1: 15_000_000, r2: 87_450 }, 5);
    expect(hud.fitLevel).toBe("full");
    expect(button("r1").textContent).toBe("15.0M");
    expect(button("r2").textContent).toBe("87,450");

    lay({ room: 500, full: 550, compact: 300 });
    window.dispatchEvent(new Event("resize"));
    expect(hud.fitLevel).toBe("no-brand");
    expect(hud.element.dataset["fit"]).toBe("no-brand");
    expect(button("r2").textContent).toBe("87,450");

    lay({ room: 300, full: 550, compact: 300 });
    window.dispatchEvent(new Event("resize"));
    expect(hud.fitLevel).toBe("compact");
    expect(button("r1").textContent).toBe("15.0M");
    expect(button("r2").textContent).toBe("87,450");
    // The name and the tap bubble keep the exact figure.
    expect(button("r2").title).toBe("Pebbles: 87,450");
    button("r2").click();
    expect(spokenText(bubble()!)).toBe("Pebbles 87,450");

    lay({ room: 900, full: 550, compact: 300 });
    hud.setResources({ r1: 15_000_001, r2: 87_451 });
    expect(hud.fitLevel).toBe("full");
    expect(button("r2").textContent).toBe("87,451");
  });

  it("closes the bubble on a press elsewhere", () => {
    hud.setResources({ r1: 1 });
    button("r1").click();
    document.body.dispatchEvent(new Event("pointerdown", { bubbles: true }));
    expect(bubble()).toBeNull();
  });
});

describe("the HUD's Account control (#173)", () => {
  it("opens a menu with the player's name instead of leaving for the sign-in screen", () => {
    const onSceneSelect = vi.fn();
    const onSignOut = vi.fn();
    const hud = new Hud({
      scenes: [{ id: "yard", label: "Yard" }],
      onSceneSelect,
      onSignOut,
      accountName: "Agent Tester",
    }).mount(document.body);
    const account = hud.element.querySelector<HTMLButtonElement>(".account-menu__button")!;
    expect(account.textContent).toBe("Account");
    expect(hud.element.querySelectorAll(".hud__scene-button").length).toBe(1);
    account.click();
    expect(onSceneSelect).not.toHaveBeenCalled();
    expect(onSignOut).not.toHaveBeenCalled();
    expect(hud.element.querySelector(".account-menu__name")?.textContent).toBe("Agent Tester");
    hud.element.querySelector<HTMLButtonElement>(".account-menu__item")!.click();
    expect(onSignOut).toHaveBeenCalledOnce();
    hud.destroy();
  });

  it("opens the achievements screen from the menu, docked beside the HUD (#204)", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        new Response(
          JSON.stringify({
            error: 0,
            completed: [],
            report: { achievements: [], earned: 0, total: 16, shinyEarned: 0, fresh: [] },
          }),
        ),
      ),
    );
    const layer = document.createElement("div");
    document.body.append(layer);
    const onAchievementsOpen = vi.fn();
    const hud = new Hud({
      scenes: [],
      onSceneSelect: () => {},
      onSignOut: () => {},
      onAchievementsOpen,
    }).mount(layer);
    expect(hud.achievements?.isOpen).toBe(false);
    hud.element.querySelector<HTMLButtonElement>(".account-menu__button")!.click();
    hud.element.querySelector<HTMLButtonElement>(".account-menu__achievements")!.click();
    await vi.waitFor(() => expect(layer.querySelector(".ach-summary")?.getAttribute("aria-label")).toBe("0 of 16 earned · 0 Shiny earned"));
    expect(onAchievementsOpen).toHaveBeenCalledOnce();
    expect(hud.achievements?.isOpen).toBe(true);
    hud.destroy();
    expect(layer.querySelector(".ach-screen")).toBeNull();
    vi.unstubAllGlobals();
    layer.remove();
  });

  it("has no achievements screen without the Account menu", () => {
    const hud = new Hud({ scenes: [], onSceneSelect: () => {} });
    expect(hud.achievements).toBeNull();
    hud.destroy();
  });
});

describe("the yard's corner layout (#171)", () => {
  afterEach(() => document.body.replaceChildren());

  it("drops the brand and the screen tabs and keeps the readouts and Workers in one bar", () => {
    const hud = new Hud({
      scenes: [],
      layout: "corner",
      onSceneSelect: () => {},
      onSignOut: () => {},
      accountName: "agenttester",
    }).mount(document.body);
    expect(hud.element.classList.contains("hud--corner")).toBe(true);
    expect(hud.element.querySelector(".hud__brand")).toBeNull();
    expect(hud.element.querySelector(".hud__scenes")).toBeNull();
    const bar = hud.element.querySelector(".hud__bar")!;
    expect(bar.querySelector(".hud__resources")).not.toBeNull();
    expect(bar.querySelector(".hud__workers")).not.toBeNull();
    // The Account menu is the pill with the name, not the word "Account".
    const account = hud.element.querySelector<HTMLButtonElement>(".account-menu__button--pill")!;
    expect(account.textContent).toContain("agenttester");
    expect(account.getAttribute("aria-label")).toBe("Your account: agenttester");
    hud.destroy();
  });

  it("shows the bound yard's player level under the name, and drops it when unbound (#192)", () => {
    const hud = new Hud({
      scenes: [],
      layout: "corner",
      onSceneSelect: () => {},
      onSignOut: () => {},
      accountName: "agenttester",
    }).mount(document.body);
    const line = hud.element.querySelector<HTMLElement>(".account-menu__pill-level")!;
    expect(line.hidden).toBe(true);
    const store = {
      caps: null,
      workers: { total: 5, busy: 0 },
      playerLevel: 42,
      // The level the top bar shows for the bound yard (beta 10): the player's on the main yard.
      yardLevel: 42,
      jobs: () => [],
      save: {},
      yard: { kind: "main" },
      now: () => 0,
      isRunning: () => false,
      subscribe: () => () => undefined,
    };
    hud.bindYard({ store: store as unknown as YardStore, scene: { selectBuilding: () => {} }, notices: new Notices() });
    expect(line.hidden).toBe(false);
    expect(line.textContent).toBe("Level 42");
    hud.bindYard(null);
    expect(line.hidden).toBe(true);

    // The Inferno yard: its own level, plain, with the main one never shown there.
    const button = hud.element.querySelector<HTMLElement>(".account-menu__pill, button[aria-label^='Your account']");
    hud.bindYard({
      store: { ...store, kind: "inferno", playerLevel: 42, yardLevel: 7 } as unknown as YardStore,
      scene: { selectBuilding: () => {} },
      notices: new Notices(),
    });
    expect(line.textContent).toBe("Level 7");
    expect(button?.getAttribute("aria-label")).toContain("Inferno Level 7");
    hud.destroy();
  });

  it("draws a cap as the fill bar alone, with the figure kept for the tooltip", () => {
    const hud = new Hud({ scenes: [], layout: "corner", onSceneSelect: () => {} }).mount(document.body);
    const store = {
      caps: { r1: 20, r2: 20, r3: 20, r4: 20 },
      workers: { total: 5, busy: 0 },
      jobs: () => [],
      save: {},
      yard: { kind: "main" },
      now: () => 0,
      isRunning: () => false,
      subscribe: () => () => undefined,
    };
    hud.setResources({ r1: 10 });
    hud.bindYard({ store: store as unknown as YardStore, scene: { selectBuilding: () => {} }, notices: new Notices() });
    const r1 = hud.element.querySelector<HTMLButtonElement>('.hud__resource-button[data-resource="r1"]')!;
    expect(r1.textContent).toBe("10");
    expect(r1.title).toBe("Twigs: 10 of 20");
    expect(r1.querySelector<HTMLElement>(".hud__cap-bar")!.hidden).toBe(false);
    const workers = hud.element.querySelector<HTMLButtonElement>(".hud__workers-button")!;
    expect(workers.textContent).toBe("Workers5/5");
    expect(workers.querySelector<HTMLElement>(".hud__workers-name")!.hidden).toBe(true);
    hud.destroy();
  });

  it("shows a full silo as 15M/15M with the painted full mark, the exact figures kept for hover", () => {
    const hud = new Hud({ scenes: [], layout: "corner", onSceneSelect: () => {} }).mount(document.body);
    const store = {
      caps: { r1: 15_000_000, r2: 23_050_000, r3: 20, r4: 20 },
      workers: { total: 3, busy: 3 },
      jobs: () => [],
      save: {},
      yard: { kind: "main" },
      now: () => 0,
      isRunning: () => false,
      subscribe: () => () => undefined,
    };
    hud.setResources({ r1: 15_000_000, r2: 23_050_000, r3: 10 });
    hud.bindYard({ store: store as unknown as YardStore, scene: { selectBuilding: () => {} }, notices: new Notices() });
    const button = (key: string): HTMLButtonElement =>
      hud.element.querySelector<HTMLButtonElement>(`.hud__resource-button[data-resource="${key}"]`)!;
    const mark = (key: string): HTMLElement => button(key).querySelector<HTMLElement>(".hud__full-mark")!;
    expect(button("r1").textContent).toBe("15M/15M");
    // Rounded down, as every bar amount is: 23,050,000 never reads 23.1M.
    expect(button("r2").textContent).toBe("23M/23M");
    expect(mark("r1").hidden).toBe(false);
    expect(mark("r1").dataset["icon"]).toBe("storagefull");
    expect(button("r1").title).toBe(`Twigs: 15,000,000 of 15,000,000\n${FULL_NOTE}`);
    // Not full: the amount alone, no mark.
    expect(button("r3").textContent).toBe("10");
    expect(mark("r3").hidden).toBe(true);
    // All three workers busy: "0/3", no clock (the number says it).
    const workers = hud.element.querySelector<HTMLButtonElement>(".hud__workers-button")!;
    expect(workers.textContent).toBe("Workers0/3");
    expect(workers.querySelector(".hud__workers-clock")).toBeNull();
    expect(workers.getAttribute("aria-label")).toBe(
      "Workers: none of 3 free. Click to go to the job that finishes soonest.",
    );
    hud.destroy();
  });

  it("shows the Inferno's four, its purse and its cap on the Inferno yard (WP 1.19)", () => {
    const hud = new Hud({ scenes: [], layout: "corner", onSceneSelect: () => {} }).mount(document.body);
    const store = {
      kind: "inferno",
      caps: { r1: 1_600, r2: 1_600, r3: 1_600, r4: 1_600 },
      workers: { total: 1, busy: 0 },
      jobs: () => [],
      // A level 2 Coal Extractor: 1,440 Coal an hour by the Inferno table.
      save: { buildingdata: { "1": { id: 1, t: 2, l: 2, X: 0, Y: 0 } } },
      yard: { kind: "inferno" },
      now: () => 0,
      isRunning: () => false,
      subscribe: () => () => undefined,
    };
    hud.setResources({ r1: 1_600, r2: 1_200 });
    setResourceRealm("inferno");
    hud.bindYard({ store: store as unknown as YardStore, scene: { selectBuilding: () => {} }, notices: new Notices() });
    const r1 = hud.element.querySelector<HTMLButtonElement>('.hud__resource-button[data-resource="r1"]')!;
    const r2 = hud.element.querySelector<HTMLButtonElement>('.hud__resource-button[data-resource="r2"]')!;
    // Full, it names the Inferno's storage, the Resource Pod.
    expect(r1.title).toBe(`Bone: 1,600 of 1,600\nMaking 0 an hour.\n${INFERNO_FULL_NOTE}`);
    expect(r2.title).toBe("Coal: 1,200 of 1,600\nMaking 1,440 an hour.");
    // Spoken, each sentence ends once (no "an hour.." before the full note).
    expect(r1.getAttribute("aria-label")).toBe(`Bone: 1,600 of 1,600. Making 0 an hour. ${INFERNO_FULL_NOTE}`);
    expect(r1.querySelector<HTMLElement>(".res-icon")!.dataset["realm"]).toBe("inferno");
    // The income line of the Inferno's own harvesters (Flash's bubble gave the Inferno's rate).
    const rate = r2.querySelector<HTMLElement>(".hud__rate")!;
    expect(rate.hidden).toBe(false);
    expect(rate.textContent).toBe("+1,440/h");
    // Back on the surface the same readouts are Twigs and Pebbles again.
    setResourceRealm("surface");
    hud.bindYard(null);
    expect(r2.title).toBe("Pebbles: 1,200");
    expect(r2.querySelector<HTMLElement>(".res-icon")!.dataset["realm"]).toBe("surface");
    hud.destroy();
  });

  it("draws the Inferno's four with no yard bound when built in the Inferno realm (a look at a player's Inferno yard, WP 3.4)", () => {
    setResourceRealm("inferno");
    const hud = new Hud({ scenes: [], layout: "corner", onSceneSelect: () => {} }).mount(document.body);
    hud.setResources({ r1: 1_600, r2: 1_600, r3: 0, r4: 0 });
    const r1 = hud.element.querySelector<HTMLButtonElement>('.hud__resource-button[data-resource="r1"]')!;
    const r4 = hud.element.querySelector<HTMLButtonElement>('.hud__resource-button[data-resource="r4"]')!;
    expect(r1.title).toBe("Bone: 1,600");
    expect(r4.title).toBe("Magma: 0");
    expect(r1.querySelector<HTMLElement>(".res-icon")!.dataset["realm"]).toBe("inferno");
    setResourceRealm("surface");
    hud.destroy();
  });

  it("uses the top bar's short amounts on a phone, where the readouts share a row of four", () => {
    const matchMedia = vi.fn((query: string) => ({ matches: query === "(max-width: 620px)" }));
    vi.stubGlobal("matchMedia", matchMedia);
    const hud = new Hud({ scenes: [], layout: "corner", onSceneSelect: () => {} }).mount(document.body);
    hud.setResources({ r1: 15_000_000, r2: 87_450, r3: 100_099, r4: 999_999 });
    expect(hud.fitLevel).toBe("compact");
    const text = (key: string): string | null =>
      hud.element.querySelector(`.hud__resource-button[data-resource="${key}"]`)!.textContent;
    expect(text("r1")).toBe("15.0M");
    // Under 100,000 in full, as on a desktop (owner, 15 Nov 2026), and never rounded up.
    expect(text("r2")).toBe("87,450");
    expect(text("r3")).toBe("100.0K");
    expect(text("r4")).toBe("999.9K");
    hud.destroy();
    vi.unstubAllGlobals();
  });

  it("uses the short amounts on an upright iPad, where the readouts take two rows and cannot be measured", () => {
    vi.stubGlobal("matchMedia", vi.fn((query: string) => ({ matches: query === TABLET_ROWS_QUERY })));
    const hud = new Hud({ scenes: [], layout: "corner", onSceneSelect: () => {} }).mount(document.body);
    hud.setResources({ r1: 15_000_000, r2: 87_450, r3: 100_099, r4: 999_999 });
    expect(hud.fitLevel).toBe("compact");
    hud.destroy();
    vi.unstubAllGlobals();
  });

  it("drops the account name only while the readouts overflow at the shortest level (phone on its side)", () => {
    vi.stubGlobal("matchMedia", vi.fn(() => ({ matches: false })));
    const hud = new Hud({ scenes: [], layout: "corner", onSceneSelect: () => {} }).mount(document.body);
    const list = hud.element.querySelector<HTMLElement>(".hud__resources")!;
    let need = 600;
    Object.defineProperty(list, "clientWidth", { configurable: true, get: () => 500 });
    Object.defineProperty(list, "scrollWidth", { configurable: true, get: () => need });
    hud.setResources({ r1: 15_000_000, r2: 87_450, r3: 100_099, r4: 999_999 });
    expect(hud.fitLevel).toBe("compact");
    expect(hud.element.classList.contains(NAMELESS_CLASS)).toBe(true);

    need = 480;
    window.dispatchEvent(new Event("resize"));
    expect(hud.fitLevel).toBe("full");
    expect(hud.element.classList.contains(NAMELESS_CLASS)).toBe(false);
    hud.destroy();
    vi.unstubAllGlobals();
  });

  it("measures the bar as before on a desktop or a 1024 wide iPad", () => {
    vi.stubGlobal("matchMedia", vi.fn(() => ({ matches: false })));
    const hud = new Hud({ scenes: [], layout: "corner", onSceneSelect: () => {} }).mount(document.body);
    hud.setResources({ r1: 15_000_000, r2: 87_450, r3: 100_099, r4: 999_999 });
    // jsdom lays nothing out, so the fullest level "fits".
    expect(hud.fitLevel).toBe("full");
    hud.destroy();
    vi.unstubAllGlobals();
  });

  it("keeps a full silo to the short amount and the full mark on a phone, where 23.1M/23.1M would not fit", () => {
    vi.stubGlobal("matchMedia", vi.fn((query: string) => ({ matches: query === "(max-width: 620px)" })));
    const hud = new Hud({ scenes: [], layout: "corner", onSceneSelect: () => {} }).mount(document.body);
    const store = {
      caps: { r1: 23_050_000, r2: 20, r3: 20, r4: 20 },
      workers: { total: 3, busy: 0 },
      jobs: () => [],
      save: {},
      yard: { kind: "main" },
      now: () => 0,
      isRunning: () => false,
      subscribe: () => () => undefined,
    };
    hud.setResources({ r1: 23_050_000, r2: 10 });
    hud.bindYard({ store: store as unknown as YardStore, scene: { selectBuilding: () => {} }, notices: new Notices() });
    const r1 = hud.element.querySelector<HTMLButtonElement>('.hud__resource-button[data-resource="r1"]')!;
    expect(r1.textContent).toBe("23.0M");
    expect(r1.querySelector<HTMLElement>(".hud__full-mark")!.hidden).toBe(false);
    expect(r1.title).toBe(`Twigs: 23,050,000 of 23,050,000\n${FULL_NOTE}`);
    hud.destroy();
    vi.unstubAllGlobals();
  });
});

describe("the HUD's spellings", () => {
  it("signs a change with a real minus", () => {
    expect(formatDelta(-5_000_000)).toBe("−5.0M");
    expect(formatDelta(12)).toBe("+12");
    expect(formatDelta(1_500)).toBe("+1.5K");
  });

  it("writes the exact amount with thousands separators, whole units only", () => {
    expect(exactLabel("r1", 11_158_040_000.7)).toBe("Twigs: 11,158,040,000");
    expect(exactLabel("r4", undefined)).toBe("Goo: not known yet");
  });
});

/**
 * The own yard (#100): caps and fill bars, the Workers control and the job
 * notices, from a store stand-in that holds just what the HUD reads.
 */
describe("the HUD on the player's own yard", () => {
  interface FakeStore {
    caps: ResourceCaps | null;
    workers: { total: number; busy: number };
    jobList: YardJob[];
    listeners: Set<YardListener>;
    emit(change: Partial<YardChange>): void;
  }

  let hud: Hud;
  let notices: Notices;
  let store: FakeStore;
  let binding: YardUiBinding;
  let selectBuilding: ReturnType<typeof vi.fn<(id: number) => void>>;

  const job = (key: string, buildingId: number, endsAt: number): YardJob => ({
    kind: "upgrade",
    key,
    id: buildingId,
    buildingId,
    endsAt,
    holdsWorker: true,
  });

  beforeEach(() => {
    vi.useFakeTimers();
    document.body.replaceChildren();
    hud = new Hud({ scenes: [{ id: "yard", label: "Yard" }], onSceneSelect: () => {} }).mount(document.body);
    notices = new Notices().mount(document.body);
    selectBuilding = vi.fn<(id: number) => void>();
    const listeners = new Set<YardListener>();
    store = {
      caps: { r1: 23_050_000, r2: 23_050_000, r3: 23_050_000, r4: 23_050_000 },
      workers: { total: 5, busy: 2 },
      jobList: [job("upgrade:7", 7, 500), job("upgrade:3", 3, 900)],
      listeners,
      emit: (change) => {
        for (const listener of [...listeners]) {
          listener({ reason: "refresh", completed: [], predicted: [], ...change });
        }
      },
    };
    const fake = {
      get caps() {
        return store.caps;
      },
      get workers() {
        return store.workers;
      },
      jobs: () => store.jobList,
      // Collect all reads these; an empty yard keeps it hidden (`CollectAll.test.ts`).
      yard: { kind: "main" },
      save: {},
      now: () => 0,
      isRunning: () => false,
      subscribe: (listener: YardListener) => {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
    };
    binding = { store: fake as unknown as YardStore, scene: { selectBuilding }, notices };
  });

  afterEach(() => {
    hud.destroy();
    notices.destroy();
    vi.useRealTimers();
  });

  const button = (key: string): HTMLButtonElement =>
    hud.element.querySelector<HTMLButtonElement>(`.hud__resource-button[data-resource="${key}"]`)!;
  const bar = (key: string): HTMLElement => button(key).querySelector<HTMLElement>(".hud__cap-bar")!;
  const fill = (key: string): HTMLElement => button(key).querySelector<HTMLElement>(".hud__cap-fill")!;
  const workers = (): HTMLButtonElement => hud.element.querySelector<HTMLButtonElement>(".hud__workers-button")!;

  it("shows no caps and no workers without a binding, as on the map or a foreign yard", () => {
    hud.setResources({ r1: 15_000_000 });
    expect(button("r1").textContent).toBe("15.0M");
    expect(bar("r1").hidden).toBe(true);
    expect(hud.element.querySelector<HTMLElement>(".hud__workers")!.hidden).toBe(true);
  });

  it("opens the Shop from the Shiny counter where the scene has one (§8.2)", () => {
    const openShop = vi.fn();
    hud.setResources({ r1: 15_000_000 }, 1_234);
    hud.bindYard({ ...binding, scene: { selectBuilding, openShop } });

    expect(button("shiny").getAttribute("aria-label")).toBe("Shiny: 1,234. Open the Shop");
    button("shiny").click();
    expect(openShop).toHaveBeenCalledOnce();
    expect(document.querySelector(".hud__exact")).toBeNull();

    // Without a Shop (an older binding, the map) the tap shows the exact amount again.
    hud.bindYard(binding);
    expect(button("shiny").getAttribute("aria-label")).toBe("Shiny: 1,234");
    button("shiny").click();
    expect(document.querySelector(".hud__exact")).not.toBeNull();
  });

  it("shows the event coin balance right after Shiny once known; a tap opens Decorations", () => {
    forgetCoinBalance();
    const item = hud.element.querySelector<HTMLElement>(".hud__resource--coins")!;
    // Hidden until the server has sent a balance.
    expect(item.hidden).toBe(true);
    const items = [...hud.element.querySelectorAll<HTMLElement>(".hud__resources > .hud__resource")];
    expect(items.indexOf(item)).toBe(items.findIndex((one) => one.classList.contains("hud__resource--shiny")) + 1);

    noteCoins(1_250);
    expect(item.hidden).toBe(false);
    const coins = item.querySelector<HTMLButtonElement>(".hud__coins-button")!;
    expect(coins.textContent).toBe("1,250");
    expect(coins.querySelector("[data-icon='eventcoin']")).not.toBeNull();
    expect(coins.querySelector(".hud__resource-value")?.textContent).toBe("1,250");
    expect(coins.getAttribute("aria-label")).toBe("1,250 Glimmers. Earned in big events, spent on decorations.");

    // A buy lowers it at once.
    noteCoins(950);
    expect(coins.textContent).toBe("950");

    const openDecorations = vi.fn();
    hud.bindYard({ ...binding, scene: { selectBuilding, openDecorations } });
    coins.click();
    expect(openDecorations).toHaveBeenCalledOnce();
    forgetCoinBalance();
  });

  it("leaves Glimmers off with coins: false, the map's bar (owner, 15 Nov 2026)", () => {
    forgetCoinBalance();
    const map = new Hud({ scenes: [{ id: "map", label: "Map" }], onSceneSelect: () => {}, coins: false }).mount(
      document.body,
    );
    noteCoins(1_250);
    expect(map.element.querySelector<HTMLElement>(".hud__resource--coins")!.hidden).toBe(true);
    // The other bar still shows them.
    expect(hud.element.querySelector<HTMLElement>(".hud__resource--coins")!.hidden).toBe(false);
    map.destroy();
    forgetCoinBalance();
  });

  it("shows amount / cap with a fill bar once bound, and takes them away on unbind", () => {
    hud.setResources({ r1: 15_000_000, r2: 23_050_000, r3: 0, r4: 30_000_000 }, 7);
    hud.bindYard(binding);
    expect(button("r1").textContent).toBe("15.0M / 23.0M");
    expect(bar("r1").hidden).toBe(false);
    expect(fill("r1").style.width).toBe("65.08%");
    expect(button("r1").classList.contains("hud__resource-button--full")).toBe(false);
    expect(button("r1").title).toBe("Twigs: 15,000,000 of 23,050,000");
    // Shiny has no silo.
    expect(button("shiny").textContent).toBe("7");
    expect(button("shiny").querySelector<HTMLElement>(".hud__cap-bar")!.hidden).toBe(true);

    hud.bindYard(null);
    expect(button("r1").textContent).toBe("15.0M");
    expect(bar("r1").hidden).toBe(true);
    expect(button("r1").title).toBe("Twigs: 15,000,000");
  });

  it("turns the bar amber at the cap and says new income is lost", () => {
    hud.setResources({ r1: 23_050_000, r4: 30_000_000 });
    hud.bindYard(binding);
    for (const key of ["r1", "r4"]) {
      expect(button(key).classList.contains("hud__resource-button--full")).toBe(true);
      expect(fill(key).style.width).toBe("100%");
    }
    expect(button("r1").title).toBe(`Twigs: 23,050,000 of 23,050,000\n${FULL_NOTE}`);
    expect(button("r1").getAttribute("aria-label")).toBe(`Twigs: 23,050,000 of 23,050,000. ${FULL_NOTE}`);
    button("r1").click();
    const bubble = document.querySelector<HTMLElement>(".hud__exact")!;
    expect(spokenText(bubble)).toBe(`Twigs 23,050,000 / 23,050,000${FULL_NOTE}`);

    // Spending a little takes it off the cap.
    hud.setResources({ r1: 23_049_999 });
    expect(button("r1").classList.contains("hud__resource-button--full")).toBe(false);
  });

  it("waits for the caps the first state answer brings", () => {
    store.caps = null;
    hud.setResources({ r1: 100 });
    hud.bindYard(binding);
    expect(button("r1").textContent).toBe("100");
    store.caps = { r1: 1_000, r2: 1_000, r3: 1_000, r4: 1_000 };
    store.emit({ reason: "refresh" });
    expect(button("r1").textContent).toBe("100 / 1,000");
  });

  it("drops the cap text before the amounts when room runs short, keeping the bars", () => {
    hud.setResources({ r1: 15_000_000 });
    hud.bindYard(binding);
    const list = hud.element.querySelector<HTMLElement>(".hud__resources")!;
    Object.defineProperty(list, "clientWidth", { configurable: true, get: () => 400 });
    Object.defineProperty(list, "scrollWidth", {
      configurable: true,
      get: () => (button("r1").textContent!.includes("/") ? 700 : 350),
    });
    window.dispatchEvent(new Event("resize"));
    expect(hud.fitLevel).toBe("no-caps");
    expect(button("r1").textContent).toBe("15.0M");
    expect(bar("r1").hidden).toBe(false);
    expect(button("r1").title).toBe("Twigs: 15,000,000 of 23,050,000");
    expect(hud.element.querySelector<HTMLElement>(".hud__workers-name")!.hidden).toBe(true);
  });

  it("shows workers free / total and goes to the job that ends soonest", () => {
    hud.bindYard(binding);
    expect(hud.element.querySelector<HTMLElement>(".hud__workers")!.hidden).toBe(false);
    expect(workers().textContent).toBe("Workers3/5");
    expect(workers().title).toBe(workersText(3, 5).label);
    expect(workers().getAttribute("aria-disabled")).toBe("false");
    workers().click();
    expect(selectBuilding).toHaveBeenCalledWith(7);

    store.workers = { total: 5, busy: 0 };
    store.jobList = [];
    store.emit({ reason: "predicted" });
    expect(workers().textContent).toBe("Workers5/5");
    expect(workers().getAttribute("aria-disabled")).toBe("true");
    workers().click();
    expect(selectBuilding).toHaveBeenCalledTimes(1);
  });

  it("raises no toast for what finished, live or while away: the bell lists it (#257)", () => {
    hud.bindYard(binding);
    store.emit({
      reason: "refresh",
      completed: [{ kind: "upgrade", id: 7, t: 20, at: 1, detail: { from: 4, level: 5, points: 1 } }],
    });
    store.emit({
      reason: "away",
      completed: [{ kind: "storeItem", id: "BST", t: null, at: 2, detail: {} }],
    });
    expect(notices.element.querySelectorAll(".notice")).toHaveLength(0);
  });

  it("stops listening when unbound or destroyed", () => {
    hud.bindYard(binding);
    expect(store.listeners.size).toBe(1);
    hud.bindYard(binding);
    expect(store.listeners.size).toBe(1);
    hud.destroy();
    expect(store.listeners.size).toBe(0);
  });
});

describe("capState", () => {
  it("is nothing without a cap or an amount", () => {
    expect(capState(undefined, 100)).toBeNull();
    expect(capState(50, undefined)).toBeNull();
    expect(capState(50, 0)).toBeNull();
  });

  it("fills in proportion, and is full at the cap as well as over it", () => {
    expect(capState(25, 100)).toEqual({ fraction: 0.25, full: false });
    expect(capState(99.9, 100)).toEqual({ fraction: 0.99, full: false });
    expect(capState(100, 100)).toEqual({ fraction: 1, full: true });
    expect(capState(150, 100)).toEqual({ fraction: 1, full: true });
  });
});

describe("fullText", () => {
  it("spells both figures short, without a whole .0", () => {
    expect(fullText(15_000_000, 15_000_000)).toBe("15M/15M");
    // Rounded down like every bar amount: a store never reads fuller than it is.
    expect(fullText(23_050_000, 23_050_000)).toBe("23M/23M");
    expect(fullText(1_600, 1_600)).toBe("1.6K/1.6K");
    expect(fullText(999_999, 999_999)).toBe("999.9K/999.9K");
    expect(fullText(500, 500)).toBe("500/500");
    expect(fullText(2_000_000_000, 2_000_000_000)).toBe("2B/2B");
  });
});

describe("workersText", () => {
  it("counts free of total and says what a click does", () => {
    expect(workersText(2, 5)).toEqual({
      value: "2/5",
      label: "Workers: 2 of 5 free. Click to go to the job that finishes soonest.",
    });
    expect(workersText(0, 1).label).toBe("Workers: none of 1 free. Click to go to the job that finishes soonest.");
    expect(workersText(5, 5).label).toBe("Workers: all 5 free.");
  });
});

/** The income an hour under each readout (#280), on the main yard only. */
describe("the HUD's income an hour", () => {
  const save = {
    // Two level 1 Twig Snappers (720 twigs an hour each) and outposts sending 5 putty a tick.
    buildingdata: {
      "1": { X: 0, Y: 0, id: 1, t: 1, l: 1 },
      "2": { X: 0, Y: 0, id: 2, t: 1, l: 1 },
    },
    buildingresources: { t: 1_000, b77: { r1: 0, r2: 0, r3: 5, r4: 0 } },
  };
  const bindTo = (hud: Hud, kind: "main" | "outpost"): void => {
    const store = {
      kind,
      caps: { r1: 20_000, r2: 20_000, r3: 20_000, r4: 20_000 },
      workers: { total: 5, busy: 0 },
      jobs: () => [],
      save,
      yard: { kind },
      now: () => 1_000,
      isRunning: () => false,
      subscribe: () => () => undefined,
    };
    hud.bindYard({ store: store as unknown as YardStore, scene: { selectBuilding: () => {} }, notices: new Notices() });
  };
  const rate = (hud: Hud, key: string): HTMLElement =>
    hud.element.querySelector<HTMLElement>(`.hud__resource-button[data-resource="${key}"] .hud__rate`)!;

  afterEach(() => {
    document.body.replaceChildren();
    vi.unstubAllGlobals();
  });

  it("shows each resource's rate under it on the main yard, outposts included, and says it", () => {
    const hud = new Hud({ scenes: [], layout: "corner", onSceneSelect: () => {} }).mount(document.body);
    hud.setResources({ r1: 100, r2: 0, r3: 0, r4: 0 });
    expect(rate(hud, "r1").hidden).toBe(true);
    bindTo(hud, "main");
    expect(rate(hud, "r1").hidden).toBe(false);
    expect(rate(hud, "r1").textContent).toBe("+1,440/h");
    expect(rate(hud, "r2").textContent).toBe("+0/h");
    expect(rate(hud, "r3").textContent).toBe("+1,800/h");
    expect(hud.element.querySelector(".hud__resource--shiny .hud__rate")!.hasAttribute("hidden")).toBe(true);
    const r1 = hud.element.querySelector<HTMLButtonElement>('.hud__resource-button[data-resource="r1"]')!;
    expect(r1.title).toBe("Twigs: 100 of 20,000\nMaking 1,440 an hour.");
    r1.click();
    expect(document.querySelector(".hud__exact-rate")!.textContent).toBe("Making 1,440 an hour.");
    hud.bindYard(null);
    expect(rate(hud, "r1").hidden).toBe(true);
    hud.destroy();
  });

  it("dims a full silo's rate and marks the pile full, since that income is lost", () => {
    const hud = new Hud({ scenes: [], layout: "corner", onSceneSelect: () => {} }).mount(document.body);
    hud.setResources({ r1: 20_000, r2: 0, r3: 0, r4: 0 });
    bindTo(hud, "main");
    expect(rate(hud, "r1").classList.contains("hud__rate--full")).toBe(true);
    expect(rate(hud, "r1").textContent).toBe("+1,440/h");
    const mark = (key: string): HTMLElement => rate(hud, key).parentElement!.querySelector<HTMLElement>(".hud__full-mark")!;
    expect(mark("r1").hidden).toBe(false);
    expect(mark("r1").dataset["icon"]).toBe("storagefull");
    expect(mark("r3").hidden).toBe(true);
    expect(rate(hud, "r3").classList.contains("hud__rate--full")).toBe(false);
    // Spending takes it off the cap.
    hud.setResources({ r1: 19_000 });
    expect(rate(hud, "r1").classList.contains("hud__rate--full")).toBe(false);
    expect(rate(hud, "r1").textContent).toBe("+1,440/h");
    hud.destroy();
  });

  it("shows no rate in an outpost, whose save is not the main yard's", () => {
    const hud = new Hud({ scenes: [], layout: "corner", onSceneSelect: () => {} }).mount(document.body);
    hud.setResources({ r1: 100 });
    bindTo(hud, "outpost");
    expect(rate(hud, "r1").hidden).toBe(true);
    hud.destroy();
  });

  it("keeps the top bar's rule on a phone: in full under 100,000", () => {
    vi.stubGlobal("matchMedia", (query: string) => ({ matches: query === "(max-width: 620px)" }));
    const hud = new Hud({ scenes: [], layout: "corner", onSceneSelect: () => {} }).mount(document.body);
    hud.setResources({ r1: 100 });
    bindTo(hud, "main");
    expect(rate(hud, "r1").textContent).toBe("+1,440/h");
    hud.destroy();
  });

  it("spells a rate as the amount above it: in full under 100,000, short and rounded down past it", () => {
    expect(formatRate(12_400)).toBe("+12,400/h");
    expect(formatRate(475_920)).toBe("+475.9K/h");
    expect(formatRate(0)).toBe("+0/h");
  });
});

describe("the Shiny counter under Shiny Lock (bug report #10)", () => {
  let hud: Hud;

  const shinyButton = () => document.querySelector<HTMLButtonElement>('[data-resource="shiny"]')!;
  const lock = () => shinyButton().querySelector(".hud__lock-mark")!;
  const value = () => shinyButton().querySelector<HTMLElement>(".hud__resource-value")!;

  beforeEach(() => {
    document.body.replaceChildren();
    resetShinyLockForTests();
    hud = new Hud({ scenes: [], onSceneSelect: () => {} }).mount(document.body);
    hud.setResources({ r1: 1, r2: 1, r3: 1, r4: 1 }, 0);
  });

  afterEach(() => {
    hud.destroy();
    resetShinyLockForTests();
  });

  it("shows the number while the lock is off", () => {
    expect(lock().hasAttribute("hidden")).toBe(true);
    expect(value().hidden).toBe(false);
    expect(value().textContent).toBe("0");
  });

  it("shows a padlock, not a 0, while the lock is on, and says why on hover and tap", () => {
    noteShinyLock(true);
    expect(lock().hasAttribute("hidden")).toBe(false);
    expect(value().hidden).toBe(true);
    expect(shinyButton().title).toBe(SHINY_LOCK_TEXT);
    expect(shinyButton().getAttribute("aria-label")).toBe(SHINY_LOCK_TEXT);

    shinyButton().click();
    expect(document.querySelector(".hud__exact")?.textContent).toBe(SHINY_LOCK_TEXT);
  });

  it("a HUD made while the lock is on starts with the padlock", () => {
    noteShinyLock(true);
    hud.destroy();
    hud = new Hud({ scenes: [], onSceneSelect: () => {} }).mount(document.body);
    expect(lock().hasAttribute("hidden")).toBe(false);
    expect(shinyButton().title).toBe(SHINY_LOCK_TEXT);
  });

  it("turned off, the number comes back and the own yard asks for the real balance", () => {
    const refresh = vi.fn(() => Promise.resolve({ ok: true }));
    const store = {
      caps: null,
      workers: { total: 1, busy: 0 },
      jobs: () => [],
      yard: { kind: "main" },
      save: {},
      now: () => 0,
      isRunning: () => false,
      subscribe: () => () => undefined,
      refresh,
    };
    const notices = new Notices().mount(document.body);
    hud.bindYard({ store: store as unknown as YardStore, scene: { selectBuilding: () => {} }, notices });
    noteShinyLock(true);
    expect(refresh).not.toHaveBeenCalled();

    noteShinyLock(false);
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(lock().hasAttribute("hidden")).toBe(true);
    expect(value().hidden).toBe(false);
    hud.setResources({ r1: 1, r2: 1, r3: 1, r4: 1 }, 1_519);
    expect(value().textContent).toBe("1,519");
    // The balance arriving is not a gain: nothing floats.
    expect(document.querySelector(".hud__delta")).toBeNull();
    hud.bindYard(null);
    notices.destroy();
  });
});
