// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import type { BaseLoadResponse, BuildingData, Resources } from "@/api/types";
import type { PlanNode } from "@/game/yard/planner/placement";
import { Plan } from "@/game/yard/planner/plan";
import { readYard, type Yard } from "@/game/yard/yardModel";
import { wallUpgradePanel } from "./WallUpgradePanel";

/**
 * The batch wall upgrade panel.
 *
 * The arithmetic is `wallBatchPreview`'s and is tested there; what is tested
 * here is the three things the panel decides on its own — which level buttons
 * the yard has earned, what the preview sentence says, and when Confirm is
 * allowed to fire. Those are the rules that stop a player sending a call the
 * server will refuse, so they are worth a DOM.
 *
 * The fixture is the one `summary.test.ts` uses: four blocks at level 1, one
 * already at level 5, a Town Hall whose level the tests vary. Wall 6, at
 * level 2, and the level 1 tower (7) are for the picking tests. A block's four
 * upgrade steps cost 0/10,000, 100,000/100,000, 200,000/200,000 and
 * 400,000/400,000 twigs and pebbles, and level 5 wants Town Hall 6.
 */

const BUILDINGS: readonly BuildingData[] = [
  { id: 1, t: 17, X: 0, Y: 0 },
  { id: 2, t: 17, X: 20, Y: 0 },
  { id: 3, t: 17, X: 40, Y: 0 },
  { id: 4, t: 17, X: 60, Y: 0 },
  { id: 5, t: 17, X: 100, Y: 0, l: 5 },
  { id: 6, t: 17, X: 140, Y: 0, l: 2 },
  { id: 7, t: 20, X: 200, Y: 0 },
];

const yardOf = (resources: Resources, hallLevel: number): Yard =>
  readYard({
    error: 0,
    id: 1,
    baseid: "1",
    basesaveid: 1,
    worldsize: [800, 800],
    currenttime: 1_700_000_000,
    savetime: 1_700_000_000,
    storedata: { ENL: { q: 0 } },
    resources,
    buildingdata: Object.fromEntries(
      [...BUILDINGS, { id: 8, t: 14, X: -300, Y: 0, l: hallLevel }].map((entry) => [
        String(entry.id),
        entry,
      ]),
    ),
    mushrooms: { l: [] },
  } as unknown as BaseLoadResponse);

const RICH = { r1: 10_000_000, r2: 10_000_000, r3: 10_000_000, r4: 10_000_000 };

const nodesOf = (yard: Yard, ids: readonly number[]): PlanNode[] => {
  const plan = Plan.fromYard(yard);
  return ids.map((id) => {
    const node = plan.get(id);
    if (!node) throw new Error(`no node ${id}`);
    return node;
  });
};

interface Harness {
  root: HTMLElement;
  confirm: HTMLButtonElement;
  levels: HTMLButtonElement[];
  onConfirm: ReturnType<typeof vi.fn>;
}

const open = (yard: Yard, ids: readonly number[]): Harness => {
  const onConfirm = vi.fn();
  const container = document.createElement("div");
  document.body.append(container);

  wallUpgradePanel({
    nodes: nodesOf(yard, ids),
    yard,
    onConfirm,
    onClose: () => undefined,
  }).mount(container);

  const levels = [...container.querySelectorAll<HTMLButtonElement>(".planner-walls__level")];
  const confirm = container.querySelector<HTMLButtonElement>(".btn--primary");
  if (!confirm) throw new Error("no confirm button");

  return { root: container, confirm, levels, onConfirm };
};

const levelButton = (harness: Harness, level: number): HTMLButtonElement => {
  const found = harness.levels.find((button) => button.dataset["level"] === String(level));
  if (!found) throw new Error(`no level ${level} button`);
  return found;
};

const text = (harness: Harness, selector: string): string =>
  harness.root.querySelector(selector)?.textContent ?? "";

