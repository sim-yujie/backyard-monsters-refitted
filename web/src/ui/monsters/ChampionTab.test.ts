// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { BaseLoadResponse, BuildingData, YardResponse } from "@/api/types";
import type { YardApi } from "@/api/yard";
import { YardStore } from "@/game/yard/YardStore";
import type { Notices } from "@/ui/maproom/Notices";
import { ChampionTab } from "./ChampionTab";
import { MONSTERS_TABS, INFERNO_MONSTERS_TABS, OUTPOST_MONSTERS_TABS } from "./tabs";

/**
 * The Champion tab (owner, 12 Nov 2026): the Champion Cage's controls and the
 * Chamber's in the Monsters screen. The controls themselves are
 * `ChampionPanel.test.ts`'s and `ChamberPanel.test.ts`'s; this checks which
 * show and where an Open lands.
 */

const T0 = 2_000_000;

const building = (
  id: number,
  t: number,
  l: number,
  extra: Partial<BuildingData> = {},
): BuildingData => ({
  id,
  t,
  l,
  X: id * 40,
  Y: 0,
  ...extra,
});

const setup = (
  buildings: BuildingData[],
  focus: { buildingId?: number } = {},
  views?: readonly ("cage" | "chamber" | "abilities")[],
) => {
  const api = {
    state: vi.fn(() => new Promise<YardResponse<null>>(() => undefined)),
  } as unknown as YardApi;
  const store = new YardStore({
    save: {
      error: 0,
      currenttime: T0,
      savetime: T0,
      resources: { r1: 0, r2: 0, r3: 0, r4: 0 },
      credits: 1_000,
      buildingdata: Object.fromEntries(buildings.map((one) => [String(one.id), one])),
      buildinghealthdata: {},
      storedata: {},
      monsters: { housed: {} },
    } as unknown as BaseLoadResponse,
    api,
    clock: () => T0,
    timers: { set: () => 0, clear: () => undefined },
  });
  const showTab = vi.fn();
  const tab = new ChampionTab(
    {
      binding: { store, scene: { selectBuilding: vi.fn() }, notices: {} as Notices },
      showTab,
    },
    undefined,
    views ? { views } : {},
  );
  document.body.replaceChildren(tab.element);
  tab.show(focus);
  return { tab, element: tab.element, showTab };
};

afterEach(() => {
  document.body.replaceChildren();
});

const HALL = building(1, 14, 6);
const CAGE = building(2, 114, 1);
const CHAMBER = building(3, 119, 1);

