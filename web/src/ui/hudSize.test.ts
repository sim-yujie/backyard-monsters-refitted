// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { HUD_SIZE_ATTRIBUTE, HUD_SIZE_KEY, applyHudSize, hudZooms, onHudSize, savedHudSize, setHudSize, shownHudZoom } from "./hudSize";

afterEach(() => {
  localStorage.clear();
  document.documentElement.removeAttribute(HUD_SIZE_ATTRIBUTE);
});

describe("the HUD size choice", () => {
  it("is 100% until the player picks another, and ignores anything unknown", () => {
    expect(savedHudSize()).toBe(100);
    localStorage.setItem(HUD_SIZE_KEY, "400");
    expect(savedHudSize()).toBe(100);
    localStorage.setItem(HUD_SIZE_KEY, "115");
    expect(savedHudSize()).toBe(115);
    applyHudSize();
    expect(shownHudZoom()).toBe(1.15);
  });

  it("tells an open yard, and leaves no trace at 100%", () => {
    const heard = vi.fn();
    const stop = onHudSize(heard);
    expect(setHudSize(130)).toBe(true);
    expect(shownHudZoom()).toBe(1.3);
    expect(setHudSize(100)).toBe(true);
    expect(document.documentElement.hasAttribute(HUD_SIZE_ATTRIBUTE)).toBe(false);
    expect(localStorage.getItem(HUD_SIZE_KEY)).toBeNull();
    expect(heard).toHaveBeenCalledTimes(2);
    stop();
  });

  it("grows the whole size where there is room, less where there is not, never under 100%", () => {
    expect(hudZooms(1.3, 1920, 1080)).toEqual({ top: 1.3, dock: 1.3 });
    // An upright phone's top bar is as wide as the screen already.
    expect(hudZooms(1.3, 390, 844)).toEqual({ top: 1, dock: 1.3 });
    expect(hudZooms(1.3, 1024, 768).top).toBeCloseTo(1024 / 901);
    expect(hudZooms(1.3, 768, 1024).top).toBe(1);
    expect(hudZooms(1.3, 621, 400)).toEqual({ top: 1, dock: 1 });
    expect(hudZooms(1, 1920, 1080)).toEqual({ top: 1, dock: 1 });
  });
});
