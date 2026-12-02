import { Container, Texture } from "pixi.js";
import { describe, expect, it, vi } from "vitest";
import {
  FLASH_UNIT_GAP_MS,
  FLASH_WINDOW_MAX,
  FLASH_WINDOW_MS,
  FlashGate,
  LAB_FLASH_PEAK,
  LAB_FLASH_TICKS,
  labFlash,
} from "./kit";
import { LAB_FX_ABILITIES } from "./abilities";
import { LAB_FX_DEFAULT, LabFx, labFxAbilitiesIn, labFxTake, labFxTakeFrom } from "./labFx";

describe("the ?labfx= switch (take B on for everyone from beta 10)", () => {
  it("is take B without the switch, or with a value it does not know", () => {
    expect(LAB_FX_DEFAULT).toBe("b");
    expect(labFxTakeFrom("")).toBe("b");
    expect(labFxTakeFrom("?skin=auto")).toBe("b");
    expect(labFxTakeFrom("?labfx=")).toBe("b");
    expect(labFxTakeFrom("?labfx=d")).toBe("b");
  });

  it("picks a take by letter, for comparisons", () => {
    expect(labFxTakeFrom("?labfx=a")).toBe("a");
    expect(labFxTakeFrom("?skin=auto&labfx=B")).toBe("b");
    expect(labFxTakeFrom("?labfx=c")).toBe("c");
  });

  it("is off (null, today's look) for ?labfx=off", () => {
    expect(labFxTakeFrom("?labfx=off")).toBeNull();
    expect(labFxTakeFrom("?skin=auto&labfx=OFF")).toBeNull();
  });

  it("reads the page's own address", () => {
    try {
      for (const [search, take] of [
        ["", "b"],
        ["?labfx=off", null],
        ["?labfx=a", "a"],
      ] as const) {
        vi.stubGlobal("window", { location: { search } });
        expect(labFxTake()).toBe(take);
      }
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe("the hit flash's caps", () => {
  it("one unit flashes at most three times a second", () => {
    let now = 0;
    const gate = new FlashGate(() => now);
    let flashes = 0;
    for (; now < 1000; now += 1000 / 60) if (gate.allow("c1")) flashes += 1;
    expect(flashes).toBeLessThanOrEqual(3);
    expect(FLASH_UNIT_GAP_MS).toBeGreaterThanOrEqual(1000 / 3);
  });

  it("a clump of forty hit at once flashes only a few, never as one", () => {
    let now = 5000;
    const gate = new FlashGate(() => now);
    const first = Array.from({ length: 40 }, (_, id) => gate.allow(`c${id}`)).filter(Boolean).length;
    expect(first).toBe(FLASH_WINDOW_MAX);
    // In any window, however the hits fall, no more than the window's share start.
    const starts: number[] = [];
    for (now = 6000; now < 9000; now += 7) {
      for (let id = 0; id < 40; id += 1) if (gate.allow(`c${id}`)) starts.push(now);
    }
    for (const start of starts) {
      expect(starts.filter((at) => at >= start && at < start + FLASH_WINDOW_MS).length).toBeLessThanOrEqual(FLASH_WINDOW_MAX);
    }
    // Every unit in the clump is still held to three a second.
    expect(starts.length).toBeLessThanOrEqual(3 * 3 * 40);
  });

  it("holds at 2x speed: the caps are on the wall clock, not the battle's ticks", () => {
    let now = 0;
    const gate = new FlashGate(() => now);
    let flashes = 0;
    // Two battle ticks a frame at 2x: the same wall time, the same cap.
    for (let frame = 0; frame < 60; frame += 1, now += 1000 / 60) {
      for (let tick = 0; tick < 2; tick += 1) if (gate.allow("c9")) flashes += 1;
    }
    expect(flashes).toBeLessThanOrEqual(3);
  });

  it("is soft and short", () => {
    expect(labFlash(0)).toBe(LAB_FLASH_PEAK);
    expect(LAB_FLASH_PEAK).toBeLessThanOrEqual(0.5);
    expect(labFlash(LAB_FLASH_TICKS)).toBe(0);
    expect(labFlash(-1)).toBe(0);
  });
});

describe("the player loads an ability's sheet only when it is wanted", () => {
  const player = (load: (url: string) => Promise<Texture>) =>
    new LabFx("b", {
      classic: false,
      low: false,
      flashes: true,
      air: new Container(),
      ground: () => new Container(),
      load,
      host: {
        creepAt: () => null,
        creep: () => null,
        creeps: () => [],
        ground: (ix, iy) => ({ x: ix - iy, y: (ix + iy) / 2 }),
        buildingsNear: () => [],
        building: () => null,
        flashBuilding: () => {},
        battle: () => null,
      },
    });

  it("a ranked monster with an effect: its own sheet, once; unranked or not built yet: nothing", async () => {
    const load = vi.fn((_url: string) => Promise.resolve(Texture.EMPTY));
    const lab = player(load);
    lab.prepare("C4", 0);
    // An ability with no take-B kit yet (none once all 23 are built) and a monster with no Lab ability.
    const unbuilt = LAB_FX_ABILITIES.find((entry) => !entry.kit("b"));
    if (unbuilt) lab.prepare(unbuilt.id, 3);
    lab.prepare("G1", 3);
    expect(load).not.toHaveBeenCalled();
    lab.prepare("C4", 2);
    lab.prepare("C4", 3);
    expect(lab.abilities).toEqual(["C4"]);
    // Its upright and its flat pieces share the one sheet.
    expect(new Set(load.mock.calls.map(([url]) => url))).toEqual(new Set([expect.stringMatching(/\/assets\/fx\/labfx\/b\/C4\.webp$/)]));
    await new Promise((done) => setTimeout(done, 0));
    expect(lab.ready).toBe(true);
  });

  it("a sheet that fails keeps today's look for that ability alone", async () => {
    const lab = player((url) => (url.includes("C4") ? Promise.reject(new Error("gone")) : Promise.resolve(Texture.EMPTY)));
    lab.prepare("C4", 3);
    lab.prepare("C7", 3);
    await new Promise((done) => setTimeout(done, 0));
    expect(lab.failed).toBe(true);
    const splash = (moveId: string) => ({ kind: "splash" as const, tick: 9, creepId: 1, moveId, ix: 0, iy: 0, radius: 60, hits: 0 });
    expect(lab.event(splash("C4"))).toBe(false);
    expect(lab.event(splash("C7"))).toBe(true);
  });

  it("a splash of a move with no effect yet is left to today's rings", () => {
    const lab = player(() => Promise.resolve(Texture.EMPTY));
    const unbuilt = LAB_FX_ABILITIES.find((entry) => !entry.kit("b"))?.id ?? "G1";
    lab.prepare(unbuilt, 3);
    expect(lab.event({ kind: "splash", tick: 5, creepId: 1, moveId: unbuilt, ix: 0, iy: 0, radius: 100, hits: 2 })).toBe(false);
  });

  it("take B has Fink and Bandito (and each batch's abilities as they are built)", () => {
    expect(labFxAbilitiesIn("b").map((entry) => entry.id)).toEqual(expect.arrayContaining(["C4", "C7"]));
  });
});
