// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";
import { TUT_FOLD_ATTRIBUTE } from "@/game/guide/targets";
import { BUBBLE_ITEMS } from "./BubbleMenu";
import { CHIP_MEASURING_CLASS, HUD_NEW_BUBBLES, HUD_SLOTS, HudArranger, PHONE_SIDE, PHONE_UPRIGHT } from "./HudArranger";
import { YardDock } from "./YardDock";
import { setHudSize } from "@/ui/hudSize";

/**
 * The new HUD's arrangement (owner's grilling, 16 Dec 2026): the yard's own
 * buttons, moved (not copied) into the row under the profile chip, the
 * right-hand column and the bottom-right cluster, late ones too.
 */

const flush = () => new Promise((done) => setTimeout(done, 0));

const el = (tag: string, className: string, dock?: string): HTMLElement => {
  const element = document.createElement(tag);
  element.className = className;
  if (dock) element.dataset["dock"] = dock;
  return element;
};

const media = (matches: boolean) => {
  const listeners = new Set<() => void>();
  const list = {
    matches,
    addEventListener: (_: string, listener: () => void) => listeners.add(listener),
    removeEventListener: (_: string, listener: () => void) => listeners.delete(listener),
  };
  return {
    list: list as unknown as MediaQueryList,
    set(next: boolean) {
      list.matches = next;
      for (const listener of listeners) listener();
    },
  };
};

let arranger: HudArranger | null = null;

afterEach(() => {
  arranger?.destroy();
  arranger = null;
  document.body.replaceChildren();
  vi.unstubAllGlobals();
});

const scene = () => {
  const layer = el("div", "overlay__layer");
  const hud = el("div", "hud hud--corner");
  const dock = new YardDock({ onMap: vi.fn(), onBuild: vi.fn(), onLayout: vi.fn(), onYardSelect: vi.fn(), onKits: vi.fn(), bubbleItems: HUD_NEW_BUBBLES });
  layer.append(hud);
  dock.mount(layer);
  document.body.append(layer);
  return { layer, hud, dock };
};

const names = (box: HTMLElement): string[] =>
  [...box.children].map((child) => (child as HTMLElement).dataset["dock"] ?? child.classList[0] ?? "");

