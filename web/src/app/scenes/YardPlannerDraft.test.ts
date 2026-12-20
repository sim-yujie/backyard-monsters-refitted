// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BaseLoadResponse, BuildingData, Layout } from "@/api/types";
import { DRAFT_DELAY_MS, DRAFT_MAX_AGE_MS, draftKey, readDraft, writeDraft, type PlannerDraft } from "@/game/yard/planner/draft";
import { planLoad } from "@/game/yard/planner/layout";
import { Plan } from "@/game/yard/planner/plan";
import type { PlannerSession, PlannerState } from "@/game/yard/planner/PlannerSession";
import { readYard, type Yard } from "@/game/yard/yardModel";
import { YardPlannerDraft } from "./YardPlannerDraft";

/**
 * The planner's unsaved plan from the scene's side (owner, 20 Dec 2026):
 * "Restore it?" on opening, Restore and Discard, cleared by a slot save and
 * an Apply, never kept when it is the yard, and kept when the planner closes.
 */

const BUILDINGS: readonly BuildingData[] = [
  { id: 1, t: 20, X: 0, Y: 0 },
  { id: 2, t: 20, X: 200, Y: 0 },
  { id: 3, t: 17, X: -300, Y: -300 },
];

const yardOf = (buildings: readonly BuildingData[] = BUILDINGS): Yard =>
  readYard({
    error: 0,
    currenttime: 1,
    savetime: 1,
    storedata: { ENL: { q: 0 } },
    buildingdata: Object.fromEntries(buildings.map((entry) => [String(entry.id), entry])),
    mushrooms: { l: [] },
  } as unknown as BaseLoadResponse);

const KEY = draftKey(2503, "main");
const NOW = new Date(2026, 11, 20, 14, 32).getTime();

interface FakeState {
  dirty: boolean;
  previewing: boolean;
  slot: number | null;
  slotName: string;
}

/** Just enough of a session: a real plan, the state the draft reads, and a restore that loads. */
const sessionOf = (yard: Yard) => {
  const plan = Plan.fromYard(yard);
  const state: FakeState = { dirty: false, previewing: false, slot: null, slotName: "" };
  const restore = vi.fn((layout: Layout, slot: number | null, slotName: string) => {
    const result = planLoad(plan, layout);
    plan.setStored(result.lifts, false);
    plan.move(result.entries, false);
    plan.setStored(result.places, false);
    Object.assign(state, { dirty: true, slot, slotName });
    return result;
  });
  const session = { plan, state: () => state as unknown as PlannerState, restore };
  return { plan, state, restore, session: session as unknown as Pick<PlannerSession, "state" | "plan" | "restore"> };
};

const setup = (yard: Yard = yardOf()) => {
  const fake = sessionOf(yard);
  const onRestored = vi.fn();
  let currentYard = yard;
  const draft = new YardPlannerDraft({
    key: KEY,
    session: fake.session,
    yard: () => currentYard,
    dock: document.body,
    onRestored,
    now: () => NOW,
  });
  /** A player's move: the plan changes and is unsaved. */
  const move = (id: number, x: number, y: number) => {
    const node = fake.plan.get(id)!;
    fake.plan.move([{ id, fromX: node.x, fromY: node.y, toX: x, toY: y }], false);
    fake.state.dirty = true;
    draft.changed();
  };
  const setYard = (next: Yard) => {
    currentYard = next;
  };
  return { ...fake, draft, onRestored, move, setYard };
};

const prompt = () => document.body.querySelector<HTMLElement>(".planner-draft");
const click = (selector: string) => document.body.querySelector<HTMLButtonElement>(selector)!.click();

/** A draft with tower 1 at (40, 40) and tower 2 in the drawer. */
const waiting = (at = NOW - 60_000): PlannerDraft => ({
  v: 1,
  at,
  expansion: 0,
  slot: 2,
  slotName: "Ring",
  nodes: [
    [1, 20, 40, 40],
    [3, 17, -300, -300],
  ],
  stored: [[2, 20]],
});

beforeEach(() => {
  localStorage.clear();
  document.body.replaceChildren();
  vi.useFakeTimers();
});
afterEach(() => vi.useRealTimers());

