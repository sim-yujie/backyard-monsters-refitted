import { describe, expect, it, vi } from "vitest";
import type { BaseLoadResponse, MushroomPickReport, YardResponse } from "@/api/types";
import type { YardApi } from "@/api/yard";
import {
  indexOfMushroom,
  mushroomAt,
  MushroomPicker,
  mushroomPickAction,
  mushroomZIndex,
  pumpkinsFound,
  presentsFound,
  pickRefusal,
  turkeysCaught,
  SHAKE_MS,
  type MushroomPickView,
} from "./mushroomPick";
import { YardStore } from "./YardStore";
import { onHuntCount, onPumpkins } from "@/game/events/pumpkinHunt";
import { readYard, type YardBuilding, type YardMushroom } from "./yardModel";

/**
 * Picking a mushroom (`docs/design/yard-buildings.md` §5.6): the tap box, the
 * local checks, the index looked up just before sending, and the flow of
 * shake → request → reward or refusal.
 */

const T0 = 1_000_000;

/** A Town Hall and three mushrooms; `busy` puts the one worker on an upgrade. */
const loadWith = (busy = false): BaseLoadResponse =>
  ({
    error: 0,
    id: 1,
    baseid: "1",
    basesaveid: 1,
    currenttime: T0,
    savetime: T0,
    resources: { r1: 1e6, r2: 1e6, r3: 1e6, r4: 0 },
    credits: 10,
    buildingdata: {
      "1": { X: 0, Y: 0, t: 14, id: 1, l: 3 },
      ...(busy ? { "2": { X: 200, Y: 0, t: 20, id: 2, l: 1, cU: 500 } } : {}),
    },
    storedata: {},
    mushrooms: {
      l: [
        [1, 300, 100],
        [2, -300, 100],
        [3, 100, -300],
      ],
      s: T0,
    },
  }) as unknown as BaseLoadResponse;

/** The server's answer to a pick: the list without the picked one, and the report. */
const answer = (
  save: BaseLoadResponse,
  index: number,
  report: Partial<MushroomPickReport> = {},
): YardResponse<MushroomPickReport> => {
  const list = [...(save.mushrooms?.l ?? [])];
  const [picked] = list.splice(index, 1) as [[number, number, number]];
  return {
    error: 0,
    savetime: T0,
    currenttime: T0,
    resources: save.resources,
    credits: 10 + (report.shiny ?? 0),
    caps: { r1: 5e9, r2: 5e9, r3: 5e9, r4: 5e9 },
    workers: { total: 1, busy: 0 },
    buildingdata: save.buildingdata,
    buildinghealthdata: {},
    storedata: {},
    monsters: {},
    lockerdata: {},
    academy: {},
    champion: [],
    mushrooms: { l: list, s: T0 },
    researchdata: {},
    completed: [],
    report: { id: index, x: picked[1], y: picked[2], golden: false, shiny: 0, ...report },
  } as unknown as YardResponse<MushroomPickReport>;
};

const storeOf = (save: BaseLoadResponse, pickMushroom: YardApi["pickMushroom"]) =>
  new YardStore({
    save,
    api: { state: vi.fn(), pickMushroom } as unknown as YardApi,
    clock: () => T0,
    timers: { set: () => 0, clear: () => {} },
  });

const flush = async () => {
  for (let i = 0; i < 20; i++) await Promise.resolve();
};

/** Timers the test fires by hand. */
const handTimers = () => {
  const due: { fn: () => void; ms: number }[] = [];
  return {
    timers: { set: (fn: () => void, ms: number) => due.push({ fn, ms }) },
    fire: () => due.splice(0).forEach((one) => one.fn()),
    due,
  };
};

const viewSpy = () => {
  const calls: string[] = [];
  const view: MushroomPickView = {
    shake: (spot) => calls.push(`shake ${spot.x},${spot.y}`),
    stop: (spot) => calls.push(`stop ${spot.x},${spot.y}`),
    golden: (shiny) => calls.push(`golden ${shiny}`),
    huntCount: (line) => calls.push(`huntCount ${line}`),
    refused: (message) => calls.push(`refused ${message}`),
  };
  return { view, calls };
};

describe("mushroomAt", () => {
  const mushrooms = readYard(loadWith()).mushrooms;
  const [first] = mushrooms as [YardMushroom];

  it("finds the mushroom whose glyph is under the point", () => {
    expect(mushroomAt(mushrooms, first.worldX, first.worldY - 10)).toBe(first);
    expect(mushroomAt(mushrooms, first.worldX + 17, first.worldY)).toBe(first);
  });

  it("misses outside the box", () => {
    expect(mushroomAt(mushrooms, first.worldX + 40, first.worldY)).toBeNull();
    expect(mushroomAt(mushrooms, first.worldX, first.worldY + 20)).toBeNull();
  });

  it("where two overlap, the one drawn in front wins, whatever the list order", () => {
    const front = { ...first, id: 0, worldY: first.worldY + 5, depth: first.depth + 1 };
    const back = { ...first, id: 1 };
    expect(mushroomAt([front, back], first.worldX, first.worldY)).toBe(front);
    expect(mushroomAt([back, front], first.worldX, first.worldY)).toBe(front);
  });
});