describe("HudArranger", () => {
  it("puts the dock's own buttons in the bottom-right cluster, Build last (the corner)", () => {
    const { layer, hud, dock } = scene();
    arranger = new HudArranger({ layer, hud, dock: dock.element });
    expect(names(arranger.boxes.corner)).toEqual(["map", "bubble-menu", "yard-collect", "kits", "build"]);
    // The switcher's capsule is under the profile chip; Layout in the column.
    expect(names(arranger.boxes.row)).toEqual(["yard-switcher"]);
    expect(names(arranger.boxes.column)).toEqual(["layout"]);
  });

  it("gathers buttons that arrive later, each in its box's order", async () => {
    const { layer, hud, dock } = scene();
    arranger = new HudArranger({ layer, hud, dock: dock.element });
    const friends = el("button", "yard-dock__button yard-dock__button--friends friends-button", "friends");
    friends.style.left = "120px";
    layer.append(friends);
    const board = el("button", "yard-dock__button yard-dock__button--board", "board");
    const settings = el("button", "yard-dock__button yard-dock__button--settings", "settings");
    const shop = el("button", "yard-dock__button yard-dock__button--shop", "shop");
    dock.element.append(shop, board, settings);
    const help = el("button", "guide-help guide-help--float");
    const clock = el("div", "reset-clock");
    layer.append(clock, help);
    const bonus = el("div", "outpost-bonus");
    hud.append(bonus);
    await flush();
    expect(names(arranger.boxes.column)).toEqual(["board", "settings", "shop", "layout"]);
    expect(names(arranger.boxes.row)).toEqual(["yard-switcher", "guide-help", "reset-clock", "outpost-bonus"]);
    expect(names(arranger.boxes.corner)).toEqual(["map", "friends", "bubble-menu", "yard-collect", "kits", "build"]);
    // What Friends' old place set on it inline (it followed Map's column) is gone.
    expect(friends.style.left).toBe("");
  });

  it("leaves Goals, Defences and the rest in More's fan, where a pointer at one still points at More", async () => {
    const { layer, hud, dock } = scene();
    arranger = new HudArranger({ layer, hud, dock: dock.element });
    const goals = el("button", "yard-dock__button yard-dock__button--goals", "goals");
    dock.placeInRow(goals);
    await flush();
    await flush();
    expect(goals.closest(".bubble-menu__fan")).not.toBeNull();
    expect(goals.closest(`[${TUT_FOLD_ATTRIBUTE}]`)).not.toBeNull();
    // Layout has its own button: not in the fan, no fold.
    expect(dock.element.querySelector('[data-dock="layout"]')?.closest(`[${TUT_FOLD_ATTRIBUTE}]`)).toBeNull();
  });

  it("moves the shield and boosts into the row on an upright phone only, and back to the top bar", async () => {
    const phone = media(true);
    vi.stubGlobal("matchMedia", () => phone.list);
    const { layer, hud, dock } = scene();
    const status = el("div", "hud-status");
    hud.append(status);
    arranger = new HudArranger({ layer, hud, dock: dock.element });
    expect(status.parentElement).toBe(arranger.boxes.row);
    phone.set(false);
    expect(status.parentElement).toBe(hud);
    phone.set(true);
    expect(status.parentElement).toBe(arranger.boxes.row);
  });

  it("on a phone on its side runs the top-left box round the critter and Workers, Shiny and the Glimmers", () => {
    const side = media(true);
    vi.stubGlobal("matchMedia", (query: string) => (query === PHONE_SIDE ? side.list : media(false).list));
    vi.stubGlobal(
      "ResizeObserver",
      class {
        observe(): void {}
        unobserve(): void {}
        disconnect(): void {}
      },
    );
    const { layer, hud, dock } = scene();
    const box = (element: HTMLElement, left: number, width: number): void => {
      const rect = new DOMRect(left, 0, width, 36);
      element.getBoundingClientRect = () => rect;
      element.getClientRects = () => [rect] as unknown as DOMRectList;
    };
    const chip = el("button", "account-menu__button");
    const bar = el("div", "hud__bar");
    const workers = el("div", "hud__workers");
    const shiny = el("li", "hud__resource hud__resource--shiny");
    const coins = el("li", "hud__resource hud__resource--coins");
    bar.append(shiny, coins, workers);
    hud.append(chip, bar);
    box(hud, 0, 844);
    box(chip, 0, 68);
    box(workers, 72, 63);
    box(shiny, 139, 82);
    box(coins, 225, 55);
    document.documentElement.style.setProperty("--hn-box-pad", "12px");
    arranger = new HudArranger({ layer, hud, dock: dock.element });
    const root = document.documentElement.style;
    expect(root.getPropertyValue("--hn-purse-right")).toBe("280px");
    expect(root.getPropertyValue("--hn-chip-width")).toBe("292px");
    side.set(false);
    expect(root.getPropertyValue("--hn-purse-right")).toBe("");
    expect(root.getPropertyValue("--hn-chip-width")).toBe("68px");
    document.documentElement.style.removeProperty("--hn-box-pad");
  });

  it("gives an upright phone's name plate the room before Workers, and none where there is too little", () => {
    const phone = media(true);
    vi.stubGlobal("matchMedia", (query: string) => (query === PHONE_UPRIGHT ? phone.list : media(false).list));
    let measure = (): void => {};
    vi.stubGlobal(
      "ResizeObserver",
      class {
        constructor(callback: () => void) {
          measure = callback;
        }
        observe(): void {}
        unobserve(): void {}
        disconnect(): void {}
      },
    );
    const { layer, hud, dock } = scene();
    const place = (element: HTMLElement, left: number, width: number): void => {
      const rect = new DOMRect(left, 0, width, 36);
      element.getBoundingClientRect = () => rect;
      element.getClientRects = () => [rect] as unknown as DOMRectList;
    };
    const chip = el("button", "account-menu__button");
    const bar = el("div", "hud__bar");
    const workers = el("div", "hud__workers");
    bar.append(workers);
    hud.append(chip, bar);
    place(chip, 0, 48);
    place(workers, 115, 63);
    arranger = new HudArranger({ layer, hud, dock: dock.element });
    const width = (): string => document.documentElement.style.getPropertyValue("--hn-plate-width");
    expect(width()).toBe("109px");
    // Room to spare: no wider than the plate gets.
    place(workers, 342, 48);
    measure();
    expect(width()).toBe("124px");
    // Too little: the critter's square.
    place(workers, 80, 63);
    measure();
    expect(width()).toBe("");
    place(workers, 130, 63);
    measure();
    expect(width()).toBe("124px");
    // Turned on its side.
    phone.set(false);
    measure();
    expect(width()).toBe("");
  });

  it("measures the chip at its own width, not stretched to a narrower row (the Inferno, 18 Dec 2026)", () => {
    vi.stubGlobal("matchMedia", () => media(false).list);
    vi.stubGlobal(
      "ResizeObserver",
      class {
        observe(): void {}
        unobserve(): void {}
        disconnect(): void {}
      },
    );
    const { layer, hud, dock } = scene();
    const chip = el("button", "account-menu__button");
    hud.append(chip, el("div", "hud__bar"));
    // Stretched to the row (hud-new.css) the chip reads 88 px; on its own, 210.
    chip.getBoundingClientRect = () => new DOMRect(0, 0, hud.classList.contains(CHIP_MEASURING_CLASS) ? 210 : 88, 70);
    arranger = new HudArranger({ layer, hud, dock: dock.element });
    expect(document.documentElement.style.getPropertyValue("--hn-chip-width")).toBe("210px");
    expect(hud.classList.contains(CHIP_MEASURING_CLASS)).toBe(false);
  });

  it("never stretches the chip narrower than its own width", () => {
    const css = readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), "../styles/hud-new.css"), "utf8");
    expect(css).toContain("width: max(calc(var(--hn-row-width) + var(--hn-box-pad)), var(--hn-chip-width));");
    expect(css).toMatch(/:not\(\.hud--nameless, \.hud-new--measuring\) \.account-menu__button--pill \{/);
  });

  it("keeps the places of \"?\" and the hourglass while a window's own \"?\" sends them away, so the box never shrinks", () => {
    const css = readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), "../styles/hud-new.css"), "utf8");
    expect(css).toMatch(
      /@media \(min-width: 621px\) \{\s*\.overlay:has\([^{]*\.hud-new__row > :is\(\.guide-help--float, \.reset-clock\):not\(\[hidden\]\) \{\s*display: block;\s*order: 1;\s*visibility: hidden;/,
    );
  });

  it("takes its boxes away again", () => {
    const { layer, hud, dock } = scene();
    arranger = new HudArranger({ layer, hud, dock: dock.element });
    arranger.destroy();
    arranger = null;
    expect(dock.element.querySelector(".hud-new__row, .hud-new__column, .hud-new__corner")).toBeNull();
    expect(dock.element.classList.contains("yard-dock--hud-new")).toBe(false);
  });

  it("keeps Layout out of the fan, and the fan's other bubbles as they were", () => {
    expect(HUD_NEW_BUBBLES).toEqual(BUBBLE_ITEMS.filter((name) => name !== "layout"));
    const column = HUD_SLOTS.find((slot) => slot.name === "column")!;
    expect(column.selectors.map((selector) => /data-dock="(\w+)"|--(\w+)$/.exec(selector)?.slice(1).find(Boolean))).toEqual([
      "board",
      "settings",
      "shop",
      "layout",
    ]);
  });
});

