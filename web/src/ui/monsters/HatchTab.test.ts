// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi, type Mock } from "vitest";
import type { BaseLoadResponse, BuildingData, YardResponse } from "@/api/types";
import { yardApi, type YardApi } from "@/api/yard";
import type { HatcheryActions } from "@/api/yardHatchery";
import { monsterStat } from "@/game/combat/rules";
import type { HatcheryMarks } from "@/game/yard/YardHatchMarks";
import { YardStore, type YardActionResult } from "@/game/yard/YardStore";
import type { Notices } from "@/ui/maproom/Notices";
import { HOLD_DELAY_MS } from "@/ui/QuantityStepper";
import { spokenText } from "@/ui/resourceIcon";
import { resetWeekend, setWeekend } from "@/game/weekend";
import { HatchTab, plural, STATUS_SHOW_MS } from "./HatchTab";

/**
 * The Hatch tab as a player meets it (issue #156): each hatchery's line (the
 * monster hatching now, a slot per waiting stack, the locked slot), the HCC's
 * hatcheries and shared queue, the message and housing bar, the grid where a
 * tap chooses a monster, the info panel with the batch add and its dashed
 * preview, and Finish now and the Overdrive behind the small link. Since
 * #268: the numbered lines with the chosen one standing out, the numbers and
 * outline handed to the yard, "Add", `+5` / `+10`,
 * and what the batch does shown before Add. The rules are
 * `hatchPlan.test.ts`'s; this checks the drawing and the wiring.
 *
 * Pokey (C1) at academy level 1: 250 goo, 15 s, 10 space; Bolt (C3) 350 goo,
 * 23 s, 15 space. Two Housing L6: 1,080.
 */

const T0 = 2_000_000;

const building = (id: number, t: number, l: number, extra: Partial<BuildingData> = {}): BuildingData => ({
  id,
  t,
  l,
  X: id * 40,
  Y: 0,
  ...extra,
});

const loadOf = (extra: Partial<BaseLoadResponse> = {}, buildings: BuildingData[] = []): BaseLoadResponse =>
  ({
    error: 0,
    currenttime: T0,
    savetime: T0,
    resources: { r1: 0, r2: 0, r3: 0, r4: 1_000_000 },
    credits: 1_000,
    caps: { r1: 5e8, r2: 5e8, r3: 5e8, r4: 5e8 },
    buildingdata: Object.fromEntries(
      [building(1, 15, 6), building(2, 15, 6), ...buildings].map((one) => [String(one.id), one]),
    ),
    buildinghealthdata: {},
    storedata: {},
    lockerdata: { C1: { t: 2 }, C3: { t: 2 }, C4: { t: 1 } },
    academy: {},
    ...extra,
  }) as unknown as BaseLoadResponse;

const never = <R>() => new Promise<R>(() => undefined);

/** Hatchery 10 (L3) hatching a Bolt, 12 s left, with Pokeys ×20 and ×5 waiting; hatchery 11 (L2) idle. */
const twoHatcheries = (extra: Partial<BaseLoadResponse> = {}) =>
  loadOf(
    {
      monsters: {
        saved: T0,
        housed: {},
        hid: [10, 11],
        h: [
          ["C3", 12, [["C1", 20, 1], ["C1", 5, 1]], 1],
          ["", 0, []],
        ],
        hstage: [1, 0],
      },
      ...extra,
    },
    [building(10, 13, 3), building(11, 13, 2)],
  );

const setup = (
  save: BaseLoadResponse = twoHatcheries(),
  focus: { buildingId?: number; monster?: string } = {},
  clock: () => number = () => T0,
) => {
  const api = { state: vi.fn(() => never<YardResponse<null>>()) } as unknown as YardApi & {
    state: Mock;
  };
  const store = new YardStore({
    save,
    api,
    clock,
    timers: { set: () => 0, clear: () => undefined },
  });
  const ok = <R>(report: R): Promise<YardActionResult<R>> =>
    Promise.resolve({ ok: true, report, completed: [] });
  const actions = {
    add: vi.fn((hatchery: number | "hcc", monster: string, count: number) =>
      ok({ hatchery, monster, added: Math.min(count, 60), requested: count, stoppedBy: count > 60 ? ("goo" as const) : null, cost: { r4: Math.min(count, 60) * 250 } }),
    ),
    remove: vi.fn((hatchery: number | "hcc", slot: number, count: number | "all") =>
      ok({ hatchery, slot, monster: slot === 0 ? "C3" : "C1", removed: count === "all" ? 20 : 1, refund: { r4: slot === 0 ? 350 : 250 } }),
    ),
    clear: vi.fn((hatchery: number | "hcc") =>
      ok({ hatchery, removed: { C1: 25 }, refund: { r4: 25 * 250 } }),
    ),
    finish: vi.fn((hatchery: number | "hcc") => ok({ hatchery, housed: { C3: 1, C1: 25 }, credits: 12, finishedAll: true })),
    overdrive: vi.fn((item: string) => ok({ item, credits: 30, q: 1, endsAt: T0 + 3600 })),
    presetSave: vi.fn((slot: number, stacks: readonly [string, number][]) =>
      ok({ list: "home" as const, slot, preset: stacks.map(([id, count]): [string, number] => [id, count]) }),
    ),
    presetSend: vi.fn((slot: number) =>
      ok({ list: "home" as const, slot, added: 100, requested: 100, stoppedBy: null, skipped: [], cost: { r4: 25_000 } }),
    ),
  } satisfies HatcheryActions;
  const showTab = vi.fn();
  const selectBuilding = vi.fn();
  const markHatcheries = vi.fn<(marks: HatcheryMarks | null) => void>();
  const tab = new HatchTab(
    { binding: { store, scene: { selectBuilding, markHatcheries }, notices: {} as Notices }, showTab },
    actions,
  );
  document.body.replaceChildren(tab.element);
  tab.show(focus);
  return { tab, store, api, actions, showTab, selectBuilding, markHatcheries, element: tab.element };
};

afterEach(() => {
  document.body.replaceChildren();
  localStorage.clear();
  vi.useRealTimers();
});

const flush = async () => {
  for (let i = 0; i < 4; i++) await Promise.resolve();
};
const line = (root: HTMLElement, id: number) =>
  root.querySelector<HTMLElement>(`.hatch-line[data-hatchery="${id}"]`)!;
const tab = (root: HTMLElement, id: number) =>
  root.querySelector<HTMLButtonElement>(`.hatch-tab[data-hatchery="${id}"]`)!;
const tabs = (root: HTMLElement) => [...root.querySelectorAll<HTMLButtonElement>(".hatch-tab")];
const nowCard = (root: HTMLElement, id: number) =>
  root.querySelector<HTMLElement>(`.hatch-now[data-hatchery="${id}"]`)!;
const slots = (root: HTMLElement) => [...root.querySelectorAll<HTMLElement>(".hatch-slot")];
const slotKinds = (root: HTMLElement) =>
  slots(root).map((slot) =>
    slot.classList.contains("hatch-slot--empty")
      ? "empty"
      : slot.classList.contains("hatch-slot--locked")
        ? "locked"
        : slot.classList.contains("hatch-slot--preview")
          ? `new ${slot.querySelector(".hatch-slot__count")!.textContent}`
          : `${slot.querySelector(".hatch-slot__name")!.textContent} ${slot.querySelector(".hatch-slot__count")!.textContent}${slot.querySelector(".hatch-slot__adding")?.textContent ?? ""}`,
  );
const monster = (root: HTMLElement, id: string) =>
  root.querySelector<HTMLButtonElement>(`.hatch-monster[data-monster="${id}"]`)!;
const box = (root: HTMLElement) => root.querySelector<HTMLInputElement>(".hatch-add__count")!;
const maxButton = (root: HTMLElement) => root.querySelector<HTMLButtonElement>(".hatch-add__fill")!;
const addButton = (root: HTMLElement) => root.querySelector<HTMLButtonElement>(".hatch-add__add")!;
/** `+` once, as a keyboard press: the count starts at 0 (owner, 12 Nov). */
const more = (root: HTMLElement, times = 1) => {
  for (let i = 0; i < times; i++) root.querySelector<HTMLButtonElement>(".hatch-add__step--plus")!.click();
};
const type = (input: HTMLInputElement, value: string) => {
  input.focus();
  input.value = value;
  input.dispatchEvent(new Event("input", { bubbles: true }));
  input.dispatchEvent(new Event("change", { bubbles: true }));
};
const buttonNamed = (root: HTMLElement, text: string) =>
  [...root.querySelectorAll<HTMLButtonElement>("button")].find((one) => one.textContent?.startsWith(text));
const text = (root: HTMLElement, selector: string) => spokenText(root.querySelector(selector)!);
/** What a tab shows: its pieces are hidden from a screen reader, which hears the tab's own label. */
const shown = (root: HTMLElement, selector: string) => root.querySelector(selector)!.textContent;

