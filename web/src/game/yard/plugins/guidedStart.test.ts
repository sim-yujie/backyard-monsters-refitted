// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { Container } from "pixi.js";
import { Camera } from "@/game/Camera";
import type { Onboarding } from "@/api/types";
import { guideBus, GuideScreen } from "@/game/guide/guideBus";
import { GUIDE_BUILDS, LINES } from "@/game/guide/steps";
import { clearCanvasTargets } from "@/game/guide/targets";
import { guideTourAvailable } from "@/game/guide/tour";
import type { YardMounts } from "@/game/yard/yardPlugins";
import { GuidedStartRunner } from "./guidedStart";

/**
 * The own yard's guided start runner (issue #227, `docs/design/tutorial.md`
 * §2): Bob follows the server's step, works out the micro step from the
 * screen, and calls the guide's routes, through a stand-in store.
 */

interface Building {
  id: number;
  type: number;
  x: number;
  y: number;
  footprint: [number, number];
  countdown: { kind: string } | null;
}

const harness = (onboarding: Onboarding, buildings: Building[] = []) => {
  const listeners = new Set<() => void>();
  const sent: string[] = [];
  let selected: number | null = null;
  const store = {
    kind: "main",
    save: { onboarding, name: "zz_tut", monsters: { housed: { C1: 15 } } },
    yard: { buildings, bounds: { yardWidth: 1200, yardHeight: 1200 } },
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    building: (id: number) => buildings.find((one) => one.id === id) ?? null,
    refresh: vi.fn(async () => ({ ok: true })),
    run: vi.fn(async (action: { key: string }) => {
      sent.push(action.key);
      return { ok: true, report: { added: 15, housed: 15, retry: false, step: "build-maproom" }, completed: [] };
    }),
  };
  const release = vi.fn();
  const renderer = {
    root: new Container(),
    standAmongBuildings: vi.fn(),
    leaveBuildings: vi.fn(),
    yardToWorld: (x: number, y: number) => ({ x, y }),
    holdLife: vi.fn(() => release),
  };
  const guide = document.createElement("div");
  document.body.append(guide);
  const scene = {
    openBuildMenu: vi.fn(),
    closeBuildMenu: vi.fn(),
    focusBuilding: vi.fn(),
    closePanel: vi.fn(),
    selectedBuilding: () => selected,
    openMap: vi.fn(),
    openMonsters: vi.fn(),
    openShop: vi.fn(),
    centreOn: vi.fn(),
    plannerOpen: () => false,
    carrying: () => false,
  };
  const mounts = {
    store,
    overlay: { guide },
    scene,
    renderer,
    canvas: document.createElement("canvas"),
    camera: new Camera({ zoom: 1 }),
  } as unknown as YardMounts;
  const runner = new GuidedStartRunner(mounts);
  runner.start();
  runners.push(runner);
  const setStep = (next: Onboarding) => {
    store.save.onboarding = next;
    for (const listener of listeners) listener();
  };
  return {
    runner,
    store,
    renderer,
    release,
    guide,
    sent,
    scene,
    setStep,
    select: (id: number | null) => {
      selected = id;
      guideBus.emit("panel", { building: id === null ? null : { id, type: 21 } });
    },
  };
};

const runners: GuidedStartRunner[] = [];

const at = (step: string, extra: Partial<Onboarding["guide"]> = {}): Onboarding => ({
  guide: { state: "active", step, ...extra },
  camp: "none",
  goalsReady: 0,
  tips: {},
});

const text = (guide: HTMLElement) => guide.querySelector(".guide-bob__text")?.textContent ?? "";
const primary = (guide: HTMLElement) => guide.querySelector<HTMLButtonElement>(".guide-bob__action.btn--primary");
const settle = async () => {
  for (let i = 0; i < 5; i++) await Promise.resolve();
};

afterEach(() => {
  while (runners.length) runners.pop()?.destroy();
  guideBus.clear();
  clearCanvasTargets();
  document.body.replaceChildren();
});

