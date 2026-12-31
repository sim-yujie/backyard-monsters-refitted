import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { artPath } from "@/artUrl";
import { setClassicLook } from "@/game/classicLook";
import { ROOT_TOWER_NAME, ROOT_TOWER_TYPE } from "@/game/combat/rules/brukkarg";
import { ArtState, buildingName, resolveArt } from "./buildingArt";
import { brukkargTintsOf } from "./brukkargTint";

const onDisk = (url: string): boolean => existsSync(resolve(__dirname, "../../../../server/public", artPath(url).replace(/^\//, "")));

afterEach(() => setClassicLook(false));

describe("the Strangler Vine's pictures", () => {
  it.each([false, true])("has every state on disk (classic %s)", (classic) => {
    setClassicLook(classic);
    expect(buildingName(ROOT_TOWER_TYPE)).toBe(ROOT_TOWER_NAME);
    for (const level of [1, 5]) {
      for (const state of [ArtState.DEFAULT, ArtState.DAMAGED, ArtState.DESTROYED]) {
        const art = resolveArt(ROOT_TOWER_TYPE, level, state)!;
        expect(onDisk(art.top.url), art.top.url).toBe(true);
        expect(onDisk(art.shadow!.url), art.shadow!.url).toBe(true);
        for (const anim of art.anims) expect(onDisk(anim.url), anim.url).toBe(true);
        // Idle, then the throw, kept hidden until a battle plays it.
        expect(art.anims.map((anim) => anim.hidden === true)).toEqual(state === ArtState.DEFAULT ? [false, true] : []);
      }
    }
  });
});

describe("Brukkarg's green towers", () => {
  it("are his Twin Teslas and Burning Lasers only, in the same green", () => {
    const twin = brukkargTintsOf(25, { twinTesla: true })!;
    expect(twin).toHaveLength(4);
    expect(brukkargTintsOf(23, { burningLaser: true })).toEqual(twin);
    for (const tint of twin) expect((tint >> 8) & 0xff).toBeGreaterThan(Math.max(tint >> 16, tint & 0xff));
    expect(brukkargTintsOf(25, { burningLaser: true })).toBeNull();
    expect(brukkargTintsOf(23, { twinTesla: true })).toBeNull();
    expect(brukkargTintsOf(20, { twinTesla: true, burningLaser: true })).toBeNull();
    expect(brukkargTintsOf(25, undefined)).toBeNull();
  });
});
