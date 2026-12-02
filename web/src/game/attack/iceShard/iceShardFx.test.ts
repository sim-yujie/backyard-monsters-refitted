import { describe, expect, it } from "vitest";
import { KRAMPUS_SHARD_HIT_TICKS } from "@/game/combat/rules/champions";
import {
  SHATTER_MS,
  VOLLEY_COUNT,
  VOLLEY_FLIGHT_MS,
  VOLLEY_STAGGER,
  type ShardLook,
  type ShardPiece,
  iceShardLook,
  shardLastsMs,
  shardPieces,
  volleyHoldMs,
} from "./iceShardFx";
import atlas from "./iceShardAtlas.json";

const LOOKS: ShardLook[] = ["modern", "classic"];
const cellsOf = (look: ShardLook): Record<string, number[]> =>
  (atlas as unknown as Record<string, { cells: Record<string, number[]> }>)[look]!.cells;
const head = { x: 100, y: 200 };
/** Level 6's reach to a flyer (165/175/185), straight right of his head. */
const far = { x: 285, y: 200 };
/** The volley `ageMs` after its first stalactite leaves his head (after the hold, `volleyHoldMs`). */
const at = (ageMs: number, level = 6, target = far, look: ShardLook = "modern", low = false, seed = 3) =>
  shardPieces({ look, level, head, target, ageMs: ageMs + volleyHoldMs(level), seed, low });

describe("the flyer-shot look", () => {
  it("lands when the engine's hit does, 40 ticks (0.5 s) after the shot, at every level", () => {
    expect(KRAMPUS_SHARD_HIT_TICKS).toBe(40);
    for (let level = 4; level <= 6; level += 1) {
      expect(iceShardLook(level).lands).toBe(KRAMPUS_SHARD_HIT_TICKS);
      expect(iceShardLook(level).placeholder).toBe("frostball");
    }
    // level 4's three fly slower (neon, round 3)
    expect(VOLLEY_FLIGHT_MS[4]!).toBeGreaterThan(VOLLEY_FLIGHT_MS[6]!);
  });

  it("waits on his head so the first stalactite lands with the hit, and is gone by his next shard (114 ticks)", () => {
    for (let level = 4; level <= 6; level += 1) {
      expect(volleyHoldMs(level) + VOLLEY_FLIGHT_MS[level]!).toBe(KRAMPUS_SHARD_HIT_TICKS * 12.5);
      expect(shardLastsMs(level)).toBeLessThan(114 * 12.5);
      // charging on his head through the hold, nothing flying yet
      const held = shardPieces({ look: "modern", level, head, target: far, ageMs: volleyHoldMs(level) - 5, seed: 1 });
      expect(held.map((p) => p.cell.replace(/\d$/, ""))).toEqual(["muzzle"]);
    }
  });
});

describe("the atlas", () => {
  it("holds the volley's pieces for both looks, and nothing else", () => {
    expect(Object.keys(atlas).sort()).toEqual(["classic", "modern"]);
    for (const look of LOOKS) {
      expect(Object.keys(cellsOf(look)).sort()).toEqual(
        ["chips", "harpoon1", "harpoon2", "harpoon3", "muzzle1", "muzzle2", "muzzle3", "puff-a", "puff-b", "shatter1", "shatter2", "shatter3", "shatter4"],
      );
    }
  });
});

