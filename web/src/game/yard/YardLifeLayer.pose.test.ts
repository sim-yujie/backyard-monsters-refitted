import { afterEach, describe, expect, it } from "vitest";
import { frameRow, spriteFor } from "@/game/attack/monsterSprites";
import { setClassicLook } from "@/game/classicLook";
import { walkerPose } from "./YardLifeLayer";
import type { Walker } from "./yardLifeModel";

const walker = (monsterId: string, champion: boolean, moving: boolean, age: number): Walker => ({
  key: `w:${monsterId}`,
  monsterId,
  sheetLevel: 1,
  champion,
  area: { x: 0, y: 0, width: 100, height: 100 },
  x: 0,
  y: 0,
  targetX: 0,
  targetY: 0,
  moving,
  heading: 0,
  age,
  speed: 1,
  odds: 100,
  trip: null,
  leaving: false,
});

/** Champion families and the levels whose sheets they draw in the cage. */
const CHAMPIONS: readonly (readonly [string, readonly number[]])[] = [
  ["G1", [1, 2, 3, 4, 5, 6]],
  ["G2", [1, 2, 3, 4, 5, 6]],
  ["G3", [1, 2, 3, 4, 5, 6]],
  ["G4", [1, 2, 3, 4, 5, 6]],
  ["G5", [1, 3, 5]],
  ["G6", [1, 2, 3, 4, 5, 6]],
];

describe("walkerPose: a caged champion standing holds one pose", () => {
  afterEach(() => setClassicLook(false));

  for (const classic of [false, true]) {
    it(`every champion's standing row is the same on every tick (${classic ? "Classic" : "Modern"})`, () => {
      setClassicLook(classic);
      for (const [id, levels] of CHAMPIONS) {
        for (const level of levels) {
          const sheet = spriteFor(id, level);
          if (!sheet) continue;
          const rows = new Set<number>();
          for (let age = 0; age < 200; age += 3) {
            const pose = walkerPose(walker(id, true, false, age), false, false);
            expect(pose.animation).toBe("idle");
            rows.add(frameRow(sheet, pose.animation, pose.tick));
          }
          expect([...rows], `${id} level ${level}`).toHaveLength(1);
        }
      }
    });
  }

  it("Krallen still runs her cycle while she walks", () => {
    const sheet = spriteFor("G5", 1)!;
    const rows = new Set<number>();
    for (let age = 0; age < 200; age += 3) {
      const pose = walkerPose(walker("G5", true, true, age), false, false);
      expect(pose.animation).toBe("walk");
      rows.add(frameRow(sheet, pose.animation, pose.tick));
    }
    expect(rows.size).toBeGreaterThan(1);
  });

  it("a hovering champion keeps its clock (wing beat and bob)", () => {
    expect(walkerPose(walker("G3", true, false, 57), true, false)).toEqual({ animation: "walk", tick: 57 });
  });

  it("pen monsters keep their own idle clock", () => {
    expect(walkerPose(walker("C1", false, false, 57), false, false)).toEqual({ animation: "idle", tick: 57 });
  });

  it("reduced motion stops every clock", () => {
    expect(walkerPose(walker("G5", true, true, 57), false, true)).toEqual({ animation: "walk", tick: 0 });
    expect(walkerPose(walker("C1", false, false, 57), false, true)).toEqual({ animation: "idle", tick: 0 });
  });

  it("battle's idle is untouched: Krallen's sheet idle still cycles on its own clock", () => {
    const sheet = spriteFor("G5", 1)!;
    const rows = new Set([0, 8, 16, 24].map((tick) => frameRow(sheet, "idle", tick)));
    expect(rows.size).toBeGreaterThan(1);
  });
});