describe("HatchTab: each hatchery's line", () => {
  it("draws hatching now, a slot per stack, an empty box per free slot, and the next locked one (owner, 15 Nov)", () => {
    const { element } = setup(twoHatcheries(), { monster: "C3" });
    // Level 3 takes four stacks; the tab opens on hatchery 10, and one Bolt would open a new stack.
    more(element);
    const first = line(element, 10);
    expect(tab(element, 10).getAttribute("aria-selected")).toBe("true");
    // The chosen line, before → after for the one Bolt chosen.
    expect(text(first, ".hatch-line__waiting")).toBe("25 → 26 waiting of 80");
    expect(spokenText(nowCard(element, 10))).toBe("Hatching now Bolt 12s left");
    // The fourth stack's room is an empty box (back in 7.6.1, owner 15 Nov).
    expect(slotKinds(element)).toEqual(["Pokey ×20", "Pokey ×5", "new +1", "empty"]);
    expect(text(first, ".hatch-line__done")).toBe("6m 27s");
    // Level 2: three stacks, then "upgrade for a 4th".
    tab(element, 11).click();
    const second = line(element, 11);
    expect(text(second, ".hatch-line__waiting")).toBe("0 waiting of 60");
    expect(spokenText(nowCard(element, 11))).toBe("Hatching now Starts now");
    expect(slotKinds(element)).toEqual(["empty", "empty", "empty", "locked"]);
    expect(text(second, ".hatch-slot__why")).toBe("Upgrade the Hatchery for a 4th slot");
    expect(second.querySelector(".hatch-slot__padlock")).not.toBeNull();
    // Idle: the totals keep their room but are hidden.
    expect(text(second, ".hatch-line__done")).toBe("—");
    const totals = second.querySelector<HTMLElement>(".hatch-line__totals")!;
    expect(totals.classList.contains("hatch-line__totals--idle")).toBe(true);
    expect(totals.getAttribute("aria-hidden")).toBe("true");
  });

  it("shows one hatchery's line at a time, under a tab for each (owner, 28 Oct)", () => {
    const { element } = setup(twoHatcheries(), { monster: "C1" });
    expect(element.querySelectorAll(".hatch-line")).toHaveLength(1);
    expect(element.querySelector(".hatch-tabs")!.getAttribute("role")).toBe("tablist");
    const panel = line(element, 10);
    expect(panel.getAttribute("role")).toBe("tabpanel");
    expect(panel.getAttribute("aria-labelledby")).toBe(tab(element, 10).id);
    expect(tab(element, 10).getAttribute("aria-controls")).toBe(panel.id);
    // Only the chosen tab is in the Tab order; the arrows move between them.
    expect(tabs(element).map((one) => one.tabIndex)).toEqual([0, -1]);
  });

  it("keeps the hatchery tabs over the scroll box, and another hatchery opens at the top (owner, 6 Nov 2026)", () => {
    const { element } = setup(twoHatcheries(), { monster: "C1" });
    const strip = element.querySelector<HTMLElement>(".hatch-tabs")!;
    const scroll = element.querySelector<HTMLElement>(".hatch__scroll")!;
    const row = strip.parentElement!;
    expect(row.classList.contains("hatch__tabs-row")).toBe(true);
    expect(row.hidden).toBe(false);
    expect(row.parentElement).toBe(element);
    expect(row.nextElementSibling).toBe(scroll);
    expect(scroll.contains(strip)).toBe(false);
    // The line, the grid and the info all scroll in the box.
    expect(scroll.contains(line(element, 10))).toBe(true);
    expect(scroll.querySelector(".hatch__grid")).not.toBeNull();
    scroll.scrollTop = 300;
    tab(element, 11).click();
    expect(scroll.scrollTop).toBe(0);
    expect(document.activeElement).toBe(tab(element, 11));
  });

  it("puts each hatchery's number, level, what it is doing and how many wait on its tab", () => {
    const { element } = setup(twoHatcheries());
    expect(tabs(element).map((one) => one.dataset["hatchery"])).toEqual(["10", "11"]);
    // Busy: a green light, the Bolt and its countdown, 25 waiting.
    expect(tab(element, 10).className).toBe("hatch-tab hatch-tab--busy");
    expect(shown(tab(element, 10), ".hatch-tab__number")).toBe("1");
    expect(shown(tab(element, 10), ".hatch-tab__level")).toBe("Lv 3");
    expect(tab(element, 10).querySelector(".hatch-tab__monster")).not.toBeNull();
    expect(shown(tab(element, 10), ".hatch-tab__state")).toBe("12s");
    expect(shown(tab(element, 10), ".hatch-tab__waiting")).toBe("×25");
    expect(tab(element, 10).getAttribute("aria-label")).toBe("Hatchery 1, Level 3: Bolt hatching, 25 waiting");
    // Idle: a grey light, no picture, nothing waiting.
    expect(tab(element, 11).className).toBe("hatch-tab hatch-tab--idle");
    expect(shown(tab(element, 11), ".hatch-tab__state")).toBe("Idle");
    expect(tab(element, 11).querySelector(".hatch-tab__monster")).toBeNull();
    expect(tab(element, 11).querySelector(".hatch-tab__waiting")).toBeNull();
    expect(tab(element, 11).getAttribute("aria-label")).toBe("Hatchery 2, Level 2: Idle, 0 waiting");
  });

  it("pictures each hatchery as the yard draws it at its level: 3D in the Modern look (owner, 28 and 31 Oct)", () => {
    const save = loadOf(
      {
        monsters: { saved: T0, housed: {}, hid: [10, 11, 12], h: [["", 0, []], ["", 0, []], ["", 0, []]], hstage: [0, 0, 0] },
      },
      [building(10, 13, 1), building(11, 13, 2), building(12, 13, 3)],
    );
    const { element } = setup(save);
    expect(tabs(element).map((one) => one.querySelector<HTMLImageElement>(".hatch-tab__picture")!.getAttribute("src"))).toEqual([
      "/assets/buildings/hatchery/top.3d1@2x.webp",
      "/assets/buildings/hatchery/top.3d2@2x.webp",
      "/assets/buildings/hatchery/top.3d3@2x.webp",
    ]);
  });

  it("counts a busy tab down each second without a redraw", () => {
    let now = T0;
    const { element, tab: hatchTab } = setup(twoHatcheries(), {}, () => now);
    const state = tab(element, 10).querySelector(".hatch-tab__state")!;
    now = T0 + 5;
    hatchTab.tick();
    expect(state.textContent).toBe("7s");
    expect(tab(element, 10).querySelector(".hatch-tab__state")).toBe(state);
  });

  it("switches the target with a tab, and the upgrade button opens that hatchery", () => {
    const { element, selectBuilding, markHatcheries } = setup(twoHatcheries(), { monster: "C1" });
    // One Pokey would top up the ×5 stack.
    more(element);
    expect(slotKinds(element)).toEqual(["Pokey ×20", "Pokey ×5+1", "empty", "empty"]);
    tab(element, 11).click();
    expect(tab(element, 11).getAttribute("aria-selected")).toBe("true");
    expect(tab(element, 10).getAttribute("aria-selected")).toBe("false");
    expect(line(element, 10)).toBeNull();
    expect(document.activeElement).toBe(tab(element, 11));
    expect(markHatcheries).toHaveBeenLastCalledWith({ numbers: new Map([[10, 1], [11, 2]]), chosen: 11 });
    // Idle: it would start at once.
    expect(spokenText(nowCard(element, 11))).toBe("Hatching now Starts now");
    expect(text(element, ".hatch-add__words")).toBe("Add");
    buttonNamed(line(element, 11), "Upgrade")!.click();
    expect(selectBuilding).toHaveBeenCalledWith(11);
  });

  it("moves between tabs with the arrow keys, Home and End", () => {
    const save = loadOf(
      {
        monsters: { saved: T0, housed: {}, hid: [10, 11, 12], h: [["", 0, []], ["", 0, []], ["", 0, []]], hstage: [0, 0, 0] },
      },
      [building(10, 13, 3), building(11, 13, 2), building(12, 13, 1)],
    );
    const { element } = setup(save);
    const key = (id: number, name: string) =>
      tab(element, id).dispatchEvent(new KeyboardEvent("keydown", { key: name, bubbles: true }));
    const chosen = () => tabs(element).find((one) => one.getAttribute("aria-selected") === "true")!.dataset["hatchery"];
    key(10, "ArrowRight");
    expect(chosen()).toBe("11");
    expect(document.activeElement).toBe(tab(element, 11));
    key(11, "End");
    expect(chosen()).toBe("12");
    key(12, "ArrowRight");
    expect(chosen()).toBe("10");
    key(10, "ArrowLeft");
    expect(chosen()).toBe("12");
    key(12, "Home");
    expect(chosen()).toBe("10");
  });

  it("numbers the hatcheries oldest first and lists their tabs so, whatever the service order", () => {
    const save = loadOf(
      {
        monsters: { saved: T0, housed: {}, hid: [11, 10], h: [["", 0, []], ["", 0, []]], hstage: [0, 0] },
      },
      [building(11, 13, 2), building(10, 13, 3)],
    );
    const { element } = setup(save, { buildingId: 11 });
    expect(tabs(element).map((one) => one.dataset["hatchery"])).toEqual(["10", "11"]);
    expect(tabs(element).map((one) => one.title)).toEqual(["Hatchery 1 · Level 3", "Hatchery 2 · Level 2"]);
    expect(text(element, ".hatch-add__to")).toBe("Adding to Hatchery 2 (Level 2)");
  });

  it("numbers a lone hatchery too, with no tabs", () => {
    const save = loadOf({}, [building(10, 13, 3)]);
    const { element } = setup(save, { monster: "C1" });
    more(element);
    expect(element.querySelector(".hatch-tabs")).toBeNull();
    expect(element.querySelector<HTMLElement>(".hatch__tabs-row")!.hidden).toBe(true);
    expect(line(element, 10).className).toBe("hatch-line");
    expect(line(element, 10).querySelector(".hatch-line__number")!.textContent).toBe("1");
    expect(text(line(element, 10), ".hatch-line__title")).toBe("Hatchery 1 · Level 3");
    expect(text(element, ".hatch-add__words")).toBe("Add");
  });

  it("opens on the clicked hatchery", () => {
    const { element } = setup(twoHatcheries(), { buildingId: 11 });
    expect(tab(element, 11).getAttribute("aria-selected")).toBe("true");
    expect(line(element, 11)).not.toBeNull();
  });

  it("remembers the last tab chosen, per yard, and opens on it next time", () => {
    const first = setup(twoHatcheries());
    tab(first.element, 11).click();
    first.tab.destroy();
    expect(localStorage.getItem("bymr.hatchTab.main")).toBe("11");
    const again = setup(twoHatcheries());
    expect(tab(again.element, 11).getAttribute("aria-selected")).toBe("true");
    // A hatchery tapped in the yard wins, and is remembered in turn.
    again.tab.destroy();
    const tapped = setup(twoHatcheries(), { buildingId: 10 });
    expect(tab(tapped.element, 10).getAttribute("aria-selected")).toBe("true");
    expect(localStorage.getItem("bymr.hatchTab.main")).toBe("10");
  });

  it("falls back to the first tab when the one remembered is gone", () => {
    localStorage.setItem("bymr.hatchTab.main", "99");
    const { element } = setup(twoHatcheries());
    expect(tab(element, 10).getAttribute("aria-selected")).toBe("true");
  });

  it("cancels the monster hatching now on a tap, with no question first (owner, 12 Nov)", async () => {
    const { element, actions } = setup();
    expect(nowCard(element, 10).title).toBe("Cancel Bolt (hold for more)");
    nowCard(element, 10).click();
    expect(element.querySelector(".hatch-now--confirm")).toBeNull();
    await flush();
    expect(actions.remove).toHaveBeenCalledOnce();
    expect(actions.remove).toHaveBeenCalledWith(10, 0, 1);
    expect(text(element, ".monsters-status")).toBe("Cancelled 1 Bolt: Goo 350 back.");
  });

  it("floats the result over the tab, outside the scroll box, and lets it go after a few seconds (patch 7.6)", async () => {
    vi.useFakeTimers();
    const { element } = setup();
    const status = element.querySelector<HTMLElement>(".monsters-status")!;
    expect(status.parentElement).toBe(element);
    expect(element.querySelector(".hatch__scroll .monsters-status")).toBeNull();
    expect(status.hidden).toBe(true);
    nowCard(element, 10).click();
    await vi.advanceTimersByTimeAsync(0);
    expect(status.hidden).toBe(false);
    expect(status.getAttribute("role")).toBe("status");
    expect(text(element, ".monsters-status")).toBe("Cancelled 1 Bolt: Goo 350 back.");
    await vi.advanceTimersByTimeAsync(STATUS_SHOW_MS + 10);
    expect(status.hidden).toBe(true);
  });

  it("cancels on the release of a pointer tap, never on the press, and not at all for a scroll", async () => {
    vi.useFakeTimers();
    const { element, actions } = setup();
    const card = nowCard(element, 10);
    card.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0, pointerId: 1 }));
    expect(actions.remove).not.toHaveBeenCalled();
    // The browser took the touch for a scroll of the row: nothing is cancelled.
    card.dispatchEvent(new PointerEvent("pointercancel", { bubbles: true, pointerId: 1 }));
    vi.advanceTimersByTime(HOLD_DELAY_MS * 3);
    expect(actions.remove).not.toHaveBeenCalled();
    card.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0, pointerId: 2 }));
    card.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, button: 0, pointerId: 2 }));
    expect(actions.remove).toHaveBeenCalledOnce();
    expect(actions.remove).toHaveBeenCalledWith(10, 0, 1);
  });

  it("keeps cancelling while the monster hatching now is held, and sends them in one request on release (owner, 30 Dec)", async () => {
    vi.useFakeTimers();
    const { element, actions } = setup();
    const card = nowCard(element, 10);
    card.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0, pointerId: 1 }));
    vi.advanceTimersByTime(HOLD_DELAY_MS + 500);
    // The next Pokeys come off the first stack, on the same button; nothing is sent yet.
    expect(nowCard(element, 10)).toBe(card);
    expect(card.querySelector(".hatch-now__name")!.textContent).toBe("Pokey");
    const left = Number(slots(element)[0]!.querySelector(".hatch-slot__count")!.textContent!.slice(1));
    expect(left).toBeLessThan(18);
    expect(actions.remove).not.toHaveBeenCalled();
    // The release is heard on the window, even when a redraw replaced the card.
    window.dispatchEvent(new PointerEvent("pointerup", { button: 0, pointerId: 1 }));
    await flush();
    vi.advanceTimersByTime(2000);
    // The Bolt, and each Pokey that left the stack but the one hatching now.
    expect(actions.remove).toHaveBeenCalledOnce();
    expect(actions.remove).toHaveBeenCalledWith(10, 0, 20 - left);
  });

  it("empties the whole line when the monster hatching now is held long enough", async () => {
    vi.useFakeTimers();
    const { element, actions } = setup();
    nowCard(element, 10).dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0, pointerId: 1 }));
    vi.advanceTimersByTime(HOLD_DELAY_MS + 5000);
    expect(slotKinds(element).slice(0, 2)).toEqual(["empty", "empty"]);
    expect(nowCard(element, 10).classList.contains("hatch-now--idle")).toBe(true);
    window.dispatchEvent(new PointerEvent("pointerup", { button: 0, pointerId: 1 }));
    await flush();
    expect(actions.remove).toHaveBeenCalledOnce();
    expect(actions.remove).toHaveBeenCalledWith(10, 0, 26);
  });

  it("asks before Clear all, then empties the waiting stacks in one request for their goo", async () => {
    const { element, actions } = setup();
    const clear = line(element, 10).querySelector<HTMLButtonElement>(".hatch-clear")!;
    expect(clear.getAttribute("aria-label")).toBe("Clear all 25 waiting and get the goo back");
    clear.click();
    expect(text(element, ".hatch-clear--confirm")).toBe("Clear 25? Goo 6,250 back Clear Keep");
    buttonNamed(element, "Keep")!.click();
    expect(element.querySelector(".hatch-clear--confirm")).toBeNull();
    expect(actions.clear).not.toHaveBeenCalled();

    line(element, 10).querySelector<HTMLButtonElement>(".hatch-clear")!.click();
    element.querySelector<HTMLButtonElement>(".hatch-clear__yes")!.click();
    await flush();
    expect(actions.clear).toHaveBeenCalledOnce();
    expect(actions.clear).toHaveBeenCalledWith(10);
    expect(actions.remove).not.toHaveBeenCalled();
    expect(text(element, ".monsters-status")).toBe("Cleared 25 waiting: Goo 6,250 back.");
  });

  it("offers no Clear all on a queue with nothing waiting", () => {
    const { element } = setup(twoHatcheries(), { buildingId: 11 });
    expect(line(element, 11).querySelector(".hatch-clear")).toBeNull();
  });

  it("takes one out of a stack per tap, one request each", async () => {
    const { element, actions } = setup();
    const stack = line(element, 10).querySelector<HTMLButtonElement>('.hatch-slot[data-slot="2"]')!;
    expect(stack.getAttribute("aria-label")).toBe("Pokey, 5 waiting. Take one out and get its goo back");
    expect(stack.title).toBe("Take Pokeys out (hold for more)");
    stack.click();
    await flush();
    expect(actions.remove).toHaveBeenCalledOnce();
    expect(actions.remove).toHaveBeenCalledWith(10, 2, 1);
    expect(text(element, ".monsters-status")).toBe("Took out 1 Pokey: Goo 250 back.");
  });

  it("counts a held stack down, faster the longer it is held, and takes them all out in one request on release", async () => {
    vi.useFakeTimers();
    const { element, actions } = setup();
    const stack = line(element, 10).querySelector<HTMLButtonElement>('.hatch-slot[data-slot="1"]')!;
    const badge = () => text(line(element, 10), '.hatch-slot[data-slot="1"] .hatch-slot__count');
    stack.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0, pointerId: 1 }));
    // One out on the press, shown at once, nothing sent yet.
    expect(badge()).toBe("×19");
    expect(stack.classList.contains("hatch-slot--taking")).toBe(true);
    expect(actions.remove).not.toHaveBeenCalled();
    vi.advanceTimersByTime(HOLD_DELAY_MS + 500);
    const shown = Number(badge().slice(1));
    expect(shown).toBeLessThan(17);
    expect(shown).toBeGreaterThan(0);
    stack.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, button: 0, pointerId: 1 }));
    await flush();
    expect(actions.remove).toHaveBeenCalledOnce();
    expect(actions.remove).toHaveBeenCalledWith(10, 1, 20 - shown);
  });

  it("stops a hold on the last stack at none left and sends no more than it holds", async () => {
    vi.useFakeTimers();
    const { element, actions } = setup();
    const stack = line(element, 10).querySelector<HTMLButtonElement>('.hatch-slot[data-slot="2"]')!;
    stack.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0, pointerId: 1 }));
    vi.advanceTimersByTime(HOLD_DELAY_MS + 5000);
    expect(slotKinds(element).slice(0, 2)).toEqual(["Pokey ×20", "empty"]);
    window.dispatchEvent(new PointerEvent("pointerup", { button: 0, pointerId: 1 }));
    await flush();
    expect(actions.remove).toHaveBeenCalledOnce();
    expect(actions.remove).toHaveBeenCalledWith(10, 2, 5);
  });

  it("goes on past 20 into the next stacks while held, in one request that names them (owner, 30 Dec)", async () => {
    vi.useFakeTimers();
    const save = twoHatcheries();
    (save.monsters as { h: unknown[] }).h[0] = ["C3", 12, [["C1", 20, 1], ["C3", 5, 1], ["C1", 3, 1]], 1];
    const { element, actions } = setup(save);
    const stack = line(element, 10).querySelector<HTMLButtonElement>('.hatch-slot[data-slot="1"]')!;
    stack.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0, pointerId: 1 }));
    let guard = 0;
    while (slotKinds(element)[0] !== "Bolt ×3" && guard < 400) {
      vi.advanceTimersByTime(10);
      guard += 1;
    }
    // The Bolts slid into the held slot, the last Pokeys up behind them, under the same button.
    expect(slotKinds(element).slice(0, 3)).toEqual(["Bolt ×3", "Pokey ×3", "empty"]);
    expect(line(element, 10).querySelector(".hatch-slot--taking")).toBe(stack);
    expect(actions.remove).not.toHaveBeenCalled();
    window.dispatchEvent(new PointerEvent("pointerup", { button: 0, pointerId: 1 }));
    await flush();
    expect(actions.remove).toHaveBeenCalledOnce();
    expect(actions.remove).toHaveBeenCalledWith(10, 1, 22, [["C1", 20], ["C3", 2]]);
  });

  it("takes nothing out when the browser takes the touch for a scroll before any repeat", async () => {
    vi.useFakeTimers();
    const { element, actions } = setup();
    const stack = line(element, 10).querySelector<HTMLButtonElement>('.hatch-slot[data-slot="2"]')!;
    stack.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0, pointerId: 1 }));
    stack.dispatchEvent(new PointerEvent("pointercancel", { bubbles: true, pointerId: 1 }));
    await flush();
    vi.advanceTimersByTime(HOLD_DELAY_MS * 3);
    expect(actions.remove).not.toHaveBeenCalled();
    // The slot is drawn whole again.
    expect(text(line(element, 10), '.hatch-slot[data-slot="2"] .hatch-slot__count')).toBe("×5");
    expect(line(element, 10).querySelector(".hatch-slot--taking")).toBeNull();
  });

  it("names a stalled, damaged or unbuilt hatchery's state", () => {
    const save = loadOf(
      {
        buildinghealthdata: { "11": 100 },
        monsters: { saved: T0, housed: {}, hid: [10], h: [["C1", 0, []]], hstage: [2] },
      },
      [building(10, 13, 3), building(11, 13, 3), building(12, 13, 1, { cB: 50 })],
    );
    const { element } = setup(save);
    expect(spokenText(nowCard(element, 10))).toBe("Hatching now Pokey Needs housing");
    expect(text(element, ".hatch-message__title")).toBe(
      "Housing is full: the hatched Pokey waits in this Hatchery for room.",
    );
    // Each tab's light and word say it too: amber when held up, red when damaged.
    expect(tabs(element).map((one) => [one.className, shown(one, ".hatch-tab__state")])).toEqual([
      ["hatch-tab hatch-tab--held", "Full"],
      ["hatch-tab hatch-tab--broken", "Damaged"],
      ["hatch-tab hatch-tab--held", "Building"],
    ]);
    tab(element, 11).click();
    expect(nowCard(element, 11).classList.contains("hatch-now--damaged")).toBe(true);
    tab(element, 12).click();
    expect(nowCard(element, 12).classList.contains("hatch-now--building")).toBe(true);
  });
});

