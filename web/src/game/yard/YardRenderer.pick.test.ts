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
 * both waited for a page reload): the yard eased a picked weather in over half
 * a minute. Frostmaw's storm for the visit stays over a pick (owner, desk
 * 10 Dec 2026: "storm = KEEP"); the pick shows the moment the storm ends.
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

/** A yard on show with the living yard on, in Frostmaw's storm if `storm`. */
const yard = (storm: boolean): YardRenderer => {
  vi.spyOn(Assets, "load").mockImplementation((() => Promise.reject(new Error("offline"))) as typeof Assets.load);
  vi.spyOn(console, "warn").mockImplementation(() => {});
  const renderer = new YardRenderer();
  (renderer as unknown as { atlas: YardArtAtlas }).atlas = fakeAtlas();
  renderer.show(readYard(yardResponse()));
  if (storm) renderer.setFrostStorm(true, "now");
  vi.spyOn(renderer.ambientState, "isActive", "get").mockReturnValue(true);
  return renderer;
};

afterEach(() => {
  setWeatherChoice("auto", null);
  setLookChoice(null, null);
  vi.restoreAllMocks();
});

describe("YardRenderer: a Settings pick shows at once", () => {
  it("shows a Weather pick on the next frame rather than easing it in", () => {
    const renderer = yard(false);
    const shown = vi.spyOn(renderer.ambientState, "showPick");
    setWeatherChoice("rain", null);
    expect(shown).toHaveBeenCalledTimes(1);
    renderer.destroy();
  });

  it("shows a Look pick at once", () => {
    const renderer = yard(false);
    const shown = vi.spyOn(renderer.ambientState, "showPick");
    setLookChoice("d", null);
    expect(renderer.ambientState.takeId).toBe("d");
    expect(shown).toHaveBeenCalled();
    renderer.destroy();
  });
});

describe("YardRenderer: Frostmaw's storm stays over a pick (owner, desk 10 Dec 2026)", () => {
  it("keeps the storm on a Weather pick, the pick held", () => {
    const renderer = yard(true);
    const shown = vi.spyOn(renderer.ambientState, "showPick");
    setWeatherChoice("sunny", null);
    expect(renderer.frostStorm).toBe(true);
    expect(shown).not.toHaveBeenCalled();
    renderer.destroy();
  });

  it("keeps the storm on a Look pick, the old look still on show", () => {
    const renderer = yard(true);
    const before = renderer.ambientState.takeId;
    setLookChoice("d", null);
    expect(renderer.frostStorm).toBe(true);
    expect(renderer.ambientState.takeId).toBe(before);
    renderer.destroy();
  });

  it("shows a Weather pick made in the storm the moment the storm ends", () => {
    const renderer = yard(true);
    const shown = vi.spyOn(renderer.ambientState, "showPick");
    setWeatherChoice("rain", null);
    renderer.setFrostStorm(false, "now");
    expect(renderer.frostStorm).toBe(false);
    expect(shown).toHaveBeenCalled();
    renderer.destroy();
  });

  it("shows a Look pick made in the storm the moment the storm ends", () => {
    const renderer = yard(true);
    setLookChoice("d", null);
    renderer.setFrostStorm(false, "thaw");
    expect(renderer.ambientState.takeId).toBe("d");
    renderer.destroy();
  });

  it("does nothing extra when the storm ends with no pick made", () => {
    const renderer = yard(true);
    const shown = vi.spyOn(renderer.ambientState, "showPick");
    renderer.setFrostStorm(false, "now");
    expect(shown).not.toHaveBeenCalled();
    renderer.destroy();
  });
});
