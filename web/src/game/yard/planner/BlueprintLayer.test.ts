import { describe, expect, it, vi } from "vitest";
import type * as Pixi from "pixi.js";
import { Assets, Texture, TextureSource } from "pixi.js";
import type { BaseLoadResponse } from "@/api/types";
import type { YardArtAtlas } from "@/game/yard/yardAtlas";
import { YardRenderer, YardView } from "@/game/yard/YardRenderer";
import { readYard } from "@/game/yard/yardModel";
import { tileRect } from "./blueprint";

// Bitmap text measures glyphs on a DOM canvas, which the node environment
// has not got. The tiles' words are not what these tests are about.
vi.mock("pixi.js", async (importOriginal) => {
  const pixi = await importOriginal<typeof Pixi>();
  class FakeBitmapText extends pixi.Container {
    text: string;
    readonly anchor = { set: () => {} };
    constructor(options: { text: string }) {
      super();
      this.text = options.text;
    }
  }
  return {
    ...pixi,
    BitmapFontManager: { install: () => {} },
    BitmapText: FakeBitmapText,
  };
});

/**
 * The blueprint builds its tiles on the first switch to it, from the yard as
 * saved. Whatever the planner did before that switch — Clear yard, a store,
 * a move in the isometric view — has to be on the tiles when they appear.
 */

