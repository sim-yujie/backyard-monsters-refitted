// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { MapRenderer } from "./MapRenderer";
import {
  PENDING_DELAY_MS,
  PrepareTracker,
  STALL_MS,
  preparedThisPage,
  resetPreparedThisPage,
  type NeededProgram,
  type WarmerView,
} from "./prepareProgress";
import type { Sight } from "./Sight";
import { lowMapHere, plainMapHere, PREPARE_RESCUE_KEY } from "./prepareRescue";
import { resetGraphicsLog } from "@/game/graphicsLog";
import { QUALITY_KEY, quality, setMapQualityCap } from "@/game/quality";
import type { ZoneStore } from "./ZoneStore";

const look = vi.hoisted(() => ({ classic: false }));
vi.mock(import("@/game/classicLook"), async (original) => ({
  ...(await original()),
  classicLook: () => look.classic,
}));
const sentNow = vi.hoisted(() => [] as unknown[]);
vi.mock(import("@/game/bugReport/errorReporter"), async (original) => ({
  ...(await original()),
  reportCaughtErrorNow: (error: unknown) => void sentNow.push(error),
}));

/** The map's own state the screen reads, set directly (building the painted look needs a GPU). */
interface Inside {
  webGL2: boolean;
  paintedWanted: boolean;
  paintedBroken: boolean;
  painted: { drawsLevel(level: string): boolean; destroy(): void } | null;
  preparing: { tracker: PrepareTracker; look: unknown; warmer: unknown; level: string } | null;
}

/**
 * The "Preparing map" loading screen's state from the map (owner chose design A, 8 Nov 2026):
 * covering a first open from the start, following the compile, gone for good once the full look is
 * in, never on a map already prepared on this page, never in Classic, never stuck.
 */
describe("MapRenderer.prepareState", () => {
  beforeAll(() => {
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(
      () =>
        ({
          createImageData: (width: number, height: number) => ({ width, height, data: new Uint8ClampedArray(width * height * 4) }),
          putImageData: () => undefined,
        }) as unknown as ReturnType<HTMLCanvasElement["getContext"]>,
    );
  });

  beforeEach(() => {
    resetPreparedThisPage();
    ready.clear();
  });

  afterEach(() => {
    look.classic = false;
  });

  const ready = new Set<string>();
  const view: WarmerView = {
    ready: (source) => ready.has(source.fragment ?? ""),
    failed: () => false,
    startedAt: () => null,
  };
  const needed: NeededProgram[] = [
    { key: "ground-low", source: { fragment: "ground-low" }, expectMs: 4_000 },
    { key: "ground-high", source: { fragment: "ground-high" }, expectMs: 12_000 },
  ];

  /** A first open at High: the painted look wanted, WebGL2, its code not arrived yet. */
  const opening = (): { map: MapRenderer; inside: Inside; full: { on: boolean }; arrive: () => void } => {
    const map = new MapRenderer({} as ZoneStore, {} as Sight);
    const inside = map as unknown as Inside;
    inside.webGL2 = true;
    inside.paintedWanted = true;
    const full = { on: false };
    const arrive = (): void => {
      const tracker = new PrepareTracker(view);
      tracker.update(needed);
      inside.preparing = { tracker, look: {}, warmer: {}, level: "high" };
      inside.painted = { drawsLevel: () => full.on, destroy: () => undefined };
    };
    return { map, inside, full, arrive };
  };

  it("covers a first open at 0% while the look's code is on its way, after a moment", () => {
    const { map } = opening();
    expect(map.prepareState(1_000).show).toBe(false);
    expect(map.prepareState(1_000 + PENDING_DELAY_MS)).toEqual({ show: true, percent: 0 });
  });

  it("follows the compile, then ends at 100% for good once the full look is in", () => {
    const { map, full, arrive } = opening();
    map.prepareState(0);
    arrive();
    expect(map.prepareState(500)).toEqual({ show: true, percent: 0 });
    ready.add("ground-low");
    expect(map.prepareState(4_000)).toEqual({ show: true, percent: 25 });
    ready.add("ground-high");
    full.on = true;
    expect(map.prepareState(15_000)).toEqual({ show: false, percent: 100 });
    expect(preparedThisPage()).toBe(true);
    // A later Quality change waits with the Low look, without the screen.
    full.on = false;
    expect(map.prepareState(20_000)).toEqual({ show: false, percent: 100 });
  });

  it("never shows on a second open of the page: nothing while the code comes, nothing after", () => {
    const first = opening();
    first.map.prepareState(0);
    first.arrive();
    ready.add("ground-low");
    ready.add("ground-high");
    first.full.on = true;
    first.map.prepareState(100);

    const second = opening();
    expect(second.map.prepareState(0).show).toBe(false);
    expect(second.map.prepareState(PENDING_DELAY_MS * 10).show).toBe(false);
    second.arrive();
    expect(second.map.prepareState(PENDING_DELAY_MS * 20).show).toBe(false);
  });

  it("gives up and fades if the progress stands still for STALL_MS", () => {
    const { map, arrive } = opening();
    map.prepareState(0);
    arrive();
    ready.add("ground-low");
    expect(map.prepareState(1_000)).toEqual({ show: true, percent: 25 });
    expect(map.prepareState(1_000 + STALL_MS - 1).show).toBe(true);
    expect(map.prepareState(1_000 + STALL_MS)).toEqual({ show: false, percent: 25 });
    // It does not come back, even if the compile ends later.
    ready.add("ground-high");
    expect(map.prepareState(1_000 + STALL_MS + 5_000).show).toBe(false);
  });

  it("gives up too if the look's code never arrives", () => {
    const { map } = opening();
    map.prepareState(0);
    expect(map.prepareState(PENDING_DELAY_MS).show).toBe(true);
    expect(map.prepareState(PENDING_DELAY_MS + STALL_MS).show).toBe(false);
  });

  it("never shows in Classic", () => {
    look.classic = true;
    const { map, arrive } = opening();
    expect(map.prepareState(PENDING_DELAY_MS * 2).show).toBe(false);
    arrive();
    expect(map.prepareState(PENDING_DELAY_MS * 3).show).toBe(false);
  });

  it("goes when the painted look fails or is switched off", () => {
    const { map, inside, arrive } = opening();
    map.prepareState(0);
    arrive();
    expect(map.prepareState(100).show).toBe(true);
    inside.paintedBroken = true;
    expect(map.prepareState(200).show).toBe(false);
    inside.paintedBroken = false;
    inside.paintedWanted = false;
    expect(map.prepareState(300).show).toBe(false);
  });

  it("never covers without WebGL2 (no painted look at all)", () => {
    const { map, inside } = opening();
    inside.webGL2 = false;
    map.prepareState(0);
    expect(map.prepareState(PENDING_DELAY_MS * 2).show).toBe(false);
  });
});

