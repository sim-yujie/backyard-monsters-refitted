import { describe, expect, it } from "vitest";
import { CellType } from "@/api/types";
import type { PracticeCell, YardArmy } from "@/api/dominionTypes";
import { LandFeature } from "@/game/combat/rules/landFeatures";
import { dominionCellId, dominionMapPayload } from "./WorldMap";

const yard: PracticeCell = {
  id: 32, x: 0, y: 1, kind: "main", name: "Amber Wren", mine: false, inRange: true, damage: 15,
  shieldUntil: 2500, repairAt: 0, captureCost: 0, canCapture: false, kit: 0, battleEndsAt: 2400,
};

describe("Dominion MR2 map adapter", () => {
  it("uses canonical cells at horizontal and vertical seams", () => {
    expect(dominionCellId({ col: 416, row: 385 }, 32)).toBe(yard.id);
    expect(dominionCellId({ col: -1, row: -1 }, 32)).toBe(1023);
    expect(dominionCellId({ col: 32, row: 32 }, 32)).toBe(0);
  });

  it("uses the alias and event building data without permanent account information", () => {
    const payload = dominionMapPayload(yard, 2300, 1200, 500, 3);
    expect(payload).toMatchObject({
      uid: -4, b: CellType.HOME_CELL, n: "Amber Wren", mine: 0, bid: "dominion-32", pic_square: null,
      th: 10, pe: 1400, atk: 1300,
    });
    expect(payload).not.toHaveProperty("f");
    expect(payload).not.toHaveProperty("photo");
  });

  it("uses the server's native level and tribe on a regular camp", () => {
    const packet = dominionMapPayload({ ...yard, kind: "wild", name: "Kozu", level: 42 }, 2300, 1200, 0, 0);
    expect(packet).toMatchObject({ b: CellType.WILD_MONSTER, n: "Kozu", l: 42 });
  });

  it("passes native resource nodes and river edges to the Map Room 2 renderer", () => {
    const site = { ...yard, height: 121, lf: LandFeature.GOO_NODE, rv: 9, terrain: "forest" as const };
    expect(dominionMapPayload(site, 2300, 1200, 500, 3)).toMatchObject({
      i: 121, lf: LandFeature.GOO_NODE, rv: 9,
    });
    const open = dominionMapPayload({ ...site, lf: LandFeature.OPEN, rv: 0 }, 2300, 1200, 500, 3);
    expect(open).not.toHaveProperty("lf");
    expect(open).not.toHaveProperty("rv");
  });

  it("keeps the stock tribe art key for the training camp", () => {
    const packet = dominionMapPayload({
      ...yard, kind: "wild", name: "Legionnaire · Training camp", terrain: "forest",
    }, 2300, 1200, 500, 2);
    expect(packet).toMatchObject({ b: CellType.WILD_MONSTER, n: "Legionnaire", lf: 1, uid: 0, l: 25 });
  });

  it("gives the yard window the player's own army, and never a rival's", () => {
    const army = { housed: { C1: 5 }, capacity: 540 } as unknown as YardArmy;
    const own = dominionMapPayload({ ...yard, mine: true, kind: "outpost" }, 2300, 1200, 500, 3, { army, stock: undefined });
    expect(own).toMatchObject({ m: { housed: { C1: 5 }, space: 540 } });
    expect(dominionMapPayload(yard, 2300, 1200, 500, 3)).not.toHaveProperty("m");
  });
});
