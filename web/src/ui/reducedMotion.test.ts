import { afterEach, describe, expect, it, vi } from "vitest";
import { prefersReducedMotion } from "./reducedMotion";

/** A media query list with change events, like a real browser's. */
const fakeList = (matches: boolean) => {
  let listener: ((event: MediaQueryListEvent) => void) | null = null;
  const list = {
    matches,
    addEventListener: (_type: string, fn: (event: MediaQueryListEvent) => void) => {
      listener = fn;
    },
  };
  const flip = (to: boolean): void => {
    list.matches = to;
    listener?.({ matches: to } as MediaQueryListEvent);
  };
  return { list, flip };
};

afterEach(() => vi.unstubAllGlobals());

describe("prefersReducedMotion", () => {
  it("asks matchMedia once and keeps the answer, not every frame", () => {
    const { list } = fakeList(true);
    const matchMedia = vi.fn(() => list);
    vi.stubGlobal("matchMedia", matchMedia);
    for (let frame = 0; frame < 100; frame += 1) expect(prefersReducedMotion()).toBe(true);
    expect(matchMedia).toHaveBeenCalledTimes(1);
    expect(matchMedia).toHaveBeenCalledWith("(prefers-reduced-motion: reduce)");
  });

  it("follows the device when the setting changes", () => {
    const { list, flip } = fakeList(false);
    vi.stubGlobal("matchMedia", vi.fn(() => list));
    expect(prefersReducedMotion()).toBe(false);
    flip(true);
    expect(prefersReducedMotion()).toBe(true);
    flip(false);
    expect(prefersReducedMotion()).toBe(false);
  });

  it("asks a stand-in without change events every time", () => {
    let reduce = false;
    vi.stubGlobal("matchMedia", (query: string) => ({ matches: reduce && query.includes("reduced-motion") }));
    expect(prefersReducedMotion()).toBe(false);
    reduce = true;
    expect(prefersReducedMotion()).toBe(true);
  });

  it("says no without matchMedia", () => {
    vi.stubGlobal("matchMedia", undefined);
    expect(prefersReducedMotion()).toBe(false);
  });
});