describe("keeping the plan", () => {
  it("keeps a change about two seconds after the player stops, under the player's and yard's key", () => {
    const { draft, move } = setup();
    draft.start();
    expect(prompt()).toBeNull();
    move(1, 40, 40);
    vi.advanceTimersByTime(DRAFT_DELAY_MS - 1);
    expect(localStorage.getItem(KEY)).toBeNull();
    vi.advanceTimersByTime(1);
    expect(readDraft(localStorage, KEY, NOW)?.nodes).toContainEqual([1, 20, 40, 40]);
  });

  it("keeps the last change at once when the planner closes (a disconnect, another yard)", () => {
    const { draft, move } = setup();
    draft.start();
    move(1, 40, 40);
    draft.destroy();
    expect(readDraft(localStorage, KEY, NOW)?.nodes).toContainEqual([1, 20, 40, 40]);
    // Nothing more after that.
    vi.advanceTimersByTime(DRAFT_DELAY_MS * 2);
  });

  it("flush keeps it at once (the page is hidden or closed)", () => {
    const { draft, move } = setup();
    draft.start();
    move(1, 40, 40);
    draft.flush();
    expect(localStorage.getItem(KEY)).not.toBeNull();
  });

  it("a slot save (the plan is clean again) clears the draft at once", () => {
    const { draft, move, state } = setup();
    draft.start();
    move(1, 40, 40);
    draft.flush();
    state.dirty = false;
    draft.changed();
    expect(localStorage.getItem(KEY)).toBeNull();
  });

  it("an Apply drops the draft and keeps nothing more, the planner's close included", () => {
    const { draft, move } = setup();
    draft.start();
    move(1, 40, 40);
    draft.flush();
    draft.drop();
    expect(localStorage.getItem(KEY)).toBeNull();
    draft.destroy();
    vi.advanceTimersByTime(DRAFT_DELAY_MS * 2);
    expect(localStorage.getItem(KEY)).toBeNull();
  });

  it("a plan moved back to where the yard has everything is not kept", () => {
    const { draft, move } = setup();
    draft.start();
    move(1, 40, 40);
    draft.flush();
    move(1, 0, 0);
    draft.flush();
    expect(localStorage.getItem(KEY)).toBeNull();
  });

  it("a layout preview does not write over the draft", () => {
    const { draft, move, state, plan } = setup();
    draft.start();
    move(1, 40, 40);
    draft.flush();
    state.previewing = true;
    plan.move([{ id: 2, fromX: 200, fromY: 0, toX: 280, toY: 280 }], false);
    draft.flush();
    expect(readDraft(localStorage, KEY, NOW)?.nodes).toContainEqual([2, 20, 200, 0]);
  });

  it("full storage fails quietly and the planner goes on", () => {
    const fake = sessionOf(yardOf());
    const full = {
      length: 0,
      key: () => null,
      getItem: () => null,
      setItem: () => {
        throw new DOMException("full", "QuotaExceededError");
      },
      removeItem: () => undefined,
    } as unknown as Storage;
    const draft = new YardPlannerDraft({
      key: KEY,
      session: fake.session,
      yard: () => yardOf(),
      dock: document.body,
      onRestored: vi.fn(),
      storage: () => full,
    });
    expect(() => draft.start()).not.toThrow();
    fake.plan.move([{ id: 1, fromX: 0, fromY: 0, toX: 40, toY: 40 }], false);
    fake.state.dirty = true;
    expect(() => {
      draft.changed();
      vi.advanceTimersByTime(DRAFT_DELAY_MS);
      draft.flush();
      draft.destroy();
    }).not.toThrow();
    expect(document.body.querySelector(".error, .notice--error")).toBeNull();
  });
});

