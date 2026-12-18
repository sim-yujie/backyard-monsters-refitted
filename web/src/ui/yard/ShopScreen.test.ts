// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import type { BaseLoadResponse, ShopBuyReport, YardResponse } from "@/api/types";
import type { YardApi } from "@/api/yard";
import type { RepairActions, RepairInstantReport } from "@/api/yardRepair";
import { YardStore, type YardActionResult } from "@/game/yard/YardStore";
import type { Notices } from "@/ui/maproom/Notices";
import { spokenText } from "@/ui/resourceIcon";
import { durationText, protectionText, ShopScreen, syncChildren } from "./ShopScreen";

/**
 * The Shop screen as a player meets it (§8.2): the headed cards, the next
 * price, a running item's time left, a gate under a blocked button, the
 * tap-again purchase and its answer, the outpost list and Repair everything
 * now. The rows are `shop.test.ts`'s; this checks the drawing and the wiring.
 */

const T0 = 2_000_000;
/** The store's clock; a test moves it to count a running item down. */
let clockNow = T0;

const never = <R>() => new Promise<R>(() => undefined);

const setup = (
  extra: Partial<BaseLoadResponse> = {},
  kind: "main" | "outpost" | "inferno" = "main",
  api: Partial<YardApi> = {},
) => {
  const store = new YardStore({
    save: {
      error: 0,
      currenttime: T0,
      savetime: T0,
      resources: { r1: 0, r2: 0, r3: 0, r4: 0 },
      credits: 1_000,
      buildingdata: { "0": { id: 0, t: 14, X: 0, Y: 0, l: 3 } },
      buildinghealthdata: {},
      storedata: {},
      lockerdata: {},
      ...extra,
    } as unknown as BaseLoadResponse,
    ...(kind === "main" ? {} : { target: { baseid: "9", kind } as const }),
    api: { state: vi.fn(() => never<YardResponse<null>>()), ...api } as unknown as YardApi,
    clock: () => clockNow,
    timers: { set: () => 0, clear: () => undefined },
  });
  const repair: RepairActions = {
    one: vi.fn(),
    all: vi.fn(),
    finish: vi.fn(),
    now: vi.fn(
      (): Promise<YardActionResult<RepairInstantReport>> =>
        Promise.resolve({ ok: true, report: { repaired: [1], credits: 12 }, completed: [] }),
    ),
  };
  const onClose = vi.fn();
  const screen = new ShopScreen({
    binding: { store, scene: { selectBuilding: vi.fn() }, notices: {} as Notices },
    repair,
    onClose,
  }).mount(document.body);
  screen.open();
  const card = (item: string) => screen.element.querySelector<HTMLElement>(`.shop-card[data-item="${item}"]`);
  const button = (item: string) => card(item)!.querySelector<HTMLButtonElement>(".shop-card__buy")!;
  return { screen, store, repair, onClose, card, button, element: screen.element };
};

const settle = async () => {
  for (let i = 0; i < 4; i++) await Promise.resolve();
};

afterEach(() => {
  document.body.replaceChildren();
  clockNow = T0;
});

