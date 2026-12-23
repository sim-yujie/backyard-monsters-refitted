// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  CENTRE_DOCK_GAP,
  CENTRE_MIN_BOTTOM,
  CENTRE_SIDE_GAP,
  CENTRE_TOP_GAP,
  CENTRE_WINDOW_CLASS,
  CENTRED_LAYOUT_QUERY,
  centreWindow,
  centredLayout,
  closeCentreWindow,
  contentHeight,
  fitCentreWindow,
  fitSideWindow,
  onCentreWindowOpen,
  openCentreWindow,
  pickSide,
  SIDE_EDGE_GAP,
  standAtSide,
} from "./centreWindow";

/**
 * Owner, 9 Nov 2026 (option A): on a computer the game's windows open in the
 * true middle of the screen, as the pop-ups do, one at a time; only the
 * building panel, the planner's tools, world chat and the attack screen's
 * tools stay at the side. jsdom lays nothing out, so the CSS and the window
 * list are read as text.
 */

const here = dirname(fileURLToPath(import.meta.url));
const read = (path: string): string => readFileSync(resolve(here, path), "utf8").replace(/\r\n/g, "\n");

/** A window that shows and hides, as the Monsters screen does. */
const fakeWindow = () => {
  const element = document.createElement("section");
  element.className = "panel";
  element.hidden = true;
  document.body.append(element);
  const close = vi.fn(() => {
    element.hidden = true;
    centre.closed();
  });
  const centre = centreWindow(element, close);
  const open = (): void => {
    element.hidden = false;
    centre.opened();
  };
  return { element, close, open, centre };
};

afterEach(() => {
  closeCentreWindow();
  document.body.replaceChildren();
});

describe("centreWindow: one middle window at a time", () => {
  it("marks the window with the class ui.css centres", () => {
    const { element } = fakeWindow();
    expect(element.classList.contains(CENTRE_WINDOW_CLASS)).toBe(true);
  });

  it("closes the window open before, and only that one", () => {
    const shop = fakeWindow();
    const mail = fakeWindow();
    shop.open();
    expect(openCentreWindow()).toBe(shop.element);
    mail.open();
    expect(shop.close).toHaveBeenCalledTimes(1);
    expect(shop.element.hidden).toBe(true);
    expect(mail.close).not.toHaveBeenCalled();
    expect(openCentreWindow()).toBe(mail.element);
  });

  it("does not close a window opened again over itself (a tab change)", () => {
    const monsters = fakeWindow();
    monsters.open();
    monsters.open();
    expect(monsters.close).not.toHaveBeenCalled();
    expect(openCentreWindow()).toBe(monsters.element);
  });

  it("forgets a window that closed itself", () => {
    const goals = fakeWindow();
    goals.open();
    goals.close();
    expect(openCentreWindow()).toBeNull();
    const events = fakeWindow();
    events.open();
    expect(goals.close).toHaveBeenCalledTimes(1);
  });

  it("leaves alone a window a scene left behind, off the page", () => {
    const old = fakeWindow();
    old.open();
    old.element.remove();
    fakeWindow().open();
    expect(old.close).not.toHaveBeenCalled();
  });

  it("tells listeners each time one opens (the yard closes its building panel)", () => {
    const heard = vi.fn();
    const stop = onCentreWindowOpen(heard);
    const build = fakeWindow();
    build.open();
    expect(heard).toHaveBeenCalledTimes(1);
    stop();
    fakeWindow().open();
    expect(heard).toHaveBeenCalledTimes(1);
  });

  it("closeCentreWindow shuts the open one (a building's panel opening)", () => {
    const quests = fakeWindow();
    quests.open();
    closeCentreWindow();
    expect(quests.close).toHaveBeenCalledTimes(1);
    expect(openCentreWindow()).toBeNull();
  });
});

describe("centreWindow: computer or phone", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("asks the same screens ui.css centres on", () => {
    const ask = vi.fn(() => ({ matches: false }) as MediaQueryList);
    vi.stubGlobal("matchMedia", ask);
    expect(centredLayout()).toBe(false);
    expect(ask).toHaveBeenCalledWith(CENTRED_LAYOUT_QUERY);
    expect(read("styles/ui.css")).toContain(`@media ${CENTRED_LAYOUT_QUERY} {\n  .overlay__layer > .panel.panel--centre {`);
  });
});