describe("coming back: Restore it?", () => {
  it("asks with the time the plan was kept, Restore and Discard, and no close", () => {
    writeDraft(localStorage, KEY, waiting());
    const { draft } = setup();
    draft.start();
    expect(draft.asking).toBe(true);
    const time = new Date(NOW - 60_000).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })
      .replace(/\s/g, "\u00a0");
    expect(prompt()?.textContent).toContain(`You have an unsaved plan from ${time}. Restore it?`);
    expect(prompt()?.querySelector(".planner-draft__restore")?.textContent).toBe("Restore");
    expect(prompt()?.querySelector(".planner-draft__discard")?.textContent).toBe("Discard");
    expect(prompt()?.querySelector('[aria-label="Close"]')).toBeNull();
  });

  it("Restore puts the plan back exactly: positions, the drawer and the slot", () => {
    writeDraft(localStorage, KEY, waiting());
    const { draft, plan, restore, onRestored } = setup();
    draft.start();
    click(".planner-draft__restore");
    expect(restore).toHaveBeenCalledTimes(1);
    expect(restore.mock.calls[0]![1]).toBe(2);
    expect(restore.mock.calls[0]![2]).toBe("Ring");
    expect([plan.get(1)!.x, plan.get(1)!.y]).toEqual([40, 40]);
    expect(plan.storedIds()).toEqual([2]);
    expect(prompt()).toBeNull();
    expect(onRestored).toHaveBeenCalledTimes(1);
    // Still unsaved, so still kept.
    expect(readDraft(localStorage, KEY, NOW)?.stored).toEqual([[2, 20]]);
  });

  it("Discard deletes the draft and changes nothing", () => {
    writeDraft(localStorage, KEY, waiting());
    const { draft, plan, restore } = setup();
    draft.start();
    click(".planner-draft__discard");
    expect(restore).not.toHaveBeenCalled();
    expect(localStorage.getItem(KEY)).toBeNull();
    expect([plan.get(1)!.x, plan.get(1)!.y]).toEqual([0, 0]);
    expect(prompt()).toBeNull();
  });

  it("the open plan never writes over the draft while the question waits", () => {
    writeDraft(localStorage, KEY, waiting());
    const { draft, state } = setup();
    draft.start();
    // The planner's first refresh: a clean plan.
    draft.changed();
    vi.advanceTimersByTime(DRAFT_DELAY_MS);
    draft.flush();
    expect(readDraft(localStorage, KEY, NOW)?.nodes).toContainEqual([1, 20, 40, 40]);
    // Edits behind the question do not either.
    state.dirty = true;
    draft.changed();
    vi.advanceTimersByTime(DRAFT_DELAY_MS);
    expect(readDraft(localStorage, KEY, NOW)?.nodes).toContainEqual([1, 20, 40, 40]);
    // Closing the planner without an answer keeps it for next time.
    draft.destroy();
    expect(readDraft(localStorage, KEY, NOW)?.slotName).toBe("Ring");
  });

  it("a draft that is the yard as it stands is not offered, and goes", () => {
    writeDraft(localStorage, KEY, {
      ...waiting(),
      nodes: [
        [1, 20, 0, 0],
        [2, 20, 200, 0],
        [3, 17, -300, -300],
      ],
      stored: [],
    });
    const { draft } = setup();
    draft.start();
    expect(prompt()).toBeNull();
    expect(localStorage.getItem(KEY)).toBeNull();
  });

  it("a draft past seven days is not offered", () => {
    writeDraft(localStorage, KEY, waiting(NOW - DRAFT_MAX_AGE_MS - 1));
    const { draft } = setup();
    draft.start();
    expect(prompt()).toBeNull();
    expect(localStorage.getItem(KEY)).toBeNull();
  });

  it("another player's draft on this browser is not offered, and stays theirs", () => {
    const theirs = draftKey(9999, "main");
    writeDraft(localStorage, theirs, waiting());
    const { draft } = setup();
    draft.start();
    expect(prompt()).toBeNull();
    expect(localStorage.getItem(theirs)).not.toBeNull();
  });

  it("a yard that changed since: what is gone is skipped, what was built since keeps its place", () => {
    // Tower 2 was sold, and a new tower 4 built where nothing in the draft goes.
    writeDraft(localStorage, KEY, { ...waiting(), stored: [], nodes: [[1, 20, 40, 40], [2, 20, 280, 280], [3, 17, -300, -300]] });
    const changed = yardOf([
      { id: 1, t: 20, X: 0, Y: 0 },
      { id: 3, t: 17, X: -300, Y: -300 },
      { id: 4, t: 20, X: -200, Y: 200 },
    ]);
    const { draft, plan, onRestored } = setup(changed);
    draft.start();
    click(".planner-draft__restore");
    expect([plan.get(1)!.x, plan.get(1)!.y]).toEqual([40, 40]);
    expect(plan.get(2)).toBeUndefined();
    expect([plan.get(4)!.x, plan.get(4)!.y]).toEqual([-200, 200]);
    expect(plan.validate().valid).toBe(true);
    const result = onRestored.mock.calls[0]![0] as ReturnType<typeof planLoad>;
    expect(result.missing.map((entry) => entry.id)).toEqual([2]);
  });
});