describe("wallUpgradePanel", () => {
  it("offers level 2 to 5 at any Town Hall level (beta 8)", () => {
    for (const hall of [1, 2, 5]) {
      const harness = open(yardOf(RICH, hall), [1, 2, 3, 4]);
      expect(harness.levels.map((button) => button.dataset["level"])).toEqual(["2", "3", "4", "5"]);
      for (const level of [2, 3, 4, 5]) {
        expect(levelButton(harness, level).disabled, `hall ${hall} level ${level}`).toBe(false);
        expect(levelButton(harness, level).title).not.toContain("Needs Town Hall");
      }
    }
  });

  it("opens on the highest level the selection can be paid for", () => {
    const harness = open(yardOf(RICH, 2), [1, 2, 3, 4]);
    expect(levelButton(harness, 5).getAttribute("aria-pressed")).toBe("true");
    expect(text(harness, ".planner-walls__preview")).toContain("level 5");
    // 10,000 Pebbles pay for one Block to stone and no further.
    const poor = open(yardOf({ r1: 0, r2: 10_000, r3: 0, r4: 0 }, 1), [1]);
    expect(levelButton(poor, 2).getAttribute("aria-pressed")).toBe("true");
  });

  it("says how many walls would change and how many are already there", () => {
    const yard = yardOf(RICH, 10);
    const harness = open(yard, [1, 2, 3, 4, 5, 7]);
    levelButton(harness, 5).click();

    const preview = text(harness, ".planner-walls__preview");
    expect(preview).toContain("4 of 5 walls will go to level 5");
    expect(preview).toContain("1 already at level 5");
  });

  it("groups the selection by the level each wall is at now", () => {
    const harness = open(yardOf(RICH, 10), [1, 2, 3, 4, 5]);
    expect(text(harness, ".planner-walls__held")).toBe(
      "5 walls selected: 4 at level 1, 1 at level 5.",
    );
  });

  it("charges every step and hands the eligible ids to Confirm", () => {
    const harness = open(yardOf(RICH, 10), [1, 2, 3, 4, 5, 7]);
    levelButton(harness, 5).click();

    expect(text(harness, ".planner-walls__costs")).toContain("2,800,000");
    expect(harness.confirm.disabled).toBe(false);

    harness.confirm.click();
    expect(harness.onConfirm).toHaveBeenCalledWith([1, 2, 3, 4], 5);
  });

  it("disables Confirm and marks the row when a resource is short", () => {
    const yard = yardOf({ r1: 10_000_000, r2: 40_000 }, 10);
    const harness = open(yard, [1, 2, 3, 4]);
    levelButton(harness, 5).click();

    const short = harness.root.querySelector(".planner-cost__row--short");
    expect(short?.textContent).toContain("needed — you hold 40,000");
    // No separate shortfall figure: "40,000, 960,000 short" read as one number (owner, 21 Dec).
    expect(short?.textContent).not.toContain("short");
    expect(harness.confirm.disabled).toBe(true);
    expect(harness.confirm.title).toContain("cannot afford");
    harness.confirm.click();
    expect(harness.onConfirm).not.toHaveBeenCalled();
  });

  it("disables Confirm when nothing selected would change", () => {
    const harness = open(yardOf(RICH, 10), [5]);
    levelButton(harness, 5).click();

    expect(text(harness, ".planner-walls__preview")).toContain("Nothing to do");
    expect(harness.confirm.disabled).toBe(true);
  });

  it("says so rather than showing an empty list when no wall is selected", () => {
    const harness = open(yardOf(RICH, 10), [7]);

    expect(text(harness, ".planner-walls__held")).toBe("No walls are selected.");
    expect(text(harness, ".planner-walls__preview")).toBe("Nothing selected is a wall.");
    expect(harness.confirm.disabled).toBe(true);
  });
});

/* ── Upgrade walls' picking mode (owner, 2026-11-04) ───────────────────────── */

