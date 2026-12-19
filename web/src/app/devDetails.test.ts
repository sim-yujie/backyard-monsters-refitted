// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { DEV_DETAILS_KEY, DEV_STATS_KEY, devDetails, devStats, setDevDetails, setDevStats } from "./devDetails";

describe("devStats, the status lines' counts (beta 6)", () => {
  afterEach(() => {
    localStorage.removeItem(DEV_STATS_KEY);
    setDevStats(null);
  });

  it("is off for normal play, the dev server included", () => {
    expect(devStats()).toBe(false);
  });

  it("turns on in a dev build once the bymr.devStats switch is set", () => {
    localStorage.setItem(DEV_STATS_KEY, "1");
    expect(devStats()).toBe(import.meta.env.DEV);
    localStorage.setItem(DEV_STATS_KEY, "0");
    expect(devStats()).toBe(false);
  });

  it("follows a test's setting whatever the switch says", () => {
    setDevStats(true);
    expect(devStats()).toBe(true);
    localStorage.setItem(DEV_STATS_KEY, "1");
    setDevStats(false);
    expect(devStats()).toBe(false);
  });
});

describe("devDetails, a building's type id, footprint, position and art (owner, 18 Dec)", () => {
  afterEach(() => {
    localStorage.removeItem(DEV_DETAILS_KEY);
    setDevDetails(null);
  });

  it("is off by default, the dev server included", () => {
    expect(import.meta.env.DEV).toBe(true);
    expect(devDetails()).toBe(false);
  });

  it("turns on once the bymr.devDetails switch is 1, and off again without it", () => {
    localStorage.setItem(DEV_DETAILS_KEY, "1");
    expect(devDetails()).toBe(true);
    localStorage.setItem(DEV_DETAILS_KEY, "0");
    expect(devDetails()).toBe(false);
    localStorage.removeItem(DEV_DETAILS_KEY);
    expect(devDetails()).toBe(false);
  });

  it("follows a test's setting whatever the switch says", () => {
    setDevDetails(true);
    expect(devDetails()).toBe(true);
    localStorage.setItem(DEV_DETAILS_KEY, "1");
    setDevDetails(false);
    expect(devDetails()).toBe(false);
  });

  it("stays off when the browser refuses localStorage", () => {
    const spy = vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    try {
      expect(devDetails()).toBe(false);
    } finally {
      spy.mockRestore();
    }
  });
});
