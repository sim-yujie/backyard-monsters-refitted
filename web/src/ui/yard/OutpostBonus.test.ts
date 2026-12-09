// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { LandFeature } from "@/game/combat/rules";
import {
  OutpostBonus,
  heightDetail,
  landDetail,
  outpostBonusModel,
  outpostBonusParts,
  type OutpostBonusModel,
} from "./OutpostBonus";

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

  it("no height chip without a height, no neighbours chip without a friend", () => {
    expect(outpostBonusParts({ land: LandFeature.FOREST, height: 0, neighbours: 0 }).map((part) => part.key)).toEqual([
      "land",
    ]);
  });

  it("says what Rocks does in the land table's numbers", () => {
    expect(landDetail(LandFeature.ROCKS)).toBe("Buildings +10% health, towers +10% damage, Pebbles income +25%.");
    expect(landDetail(LandFeature.FOREST)).toBe("Buildings +20% health, towers −10% range, Twigs income +25%.");
    expect(landDetail(LandFeature.OPEN)).toBe("Open ground gives no land bonus.");
  });

  it("says what the height does", () => {
    expect(heightDetail(173)).toBe("Towers reach 38% farther, income 28% lower. Higher ground reaches farther and earns less.");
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
    const chips = mount({ land: LandFeature.OPEN, height: 0, neighbours: 0 }).element;
    const land = chips.querySelector(".outpost-bonus__chip--land")!;
    expect(land.classList.contains("outpost-bonus__chip--open")).toBe(true);
    expect(land.querySelector("img")).toBeNull();
    expect(land.textContent).toContain("Open ground");
  });
});

describe("a tap explains", () => {
  it("opens the list with the tapped chip's row picked, and shuts on a second tap", () => {
    const chips = mount(rocks);
    const height = chips.element.querySelector<HTMLButtonElement>(".outpost-bonus__chip--height")!;
    const list = chips.element.querySelector<HTMLElement>(".outpost-bonus__list")!;
    expect(list.hidden).toBe(true);

    height.click();
    expect(list.hidden).toBe(false);
    expect(height.getAttribute("aria-expanded")).toBe("true");
    expect(list.querySelector(".outpost-bonus__row--picked")?.getAttribute("data-part")).toBe("height");
    expect(list.querySelectorAll(".outpost-bonus__row")).toHaveLength(3);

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
