// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { LandFeature } from "@/game/combat/rules";
import { OutpostBonus, outpostBonusModel, outpostBonusParts, partSentence, type OutpostBonusModel } from "./OutpostBonus";

const rocks: OutpostBonusModel = { land: LandFeature.ROCKS, height: 173, neighbours: 3 };

const yard = (extra: Partial<Parameters<typeof outpostBonusModel>[0]> = {}) => ({
  kind: "outpost" as const,
  foreign: false,
  landFeature: LandFeature.ROCKS,
  cellHeight: 173,
  cellNeighbours: 3,
  ...extra,
});

let shown: OutpostBonus | null = null;
const mount = (model: OutpostBonusModel, options: ConstructorParameters<typeof OutpostBonus>[1] = {}): OutpostBonus => {
  shown = new OutpostBonus(model, options);
  document.body.append(shown.element);
  return shown;
};

afterEach(() => {
  shown?.destroy();
  shown = null;
});

describe("which yards show the panel", () => {
  it("the player's own outpost", () => {
    expect(outpostBonusModel(yard())).toEqual(rocks);
  });

  it("not the main yard, the Inferno or someone else's outpost", () => {
    expect(outpostBonusModel(yard({ kind: "main" }))).toBeNull();
    expect(outpostBonusModel(yard({ kind: "inferno" }))).toBeNull();
    expect(outpostBonusModel(yard({ foreign: true }))).toBeNull();
  });
});

describe("the rows", () => {
  it("land, height and neighbours, in that order", () => {
    expect(outpostBonusParts(rocks).map((part) => part.key)).toEqual(["land", "height", "neighbours"]);
  });

  it("no height chip without a height; no neighbours chip with the bonus off", () => {
    expect(outpostBonusParts({ land: LandFeature.FOREST, height: 0, neighbours: null }).map((part) => part.key)).toEqual([
      "land",
    ]);
  });

  it("a neighbours chip at 0% when the bonus is on and no friend is next to it", () => {
    const parts = outpostBonusParts({ land: LandFeature.FOREST, height: 120, neighbours: 0 });
    expect(parts.map((part) => part.key)).toEqual(["land", "height", "neighbours"]);
    expect(parts[2]!.stats.map((stat) => stat.pct)).toEqual([0]);
    expect(parts[2]!.note).toContain("None of your own yards");
  });

  it("says what Rocks does in the land table's numbers, each with its words", () => {
    expect(partSentence(outpostBonusParts(rocks)[0]!)).toBe(
      "Rocks, Building health +10%, Tower damage +10%, Pebbles income +25%.",
    );
    const forest = outpostBonusParts({ land: LandFeature.FOREST, height: 0, neighbours: null })[0]!;
    expect(forest.stats.map((stat) => [stat.words, stat.pct])).toEqual([
      ["Building health", 20],
      ["Tower range", -10],
      ["Twigs income", 25],
    ]);
    expect(outpostBonusParts({ land: LandFeature.OPEN, height: 0, neighbours: null })[0]!.note).toBe(
      "Open ground gives no land bonus.",
    );
  });

  it("says what the height does", () => {
    expect(partSentence(outpostBonusParts(rocks)[1]!)).toBe(
      "Height +73 m, Tower range +38%, Resource income −28%. Higher ground: towers reach farther, income is lower.",
    );
  });

  it("explains the neighbours' one number as both health and damage", () => {
    expect(partSentence(outpostBonusParts(rocks)[2]!)).toBe(
      "Neighbours, Building health +11%, Tower damage +11%. 3 of your own yards are next to this one.",
    );
  });

  it("shows painted numbers, green for a gain and red for a loss", () => {
    const chips = mount(rocks).element;
    const land = chips.querySelector(".outpost-bonus__line--land")!;
    expect(land.querySelector(".outpost-bonus__label")?.textContent).toBe("Rocks");
    expect([...land.querySelectorAll(".icon-amount__value, .res-amount__value")].map((v) => v.textContent)).toEqual([
      "+10%",
      "+10%",
      "+25%",
    ]);
    const height = chips.querySelector(".outpost-bonus__line--height")!;
    expect(height.querySelector(".icon-amount--loss .icon-amount__value")?.textContent).toBe("−28%");
    expect(chips.querySelector(".outpost-bonus__line--neighbours .icon-amount__value")?.textContent).toBe("+11%");
  });

  it("open ground says so, with no picture", () => {
    const chips = mount({ land: LandFeature.OPEN, height: 0, neighbours: null }).element;
    const land = chips.querySelector(".outpost-bonus__line--land")!;
    expect(land.classList.contains("outpost-bonus__line--open")).toBe(true);
    expect(land.querySelector("img")).toBeNull();
    expect(land.textContent).toContain("Open ground");
  });
});

