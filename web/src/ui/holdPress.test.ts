// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { holdPress, speedUpInterval, speedUpNext, speedUpSize, SPEEDUP_DELAY_MS } from "./holdPress";
import { HOLD_DELAY_MS } from "./QuantityStepper";

const down = (element: HTMLElement) =>
  element.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0, pointerId: 1 }));
const up = () => window.dispatchEvent(new PointerEvent("pointerup", { button: 0, pointerId: 1 }));
const cancel = () => window.dispatchEvent(new PointerEvent("pointercancel", { pointerId: 1 }));

const make = (limit = Infinity, stepOnPress = true, extra: { slopPx?: number } = {}) => {
  const button = document.createElement("button");
  document.body.append(button);
  let steps = 0;
  const ends: boolean[] = [];
  const helds: number[] = [];
  const teardown = holdPress(
    button,
    {
      step: (heldMs) => {
        steps += 1;
        helds.push(heldMs);
        return steps < limit;
      },
      end: (cancelled) => ends.push(cancelled),
    },
    { stepOnPress, ...extra },
  );
  return { button, steps: () => steps, ends, helds, teardown };
};
const move = (x: number, buttons = 1) =>
  window.dispatchEvent(new PointerEvent("pointermove", { pointerId: 1, clientX: x, clientY: 0, buttons }));

afterEach(() => {
  document.body.replaceChildren();
  vi.useRealTimers();
});

describe("holdPress", () => {
  it("steps once on a tap and ends it", () => {
    vi.useFakeTimers();
    const { button, steps, ends } = make();
    down(button);
    expect(steps()).toBe(1);
    up();
    vi.advanceTimersByTime(HOLD_DELAY_MS * 4);
    expect(steps()).toBe(1);
    expect(ends).toEqual([false]);
  });

  it("repeats while held, quickening, until the release", () => {
    vi.useFakeTimers();
    const { button, steps, ends } = make();
    down(button);
    vi.advanceTimersByTime(HOLD_DELAY_MS);
    const pressed = steps();
    vi.advanceTimersByTime(500);
    const early = steps() - pressed;
    vi.advanceTimersByTime(2000);
    const before = steps();
    vi.advanceTimersByTime(500);
    const late = steps() - before;
    expect(early).toBeGreaterThan(2);
    // Half a second late in the hold steps more than the first half-second did.
    expect(late).toBeGreaterThan(early);
    up();
    const total = steps();
    vi.advanceTimersByTime(3000);
    expect(steps()).toBe(total);
    expect(ends).toEqual([false]);
  });

  it("stops repeating when the owner has nothing more, and still ends only on release", () => {
    vi.useFakeTimers();
    const { button, steps, ends } = make(3);
    down(button);
    vi.advanceTimersByTime(5000);
    expect(steps()).toBe(3);
    expect(ends).toEqual([]);
    up();
    expect(ends).toEqual([false]);
  });

  it("reports a pointercancel before any repeat as cancelled, and after one as a release", () => {
    vi.useFakeTimers();
    const first = make();
    down(first.button);
    cancel();
    expect(first.ends).toEqual([true]);
    first.teardown();

    const second = make();
    down(second.button);
    vi.advanceTimersByTime(HOLD_DELAY_MS + 200);
    cancel();
    expect(second.ends).toEqual([false]);
  });

  it("with stepOnPress off, steps a tap on release, a hold after the delay, and a scroll not at all", () => {
    vi.useFakeTimers();
    const { button, steps, ends } = make(Infinity, false);
    down(button);
    expect(steps()).toBe(0);
    cancel();
    expect(steps()).toBe(0);
    down(button);
    up();
    expect(steps()).toBe(1);
    down(button);
    vi.advanceTimersByTime(HOLD_DELAY_MS + 200);
    const held = steps();
    expect(held).toBeGreaterThan(1);
    up();
    expect(steps()).toBe(held);
    expect(ends).toEqual([true, false, false]);
  });

  it("steps once for a keyboard click and ignores a pointer's own click", () => {
    const { button, steps, ends } = make();
    button.click();
    expect(steps()).toBe(1);
    expect(ends).toEqual([false]);
    down(button);
    up();
    button.dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 1 }));
    expect(steps()).toBe(2);
  });

  it("ignores a press on a disabled button and blocks the long-press menu", () => {
    const { button, steps } = make();
    button.disabled = true;
    down(button);
    expect(steps()).toBe(0);
    const menu = new Event("contextmenu", { cancelable: true });
    button.dispatchEvent(menu);
    expect(menu.defaultPrevented).toBe(true);
  });

  it("tells the step how long the press has lasted: 0 for a tap, the held time for a repeat", () => {
    vi.useFakeTimers();
    const { button, helds } = make(Infinity, false);
    down(button);
    up();
    expect(helds).toEqual([0]);
    down(button);
    vi.advanceTimersByTime(HOLD_DELAY_MS);
    up();
    expect(helds).toEqual([0, HOLD_DELAY_MS]);
  });

  it("ends the hold when the tab is hidden, or the pointer moves with no button down", () => {
    vi.useFakeTimers();
    const first = make();
    down(first.button);
    vi.advanceTimersByTime(HOLD_DELAY_MS + 200);
    Object.defineProperty(document, "visibilityState", { value: "hidden", configurable: true });
    document.dispatchEvent(new Event("visibilitychange"));
    Object.defineProperty(document, "visibilityState", { value: "visible", configurable: true });
    const hidden = first.steps();
    vi.advanceTimersByTime(2000);
    expect(first.steps()).toBe(hidden);
    expect(first.ends).toEqual([false]);
    expect(vi.getTimerCount()).toBe(0);

    const second = make();
    down(second.button);
    vi.advanceTimersByTime(HOLD_DELAY_MS + 200);
    move(5, 1);
    expect(second.ends).toEqual([]);
    move(5, 0);
    expect(second.ends).toEqual([false]);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("with a slop, a swipe across the button before the first repeat steps nothing", () => {
    vi.useFakeTimers();
    const { button, steps, ends } = make(Infinity, false, { slopPx: 12 });
    down(button);
    move(30);
    up();
    vi.advanceTimersByTime(2000);
    expect(steps()).toBe(0);
    expect(ends).toEqual([true]);
    // A small drift is still a press, and once repeating any drift is.
    down(button);
    move(8);
    vi.advanceTimersByTime(HOLD_DELAY_MS + 50);
    move(60);
    vi.advanceTimersByTime(500);
    expect(steps()).toBeGreaterThan(2);
    up();
    expect(ends).toEqual([true, false]);
  });
});

