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
import { DRIFT_RESUME_SECONDS, KEEP_SHARE, driftArea, driftPoint, driftStep } from "./cameraDrift";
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

  it("a refusal is asked again at the next touch, one question at a time", async () => {
    const sentinel = { released: false, release: async () => {} };
    const request = vi.fn(async () => sentinel);
    request.mockRejectedValueOnce(new Error("NotAllowedError"));
    const doc = fakeDoc();
    const release = keepScreenAwake({ request }, doc as unknown as Document);
    doc.fire();
    expect(request).toHaveBeenCalledTimes(1);
    await new Promise((done) => setTimeout(done));
    doc.fire();
    await new Promise((done) => setTimeout(done));
    expect(request).toHaveBeenCalledTimes(2);
    // Held: a touch asks nothing.
    doc.fire();
    expect(request).toHaveBeenCalledTimes(2);
    release();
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

  it("stays inside the area's diamond", () => {
    for (let second = 0; second < 2_000; second += 3) {
      const point = driftPoint(second, area);
      const reach = Math.abs(point.x - area.centreX) / area.halfWidth + Math.abs(point.y - area.centreY) / area.halfHeight;
      expect(reach).toBeLessThanOrEqual(1 + 1e-9);
    }
  });

  // A yard seen at an angle: buildings on a diamond, plus one straggler far out on the left.
  const diamond: { x: number; y: number }[] = [];
  for (let i = -10; i <= 10; i += 1) {
    for (let j = -10; j <= 10; j += 1) diamond.push({ x: (i - j) * 60 + 2000, y: (i + j) * 30 + 1000 });
  }
  const yard = [...diamond, { x: -3000, y: 1000 }];

  it("ignores stragglers and shrinks the room by the view's size", () => {
    const small = driftArea(yard, { halfWidth: 100, halfHeight: 50 });
    const big = driftArea(yard, { halfWidth: 500, halfHeight: 300 });
    // The lone building at x -3000 does not drag the middle or the room toward it.
    expect(small.centreX).toBeCloseTo(2000, -1);
    expect(small.centreX - small.halfWidth).toBeGreaterThan(2000 - 1200);
    expect(big.halfWidth).toBeLessThan(small.halfWidth);
    expect(big.halfHeight).toBeLessThan(small.halfHeight);
    // A view bigger than the yard (zoomed out, a narrow phone): held at the middle.
    const huge = driftArea(yard, { halfWidth: 5_000, halfHeight: 5_000 });
    expect(huge.halfWidth).toBe(0);
    expect(huge.halfHeight).toBe(0);
    expect(driftArea([], { halfWidth: 1, halfHeight: 1 })).toEqual({ centreX: 0, centreY: 0, halfWidth: 0, halfHeight: 0 });
  });

  it("keeps the view over the yard's core for ten minutes, desktop and phone, with no jumps", () => {
    const xs = diamond.map((one) => one.x).sort((a, b) => a - b);
    const ys = diamond.map((one) => one.y).sort((a, b) => a - b);
    // The core the drift keeps to: the middle 80% each way.
    const core = { left: xs[Math.round(xs.length * 0.1)]!, right: xs[Math.round(xs.length * 0.9)]!, top: ys[Math.round(ys.length * 0.1)]!, bottom: ys[Math.round(ys.length * 0.9)]! };
    for (const view of [{ halfWidth: 640, halfHeight: 360 }, { halfWidth: 195, halfHeight: 422 }, { halfWidth: 300, halfHeight: 170 }]) {
      let at = { x: 2000, y: 1000 };
      const room = driftArea(yard, view);
      for (let frame = 0; frame < 600 * 30; frame += 1) {
        const next = driftStep(at, frame / 30, 1 / 30, room);
        expect(Math.hypot(next.x - at.x, next.y - at.y)).toBeLessThan(5);
        at = next;
        const overX = Math.min(at.x + view.halfWidth, core.right) - Math.max(at.x - view.halfWidth, core.left);
        const overY = Math.min(at.y + view.halfHeight, core.bottom) - Math.max(at.y - view.halfHeight, core.top);
        const wantX = Math.min(2 * view.halfWidth, core.right - core.left) * KEEP_SHARE - 2;
        const wantY = Math.min(2 * view.halfHeight, core.bottom - core.top) * KEEP_SHARE - 2;
        expect(overX).toBeGreaterThanOrEqual(wantX);
        expect(overY).toBeGreaterThanOrEqual(wantY);
      }
    }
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