describe("HatchTab: the message and the housing bar", () => {
  it("shows what the line and the batch do to housing, with no everyday hint line (owner, 12 Nov)", () => {
    const { element } = setup(twoHatcheries(), { monster: "C1" });
    more(element);
    // No "Hatching Bolts. Choose a monster and how many, then press Add." and no goo icon.
    expect(element.querySelector(".hatch-message__title")).toBeNull();
    expect(element.querySelector(".hatch-message .res-icon, .hatch-message__icon")).toBeNull();
    expect(element.querySelector(".hatch-message")!.textContent).not.toMatch(/press Add/);
    // 15 (the Bolt) + 250 (25 Pokeys) on the way, 10 more for the one Pokey chosen.
    expect(text(element, ".hatch-housing__label")).toBe("Housing after this add");
    // "After:" in front of the total (owner, desk, 16 Nov).
    expect(text(element, ".hatch-housing__value")).toBe("After: 275 / 1,080");
    expect(text(element, ".hatch-housing__after")).toBe("After:");
    expect(element.querySelectorAll(".hatch-housing__part")).toHaveLength(2);
    expect(element.querySelector(".hatch-housing__bar")!.getAttribute("aria-valuetext")).toBe(
      "0 housed, 265 on the way, 10 adding, of 1,080",
    );
    // What each colour is, the batch in its own (#268, G): numbers, the words on hover (owner, 15 Nov).
    const items = [...element.querySelectorAll<HTMLElement>(".hatch-housing__item")];
    expect(items.map((item) => item.textContent)).toEqual(["0", "265", "+10"]);
    expect(items.map((item) => item.title)).toEqual(["Housed 0", "On the way 265", "This add 10"]);
    // The painted house, not the words.
    expect(element.querySelector(".hatch-housing__label .game-icon--housing")).not.toBeNull();
    expect(element.querySelector(".hatch-housing__label")!.textContent).toBe("");
  });

  it("says 'after this line' with nothing to add", () => {
    const { element } = setup(twoHatcheries({ resources: { r1: 0, r2: 0, r3: 0, r4: 0 } }), { monster: "C1" });
    expect(text(element, ".hatch-housing__label")).toBe("Housing after this line");
    expect(element.querySelector(".hatch-housing__item--adding")).toBeNull();
  });
});