describe("speed up", () => {
  it("jumps by ones, then tens, then hundreds the longer it is held", () => {
    expect(speedUpSize(0)).toBe(1);
    expect(speedUpSize(999)).toBe(1);
    expect(speedUpSize(1000)).toBe(10);
    expect(speedUpSize(1799)).toBe(10);
    expect(speedUpSize(1800)).toBe(100);
    expect(speedUpInterval(500)).toBe(100);
    expect(speedUpInterval(1500)).toBe(80);
  });

  it("lands on round numbers both ways", () => {
    expect(speedUpNext(7, 1, 10)).toBe(10);
    expect(speedUpNext(10, 1, 10)).toBe(20);
    expect(speedUpNext(110, 1, 100)).toBe(200);
    expect(speedUpNext(1818, -1, 10)).toBe(1810);
    expect(speedUpNext(1810, -1, 100)).toBe(1800);
    expect(speedUpNext(5, -1, 1)).toBe(4);
    expect(speedUpNext(5, -1, 100)).toBe(0);
  });

  it("a held press reaches 1,818 in about three seconds", () => {
    vi.useFakeTimers();
    const button = document.createElement("button");
    document.body.append(button);
    let n = 0;
    const cap = 1818;
    holdPress(
      button,
      {
        step: (heldMs) => {
          n = Math.min(cap, speedUpNext(n, 1, speedUpSize(heldMs)));
          return n < cap;
        },
        end: () => undefined,
      },
      { stepOnPress: false, delayMs: SPEEDUP_DELAY_MS, interval: speedUpInterval },
    );
    down(button);
    vi.advanceTimersByTime(1000);
    expect(n).toBeLessThan(20);
    vi.advanceTimersByTime(1000);
    expect(n).toBeLessThanOrEqual(400);
    // 3.0 s: not there yet; 3.2 s: there (1,818 is the last jump, cut to the cap).
    vi.advanceTimersByTime(1000);
    expect(n).toBeLessThan(cap);
    vi.advanceTimersByTime(200);
    expect(n).toBe(cap);
    expect(vi.getTimerCount()).toBe(0);
    up();
  });
});