describe("take b, the Glacier Volley", () => {
  const harpoons = (pieces: ReturnType<typeof at>) => pieces.filter((p) => p.cell.startsWith("harpoon"));

  it("throws 3, 4 and 5 stalactites at levels 4, 5 and 6", () => {
    for (let level = 4; level <= 6; level += 1) {
      const n = VOLLEY_COUNT[level]!;
      const last = (n - 1) * VOLLEY_STAGGER[level]!;
      const flying = Array.from({ length: n }, (_, i) => last + 5 - i * VOLLEY_STAGGER[level]!).filter((age) => age < VOLLEY_FLIGHT_MS[level]!);
      expect(harpoons(at(last + 5, level)).length).toBe(flying.length);
      // one shatter on the flyer at a time: the last stalactite's
      const shatters = at(last + VOLLEY_FLIGHT_MS[level]! + 5, level).filter((p) => p.cell.startsWith("shatter"));
      expect(shatters.length).toBe(1);
      expect(at(last + VOLLEY_FLIGHT_MS[level]! + 5, level).filter((p) => p.cell === "chips").length).toBe(
        Array.from({ length: n }, (_, j) => 5 + (n - 1 - j) * VOLLEY_STAGGER[level]!).filter((age) => age < SHATTER_MS - 2).length,
      );
    }
  });

  it("flies each one straight from his head to the flyer, its tip landing there", () => {
    const first = harpoons(at(2))[0]!;
    expect(Math.hypot(first.x - head.x, first.y - head.y)).toBeLessThan(20);
    expect(first.x).toBeGreaterThan(head.x);
    const landing = harpoons(at(VOLLEY_FLIGHT_MS[6]! - 2))[0]!;
    expect(Math.hypot(landing.x - far.x, landing.y - far.y)).toBeLessThan(5);
    expect(Math.abs(landing.rotation)).toBeLessThan(0.1);
  });

  it("shatters on the flyer and is gone when the last shatter ends", () => {
    const n = VOLLEY_COUNT[6]!;
    expect(at(VOLLEY_FLIGHT_MS[6]! + 10).some((p) => p.cell === "shatter1")).toBe(true);
    expect(at((n - 1) * VOLLEY_STAGGER[6]! + VOLLEY_FLIGHT_MS[6]! + SHATTER_MS + 21)).toEqual([]);
  });

  it("never touches nose to tail, even at a caged Krampus's short reach (neon, round 3)", () => {
    // along the line from his head: a stalactite's tail is its tip less its drawn length (its pivot is the tip)
    const along = (p: ShardPiece, ux: number, uy: number) => (p.x - head.x) * ux + (p.y - head.y) * uy;
    const tail = (p: ShardPiece, ux: number, uy: number) =>
      along(p, ux, uy) - p.pivotX * Math.abs(p.scaleX) * (Math.cos(p.rotation) * ux + Math.sin(p.rotation) * uy);
    for (const look of LOOKS) {
      for (let level = 4; level <= 6; level += 1) {
        for (const span of [60, 100, 121, 135, 149, 185, 260]) {
          for (const turn of [0, -2.2]) {
            const ux = Math.cos(turn);
            const uy = Math.sin(turn);
            const target = { x: head.x + ux * span, y: head.y + uy * span };
            for (let t = 0; t < shardLastsMs(level); t += 4) {
              const flying = harpoons(at(t, level, target, look));
              for (let j = 0; j + 1 < flying.length; j += 1) {
                expect(tail(flying[j]!, ux, uy) - along(flying[j + 1]!, ux, uy)).toBeGreaterThan(2);
              }
            }
          }
        }
      }
    }
  });

  it("puts each stalactite on the other side of the line from the one before, the first dead on", () => {
    for (const seed of [3, 4]) {
      const sides = Array.from({ length: VOLLEY_COUNT[6]! }, (_, i) => {
        // the oldest one in the air is the i-th, about to land
        const landing = harpoons(at(i * VOLLEY_STAGGER[6]! + VOLLEY_FLIGHT_MS[6]! - 1, 6, far, "modern", false, seed))[0]!;
        return Math.round(landing.y - far.y);
      });
      expect(Math.abs(sides[0]!)).toBeLessThan(2);
      for (let i = 2; i < sides.length; i += 1) expect(Math.sign(sides[i]!)).toBe(-Math.sign(sides[i - 1]!));
      expect(Math.abs(sides[1]!)).toBeGreaterThan(15);
    }
  });
});