describe("mushroomZIndex (owner bug, 28 Oct 2026)", () => {
  // Buildings sort at `depth * 8` (`YardBuildings.resortByDepth`).
  // Wall blocks north and south of a pumpkin grown flush against the first.
  const yard = readYard({
    ...loadWith(),
    buildingdata: {
      "1": { id: 1, t: 17, X: 0, Y: 300, l: 1 },
      "2": { id: 2, t: 17, X: 0, Y: 350, l: 1 },
    },
    mushrooms: { l: [[1, 0, 320]], s: 0 },
  } as BaseLoadResponse);
  const [behind, inFront] = yard.buildings as [YardBuilding, YardBuilding];
  const [pumpkin] = yard.mushrooms as [YardMushroom];

  it("draws a pumpkin over the wall block behind it", () => {
    expect(mushroomZIndex(pumpkin)).toBeGreaterThan(behind.depth * 8);
  });

  it("and under the wall block in front of it", () => {
    expect(mushroomZIndex(pumpkin)).toBeLessThan(inFront.depth * 8);
  });
});

describe("local checks", () => {
  it("a mushroom no longer in the list is refused as moved; busy workers never stop a pick", () => {
    const yard = readYard(loadWith());
    expect(pickRefusal({ yard }, { x: 300, y: 100 })).toBeNull();
    expect(pickRefusal({ yard }, { x: 1, y: 1 })?.reason).toBe("moved");
    expect(pickRefusal({ yard: readYard(loadWith(true)) }, { x: 300, y: 100 })).toBeNull();
  });

  it("looks the index up by where the mushroom stands", () => {
    const yard = readYard(loadWith());
    expect(indexOfMushroom(yard.mushrooms, { x: 100, y: -300 })).toBe(2);
    expect(indexOfMushroom(yard.mushrooms, { x: 5, y: 5 })).toBe(-1);
  });
});

describe("mushroomPickAction through the store", () => {
  it("a pick queued behind another sends the index the first answer left", async () => {
    const save = loadWith();
    const pickMushroom = vi
      .fn()
      .mockResolvedValueOnce(answer(save, 0))
      .mockImplementationOnce((index: number) => {
        const after = { ...save, mushrooms: { l: [[2, -300, 100], [3, 100, -300]], s: T0 } };
        return Promise.resolve(answer(after as BaseLoadResponse, index));
      });
    const store = storeOf(save, pickMushroom);

    const first = store.run(mushroomPickAction({ x: 300, y: 100 }));
    const second = store.run(mushroomPickAction({ x: 100, y: -300 }));
    await Promise.all([first, second]);

    expect(pickMushroom.mock.calls).toEqual([
      [0, 300, 100],
      [1, 100, -300],
    ]);
    expect(store.yard.mushrooms.map((one) => [one.x, one.y])).toEqual([[-300, 100]]);
  });
});

