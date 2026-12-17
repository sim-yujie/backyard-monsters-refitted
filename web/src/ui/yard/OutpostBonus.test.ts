// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { LandFeature } from "@/game/combat/rules";
import { centreWindow } from "@/ui/centreWindow";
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

/** Opens the bonus rows with a tap on the flag, as a player does. */
const openRows = (chips: OutpostBonus): HTMLButtonElement => {
  const button = chips.element.querySelector<HTMLButtonElement>(".outpost-bonus__button")!;
  button.click();
  return button;
};

describe("a round flag button, no words (bug #99 round 2, owner 14 Dec 2026)", () => {
  it("shows the button alone at first: no header, no rows", () => {
    const chips = mount(rocks);
    const button = chips.element.querySelector<HTMLButtonElement>(".outpost-bonus__button")!;
    expect(button.textContent).toBe("");
    expect(button.getAttribute("aria-label")).toBe("Outpost bonus");
    expect(button.getAttribute("aria-expanded")).toBe("false");
    expect(chips.element.querySelector(".outpost-bonus__toggle")).toBeNull();
    expect(chips.element.querySelector<HTMLElement>(".outpost-bonus__panel")!.hidden).toBe(true);
    expect(chips.expanded).toBe(false);
  });

  it("wears the land's painted icon as a badge; none on open ground", () => {
    expect(mount(rocks).element.querySelectorAll(".outpost-bonus__button .outpost-bonus__badge")).toHaveLength(1);
    shown?.destroy();
    expect(
      mount({ land: LandFeature.OPEN, height: 0, neighbours: null }).element.querySelectorAll(".outpost-bonus__badge"),
    ).toHaveLength(0);
  });

  it("the Classic look's flag in Classic", () => {
    const chips = mount(rocks, { classic: true });
    expect(chips.element.querySelector<HTMLElement>(".outpost-bonus__flag")!.dataset["icon"]).toBe("outpostclassic");
  });

  it("a tap opens the three rows; a second tap shuts them", () => {
    const chips = mount(rocks);
    const button = openRows(chips);
    const panel = chips.element.querySelector<HTMLElement>(".outpost-bonus__panel")!;
    expect(chips.expanded).toBe(true);
    expect(panel.hidden).toBe(false);
    expect(button.getAttribute("aria-expanded")).toBe("true");
    expect(button.getAttribute("aria-controls")).toBe(panel.id);
    expect(panel.querySelectorAll(".outpost-bonus__line")).toHaveLength(3);
    button.click();
    expect(chips.expanded).toBe(false);
    expect(panel.hidden).toBe(true);
  });

  it("shuts on a tap elsewhere and on Escape, focus back on the flag", () => {
    const chips = mount(rocks);
    const button = openRows(chips);
    document.body.dispatchEvent(new Event("pointerdown", { bubbles: true }));
    expect(chips.expanded).toBe(false);

    openRows(chips);
    chips.element.querySelector<HTMLButtonElement>(".outpost-bonus__line--land")!.click();
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    expect(chips.expanded).toBe(false);
    expect(chips.open).toBeNull();
    expect(document.activeElement).toBe(button);
  });

  it("a tap inside it keeps it open", () => {
    const chips = mount(rocks);
    openRows(chips);
    chips.element
      .querySelector(".outpost-bonus__line--height")!
      .dispatchEvent(new Event("pointerdown", { bubbles: true }));
    expect(chips.expanded).toBe(true);
  });
});

describe("a tap explains", () => {
  it("opens the tapped row's explanation only, under the rows, and shuts on a second tap", () => {
    const chips = mount(rocks);
    openRows(chips);
    const height = chips.element.querySelector<HTMLButtonElement>(".outpost-bonus__line--height")!;
    const list = chips.element.querySelector<HTMLElement>(".outpost-bonus__list")!;
    expect(list.hidden).toBe(true);
    expect(list.parentElement).toBe(chips.element.querySelector(".outpost-bonus__panel"));

    height.click();
    expect(list.hidden).toBe(false);
    expect(height.getAttribute("aria-expanded")).toBe("true");
    const cards = [...list.querySelectorAll<HTMLElement>(".outpost-bonus__card")].filter((card) => !card.hidden);
    expect(cards.map((card) => card.dataset["part"])).toEqual(["height"]);
    expect([...cards[0]!.querySelectorAll(".outpost-bonus__row")].map((row) => row.textContent)).toEqual([
      "Tower range+38%",
      "Resource income−28%",
    ]);
    expect(cards[0]!.querySelector(".outpost-bonus__value--loss")?.textContent).toBe("−28%");

    height.click();
    expect(list.hidden).toBe(true);
    expect(chips.open).toBeNull();
    expect(chips.expanded).toBe(true);
  });

  it("a tap on the explanation shuts it and keeps the rows", () => {
    const chips = mount(rocks);
    openRows(chips);
    chips.element.querySelector<HTMLButtonElement>(".outpost-bonus__line--land")!.click();
    chips.element.querySelector<HTMLElement>(".outpost-bonus__list")!.click();
    expect(chips.open).toBeNull();
    expect(chips.expanded).toBe(true);
  });

  it("shutting the rows shuts an open explanation", () => {
    const chips = mount(rocks);
    const button = openRows(chips);
    chips.element.querySelector<HTMLButtonElement>(".outpost-bonus__line--land")!.click();
    expect(chips.open).toBe("land");
    button.click();
    expect(chips.open).toBeNull();
    expect(chips.element.querySelector<HTMLElement>(".outpost-bonus__list")!.hidden).toBe(true);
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
    openRows(panel);
    expect(panel.element.querySelectorAll(".outpost-bonus__line .outpost-bonus__info")).toHaveLength(3);
    panel.element.querySelector<HTMLButtonElement>(".outpost-bonus__line--height")!.click();
    const close = panel.element.querySelector<HTMLButtonElement>('.outpost-bonus__card:not([hidden]) .outpost-bonus__close')!;
    expect(close.getAttribute("aria-label")).toBe("Close: Height +73 m");
    close.click();
    expect(panel.open).toBeNull();
  });
});