describe("a tap explains", () => {
  it("opens the tapped chip's explanation only, and shuts on a second tap", () => {
    const chips = mount(rocks);
    const height = chips.element.querySelector<HTMLButtonElement>(".outpost-bonus__line--height")!;
    const list = chips.element.querySelector<HTMLElement>(".outpost-bonus__list")!;
    expect(list.hidden).toBe(true);

    height.click();
    expect(list.hidden).toBe(false);
    expect(height.getAttribute("aria-expanded")).toBe("true");
    const shown = [...list.querySelectorAll<HTMLElement>(".outpost-bonus__card")].filter((card) => !card.hidden);
    expect(shown.map((card) => card.dataset["part"])).toEqual(["height"]);
    expect([...shown[0]!.querySelectorAll(".outpost-bonus__row")].map((row) => row.textContent)).toEqual([
      "Tower range+38%",
      "Resource income−28%",
    ]);
    expect(shown[0]!.querySelector(".outpost-bonus__value--loss")?.textContent).toBe("−28%");

    height.click();
    expect(list.hidden).toBe(true);
    expect(chips.open).toBeNull();
  });

  it("shuts on a tap elsewhere, on Escape and on a tap on itself", () => {
    const chips = mount(rocks);
    const land = chips.element.querySelector<HTMLButtonElement>(".outpost-bonus__line--land")!;
    land.click();
    document.body.dispatchEvent(new Event("pointerdown", { bubbles: true }));
    expect(chips.open).toBeNull();

    land.click();
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    expect(chips.open).toBeNull();

    land.click();
    chips.element.querySelector<HTMLElement>(".outpost-bonus__list")!.click();
    expect(chips.open).toBeNull();
  });
});

describe("one panel that folds", () => {
  it("open: the header and three rows; folded: the header alone", () => {
    const panel = mount(rocks);
    const toggle = panel.element.querySelector<HTMLButtonElement>(".outpost-bonus__toggle")!;
    const body = panel.element.querySelector<HTMLElement>(".outpost-bonus__body")!;
    expect(panel.element.querySelectorAll(".outpost-bonus__panel")).toHaveLength(1);
    expect(toggle.textContent).toBe("Outpost bonus");
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    expect(body.hidden).toBe(false);
    expect(body.querySelectorAll(".outpost-bonus__line")).toHaveLength(3);

    toggle.click();
    expect(panel.collapsed).toBe(true);
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(body.hidden).toBe(true);

    toggle.click();
    expect(panel.collapsed).toBe(false);
    expect(body.hidden).toBe(false);
  });

  it("starts folded when the account says so", () => {
    const panel = mount(rocks, { collapsed: true });
    expect(panel.collapsed).toBe(true);
    expect(panel.element.querySelector<HTMLElement>(".outpost-bonus__body")!.hidden).toBe(true);
  });

  it("tells each fold and unfold the player makes, and only those", () => {
    const told: boolean[] = [];
    const panel = mount(rocks, { collapsed: true, onCollapse: (collapsed) => told.push(collapsed) });
    expect(told).toEqual([]);
    const toggle = panel.element.querySelector<HTMLButtonElement>(".outpost-bonus__toggle")!;
    toggle.click();
    toggle.click();
    expect(told).toEqual([false, true]);
  });

  it("folding shuts an open explanation", () => {
    const panel = mount(rocks);
    panel.element.querySelector<HTMLButtonElement>(".outpost-bonus__line--land")!.click();
    expect(panel.open).toBe("land");
    panel.element.querySelector<HTMLButtonElement>(".outpost-bonus__toggle")!.click();
    expect(panel.open).toBeNull();
    expect(panel.element.querySelector<HTMLElement>(".outpost-bonus__list")!.hidden).toBe(true);
  });
});

