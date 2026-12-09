// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { Assets, Texture } from "pixi.js";
import type { BaseLoadResponse } from "@/api/types";
import { setWeatherChoice } from "./ambient/weather";
import { setLookChoice } from "./ambient/yardChoice";
import type { YardArtAtlas } from "./yardAtlas";
import { readYard } from "./yardModel";
import { YardRenderer } from "./YardRenderer";

/**
 * A Weather or Look pick in Settings shows straight away (owner, 9 Dec 2026:
 * both waited for a page reload). Two things held it back: the yard eased a
 * picked weather in over half a minute, and Frostmaw's storm for the visit
 * kept a Snowstorm over any pick until the reload ended it.
 */

const yardResponse = (): BaseLoadResponse =>
  ({
    error: 0,
    id: 1,
    baseid: "3502",
    basesaveid: 1,
    worldsize: [800, 800],
    currenttime: 1_700_000_000,
    buildingdata: { "1": { id: 1, t: 14, l: 1, X: -300, Y: -300 } },
    buildinghealthdata: {},
    resources: { r1: 0, r2: 0, r3: 0, r4: 0 },
    storedata: {},
  }) as unknown as BaseLoadResponse;

const fakeAtlas = (): YardArtAtlas => ({
  placeholder: Texture.WHITE,
  mushroom: Texture.WHITE,
  working: Texture.WHITE,
  destroy() {},
});

/** A yard in Frostmaw's storm, the living yard on (`living`) or not. */
const stormyYard = (living: boolean): YardRenderer => {
  vi.spyOn(Assets, "load").mockImplementation((() => Promise.reject(new Error("offline"))) as typeof Assets.load);
  vi.spyOn(console, "warn").mockImplementation(() => {});
  const renderer = new YardRenderer();
  (renderer as unknown as { atlas: YardArtAtlas }).atlas = fakeAtlas();
  renderer.show(readYard(yardResponse()));
  renderer.setFrostStorm(true, "now");
  vi.spyOn(renderer.ambientState, "isActive", "get").mockReturnValue(living);
  return renderer;
};

afterEach(() => {
  setWeatherChoice("auto", null);
  setLookChoice(null, null);
  vi.restoreAllMocks();
});

describe("YardRenderer: a Settings pick shows at once", () => {
  it("shows a Weather pick on the next frame rather than easing it in", () => {
    const renderer = stormyYard(true);
    const shown = vi.spyOn(renderer.ambientState, "showPick");
    setWeatherChoice("rain", null);
    expect(shown).toHaveBeenCalledTimes(1);
    renderer.destroy();
  });

  it("ends Frostmaw's storm for the visit on a Weather pick, as the reload did", () => {
    const renderer = stormyYard(true);
    expect(renderer.frostStorm).toBe(true);
    setWeatherChoice("sunny", null);
    expect(renderer.frostStorm).toBe(false);
    renderer.destroy();
  });

  it("ends it on a Look pick too, and shows the new look at once", () => {
    const renderer = stormyYard(true);
    const shown = vi.spyOn(renderer.ambientState, "showPick");
    setLookChoice("d", null);
    expect(renderer.ambientState.takeId).toBe("d");
    expect(shown).toHaveBeenCalled();
    expect(renderer.frostStorm).toBe(false);
    renderer.destroy();
  });

  it("leaves the storm alone where the living yard is off (Classic, an outpost)", () => {
    const renderer = stormyYard(false);
    setWeatherChoice("sunny", null);
    expect(renderer.frostStorm).toBe(true);
    renderer.destroy();
  });
});