/** A Booby Trap, a Sniper Tower and a Heavy Trap on an otherwise empty plot. */
const yardResponse = (): BaseLoadResponse =>
  ({
    error: 0,
    id: 1,
    baseid: "3502",
    basesaveid: 1,
    worldsize: [800, 800],
    currenttime: 1_700_000_000,
    buildingdata: {
      "1": { id: 1, t: 24, l: 1, X: 0, Y: 0 },
      "2": { id: 2, t: 21, l: 1, X: 200, Y: 200 },
      "3": { id: 3, t: 117, l: 1, X: -200, Y: 100 },
    },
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

const rendererOf = () => {
  const renderer = new YardRenderer();
  (renderer as unknown as { atlas: YardArtAtlas }).atlas = fakeAtlas();
  const yard = readYard(yardResponse());
  renderer.show(yard);
  return { renderer, yard };
};

/** The middle of a tile at a yard position, in blueprint world pixels. */
const tileCentre = (type: number, x: number, y: number) => {
  const rect = tileRect(type, x, y);
  return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
};

describe("BlueprintLayer's first build", () => {
  it("hides what the planner stored before the first switch (Clear yard)", () => {
    const { renderer } = rendererOf();
    for (const id of [1, 2, 3]) renderer.setBuildingStored(id, true);

    renderer.setView(YardView.BLUEPRINT);

    const tower = tileCentre(21, 200, 200);
    expect(renderer.pick(tower.x, tower.y)).toBeNull();
    const trap = tileCentre(24, 0, 0);
    expect(renderer.pick(trap.x, trap.y)).toBeNull();
    renderer.destroy();
  });

  it("draws a building moved in the isometric view at its new spot", () => {
    const { renderer } = rendererOf();
    renderer.placeBuilding(2, -100, -300);

    renderer.setView(YardView.BLUEPRINT);

    const old = tileCentre(21, 200, 200);
    expect(renderer.pick(old.x, old.y)).toBeNull();
    const moved = tileCentre(21, -100, -300);
    expect(renderer.pick(moved.x, moved.y)?.id).toBe(2);
    renderer.destroy();
  });

  it("brings a stored building back when it is put down after the build", () => {
    const { renderer } = rendererOf();
    renderer.setBuildingStored(2, true);
    renderer.setView(YardView.BLUEPRINT);
    renderer.placeBuilding(2, -100, -300);
    renderer.setBuildingStored(2, false);

    const moved = tileCentre(21, -100, -300);
    expect(renderer.pick(moved.x, moved.y)?.id).toBe(2);
    renderer.destroy();
  });

  it("keeps an enemy's trap hidden when the blueprint is built after it was concealed", () => {
    const { renderer } = rendererOf();
    renderer.setConcealed(3, true);

    renderer.setView(YardView.BLUEPRINT);

    const trap = tileCentre(117, -200, 100);
    expect(renderer.pick(trap.x, trap.y)).toBeNull();
    renderer.destroy();
  });

  it("forgets the planner's edits when the planner puts everything back", () => {
    const { renderer } = rendererOf();
    renderer.setBuildingStored(1, true);
    renderer.placeBuilding(2, -100, -300);
    renderer.resetPlacements();

    renderer.setView(YardView.BLUEPRINT);

    const trap = tileCentre(24, 0, 0);
    expect(renderer.pick(trap.x, trap.y)?.id).toBe(1);
    const tower = tileCentre(21, 200, 200);
    expect(renderer.pick(tower.x, tower.y)?.id).toBe(2);
    renderer.destroy();
  });
});

/** Desk fix B (owner, 19 Nov 2026): the moving tile is drawn over the others, not under them. */
describe("BlueprintLayer moving tile", () => {
  it("draws a tile moved onto another over it, and picks it there", () => {
    const { renderer } = rendererOf();
    renderer.setView(YardView.BLUEPRINT);
    // The trap (1) was added first, so it sat under the tower (2) when dragged onto it.
    renderer.placeBuilding(1, 200, 200);
    const trap = tileCentre(24, 200, 200);
    expect(renderer.pick(trap.x, trap.y)?.id).toBe(1);
    renderer.destroy();
  });

  it("raises each tile once per drag, and again on the next one", () => {
    const { renderer } = rendererOf();
    renderer.setView(YardView.BLUEPRINT);
    const tiles = (renderer as unknown as { blueprint: { tiles: Pixi.Container } }).blueprint.tiles;
    const addChild = vi.spyOn(tiles, "addChild");
    renderer.placeBuilding(1, 200, 200);
    renderer.placeBuilding(1, 205, 200);
    renderer.placeBuilding(1, 210, 200);
    expect(addChild).toHaveBeenCalledTimes(1);
    // The drop: the planner re-stacks the yard, and the next drag raises again.
    renderer.resortByDepth();
    renderer.placeBuilding(2, 0, 0);
    renderer.placeBuilding(1, 0, 0);
    expect(addChild).toHaveBeenCalledTimes(3);
    const trap = tileCentre(24, 0, 0);
    expect(renderer.pick(trap.x, trap.y)?.id).toBe(1);
    renderer.destroy();
  });
});

/** Shared blueprints (beta 12): the see-through reference layer, under the player's own tiles. */
describe("BlueprintLayer reference layer", () => {
  type Layer = {
    root: Pixi.Container;
    reference: Pixi.Container;
    ghosts: Pixi.Container;
    ghostLabels: Pixi.Container;
    tiles: Pixi.Container;
    beyond: Pixi.Graphics;
  };
  const layerOf = (renderer: YardRenderer) => (renderer as unknown as { blueprint: Layer }).blueprint;
  const ring = { nodes: [{ t: 21, x: 300, y: 0 }, { t: 17, x: -300, y: 0 }], expansion: 0 };

  it("lies under the player's tiles, fades with the slider and turns off", () => {
    const { renderer } = rendererOf();
    renderer.setView(YardView.BLUEPRINT);
    const layer = layerOf(renderer);
    expect(layer.reference.visible).toBe(false);

    renderer.setBlueprintReference(ring);
    expect(layer.reference.visible).toBe(true);
    const order = layer.root.children;
    expect(order.indexOf(layer.reference)).toBeLessThan(order.indexOf(layer.tiles));
    // A ghost is never picked: the player's own buildings are what move.
    const ghost = tileCentre(21, 300, 0);
    expect(renderer.pick(ghost.x, ghost.y)).toBeNull();

    renderer.setBlueprintReferenceLook({ visible: true, alpha: 0.3 });
    expect(layer.ghosts.alpha).toBeCloseTo(0.3);
    renderer.setBlueprintReferenceLook({ visible: false, alpha: 0.3 });
    expect(layer.reference.visible).toBe(false);
    renderer.setBlueprintReferenceLook({ visible: true, alpha: 0.8 });
    expect(layer.reference.visible).toBe(true);

    renderer.setBlueprintReference(null);
    expect(layer.reference.visible).toBe(false);
    renderer.destroy();
  });

  it("shades the part of a bigger blueprint past the plot, and only then", () => {
    const { renderer } = rendererOf();
    renderer.setView(YardView.BLUEPRINT);
    const layer = layerOf(renderer);
    const clear = vi.spyOn(layer.beyond, "rect");
    renderer.setBlueprintReference(ring);
    expect(clear).not.toHaveBeenCalled();
    renderer.setBlueprintReference({ ...ring, expansion: 4 });
    // Four bands round the plot, then the bigger plot's dashed outline.
    expect(clear.mock.calls.length).toBeGreaterThanOrEqual(4);
    renderer.destroy();
  });

  it("is drawn when the blueprint view is first built, if it came before", () => {
    const { renderer } = rendererOf();
    renderer.setBlueprintReference(ring);
    renderer.setView(YardView.BLUEPRINT);
    const layer = layerOf(renderer);
    expect(layer.reference.visible).toBe(true);
    // The tower's ghost is named; the wall's is too narrow to carry a name.
    expect(layer.ghostLabels.children).toHaveLength(1);
    renderer.destroy();
  });
});

describe("BlueprintLayer: a strip that does not load (report 134)", () => {
  it("draws the tile from the building's whole still picture", async () => {
    vi.useFakeTimers();
    const load = vi.spyOn(Assets, "load").mockImplementation((async (url: string) => {
      // The ground is baked on a canvas, which node has not got.
      if (!url.includes("/buildings/")) return new Promise(() => {});
      if (/turret/.test(url)) throw new Error("gone");
      const texture = new Texture({ source: new TextureSource({ width: 64, height: 64 }) });
      texture.source.label = url;
      return texture;
    }) as typeof Assets.load);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      const { renderer } = rendererOf();
      renderer.setView(YardView.BLUEPRINT);
      await vi.advanceTimersByTimeAsync(6_000);
      const labels: string[] = [];
      const walk = (node: Pixi.Container): void => {
        const label = (node as Pixi.Sprite).texture?.source?.label;
        if (label?.includes("snipertower")) labels.push(label);
        for (const child of node.children) walk(child);
      };
      walk((renderer as unknown as { blueprint: { root: Pixi.Container } }).blueprint.root);
      expect(labels).toHaveLength(1);
      expect(labels[0]).toContain("top.t1");
      renderer.destroy();
    } finally {
      load.mockRestore();
      warn.mockRestore();
      vi.useRealTimers();
    }
  });
});