describe("round 3's fixes", () => {
  it("open ground says it in one phrase", () => {
    const panel = mount({ land: LandFeature.OPEN, height: 0, neighbours: null });
    expect(panel.element.querySelector(".outpost-bonus__line--land .outpost-bonus__label")?.textContent).toBe(
      "Open ground · no bonus",
    );
  });

  it("the neighbours row shows the heart and the claw beside its one number", () => {
    const panel = mount(rocks);
    const icons = [...panel.element.querySelectorAll<HTMLElement>(".outpost-bonus__line--neighbours .outpost-bonus__pair > *")];
    expect(icons.map((icon) => icon.dataset["icon"] ?? icon.getAttribute("data-name") ?? icon.className)).toHaveLength(2);
  });

  it("every row ends in the small i, and an explanation has its own close", () => {
    const panel = mount(rocks);
    expect(panel.element.querySelectorAll(".outpost-bonus__line .outpost-bonus__info")).toHaveLength(3);
    panel.element.querySelector<HTMLButtonElement>(".outpost-bonus__line--height")!.click();
    const close = panel.element.querySelector<HTMLButtonElement>('.outpost-bonus__card:not([hidden]) .outpost-bonus__close')!;
    expect(close.getAttribute("aria-label")).toBe("Close: Height +73 m");
    close.click();
    expect(panel.open).toBeNull();
  });
});

describe("the yard's notices keep off the panel (layout check, 9 Dec 2026)", () => {
  const box = (left: number, top: number, right: number, bottom: number) =>
    ({ left, top, right, bottom, width: right - left, height: bottom - top, x: left, y: top, toJSON: () => ({}) }) as DOMRect;

  const mount = () => {
    const layer = document.createElement("div");
    layer.className = "overlay__layer";
    const notices = document.createElement("div");
    notices.className = "map-dock map-dock--top-centre yard-notices";
    const corner = document.createElement("div");
    corner.className = "hud hud--corner";
    layer.append(corner, notices);
    document.body.append(layer);
    const chips = new OutpostBonus(rocks);
    corner.append(chips.element);
    const panel = chips.element.querySelector<HTMLElement>(".outpost-bonus__panel")!;
    layer.getBoundingClientRect = () => box(0, 0, 390, 844);
    panel.getBoundingClientRect = () => box(106, 126, 376, 323);
    return { layer, notices, chips };
  };

  afterEach(() => {
    document.body.replaceChildren();
  });

  it("hangs the notices under the panel where their column crosses it (an upright phone)", () => {
    const { layer, notices, chips } = mount();
    notices.getBoundingClientRect = () => box(16, 72, 374, 72);
    window.dispatchEvent(new Event("resize"));
    expect(layer.style.getPropertyValue("--outpost-bonus-bottom")).toBe("323px");
    chips.destroy();
    expect(layer.style.getPropertyValue("--outpost-bonus-bottom")).toBe("");
  });

  it("leaves them where they were when the two are side by side (a wide screen)", () => {
    const { layer, notices, chips } = mount();
    notices.getBoundingClientRect = () => box(16, 72, 100, 72);
    window.dispatchEvent(new Event("resize"));
    expect(layer.style.getPropertyValue("--outpost-bonus-bottom")).toBe("");
    chips.destroy();
  });
});

