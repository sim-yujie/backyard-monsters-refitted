import type { Graphics} from "pixi.js";
import { Container, Texture } from "pixi.js";
import { describe, expect, it } from "vitest";
import type { CreepSnapshot } from "@/game/combat/rules";
import { yardBounds } from "@/game/yard/YardGrid";
import { CatapultWarning, MIST_PUFFS, MIST_PUFFS_LOW, type HoldArt, holdCell, ROOT_DOWN_TICKS, RootsFx, strikeCell, VINE_HIT_TICKS, SwampMist, WARN_FADE_TICKS, type RootedPlace } from "./brukkargFx";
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
    const strikes: [number, number | null][] = [];
    const art = { cell: () => Texture.WHITE, destroy: () => undefined } as unknown as HoldArt;
    const places = new Map<number, RootedPlace>([[7, { x: 10, y: 20, half: 14, depth: 5 }]]);
    return { among, places, strikes, fx: new RootsFx({ among: () => among, placeOf: (id) => places.get(id) ?? null, strike: (id, cell) => void strikes.push([id, cell]) }, reducedMotion, () => art) };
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

  it("break the ground as the tower's throw hits, and the tower sways again after it", () => {
    const { among, fx, strikes } = set();
    fx.update([creep(7, 3)], 100);
    expect(among.children.some((child) => child.visible)).toBe(false);
    fx.update([creep(7, 3)], 100 + VINE_HIT_TICKS);
    expect(among.children.every((child) => child.visible)).toBe(true);
    expect(strikes).toEqual([[3, 0], [3, 3]]);
    fx.update([creep(7, 3)], 140);
    fx.update([creep(7, 3)], 141);
    expect(strikes.slice(2)).toEqual([[3, null]]);
    expect([strikeCell(-1), strikeCell(39), strikeCell(40)]).toEqual([null, 7, null]);
  });

  it("grow in, loop and sink", () => {
    expect([-1, 0, 23, 24, 36, 72].map((up) => holdCell(up, null, false))).toEqual([null, 0, 5, 6, 7, 6]);
    expect([0, 20, 24].map((down) => holdCell(200, down, false))).toEqual([5, 0, null]);
    expect([holdCell(-14, null, true), holdCell(200, 0, true)]).toEqual([6, null]);
  });

  it("go at once with reduced motion", () => {
    const { among, fx, strikes } = set(true);
    fx.update([creep(7, 3)], 100);
    expect(among.children.every((child) => child.visible)).toBe(true);
    expect(strikes).toEqual([]);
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
    expect(mistWords(0.025)).toContain("lose 2.5% health");
    expect(statusesOf({ misted: true } as CreepSnapshot).map((one) => one.effect.id)).toEqual(["poisoned"]);
    expect(statusesOf({} as CreepSnapshot)).toEqual([]);
  });
});
