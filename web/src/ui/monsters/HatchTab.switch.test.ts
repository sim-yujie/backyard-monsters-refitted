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

afterEach(() => {
  state.mockRestore();
  vi.restoreAllMocks();
  document.body.replaceChildren();
  localStorage.clear();
});

describe("the level 3 HCC's yard switcher (patch 10.1)", () => {
  it("looks ahead at the next outpost, and the tap then shows it at once with no request", async () => {
    const { element } = setup();
    await flush();
    expect(count(element)).toBe("1/3");
    // From the main yard the two outposts after it are looked at ahead, nearest first, in one look.
    expect(peeked()).toEqual([["o1", "o2"]]);
    arrow(element, "Next yard").click();
    // Shown in the same task: no waiting on the server.
    expect(count(element)).toBe("2/3");
    expect(element.classList.contains("hcc-remote")).toBe(true);
    expect(state).not.toHaveBeenCalled();
    await flush();
    // Its neighbours are held already (the main yard needs no look).
    expect(peeked()).toEqual([["o1", "o2"]]);
    arrow(element, "Next yard").click();
    expect(count(element)).toBe("3/3");
    arrow(element, "Previous yard").click();
    arrow(element, "Previous yard").click();
    expect(count(element)).toBe("1/3");
    await flush();
    // Back and forth over outposts already held costs nothing more.
    expect(peeked()).toEqual([["o1", "o2"]]);
    expect(state).not.toHaveBeenCalled();
  });

  it("an Add right after the tap goes to the outpost shown, run from home", async () => {
    const add = vi.spyOn(hatcheryApi, "add").mockImplementation(() => new Promise(() => undefined));
    const { element } = setup();
    await flush();
    arrow(element, "Next yard").click();
    element.querySelector<HTMLButtonElement>('.hatch-monster[data-monster="C1"]')!.click();
    element.querySelector<HTMLButtonElement>(".hatch-add__step--plus")!.click();
    element.querySelector<HTMLButtonElement>(".hatch-add__add")!.click();
    await flush();
    expect(add).toHaveBeenCalledOnce();
    expect(add.mock.calls[0]!.slice(3)).toEqual(["o1", true]);
  });

  it("holds what the outpost's answer left, and shows that the next time", async () => {
    const after = { ...look(7), savetime: T0 + 5, currenttime: T0 + 5 };
    const add = vi.spyOn(hatcheryApi, "add").mockResolvedValue({
      error: 0,
      ...after,
      completed: [],
      report: { hatchery: "hcc", monster: "C1", added: 7, requested: 7, stoppedBy: null, cost: { r4: 1750 } },
    } as unknown as Awaited<ReturnType<typeof hatcheryApi.add>>);
    const { element } = setup();
    await flush();
    arrow(element, "Next yard").click();
    element.querySelector<HTMLButtonElement>('.hatch-monster[data-monster="C1"]')!.click();
    element.querySelector<HTMLButtonElement>(".hatch-add__step--plus")!.click();
    element.querySelector<HTMLButtonElement>(".hatch-add__add")!.click();
    await flush();
    expect(add).toHaveBeenCalledOnce();
    arrow(element, "Previous yard").click();
    arrow(element, "Next yard").click();
    expect(count(element)).toBe("2/3");
    // The queue as the Add's answer left it, not as the first look had it.
    expect(element.querySelector(".hcc-housing__coming")?.textContent).toBe("+70");
    expect(peeked().filter(([id]) => id === "o1")).toHaveLength(1);
  });

  it("a request still out when the player moves on: that outpost is looked at afresh next time", async () => {
    vi.spyOn(hatcheryApi, "add").mockImplementation(() => new Promise(() => undefined));
    const { element } = setup();
    await flush();
    arrow(element, "Next yard").click();
    element.querySelector<HTMLButtonElement>('.hatch-monster[data-monster="C1"]')!.click();
    element.querySelector<HTMLButtonElement>(".hatch-add__step--plus")!.click();
    element.querySelector<HTMLButtonElement>(".hatch-add__add")!.click();
    await flush();
    arrow(element, "Previous yard").click();
    await flush();
    // Its answer will never be seen here: the main yard's neighbour is looked at again.
    expect(peeked().filter(([id]) => id === "o1")).toHaveLength(2);
  });

  it("an outpost not held yet keeps the tab as it is until its look comes", async () => {
    let answer!: (value: HccPeekResponse) => void;
    peekMock.mockImplementation((ids) =>
      ids.includes("o1") ? new Promise((resolve) => (answer = resolve)) : Promise.resolve(answerFor(ids)),
    );
    const { element } = setup();
    await flush();
    arrow(element, "Next yard").click();
    // The look for o1 is already out: the tap waits on it rather than asking again.
    expect(count(element)).toBe("1/3");
    expect(peeked()).toEqual([["o1", "o2"]]);
    answer(answerFor(["o1", "o2"]));
    await flush();
    expect(count(element)).toBe("2/3");
    expect(state).not.toHaveBeenCalled();
  });

  it("when the look fails, outposts open with yard/state as before", async () => {
    peekMock.mockRejectedValue(new Error("404"));
    state.mockResolvedValue({ error: 0, ...look(), caps: home().caps, resources: home().resources } as never);
    const { element } = setup();
    await flush();
    arrow(element, "Next yard").click();
    await flush();
    expect(state).toHaveBeenCalledWith("o1");
    expect(count(element)).toBe("2/3");
    await flush();
    // No more looks once one has failed.
    expect(peeked()).toEqual([["o1", "o2"]]);
  });
});
