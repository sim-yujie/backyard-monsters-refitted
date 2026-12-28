import { afterEach, describe, expect, it, vi } from "vitest";
import { Assets, Texture } from "pixi.js";
import { YardRenderer } from "./YardRenderer";

/**
 * A Christmas present behind a building could not be picked: the building
 * took every tap (report 133, 26 Dec 2026).
 */

const withWorkers = (renderer: YardRenderer, busy: number): void => {
  (renderer as unknown as { yard: unknown }).yard = { workers: { total: 2, busy } };
};

describe("YardRenderer: a tap on a Christmas present behind a building", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("goes to the present once its picture is in and a worker is free", async () => {
    vi.spyOn(Assets, "load").mockImplementation((() => Promise.resolve(Texture.WHITE)) as typeof Assets.load);
    const renderer = new YardRenderer();
    renderer.setSeason("christmas");
    await vi.waitFor(() => expect((renderer as unknown as { present: unknown }).present).toBe(Texture.WHITE));

    expect(renderer.findsOnTop).toBe(false); // no yard yet
    withWorkers(renderer, 1);
    expect(renderer.findsOnTop).toBe(true);
    // Every worker busy: the present would only refuse, so the building opens.
    withWorkers(renderer, 2);
    expect(renderer.findsOnTop).toBe(false);
  });

  it("leaves plain mushrooms under the buildings", () => {
    const renderer = new YardRenderer();
    renderer.setSeason("normal");
    withWorkers(renderer, 0);
    expect(renderer.findsOnTop).toBe(false);
  });
});