describe("HatchTab: the grid", () => {
  it("keeps the list where it is when a monster lower down is chosen (owner, 9 Nov)", () => {
    const { element } = setup(twoHatcheries(), { buildingId: 10, monster: "C1" });
    const scroll = element.querySelector<HTMLElement>(".hatch__scroll")!;
    // As a browser does: focusing an element scrolls the box to it unless told
    // not to. The focused slot is up in the line, so that is the top.
    const realFocus = HTMLElement.prototype.focus;
    const focus = vi.spyOn(HTMLElement.prototype, "focus").mockImplementation(function (
      this: HTMLElement,
      options?: FocusOptions,
    ) {
      realFocus.call(this, options);
      if (!options?.preventScroll && scroll.contains(this)) scroll.scrollTop = 0;
    });
    try {
      // A tap on a waiting stack leaves the focus there; an iPhone's tap on a
      // monster does not move it (jsdom's click does not either).
      slots(element)[0]!.focus({ preventScroll: true });
      scroll.scrollTop = 400;
      monster(element, "C3").click();
      expect(monster(element, "C3").getAttribute("aria-pressed")).toBe("true");
      expect(scroll.scrollTop).toBe(400);
      // The redrawn slot has the focus back, without a scroll.
      expect(document.activeElement).toBe(slots(element)[0]);
      expect(focus).toHaveBeenLastCalledWith({ preventScroll: true });
    } finally {
      focus.mockRestore();
    }
  });

  it("keeps the list still when a shorter info panel would pull a box scrolled to the bottom up (tester, 9 Nov)", () => {
    const { element } = setup(twoHatcheries(), { buildingId: 10, monster: "C1" });
    const scroll = element.querySelector<HTMLElement>(".hatch__scroll")!;
    const info = element.querySelector<HTMLElement>(".hatch-info")!;
    // A browser's box, which jsdom lacks: C3's info panel is 22 px shorter
    // than C1's, the panel never smaller than its held height, and the scroll
    // never past the bottom (shortening the box pulls it up).
    const chosenC3 = (): boolean => element.querySelector('[data-monster="C3"]')?.getAttribute("aria-pressed") === "true";
    const panel = (): number => Math.max(chosenC3() ? 178 : 200, Number.parseFloat(info.style.minHeight) || 0);
    let top = 0;
    Object.defineProperty(info, "offsetHeight", { configurable: true, get: panel });
    Object.defineProperty(scroll, "scrollHeight", { configurable: true, get: () => 800 + panel() });
    Object.defineProperty(scroll, "clientHeight", { configurable: true, get: () => 400 });
    Object.defineProperty(scroll, "scrollTop", {
      configurable: true,
      get: () => Math.min(top, scroll.scrollHeight - scroll.clientHeight),
      set: (value: number) => {
        top = value;
      },
    });
    scroll.scrollTop = 600; // the bottom
    monster(element, "C3").click();
    expect(monster(element, "C3").getAttribute("aria-pressed")).toBe("true");
    expect(scroll.scrollTop).toBe(600);
    expect(info.style.minHeight).toBe("200px");
  });

  it("updates the tiles where they are on a tap, never building the grid again (owner, 13 Nov)", () => {
    const { element } = setup(twoHatcheries(), { buildingId: 10, monster: "C1" });
    const scroll = element.querySelector<HTMLElement>(".hatch__scroll")!;
    const grid = element.querySelector<HTMLElement>(".hatch__grid")!;
    const before = [...grid.children];
    const c3 = monster(element, "C3");
    c3.focus();
    scroll.scrollTop = 400;
    c3.click();
    // The same box, the same tiles, the tapped one still under the finger with the focus.
    expect(element.querySelector(".hatch__scroll")).toBe(scroll);
    expect([...grid.children]).toEqual(before);
    expect(monster(element, "C3")).toBe(c3);
    expect(document.activeElement).toBe(c3);
    expect(c3.getAttribute("aria-pressed")).toBe("true");
    expect(monster(element, "C1").getAttribute("aria-pressed")).toBe("false");
    expect(scroll.scrollTop).toBe(400);
    more(element, 2);
    element.querySelector<HTMLButtonElement>(".hatch-add__jump")!.click();
    expect([...grid.children]).toEqual(before);
    expect(box(element).value).toBe("7");
    expect(scroll.scrollTop).toBe(400);
  });

  it("keeps the hatchery tabs, slid sideways, through a tap on a monster, + and +5 (owner, 13 Nov)", () => {
    const { element } = setup(twoHatcheries(), { buildingId: 11, monster: "C1" });
    const strip = element.querySelector<HTMLElement>(".hatch-tabs")!;
    strip.scrollLeft = 120;
    monster(element, "C3").click();
    more(element);
    element.querySelector<HTMLButtonElement>(".hatch-add__jump")!.click();
    expect(element.querySelector(".hatch-tabs")).toBe(strip);
    expect(strip.scrollLeft).toBe(120);
    // A tab with something new on it draws the strip again: another hatchery chosen.
    tab(element, 10).click();
    expect(tab(element, 10).getAttribute("aria-selected")).toBe("true");
    expect(tab(element, 11).getAttribute("aria-selected")).toBe("false");
  });

  it("keeps the box still when a step of the count shortens the line over the grid (owner, 13 Nov)", () => {
    // Bolts after Hatchery 2's Pokeys: a new stack, a dashed slot of its own.
    const { element } = setup(twoHatcheries(), { buildingId: 10, monster: "C3" });
    const scroll = element.querySelector<HTMLElement>(".hatch__scroll")!;
    const info = element.querySelector<HTMLElement>(".hatch-info")!;
    // A browser's box, which jsdom lacks: each dashed "would add" slot is a
    // row of the line, the box never scrolled past its bottom.
    const panel = (): number => Math.max(200, Number.parseFloat(info.style.minHeight) || 0);
    const rows = (): number => element.querySelectorAll(".hatch-slot--preview").length * 90;
    let top = 0;
    Object.defineProperty(info, "offsetHeight", { configurable: true, get: panel });
    Object.defineProperty(scroll, "scrollHeight", { configurable: true, get: () => 800 + rows() + panel() });
    Object.defineProperty(scroll, "clientHeight", { configurable: true, get: () => 400 });
    Object.defineProperty(scroll, "scrollTop", {
      configurable: true,
      get: () => Math.min(top, scroll.scrollHeight - scroll.clientHeight),
      set: (value: number) => {
        top = value;
      },
    });
    more(element);
    expect(rows()).toBe(90);
    scroll.scrollTop = 690; // the bottom
    element.querySelector<HTMLButtonElement>(".hatch-add__step--minus")!.click();
    expect(box(element).value).toBe("0");
    expect(rows()).toBe(0);
    expect(scroll.scrollTop).toBe(690);
  });

  it("puts the box back when the browser moves it in the frames after a tap, not after the player scrolls (owner, 13 Nov)", () => {
    const frames: FrameRequestCallback[] = [];
    vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => frames.push(callback));
    vi.stubGlobal("cancelAnimationFrame", () => undefined);
    const runFrames = (): void => {
      for (let i = 0; i < 5 && frames.length > 0; i++) frames.shift()!(0);
    };
    try {
      const { element } = setup(twoHatcheries(), { buildingId: 11, monster: "C1" });
      const scroll = element.querySelector<HTMLElement>(".hatch__scroll")!;
      runFrames();
      scroll.scrollTop = 400;
      more(element);
      // Laid out and painted after the tap, the box jumps to the top.
      scroll.scrollTop = 0;
      runFrames();
      expect(scroll.scrollTop).toBe(400);
      monster(element, "C3").click();
      scroll.scrollTop = 0;
      runFrames();
      expect(scroll.scrollTop).toBe(400);
      // The player's own scroll stays.
      more(element);
      scroll.dispatchEvent(new Event("touchmove"));
      scroll.scrollTop = 100;
      runFrames();
      expect(scroll.scrollTop).toBe(100);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("prices a tile short, with the full figure on hover and in the stats (owner, 9 Nov)", () => {
    const lockerdata = { C1: { t: 2 }, C3: { t: 2 }, C7: { t: 2 }, C12: { t: 2 } };
    const { element } = setup(twoHatcheries({ lockerdata } as Partial<BaseLoadResponse>), { monster: "C12" });
    const price = (id: string): string => spokenText(monster(element, id).querySelector(".hatch-monster__note")!);
    expect(price("C1")).toBe("Goo 250");
    expect(price("C7")).toBe("Goo 2K");
    expect(price("C12")).toBe("Goo 112.5K");
    expect(monster(element, "C12").title).toBe("Choose D.A.V.E. · 112,500 each");
    expect(spokenText(element.querySelector(".hatch-info__each")!)).toContain("Goo 112,500");
  });

  it("only chooses a monster on a tap, and adds nothing (#268, E)", async () => {
    const { element, actions } = setup(twoHatcheries(), { buildingId: 11 });
    // No "Monsters" heading or "Tap a monster to choose it" (owner, 15 Nov).
    expect(element.querySelector(".hatch-pick__hint, .hatch-pick__title")).toBeNull();
    monster(element, "C3").click();
    monster(element, "C3").click();
    await flush();
    expect(actions.add).not.toHaveBeenCalled();
    expect(monster(element, "C3").getAttribute("aria-pressed")).toBe("true");
    // The count starts at 0 (owner, 12 Nov): Add is off until + or Max.
    expect(box(element).value).toBe("0");
    expect(text(element, ".hatch-add__words")).toBe("Add");
    expect(addButton(element).disabled).toBe(true);
    expect(element.querySelector<HTMLButtonElement>(".hatch-add__step--minus")!.disabled).toBe(true);
    addButton(element).click();
    await flush();
    expect(actions.add).not.toHaveBeenCalled();
    more(element);
    expect(text(element, ".hatch-add__words")).toBe("Add");
    expect(addButton(element).disabled).toBe(false);
    addButton(element).click();
    await flush();
    expect(actions.add).toHaveBeenCalledOnce();
    expect(actions.add).toHaveBeenCalledWith(11, "C3", 1);
    // A full add shows no "Added 1 Bolt" pill (owner, 19 Nov): the queue already shows it.
    expect(element.querySelector<HTMLElement>(".monsters-status")!.hidden).toBe(true);
    expect(text(element, ".monsters-status")).toBe("");
  });

  it("puts a padlock on a locked monster, and a tap on it opens the Monster Locker on it (owner, 15 Nov)", () => {
    const { element, actions, showTab } = setup();
    const locked = monster(element, "C5");
    expect(locked.classList.contains("hatch-monster--locked")).toBe(true);
    expect(locked.querySelector("svg.hatch-monster__lock")).not.toBeNull();
    expect(spokenText(locked)).toContain("Locked");
    expect(locked.title).toBe("Eye-ra: locked. Open the Monster Locker");
    // Unlocking: the hourglass.
    expect(monster(element, "C4").querySelector("img.hatch-monster__lock")).not.toBeNull();
    expect(spokenText(monster(element, "C4"))).toContain("Unlocking");
    // No "Grey monsters are locked" note and button.
    expect(element.querySelector(".hatch-pick__locked")).toBeNull();
    expect(buttonNamed(element, "Go to Monster Locker")).toBeUndefined();

    const chosen = element.querySelector('.hatch-monster[aria-pressed="true"]');
    locked.click();
    expect(showTab).toHaveBeenLastCalledWith("unlock", { monster: "C5" });
    expect(actions.add).not.toHaveBeenCalled();
    // The choice stays where it was.
    expect(element.querySelector('.hatch-monster[aria-pressed="true"]')).toBe(chosen);
    monster(element, "C4").click();
    expect(showTab).toHaveBeenLastCalledWith("unlock", { monster: "C4" });
    // A ready one is only chosen.
    monster(element, "C1").click();
    expect(showTab).toHaveBeenCalledTimes(2);
  });

  it("still says why and offers the Monster Locker when a locked monster is chosen another way", () => {
    const { element, showTab } = setup(undefined, { monster: "C5" });
    const gate = element.querySelector<HTMLElement>(".hatch-add__gate")!;
    expect(gate.textContent).toContain("Unlock Eye-ra in the Monster Locker first.");
    expect(addButton(element).disabled).toBe(true);
    buttonNamed(gate, "Go to Monster Locker")!.click();
    expect(showTab).toHaveBeenCalledWith("unlock", { monster: "C5" });
  });

});

describe("HatchTab: the info panel and the batch add", () => {
  it("shows the chosen monster's portrait, level, blurb and six numbers", () => {
    const { element } = setup(twoHatcheries(), { monster: "C3" });
    expect(text(element, ".hatch-info__name")).toBe("Bolt");
    expect(text(element, ".hatch-info__level")).toBe("Level 1");
    expect(text(element, ".hatch-info__blurb")).toContain("Bolt is fast as lightning");
    // patch 7.6.1 (astra): Details stays in the head row and still opens the numbers.
    const details = element.querySelector<HTMLButtonElement>(".hatch-info__head > .hatch-info__details")!;
    details.click();
    expect(element.querySelector(".hatch-info")!.classList.contains("hatch-info--details")).toBe(true);
    details.click();
    expect(element.querySelector(".hatch-info")!.classList.contains("hatch-info--details")).toBe(false);
    const stats = [...element.querySelectorAll<HTMLElement>(".hatch-info__stat")].map(
      (stat) => `${spokenText(stat.querySelector("dt")!)} ${spokenText(stat.querySelector("dd")!)}`,
    );
    expect(stats).toEqual([
      `Speed ${monsterStat("C3", "speed", 1)}`,
      `Health ${monsterStat("C3", "health", 1).toLocaleString("en-US")}`,
      `Damage ${monsterStat("C3", "damage", 1).toLocaleString("en-US")}`,
      "Goo 350",
      "Housing each 15",
      "Time each 23s",
    ]);
    // Icons, not words: the stat names are only on hover and for a screen reader.
    expect(element.querySelector(".hatch-info__stats")!.textContent).not.toMatch(/[A-Za-z]{3}/);
    expect(spokenText(element.querySelector(".hatch-info__each")!)).toBe("Goo 350 · Time each 23s · Housing each 15");
  });

  it("puts Hatch Rush's chip on its own line under the time, inside the tile", () => {
    const now = 1_794_614_400 + 3_600;
    setWeekend(
      {
        active: {
          id: "hatch",
          title: "Hatch Rush",
          line: "Monsters hatch 30% faster",
          percent: 30,
          key: "2026-11-14",
          startsAt: now - 3_600,
          endsAt: now - 3_600 + 172_800,
          announceAt: now - 3_600 - 86_400,
          forced: false,
        },
        next: null,
      },
      now,
    );
    try {
      const { element } = setup(twoHatcheries(), { monster: "C3" });
      const time = [...element.querySelectorAll<HTMLElement>(".hatch-info__stat")].at(-1)!;
      const values = [...time.querySelectorAll("dd")];
      // The time alone in the first <dd>; the chip in a second one, which the
      // tile wraps onto its own line (hatch.css), not squeezed beside "23s".
      // (23s shortened by the rush.)
      expect(values.map((dd) => dd.textContent)).toEqual(["17s", "−30%"]);
      expect(values[1]!.className).toBe("hatch-info__stat-extra");
      expect(values[1]!.querySelector(".weekend-chip")).not.toBeNull();
      // The other five tiles keep one value each.
      for (const stat of [...element.querySelectorAll(".hatch-info__stat")].slice(0, -1)) {
        expect(stat.querySelectorAll("dd")).toHaveLength(1);
      }
    } finally {
      resetWeekend();
    }
  });

  it("offers Max, previews the batch dashed and adds it in one request", async () => {
    // Four Housing L6 = 2,160; 1,500 housed, 65 on the way: room for 59 Pokeys,
    // but Max is the queue's 61: housing is no limit (#169), only a warning.
    const { element, actions } = setup(
      loadOf(
        {
          monsters: {
            saved: T0,
            housed: { C1: 150 },
            hid: [10, 11],
            h: [
              ["C3", 12, [["C1", 5, 1]], 1],
              ["", 0, []],
            ],
            hstage: [1, 0],
          },
        },
        [building(3, 15, 6), building(4, 15, 6), building(10, 13, 3), building(11, 13, 2)],
      ),
      { buildingId: 11, monster: "C1" },
    );
    expect(maxButton(element).textContent).toBe("Max (61)");
    maxButton(element).click();
    expect(box(element).value).toBe("61");
    expect(maxButton(element).getAttribute("aria-pressed")).toBe("true");
    // No "Max is 61: …" or "This batch: …" lines (owner, 12 Nov: not necessary); + stops at Max.
    expect(element.querySelector(".hatch-add__note")).toBeNull();
    expect(element.querySelector(".hatch-add__sum")).toBeNull();
    expect(element.querySelector<HTMLButtonElement>(".hatch-add__step--plus")!.disabled).toBe(true);
    expect(text(element, ".hatch-add__to")).toBe("Adding to Hatchery 2 (Level 2)");
    expect(text(element, ".hatch-add__add")).toBe("Add");
    // One starts at once in the idle hatchery, 60 fill three new stacks: 60 wait.
    expect(spokenText(nowCard(element, 11))).toBe("Hatching now Starts now");
    expect(slotKinds(line(element, 11))).toEqual(["new +20", "new +20", "new +20", "locked"]);
    expect(text(line(element, 11), ".hatch-line__waiting")).toBe("0 → 60 waiting of 60");
    expect(text(element, ".hatch-add__warning")).toBe(
      "59 fit in housing; 2 wait for room",
    );
    // Short, in the housing row; in full on hover (owner, 15 Nov).
    expect(text(element, ".hatch-housing__over")).toBe("15 over: they wait for room");
    expect(element.querySelector<HTMLElement>(".hatch-housing__over")!.title).toBe(
      "Over by 15: the rest hatch and wait in the Hatchery for room.",
    );

    type(box(element), "59");
    expect(element.querySelector<HTMLElement>(".hatch-add__warning")!.hidden).toBe(true);
    expect(element.querySelector(".hatch-housing__over")).toBeNull();
    // More than the queue takes is clamped to it.
    type(box(element), "500");
    expect(box(element).value).toBe("61");

    addButton(element).click();
    await flush();
    expect(actions.add).toHaveBeenCalledOnce();
    expect(actions.add).toHaveBeenCalledWith(11, "C1", 61);
    expect(text(element, ".monsters-status")).toBe("Added 60 of 61 Pokeys — out of goo: Goo 15,000 spent.");
  });

  it("fills the queue even when housing is full, said once by the housing bar (#169)", () => {
    const full = twoHatcheries({
      monsters: { saved: T0, housed: { C1: 108 }, hid: [10, 11], h: [["", 0, []], ["", 0, []]], hstage: [0, 0] },
    });
    const { element } = setup(full, { monster: "C1" });
    expect(maxButton(element).textContent).toBe("Max (81)");
    maxButton(element).click();
    expect(box(element).value).toBe("81");
    expect(addButton(element).disabled).toBe(false);
    // Said once, by the housing bar above: no line under Add (owner, desk 18 Dec 2026).
    expect(element.querySelector<HTMLElement>(".hatch-add__warning")!.hidden).toBe(true);
    type(box(element), "4");
    expect(element.querySelector<HTMLElement>(".hatch-add__warning")!.hidden).toBe(true);
    expect(addButton(element).disabled).toBe(false);
  });

  it("climbs faster while + is held", () => {
    vi.useFakeTimers();
    const { element } = setup(twoHatcheries(), { buildingId: 11, monster: "C1" });
    const plus = element.querySelector<HTMLButtonElement>(".hatch-add__step--plus")!;
    expect(box(element).value).toBe("0");
    plus.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0, pointerId: 1 }));
    expect(box(element).value).toBe("1");
    vi.advanceTimersByTime(HOLD_DELAY_MS + 3000);
    const held = Number(box(element).value);
    expect(held).toBeGreaterThan(20);
    plus.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, button: 0, pointerId: 1 }));
    expect(text(element, ".hatch-add__words")).toBe("Add");
  });

  it("steps by 5 and 10 beside +, up to Max (#268, E)", () => {
    const { element } = setup(twoHatcheries(), { buildingId: 11, monster: "C1" });
    const jumps = [...element.querySelectorAll<HTMLButtonElement>(".hatch-add__jump")];
    expect(jumps.map((jump) => jump.textContent)).toEqual(["+5", "+10"]);
    jumps[0]!.click();
    expect(box(element).value).toBe("5");
    jumps[1]!.click();
    expect(box(element).value).toBe("15");
    expect(text(element, ".hatch-add__words")).toBe("Add");
    maxButton(element).click();
    expect(jumps.every((jump) => jump.disabled)).toBe(true);
  });

  it("adds what was typed on the first press of Add", async () => {
    const { element, actions } = setup(twoHatcheries(), { buildingId: 11, monster: "C1" });
    const input = box(element);
    input.focus();
    input.value = "5";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    expect(text(element, ".hatch-add__words")).toBe("Add");
    expect(text(line(element, 11), ".hatch-line__waiting")).toBe("0 → 4 waiting of 60");
    // The press lands on the button's words and takes the focus out of the
    // box, whose redraw runs before the release: the words must be the same
    // node after it, or the browser drops the click (#268).
    const add = addButton(element);
    const pressed = add.querySelector(".hatch-add__words");
    add.focus();
    input.dispatchEvent(new Event("change", { bubbles: true }));
    expect(add.querySelector(".hatch-add__words")).toBe(pressed);
    expect(pressed!.isConnected && !add.disabled).toBe(true);
    add.click();
    await flush();
    expect(actions.add).toHaveBeenCalledOnce();
    expect(actions.add).toHaveBeenCalledWith(11, "C1", 5);
  });

  it("says how much goo is missing, or more silos when the price is over the goo cap", () => {
    const poor = { resources: { r1: 0, r2: 0, r3: 0, r4: 100 } } as Partial<BaseLoadResponse>;
    const short = setup(twoHatcheries(poor), { buildingId: 11, monster: "C1" });
    expect(text(short.element, ".hatch-add__gate")).toBe("Need Goo 150 more");

    const capped = setup(
      twoHatcheries({ ...poor, caps: { r1: 200, r2: 200, r3: 200, r4: 200 } }),
      { buildingId: 11, monster: "C1" },
    );
    expect(text(capped.element, ".hatch-add__gate")).toBe(
      "Need more silos: this costs more than your storage holds.",
    );
  });
});

