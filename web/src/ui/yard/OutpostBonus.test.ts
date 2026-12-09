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
const mount = (model: OutpostBonusModel): OutpostBonus => {
  shown = new OutpostBonus(model);
  document.body.append(shown.element);
  return shown;
};

afterEach(() => {
  shown?.destroy();
  shown = null;
});

describe("which yards show the chips", () => {
  it("the player's own outpost", () => {
    expect(outpostBonusModel(yard())).toEqual(rocks);
  });

  it("not the main yard, the Inferno or someone else's outpost", () => {
    expect(outpostBonusModel(yard({ kind: "main" }))).toBeNull();
    expect(outpostBonusModel(yard({ kind: "inferno" }))).toBeNull();
    expect(outpostBonusModel(yard({ foreign: true }))).toBeNull();
  });
});

describe("the chips", () => {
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
      "Rocks, Building health +10%, Tower damage +10%, Pebbles income +25%. From the land this outpost stands on.",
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
    const land = chips.querySelector(".outpost-bonus__chip--land")!;
    expect(land.querySelector(".outpost-bonus__label")?.textContent).toBe("Rocks");
    expect([...land.querySelectorAll(".icon-amount__value, .res-amount__value")].map((v) => v.textContent)).toEqual([
      "+10%",
      "+10%",
      "+25%",
    ]);
    const height = chips.querySelector(".outpost-bonus__chip--height")!;
    expect(height.querySelector(".icon-amount--loss .icon-amount__value")?.textContent).toBe("−28%");
    expect(chips.querySelector(".outpost-bonus__chip--neighbours .icon-amount__value")?.textContent).toBe("+11%");
  });

  it("open ground says so, with no picture", () => {
    const chips = mount({ land: LandFeature.OPEN, height: 0, neighbours: null }).element;
    const land = chips.querySelector(".outpost-bonus__chip--land")!;
    expect(land.classList.contains("outpost-bonus__chip--open")).toBe(true);
    expect(land.querySelector("img")).toBeNull();
    expect(land.textContent).toContain("Open ground");
  });
});

describe("a tap explains", () => {
  it("opens the tapped chip's explanation only, and shuts on a second tap", () => {
    const chips = mount(rocks);
    const height = chips.element.querySelector<HTMLButtonElement>(".outpost-bonus__chip--height")!;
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

  it("shuts on a tap elsewhere and on Escape", () => {
    const chips = mount(rocks);
    const land = chips.element.querySelector<HTMLButtonElement>(".outpost-bonus__chip--land")!;
    land.click();
    document.body.dispatchEvent(new Event("pointerdown", { bubbles: true }));
    expect(chips.open).toBeNull();

    land.click();
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    expect(chips.open).toBeNull();
  });
});
