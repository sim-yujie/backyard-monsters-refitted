// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import type { YardUiBinding } from "@/game/yard/YardStore";
import type { YardBuilding } from "@/game/yard/yardModel";
import { BuildingWindow, jobTabFor } from "./BuildingWindow";
import { MonsterBuilding, MonstersTabId, type MonstersTab, type MonstersTabDefinition } from "./monstersTab";
import { jobFor } from "./tabs";
import { BLACK_SPURTZ_TYPE } from "@/game/yard/spurtzReward";

const binding = (kind: "main" | "outpost" | "inferno", buildings: YardBuilding[] = []): YardUiBinding =>
  ({
    store: { kind, yard: { buildings }, subscribe: () => () => undefined },
    scene: { selectBuilding: () => undefined },
    notices: {},
  }) as unknown as YardUiBinding;

const building = (id: number, type: number, name: string, level = 2): YardBuilding =>
  ({ id, type, name, level }) as unknown as YardBuilding;

describe("A monster building's job (owner, 15 Dec 2026)", () => {
  it("gives every monster building of the main yard its own job; nothing is left out", () => {
    const jobs = [
      [MonsterBuilding.LOCKER, MonstersTabId.UNLOCK, "Unlock"],
      [MonsterBuilding.HATCHERY, MonstersTabId.HATCH, "Hatch"],
      [MonsterBuilding.HCC, MonstersTabId.HATCH, "Hatch"],
      [MonsterBuilding.HOUSING, MonstersTabId.HOUSING, "Housing"],
      [MonsterBuilding.JUICER, MonstersTabId.JUICE, "Juice"],
      [MonsterBuilding.BUNKER, MonstersTabId.BUNKER, "Bunker"],
      [MonsterBuilding.ACADEMY, MonstersTabId.TRAIN, "Train"],
      [MonsterBuilding.LAB, MonstersTabId.LAB, "Lab"],
      [MonsterBuilding.CHAMPION_CAGE, MonstersTabId.CHAMPION, "Champion"],
      [MonsterBuilding.CHAMPION_CHAMBER, MonstersTabId.FREEZE, "Freeze"],
    ] as const;
    for (const [type, id, label] of jobs) {
      const job = jobTabFor(binding("main"), type);
      expect([job?.id, job?.label], String(type)).toEqual([id, label]);
    }
    // Not a monster building: no window, its panel as before.
    expect(jobTabFor(binding("main"), 14)).toBeNull();
    expect(jobTabFor(binding("main"), MonsterBuilding.HOUSING_BUNKER)).toBeNull();
  });

  it("keeps to what an outpost can build: Hatch, Housing, Juice and Bunker", () => {
    expect(jobFor("outpost", MonsterBuilding.LOCKER)).toBeNull();
    expect(jobFor("outpost", MonsterBuilding.ACADEMY)).toBeNull();
    expect(jobFor("outpost", MonsterBuilding.CHAMPION_CAGE)).toBeNull();
    expect(jobFor("outpost", MonsterBuilding.HATCHERY)?.id).toBe(MonstersTabId.HATCH);
    expect(jobFor("outpost", MonsterBuilding.HCC)?.id).toBe(MonstersTabId.HATCH);
    expect(jobFor("outpost", MonsterBuilding.HOUSING)?.id).toBe(MonstersTabId.HOUSING);
    expect(jobFor("outpost", MonsterBuilding.JUICER)?.id).toBe(MonstersTabId.JUICE);
    expect(jobFor("outpost", MonsterBuilding.BUNKER)?.id).toBe(MonstersTabId.BUNKER);
  });

  it("names the Inferno's in its own words: its Compound's job is Compound", () => {
    expect(jobFor("inferno", MonsterBuilding.HOUSING_BUNKER)?.label).toBe("Compound");
    expect(jobFor("inferno", MonsterBuilding.HOUSING)).toBeNull();
    expect(jobFor("inferno", MonsterBuilding.LOCKER)?.id).toBe(MonstersTabId.UNLOCK);
    expect(jobFor("inferno", MonsterBuilding.ACADEMY)?.id).toBe(MonstersTabId.TRAIN);
    expect(jobFor("inferno", MonsterBuilding.LAB)?.id).toBe(MonstersTabId.LAB);
    expect(jobFor("inferno", MonsterBuilding.JUICER)?.id).toBe(MonstersTabId.JUICE);
    expect(jobFor("inferno", MonsterBuilding.CHAMPION_CAGE)).toBeNull();
    expect(jobFor("inferno", MonsterBuilding.BUNKER)).toBeNull();
  });
});

