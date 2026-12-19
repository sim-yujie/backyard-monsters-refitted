// @vitest-environment jsdom
import { existsSync } from "node:fs";
import { afterEach, describe, expect, it } from "vitest";
import {
  offerYardView,
  resetYardViewForTests,
  setYardViewDisconnect,
  yardViewActive,
  yardViewChanged,
} from "@/game/yard/ambient/yardView";
import { BUBBLE_ITEMS, BubbleMenu } from "./BubbleMenu";
import { DAYDREAM_SIDES, DAYDREAM_TAKE, DAYDREAM_TAKES, DAYDREAM_TEXT, DaydreamButton, daydreamArtUrl } from "./DaydreamButton";

afterEach(() => {
  resetYardViewForTests();
  document.body.replaceChildren();
});

describe("Daydream's bubble (owner, 5 Dec 2026)", () => {
  it("is a round dock button named Daydream, in the More fan's list", () => {
    const button = new DaydreamButton();
    expect(button.element.dataset["dock"]).toBe("daydream");
    expect(button.element.querySelector(".yard-dock__label")?.textContent).toBe(DAYDREAM_TEXT.label);
    expect(DAYDREAM_TEXT.label).toBe("Daydream");
    expect(BUBBLE_ITEMS).toContain("daydream");
    // The painted button with its name on the nameplate (owner, 15 Dec 2026), not a line icon.
    expect(button.element.querySelector<HTMLElement>(".yard-dock__disc--painted")!.dataset["art"]).toBe("daydream");
    expect(button.element.querySelector("svg")).toBeNull();
  });

  it("shows only while Daydream can open, following the yard screen", () => {
    const button = new DaydreamButton();
    expect(button.element.hidden).toBe(true);
    let planner = false;
    setYardViewDisconnect(() => {});
    offerYardView({ enter: () => {}, ready: () => !planner });
    expect(button.element.hidden).toBe(false);
    planner = true;
    yardViewChanged();
    expect(button.element.hidden).toBe(true);
    planner = false;
    yardViewChanged();
    expect(button.element.hidden).toBe(false);
  });

  it("a press opens Daydream, and the bubble hides once it is open", () => {
    setYardViewDisconnect(() => {});
    offerYardView({ enter: () => {} });
    const button = new DaydreamButton();
    button.element.click();
    expect(yardViewActive()).toBe(true);
    expect(button.element.hidden).toBe(true);
  });

  it("is gathered into the More fan", () => {
    setYardViewDisconnect(() => {});
    offerYardView({ enter: () => {} });
    const dock = document.createElement("div");
    const right = document.createElement("div");
    dock.append(right);
    document.body.append(dock);
    const button = new DaydreamButton();
    right.append(button.element);
    const menu = new BubbleMenu({ host: right, scope: dock, media: null });
    expect(menu.items).toContain(button.element);
    menu.destroy();
  });

  it("ships every take at every side, and one is picked", () => {
    expect(DAYDREAM_TAKES).toContain(DAYDREAM_TAKE);
    for (const take of DAYDREAM_TAKES) {
      for (const side of DAYDREAM_SIDES) {
        const file = `${process.cwd()}/public${daydreamArtUrl(take, side).replace(/^\/+/, "/")}`;
        expect(existsSync(file), file).toBe(true);
      }
    }
  });
});