describe("MushroomPicker", () => {
  it("shakes, then asks; a golden answer shows the popup with the Shiny", async () => {
    const save = loadWith();
    const pickMushroom = vi.fn(() => Promise.resolve(answer(save, 1, { golden: true, shiny: 8 })));
    const store = storeOf(save, pickMushroom);
    const { view, calls } = viewSpy();
    const time = handTimers();
    const picker = new MushroomPicker(store, view, { timers: time.timers });

    const done = picker.pick(store.yard.mushrooms[1]!);
    expect(calls).toEqual(["shake -300,100"]);
    expect(time.due.map((one) => one.ms)).toEqual([SHAKE_MS]);
    expect(pickMushroom).not.toHaveBeenCalled();
    expect(picker.isPicking({ x: -300, y: 100 })).toBe(true);

    // A second tap while it shakes does nothing.
    await picker.pick(store.yard.mushrooms[1]!);
    expect(time.due).toHaveLength(1);

    time.fire();
    await done;

    expect(pickMushroom).toHaveBeenCalledWith(1, -300, 100);
    expect(calls).toEqual(["shake -300,100", "stop -300,100", "golden 8"]);
    expect(store.credits).toBe(18);
    expect(picker.isPicking({ x: -300, y: 100 })).toBe(false);
  });

  it("an ordinary answer outside a hunt says nothing (no worker's quip, owner 13 Nov 2026)", async () => {
    const save = loadWith();
    const store = storeOf(save, vi.fn(() => Promise.resolve(answer(save, 0))));
    const { view, calls } = viewSpy();
    const time = handTimers();
    const picker = new MushroomPicker(store, view, { timers: time.timers });

    const done = picker.pick(store.yard.mushrooms[0]!);
    time.fire();
    await done;

    expect(calls).toEqual(["shake 300,100", "stop 300,100"]);
  });

  it("during the pumpkin hunt the toast says the count and the Events page hears it", async () => {
    const save = loadWith();
    const store = storeOf(save, vi.fn(() => Promise.resolve(answer(save, 0, { pumpkins: 12 }))));
    const { view, calls } = viewSpy();
    const time = handTimers();
    const heard = vi.fn();
    const stop = onPumpkins(heard);
    const picker = new MushroomPicker(store, view, { timers: time.timers });

    const done = picker.pick(store.yard.mushrooms[0]!);
    time.fire();
    await done;
    stop();

    expect(calls.at(-1)).toBe("huntCount 12 pumpkins found.");
    expect(heard).toHaveBeenCalledWith(12);
    expect(pumpkinsFound(1)).toBe("1 pumpkin found.");
  });

  it("at Thanksgiving a turkey pick pops the turkey, then the golden turkey popup", async () => {
    const save = loadWith();
    const store = storeOf(save, vi.fn(() => Promise.resolve(answer(save, 2, { golden: true, shiny: 3, turkeys: 4 }))));
    const { view, calls } = viewSpy();
    view.picked = (spot, golden) => calls.push(`picked ${spot.x},${spot.y} ${golden}`);
    const time = handTimers();
    const heard = vi.fn();
    const stop = onHuntCount(heard);
    const picker = new MushroomPicker(store, view, { timers: time.timers });

    const done = picker.pick(store.yard.mushrooms[2]!);
    time.fire();
    await done;
    stop();

    expect(calls).toEqual(["shake 100,-300", "stop 100,-300", "picked 100,-300 true", "golden 3"]);
    expect(heard).toHaveBeenCalledWith(4, "thanksgiving");
    expect(store.credits).toBe(13);
  });

  it("an ordinary turkey gets the turkey count", async () => {
    const save = loadWith();
    const store = storeOf(save, vi.fn(() => Promise.resolve(answer(save, 0, { turkeys: 1 }))));
    const { view, calls } = viewSpy();
    view.picked = (_spot, golden) => calls.push(`picked ${golden}`);
    const time = handTimers();
    const picker = new MushroomPicker(store, view, { timers: time.timers });

    const done = picker.pick(store.yard.mushrooms[0]!);
    time.fire();
    await done;

    expect(calls.slice(-2)).toEqual(["picked false", "huntCount 1 turkey caught."]);
    expect(turkeysCaught(12)).toBe("12 turkeys caught.");
  });

  it("at Christmas a present gets the present count, told to the Christmas ladder", async () => {
    const save = loadWith();
    const store = storeOf(save, vi.fn(() => Promise.resolve(answer(save, 0, { presents: 7 }))));
    const { view, calls } = viewSpy();
    const heard = vi.fn();
    const stop = onHuntCount(heard);
    const time = handTimers();
    const picker = new MushroomPicker(store, view, { timers: time.timers });

    const done = picker.pick(store.yard.mushrooms[0]!);
    time.fire();
    await done;
    stop();

    expect(calls.at(-1)).toBe("huntCount 7 presents found.");
    expect(heard).toHaveBeenCalledWith(7, "christmas");
    expect(presentsFound(1)).toBe("1 present found.");
    expect(presentsFound(1250)).toBe("1,250 presents found.");
  });

  it("every worker busy: shakes and picks all the same", async () => {
    const save = loadWith(true);
    const pickMushroom = vi.fn(() => Promise.resolve(answer(save, 0)));
    const store = storeOf(save, pickMushroom);
    const { view, calls } = viewSpy();
    const time = handTimers();

    const done = new MushroomPicker(store, view, { timers: time.timers }).pick(store.yard.mushrooms[0]!);
    time.fire();
    await done;

    expect(calls).toEqual(["shake 300,100", "stop 300,100"]);
    expect(pickMushroom).toHaveBeenCalledWith(0, 300, 100);
  });

  it("a server refusal stops the shake and says why", async () => {
    const save = loadWith();
    const { ApiError } = await import("@/api/http");
    const refused = new ApiError("That mushroom is not there any more.", {
      status: 409,
      code: "That mushroom is not there any more.",
      body: { error: "That mushroom is not there any more.", reason: "moved" },
    });
    const store = storeOf(save, vi.fn(() => Promise.reject(refused)));
    const { view, calls } = viewSpy();
    const time = handTimers();
    const picker = new MushroomPicker(store, view, { timers: time.timers });

    const done = picker.pick(store.yard.mushrooms[2]!);
    time.fire();
    await done;
    await flush();

    expect(calls).toEqual(["shake 100,-300", "stop 100,-300", "refused That mushroom is not there any more."]);
  });
});
