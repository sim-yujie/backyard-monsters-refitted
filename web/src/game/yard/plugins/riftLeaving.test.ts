// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Container } from "pixi.js";
import { LEAVING, WASTELAND_GONE_LINE, resetRiftLeaving } from "@/game/wasteland/riftLeaving";
import { playRiftLeaving } from "./riftLeaving";

/** The portal's end on the yard: it waits for quiet, tells the server only once covered, and leaves the yard as it was. */

vi.mock("@/ui/reducedMotion", () => ({ prefersReducedMotion: () => reduced }));
let reduced = false;

const setup = (tell = vi.fn(async () => ({}))) => {
  const modal = document.createElement("div");
  const guests = new Set<unknown>();
  let storm = false;
  const renderer = {
    shown: { bounds: { minX: 0, minY: 0, maxX: 1000, maxY: 1000, width: 1000, height: 1000 } },
    get frostStorm() {
      return storm;
    },
    setFrostStorm: vi.fn((on: boolean) => {
      storm = on;
    }),
    frostGust: vi.fn(),
    standAmongBuildings: (one: unknown) => guests.add(one),
    leaveBuildings: (one: unknown) => guests.delete(one),
  };
  const camera = {
    position: { x: 0, y: 0 },
    zoom: 1,
    dirty: false,
    setPosition(x: number, y: number) {
      this.position = { x, y };
    },
    centreOn(at: { x: number; y: number }) {
      this.position = { ...at };
    },
  };
  const notices = { show: vi.fn() };
  const mounts = {
    store: { save: { baseid: "7" } },
    renderer,
    camera,
    overlay: { modal },
    notices,
    scene: { plannerOpen: () => false, selectedBuilding: () => null, carrying: () => false },
  };
  const gone = vi.fn();
  const play = playRiftLeaving(mounts as never, { view: new Container() } as never, gone, tell);
  return { modal, guests, renderer, notices, gone, tell, play };
};

describe("the portal goes under the snow", () => {
  beforeEach(() => {
    reduced = false;
    resetRiftLeaving();
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "requestAnimationFrame", "cancelAnimationFrame", "performance"] });
  });
  afterEach(() => vi.useRealTimers());

  it("waits for the pop-up to close, then storms, covers, tells the server once, says so and clears up", () => {
    const { modal, guests, renderer, notices, gone, tell, play } = setup();
    modal.append(document.createElement("div"));
    vi.advanceTimersByTime(10_000);
    expect(play.since()).toBeNull();
    modal.replaceChildren();
    vi.advanceTimersByTime(800);
    expect(play.since()).not.toBeNull();
    expect(renderer.setFrostStorm).toHaveBeenCalledWith(true, "sweep");
    vi.advanceTimersByTime(LEAVING.covered * 1000 - 1_500);
    expect(tell).not.toHaveBeenCalled();
    expect(gone).not.toHaveBeenCalled();
    vi.advanceTimersByTime(LEAVING.end * 1000);
    expect(tell).toHaveBeenCalledTimes(1);
    expect(gone).toHaveBeenCalledTimes(1);
    expect(notices.show).toHaveBeenCalledWith("wasteland-gone", WASTELAND_GONE_LINE, { level: "info", timeoutMs: 8_000 });
    expect(renderer.setFrostStorm).toHaveBeenLastCalledWith(false, "thaw");
    expect(guests.size).toBe(0);
  });

  it("left before the portal is covered: the server is not told, so the next visit plays it again", () => {
    const { guests, renderer, tell, play } = setup();
    vi.advanceTimersByTime(3_000);
    play.stop();
    vi.advanceTimersByTime(20_000);
    expect(tell).not.toHaveBeenCalled();
    expect(guests.size).toBe(0);
    expect(renderer.frostStorm).toBe(false);
  });

  it("for less motion: no storm, the portal still goes", () => {
    reduced = true;
    const { renderer, gone, notices } = setup();
    vi.advanceTimersByTime(6_000);
    expect(renderer.setFrostStorm).not.toHaveBeenCalled();
    expect(gone).toHaveBeenCalledTimes(1);
    expect(notices.show).toHaveBeenCalledTimes(1);
  });

  it("a lost answer breaks nothing", async () => {
    const { gone } = setup(vi.fn(async () => Promise.reject(new Error("offline"))));
    await vi.advanceTimersByTimeAsync(20_000);
    expect(gone).toHaveBeenCalledTimes(1);
  });
});
