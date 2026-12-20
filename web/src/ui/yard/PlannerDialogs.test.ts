// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { MissReason } from "@/game/yard/planner/layout";
import {
  applyPanel,
  describeLoadProblems,
  didNotFitPanel,
  draftPanel,
  type ApplyPanelOptions,
} from "./PlannerDialogs";

/**
 * The Apply dialog and the "did not fit" list.
 *
 * Apply only moves buildings: per-building upgrade planning was removed on
 * 2026-11-03 (owner: there should be no way to queue upgrades at once). A
 * load into a smaller yard still has to name *which* building stayed put and
 * why (issue #17).
 */

const mount = (over: Partial<ApplyPanelOptions> = {}): {
  element: HTMLElement;
  fired: ApplyPanelOptions;
} => {
  const container = document.createElement("div");
  document.body.append(container);
  const fired: ApplyPanelOptions = {
    moved: 42,
    slotName: null,
    dirty: false,
    onConfirm: vi.fn(),
    onClose: vi.fn(),
    ...over,
  };
  return { element: applyPanel(fired).mount(container).element, fired };
};

const text = (element: HTMLElement): string => element.textContent ?? "";

const applyButton = (element: HTMLElement): HTMLButtonElement =>
  [...element.querySelectorAll<HTMLButtonElement>("button")].find(
    (button) => button.textContent === "Apply",
  )!;

const saveCheck = (element: HTMLElement): HTMLLabelElement | null =>
  element.querySelector<HTMLLabelElement>(".planner-apply__check");

describe("the Apply dialog", () => {
  it("says how many buildings will move, and nothing about upgrades", () => {
    const { element } = mount({ moved: 3 });
    expect(element.querySelector(".planner-apply__heading")?.textContent).toBe("3 buildings will move.");
    expect(text(element)).not.toMatch(/upgrade/i);
    expect(element.querySelector(".planner-apply__list")).toBeNull();
    expect(element.querySelectorAll(".planner-apply__check")).toHaveLength(1);
  });

  it("reads singular for one building, and plainly for none", () => {
    expect(text(mount({ moved: 1 }).element)).toContain("1 building will move.");
    expect(text(mount({ moved: 0 }).element)).toContain("Nothing will move.");
  });

  it("offers to save first only when a dirty slot is loaded", () => {
    const loaded = mount({ slotName: "Turtle", dirty: true });
    const save = saveCheck(loaded.element);
    expect(save?.hidden).toBe(false);
    expect(save?.textContent).toContain("Turtle");
    expect(save?.querySelector("input")?.checked).toBe(true);

    expect(saveCheck(mount({ slotName: "Turtle", dirty: false }).element)?.hidden).toBe(true);
    expect(saveCheck(mount({ slotName: null, dirty: true }).element)?.hidden).toBe(true);
  });

  it("passes the save choice through on Confirm", () => {
    const loaded = mount({ slotName: "Turtle", dirty: true });
    applyButton(loaded.element).click();
    expect(loaded.fired.onConfirm).toHaveBeenCalledWith({ saveFirst: true });

    const unticked = mount({ slotName: "Turtle", dirty: true });
    saveCheck(unticked.element)!.querySelector("input")!.checked = false;
    applyButton(unticked.element).click();
    expect(unticked.fired.onConfirm).toHaveBeenCalledWith({ saveFirst: false });

    const clean = mount();
    applyButton(clean.element).click();
    expect(clean.fired.onConfirm).toHaveBeenCalledWith({ saveFirst: false });
  });
});