describe("a building's side panel folds the panel for a while (bug #99, 13 Dec 2026)", () => {
  const box = (left: number, top: number, right: number, bottom: number) =>
    ({ left, top, right, bottom, width: right - left, height: bottom - top, x: left, y: top, toJSON: () => ({}) }) as DOMRect;

  /** The yard's overlay layer as YardScene builds it: the corner HUD, then the right dock. */
  const mountYard = (options: ConstructorParameters<typeof OutpostBonus>[1] = {}, dockFirst = true) => {
    const layer = document.createElement("div");
    layer.className = "overlay__layer";
    const corner = document.createElement("div");
    corner.className = "hud hud--corner";
    const dock = document.createElement("div");
    dock.className = "map-dock map-dock--right";
    layer.append(corner);
    if (dockFirst) layer.append(dock);
    document.body.append(layer);
    const chips = new OutpostBonus(rocks, options);
    corner.append(chips.element);
    const panel = chips.element.querySelector<HTMLElement>(".outpost-bonus__panel")!;
    layer.getBoundingClientRect = () => box(0, 0, 1366, 768);
    panel.getBoundingClientRect = () => box(1028, 94, 1348, 247);
    window.dispatchEvent(new Event("resize"));
    return { layer, dock, chips };
  };

  const openPanel = (dock: HTMLElement): HTMLElement => {
    const side = document.createElement("section");
    side.className = "panel map-panel building-panel";
    dock.append(side);
    return side;
  };

  /** MutationObserver calls back after the task: let it. */
  const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

  afterEach(() => {
    document.body.replaceChildren();
  });

  it("folds to its header while a building's panel is open, and opens again as it shuts", async () => {
    const told: boolean[] = [];
    const { dock, chips } = mountYard({ onCollapse: (collapsed) => told.push(collapsed) });
    expect(chips.collapsed).toBe(false);
    const side = openPanel(dock);
    await settle();
    expect(chips.collapsed).toBe(true);
    side.remove();
    await settle();
    expect(chips.collapsed).toBe(false);
    // A fold of a moment, not the player's: nothing kept on the account.
    expect(told).toEqual([]);
  });

  it("stays folded after the panel shuts when the player had folded it", async () => {
    const { dock, chips } = mountYard({ collapsed: true });
    const side = openPanel(dock);
    await settle();
    side.remove();
    await settle();
    expect(chips.collapsed).toBe(true);
  });

  it("the player may open it again beside the panel; then it stays open", async () => {
    const told: boolean[] = [];
    const { dock, chips } = mountYard({ onCollapse: (collapsed) => told.push(collapsed) });
    const side = openPanel(dock);
    await settle();
    chips.element.querySelector<HTMLButtonElement>(".outpost-bonus__toggle")!.click();
    expect(chips.collapsed).toBe(false);
    expect(told).toEqual([false]);
    // Another building's panel in its place: the player's choice holds.
    side.remove();
    openPanel(dock);
    await settle();
    expect(chips.collapsed).toBe(false);
  });

  it("finds the dock when it is made after the panel", async () => {
    const { layer, chips } = mountYard({}, false);
    const dock = document.createElement("div");
    dock.className = "map-dock map-dock--right";
    layer.append(dock);
    await settle();
    openPanel(dock);
    await settle();
    expect(chips.collapsed).toBe(true);
  });

  it("tells the layer where it ends, for the side panel to dock under it", () => {
    const { layer, chips } = mountYard();
    expect(layer.style.getPropertyValue("--outpost-bonus-end")).toBe("247px");
    chips.destroy();
    expect(layer.style.getPropertyValue("--outpost-bonus-end")).toBe("");
  });

  it("lets go of the dock when it goes", async () => {
    const { dock, chips } = mountYard();
    chips.destroy();
    openPanel(dock);
    await settle();
    expect(chips.collapsed).toBe(false);
  });
});