describe("Champion tab", () => {
  it("is the Cage's job, Freeze the Chamber's (owner, 15 Dec 2026); outposts and the Inferno have neither", () => {
    expect(MONSTERS_TABS.find((tab) => tab.id === "champion")!.buildings).toEqual([114]);
    expect(MONSTERS_TABS.find((tab) => tab.id === "freeze")!.buildings).toEqual([119]);
    for (const tabs of [OUTPOST_MONSTERS_TABS, INFERNO_MONSTERS_TABS]) {
      expect(tabs.some((tab) => tab.id === "champion" || tab.id === "freeze")).toBe(false);
    }
  });

  it("shows the cage's controls, and no Chamber part without a Chamber", () => {
    const { element } = setup([HALL, CAGE]);
    expect(element.querySelector(".champion-tab__cage .champion")).not.toBeNull();
    expect(element.querySelector<HTMLElement>(".champion-tab__chamber")!.hidden).toBe(true);
    expect(element.querySelector(".chamber")).toBeNull();
  });

  it("puts the Chamber in its own view, Cage | Chamber | Abilities, counting the frozen (owner, 30 Nov 2026)", () => {
    const { element } = setup([HALL, CAGE, CHAMBER]);
    const pills = [...element.querySelectorAll<HTMLButtonElement>(".champion-tab__view")];
    expect(pills.map((pill) => pill.textContent!.replace(/\s+/g, " ").trim())).toEqual([
      "Cage",
      expect.stringMatching(/^Chamber\s*\u2744\uFE0E?0$/),
      "Abilities0",
    ]);
    expect(pills[1]!.getAttribute("aria-label")).toBe("Chamber, 0 frozen");
    // The cage shows first; the Chamber is a tap away, not under the cage.
    expect(element.querySelector<HTMLElement>(".champion-tab__cage-view")!.hidden).toBe(false);
    expect(element.querySelector<HTMLElement>(".champion-tab__chamber-view")!.hidden).toBe(true);
    pills[1]!.click();
    expect(element.querySelector<HTMLElement>(".champion-tab__cage-view")!.hidden).toBe(true);
    expect(element.querySelector<HTMLElement>(".champion-tab__chamber-view")!.hidden).toBe(false);
    expect(element.querySelector(".champion-tab__chamber .chamber")).not.toBeNull();
    expect(pills[1]!.getAttribute("aria-pressed")).toBe("true");
  });

  it("opens on the Chamber view from the Chamber's Open button, and on the Cage from the Cage's", () => {
    const fromChamber = setup([HALL, CAGE, CHAMBER], { buildingId: 3 });
    expect(fromChamber.element.querySelector<HTMLElement>(".champion-tab__chamber-view")!.hidden).toBe(false);
    fromChamber.tab.show({ buildingId: 2 });
    expect(fromChamber.element.querySelector<HTMLElement>(".champion-tab__cage-view")!.hidden).toBe(false);
    expect(fromChamber.element.querySelector<HTMLElement>(".champion-tab__chamber-view")!.hidden).toBe(true);
  });

  it("has no Chamber pill without a Chamber, and opens on the Chamber when there is no Cage", () => {
    const cageOnly = setup([HALL, CAGE]);
    expect(cageOnly.element.querySelector<HTMLElement>(".champion-tab__view--chamber")!.hidden).toBe(true);
    const chamberOnly = setup([HALL, CHAMBER]);
    expect(chamberOnly.element.querySelector<HTMLElement>(".champion-tab__view--cage")!.hidden).toBe(true);
    expect(chamberOnly.element.querySelector<HTMLElement>(".champion-tab__chamber-view")!.hidden).toBe(false);
  });

  it("as the Cage's window offers Cage and Abilities only, and as the Chamber's Freeze the Chamber alone (owner, 15 Dec 2026)", () => {
    const cage = setup([HALL, CAGE, CHAMBER], { buildingId: 2 }, ["cage", "abilities"]);
    const switches = (root: HTMLElement) =>
      [...root.querySelectorAll<HTMLButtonElement>(".champion-tab__view")].filter((one) => !one.hidden).map((one) => one.className);
    expect(switches(cage.element)).toEqual([
      "champion-tab__view champion-tab__view--cage",
      "champion-tab__view champion-tab__view--abilities",
    ]);
    expect(cage.element.querySelector(".champion-tab__chamber .chamber")).toBeNull();
    const freeze = setup([HALL, CAGE, CHAMBER], { buildingId: 3 }, ["chamber"]);
    expect(freeze.element.querySelector<HTMLElement>(".champion-tab__views")!.hidden).toBe(true);
    expect(freeze.element.querySelector<HTMLElement>(".champion-tab__chamber-view")!.hidden).toBe(false);
    expect(freeze.element.querySelector<HTMLElement>(".champion-tab__cage-view")!.hidden).toBe(true);
    expect(freeze.element.querySelector(".champion-tab__cage .champion")).toBeNull();
  });

  it("destroys its panels with it", () => {
    const { tab, element } = setup([HALL, CAGE, CHAMBER]);
    tab.destroy();
    expect(element.isConnected).toBe(false);
    expect(element.querySelector(".champion")).toBeNull();
  });

  it("fits six tabs across a phone, and the local Tribe editor button steps aside for the windows", () => {
    const here = dirname(fileURLToPath(import.meta.url));
    const css = (path: string) =>
      readFileSync(resolve(here, path), "utf8").replace(/\r\n/g, "\n");
    const skin = css("../styles/skin.css");
    // Inside the phone block of skin.css, which closes at the first unindented brace.
    const start = skin.indexOf("@media (max-width: 620px), (max-height: 500px) {");
    const phone = skin.slice(start, skin.indexOf("\n}\n", start));
    expect(phone).toMatch(
      /:root\[data-skin\] \.monsters-screen \.tab-row > \.tabs__tab \{\s*padding-inline: 2px;\s*font-size: min\(var\(--text-sm\), 3vw\);/,
    );
    expect(css("../styles/tribe-editor.css")).toMatch(
      /:root:has\(\.map-dock--right > :not\(\[hidden\]\), \.monsters-screen:not\(\[hidden\]\)\) \.tribe-editor-open \{\s*visibility: hidden;/,
    );
  });
});
