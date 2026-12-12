// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from "vitest";
import type { BaseLoadResponse, BuildingData, YardResponse } from "@/api/types";
import { yardApi } from "@/api/yard";
import type * as hatcheryModule from "@/api/yardHatchery";
import { hatcheryApi, hccOutposts, hccPeek, type HccPeekResponse, type HccPeekYard } from "@/api/yardHatchery";
import type { HatcheryMarks } from "@/game/yard/YardHatchMarks";
import { YardStore } from "@/game/yard/YardStore";
import type { Notices } from "@/ui/maproom/Notices";
import { HatchTab } from "./HatchTab";

vi.mock("@/api/yardHatchery", async (importOriginal) => {
  const real = await importOriginal<typeof hatcheryModule>();
  return { ...real, hccPeek: vi.fn(), hccOutposts: vi.fn() };
});

/**
 * The level 3 HCC's yard switcher (patch 10.1): an outpost the tab holds
 * opens on the tap, with no request; the outposts either side of the one
 * shown are looked at ahead, one look at a time; every request on the
 * outpost shown names it; what its answers leave is held for the next time;
 * and when the look fails the tab opens outposts with `yard/state` as before.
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

const monstersOf = (hcc: [string, number, number][] = []) => ({
  saved: T0,
  housed: {},
  hid: [10],
  h: [["", 0, []]],
  hstage: [0],
  hcc,
});

/** The main yard: HCC level 3, three outposts (o3 has no HCC, so the switcher skips it). */
const home = (): BaseLoadResponse =>
  ({
    error: 0,
    currenttime: T0,
    savetime: T0,
    resources: { r1: 0, r2: 0, r3: 0, r4: 1_000_000 },
    credits: 1_000,
    caps: { r1: 5e8, r2: 5e8, r3: 5e8, r4: 5e8 },
    buildingdata: Object.fromEntries(
      [building(1, 15, 6), building(2, 15, 6), building(10, 13, 3), building(20, 16, 3)].map((one) => [String(one.id), one]),
    ),
    buildinghealthdata: {},
    storedata: {},
    lockerdata: { C1: { t: 2 }, C3: { t: 2 } },
    academy: {},
    monsters: monstersOf(),
    outposts: [
      [10, 10, "o1"],
      [11, 10, "o2"],
      [12, 10, "o3"],
    ],
  }) as unknown as BaseLoadResponse;

/** An outpost as the look sends it: one housing, one hatchery, an HCC with `queued` Pokeys waiting. */
const look = (queued = 0): HccPeekYard =>
  ({
    savetime: T0,
    currenttime: T0,
    workers: { total: 1, busy: 0 },
    protected: 0,
    buildingdata: Object.fromEntries(
      [building(1, 15, 6), building(30, 13, 3), building(40, 16, 1)].map((one) => [String(one.id), one]),
    ),
    buildinghealthdata: {},
    storedata: {},
    monsters: { ...monstersOf(queued > 0 ? [["C1", queued, 1]] : []), hid: [30] },
    champion: [],
    mushrooms: {},
    researchdata: {},
  }) as unknown as HccPeekYard;

const peekMock = vi.mocked(hccPeek);
const listMock = vi.mocked(hccOutposts);

const answerFor = (ids: readonly string[]): HccPeekResponse => ({
  error: 0,
  now: T0,
  yards: Object.fromEntries(ids.filter((id) => id !== "o3").map((id) => [id, look()])),
});

const flush = async () => {
  for (let i = 0; i < 8; i++) await Promise.resolve();
};

const setup = () => {
  const store = new YardStore({
    save: home(),
    api: { state: vi.fn(() => new Promise(() => undefined)) } as never,
    clock: () => T0,
    timers: { set: () => 0, clear: () => undefined },
  });
  const tab = new HatchTab({
    binding: {
      store,
      scene: { selectBuilding: vi.fn(), markHatcheries: vi.fn<(marks: HatcheryMarks | null) => void>() },
      notices: {} as Notices,
    },
    showTab: vi.fn(),
  });
  document.body.replaceChildren(tab.element);
  tab.show({});
  return { tab, store, element: tab.element };
};

const arrow = (element: HTMLElement, label: "Next yard" | "Previous yard") =>
  element.querySelector<HTMLButtonElement>(`button.hcc-stepper__arrow[aria-label="${label}"]`)!;
const count = (element: HTMLElement) => element.querySelector(".hcc-where__count")?.textContent;
const peeked = () => peekMock.mock.calls.map(([ids]) => [...ids]);

let state: MockInstance<typeof yardApi.state>;

beforeEach(() => {
  peekMock.mockReset();
  peekMock.mockImplementation((ids) => Promise.resolve(answerFor(ids)));
  listMock.mockReset();
  listMock.mockResolvedValue({
    error: 0,
    report: {
      yards: [
        { baseid: "o1", hcc: 1, queued: 0 },
        { baseid: "o2", hcc: 1, queued: 0 },
        { baseid: "o3", hcc: 0, queued: 0 },
      ],
    },
  } as unknown as YardResponse<never>);
  state = vi.spyOn(yardApi, "state");
});

/**
 * Patch 11.3 bugs (12 Dec 2026), failing until fixed:
 * - porkxiaofan: the yard page's list jumps back to the top whenever the tab
 *   draws again (a hatch finishing, the outpost list coming back), because
 *   `HccBench.renderYards` builds a new scrolling grid every draw.
 * - owner: on the Presets tab, switching yards goes back to the Monsters tab
 *   (`HccBench.setRemote` sets `tab = "monsters"`).
 */
describe("patch 11.3: the HCC keeps the player's place", () => {
  it("the yard page keeps its scrolling list (and so its scroll) when the tab draws again", async () => {
    const { tab, element } = setup();
    await flush();
    element.querySelector<HTMLButtonElement>(".hcc-stepper__where")!.click();
    await flush();
    const grid = element.querySelector<HTMLElement>(".hcc-yards__grid");
    expect(grid).not.toBeNull();
    grid!.scrollTop = 120;
    // Any yard change but a pending one draws the whole tab again.
    tab.update({ reason: "test-redraw" } as never);
    await flush();
    expect(element.querySelector(".hcc-yards__grid")).toBe(grid);
  });

  it("switching yards on the Presets tab stays on the Presets tab", async () => {
    const { element } = setup();
    await flush();
    const presets = () => [...element.querySelectorAll<HTMLButtonElement>("button.hcc-tab")].find((one) => one.textContent?.includes("Presets"))!;
    presets().click();
    expect(presets().getAttribute("aria-selected")).toBe("true");
    arrow(element, "Next yard").click();
    await flush();
    expect(presets().getAttribute("aria-selected")).toBe("true");
    arrow(element, "Next yard").click();
    await flush();
    expect(presets().getAttribute("aria-selected")).toBe("true");
  });
});