describe("ShopScreen", () => {
  it("lists every item under its heading with its next price", () => {
    const { element, card, button } = setup({ storedata: { BEW: { q: 1 } } });

    expect([...element.querySelectorAll(".shop-section__title")].map((one) => one.textContent)).toEqual([
      "Building",
      "Walls",
      "Storage and production",
      "Monsters",
      "Battle boosts",
      "Protection",
    ]);
    expect(
      [...element.querySelectorAll<HTMLElement>(".shop-card:not(.shop-card--later)")].map(
        (one) => one.dataset["item"],
      ),
    ).toEqual(["BEW", "BST", "BLK2", "BLK3", "BLK4", "BLK5", "BIP", "ENL", "POD", "CLOD", "HOD", "HOD2", "HOD3", "EXH", "TOD", "MOD", "MDOD", "MSOD", "PRO1", "PRO2", "PRO3"]);
    expect(card("BEW")!.querySelector(".shop-card__meta")!.textContent).toBe("1 of 4 bought");
    expect(button("BEW").getAttribute("aria-label")).toBe("Buy Extra Worker, 500 Shiny");
    expect(card("BST")!.querySelector(".shop-card__meta")!.textContent).toBe("Lasts 7 days");
    expect(spokenText(element.querySelector(".shop-screen__balance")!)).toContain("1,000");
  });

  it("shows a running item's time left and no button", () => {
    const { card, button } = setup({ storedata: { POD: { q: 1, s: T0, e: T0 + 2 * 3_600 + 5 * 60 } } });

    expect(card("POD")!.dataset["state"]).toBe("running");
    expect(card("POD")!.querySelector(".shop-card__meta")!.textContent).toBe("Running: 2h 5m left");
    expect(button("POD").hidden).toBe(true);
  });

  it("says sold out once every step is bought", () => {
    const { card, button } = setup({ storedata: { ENL: { q: 6 } } });

    expect(card("ENL")!.querySelector(".shop-card__meta")!.textContent).toBe("All 6 bought");
    expect(button("ENL").hidden).toBe(true);
  });

  it("says why a button is disabled", () => {
    const { card, button } = setup({ credits: 40 });

    expect(button("BST").disabled).toBe(true);
    expect(card("BST")!.querySelector(".shop-card__gate")!.textContent).toBe("Not enough Shiny.");
    expect(card("CLOD")!.querySelector(".shop-card__gate")!.textContent).toBe(
      "Only while a monster is unlocking.",
    );
    expect(button("HOD").disabled).toBe(false);
    expect(card("HOD")!.querySelector<HTMLElement>(".shop-card__gate")!.hidden).toBe(true);
  });

  it("says it on a tap on the greyed button, not in a line under it (window layout, rule 7)", () => {
    const { card, button } = setup({ credits: 40 });
    const gate = card("BST")!.querySelector<HTMLElement>(".shop-card__gate")!;
    // The line is for a screen reader only; the button's wrapper shows the bubble.
    expect(gate.classList.contains("u-visually-hidden")).toBe(true);
    expect(button("BST").parentElement!.classList.contains("why-wrap")).toBe(true);
    expect(button("BST").title).toBe("Not enough Shiny.");
    button("BST").parentElement!.click();
    expect(document.querySelector(".why-bubble")?.textContent).toBe("Not enough Shiny.");
    document.querySelector(".why-bubble")?.remove();
  });

  it("buys on the second tap only and says what it cost", async () => {
    const { store, element, button } = setup();
    const buy = vi.spyOn(store, "buy").mockImplementation(
      (): Promise<YardActionResult<ShopBuyReport>> =>
        Promise.resolve({ ok: true, report: { item: "BIP", credits: 50, q: 1, endsAt: null }, completed: [] }),
    );

    button("BIP").click();
    expect(buy).not.toHaveBeenCalled();
    button("BIP").click();
    expect(buy).toHaveBeenCalledWith("BIP");
    await settle();
    expect(spokenText(element.querySelector(".shop-status")!)).toBe("Improved Packing bought: Shiny 50 spent.");
  });

  it("moves focus to the close button when the last step's button goes", async () => {
    const { store, element, button } = setup({ storedata: { ENL: { q: 5 } } });
    vi.spyOn(store, "buy").mockImplementation(async () => {
      store.mergeWrite({ storedata: { ENL: { q: 6 } } });
      return { ok: true, report: { item: "ENL", credits: 300, q: 6, endsAt: null }, completed: [] };
    });

    button("ENL").focus();
    button("ENL").click();
    button("ENL").click();
    // As a browser does when the button is disabled for the request.
    button("ENL").blur();
    await settle();
    expect(button("ENL").hidden).toBe(true);
    expect(document.activeElement).toBe(element.querySelector(".shop-screen__close"));
  });

  it("puts focus back on the button after a step that leaves more to buy", async () => {
    const { store, button } = setup();
    vi.spyOn(store, "buy").mockResolvedValue({
      ok: true,
      report: { item: "BIP", credits: 50, q: 1, endsAt: null },
      completed: [],
    });

    button("BIP").focus();
    button("BIP").click();
    button("BIP").click();
    button("BIP").blur();
    expect(document.activeElement).toBe(document.body);
    await settle();
    expect(document.activeElement).toBe(button("BIP"));
  });

  it("shows the server's refusal", async () => {
    const { store, element, button } = setup();
    vi.spyOn(store, "buy").mockResolvedValue({
      ok: false,
      refusal: { reason: "credits", message: "You do not have enough Shiny.", detail: {} },
    });

    button("POD").click();
    button("POD").click();
    await settle();
    const status = element.querySelector<HTMLElement>(".shop-status")!;
    expect(status.classList.contains("shop-status--bad")).toBe(true);
    expect(status.textContent).toBe("You do not have enough Shiny.");
  });

  it("an outpost shows only its own list", () => {
    const { element } = setup({}, "outpost");

    expect(
      [...element.querySelectorAll<HTMLElement>(".shop-card:not(.shop-card--later)")].map(
        (one) => one.dataset["item"],
      ),
    ).toEqual(["BST", "BLK2", "BLK3", "BLK4", "BLK5", "POD", "HOD", "HOD2", "HOD3", "EXH", "TOD"]);
    expect(element.querySelector('[data-section="protection"]')).toBeNull();
    expect(element.querySelector('[data-section="boosts"] .shop-section__note')!.textContent).toBe(
      "Tower Overdrive: when this outpost is attacked. Buying again restarts it; time left is not added.",
    );
  });

  it("the Inferno yard shows the Inferno's store (WP 1.17) and buys through shop/buy with its baseid", async () => {
    const shopBuy = vi.fn(() => never<YardResponse<ShopBuyReport>>());
    const { element, card, button } = setup(
      {
        buildingdata: {
          "0": { id: 0, t: 14, X: 0, Y: 0, l: 3 },
          "1": { id: 1, t: 17, X: 50, Y: 50, l: 1 },
        },
      },
      "inferno",
      { shopBuy },
    );

    expect(
      [...element.querySelectorAll(".shop-section__title")].map((one) => one.textContent),
    ).toEqual([
      "Building",
      "Walls",
      "Storage and production",
      "Monsters",
      "Battle boosts",
      "Protection",
    ]);
    expect(
      [...element.querySelectorAll<HTMLElement>(".shop-card")].map(
        (one) => one.dataset["item"],
      ),
    ).toEqual([
      "BEW",
      "BLK2I",
      "BLK3I",
      "ENLI",
      "BIP",
      "HODI",
      "HOD2I",
      "HOD3I",
      "EXHI",
      "TODI",
      "PRO1",
      "PRO2",
      "PRO3",
    ]);
    expect(card("BLK2I")!.querySelector(".shop-card__name")!.textContent).toBe(
      "Granite Blocks",
    );
    // No Under Hall gate on a wall upgrade (beta 8).
    expect(card("BLK3I")!.querySelector(".shop-card__gate")?.textContent ?? "").toBe("");
    expect(
      element.querySelector('[data-section="walls"] .shop-section__note')!.textContent,
    ).toContain("granite");
    expect(
      element.querySelector('[data-section="protection"] .shop-section__note')!.textContent,
    ).toBe("Your Inferno yard is not protected. Protection you buy starts now.");
    expect(
      element.querySelector('[data-section="boosts"] .shop-section__note')!.textContent,
    ).toBe(
      "Tower Overdrive: when your Inferno yard is attacked. Buying again restarts it; time left is not added.",
    );
    expect(card("ENLI")!.querySelector(".shop-card__meta")!.textContent).toBe("0 of 5 bought");

    button("ENLI").click();
    button("ENLI").click();
    await settle();
    expect(shopBuy).toHaveBeenCalledWith("ENLI", "9");
  });

  it("sells protection on top of what is left, and says how much is left", () => {
    const { element, card, button } = setup({
      credits: 2_000,
      protected: T0 + 2 * 86_400 + 3 * 3_600,
      storedata: { PRO1: { q: 1, s: T0 - 60, e: T0 + 2 * 86_400 + 3 * 3_600 } },
    });

    expect(element.querySelector('[data-section="protection"] .shop-section__note')!.textContent).toBe(
      "Your yard is protected for 2d 3h. Protection you buy is added on top.",
    );
    // A running PRO1 is still on sale: its time stacks.
    expect(card("PRO1")!.dataset["state"]).toBe("buy");
    expect(card("PRO1")!.querySelector(".shop-card__meta")!.textContent).toBe("Adds 24 hours");
    expect(button("PRO3").getAttribute("aria-label")).toBe("Buy Ultimate Protection, 1,100 Shiny");
  });

  it("keeps a running boost on sale, glowing, with its time left", () => {
    const { card, button } = setup({ storedata: { MOD: { q: 1, s: T0 - 60, e: T0 + 5 * 3_600 + 30 * 60 } } });

    expect(card("MOD")!.dataset["state"]).toBe("buy");
    expect(card("MOD")!.querySelector(".shop-card__meta")!.textContent).toBe(
      "Running: 5h 30m left. Buying again restarts it",
    );
    expect(card("MOD")!.classList.contains("shop-card--boosted")).toBe(true);
    expect(button("MOD").hidden).toBe(false);
    expect(button("MOD").disabled).toBe(false);
    expect(card("TOD")!.classList.contains("shop-card--boosted")).toBe(false);
    // Not running: the clock chip says how long, so no line under it.
    expect(card("TOD")!.querySelector<HTMLElement>(".shop-card__meta")!.hidden).toBe(true);
  });

  it("shows a boost as its painted icon and number with the clock, the sentence kept for hover and a screen reader", () => {
    const { card } = setup();
    const blurb = (item: string): HTMLElement => card(item)!.querySelector<HTMLElement>(".shop-card__blurb")!;
    const chips = (item: string): string[] =>
      [...blurb(item).querySelectorAll<HTMLElement>(".shop-card__effects .icon-amount")].map(
        (chip) => `${chip.dataset["icon"]} ${chip.textContent}`,
      );

    expect(chips("TOD")).toEqual(["damage +25%", "time 24h"]);
    expect(chips("MOD")).toEqual(["damage +25%", "time 24h"]);
    expect(chips("MDOD")).toEqual(["damage −30% taken", "time 24h"]);
    expect(chips("MSOD")).toEqual(["speed +50%", "time 24h"]);
    expect(chips("EXH")).toEqual(["housing +25%", "time 24h"]);
    const tod = blurb("TOD");
    expect(tod.title).toBe("This yard's towers do 25% more damage for 24 hours.");
    expect(tod.querySelector(".u-visually-hidden")!.textContent).toBe(tod.title);
    expect(tod.querySelector(".shop-card__effects")!.getAttribute("aria-hidden")).toBe("true");
    // An item without effects keeps its sentence.
    expect(blurb("BEW").textContent).toContain("One more worker");
  });

  it("says under Battle boosts where they work and that they restart", () => {
    const { element } = setup();

    expect(element.querySelector('[data-section="boosts"] .shop-section__note')!.textContent).toBe(
      "Monster boosts: in your attacks and at home. Buying again restarts it; time left is not added.",
    );
  });

  it("has no Coming later section: the Shiny decorations are sold in the Build menu now (owner 2026-11-04)", () => {
    const { element } = setup();
    expect(element.querySelector('[data-section="later"]')).toBeNull();
    expect(element.querySelector(".shop-card--later")).toBeNull();
  });

  it("sells the wall upgrades under Walls, priced from the yard's Blocks", async () => {
    const { store, element, card, button } = setup({
      buildingdata: {
        "0": { id: 0, t: 14, X: 0, Y: 0, l: 2 },
        "1": { id: 1, t: 17, X: 100, Y: 100, l: 1 },
        "2": { id: 2, t: 17, X: 110, Y: 100, l: 2 },
      },
    });

    expect(element.querySelector('[data-section="walls"] .shop-section__note')!.textContent).toContain(
      "3 Shiny to reach stone",
    );
    // Stone: only the level-1 Block, 3 Shiny.
    expect(card("BLK2")!.querySelector(".shop-card__meta")!.textContent).toBe("1 Block");
    expect(button("BLK2").getAttribute("aria-label")).toBe("Buy Stone Blocks, 3 Shiny");
    // Metal: 3 + 6 for the first, 6 for the second; on sale at Town Hall 2 (beta 8).
    expect(card("BLK3")!.querySelector(".shop-card__meta")!.textContent).toBe("2 Blocks");
    expect(button("BLK3").disabled).toBe(false);
    expect(button("BLK3").getAttribute("aria-label")).toBe("Buy Metal Blocks, 15 Shiny");

    const buy = vi.spyOn(store, "buy").mockImplementation(
      (): Promise<YardActionResult<ShopBuyReport>> =>
        Promise.resolve({
          ok: true,
          report: { item: "BLK2", credits: 3, q: 0, endsAt: null, tier: 2, blocks: 1, points: 10 },
          completed: [],
        }),
    );
    button("BLK2").click();
    button("BLK2").click();
    expect(buy).toHaveBeenCalledWith("BLK2");
    await settle();
    expect(spokenText(element.querySelector(".shop-status")!)).toBe("Stone Blocks: 1 Block raised, Shiny 3 spent.");
  });

  it("greys a wall upgrade once every Block has reached it, and says why on a tap", () => {
    const { card, button } = setup({
      buildingdata: { "0": { id: 0, t: 14, X: 0, Y: 0, l: 3 }, "1": { id: 1, t: 17, X: 100, Y: 100, l: 3 } },
    });

    expect(card("BLK2")!.dataset["state"]).toBe("reached");
    // No line: the greyed Buy says it (owner, desk 18 Dec 2026).
    expect(card("BLK2")!.querySelector<HTMLElement>(".shop-card__meta")!.hidden).toBe(true);
    expect(button("BLK2").hidden).toBe(false);
    expect(button("BLK2").disabled).toBe(true);
    expect(button("BLK2").title).toBe("All stone or better.");
    expect(button("BLK2").classList.contains("shop-card__buy--done")).toBe(true);
    expect(button("BLK3").disabled).toBe(true);
    expect(button("BLK4").disabled).toBe(false);
    expect(button("BLK4").classList.contains("shop-card__buy--done")).toBe(false);
    // The Block's picture in place of the sentence, which a screen reader still hears.
    expect(card("BLK4")!.querySelector<HTMLImageElement>(".shop-card__wall")!.src).toContain("17.4.jpg");
    expect(card("BLK4")!.querySelector(".shop-card__blurb .u-visually-hidden")!.textContent).toBe(
      "Every lower Block becomes gold, healed to full.",
    );
  });

  it("offers Repair everything now while something is damaged, through repair/instant", async () => {
    const { element, card, button, repair } = setup({
      buildingdata: {
        "0": { id: 0, t: 14, X: 0, Y: 0, l: 3 },
        "1": { id: 1, t: 20, X: 100, Y: 100, l: 1 },
      },
      buildinghealthdata: { "1": 1 },
    });

    expect(element.querySelector("#shop-section-repairs")!.textContent).toBe("Repairs");
    expect(card("FIX")!.querySelector(".shop-card__meta")!.textContent).toBe("1 damaged building");
    button("FIX").click();
    button("FIX").click();
    expect(repair.now).toHaveBeenCalledOnce();
    await settle();
    expect(spokenText(element.querySelector(".shop-status")!)).toBe("1 building repaired: Shiny 12 spent.");
  });

  it("opens on the Repairs card with its button focused for Repair Now in the damaged buildings window", () => {
    const { screen, element, button } = setup({
      buildingdata: {
        "0": { id: 0, t: 14, X: 0, Y: 0, l: 3 },
        "1": { id: 1, t: 20, X: 100, Y: 100, l: 1 },
      },
      buildinghealthdata: { "1": 1 },
    });
    screen.close();
    const scrolled: Element[] = [];
    HTMLElement.prototype.scrollIntoView = function (this: HTMLElement) {
      scrolled.push(this);
    };
    try {
      screen.open("repairs");
    } finally {
      delete (HTMLElement.prototype as Partial<HTMLElement>).scrollIntoView;
    }
    expect(scrolled).toEqual([element.querySelector('[data-section="repairs"]')]);
    expect(document.activeElement).toBe(button("FIX"));
    // It leads the list while open this way, and goes back to its place after.
    const first = () => element.querySelector(".shop-list > .shop-section")?.getAttribute("data-section");
    expect(first()).toBe("repairs");
    screen.close();
    screen.open();
    expect(first()).not.toBe("repairs");
  });

  it("says how many of the damaged buildings are already repairing", () => {
    const { card } = setup({
      buildingdata: {
        "0": { id: 0, t: 14, X: 0, Y: 0, l: 3 },
        "1": { id: 1, t: 20, X: 100, Y: 100, l: 1, rE: 1 },
        "2": { id: 2, t: 20, X: 200, Y: 100, l: 1 },
      },
      buildinghealthdata: { "1": 1, "2": 1 },
    });
    expect(card("FIX")!.querySelector(".shop-card__meta")!.textContent).toBe("2 damaged buildings, 1 already repairing");
  });

  it("opens at the top when Repair Now finds nothing left to repair", () => {
    const { screen, element } = setup();
    screen.close();
    screen.open("repairs");
    expect(document.activeElement).toBe(element.querySelector(".shop-screen__close"));
  });

  it("has no Repairs section when nothing is damaged", () => {
    const { element } = setup();
    expect(element.querySelector("#shop-section-repairs")).toBeNull();
  });

  it("keeps every section, grid, item and card in place over a tick, changing only the text that changed", () => {
    // Discord, 18 Nov: the list was rebuilt each second and Chrome's scroll
    // anchoring lost its place, so the list crept or jumped while read.
    const { screen, element } = setup({
      credits: 2_000,
      protected: T0 + 2 * 86_400 + 3 * 3_600,
      storedata: { MOD: { q: 1, s: T0 - 60, e: T0 + 5 * 3_600 + 30 * 60 } },
    });
    const list = element.querySelector(".shop-list")!;
    const nodes = [...list.querySelectorAll("*")];
    const records: MutationRecord[] = [];
    const observer = new MutationObserver((batch) => records.push(...batch));
    observer.observe(list, { childList: true, subtree: true, characterData: true });

    screen.tick();
    expect(observer.takeRecords()).toEqual([]);

    clockNow = T0 + 60;
    screen.tick();
    records.push(...observer.takeRecords());
    observer.disconnect();
    expect([...list.querySelectorAll("*")]).toEqual(nodes);
    expect(element.querySelector('.shop-card[data-item="MOD"] .shop-card__meta')!.textContent).toBe(
      "Running: 5h 29m left. Buying again restarts it",
    );
    // Only text nodes went: the two countdowns' lines, nothing else.
    const changed = records.filter((record) => record.type === "childList");
    const moved = changed.flatMap((record) => [...record.removedNodes, ...record.addedNodes]);
    expect(moved.every((node) => node.nodeType === Node.TEXT_NODE)).toBe(true);
    expect(new Set(changed.map((record) => (record.target as HTMLElement).className))).toEqual(
      new Set(["shop-card__meta", "shop-section__note"]),
    );
  });

  it("keeps an armed Buy button armed and focused over a tick, so the second tap buys", () => {
    const { screen, store, button } = setup();
    const buy = vi.spyOn(store, "buy").mockImplementation(() => never());
    const blur = vi.fn();
    button("BIP").addEventListener("blur", blur);

    button("BIP").focus();
    button("BIP").click();
    expect(button("BIP").getAttribute("aria-pressed")).toBe("true");
    screen.tick();
    screen.tick();
    expect(blur).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(button("BIP"));
    expect(button("BIP").getAttribute("aria-pressed")).toBe("true");
    button("BIP").click();
    expect(buy).toHaveBeenCalledWith("BIP");
  });

  it("closes on Escape and on its close button", () => {
    const { screen, onClose, element } = setup();

    element.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expect(screen.isOpen).toBe(false);
    expect(element.hidden).toBe(true);
    expect(onClose).toHaveBeenCalledOnce();

    screen.open();
    element.querySelector<HTMLButtonElement>(".shop-screen__close")!.click();
    expect(screen.isOpen).toBe(false);
  });
});