describe("the load banner", () => {
  const problems = (over: Partial<Parameters<typeof describeLoadProblems>[0]> = {}) =>
    describeLoadProblems({
      name: "Turtle",
      layoutExpansion: 4,
      yardExpansion: 4,
      cleared: 0,
      didNotFit: 0,
      didNotFitStored: 0,
      missing: 0,
      ...over,
    });

  it("says where the buildings built since the layout went", () => {
    expect(problems({ cleared: 60 })).toBe(
      "“Turtle”: 60 buildings built since this layout are in Stored. Place them before Apply.",
    );
    expect(problems({ cleared: 1 })).toContain("1 building built since this layout is in Stored.");
  });

  it("a restored unsaved plan is a plan, not a layout (owner, 20 Dec 2026)", () => {
    expect(problems({ name: "Your unsaved plan", noun: "plan", cleared: 1 })).toBe(
      "“Your unsaved plan”: 1 building built since this plan is in Stored. Place them before Apply.",
    );
  });

  it("names the layout's expansion and the player's own when the plot is the reason", () => {
    expect(problems({ yardExpansion: 2, didNotFit: 5, didNotFitStored: 2 })).toBe(
      "“Turtle” was made for expansion 4 and you are at 2. 2 saved buildings did not fit and are in Stored. 5 saved buildings did not fit and stayed where they stood. Place them before Apply.",
    );
  });

  it("drops the comparison when the plot is not the reason", () => {
    expect(problems({ didNotFit: 7 })).toBe("“Turtle”: 7 saved buildings did not fit and stayed where they stood.");
    expect(problems({ yardExpansion: 2, cleared: 3 })).not.toContain("you are at");
  });

  it("counts missing buildings as well", () => {
    expect(problems({ missing: 2 })).toBe("“Turtle”: 2 saved buildings are no longer in this yard.");
  });

  it("says nothing when the load did everything the layout asked", () => {
    expect(problems()).toBeNull();
  });

  it("reads singular for one of each", () => {
    const message = problems({ didNotFit: 1, didNotFitStored: 1, missing: 1 });
    expect(message).toContain("1 saved building did not fit and stayed where it stood.");
    expect(message).toContain("1 saved building did not fit and is in Stored.");
    expect(message).toContain("1 saved building is no longer in this yard.");
  });
});

describe("what a load could not place", () => {
  it("names each building, its reason, where it is now and both expansions", () => {
    const container = document.createElement("div");
    document.body.append(container);
    const onShow = vi.fn();

    const panel = didNotFitPanel({
      misses: [
        { id: 7, type: 20, reason: MissReason.BOUNDS, stored: true },
        { id: 9, type: 17, reason: MissReason.BLOCKED, stored: false },
      ],
      layoutExpansion: 4,
      yardExpansion: 2,
      onShow,
      onClose: vi.fn(),
    }).mount(container);

    const body = panel.element.textContent ?? "";
    expect(body).toContain("made for expansion 4 and you are at 2");
    expect(body).toContain("Cannon Tower — outside your yard at its current size, in Stored");
    expect(body).toContain("Block — its spot is taken");
    expect(body).toContain("Place the ones in Stored before Apply.");

    // Only the one still on the plot can be shown.
    const show = panel.element.querySelectorAll<HTMLButtonElement>(".planner-misfits__show");
    expect(show).toHaveLength(1);
    show[0]?.click();
    expect(onShow).toHaveBeenCalledWith(9);
  });

  it("leaves the expansion clause out when the plot is not the reason", () => {
    const container = document.createElement("div");
    document.body.append(container);

    const panel = didNotFitPanel({
      misses: [{ id: 9, type: 17, reason: MissReason.BLOCKED, stored: false }],
      layoutExpansion: 6,
      yardExpansion: 6,
      onShow: vi.fn(),
      onClose: vi.fn(),
    }).mount(container);

    expect(panel.element.textContent).not.toContain("made for expansion");
    expect(panel.element.textContent).toContain("1 saved building did not fit.");
  });
});

describe("the unsaved plan's question (owner, 20 Dec 2026)", () => {
  it("asks with the time, has Restore and Discard and no close", () => {
    const onRestore = vi.fn();
    const onDiscard = vi.fn();
    const panel = draftPanel({ when: "14:32", onRestore, onDiscard }).mount(document.body);
    expect(panel.element.textContent).toContain("You have an unsaved plan from 14:32. Restore it?");
    expect(panel.element.querySelector('[aria-label="Close"]')).toBeNull();
    panel.element.querySelector<HTMLButtonElement>(".planner-draft__restore")!.click();
    panel.element.querySelector<HTMLButtonElement>(".planner-draft__discard")!.click();
    expect(onRestore).toHaveBeenCalledTimes(1);
    expect(onDiscard).toHaveBeenCalledTimes(1);
    panel.close();
  });
});