describe("wallUpgradePanel picking", () => {
  const pickOpen = (yard: Yard, ids: readonly number[], allIds: readonly number[] = [1, 2, 3, 4, 5]) => {
    const onConfirm = vi.fn();
    const onPick = vi.fn();
    const container = document.createElement("div");
    document.body.append(container);
    const all = nodesOf(yard, allIds);

    const panel = wallUpgradePanel({
      nodes: nodesOf(yard, ids),
      yard,
      onConfirm,
      onClose: () => undefined,
      pick: { allWalls: () => all, onPick, touch: true },
    });
    panel.mount(container);

    const tool = (label: string): HTMLButtonElement => {
      const found = [...container.querySelectorAll<HTMLButtonElement>(".planner-walls__tool")].find(
        (button) => button.textContent === label,
      );
      if (!found) throw new Error(`no ${label} button`);
      return found;
    };
    const confirm = container.querySelector<HTMLButtonElement>(".btn--primary");
    if (!confirm) throw new Error("no confirm button");
    const read = (selector: string): string => container.querySelector(selector)?.textContent ?? "";

    const level = (): string | undefined =>
      container.querySelector<HTMLElement>('.planner-walls__level[aria-pressed="true"]')?.dataset["level"];
    const press = (value: number): void =>
      container.querySelector<HTMLButtonElement>(`.planner-walls__level[data-level="${value}"]`)?.click();

    return { panel, container, onConfirm, onPick, tool, confirm, read, level, press };
  };

  it("says how to pick, with the finger's word on a touch screen", () => {
    const harness = pickOpen(yardOf(RICH, 10), []);
    expect(harness.read(".planner-walls__hint")).toBe("Drag a box over walls, or tap one.");
    expect(harness.read(".planner-walls__held")).toBe("No walls picked yet.");
    expect(harness.read(".planner-walls__preview")).toBe("Pick walls on the yard.");
    expect(harness.confirm.disabled).toBe(true);
    expect(harness.tool("Clear").disabled).toBe(true);
  });

  it("opens one level above the lowest wall, not at the highest the hall allows", () => {
    const harness = pickOpen(yardOf(RICH, 10), [1]);
    expect(harness.level()).toBe("2");
  });

  it("opens one above the lowest wall picked: a level 2 wall offers Level 3", () => {
    const yard = yardOf(RICH, 10);
    const harness = pickOpen(yard, [6], [1, 2, 3, 4, 5, 6]);
    expect(harness.level()).toBe("3");
    expect(harness.read(".planner-walls__preview")).toBe("1 of 1 wall will go to level 3.");
    expect(harness.confirm.disabled).toBe(false);
  });

  it("is not pulled down by a level 1 tower elsewhere in the yard", () => {
    // The scene passes walls only; the panel ignores anything else it is given.
    const yard = yardOf(RICH, 10);
    expect(pickOpen(yard, [], [5, 6, 7]).level()).toBe("3");
    expect(pickOpen(yard, [6, 7], [1, 6, 7]).level()).toBe("3");
  });

  it("moves the level when the pick changes", () => {
    const yard = yardOf(RICH, 10);
    const harness = pickOpen(yard, [6], [1, 2, 3, 4, 5, 6]);
    harness.panel.setNodes(nodesOf(yard, [6, 1]));
    expect(harness.level()).toBe("2");
    harness.panel.setNodes(nodesOf(yard, [6]));
    expect(harness.level()).toBe("3");
  });

  it("keeps a level the player pressed while it still raises a picked wall", () => {
    const yard = yardOf(RICH, 10);
    const harness = pickOpen(yard, [6], [1, 2, 3, 4, 5, 6]);
    harness.press(4);
    harness.panel.setNodes(nodesOf(yard, [6, 1]));
    expect(harness.level()).toBe("4");

    // Level 2 would do nothing for a level 2 wall: the level moves up.
    harness.press(2);
    harness.panel.setNodes(nodesOf(yard, [6]));
    expect(harness.level()).toBe("3");
  });

  it("Select all picks every wall below the level, and Clear picks none", () => {
    const harness = pickOpen(yardOf(RICH, 10), [1]);
    // Wall 5 is already at level 5: raising it to 2 would mean nothing.
    harness.tool("Select all").click();
    expect(harness.onPick).toHaveBeenLastCalledWith([1, 2, 3, 4]);
    harness.tool("Clear").click();
    expect(harness.onPick).toHaveBeenLastCalledWith([]);
  });

  it("follows the pick live, and Confirm carries the count", () => {
    const yard = yardOf(RICH, 10);
    const harness = pickOpen(yard, []);

    harness.panel.setNodes(nodesOf(yard, [1, 2, 5]));
    expect(harness.read(".planner-walls__held")).toBe("3 walls picked: 2 at level 1, 1 at level 5.");
    expect(harness.read(".planner-walls__preview")).toContain("2 of 3 walls will go to level 2");
    expect(harness.confirm.textContent).toBe("Upgrade 2");

    harness.confirm.click();
    expect(harness.onConfirm).toHaveBeenCalledWith([1, 2], 2);
  });

  it("says when the pick costs more than the yard holds, and Affordable trims it", () => {
    // 25,000 pebbles: two level 1 walls at 10,000 each, not four.
    const yard = yardOf({ r1: 0, r2: 25_000 }, 10);
    const harness = pickOpen(yard, [1, 2, 3, 4]);

    // No line under it: the greyed Upgrade says why on a tap (owner, 18 Dec 2026).
    expect(harness.container.querySelector(".planner-walls__note")).toBeNull();
    expect(harness.confirm.title).toContain("Pick fewer, or press Affordable");
    expect(harness.container.querySelector(".planner-cost__row--short")).not.toBeNull();
    expect(harness.confirm.disabled).toBe(true);

    harness.tool("Affordable").click();
    expect(harness.onPick).toHaveBeenLastCalledWith([1, 2]);

    harness.panel.setNodes(nodesOf(yard, [1, 2]));
    expect(harness.confirm.disabled).toBe(false);
    expect(harness.read(".planner-walls__bar-words")).toBe("2 / 2");
  });

  it("shows Affordable pressed, not greyed, while the pick is what it would pick", () => {
    // Owner, 2026-11-19: the grey read as Affordable's selected state and did
    // not match the selected Level button.
    const yard = yardOf({ r1: 0, r2: 25_000 }, 10);
    const harness = pickOpen(yard, [1, 2, 3, 4]);
    const afford = harness.tool("Affordable");
    expect(afford.getAttribute("aria-pressed")).toBe("false");

    harness.panel.setNodes(nodesOf(yard, [1, 2]));
    expect(afford.getAttribute("aria-pressed")).toBe("true");
    expect(afford.disabled).toBe(false);
    expect(afford.title).toBe("Your pick is already all you can afford at level 2.");
    // It takes the same selected rule as the chosen level: the same class
    // pair the stylesheet keys on, and the same attribute.
    expect(afford.matches('.planner-walls__tool[aria-pressed="true"]')).toBe(true);
    expect(harness.level()).toBe("2");
    // Pressing it again changes nothing.
    harness.onPick.mockClear();
    afford.click();
    expect(harness.onPick).not.toHaveBeenCalled();

    // A pick that differs again lets it go.
    harness.panel.setNodes(nodesOf(yard, [1]));
    expect(afford.getAttribute("aria-pressed")).toBe("false");
    afford.click();
    expect(harness.onPick).toHaveBeenLastCalledWith([1, 2]);
  });

  it("leaves Select all and Clear one-shot: no pressed state", () => {
    const harness = pickOpen(yardOf(RICH, 10), [1, 2, 3, 4]);
    expect(harness.tool("Select all").hasAttribute("aria-pressed")).toBe(false);
    expect(harness.tool("Clear").hasAttribute("aria-pressed")).toBe(false);
  });

  it("Affordable with nothing picked picks from every wall", () => {
    const yard = yardOf({ r1: 0, r2: 25_000 }, 10);
    const harness = pickOpen(yard, []);
    harness.tool("Affordable").click();
    expect(harness.onPick).toHaveBeenLastCalledWith([1, 2]);
  });

  it("says so when not even one wall can be paid for", () => {
    const yard = yardOf({ r1: 0, r2: 0 }, 10);
    const harness = pickOpen(yard, [1]);
    const afford = harness.tool("Affordable");
    expect(afford.disabled).toBe(true);
    expect(afford.title).toContain("cannot afford a single wall");
    afford.click();
    expect(harness.onPick).not.toHaveBeenCalled();
  });

  it("greys Select all, with the reason, when the yard cannot pay for every wall", () => {
    const yard = yardOf({ r1: 0, r2: 25_000 }, 10);
    const harness = pickOpen(yard, []);
    const all = harness.tool("Select all");
    expect(all.disabled).toBe(true);
    expect(all.title).toBe("Not enough to raise all 4 walls to level 2.");
    // Affordable is the way in instead.
    expect(harness.tool("Affordable").disabled).toBe(false);
  });

  it("greys a level that would raise none of the picked walls", () => {
    const yard = yardOf(RICH, 10);
    const harness = pickOpen(yard, [6], [1, 2, 3, 4, 5, 6]);
    const two = harness.container.querySelector<HTMLButtonElement>('.planner-walls__level[data-level="2"]')!;
    expect(two.disabled).toBe(true);
    expect(two.title).toBe("Every picked wall is already at level 2 or higher.");
    const three = harness.container.querySelector<HTMLButtonElement>('.planner-walls__level[data-level="3"]')!;
    expect(three.disabled).toBe(false);
  });

  it("puts the level first, then the pick buttons, the cost and Upgrade last", () => {
    const harness = pickOpen(yardOf(RICH, 10), [1]);
    const order = [
      ".planner-walls__levels",
      ".planner-walls__tools",
      ".planner-walls__costs",
      ".planner-walls__actions",
    ].map((selector) => harness.container.querySelector(selector)!);
    for (let index = 1; index < order.length; index += 1) {
      const before = order[index - 1]!;
      expect(before.compareDocumentPosition(order[index]!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    }
    expect([...harness.container.querySelectorAll(".planner-walls__tool")].map((b) => b.textContent)).toEqual([
      "Select all",
      "Affordable",
      "Clear",
    ]);
  });

  it("shows each level's wall and its name on the level button", () => {
    const harness = pickOpen(yardOf(RICH, 10), [1]);
    const button = harness.container.querySelector('.planner-walls__level[data-level="4"]')!;
    expect(button.querySelector(".planner-walls__level-name")?.textContent).toBe("Level 4");
    expect(button.querySelector<HTMLImageElement>("img.planner-walls__level-art")?.src).toBeTruthy();
  });

  it("shows the cost as short figures, red when short, the whole figure in the tooltip", () => {
    const yard = yardOf({ r1: 0, r2: 25_000 }, 10);
    const harness = pickOpen(yard, [1, 2, 3]);
    const chip = harness.container.querySelector<HTMLElement>('.planner-walls__cost[data-key="r2"]')!;
    expect(chip.querySelector(".planner-walls__cost-value")?.textContent).toBe("30K");
    expect(chip.classList.contains("planner-walls__cost--short")).toBe(true);
    expect(chip.title).toContain("30,000");
    expect(chip.title).toBe("30,000 pebbles needed — you hold 25,000");
    // No "Instant" time chip: a wall batch always finishes on payment (owner, 18 Dec).
    expect(harness.container.querySelector(".planner-walls__cost--time")).toBeNull();
  });
});