describe("HatchTab: countdowns", () => {
  it("ticks hatching now, and asks the server once when monsters finish", () => {
    let now = T0;
    const save = loadOf(
      {
        monsters: {
          saved: T0,
          housed: {},
          hid: [10, 11],
          h: [
            ["C1", 5, []],
            ["C1", 5, []],
          ],
          hstage: [1, 1],
        },
      },
      [building(10, 13, 3), building(11, 13, 3)],
    );
    const { tab, api, element } = setup(save, {}, () => now);
    now = T0 + 3;
    tab.tick();
    expect(nowCard(element, 10).querySelector(".hatch-clock")!.textContent).toBe("2s left");
    // Pokeys take 15 s: 13 of them done.
    expect(nowCard(element, 10).querySelector<HTMLElement>(".hatch-now__fill")!.style.width).toBe("86.7%");
    expect(api.state).not.toHaveBeenCalled();
    now = T0 + 5;
    tab.tick();
    tab.tick();
    expect(api.state).toHaveBeenCalledOnce();
  });
});

describe("HatchTab: with a Hatchery Control Centre", () => {
  const hccYard = () =>
    loadOf(
      {
        monsters: {
          saved: T0,
          housed: {},
          hid: [10, 11],
          h: [
            ["C1", 9, []],
            ["", 0, []],
          ],
          hstage: [1, 0],
          hcc: [["C3", 4, 1]],
        },
      },
      [building(10, 13, 3), building(11, 13, 3), building(20, 16, 1)],
    );

  it("shows each hatchery's monster and the shared queue's stacks, and adds to the shared queue", async () => {
    const { element, actions } = setup(hccYard(), { buildingId: 10, monster: "C3" });
    more(element);
    const hcc = element.querySelector<HTMLElement>(".hatch-line--hcc")!;
    // No "Hatchery Control Centre, 4 waiting of 140" head (owner, 15 Nov).
    expect(hcc.querySelector(".hatch-line__head, .hatch-line__title, .hatch-line__waiting")).toBeNull();
    expect(hcc.textContent).not.toMatch(/Control Centre|waiting of/);
    expect(spokenText(nowCard(element, 10))).toBe("Hatchery 1 Pokey 9s");
    // The idle hatchery would take the Bolt chosen at once.
    expect(spokenText(nowCard(element, 11))).toBe("Hatchery 2 Starts now");
    // Built like the hatching card: picture and words in one `__body`, which the
    // HCC row stacks; loose on the card, "Starts now" sat beside the picture and
    // ran out of the tile (owner, 23 Nov).
    for (const id of [10, 11]) {
      const card = nowCard(element, id);
      expect(card.querySelector(".hatch-now__body > .hatch-now__picture")).toBeInstanceOf(HTMLElement);
      expect(card.querySelector(".hatch-now__body > .hatch-now__words > .hatch-now__state")).toBeInstanceOf(HTMLElement);
      expect(card.querySelector(":scope > .hatch-now__picture, :scope > .hatch-now__state")).toBeNull();
    }
    // Word and number apart: the card shows "#2", the word only for a screen reader (owner, 15 Nov).
    const label = nowCard(element, 11).querySelector(".hatch-now__label")!;
    expect(label.querySelector(".hatch-now__label-word")?.textContent).toBe("Hatchery");
    expect(label.querySelector(".hatch-now__label-number")?.textContent).toBe("2");
    // The HCC tops up its Bolts (Bolt ×4 → 5), and hatchery 2 takes a Bolt off it at once.
    expect(slotKinds(hcc)).toEqual(["Bolt ×4", "empty", "empty", "empty", "empty", "empty", "empty"]);
    expect(text(hcc, ".hatch-line__done")).toBe("55s");
    // Clear all sits in the totals row, after the stacks.
    expect(hcc.querySelector(".hatch-line__totals > .hatch-clear")).not.toBeNull();

    hcc.querySelector<HTMLButtonElement>('.hatch-slot[data-slot="1"]')!.click();
    await flush();
    expect(actions.remove).toHaveBeenLastCalledWith("hcc", 1, 1);

    // No question first (owner, 12 Nov).
    nowCard(element, 10).click();
    await flush();
    expect(actions.remove).toHaveBeenLastCalledWith(10, 0, 1);

    // Clear all empties the shared queue; each hatchery's own monster is not asked about.
    hcc.querySelector<HTMLButtonElement>(".hatch-clear")!.click();
    expect(text(element, ".hatch-clear--confirm")).toBe("Clear 4? Goo 1,400 back Clear Keep");
    element.querySelector<HTMLButtonElement>(".hatch-clear__yes")!.click();
    await flush();
    expect(actions.clear).toHaveBeenLastCalledWith("hcc");

    type(box(element), "3");
    // One queue: no "Adding to the shared queue" (owner, 15 Nov).
    expect(element.querySelector<HTMLElement>(".hatch-add__to")!.hidden).toBe(true);
    expect(text(element, ".hatch-add__words")).toBe("Add");
    addButton(element).click();
    await flush();
    expect(actions.add).toHaveBeenLastCalledWith("hcc", "C3", 3);
  });

  /**
   * Inferno monsters in the main yard's HCC (owner, 13 Dec 2026,
   * `hccInferno.ts`): after the Descent, the grid lists the Strongbox's
   * unlocked ones after an "Inferno" heading, priced in Magma, with the Magma
   * block over Add. Before it (no `infernohatch`), nothing changes.
   */
  const infernoYard = (infernohatch: Record<string, number> | null = { IC1: 3, IC2: 2 }) =>
    ({
      ...hccYard(),
      type: "main",
      iresources: { r1: 0, r2: 0, r3: 0, r4: 30_000, r1max: 1, r2max: 1, r3max: 1, r4max: 100_000 },
      ...(infernohatch ? { infernohatch } : {}),
    }) as BaseLoadResponse;

  it("lists the unlocked Inferno monsters after an Inferno heading, with the Magma block, and adds them to the HCC", async () => {
    const { element, actions } = setup(infernoYard(), { buildingId: 10, monster: "IC1" });
    const divider = element.querySelector<HTMLElement>(".hatch__divider")!;
    expect(divider.textContent).toBe("Inferno");
    // The heading comes after every surface tile and before the Inferno ones.
    const items = [...element.querySelectorAll<HTMLElement>(".hatch-monster, .hatch__divider")];
    const at = items.indexOf(divider);
    expect(items.slice(at + 1).map((item) => item.classList.contains("hatch-monster--inferno"))).toEqual([true, true]);
    expect(items.slice(0, at).some((item) => item.classList.contains("hatch-monster--inferno"))).toBe(false);
    expect(monster(element, "IC1")).not.toBeNull();
    expect(monster(element, "IC2")).not.toBeNull();
    // Malphus (IC3) is not unlocked in the Strongbox: not offered.
    expect(monster(element, "IC3")).toBeNull();

    const magma = element.querySelector<HTMLElement>(".hatch-magma")!;
    expect(magma.hidden).toBe(false);
    expect(text(magma, ".hatch-magma__purse")).toMatch(/30,000 \/ 100,000/);
    expect(magma.querySelector('[role="meter"]')!.getAttribute("aria-valuenow")).toBe("30000");

    type(box(element), "2");
    expect(text(magma, ".hatch-magma__add")).toMatch(/Spend.*4,000/);
    addButton(element).click();
    await flush();
    expect(actions.add).toHaveBeenLastCalledWith("hcc", "IC1", 2);
  });

  it("before the Descent (no infernohatch) shows no Inferno heading, monsters or Magma block", () => {
    const { element } = setup(infernoYard(null), { buildingId: 10 });
    expect(element.querySelector(".hatch__divider")).toBeNull();
    expect(element.querySelector(".hatch-monster--inferno")).toBeNull();
    expect(element.querySelector<HTMLElement>(".hatch-magma")!.hidden).toBe(true);
  });

  it("numbers no hatchery in the yard: the shared queue has none to choose", () => {
    const { markHatcheries } = setup(hccYard(), { buildingId: 10 });
    expect(markHatcheries).toHaveBeenCalled();
    expect(markHatcheries.mock.calls.every(([marks]) => marks === null)).toBe(true);
  });

  it("says no line about hatched monsters waiting for room (owner, 16 Dec 2026); the card keeps its state", () => {
    // Hatchery 10's Pokey is done and stalled; hatchery 11 is still hatching a Bolt.
    const stalled = loadOf(
      {
        monsters: {
          saved: T0,
          housed: { C1: 108 },
          hid: [10, 11],
          h: [
            ["C1", 0, []],
            ["C3", 9, []],
          ],
          hstage: [2, 1],
          hcc: [["C1", 6, 1]],
        },
      },
      [building(10, 13, 3), building(11, 13, 3), building(20, 16, 1)],
    );
    const { element } = setup(stalled, { buildingId: 10, monster: "C1" });
    expect(spokenText(nowCard(element, 10))).toBe("Hatchery 1 Pokey Needs housing");
    expect(element.querySelector(".hatch-message__title")).toBeNull();
    expect(element.querySelector(".hcc-warn")).toBeNull();
    expect(element.textContent).not.toContain("waiting");
  });

  it("calls a finished monster in an upgrading hatchery paused, not waiting for housing", () => {
    // The owner's bug (16 Dec 2026): housing 640 of 2,160 and the Hatch tab said
    // "Housing full · 1 waiting". The monster sat finished in Hatchery 5, which
    // was upgrading: it keeps it until the upgrade is over (Flash, BUILDING13.as:313).
    const upgrading = loadOf(
      {
        monsters: {
          saved: T0,
          housed: { C1: 10 },
          hid: [10, 11],
          h: [
            ["C3", 9, []],
            ["C1", 0, []],
          ],
          hstage: [1, 2],
          hcc: [],
        },
      },
      [building(10, 13, 3), building(11, 13, 3, { cU: 3_600 }), building(20, 16, 1)],
    );
    const { element } = setup(upgrading, { buildingId: 10, monster: "C1" });
    expect(spokenText(nowCard(element, 11))).toBe("Hatchery 2 Pokey Upgrading");
  });
});

