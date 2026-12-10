// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { WEATHER_LOCKED_CLASS, WEATHER_LOCK_CLOSE_LABEL, WeatherLock } from "./WeatherLock";

afterEach(() => {
  document.body.replaceChildren();
});

/** The yard screen's content layer: the dock, the top bar, an already-inert card, and the zoom rail. */
const screen = () => {
  const content = document.body.appendChild(document.createElement("div"));
  const dock = content.appendChild(document.createElement("nav"));
  const hud = content.appendChild(document.createElement("header"));
  const other = content.appendChild(document.createElement("section"));
  other.setAttribute("inert", "");
  const zoom = content.appendChild(document.createElement("div"));
  zoom.className = "yard-viewtools";
  return { content, dock, hud, other, zoom };
};

describe("WeatherLock (Frostmaw's scene lock, owner 10 Dec 2026)", () => {
  it("shows the banner at the top of the screen and locks every door but the zoom rail", () => {
    const { content, dock, hud, zoom } = screen();
    const lock = new WeatherLock();
    lock.show(content);
    expect(lock.shown).toBe(true);
    expect(content.querySelector(".weather-lock__kicker")?.textContent).toBe("Weather anomaly detected");
    expect(content.querySelector(".weather-lock__title")?.textContent).toBe("Stay indoors!");
    expect(content.querySelector("[role=status]")).not.toBeNull();
    expect(content.classList.contains(WEATHER_LOCKED_CLASS)).toBe(true);
    expect(dock.hasAttribute("inert")).toBe(true);
    expect(hud.hasAttribute("inert")).toBe(true);
    expect(zoom.hasAttribute("inert")).toBe(false);
    expect(lock.element.hasAttribute("inert")).toBe(false);
  });

  it("gives back only what it locked: something inert before stays inert", () => {
    const { content, dock, other } = screen();
    const lock = new WeatherLock();
    lock.show(content);
    lock.hide();
    expect(lock.shown).toBe(false);
    expect(content.querySelector(".weather-lock")).toBeNull();
    expect(content.classList.contains(WEATHER_LOCKED_CLASS)).toBe(false);
    expect(dock.hasAttribute("inert")).toBe(false);
    expect(other.hasAttribute("inert")).toBe(true);
  });

  it("puts the banner on its own host, outside the locked layer, and takes it from there (iPhone, 10 Dec 2026)", () => {
    const { content, dock } = screen();
    const root = document.body.appendChild(document.createElement("div"));
    const lock = new WeatherLock();
    lock.show(content, root);
    expect(lock.element.parentElement).toBe(root);
    expect(content.querySelector(".weather-lock")).toBeNull();
    expect(content.classList.contains(WEATHER_LOCKED_CLASS)).toBe(true);
    expect(dock.hasAttribute("inert")).toBe(true);
    expect(lock.element.hasAttribute("inert")).toBe(false);
    // Something added to the banner's host is not the lock's business.
    const other = root.appendChild(document.createElement("div"));
    lock.hide();
    expect(root.querySelector(".weather-lock")).toBeNull();
    expect(dock.hasAttribute("inert")).toBe(false);
    expect(other.hasAttribute("inert")).toBe(false);
  });

  it("its X takes the banner away for the rest of the lock; every button stays locked (owner, 10 Dec 2026)", () => {
    const { content, dock, hud, zoom } = screen();
    const root = document.body.appendChild(document.createElement("div"));
    const lock = new WeatherLock();
    lock.show(content, root);
    const close = root.querySelector<HTMLButtonElement>(".weather-lock__close");
    expect(close?.getAttribute("aria-label")).toBe(WEATHER_LOCK_CLOSE_LABEL);
    expect(close?.getAttribute("aria-label")?.startsWith("Close")).toBe(true);
    expect(close?.closest("[inert]")).toBeNull();
    close!.click();
    expect(lock.bannerShown).toBe(false);
    expect(root.querySelector(".weather-lock")).toBeNull();
    // The lock itself is still on.
    expect(lock.shown).toBe(true);
    expect(content.classList.contains(WEATHER_LOCKED_CLASS)).toBe(true);
    expect(dock.hasAttribute("inert")).toBe(true);
    expect(hud.hasAttribute("inert")).toBe(true);
    expect(zoom.hasAttribute("inert")).toBe(false);
    // Shown again on the same layer within the lock: it does not come back.
    lock.show(content, root);
    expect(root.querySelector(".weather-lock")).toBeNull();
    // The lock ends: everything given back, and nothing left to take down.
    lock.hide();
    expect(lock.shown).toBe(false);
    expect(dock.hasAttribute("inert")).toBe(false);
    expect(content.classList.contains(WEATHER_LOCKED_CLASS)).toBe(false);
  });

  it("closes on a finger's lift, not only on the click a phone may never send (banner-tap, 10 Dec 2026)", () => {
    const { content } = screen();
    const root = document.body.appendChild(document.createElement("div"));
    for (const lift of ["touchend", "pointerup"] as const) {
      const lock = new WeatherLock();
      lock.show(content, root);
      const close = root.querySelector<HTMLButtonElement>(".weather-lock__close");
      expect(close).not.toBeNull();
      const event = new Event(lift, { bubbles: true, cancelable: true });
      close!.dispatchEvent(event);
      expect(lock.bannerShown).toBe(false);
      // The lock itself stays on: the yard is still locked and greyed.
      expect(lock.shown).toBe(true);
      expect(content.classList.contains(WEATHER_LOCKED_CLASS)).toBe(true);
      // The touch's end is cancelled, so no late click lands on what is under the finger.
      if (lift === "touchend") expect(event.defaultPrevented).toBe(true);
      lock.hide();
    }
  });

  it("hangs its X off a plain box, not off the painted card (banner-tap, 10 Dec 2026)", () => {
    const { content } = screen();
    const root = document.body.appendChild(document.createElement("div"));
    const lock = new WeatherLock();
    lock.show(content, root);
    const close = root.querySelector<HTMLElement>(".weather-lock__close");
    expect(close?.parentElement?.className).toBe("weather-lock__box");
    expect(close?.closest(".weather-lock__card")).toBeNull();
    expect(root.querySelector(".weather-lock__box > .weather-lock__card")).not.toBeNull();
  });

  it("shown twice is shown once; hidden when not shown is harmless", () => {
    const { content } = screen();
    const lock = new WeatherLock();
    lock.hide();
    lock.show(content);
    lock.show(content);
    expect(content.querySelectorAll(".weather-lock")).toHaveLength(1);
    lock.hide();
    lock.hide();
    expect(content.querySelectorAll(".weather-lock")).toHaveLength(0);
  });
});