/**
 * Patch 9.3 (bug report 72 follow-up): a lost WebGL context while the card is up failed every
 * program still compiling; failed counts as done, so the bar read 100% and the card waited the
 * stall guard's 30 s, then left a blank map, and its report waited 5-30 s more.
 */
describe("MapRenderer.prepareState when the look can no longer come (patch 9.3)", () => {
  beforeAll(() => {
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(
      () =>
        ({
          createImageData: (width: number, height: number) => ({ width, height, data: new Uint8ClampedArray(width * height * 4) }),
          putImageData: () => undefined,
        }) as unknown as ReturnType<HTMLCanvasElement["getContext"]>,
    );
  });

  const ready = new Set<string>();
  const failed = new Set<string>();
  let visibility: DocumentVisibilityState = "visible";

  beforeEach(() => {
    resetPreparedThisPage();
    resetGraphicsLog();
    ready.clear();
    failed.clear();
    sentNow.length = 0;
    localStorage.removeItem(PREPARE_RESCUE_KEY);
    localStorage.setItem(QUALITY_KEY, "medium");
    visibility = "visible";
    vi.spyOn(document, "visibilityState", "get").mockImplementation(() => visibility);
  });

  afterEach(() => {
    localStorage.removeItem(QUALITY_KEY);
    localStorage.removeItem(PREPARE_RESCUE_KEY);
    setMapQualityCap(null);
  });

  const view: WarmerView = {
    ready: (source) => ready.has(source.fragment ?? ""),
    failed: (source) => failed.has(source.fragment ?? ""),
    startedAt: () => null,
  };
  const program = (key: string, expectMs = 400): NeededProgram => ({ key, source: { fragment: key }, expectMs });

  /** A first open at `level` whose look's code has arrived and whose card shows. */
  const shownAt = (level: "medium" | "low") => {
    localStorage.setItem(QUALITY_KEY, level);
    const map = new MapRenderer({} as ZoneStore, {} as Sight);
    const inside = map as unknown as Inside;
    inside.webGL2 = true;
    inside.paintedWanted = true;
    const tracker = new PrepareTracker(view);
    tracker.update([program("borders"), program("place-0"), program(`ground-${level}`, 8_000)]);
    inside.preparing = { tracker, look: {}, warmer: { serial: true }, level };
    inside.painted = { drawsLevel: () => false, destroy: () => undefined };
    const ended: unknown[] = [];
    map.onPrepareEnd = (state) => void ended.push(state);
    ready.add("borders");
    expect(map.prepareState(0).show).toBe(true);
    return { map, ended };
  };

  it("a lost context while the card shows ends it at once, holds the next open at Low and reports at once", () => {
    const { map, ended } = shownAt("medium");
    expect(map.prepareState(1_000)).toEqual({ show: true, percent: 4 });
    map.contextLost(1_500);
    expect(ended).toEqual([{ show: false, percent: 4 }]);
    expect(map.prepareState(2_000)).toEqual({ show: false, percent: 4 });
    expect(lowMapHere()).toBe(true);
    expect(plainMapHere()).toBe(false);
    expect(sentNow).toHaveLength(1);
    expect(String(sentNow[0])).toContain("Graphics: map loading stood still: 4% graphics lost");
    expect(String(sentNow[0])).toContain("map at medium");
    // The rest of this open steps down too: a context that comes back gets the Low ground, not Medium again.
    expect(quality()).toBe("low");
  });

  it("at Low, a lost context sends the next open to the plain tiles, and this one at once", () => {
    const { map } = shownAt("low");
    map.setPaintedMap(true);
    map.contextLost(1_000);
    expect(plainMapHere()).toBe(true);
    expect((map as unknown as Inside).paintedWanted).toBe(false);
  });

  it("the card ends even if stepping down throws on the dead context", () => {
    const { map, ended } = shownAt("low");
    map.setPaintedMap(true);
    (map as unknown as Inside).painted = {
      drawsLevel: () => false,
      destroy: () => {
        throw new Error("context lost");
      },
    };
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    expect(() => map.contextLost(1_000)).not.toThrow();
    expect(ended).toEqual([{ show: false, percent: 4 }]);
    expect(map.prepareState(2_000)).toEqual({ show: false, percent: 4 });
    expect(plainMapHere()).toBe(true);
    warn.mockRestore();
  });

  it("a lost context while the page is hidden ends the card without a mark (a phone saving memory)", () => {
    const { map, ended } = shownAt("medium");
    visibility = "hidden";
    map.contextLost(1_000);
    expect(ended).toHaveLength(1);
    expect(localStorage.getItem(PREPARE_RESCUE_KEY)).toBeNull();
    expect(sentNow).toHaveLength(0);
    expect(quality()).toBe("medium");
  });

  it("the remaining programs failing (the lost context's other face) ends it at once, not 30 s later", () => {
    const { map, ended } = shownAt("medium");
    failed.add("place-0");
    failed.add("ground-medium");
    expect(map.prepareState(500)).toEqual({ show: false, percent: 4 });
    expect(ended).toHaveLength(1);
    expect(lowMapHere()).toBe(true);
    expect(String(sentNow[0])).toContain("programs failed, waits nothing");
    expect(String(sentNow[0])).toContain("failed place-0, ground-medium");
  });

  it("a placement failing while the own ground is ready does not end it (the full look still comes)", () => {
    const { map } = shownAt("medium");
    failed.add("place-0");
    ready.add("ground-medium");
    expect(map.prepareState(500).show).toBe(true);
    expect(localStorage.getItem(PREPARE_RESCUE_KEY)).toContain('"unfinished":1');
  });

  it("the first ground programs failing to compile while the card shows is a stall too", () => {
    const { map } = shownAt("low");
    (map as unknown as { paintedShaderFailed: boolean; paintedBroken: boolean }).paintedShaderFailed = true;
    (map as unknown as { paintedBroken: boolean }).paintedBroken = true;
    expect(map.prepareState(500).show).toBe(false);
    expect(plainMapHere()).toBe(true);
  });

  it("the stall guard's end reaches the card without a frame", () => {
    const { map, ended } = shownAt("medium");
    map.prepareState(STALL_MS + 1);
    expect(ended).toEqual([{ show: false, percent: 4 }]);
    expect(lowMapHere()).toBe(true);
  });

  it("a lost context after the card finished, or before it showed, changes nothing", () => {
    const { map, ended } = shownAt("medium");
    ready.add("place-0");
    ready.add("ground-medium");
    (map as unknown as Inside).painted = { drawsLevel: () => true, destroy: () => undefined };
    expect(map.prepareState(1_000)).toEqual({ show: false, percent: 100 });
    map.contextLost(2_000);
    expect(ended).toEqual([{ show: false, percent: 100 }]);
    expect(lowMapHere()).toBe(false);
    const fresh = new MapRenderer({} as ZoneStore, {} as Sight);
    fresh.contextLost(0);
    expect(localStorage.getItem(PREPARE_RESCUE_KEY)).toBeNull();
  });
});