describe("Middle windows: which windows", () => {
  /** Every window the owner wants in the middle, by its source. */
  const MIDDLE = [
    "monsters/BuildingWindow.ts", // every monster building: its job and Upgrade
    "siege/SiegeScreen.ts",
    "yard/ShopScreen.ts",
    "mail/MailboxScreen.ts",
    "friends/FriendsScreen.ts",
    "achievements/AchievementsScreen.ts",
    "defences/DefencesScreen.ts",
    "goals/GoalsPanel.ts",
    "events/EventsPanel.ts",
    "yard/BuildMenu.ts",
  ];

  /** The four kept at the side on purpose. */
  const SIDE = [
    "yard/BuildingPanel.ts", // the building panel, right
    "friends/HelpPanel.ts", // a friend's building's help, in the same dock
    "yard/PlannerBar.ts", // the planner's tools
    "yard/ComparePanel.ts",
    "yard/CoveragePanel.ts",
    "chat/WorldChatBox.ts", // world chat
    "chat/ChatBox.ts",
    "attack/ArmyPanel.ts", // the attack screen's tools
    "attack/AttackMenu.ts",
    "attack/SiegePanel.ts",
    "attack/CatapultPanel.ts",
  ];

  it.each(MIDDLE)("%s opens in the middle, and says when it shows and shuts", (path) => {
    const source = read(path);
    expect(source).toMatch(/this\.centre = centreWindow\(this\.element, \(\) => this\.close\(\)\);/);
    expect(source).toContain("this.centre.opened();");
    expect(source).toContain("this.centre.closed();");
  });

  it.each(SIDE)("%s stays at the side", (path) => {
    const source = read(path);
    expect(source).not.toContain("centreWindow");
    expect(source).not.toContain(CENTRE_WINDOW_CLASS);
  });

  it("has no window standing beside the building panel any more", () => {
    for (const path of ["styles/monsters.css", "styles/shop.css", "styles/hatch.css", "styles/skin.css", "styles/building-panel.css"]) {
      expect(read(path)).not.toContain("--beside-panel");
    }
  });
});

