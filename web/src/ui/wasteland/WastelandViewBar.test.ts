// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { WastelandViewBar } from "./WastelandViewBar";

/** A Frozen Wasteland yard's View bar (owner, 12 Dec 2026): title, Attack or Help attack on an open yard, Back to map. */

const host = () => document.body.appendChild(document.createElement("div"));

afterEach(() => {
  document.body.innerHTML = "";
});

const labels = () => [...document.querySelectorAll<HTMLButtonElement>(".wl-view__actions button")].map((one) => one.textContent);

describe("the View bar", () => {
  it("an open own yard: its name and damage, Attack and Back to map; Attack waits for the yard", async () => {
    const onAttack = vi.fn(async () => {});
    const onBack = vi.fn();
    const bar = new WastelandViewBar({ look: { owner: null, ownerName: null, title: "Drift 3 · 45% destroyed", line: null, go: "Attack" }, onAttack, onBack }).mount(host());
    expect(document.querySelector(".wl-view .panel__title")?.textContent).toBe("Drift 3 · 45% destroyed");
    expect(labels()).toEqual(["Attack", "Back to map"]);
    expect(document.querySelector(".wl-view__line")).toBeNull();
    expect(document.querySelector(".wl-view__mode")?.textContent).toBe("Viewing only");
    expect(document.querySelector(".wl-view [aria-label^='Close']")?.getAttribute("aria-label")).toBe("Close: back to map");
    const go = document.querySelector<HTMLButtonElement>(".wl-view__go")!;
    expect(go.disabled).toBe(true);
    bar.setReady(true);
    expect(go.disabled).toBe(false);
    go.click();
    expect(onAttack).toHaveBeenCalledTimes(1);
    // Pressed again while the attack starts: once only.
    go.click();
    expect(onAttack).toHaveBeenCalledTimes(1);
    await Promise.resolve();
    document.querySelector<HTMLButtonElement>(".wl-view__back")!.click();
    expect(onBack).toHaveBeenCalledTimes(1);
  });

  it("a friend's called yard: Help attack", () => {
    new WastelandViewBar({ look: { owner: 3259, ownerName: "FriendTest1", title: "Drift 3 · 45% destroyed", line: null, go: "Help attack" }, onAttack: vi.fn(), onBack: vi.fn() }).mount(host());
    expect(labels()).toEqual(["Help attack", "Back to map"]);
    expect(document.querySelector(".wl-view__mode")?.textContent).toBe("Viewing only · FriendTest1's yard");
  });

  it("a locked yard: why, and Back to map only; the window's close goes back too", () => {
    const onBack = vi.fn();
    new WastelandViewBar({ look: { owner: null, ownerName: null, title: "Gate 1 · 0% destroyed", line: "Clear Drift 3 first.", go: null }, onAttack: vi.fn(), onBack }).mount(host());
    expect(labels()).toEqual(["Back to map"]);
    expect(document.querySelector(".wl-view__line")?.textContent).toBe("Clear Drift 3 first.");
    document.querySelector<HTMLButtonElement>(".wl-view [aria-label^='Close']")!.click();
    expect(onBack).toHaveBeenCalledTimes(1);
  });
});