describe("a building's window shuts the rows (every building's window centred, 17 Dec 2026)", () => {
  afterEach(() => {
    document.body.replaceChildren();
  });

  it("shuts the rows as a middle window opens, and lets the player open them again over it", () => {
    const chips = new OutpostBonus(rocks);
    document.body.append(chips.element);
    const element = document.createElement("section");
    element.className = "panel building-window";
    document.body.append(element);
    const middle = centreWindow(element, () => undefined);
    openRows(chips);
    middle.opened();
    expect(chips.expanded).toBe(false);
    openRows(chips);
    expect(chips.expanded).toBe(true);
    middle.closed();
    chips.destroy();
  });
});

describe("a building's side panel shuts the rows (bug #99, 13 Dec 2026)", () => {
  /** The yard's overlay layer as YardScene builds it: the corner HUD, then the right dock. */
  const mountYard = (dockFirst = true) => {
    const layer = document.createElement("div");
    layer.className = "overlay__layer";
    const corner = document.createElement("div");
    corner.className = "hud hud--corner";
    const dock = document.createElement("div");
    dock.className = "map-dock map-dock--right";
    layer.append(corner);
    if (dockFirst) layer.append(dock);
    document.body.append(layer);
    const chips = new OutpostBonus(rocks);
    corner.append(chips.element);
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

  it("shuts the rows as a building's panel opens; they stay shut after it shuts", async () => {
    const { dock, chips } = mountYard();
    openRows(chips);
    const side = openPanel(dock);
    await settle();
    expect(chips.expanded).toBe(false);
    side.remove();
    await settle();
    expect(chips.expanded).toBe(false);
  });

  it("the player may open them again beside the panel", async () => {
    const { dock, chips } = mountYard();
    openPanel(dock);
    await settle();
    openRows(chips);
    await settle();
    expect(chips.expanded).toBe(true);
    // Another building's panel in its place shuts them again.
    dock.replaceChildren();
    openPanel(dock);
    await settle();
    expect(chips.expanded).toBe(false);
  });

  it("finds the dock when it is made after the button", async () => {
    const { layer, chips } = mountYard(false);
    openRows(chips);
    const dock = document.createElement("div");
    dock.className = "map-dock map-dock--right";
    layer.append(dock);
    await settle();
    openPanel(dock);
    await settle();
    expect(chips.expanded).toBe(false);
  });

  it("lets go of the dock when it goes", async () => {
    const { dock, chips } = mountYard();
    openRows(chips);
    chips.destroy();
    openPanel(dock);
    await settle();
    expect(chips.expanded).toBe(false);
    expect(chips.element.isConnected).toBe(false);
  });
});

describe("its place (outpost-bonus.css)", () => {
  const css = readFileSync(resolve(__dirname, "../styles/outpost-bonus.css"), "utf8");
  const tips = readFileSync(resolve(__dirname, "../styles/tips.css"), "utf8");
  const skin = readFileSync(resolve(__dirname, "../styles/skin.css"), "utf8");

  it("stands in the row under the top bar, a step after the hourglass, as tall as the \"?\"", () => {
    expect(css).toMatch(
      /--outpost-bonus-left: calc\(var\(--reset-clock-left\) \+ var\(--reset-clock-width\) \+ var\(--space-2\)\);/,
    );
    const rule = /\.hud--corner > \.outpost-bonus \{([^}]*)\}/.exec(css)?.[1] ?? "";
    expect(rule).toContain("top: var(--corner-row-top);");
    expect(rule).toContain("left: var(--outpost-bonus-left);");
    expect(rule).toContain("height: var(--reset-help-size);");
  });

  it("gives a finger 44px on a touch screen", () => {
    expect(css).toMatch(/@media \(pointer: coarse\) \{\s*:root \{\s*--outpost-bonus-hit: max\(44px, var\(--reset-help-size\)\);/);
    const rule = /\.outpost-bonus__button \{([^}]*)\}/.exec(css)?.[1] ?? "";
    expect(rule).toContain("width: var(--outpost-bonus-hit);");
    expect(rule).toContain("height: var(--outpost-bonus-hit);");
  });

  it("wears the round look of the \"?\" and the hourglass, in every skin", () => {
    expect(tips).toContain(":is(.guide-help--float, .reset-clock__button, .outpost-bonus__dome) {");
    expect(skin).toContain(":root[data-skin] :is(.guide-help--float, .reset-clock__button, .outpost-bonus__dome) {");
  });

  it("hangs its rows under the row, as the reset list, never at the top right where the side panels dock", () => {
    const rule = /\.outpost-bonus__panel \{\s*box-sizing[^}]*\}/.exec(css)?.[0] ?? "";
    expect(rule).toContain("top: var(--corner-list-top);");
    expect(rule).toContain("left: var(--corner-row-left);");
    // Only to step away from an upright phone's sheet, never to move a side panel.
    expect(css.match(/map-dock--right/g)).toHaveLength(1);
    expect(css).toMatch(
      /@media \(max-width: 620px\) \{\s*\.overlay__layer:has\(> \.map-dock--right > \*\) > \.hud--corner > \.outpost-bonus \{\s*display: none;/,
    );
    expect(css).not.toMatch(/(^|[\s;{])right: 0;/m);
  });
});