describe("protectionText", () => {
  it("says whether the yard is protected", () => {
    expect(protectionText(null, T0)).toBe("Your yard is not protected. Protection you buy starts now.");
    expect(protectionText(T0 + 7 * 86_400, T0)).toBe(
      "Your yard is protected for 7d 0h. Protection you buy is added on top.",
    );
  });
});

describe("durationText", () => {
  it("spells a store duration", () => {
    expect(durationText(3_600)).toBe("1 hour");
    expect(durationText(4 * 3_600)).toBe("4 hours");
    expect(durationText(86_400)).toBe("24 hours");
    expect(durationText(7 * 86_400)).toBe("7 days");
  });
});

describe("ShopScreen: Resources (Flash's Resources tab, issue #393)", () => {
  const CAPS = { r1: 1_000_000, r2: 1_000_000, r3: 1_000_000, r4: 1_000_000 };
  const packs = (element: HTMLElement, key: string) =>
    [...element.querySelectorAll<HTMLButtonElement>(`[data-pack="${key}"] .shop-card__pack`)];

  it("lists +10%, +50% and Fill for each resource, with held / storage and what each brings", () => {
    const { element } = setup({ caps: CAPS, resources: { r1: 0, r2: 0, r3: 0, r4: 950_000 } } as Partial<BaseLoadResponse>);
    const section = element.querySelector<HTMLElement>('[data-section="resources"]')!;
    expect(section.querySelector(".shop-section__title")!.textContent).toBe("Resources");
    expect([...section.querySelectorAll<HTMLElement>(".shop-card--pack")].map((one) => one.dataset["pack"])).toEqual([
      "r1",
      "r2",
      "r3",
      "r4",
    ]);
    const twigs = section.querySelector<HTMLElement>('[data-pack="r1"]')!;
    expect(twigs.querySelector(".shop-card__name")!.textContent).toBe("Twigs");
    // Short numbers on the storage bar; the hover has them in full.
    expect(twigs.querySelector(".shop-card__meta")!.textContent).toBe("0 / 1.0M");
    expect(twigs.querySelector<HTMLElement>(".shop-card__meta")!.title).toBe("Twigs: 0 of 1,000,000");
    const buttons = packs(element, "r1");
    expect(buttons.map((one) => one.querySelector(".shiny-button__label")!.textContent)).toEqual(["+10%", "+50%", "Fill"]);
    expect(buttons.map((one) => one.querySelector(".shiny-button__note")!.textContent)).toEqual(["+100.0K", "+500.0K", "+1.0M"]);
    expect(buttons[0]!.getAttribute("aria-label")).toBe("+10% Twigs (+100.0K), 58 Shiny");
    // Goo is nearly full: only Fill is left, and nothing is said under it.
    const goo = packs(element, "r4");
    expect(goo.map((one) => one.disabled)).toEqual([true, true, false]);
    expect(element.querySelector<HTMLElement>('[data-pack="r4"] .shop-card__gate')!.hidden).toBe(true);
  });

  it("says No room. when the storage is full", () => {
    const { element } = setup({ caps: CAPS, resources: { r1: 1_000_000, r2: 0, r3: 0, r4: 0 } } as Partial<BaseLoadResponse>);
    expect(packs(element, "r1").every((one) => one.disabled)).toBe(true);
    expect(element.querySelector('[data-pack="r1"] .shop-card__gate')!.textContent).toBe("No room.");
  });

  it("buys at the price shown on the second tap, and says what landed for what", async () => {
    const { store, element } = setup({ caps: CAPS } as Partial<BaseLoadResponse>);
    const buy = vi.spyOn(store, "buy").mockImplementation(
      (): Promise<YardActionResult<ShopBuyReport>> =>
        Promise.resolve({
          ok: true,
          report: { item: "BR12", credits: 106, q: 0, endsAt: null, resource: "r1", amount: 500_000, points: 150_000 },
          completed: [],
        }),
    );
    const half = packs(element, "r1")[1]!;
    half.click();
    expect(buy).not.toHaveBeenCalled();
    expect(half.querySelector(".shiny-button__label")!.textContent).toBe("Tap again");
    half.click();
    expect(buy).toHaveBeenCalledWith("BR12", 106);
    await settle();
    expect(spokenText(element.querySelector(".shop-status")!)).toBe("Twigs 500,000 gained for Shiny 106");
  });

  it("is in an outpost's shop too", () => {
    const { element } = setup({ caps: CAPS } as Partial<BaseLoadResponse>, "outpost");
    expect(element.querySelector('[data-section="resources"]')).not.toBeNull();
  });
});

