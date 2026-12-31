import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { setClassicLook } from "@/game/classicLook";
import { ArtState, resolveArt } from "./buildingArt";
import { RADIO_TOWER_TYPE } from "./radioTowerArt";

const PUBLIC = fileURLToPath(new URL("../../../../server/public", import.meta.url));
const STATES = [ArtState.DEFAULT, ArtState.DAMAGED, ArtState.DESTROYED];
const files = (): string[] =>
  STATES.flatMap((state) => {
    const art = resolveArt(RADIO_TOWER_TYPE, 1, state)!;
    expect(art.anims).toEqual([]);
    return [art.top.url, art.shadow!.url].map((url) => url.replace("/assets/buildings/radiotower/", ""));
  });

describe("the Radio Tower's two looks", () => {
  afterEach(() => setClassicLook(false));

  it("shows the painted tower with the Modern look, each state its own, on disk with its smaller copies", () => {
    setClassicLook(false);
    const modern = files();
    expect(modern).toEqual([
      "top.t1@2x.webp", "shadow.t1.jpg",
      "top.t1.damaged@2x.webp", "shadow.t1.damaged.jpg",
      "top.t1.destroyed@2x.webp", "shadow.t1.destroyed.jpg",
    ]);
    for (const file of modern.flatMap((f) => [f, f.replace("@2x", "@1.5x"), f.replace("@2x", "@1x")])) {
      expect(existsSync(`${PUBLIC}/assets/buildings/radiotower/${file}`), file).toBe(true);
    }
  });

  it("keeps Flash's pictures with the Classic look", () => {
    setClassicLook(true);
    expect(files()).toEqual([
      "top.1.png", "shadow.1.jpg",
      "top.1.damaged.png", "shadow.1.damaged.jpg",
      "top.1.destroyed.png", "shadow.1.destroyed.jpg",
    ]);
  });
});
