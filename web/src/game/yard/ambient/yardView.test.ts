// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  enterYardView,
  offerYardView,
  onYardViewAvailable,
  resetYardViewForTests,
  setYardViewDisconnect,
  yardViewActive,
  yardViewAvailable,
} from "./yardView";
import { keepScreenAwake } from "./wakeLock";
import { DRIFT_RESUME_SECONDS, driftPoint, driftStep } from "./cameraDrift";
import { BAR_SHOW_MS, YardViewBar, YARD_VIEW_TEXT } from "@/ui/YardViewBar";
import { IdleWarning } from "@/ui/IdleWarning";

afterEach(() => {
  resetYardViewForTests();
  document.body.replaceChildren();
  vi.useRealTimers();
});

describe("Daydream: entry and gating", () => {
  it("is offered only while the yard screen offers it and the app can go offline", () => {
    expect(yardViewAvailable()).toBe(false);
    const withdraw = offerYardView({ enter: () => {} });
    expect(yardViewAvailable()).toBe(false);
    setYardViewDisconnect(() => {});
    expect(yardViewAvailable()).toBe(true);
    withdraw();
    expect(yardViewAvailable()).toBe(false);
    expect(enterYardView()).toBe(false);
  });

  it("goes offline first, then opens on the yard, once", () => {
    const order: string[] = [];
    offerYardView({ enter: () => order.push("yard") });
    setYardViewDisconnect(() => order.push("offline"));
    const heard: boolean[] = [];
    onYardViewAvailable((available) => heard.push(available));
    expect(enterYardView()).toBe(true);
    expect(order).toEqual(["offline", "yard"]);
    expect(yardViewActive()).toBe(true);
    // Already open: no second entry, and the More bubble hides.
    expect(yardViewAvailable()).toBe(false);
    expect(enterYardView()).toBe(false);
    expect(heard).toEqual([false]);
  });

  it("waits while the yard screen is not ready (planner open)", () => {
    let planner = true;
    setYardViewDisconnect(() => {});
    offerYardView({ enter: () => {}, ready: () => !planner });
    expect(yardViewAvailable()).toBe(false);
    expect(enterYardView()).toBe(false);
    planner = false;
    expect(yardViewAvailable()).toBe(true);
  });

  it("a stale withdrawal never takes away a newer screen's offer", () => {
    setYardViewDisconnect(() => {});
    const first = offerYardView({ enter: () => {} });
    offerYardView({ enter: () => {} });
    first();
    expect(yardViewAvailable()).toBe(true);
  });
});

describe("Daydream: wake lock", () => {
  const fakeDoc = () => {
    const listeners = new Set<() => void>();
    return {
      visibilityState: "visible" as DocumentVisibilityState,
      addEventListener: (_type: string, listener: () => void) => listeners.add(listener),
      removeEventListener: (_type: string, listener: () => void) => listeners.delete(listener),
      fire: () => listeners.forEach((listener) => listener()),
      listeners,
    };
  };

  it("asks on open, again when shown after the browser let go, and lets go on close", async () => {
    const sentinels: { released: boolean; release: () => Promise<void> }[] = [];
    const request = vi.fn(async () => {
      const sentinel = {
        released: false,
        release: async () => {
          sentinel.released = true;
        },
      };
      sentinels.push(sentinel);
      return sentinel;
    });
    const doc = fakeDoc();
    const release = keepScreenAwake({ request }, doc as unknown as Document);
    await Promise.resolve();
    expect(request).toHaveBeenCalledTimes(1);
    // Hidden tab: the browser released it; shown again, asked again.
    sentinels[0]!.released = true;
    doc.fire();
    await Promise.resolve();
    expect(request).toHaveBeenCalledTimes(2);
    release();
    expect(doc.listeners.size).toBe(0);
    await Promise.resolve();
    expect(sentinels[1]!.released).toBe(true);
  });

  it("does nothing, quietly, where there is no wake lock or it is refused", async () => {
    expect(() => keepScreenAwake(undefined)()).not.toThrow();
    const refused = { request: () => Promise.reject(new Error("NotAllowedError")) };
    const release = keepScreenAwake(refused as never, fakeDoc() as unknown as Document);
    await Promise.resolve();
    expect(() => release()).not.toThrow();
  });
});

describe("Daydream: camera drift", () => {
  const area = { centreX: 1000, centreY: 500, halfWidth: 800, halfHeight: 400 };

  it("loops round the middle, within the area", () => {
    for (let second = 0; second < 1_000; second += 7) {
      const point = driftPoint(second, area);
      expect(Math.abs(point.x - area.centreX)).toBeLessThanOrEqual(area.halfWidth);
      expect(Math.abs(point.y - area.centreY)).toBeLessThanOrEqual(area.halfHeight);
    }
    expect(driftPoint(0, area)).not.toEqual(driftPoint(60, area));
  });

  it("glides toward the loop rather than jumping", () => {
    const from = { x: 0, y: 0 };
    const next = driftStep(from, 0, 1 / 60, area);
    const target = driftPoint(0, area);
    expect(Math.hypot(next.x - from.x, next.y - from.y)).toBeLessThan(Math.hypot(target.x, target.y) * 0.01);
    expect(DRIFT_RESUME_SECONDS).toBeGreaterThan(3);
  });
});

describe("Daydream: the Back to game bar", () => {
  beforeEach(() => vi.useFakeTimers());

  it("is hidden until a tap, shows on a tap, hides after a while, and reloads on Back to game", () => {
    const host = document.createElement("div");
    document.body.append(host);
    const reload = vi.fn();
    const bar = new YardViewBar(host, reload);
    bar.mount();
    // Nothing on screen until a tap (owner: like a screensaver).
    expect(bar.shown).toBe(false);
    window.dispatchEvent(new Event("pointerdown"));
    expect(bar.shown).toBe(true);
    expect(host.textContent).toContain(YARD_VIEW_TEXT.back);
    vi.advanceTimersByTime(BAR_SHOW_MS + 1);
    expect(bar.shown).toBe(false);
    window.dispatchEvent(new Event("pointerdown"));
    expect(bar.shown).toBe(true);
    host.querySelector<HTMLButtonElement>(".yard-view-bar__back")!.click();
    expect(reload).toHaveBeenCalledTimes(1);
    bar.destroy();
    expect(host.children).toHaveLength(0);
    window.dispatchEvent(new Event("pointerdown"));
    expect(bar.shown).toBe(false);
  });
});

describe("Daydream: the idle warning's offer", () => {
  it("offers Switch to Daydream only while it can open, and opens it on the press", () => {
    const host = document.createElement("div");
    document.body.append(host);
    let available = false;
    const enter = vi.fn();
    const warning = new IdleWarning(host, () => 0, undefined, { available: () => available, enter });
    warning.show(60_000);
    const button = host.querySelector<HTMLButtonElement>(".idle-warning__yard-view")!;
    expect(button.hidden).toBe(true);
    warning.hide();
    available = true;
    warning.show(60_000);
    expect(button.hidden).toBe(false);
    button.dispatchEvent(new Event("pointerdown"));
    button.click();
    expect(enter).toHaveBeenCalledTimes(1);
    warning.hide();
  });
});
