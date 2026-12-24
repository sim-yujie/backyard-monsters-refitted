import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { artPath } from "@/artUrl";
import { setClassicLook } from "@/game/classicLook";
import { ROOT_TOWER_NAME, ROOT_TOWER_TYPE } from "@/game/combat/rules/brukkarg";
import { ArtState, buildingName, resolveArt } from "./buildingArt";
import { brukkargFlagOf } from "./brukkargFlag";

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

describe("Brukkarg's flag", () => {
  it("stands on his Twin Teslas and Burning Lasers only", () => {
    const twin = brukkargFlagOf(25, { twinTesla: true })!;
    const burn = brukkargFlagOf(23, { burningLaser: true })!;
    expect(onDisk(twin.image.url)).toBe(true);
    expect(onDisk(burn.image.url)).toBe(true);
    expect(brukkargFlagOf(25, { burningLaser: true })).toBeNull();
    expect(brukkargFlagOf(20, { twinTesla: true, burningLaser: true })).toBeNull();
    expect(brukkargFlagOf(25, undefined)).toBeNull();
  });
});
