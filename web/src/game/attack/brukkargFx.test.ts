import type { Graphics} from "pixi.js";
import { Container, Texture } from "pixi.js";
import { describe, expect, it } from "vitest";
import type { CreepSnapshot } from "@/game/combat/rules";
import { yardBounds } from "@/game/yard/YardGrid";
import { CatapultWarning, MIST_PUFFS, MIST_PUFFS_LOW, ROOT_DOWN_TICKS, RootsFx, SwampMist, WARN_FADE_TICKS, type RootedPlace } from "./brukkargFx";
import { mistWords } from "./plugins/brukkargMist";
import { statusesOf } from "./statusIcons";

const creep = (id: number, rootedBy?: number) => ({ id, ...(rootedBy === undefined ? {} : { rootedBy }) }) as CreepSnapshot;

describe("the catapult's red circle", () => {
  const shot = { id: "tw0", x: 0, y: 0, aimedAt: 100, firesAt: 340 };
  const empty = (graphic: Graphics) => graphic.bounds.width <= 0 || !Number.isFinite(graphic.bounds.width);

  it("shows the blast's own size from the aim until the shot lands, and then goes", () => {
    const warning = new CatapultWarning(false);
    const mark = { shot, at: { x: 500, y: 300 }, rx: 90, ry: 45 };
    warning.draw([mark], 99);
    expect(empty(warning.ground)).toBe(true);
    for (const tick of [100, 339]) {
      warning.draw([mark], tick);
      expect(warning.ground.bounds.width).toBeCloseTo(180, 0);
      expect(warning.ground.bounds.height).toBeCloseTo(90, 0);
    }
    warning.draw([mark], 340 + WARN_FADE_TICKS + 1);
    expect(empty(warning.ground)).toBe(true);
  });
});

describe("the roots", () => {
  const set = (reducedMotion = false) => {
    const among = new Container();
    const places = new Map<number, RootedPlace>([[7, { x: 10, y: 20, half: 14, depth: 5 }]]);
    return { among, places, fx: new RootsFx({ among: () => among, placeOf: (id) => places.get(id) ?? null }, reducedMotion) };
  };

  it("hold a rooted monster in front and behind, then sink back", () => {
    const { among, fx } = set();
    fx.update([creep(7, 3), creep(8)], 100);
    expect(fx.shown).toEqual([7]);
    expect(among.children.map((child) => child.zIndex)).toEqual([4.7, 5.6]);
    fx.update([creep(7)], 340);
    expect(fx.shown).toEqual([7]);
    fx.update([creep(7)], 340 + ROOT_DOWN_TICKS);
    expect(fx.shown).toEqual([]);
    expect(among.children).toHaveLength(0);
  });

  it("go at once with reduced motion", () => {
    const { fx } = set(true);
    fx.update([creep(7, 3)], 100);
    fx.update([], 101);
    fx.update([], 102);
    expect(fx.shown).toEqual([]);
  });
});

describe("the poison mist", () => {
  const bounds = yardBounds(0);

  it("drifts, or lies still and thinner", async () => {
    const load = () => Promise.resolve(Texture.WHITE);
    const [moving, still] = [new SwampMist(bounds, false, load), new SwampMist(bounds, true, load)];
    await Promise.resolve();
    await Promise.resolve();
    expect([moving.count, still.count]).toEqual([MIST_PUFFS, MIST_PUFFS_LOW]);
    const at = (mist: SwampMist) => mist.root.children[0]!.position.x;
    const [before, stood] = [at(moving), at(still)];
    moving.update(5);
    still.update(5);
    expect(at(moving)).not.toBe(before);
    expect(at(still)).toBe(stood);
  });

  it("says its yard's own number, and marks who it poisons", () => {
    expect(mistWords(0.03)).toBe("Swamp mist: your monsters lose 3% health every 10 seconds. Slimeattikus is immune.");
    expect(statusesOf({ misted: true } as CreepSnapshot).map((one) => one.effect.id)).toEqual(["poisoned"]);
    expect(statusesOf({} as CreepSnapshot)).toEqual([]);
  });
});