describe("hud-new.css", () => {
  const css = readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), "../styles/hud-new.css"), "utf8");
  const rules = css.replace(/\/\*[\s\S]*?\*\//g, "");

  it("only ever applies on an own yard wearing the new HUD", () => {
    const selectors = [...rules.matchAll(/(^|})\s*([^{}@]+)\{/g)]
      .map((match) => match[2]!.trim())
      .filter((selector) => selector && !/^(from|to|\d+%)$/.test(selector));
    expect(selectors.length).toBeGreaterThan(20);
    // The selector list's own commas, not those inside :is() or :not().
    const topLevel = (selector: string): string[] => {
      const parts: string[] = [];
      let depth = 0;
      let start = 0;
      [...selector].forEach((char, index) => {
        if (char === "(") depth += 1;
        else if (char === ")") depth -= 1;
        else if (char === "," && depth === 0) {
          parts.push(selector.slice(start, index));
          start = index + 1;
        }
      });
      return [...parts, selector.slice(start)];
    };
    for (const selector of selectors) {
      for (const one of topLevel(selector)) expect(one.trim(), one).toMatch(/^html\[data-hud="new"\]/);
    }
  });

  it("uses old-iPad media queries (no range syntax)", () => {
    expect(rules).not.toMatch(/@media[^{]*[<>]=?/);
  });
});

describe("the HUD size (owner, 20 Dec 2026)", () => {
  const rootStyle = () => document.documentElement.style;
  afterEach(() => setHudSize(100));

  it("grows the pieces at once, and back at 100% leaves nothing behind", () => {
    const { layer, hud, dock } = scene();
    const refit = vi.fn();
    arranger = new HudArranger({ layer, dock: dock.element, hud, refit });
    expect(rootStyle().getPropertyValue("--hud-top-zoom")).toBe("");
    vi.stubGlobal("innerWidth", 1920);
    vi.stubGlobal("innerHeight", 1080);
    setHudSize(130);
    expect(rootStyle().getPropertyValue("--hud-top-zoom")).toBe("1.300");
    expect(rootStyle().getPropertyValue("--hud-dock-zoom")).toBe("1.300");
    expect(refit).toHaveBeenCalled();
    setHudSize(100);
    expect(rootStyle().getPropertyValue("--hud-top-zoom")).toBe("");
    expect(rootStyle().getPropertyValue("--hud-column-zoom")).toBe("");
  });

  it("steps the top bar back until every readout fits", () => {
    const { layer, hud, dock } = scene();
    vi.stubGlobal("innerWidth", 1920);
    vi.stubGlobal("innerHeight", 1080);
    arranger = new HudArranger({ layer, dock: dock.element, hud });
    const list = el("ul", "hud__resources");
    hud.append(list);
    const zoom = () => Number(rootStyle().getPropertyValue("--hud-top-zoom")) || 1;
    Object.defineProperty(list, "clientWidth", { get: () => 1300 / zoom() });
    Object.defineProperty(list, "scrollWidth", { get: () => 1100 });
    setHudSize(130);
    expect(zoom()).toBeGreaterThan(1.12);
    expect(zoom()).toBeLessThan(1.19);
  });
});