describe("BuildingWindow: one window, the job first and Upgrade second", () => {
  afterEach(() => document.body.replaceChildren());

  const fakeJob = (id: MonstersTabId, label: string) => {
    const shown: unknown[] = [];
    let openJob: ((id: MonstersTabId) => void) | null = null;
    const definition: MonstersTabDefinition = {
      id,
      label,
      buildings: [],
      create: (context) => {
        openJob = (next) => context.showTab(next);
        const element = document.createElement("div");
        element.className = "fake-job";
        const tab: MonstersTab = {
          element,
          show: (focus) => shown.push(focus),
          update: () => undefined,
          tick: () => undefined,
          destroy: () => undefined,
        };
        return tab;
      },
    };
    return { definition, shown, ask: (next: MonstersTabId) => openJob?.(next) };
  };

  const setup = (buildings: YardBuilding[]) => {
    const onClose = vi.fn();
    const openJob = vi.fn();
    const window = new BuildingWindow({ binding: binding("main", buildings), onClose, openJob }).mount(document.body);
    return { window, onClose, openJob, element: window.element };
  };
  const title = (root: HTMLElement) => root.querySelector(".panel__title")!.textContent;
  const plates = (root: HTMLElement) =>
    [...root.querySelectorAll<HTMLButtonElement>(".building-window__tab")].map((one) => [
      one.textContent,
      one.getAttribute("aria-selected"),
    ]);

  it("opens on the job with the building's name and level, and Upgrade shows the building's card", () => {
    const locker = building(81, MonsterBuilding.LOCKER, "Monster Locker", 4);
    const { window, element } = setup([locker]);
    const job = fakeJob(MonstersTabId.UNLOCK, "Unlock");
    window.open(locker, job.definition, { monster: "C5" });
    expect(element.hidden).toBe(false);
    expect(title(element)).toBe("Monster Locker · Level 4");
    expect(plates(element)).toEqual([
      ["Unlock", "true"],
      ["Upgrade", "false"],
    ]);
    expect(element.dataset["tab"]).toBe("unlock");
    expect(job.shown.at(-1)).toEqual({ buildingId: 81, monster: "C5" });
    window.upgradeSlot.append(Object.assign(document.createElement("div"), { className: "card" }));
    element.querySelector<HTMLButtonElement>(".building-window__tab--upgrade")!.click();
    expect(element.dataset["tab"]).toBe("upgrade");
    expect(window.upgradeSlot.hidden).toBe(false);
    expect(element.querySelector<HTMLElement>(".building-window__job")!.hidden).toBe(true);
    expect(plates(element)).toEqual([
      ["Unlock", "false"],
      ["Upgrade", "true"],
    ]);
  });

  it("the job opens in the middle, the Upgrade card and a plain building's card at the side", () => {
    const locker = building(81, MonsterBuilding.LOCKER, "Monster Locker", 4);
    const { window, element } = setup([locker]);
    window.open(locker, fakeJob(MonstersTabId.UNLOCK, "Unlock").definition);
    expect(element.dataset["side"]).toBeUndefined();
    window.show("upgrade");
    expect(element.dataset["side"]).toBe("right");
    window.show("job");
    expect(element.dataset["side"]).toBeUndefined();
    window.close(true);
    window.open(building(5, 20, "Cannon Tower", 1), null);
    expect(element.dataset["side"]).toBe("right");
  });

  it("numbers a hatchery when there are several, and stays on the one clicked (follow=clicked)", () => {
    const one = building(587, MonsterBuilding.HATCHERY, "Hatchery", 3);
    const two = building(591, MonsterBuilding.HATCHERY, "Hatchery", 2);
    const { window, element } = setup([one, two]);
    window.open(two, fakeJob(MonstersTabId.HATCH, "Hatch").definition);
    expect(title(element)).toBe("Hatchery 2 · Level 2");
    // Another hatchery redrawn (picked on the Hatch tab) leaves the title alone.
    window.refresh({ ...one, level: 4 } as YardBuilding);
    expect(title(element)).toBe("Hatchery 2 · Level 2");
    // Its own level gained: the title follows.
    window.refresh({ ...two, level: 3 } as YardBuilding);
    expect(title(element)).toBe("Hatchery 2 · Level 3");
    expect(window.buildingId).toBe(591);
  });

  it("numbers a Housing too, as its block in the Housing tab's bar (window layout rule 2)", () => {
    const one = building(82, MonsterBuilding.HOUSING, "Housing", 6);
    const two = building(584, MonsterBuilding.HOUSING, "Housing", 5);
    const { window, element } = setup([two, one]);
    window.open(two, fakeJob(MonstersTabId.HOUSING, "Housing").definition);
    expect(title(element)).toBe("Housing 2 · Level 5");
    window.show("upgrade");
    expect(title(element)).toBe("Housing 2 · Level 5");
  });

  it("sends a tab's link to another job to the scene, and closes on the X or Escape", () => {
    const juicer = building(596, MonsterBuilding.JUICER, "Monster Juicer", 1);
    const { window, element, openJob, onClose } = setup([juicer]);
    const job = fakeJob(MonstersTabId.HOUSING, "Housing");
    window.open(juicer, job.definition);
    job.ask(MonstersTabId.JUICE);
    expect(openJob).toHaveBeenCalledWith(MonstersTabId.JUICE, undefined);
    element.querySelector<HTMLButtonElement>(".monsters-screen__close")!.click();
    expect(element.hidden).toBe(true);
    expect(onClose).toHaveBeenCalledTimes(1);
    window.open(juicer, job.definition);
    element.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expect(element.hidden).toBe(true);
    expect(onClose).toHaveBeenCalledTimes(2);
    // A quiet close (the scene moving on) does not call back.
    window.open(juicer, job.definition);
    window.close(true);
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it("opens any other building as its card alone: no tabs, the card, its name and level (owner, 17 Dec 2026)", () => {
    const goo = building(12, 3, "Goo Factory", 2);
    const { window, element, onClose } = setup([goo]);
    window.upgradeSlot.append(Object.assign(document.createElement("div"), { className: "card" }));
    window.open(goo, null);
    expect(element.hidden).toBe(false);
    expect(element.hasAttribute("data-plain")).toBe(true);
    expect(element.dataset["tab"]).toBe("upgrade");
    expect(element.dataset["job"]).toBeUndefined();
    expect(element.querySelector<HTMLElement>(".building-window__tabs")!.hidden).toBe(true);
    expect(window.upgradeSlot.hidden).toBe(false);
    expect(window.jobId).toBeNull();
    expect(title(element)).toBe("Goo Factory · Level 2");
    expect(element.querySelector(".monsters-screen__close")!.getAttribute("aria-label")).toBe("Close Goo Factory");
    // Asking for the job tab changes nothing: there is none.
    window.show("job");
    expect(element.dataset["tab"]).toBe("upgrade");
    element.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expect(element.hidden).toBe(true);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("wears the painted parts kit on every monster building's window and every building card with no job (desk win-layout1, batches 1 and 7)", () => {
    const hatchery = building(587, MonsterBuilding.HATCHERY, "Hatchery", 3);
    const locker = building(81, MonsterBuilding.LOCKER, "Monster Locker", 4);
    const goo = building(12, 3, "Goo Factory", 2);
    const academy = building(40, 26, "Monster Academy", 2);
    const { window, element } = setup([hatchery, locker, goo, academy]);
    window.open(hatchery, fakeJob(MonstersTabId.HATCH, "Hatch").definition);
    expect(element.classList.contains("kit")).toBe(true);
    // Its Upgrade tab is the same window: still the kit.
    window.show("upgrade");
    expect(element.classList.contains("kit")).toBe(true);
    window.close(true);
    window.open(locker, fakeJob(MonstersTabId.UNLOCK, "Unlock").definition);
    expect(element.classList.contains("kit")).toBe(true);
    window.close(true);
    // Batch 7: the Academy too, with its own root class (for a background of its own).
    window.open(academy, fakeJob(MonstersTabId.TRAIN, "Train").definition);
    expect(element.classList.contains("kit")).toBe(true);
    expect(element.classList.contains("win-academy")).toBe(true);
    window.close(true);
    window.open(goo, null);
    expect(element.classList.contains("kit")).toBe(true);
    // The Academy's own class goes with its job.
    expect(element.classList.contains("win-academy")).toBe(false);
  });

  it("brings the tabs back for a monster building after a plain one, and drops them again", () => {
    const goo = building(12, 3, "Goo Factory", 2);
    const locker = building(81, MonsterBuilding.LOCKER, "Monster Locker", 4);
    const { window, element } = setup([goo, locker]);
    const job = fakeJob(MonstersTabId.UNLOCK, "Unlock");
    window.open(goo, null);
    window.close(true);
    window.open(locker, job.definition);
    expect(element.hasAttribute("data-plain")).toBe(false);
    expect(element.querySelector<HTMLElement>(".building-window__tabs")!.hidden).toBe(false);
    expect(element.dataset["tab"]).toBe("unlock");
    expect(window.jobId).toBe(MonstersTabId.UNLOCK);
    window.close(true);
    window.open(goo, null);
    expect(element.hasAttribute("data-plain")).toBe(true);
    expect(element.querySelector<HTMLElement>(".building-window__job")!.hidden).toBe(true);
  });

  it("names a building of someone else's yard (no binding) without its level, and a Spurtz Cannon by its tier", () => {
    const visit = new BuildingWindow({ binding: null, onClose: vi.fn(), openJob: vi.fn() }).mount(document.body);
    visit.open(building(5, 14, "Town Hall", 7), null);
    expect(title(visit.element)).toBe("Town Hall");
    const { window, element } = setup([]);
    window.open(building(9, BLACK_SPURTZ_TYPE, "Black Spurtz Cannon", 3), null);
    expect(title(element)).toBe("Black Spurtz Cannon");
  });
});