describe("HatchTab: Finish now and Overdrive, behind one small link", () => {
  const link = (root: HTMLElement) => root.querySelector<HTMLButtonElement>(".hatch-line__boost-link")!;
  const finishButton = (root: HTMLElement) =>
    root.querySelector<HTMLButtonElement>(".hatch-boosts__finish .shiny-button")!;

  it("opens and closes with the link", () => {
    const { element } = setup();
    const boosts = element.querySelector<HTMLElement>(".hatch-boosts")!;
    expect(boosts.hidden).toBe(true);
    expect(link(element).getAttribute("aria-expanded")).toBe("false");
    link(element).click();
    expect(boosts.hidden).toBe(false);
    expect(link(element).getAttribute("aria-expanded")).toBe("true");
    link(element).click();
    expect(boosts.hidden).toBe(true);
  });

  it("disables Finish now with the reason when housing is full", () => {
    const full = twoHatcheries({
      monsters: { saved: T0, housed: { C1: 108 }, hid: [10], h: [["C1", 4, []]], hstage: [1] },
    });
    const { element } = setup(full);
    link(element).click();
    expect(finishButton(element).disabled).toBe(true);
    expect(element.querySelector(".hatch-boosts__reason")!.textContent).toBe("Housing full");
  });

  it("spends on the second tap only", async () => {
    const { element, actions } = setup();
    link(element).click();
    const finish = finishButton(element);
    expect(finish.disabled).toBe(false);
    finish.click();
    expect(actions.finish).not.toHaveBeenCalled();
    finish.click();
    await flush();
    expect(actions.finish).toHaveBeenCalledWith(10);
    expect(text(element, ".monsters-status")).toBe("Hatched 1 Bolt, 25 Pokeys for Shiny 12.");
  });

  it("offers the three Overdrives, or shows the one running beside the line", () => {
    const { element } = setup();
    const offers = [...element.querySelectorAll<HTMLButtonElement>(".hatch-boosts__overdrive .shiny-button")];
    expect(offers.map((button) => button.getAttribute("aria-label"))).toEqual([
      "4x, 30 Shiny",
      "6x, 50 Shiny",
      "10x, 100 Shiny",
    ]);
    const running = setup(twoHatcheries({ storedata: { HOD3: { q: 1, s: T0 - 600, e: T0 + 3000 } } }));
    expect(running.element.querySelector(".hatch-boosts__overdrive .shiny-button")).toBeNull();
    expect(running.element.querySelector(".hatch-boosts__running")!.textContent).toBe(
      "Overdrive 10x: every hatchery works 10 times as fast for 50m 0s.",
    );
    expect(text(line(running.element, 10), ".hatch-line__overdrive")).toBe("Overdrive 10x");
  });
});