describe("syncChildren", () => {
  const nodes = (...names: string[]) =>
    names.map((name) => {
      const node = document.createElement("li");
      node.id = name;
      return node;
    });
  const ids = (parent: Element) => [...parent.children].map((one) => one.id);

  it("touches nothing when the children are already right", () => {
    const parent = document.createElement("ul");
    const [a, b, c] = nodes("a", "b", "c");
    parent.append(a!, b!, c!);
    const observer = new MutationObserver(() => undefined);
    observer.observe(parent, { childList: true });
    syncChildren(parent, [a!, b!, c!]);
    expect(observer.takeRecords()).toEqual([]);
  });

  it("adds, moves and removes only what changed", () => {
    const parent = document.createElement("ul");
    const [a, b, c, d] = nodes("a", "b", "c", "d");
    parent.append(a!, b!, c!);
    const observer = new MutationObserver(() => undefined);
    observer.observe(parent, { childList: true });
    // A section appears in the middle: only it is inserted.
    syncChildren(parent, [a!, d!, b!, c!]);
    expect(ids(parent)).toEqual(["a", "d", "b", "c"]);
    expect(observer.takeRecords().flatMap((record) => [...record.addedNodes])).toEqual([d]);
    syncChildren(parent, [c!, a!]);
    expect(ids(parent)).toEqual(["c", "a"]);
    expect([b!.parentNode, d!.parentNode]).toEqual([null, null]);
  });
});
