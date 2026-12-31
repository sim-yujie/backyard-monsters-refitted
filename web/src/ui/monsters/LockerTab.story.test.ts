// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import type { BaseLoadResponse, BuildingData, LockerData, YardResponse } from "@/api/types";
import type { YardApi } from "@/api/yard";
import type { LockerActions } from "@/api/yardMonsters";
import { setInfernoNext } from "@/game/inferno/infernoNext";
import { monsterStory } from "@/game/monsters/monsterStories";
import { INFERNO_YARD } from "@/game/yard/ownYards";
import { YardStore } from "@/game/yard/YardStore";
import type { Notices } from "@/ui/maproom/Notices";
import { LockerTab } from "./LockerTab";

/**
 * Stats | Story on the chosen monster's plate (owner, 22 Dec 2026): a story is
 * readable once its monster is unlocked; before that the player sees only that
 * there is one. The texts themselves are never quoted here: the owner edits
 * them (`monsterStories.ts`).
 */

const T0 = 2_000_000;

const building = (id: number, t: number, l: number): BuildingData => ({ id, t, l, X: id * 40, Y: 0 });

const never = <R>() => new Promise<R>(() => undefined);

const setup = (lockerdata: LockerData, type: "main" | "inferno" = "main") => {
  let now = T0;
  const store = new YardStore({
    save: {
      error: 0,
      type,
      currenttime: T0,
      savetime: T0,
      resources: { r1: 0, r2: 0, r3: 1e8, r4: 0 },
      credits: 1_000,
      buildingdata: { "1": building(1, 14, 6), "2": building(2, 8, 2) },
      buildinghealthdata: {},
      storedata: {},
      lockerdata,
    } as unknown as BaseLoadResponse,
    api: { state: vi.fn(() => never<YardResponse<null>>()) } as unknown as YardApi,
    ...(type === "inferno" ? { target: INFERNO_YARD } : {}),
    clock: () => now,
    timers: { set: () => 0, clear: () => undefined },
  });
  const actions: LockerActions = {
    start: vi.fn(() => never<never>()),
    cancel: vi.fn(() => never<never>()),
    finish: vi.fn(() => never<never>()),
    instant: vi.fn(() => never<never>()),
    overdrive: vi.fn(() => never<never>()),
  };
  const tab = new LockerTab(
    { binding: { store, scene: { selectBuilding: vi.fn() }, notices: {} as Notices }, showTab: vi.fn() },
    actions,
  );
  // As the building's window does (BuildingWindow.ts).
  store.subscribe((change) => tab.update(change));
  document.body.replaceChildren(tab.element);
  tab.show({});
  const element = tab.element;
  return {
    element,
    store,
    pick: (id: string) => element.querySelector<HTMLButtonElement>(`.locker-card[data-monster="${id}"]`)!.click(),
    view: (name: "stats" | "story") =>
      element.querySelector<HTMLButtonElement>(`[role="tab"][data-about="${name}"]`)!.click(),
    page: () => element.querySelector(".champion__story")?.textContent ?? null,
    passTo: (seconds: number) => {
      now = seconds;
      store.tick();
      tab.tick();
    },
  };
};

type Setup = ReturnType<typeof setup>;

/** The page is shut: the one line and a padlock, no part of the story anywhere in the tab. */
const expectShut = ({ element, page }: Setup, id: string, name: string, unlocking = false): void => {
  expect(page()).toBe(unlocking ? `Story opens once ${name} is unlocked.` : `Unlock ${name} to read its story.`);
  expect(element.querySelector(".champion__story svg")).not.toBeNull();
  for (const sentence of monsterStory(id)!.split(/(?<=[.!?])\s+/)) {
    expect(element.innerHTML).not.toContain(sentence);
  }
};

const expectOpen = ({ element, page }: Setup, id: string): void => {
  expect(page()).toBe(monsterStory(id));
  expect(element.querySelector(".champion__story svg")).toBeNull();
};

afterEach(() => {
  document.body.replaceChildren();
  setInfernoNext(true);
});