describe("plural", () => {
  it("adds an s except to one, or to a name that ends in s, x or a full stop", () => {
    expect(plural("Bolt", 4)).toBe("Bolts");
    expect(plural("Bolt", 1)).toBe("Bolt");
    expect(plural("Slimeattikus", 3)).toBe("Slimeattikus");
    expect(plural("Project X", 3)).toBe("Project X");
    expect(plural("D.A.V.E.", 3)).toBe("D.A.V.E.");
  });
});

describe("HatchTab: the numbers in the yard (#268, B)", () => {
  it("hands the yard every hatchery's number and the chosen one, follows a switch, and clears on hide", () => {
    const { tab: hatch, element, markHatcheries } = setup(twoHatcheries(), { buildingId: 11 });
    const last = () => markHatcheries.mock.calls.at(-1)![0];
    expect(last()?.chosen).toBe(11);
    expect([...last()!.numbers]).toEqual([
      [10, 1],
      [11, 2],
    ]);
    tab(element, 10).click();
    expect(last()?.chosen).toBe(10);
    hatch.hide();
    expect(last()).toBeNull();
    hatch.show({});
    expect(last()?.chosen).toBe(10);
    hatch.destroy();
    expect(last()).toBeNull();
  });
});

describe("the HCC's levels 2 and 3 (beta 9): switcher, presets", () => {
  const hccAt = (level: number, extra: Partial<BaseLoadResponse> = {}) =>
    loadOf(
      {
        monsters: { saved: T0, housed: {}, hid: [10, 11], h: [["", 0, []], ["", 0, []]], hstage: [0, 0], hcc: [] },
        ...extra,
      },
      [building(10, 13, 3), building(11, 13, 3), building(20, 16, level)],
    );
  const click = (element: HTMLElement, label: RegExp) => {
    const button = [...element.querySelectorAll<HTMLButtonElement>("button")].find((one) =>
      label.test(one.getAttribute("aria-label") ?? one.textContent ?? ""),
    );
    if (!button) throw new Error(`no button ${label}`);
    button.click();
  };

  it("level 1: two presets, the switcher locked, the queue's three missing boxes locked", () => {
    const { element } = setup(hccAt(1));
    expect(element.classList.contains("hcc-on")).toBe(true);
    expect(element.querySelector(".hcc-stepper--locked")).not.toBeNull();
    expect(element.querySelectorAll(".hcc-box--locked")).toHaveLength(3);
    click(element, /^Presets$/);
    expect(element.querySelectorAll(".hcc-presets .hcc-row")).toHaveLength(2);
  });

  it("level 2: four presets and a 10-box queue", () => {
    const { element } = setup(hccAt(2));
    expect(element.querySelectorAll(".hcc-box--locked")).toHaveLength(0);
    click(element, /^Presets$/);
    expect(element.querySelectorAll(".hcc-presets .hcc-row")).toHaveLength(4);
  });

  it("a preset is built at its end and saved on Done, in order", async () => {
    const { element, actions } = setup(hccAt(2), { monster: "C1" });
    click(element, /^Presets$/);
    click(element, /^Make preset 1$/);
    expect(element.classList.contains("hcc-editing")).toBe(true);
    const editor = element.querySelector<HTMLElement>(".hcc-set")!;
    click(editor, /^10 more$/);
    click(editor, /^5 more$/);
    // The count waits for Add, as on the hatching panel (owner, 23 Nov 2026).
    expect(element.querySelectorAll(".hcc-boxes .hcc-box:not(.hatch-slot--empty)")).toHaveLength(0);
    click(editor, /^Add 15 /);
    click(element, /^Done/);
    await flush();
    expect(actions.presetSave).toHaveBeenCalledWith(0, [["C1", 15]]);
    expect(element.classList.contains("hcc-editing")).toBe(false);
  });

  it("the preset's Add stands under the count like hatching's, and keeps the order of the stacks", async () => {
    const { element, actions } = setup(hccAt(2), { monster: "C1" });
    click(element, /^Presets$/);
    click(element, /^Make preset 1$/);
    const editor = element.querySelector<HTMLElement>(".hcc-set")!;
    const add = editor.querySelector<HTMLButtonElement>(":scope > .hatch-add__add")!;
    expect(add.classList.contains("btn--primary")).toBe(true);
    expect(add.textContent).toBe("Add");
    expect(add.previousElementSibling?.classList.contains("hatch-add__controls")).toBe(true);
    // Nothing chosen to add yet: Add waits.
    expect(add.disabled).toBe(true);
    const choose = (id: string) => element.querySelector<HTMLElement>(`.hatch-monster[data-monster="${id}"]`)!.click();
    const set = (count: number) => {
      const input = editor.querySelector<HTMLInputElement>(".hatch-add__count")!;
      input.value = String(count);
      input.dispatchEvent(new Event("change"));
    };
    set(30);
    add.click();
    choose("C3");
    // A newly chosen monster starts from 0, as hatching does.
    expect(editor.querySelector<HTMLInputElement>(".hatch-add__count")!.value).toBe("0");
    set(40);
    add.click();
    choose("C1");
    set(30);
    // The same Add node all along: a redraw between press and release must not lose the click (#268).
    expect(editor.querySelector(".hatch-add__add")).toBe(add);
    add.click();
    click(element, /^Done/);
    await flush();
    expect(actions.presetSave).toHaveBeenCalledWith(0, [["C1", 30], ["C3", 40], ["C1", 30]]);
  });

  it("Add tops up the last stack when it is the same monster, and Done without Add keeps the preset as it was", async () => {
    const { element, actions } = setup(hccAt(2, { hccpresets: { home: [[["C3", 40], ["C1", 10]]] } }), { monster: "C1" });
    click(element, /^Presets$/);
    click(element, /^Preset 1, .*change it$/);
    const editor = element.querySelector<HTMLElement>(".hcc-set")!;
    click(editor, /^5 more$/);
    click(editor, /^Add 5 /);
    click(editor, /^5 more$/);
    click(element, /^Done/);
    await flush();
    // The second 5 was never added.
    expect(actions.presetSave).toHaveBeenCalledWith(0, [["C3", 40], ["C1", 15]]);
  });

  it("a count typed into the preset editor readies Add before the box loses focus", async () => {
    const { element, actions } = setup(hccAt(2), { monster: "C1" });
    click(element, /^Presets$/);
    click(element, /^Make preset 1$/);
    const editor = element.querySelector<HTMLElement>(".hcc-set")!;
    const add = editor.querySelector<HTMLButtonElement>(".hatch-add__add")!;
    const input = editor.querySelector<HTMLInputElement>(".hatch-add__count")!;
    expect(add.disabled).toBe(true);
    input.value = "7";
    input.dispatchEvent(new Event("input"));
    // Not drawn again while typing, and Add is ready (hatching does the same).
    expect(editor.querySelector(".hatch-add__count")).toBe(input);
    expect(add.disabled).toBe(false);
    add.click();
    // Add redraws the editor; the count box is the same one (a redraw while typing keeps it).
    expect(editor.querySelector(".hatch-add__count")).toBe(input);
    click(element, /^Done/);
    await flush();
    expect(actions.presetSave).toHaveBeenCalledWith(0, [["C1", 7]]);
  });

  /** The strip's housing, where the tab's own housing box hides behind a tap. */
  const stripHousing = (element: HTMLElement) => element.querySelector<HTMLElement>(".hcc-strip .hcc-housing")!;
  const addingPart = (element: HTMLElement) => stripHousing(element).querySelector<HTMLElement>(".hcc-housing__adding");
  /** The batch's "+N" beside the queue's blue number (desk card hatch-preview B, 28 Nov). */
  const batchNumber = (element: HTMLElement) => stripHousing(element).querySelector<HTMLElement>(".hcc-housing__batch--row");
  /** The same at the bar's end, which a phone shows instead (short form). */
  const batchAtBar = (element: HTMLElement) => stripHousing(element).querySelector<HTMLElement>(".hcc-housing__track > .hcc-housing__batch--track");

  it("the strip's housing bar shows the batch chosen in its own colour before Add (regression, 28 Nov)", () => {
    const { element } = setup(hccAt(2), { monster: "C1" });
    // Nothing chosen: the bar is housed and on the way only.
    expect(addingPart(element)).toBeNull();
    expect(batchNumber(element)).toBeNull();
    expect(batchAtBar(element)).toBeNull();
    // 5 Pokeys take 50 of the yard's 1,080, and the bar grows with the count.
    type(box(element), "5");
    expect(addingPart(element)!.style.width).toBe("4.63%");
    // The number says it too; the queue is empty, so no blue "+0" stands beside it.
    expect(batchNumber(element)!.textContent).toBe("+50");
    expect(stripHousing(element).querySelector(".hcc-housing__coming")).toBeNull();
    expect(batchNumber(element)!.classList.contains("hcc-housing__batch--over")).toBe(false);
    expect(batchAtBar(element)!.textContent).toBe("+50");
    expect(addingPart(element)!.classList.contains("hcc-housing__adding--over")).toBe(false);
    expect(stripHousing(element).title).toMatch(/this add 50$/);
    more(element);
    expect(addingPart(element)!.style.width).toBe("5.56%");
    expect(batchNumber(element)!.textContent).toBe("+60");
    // Back to none: the batch's part and number go.
    type(box(element), "0");
    expect(addingPart(element)).toBeNull();
    expect(batchNumber(element)).toBeNull();
    expect(batchAtBar(element)).toBeNull();
  });

  it("the queue's blue +N shows only when the queue adds something, and the batch's number follows it", () => {
    const empty = setup(hccAt(2)).element;
    expect(stripHousing(empty).querySelector(".hcc-housing__coming")).toBeNull();
    const { element } = setup(hccAt(2, { monsters: { saved: T0, housed: {}, hid: [10, 11], h: [["", 0, []], ["", 0, []]], hstage: [0, 0], hcc: [["C1", 6, 1]] } } as Partial<BaseLoadResponse>), { monster: "C1" });
    expect(stripHousing(element).querySelector(".hcc-housing__coming")!.textContent).toBe("+60");
    type(box(element), "5");
    expect(batchNumber(element)!.previousElementSibling!.classList.contains("hcc-housing__coming")).toBe(true);
  });

  it("past the room the batch still shows, in the warning colour, and the bar is scaled to fit", () => {
    const { element } = setup(hccAt(2), { monster: "C1" });
    type(box(element), "120");
    const part = addingPart(element)!;
    expect(part.classList.contains("hcc-housing__adding--over")).toBe(true);
    // 1,200 of a 1,080 room: the whole bar is the batch.
    expect(part.style.width).toBe("100%");
    expect(batchNumber(element)!.textContent).toBe("+1,200");
    expect(batchNumber(element)!.classList.contains("hcc-housing__batch--over")).toBe(true);
    expect(batchAtBar(element)!.textContent).toBe("+1K");
    expect(batchAtBar(element)!.classList.contains("hcc-housing__batch--over")).toBe(true);
  });

  it("level 1's locked boxes and the dashed batch stay while the count changes", () => {
    const { element } = setup(hccAt(1), { monster: "C1" });
    type(box(element), "5");
    expect(element.querySelectorAll(".hcc-box--locked")).toHaveLength(3);
    expect(element.querySelectorAll(".hatch-line--hcc .hatch-slot--preview").length).toBeGreaterThan(0);
    more(element);
    expect(element.querySelectorAll(".hcc-box--locked")).toHaveLength(3);
  });

  it("run from home, the strip's batch is measured against the outpost's housing", async () => {
    const outpost = loadOf(
      { monsters: { saved: T0, housed: {}, hid: [30], h: [["", 0, []]], hstage: [0], hcc: [] } },
      [building(30, 13, 3), building(40, 16, 3)],
    );
    // One housing of the two the main yard has: 540 room.
    delete (outpost.buildingdata as Record<string, unknown>)["2"];
    const state = vi.spyOn(yardApi, "state").mockResolvedValue(outpost as never);
    const { tab, element } = setup(hccAt(2), { monster: "C1" });
    await (tab as unknown as { goRemote(baseid: string): Promise<void> }).goRemote("o1");
    expect(element.classList.contains("hcc-remote")).toBe(true);
    type(box(element), "5");
    expect(addingPart(element)!.style.width).toBe("9.26%");
    expect(batchNumber(element)!.textContent).toBe("+50");
    state.mockRestore();
  });

  it("Send sends the slot and says what went in", async () => {
    const { element, actions } = setup(hccAt(3, { hccpresets: { home: [[["C1", 30], ["C3", 40], ["C1", 30]]] } }));
    click(element, /^Presets$/);
    const stacks = element.querySelector(".hcc-row__stacks")!;
    expect([...stacks.querySelectorAll(".hcc-stack__count")].map((one) => one.textContent)).toEqual(["×30", "×40", "×30"]);
    expect(element.querySelectorAll(".hcc-presets .hcc-row")).toHaveLength(6);
    click(element, /^Send preset 1/);
    await flush();
    expect(actions.presetSend).toHaveBeenCalledWith(0);
    expect(element.querySelector(".hcc-said")?.textContent).toContain("Added 100");
  });

});
