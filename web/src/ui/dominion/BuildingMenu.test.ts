// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import type { PracticeView } from "@/api/dominionTypes";
import type { YardBuilding } from "@/game/yard/yardModel";
import { BuildingMenu, type BuildingMenuOptions } from "./BuildingMenu";

vi.hoisted(() => vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null));

const bodyButton = (label: string) =>
  Array.from(document.querySelectorAll("button")).find(button => button.textContent === label)!;

let menu: BuildingMenu;
const fixture = (prep: boolean, kind: "main" | "outpost" = "main", mine = true) => {
  const command = vi.fn();
  const layout = vi.fn();
  const map = vi.fn();
  const setSelected = vi.fn();
  const show = vi.fn();
  const content = document.createElement("div");
  const modal = document.createElement("div");
  document.body.append(content, modal);
  const state = {
    now: 100, endsAt: 200, preparing: prep, army: { capacity: 1000, used: 0, queue: [], housed: {}, champions: [] }, armies: [], yard: { kind, id: 16, mine, damage: 0, buildingdata: {}, buildinghealthdata: {}, champion: [] },
    cells: [{ id: 16, kind, mine, name: "Home" }],
    resources: { r1: 23_050_000, r2: 23_050_000, r3: 23_050_000, r4: 23_050_000 },
  } as unknown as PracticeView;
  command.mockResolvedValue(state);
  menu = new BuildingMenu({
    now: () => state.now,
    context: { overlay: { content, modal }, canvas: document.createElement("canvas") },
    camera: { worldToScreen: (at: { x: number; y: number }) => at },
    renderer: { setSelected },
    yard: { kind, buildings: [building(13), building(20)] },
    notices: { show },
    state, prep, command, order: command, refresh: vi.fn(), layout, map, practice: false, repair: vi.fn(),
  } as unknown as BuildingMenuOptions);
  return { command, state, layout, map, setSelected, show };
};

afterEach(() => {
  menu?.destroy();
  document.body.replaceChildren();
});

const yardOf = (of: BuildingMenu) => (of as unknown as { options: { yard: { buildings: YardBuilding[] } } }).options.yard;
const building = (type: number): YardBuilding => ({
  id: 1, name: "Building", type, level: 3, maxHp: 100, hp: null, fortification: 0, raw: { t: type }, box: { width: 100 }, centreX: 0, centreY: 0,
} as YardBuilding);

it("opens a tower in the native window with level, health, fortification and combat stats", () => {
  const { command, setSelected, state } = fixture(false);
  const tower = { ...building(20), name: "Cannon Tower", hp: 750, maxHp: 1000, fortification: 2 };
  menu.select(tower);
  const window = document.querySelector<HTMLElement>(".building-window.kit[data-plain][data-tab=upgrade]")!;
  expect(window.hidden).toBe(false);
  expect(window.querySelector(".panel__title")?.textContent).toBe("Cannon Tower · Level 3");
  expect(window.querySelector(".building-window__upgrade .building-panel--hosted")).not.toBeNull();
  expect(window.querySelector(".building-health__words")?.textContent).toBe("750 / 1,000");
  expect(window.querySelector(".building-health__fortify")?.textContent).toBe("F2");
  const stats = window.querySelector(".building-panel__info")!;
  expect(stats.textContent).toMatch(/Range.*\d+\/s/);
  expect(stats.querySelector('[aria-label="Damage"]')).not.toBeNull();
  expect(document.querySelector(".building-panel:not(.building-panel--hosted)")).toBeNull();

  expect(menu.interacting).toBe(false);
  const updated = { ...tower, hp: 800 };
  expect(menu.refreshJob(state, { buildings: [updated] } as unknown as BuildingMenuOptions["yard"])).toBe(true);
  expect(window.isConnected).toBe(true);
  expect(window.querySelector(".building-health__words")?.textContent).toBe("800 / 1,000");

  window.querySelector<HTMLButtonElement>('[aria-label="Close Cannon Tower"]')!.click();
  expect(document.querySelector(".building-window")).toBeNull();
  expect(setSelected).toHaveBeenLastCalledWith(null);
  expect(command).not.toHaveBeenCalled();
});

it("keeps a rival's masked stats private and closes the window on Escape", () => {
  fixture(false, "main", false);
  menu.select({ ...building(20), name: "Cannon Tower" });
  const window = document.querySelector(".building-window")!;
  expect(window.querySelector(".panel__title")?.textContent).toBe("Cannon Tower");
  expect(window.querySelector(".building-health__bar")).toBeNull();
  expect(window.querySelector(".building-panel__info")?.textContent).toBe("");
  window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  expect(document.querySelector(".building-window")).toBeNull();
});

it("opens the native job and upgrade tabs directly, retaining the selected monster after a refresh", () => {
  const { state } = fixture(false);
  const hatchery = building(13);
  menu.select(hatchery);
  const window = document.querySelector<HTMLElement>(".building-window.kit")!;
  expect(window.dataset.tab).toBe("hatch");
  expect(document.querySelector(".dm-window")).toBeNull();
  window.querySelector<HTMLButtonElement>('[data-monster="C12"]')!.click();
  expect(menu.refreshJob({ ...state }, { buildings: [hatchery] } as unknown as BuildingMenuOptions["yard"])).toBe(true);
  expect(window.querySelector(".hatch-info__name")?.textContent).toBe("D.A.V.E.");
  window.querySelector<HTMLButtonElement>(".building-window__tab--upgrade")!.click();
  expect(menu.interacting).toBe(false);
  expect(menu.refreshJob(state, { buildings: [hatchery] } as unknown as BuildingMenuOptions["yard"])).toBe(true);
  expect(window.dataset.tab).toBe("upgrade");
  expect(bodyButton("Move building")).toBeTruthy();
  window.querySelector<HTMLButtonElement>(".building-window__tab--job")!.click();
  expect(window.querySelector(".hatch-info__name")?.textContent).toBe("D.A.V.E.");
});