describe("the guided start runner", () => {
  it("welcomes a new account by name; Next starts the guide", async () => {
    const { guide, sent } = harness({ guide: { state: "pending" }, camp: "none", goalsReady: 0, tips: {} });
    expect(text(guide)).toBe(LINES.welcome("zz_tut"));
    primary(guide)!.click();
    await settle();
    expect(sent).toEqual(["guide:welcome"]);
  });

  it("walks the build step from the dock button into the menu", () => {
    const { guide } = harness(at("build-sniper"));
    const lines = GUIDE_BUILDS["build-sniper"]!.lines;
    expect(text(guide)).toBe(lines.open);
    guideBus.emit("buildMenu", { open: true });
    expect(text(guide)).toBe(lines.tab);
    guideBus.emit("buildMenu", { open: false });
    expect(text(guide)).toBe(lines.open);
  });

  it("finish: tap the building, then Bob's own free Finish now", async () => {
    const tower: Building = { id: 7, type: 21, x: 300, y: -300, footprint: [70, 70], countdown: { kind: "build" } };
    const { guide, sent, select, scene } = harness(at("finish-sniper", { building: 7 }), [tower]);
    expect(text(guide)).toBe(GUIDE_BUILDS["build-sniper"]!.lines.finishTap);
    select(7);
    expect(text(guide)).toBe(GUIDE_BUILDS["build-sniper"]!.lines.finishNow);
    expect(primary(guide)!.getAttribute("data-tut")).toBe("guide-finish");
    primary(guide)!.click();
    await settle();
    expect(sent).toEqual(["guide-finish:7"]);
    expect(scene.closePanel).toHaveBeenCalled();
  });

  it("asks for the Pokeys once at the pokeys step, then says his line until Next", async () => {
    const housing: Building = { id: 8, type: 15, x: 300, y: 100, footprint: [80, 80], countdown: null };
    const { guide, sent, setStep, renderer, release, runner } = harness(at("pokeys"), [housing]);
    await settle();
    expect(sent).toEqual(["guide:army"]);
    // Housed already, they stay out of the pen while they walk in (#228).
    expect(renderer.holdLife).toHaveBeenCalledWith("C1", 0);
    expect(release).not.toHaveBeenCalled();
    setStep(at("build-maproom"));
    expect(text(guide)).toBe(LINES.pokeys);
    primary(guide)!.click();
    expect(text(guide)).toBe(GUIDE_BUILDS["build-maproom"]!.lines.open);
    runner.destroy();
    expect(release).toHaveBeenCalledOnce();
  });

  it("has no Skip for a new account at any step (owner, 11 Dec 2026)", () => {
    for (const onboarding of [
      { guide: { state: "pending" as const, canSkip: false }, camp: "none" as const, goalsReady: 0, tips: {} },
      at("collect", { canSkip: false }),
      at("build-sniper"),
      at("finish-housing", { canSkip: false }),
      at("protection", { canSkip: false }),
    ]) {
      const { guide } = harness(onboarding);
      expect(guide.querySelector(".guide-bob")?.hasAttribute("hidden")).toBe(false);
      expect(guide.querySelector(".guide-bob__skip")).toBeNull();
    }
  });

  it("Skip asks first, and skips only when confirmed (a guide started before Skip went)", async () => {
    const { guide, sent } = harness(at("collect", { canSkip: true }));
    guide.querySelector<HTMLButtonElement>(".guide-bob__skip")!.click();
    expect(text(guide)).toBe(LINES.skipAsk);
    const keep = [...guide.querySelectorAll<HTMLButtonElement>(".guide-bob__action")].find(
      (button) => button.textContent === "Keep going",
    )!;
    keep.click();
    expect(text(guide)).toBe(LINES.collect);
    guide.querySelector<HTMLButtonElement>(".guide-bob__skip")!.click();
    primary(guide)!.click();
    await settle();
    expect(sent).toEqual(["guide:skip"]);
  });

  it("is silent when the guide is over, and offers Help's tour instead", () => {
    const { guide } = harness({ guide: { state: "done" }, camp: "none", goalsReady: 0, tips: {} });
    expect(guide.querySelector<HTMLElement>(".guide-bob")?.hidden ?? true).toBe(true);
    expect(guideTourAvailable()).toBe(true);
  });

  it("offers no tour while the guide runs", () => {
    harness(at("collect"));
    expect(guideTourAvailable()).toBe(false);
  });

  it("steps out of the way while the Goals panel is open", () => {
    const { guide } = harness(at("finish-now"));
    expect(text(guide)).toBe(LINES.finishNow);
    const root = document.createElement("div");
    document.body.append(root);
    guideBus.emit("screen", { id: GuideScreen.GOALS, root, header: null });
    expect(guide.querySelector<HTMLElement>(".guide-bob")?.hidden).toBe(true);
    // Back when the panel says it closed.
    guideBus.emit("screenClosed", { id: GuideScreen.GOALS });
    expect(guide.querySelector<HTMLElement>(".guide-bob")?.hidden).toBe(false);
    expect(text(guide)).toBe(LINES.finishNow);
  });

  it("home at attack (closed or reloaded mid-fight): asks the server how it went, once, after a moment", async () => {
    // tutorial-fix, 14 Dec 2026: players who won and closed the game on the victory panel stayed here for good.
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      const { guide, sent } = harness(at("attack"));
      expect(text(guide)).toBe(LINES.checking);
      expect(sent).toEqual([]);
      vi.advanceTimersByTime(1600);
      await settle();
      expect(sent).toEqual(["guide:attack"]);
      vi.advanceTimersByTime(5000);
      await settle();
      expect(sent).toEqual(["guide:attack"]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("home at attack-result: Bob offers the free retry, and Try again opens the map", async () => {
    const { guide, sent, scene, store, setStep } = harness(at("attack-result"));
    expect(text(guide)).toBe(LINES.retryHome);
    expect(primary(guide)!.textContent).toBe("Try again");
    store.run.mockImplementationOnce(async (action: { key: string }) => {
      sent.push(action.key);
      setStep(at("pick-camp"));
      return { ok: true, report: { added: 15, housed: 15, retry: true, step: "pick-camp" }, completed: [] };
    });
    primary(guide)!.click();
    await settle();
    expect(sent).toEqual(["guide:army"]);
    expect(scene.openMap).toHaveBeenCalledTimes(1);
  });

  it("at home-goals with Goals folded into More: Bob says More, as his hand points there", () => {
    const more = document.body.appendChild(document.createElement("button"));
    more.setAttribute("data-tut", "dock-more");
    vi.spyOn(more, "getBoundingClientRect").mockReturnValue({ left: 200, top: 700, right: 300, bottom: 800, width: 100, height: 100 } as DOMRect);
    const fan = document.body.appendChild(document.createElement("div"));
    fan.setAttribute("data-tut-fold", "dock-more");
    fan.hidden = true;
    fan.appendChild(document.createElement("button")).setAttribute("data-tut", "dock-goals");
    const { guide } = harness(at("home-goals"));
    expect(text(guide)).toBe(LINES.homeGoalsMore);
  });

  it("opening Goals at its step moves the guide on, once", async () => {
    const { sent, guide } = harness(at("home-goals"));
    // Package (a)'s Goals button stands in the dock.
    const button = document.createElement("button");
    button.setAttribute("data-tut", "dock-goals");
    button.getBoundingClientRect = () => ({ left: 0, top: 0, width: 50, height: 50 }) as DOMRect;
    document.body.append(button);
    const root = document.createElement("div");
    document.body.append(root);
    guideBus.emit("screen", { id: GuideScreen.GOALS, root, header: null });
    guideBus.emit("screen", { id: GuideScreen.GOALS, root, header: null });
    await settle();
    expect(sent).toEqual(["guide:home-goals"]);
    expect(guide.querySelector<HTMLElement>(".guide-bob")?.hidden).toBe(true);
  });
});