describe("Middle windows: the shared rule", () => {
  const css = read("styles/ui.css");
  const rule = (() => {
    const at = css.indexOf(".overlay__layer > .panel.panel--centre {");
    return css.slice(at, css.indexOf("}", at));
  })();

  it("centres on both axes in the band between the HUD and the dock row", () => {
    expect(rule).toContain("--centre-top: calc(var(--hud-height) + var(--centre-overhang, 0px) + var(--space-2));");
    expect(rule).toContain("inset: var(--centre-top) 0 var(--centre-bottom);");
    expect(rule).toContain("margin: auto;");
    expect(rule).toContain("transform: none;");
  });

  it("keeps each window's own height, never taller than the band", () => {
    expect(rule).toContain("height: var(--centre-height, max-content);");
    expect(rule).toContain("max-height: calc(100% - var(--centre-top) - var(--centre-bottom));");
  });

  it("draws a middle window over the dock, Events and the zoom rail, and the notices over it", () => {
    expect(rule).toContain("z-index: calc(var(--z-hud) + 1);");
    const hud = read("styles/yard-hud.css");
    expect(hud).toMatch(/\.yard-notices \{\n {2}z-index: calc\(var\(--z-hud\) \+ 2\);/);
  });

  it("leaves room above the frame for the painted name plate and close X", () => {
    expect(css).toContain(
      ":root[data-skin] .overlay__layer > .panel.panel--centre {\n    --centre-overhang: max(12px, var(--skin-title-lift) - var(--skin-edge));",
    );
  });
});

describe("Middle windows: never over the dock (tester, 9 Nov)", () => {
  const css = read("styles/ui.css");
  /** 1280x720: the HUD's Events button top right, the dock row along the bottom. */
  const screen = { width: 1280, height: 720 };
  const events = { left: 1196, top: 104, right: 1264, bottom: 190 };
  const monsters = { left: 1044, top: 582, right: 1136, bottom: 690 };
  const build = { left: 1160, top: 568, right: 1252, bottom: 694 };
  const map = { left: 24, top: 600, right: 100, bottom: 694 };

  it("keeps the band's bottom above the top of each dock button under the window", () => {
    const fit = fitCentreWindow(screen, 1100, [monsters, map]);
    expect(fit.bottom).toBe(720 - monsters.top + CENTRE_DOCK_GAP);
  });

  it("does not shrink a window for a dock button beside it, not under it", () => {
    expect(fitCentreWindow(screen, 600, [monsters, build, map]).bottom).toBe(CENTRE_MIN_BOTTOM);
  });

  it("goes by the tallest button under the window, its badge included", () => {
    const withBadge = { ...monsters, top: monsters.top - 10 };
    expect(fitCentreWindow(screen, 1100, [withBadge, map]).bottom).toBe(720 - withBadge.top + CENTRE_DOCK_GAP);
  });

  it("narrows a wide window to clear the Events column, close X and all, still centred", () => {
    const fit = fitCentreWindow(screen, 1208, [events]);
    expect(fit.maxWidth).toBe(1280 - 2 * (1280 - events.left + CENTRE_SIDE_GAP));
    expect(fitCentreWindow(screen, 900, [events]).maxWidth).toBeNull();
  });

  it("checks the dock under the narrowed width, not the window's own", () => {
    // 1208 wide would reach Kits in the corner; narrowed to clear Events it stops short of it.
    const kits = { left: 1185, top: 590, right: 1260, bottom: 694 };
    expect(fitCentreWindow(screen, 1208, [kits]).bottom).toBeGreaterThan(CENTRE_MIN_BOTTOM);
    const fit = fitCentreWindow(screen, 1208, [events, kits]);
    expect(fit.maxWidth).not.toBeNull();
    expect(fit.bottom).toBe(CENTRE_MIN_BOTTOM);
  });

  it("has no short-screen exception: the band's bottom is the dock, whatever the height", () => {
    expect(css).not.toMatch(/height <= 760px|max-height: 760px/);
    expect(css.match(/--centre-bottom:/g)).toHaveLength(1);
  });

  it("measures the dock in the page and sets the band and the notices' place", () => {
    const layer = document.createElement("div");
    layer.className = "overlay__layer";
    const box = (element: Element, left: number, top: number, width: number, height: number): void => {
      element.getBoundingClientRect = () => new DOMRect(left, top, width, height);
    };
    box(layer, 0, 0, 1280, 720);
    const dock = document.createElement("div");
    dock.className = "yard-dock";
    const door = document.createElement("button");
    door.className = "yard-dock__button events-door";
    box(door, events.left, events.top, events.right - events.left, events.bottom - events.top);
    const right = document.createElement("div");
    right.className = "yard-dock__right";
    const more = document.createElement("div");
    more.className = "bubble-menu";
    box(more, 944, 590, 92, 100);
    const badge = document.createElement("span");
    badge.className = "yard-dock__badge bubble-menu__badge";
    box(badge, 1010, 578, 22, 22);
    more.append(badge);
    right.append(more);
    dock.append(door, right);
    const element = document.createElement("section");
    element.className = "panel";
    Object.defineProperty(element, "offsetWidth", { value: 1208 });
    box(element, 100, 94, 1080, 460);
    const bar = document.createElement("div");
    bar.className = "panel__titlebar";
    box(bar, 100, 94, 1080, 52);
    element.append(bar);
    layer.append(dock, element);
    document.body.append(layer);
    centreWindow(element, () => undefined).opened();
    expect(element.style.maxWidth).toBe(`${1280 - 2 * (1280 - events.left + CENTRE_SIDE_GAP)}px`);
    expect(element.style.getPropertyValue("--centre-bottom")).toBe(`${720 - 578 + CENTRE_DOCK_GAP}px`);
    expect(layer.style.getPropertyValue("--centre-notice-top")).toBe(`${94 + 52 + 8}px`);
  });

  it("starts the band under the HUD, leaving room for the name plate sticking up", () => {
    const layer = document.createElement("div");
    layer.className = "overlay__layer";
    const box = (element: Element, left: number, top: number, width: number, height: number): void => {
      element.getBoundingClientRect = () => new DOMRect(left, top, width, height);
    };
    box(layer, 0, 0, 1280, 720);
    const hud = document.createElement("div");
    hud.className = "hud hud--corner";
    box(hud, 16, 16, 1248, 79);
    const dock = document.createElement("div");
    dock.className = "yard-dock";
    const element = document.createElement("section");
    element.className = "panel";
    Object.defineProperty(element, "offsetWidth", { value: 440 });
    box(element, 420, 98, 440, 400);
    const bar = document.createElement("div");
    bar.className = "panel__titlebar";
    box(bar, 444, 122, 392, 30);
    const plate = document.createElement("h2");
    plate.className = "panel__title";
    box(plate, 540, 98 - 14, 200, 48);
    const close = document.createElement("button");
    box(close, 838, 98 - 12, 46, 46);
    bar.append(plate, close);
    element.append(bar);
    layer.append(dock, element);
    document.body.append(hud, layer);
    centreWindow(element, () => undefined).opened();
    expect(element.style.getPropertyValue("--centre-top")).toBe(`${95 + 14 + CENTRE_TOP_GAP}px`);
  });

  it("measures the new HUD's corner cluster button by button, not as one box (window sheet, 19 Dec)", () => {
    const layer = document.createElement("div");
    layer.className = "overlay__layer";
    const box = (element: Element, left: number, top: number, width: number, height: number): void => {
      element.getBoundingClientRect = () => new DOMRect(left, top, width, height);
    };
    box(layer, 0, 0, 1280, 720);
    const dock = document.createElement("div");
    dock.className = "yard-dock";
    // The cluster's box reaches from Map's left edge to the screen's, from Collect all's top down.
    const corner = document.createElement("div");
    corner.className = "hud-new__corner";
    box(corner, 894, 496, 386, 224);
    const map = document.createElement("button");
    map.className = "yard-dock__button yard-dock__button--map";
    box(map, 894, 640, 80, 80);
    const collect = document.createElement("button");
    collect.className = "yard-collect";
    box(collect, 1170, 496, 110, 110);
    corner.append(map, collect);
    dock.append(corner);
    const element = document.createElement("section");
    element.className = "panel";
    // A 640 px window, its right edge over Map but clear of Collect all.
    Object.defineProperty(element, "offsetWidth", { value: 640 });
    box(element, 320, 100, 640, 380);
    layer.append(dock, element);
    document.body.append(layer);
    centreWindow(element, () => undefined).opened();
    expect(element.style.getPropertyValue("--centre-bottom")).toBe(`${720 - 640 + CENTRE_DOCK_GAP}px`);
  });

  it("keeps the corner cluster as one box for a window with a minimum height (the Hatchery's inside is laid out for it)", () => {
    const layer = document.createElement("div");
    layer.className = "overlay__layer";
    const box = (element: Element, left: number, top: number, width: number, height: number): void => {
      element.getBoundingClientRect = () => new DOMRect(left, top, width, height);
    };
    box(layer, 0, 0, 1280, 720);
    const dock = document.createElement("div");
    dock.className = "yard-dock";
    const corner = document.createElement("div");
    corner.className = "hud-new__corner";
    box(corner, 894, 496, 386, 224);
    const map = document.createElement("button");
    box(map, 894, 640, 80, 80);
    corner.append(map);
    dock.append(corner);
    const element = document.createElement("section");
    element.className = "panel";
    element.style.setProperty("--centre-min-height", "560px");
    Object.defineProperty(element, "offsetWidth", { value: 640 });
    box(element, 320, 100, 640, 380);
    layer.append(dock, element);
    document.body.append(layer);
    centreWindow(element, () => undefined).opened();
    // Measured from the cluster's top (496), not from Map's (640).
    expect(element.style.getPropertyValue("--centre-bottom")).toBe(`${720 - 496 + CENTRE_DOCK_GAP}px`);
  });

  describe("a window whose whole content is its minimum (the Hatch tab, ZxCristian 19 Dec 2026)", () => {
    /** The Hatch tab at 1919x919: the corner cluster's top is Collect all's (695), 584px under the band's top. */
    const hatchAt = (
      layerHeight: number,
      clusterTop: number,
      shown: number,
      hidden: number,
    ): { element: HTMLElement; scroll: HTMLElement } => {
      const layer = document.createElement("div");
      layer.className = "overlay__layer";
      const box = (element: Element, left: number, top: number, width: number, height: number): void => {
        element.getBoundingClientRect = () => new DOMRect(left, top, width, height);
      };
      box(layer, 0, 0, 1919, layerHeight);
      const hud = document.createElement("div");
      hud.className = "hud hud--corner";
      box(hud, 0, 0, 1919, 93);
      const dock = document.createElement("div");
      dock.className = "yard-dock";
      const corner = document.createElement("div");
      corner.className = "hud-new__corner";
      box(corner, 1533, clusterTop, 386, layerHeight - clusterTop);
      dock.append(corner);
      const element = document.createElement("section");
      element.className = "panel";
      element.style.setProperty("--centre-min-height", "560px");
      element.style.setProperty("--centre-min-content", "1");
      Object.defineProperty(element, "offsetWidth", { value: 1208 });
      Object.defineProperty(element, "offsetHeight", { value: shown });
      box(element, 356, 99, 1208, shown);
      const body = document.createElement("div");
      body.className = "panel__body";
      const scroll = document.createElement("div");
      scroll.className = "tab-scroll";
      scroll.style.overflowY = "auto";
      Object.defineProperty(scroll, "clientHeight", { value: 400 });
      Object.defineProperty(scroll, "scrollHeight", { value: 400 + hidden });
      body.append(scroll);
      element.append(body);
      layer.append(dock, element);
      document.body.append(hud, layer);
      return { element, scroll };
    };

    it("counts what its scroll box hides in its content's height", () => {
      const { element } = hatchAt(919, 695, 584, 71);
      expect(contentHeight(element)).toBe(584 + 71);
    });

    it("reaches over the corner cluster rather than scroll when all of it does not fit above (1919x919)", () => {
      const { element } = hatchAt(919, 695, 584, 71);
      centreWindow(element, () => undefined).opened();
      expect(element.style.getPropertyValue("--centre-bottom")).toBe(`${CENTRE_MIN_BOTTOM}px`);
    });

    it("still stops above the cluster where all of it fits there (1920x1080)", () => {
      const { element } = hatchAt(1080, 856, 655, 0);
      centreWindow(element, () => undefined).opened();
      expect(element.style.getPropertyValue("--centre-bottom")).toBe(`${1080 - 856 + CENTRE_DOCK_GAP}px`);
    });

    it("is set for the Hatch tab on a computer only, not on a touch screen", () => {
      const css = read("styles/hatch.css");
      expect(css).toMatch(
        /@media \(min-width: 620\.02px\) and \(min-height: 500\.02px\) and \(pointer: fine\) \{\s*\.overlay__layer > \.panel\.panel--centre\.monsters-screen\[data-tab="hatch"\] \{\s*--centre-min-content: 1;/,
      );
    });
  });

  it("reads the window's minimum width from its CSS and keeps it, over Events", () => {
    const layer = document.createElement("div");
    layer.className = "overlay__layer";
    layer.getBoundingClientRect = () => new DOMRect(0, 0, 1280, 720);
    const dock = document.createElement("div");
    dock.className = "yard-dock";
    const door = document.createElement("button");
    door.getBoundingClientRect = () =>
      new DOMRect(events.left, events.top, events.right - events.left, events.bottom - events.top);
    dock.append(door);
    const element = document.createElement("section");
    element.className = "panel";
    element.style.setProperty("--centre-min-width", "1212px");
    Object.defineProperty(element, "offsetWidth", { value: 1212 });
    element.getBoundingClientRect = () => new DOMRect(34, 115, 1212, 560);
    layer.append(dock, element);
    document.body.append(layer);
    centreWindow(element, () => undefined).opened();
    expect(element.style.maxWidth).toBe("");
  });

  it("lays itself out again when an attribute widens it, though capped it kept its size (900x1000, 9 Nov)", async () => {
    const layer = document.createElement("div");
    layer.className = "overlay__layer";
    layer.getBoundingClientRect = () => new DOMRect(0, 0, 900, 1000);
    const dock = document.createElement("div");
    dock.className = "yard-dock";
    const door = document.createElement("button");
    door.getBoundingClientRect = () => new DOMRect(804, 98, 80, 85);
    dock.append(door);
    const element = document.createElement("section");
    element.className = "panel";
    // The Monsters screen: 760px on most tabs, 868px and never narrowed on Hatch (hatch.css).
    Object.defineProperty(element, "offsetWidth", {
      get: () => (element.dataset["tab"] === "hatch" ? 868 : 760),
    });
    element.getBoundingClientRect = () => new DOMRect(125, 115, 651, 560);
    layer.append(dock, element);
    document.body.append(layer);
    centreWindow(element, () => undefined).opened();
    expect(element.style.maxWidth).toBe(`${900 - 2 * (900 - 804 + CENTRE_SIDE_GAP)}px`);
    element.style.setProperty("--centre-min-width", "1212px");
    element.dataset["tab"] = "hatch";
    await Promise.resolve();
    expect(element.style.maxWidth).toBe("");
  });

  it("hangs the yard's notices under the open window's title bar, not on it", () => {
    expect(css).toContain(
      ".overlay__layer:has(> .panel--centre:not([hidden])) > .yard-notices {\n    top: var(--centre-notice-top,",
    );
  });
});

describe("Middle windows: never smaller than their minimum (tester-41, 9 Nov)", () => {
  /** 1280x720, as measured: Events under the HUD, the dock row along the bottom. */
  const screen = { width: 1280, height: 720 };
  const events = { left: 1196, top: 104, right: 1264, bottom: 190 };
  const mainYard = { left: 24, top: 490, right: 118, bottom: 590 };
  const collect = { left: 840, top: 580, right: 935, bottom: 704 };
  const more = { left: 956, top: 595, right: 1024, bottom: 690 };
  const dock = [events, mainYard, collect, more];
  /** HUD bottom 95 + the plate's 14 + the gap. */
  const top = 95 + 14 + CENTRE_TOP_GAP;

  it("keeps a wide window's minimum width, covering Events rather than squeezing its content", () => {
    // The Hatch tab: 1212px with its frame, all of it needed for one row of slots.
    const fit = fitCentreWindow(screen, 1212, [events], { minWidth: 1212 });
    expect(fit.maxWidth).toBeNull();
    expect(fit.over).toBe(true);
  });

  it("still narrows to clear Events when that leaves it its minimum", () => {
    const fit = fitCentreWindow(screen, 1208, [events], { minWidth: 900 });
    expect(fit.maxWidth).toBe(1280 - 2 * (1280 - events.left + CENTRE_SIDE_GAP));
    expect(fit.over).toBe(false);
  });

  it("narrows only as far as the minimum when Events is too far in", () => {
    const fit = fitCentreWindow(screen, 1208, [events], { minWidth: 1100 });
    expect(fit.maxWidth).toBe(1100);
    expect(fit.over).toBe(true);
  });

  it("stays above the dock when the band holds its minimum height", () => {
    const fit = fitCentreWindow(screen, 700, dock, { top, minHeight: 400 });
    expect(fit.bottom).toBe(720 - collect.top + CENTRE_DOCK_GAP);
    expect(fit.over).toBe(false);
  });

  it("reaches over the dock on a short screen rather than shrink below its minimum", () => {
    // Hatch or Build at 1280x720: the dock leaves ~450px, the window needs 560.
    const fit = fitCentreWindow(screen, 1212, dock, { top, minWidth: 1212, minHeight: 560 });
    expect(fit.bottom).toBe(CENTRE_MIN_BOTTOM);
    expect(fit.over).toBe(true);
  });

  it("stops above the first dock button down that leaves it its minimum", () => {
    // Build at 900x1000: over Collect all, still clear of the Build button under it.
    const tall = { width: 900, height: 1000 };
    const collectAll = { left: 780, top: 720, right: 875, bottom: 840 };
    const buildButton = { left: 780, top: 850, right: 875, bottom: 975 };
    const fit = fitCentreWindow(tall, 868, [collectAll, buildButton], { top, minHeight: 640 });
    expect(fit.bottom).toBe(1000 - buildButton.top + CENTRE_DOCK_GAP);
    expect(fit.over).toBe(true);
  });

  it("has no minimum height without a measured top", () => {
    expect(fitCentreWindow(screen, 1212, dock, { minHeight: 560 }).bottom).toBe(720 - mainYard.top + CENTRE_DOCK_GAP);
  });

  it("gives the Monsters screen, its Hatch tab and Build their minimums in CSS", () => {
    expect(read("styles/monsters.css")).toContain("--centre-min-height: 560px;");
    expect(read("styles/hatch.css")).toContain("--centre-min-width: 1212px;");
    const build = read("styles/build-menu.css");
    expect(build).toContain("--centre-min-width: 1200px;");
    expect(build).toContain("--centre-min-height: 640px;");
  });

  it("lets Build's tiles reflow to fewer columns, never squash", () => {
    const build = read("styles/build-menu.css");
    expect(build).toContain(
      "grid-template-columns: repeat(auto-fill, minmax(max(108px, calc((100% - 4 * var(--space-3)) / 5)), 1fr));",
    );
    // Names never break inside a word: `BuildTileNameCss.test.ts`.
  });

  it("wraps a hatchery's slots rather than sliding sideways when too narrow for one row", () => {
    // At every width since the slim Hatch tab (owner, 15 Nov 2026): no row slides sideways.
    const css = read("styles/hatch.css");
    expect(css).toMatch(/\.hatch-line__slots,\n\.hatch-line__now \{\n {2}display: flex;\n {2}flex-wrap: wrap;/);
    expect(css).not.toMatch(/\.hatch-line__slots,\n\.hatch-line__now \{[^}]*overflow-x: auto;/);
  });
});

describe("Small building cards at the side (owner, 22 Dec 2026)", () => {
  const screen = { width: 1366, height: 768 };
  const board = { left: 1294, top: 90, right: 1366, bottom: 160 };
  const map = { left: 980, top: 688, right: 1060, bottom: 768 };

  it("stands beside the button column, close X clear of it, and at the edge where there is none", () => {
    expect(fitSideWindow(screen, 448, [board, map], "right", { top: 90 }).inset).toBe(72 + CENTRE_SIDE_GAP);
    expect(fitSideWindow(screen, 448, [board, map], "left", { top: 90 }).inset).toBe(SIDE_EDGE_GAP);
  });

  it("stays above the dock buttons under it, not those beside it, unless that is under its minimum", () => {
    expect(fitSideWindow(screen, 448, [board, map], "right", { top: 90, minHeight: 300 }).bottom).toBe(768 - 688 + CENTRE_DOCK_GAP);
    expect(fitSideWindow(screen, 448, [board, map], "left", { top: 90, minHeight: 300 }).bottom).toBe(CENTRE_MIN_BOTTOM);
    expect(fitSideWindow(screen, 448, [board, map], "right", { top: 90, minHeight: 600 }).bottom).toBe(CENTRE_MIN_BOTTOM);
  });

  it("the right, unless that covers the building and the left covers less of it", () => {
    const insets = { left: 20, right: 100 };
    expect(pickSide(1366, 448, insets, { left: 300, right: 420 })).toBe("right");
    expect(pickSide(1366, 448, insets, { left: 700, right: 800 })).toBe("right");
    expect(pickSide(1366, 448, insets, { left: 900, right: 1000 })).toBe("left");
    // A narrow iPad, where both cover some of it: the side that covers less; a tie stays right.
    expect(pickSide(768, 400, insets, { left: 380, right: 480 })).toBe("left");
    expect(pickSide(768, 400, insets, { left: 300, right: 400 })).toBe("right");
  });

  it("the open World chat keeps the left, and with nothing to go by it is the right", () => {
    const layer = document.createElement("div");
    layer.getBoundingClientRect = () => new DOMRect(0, 0, 1366, 768);
    const element = document.createElement("section");
    Object.defineProperty(element, "offsetWidth", { value: 448 });
    layer.append(element);
    document.body.append(layer);
    standAtSide(element, null);
    expect(element.dataset["side"]).toBe("right");
    standAtSide(element, { left: 1100, right: 1200 });
    expect(element.dataset["side"]).toBe("left");
    const chat = document.createElement("section");
    chat.className = "chat-box chat-box--open";
    layer.append(chat);
    standAtSide(element, { left: 1100, right: 1200 });
    expect(element.dataset["side"]).toBe("right");
  });

  it("the CSS stands it at that side on the centred layout only", () => {
    const css = read("styles/ui.css");
    const from = css.indexOf('.panel--centre[data-side="right"]');
    expect(from).toBeGreaterThan(0);
    expect(css.lastIndexOf("@media", from)).toBe(css.lastIndexOf(`@media ${CENTRED_LAYOUT_QUERY}`, from));
  });
});