it("never exposes monster tabs when scouting a rival", () => {
  fixture(false, "main", false);
  menu.select(building(13));
  expect(document.querySelector(".building-window[data-plain]")).not.toBeNull();
  expect(document.querySelector(".hatch")).toBeNull();
});

it("offers layout editing but disables the Hatchery and Map Room in preparation", () => {
  const { command, layout, map } = fixture(true);
  menu.select(building(13));
  expect(document.querySelector<HTMLButtonElement>(".hatch-add__add")?.disabled).toBe(true);
  expect(document.querySelector(".hatch-add__gate")?.textContent).toContain("event starts");
  document.querySelector<HTMLButtonElement>(".building-window__tab--upgrade")!.click();
  bodyButton("Move building").click();
  expect(layout).toHaveBeenCalledOnce();

  menu.select(building(11));
  expect(bodyButton("Open Map").getAttribute("aria-disabled")).toBe("true");
  bodyButton("Open Map").click();
  expect(map).not.toHaveBeenCalled();
  menu.build();
  menu.kits();
  expect(command).not.toHaveBeenCalled();
  expect(document.querySelector(".popup-backdrop")).toBeNull();
});

it("requires confirming a resource-paid kit on an owned live outpost", async () => {
  const { command } = fixture(false, "outpost");
  menu.kits();
  expect(bodyButton("Buy Regular Kit").disabled).toBe(false);
  // What is in a kit is pictures, as in the game's own Starter Kits window.
  const items = [...document.querySelectorAll(".win-starter .starter-card:first-child .starter-card__item")];
  expect(items.length).toBeGreaterThan(5);
  expect(items.every(item => item.querySelector("img") && item.getAttribute("aria-label"))).toBe(true);
  expect(bodyButton("Buy Mega Kit").getAttribute("aria-disabled")).toBe("true");
  bodyButton("Buy Regular Kit").click();
  expect(command).not.toHaveBeenCalled();
  expect(menu.interacting).toBe(true);
  bodyButton("Confirm purchase").click();
  expect(command).toHaveBeenCalledExactlyOnceWith({ kind: "kit", cell: 16, kit: 1 });
  await vi.waitFor(() => expect(document.querySelector(".popup-backdrop")).toBeNull());
});

it("opens the game's own Build window at an outpost, without Shiny or workers", () => {
  const { command } = fixture(false, "outpost");
  menu.build();
  const window = document.querySelector<HTMLElement>(".build-menu")!;
  expect(window.hidden).toBe(false);
  expect(window.textContent).not.toMatch(/instantly|Top up|worker[s]? free|\d+ \/ \d+ free/i);
  window.querySelector<HTMLButtonElement>("#build-tab-buildings")!.click();
  const types = [...window.querySelectorAll<HTMLElement>(".build-tile")].map(tile => Number(tile.dataset["type"]));
  // Housing, Hatchery, Control Center, Flinger and Juicer, as in the normal game.
  expect(types).toEqual(expect.arrayContaining([15, 13, 16, 5, 9]));
  expect(command).not.toHaveBeenCalled();
  menu.build();
  expect(window.hidden).toBe(true);
});

it("asks for a Hatchery first, as the normal game does, in an outpost without one", () => {
  const { show } = fixture(false, "outpost");
  const housing = building(15);
  menu.select(housing);
  yardOf(menu).buildings = [housing];
  document.querySelector<HTMLButtonElement>(".housing-living__hatch")!.click();
  expect(show).toHaveBeenCalledWith("build-first", "Build a Hatchery first.", expect.anything());
  expect(document.querySelector<HTMLElement>(".building-window")!.dataset.tab).toBe("housing");

  yardOf(menu).buildings = [housing, { ...building(13), id: 8 }, { ...building(13), id: 5 }];
  document.querySelector<HTMLButtonElement>(".housing-living__hatch")!.click();
  expect(document.querySelector<HTMLElement>(".building-window")!.dataset.tab).toBe("hatch");
});

it("says in one line that a building has no use in the event", () => {
  fixture(false);
  for (const type of [12, 19, 133, 134, 150]) {
    menu.select(building(type));
    expect(document.querySelector(".building-panel__note")?.textContent).toBe("Not used in Dominion.");
  }
  menu.select(building(11));
  expect(document.querySelector(".building-panel__note")).toBeNull();
});

it("offers Move monsters in Housing once there is a second yard, while the event runs", () => {
  const { state } = fixture(false);
  const moveMonsters = vi.fn();
  const { options } = menu as unknown as { options: BuildingMenuOptions };
  options.moveMonsters = moveMonsters;
  const moveButton = () => document.querySelector<HTMLButtonElement>(".housing-living__move");
  const army = { cell: 16, housed: {}, capacity: 100, used: 0, hatcheries: [], hcc: null };
  (state as { armies: unknown[] }).armies = [army];
  menu.select(building(15));
  expect(moveButton()).toBeNull();

  menu.select(null);
  (state as { armies: unknown[] }).armies = [army, { ...army, cell: 17 }];
  menu.select(building(15));
  moveButton()!.click();
  expect(moveMonsters).toHaveBeenCalledOnce();

  menu.select(null);
  options.prep = true;
  menu.select(building(15));
  expect(moveButton()).toBeNull();
});