describe("LockerTab: Stats | Story", () => {
  it("opens on Stats; Story shows an unlocked monster's story in the numbers' place", () => {
    const tab = setup({ C1: { t: 2 } });
    tab.pick("C1");
    expect(tab.page()).toBeNull();
    expect(tab.element.querySelector(".locker-detail__stats")).not.toBeNull();
    tab.view("story");
    expectOpen(tab, "C1");
    expect(tab.element.querySelector(".locker-detail__stats")).toBeNull();
    // What the plate is for stays under it.
    expect(tab.element.querySelector(".locker-detail__hatch")).not.toBeNull();
    tab.view("stats");
    expect(tab.page()).toBeNull();
    expect(tab.element.querySelector(".locker-detail__stats")).not.toBeNull();
  });

  it("keeps a locked monster's story shut, whether it can be started now or needs a higher Locker", () => {
    const tab = setup({ C1: { t: 2 } });
    tab.pick("C3");
    tab.view("story");
    expectShut(tab, "C3", "Bolt");
    tab.pick("C13");
    expectShut(tab, "C13", "Wormzer");
    // Story stays picked from one monster to the next.
    tab.pick("C1");
    expectOpen(tab, "C1");
  });

  it("keeps it shut while unlocking and opens it the moment the unlock ends", () => {
    const tab = setup({ C1: { t: 2 }, C4: { t: 1, s: T0 - 10, e: T0 + 60 } });
    tab.pick("C4");
    tab.view("story");
    expectShut(tab, "C4", "Fink", true);
    tab.passTo(T0 + 59);
    expectShut(tab, "C4", "Fink", true);
    tab.passTo(T0 + 61);
    expectOpen(tab, "C4");
  });

  it("opens it when the server's answer says unlocked (Instant, Finish now), and shuts it on a cancel", () => {
    const tab = setup({ C1: { t: 2 } });
    tab.pick("C5");
    tab.view("story");
    expectShut(tab, "C5", "Eye-ra");
    tab.store.mergeWrite({ lockerdata: { C1: { t: 2 }, C5: { t: 1, s: T0, e: T0 + 500 } } });
    expectShut(tab, "C5", "Eye-ra", true);
    tab.store.mergeWrite({ lockerdata: { C1: { t: 2 } } });
    expectShut(tab, "C5", "Eye-ra");
    tab.store.mergeWrite({ lockerdata: { C1: { t: 2 }, C5: { t: 2 } } });
    expectOpen(tab, "C5");
  });
});

describe("LockerTab: Stats | Story by keyboard", () => {
  it("keeps the focus on the picked tab over the redraw", () => {
    const { element } = setup({ C1: { t: 2 } });
    const story = element.querySelector<HTMLButtonElement>('[role="tab"][data-about="story"]')!;
    story.focus();
    story.click();
    const now = document.activeElement as HTMLElement;
    expect(now.dataset["about"]).toBe("story");
    expect(now.getAttribute("aria-selected")).toBe("true");
  });
});

describe("LockerTab: Stats | Story in the Strongbox", () => {
  it("has the Inferno monsters' stories, the starter's open and a locked one's shut", () => {
    const tab = setup({ IC1: { t: 2 } }, "inferno");
    tab.pick("IC1");
    tab.view("story");
    expectOpen(tab, "IC1");
    tab.pick("IC8");
    expectShut(tab, "IC8", "King Wormzer");
  });

  it("Gobbard: shut until the Cinder Pit gives him, not there at all while INFERNO_NEXT is off", () => {
    const tab = setup({ IC1: { t: 2 } }, "inferno");
    tab.pick("IC9");
    tab.view("story");
    expectShut(tab, "IC9", "Gobbard");
    tab.store.mergeWrite({ lockerdata: { IC1: { t: 2 }, IC9: { t: 2 } } });
    expectOpen(tab, "IC9");

    setInfernoNext(false);
    const closed = setup({ IC1: { t: 2 }, IC9: { t: 2 } }, "inferno");
    expect(closed.element.querySelector('[data-monster="IC9"]')).toBeNull();
  });
});
