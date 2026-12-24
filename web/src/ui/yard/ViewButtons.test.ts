// @vitest-environment jsdom
import { existsSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resetSoundSwitchesForTest, setSoundSwitch, soundSwitches, type SoundSwitches } from "@/game/sound/soundSwitches";
import { HudArranger } from "./HudArranger";
import { VIEW_ART, VIEW_BUTTONS_KEY, ViewButtons, setViewButtons, viewArtPath, viewButtonsOn } from "./ViewButtons";

let stored: SoundSwitches;
let failing = false;

beforeEach(() => {
  stored = { music: false, effects: true, musicVolume: 70, effectsVolume: 100 };
  failing = false;
  resetSoundSwitchesForTest({
    fetch: async () => stored,
    save: async (change) => {
      if (failing) throw new Error("offline");
      return (stored = { ...stored, ...change });
    },
    account: () => 1,
  });
});

afterEach(() => {
  setViewButtons(false);
  document.body.replaceChildren();
  resetSoundSwitchesForTest();
});

const press = (view: ViewButtons, name: string): HTMLButtonElement => {
  const button = view.element.querySelector<HTMLButtonElement>(`[data-view="${name}"]`)!;
  button.click();
  return button;
};

describe("the view buttons (owner, 20 Dec 2026)", () => {
  it("zoom one step each way, and leave full screen out where the browser has none", () => {
    const onZoom = vi.fn();
    const view = new ViewButtons({ onZoom });
    press(view, "zoom-in");
    press(view, "zoom-out");
    expect(onZoom.mock.calls).toEqual([[1], [-1]]);
    expect(view.element.querySelector<HTMLButtonElement>('[data-view="fullscreen"]')!.hidden).toBe(true);
    view.destroy();
  });

  it("are painted, each state with a picture that is there", () => {
    for (const name of VIEW_ART) expect(existsSync(join(process.cwd(), "public", viewArtPath(name))), name).toBe(true);
    const view = new ViewButtons({ onZoom: vi.fn() });
    const zoom = view.element.querySelector<HTMLButtonElement>('[data-view="zoom-in"]')!;
    expect(zoom.style.getPropertyValue("--view-art")).toContain("/ui/view/zoom-in.webp");
    expect(view.element.querySelector("svg")).toBeNull();
    view.destroy();
  });

  it("turn off what is on, and only that on again", async () => {
    await setSoundSwitch("music", false);
    await setSoundSwitch("effects", true);
    const view = new ViewButtons({ onZoom: vi.fn() });
    const button = press(view, "sound");
    await vi.waitFor(() => expect(stored.effects).toBe(false));
    expect(button.getAttribute("aria-label")).toBe("Turn the sound on");
    press(view, "sound");
    await vi.waitFor(() => expect(stored.effects).toBe(true));
    expect(stored.music).toBe(false);
    expect(button.getAttribute("aria-label")).toBe("Turn the sound off");
    view.destroy();
  });

  it("show the sound still on when it could not be saved", async () => {
    await setSoundSwitch("effects", true);
    failing = true;
    const view = new ViewButtons({ onZoom: vi.fn() });
    const button = press(view, "sound");
    await vi.waitFor(() => expect(soundSwitches()?.effects).toBe(true));
    expect(button.getAttribute("aria-label")).toBe("Turn the sound off");
    view.destroy();
  });

  it("are off by default, and come and go in an open yard with the switch", () => {
    expect(viewButtonsOn()).toBe(false);
    const layer = document.createElement("div");
    const hud = document.createElement("div");
    const dock = document.createElement("div");
    layer.append(hud, dock);
    document.body.append(layer);
    const arranger = new HudArranger({ layer, dock, hud, onZoom: vi.fn() });
    expect(dock.querySelector(".view-buttons")).toBeNull();
    setViewButtons(true);
    expect(localStorage.getItem(VIEW_BUTTONS_KEY)).toBe("on");
    expect(dock.querySelectorAll(".view-buttons")).toHaveLength(1);
    setViewButtons(false);
    expect(dock.querySelector(".view-buttons")).toBeNull();
    arranger.destroy();
  });
});
