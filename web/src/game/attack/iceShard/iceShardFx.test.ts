import { describe, expect, it } from "vitest";
import {
  ICE_SHARD_LOOKS,
  LANCE_DIES_MS,
  LANCE_LANDS_MS,
  SHATTER_MS,
  VOLLEY_COUNT,
  VOLLEY_FLIGHT_MS,
  VOLLEY_STAGGER,
  type ShardLook,
  type ShardTake,
  coneCrop,
  shardLastsMs,
  shardPieces,
  shardTakeRequested,
} from "./iceShardFx";
import atlas from "./iceShardAtlas.json";

const LOOKS: ShardLook[] = ["modern", "classic"];
const TAKES: ShardTake[] = ["a", "b"];
const cellsOf = (take: ShardTake, look: ShardLook): Record<string, number[]> =>
  (atlas as unknown as Record<string, Record<string, { cells: Record<string, number[]> }>>)[take]![look]!.cells;
const head = { x: 100, y: 200 };
/** Level 6's reach to a flyer (165/175/185), straight right of his head. */
const far = { x: 285, y: 200 };
const at = (take: ShardTake, ageMs: number, level = 6, target = far, look: ShardLook = "modern", low = false) =>
  shardPieces({ take, look, level, head, target, ageMs, seed: 3, low });

describe("the ?shard= switch", () => {
  it("asks for take a or b, else today's shard", () => {
    expect(shardTakeRequested("?arena=1&shard=a")).toBe("a");
    expect(shardTakeRequested("?shard=B")).toBe("b");
    expect(shardTakeRequested("?shard=c")).toBeUndefined();
    expect(shardTakeRequested("?shard=")).toBeUndefined();
    expect(shardTakeRequested("")).toBeUndefined();
  });
});

describe("the flyer-shot looks", () => {
  it("land when the lance's front or the first stalactite reaches the flyer", () => {
    expect(ICE_SHARD_LOOKS.a.lands).toBe(Math.round(LANCE_LANDS_MS / 12.5));
    expect(ICE_SHARD_LOOKS.b.lands).toBe(Math.round(VOLLEY_FLIGHT_MS / 12.5));
    expect(ICE_SHARD_LOOKS.a.placeholder).toBe("frostball");
  });

  it("are gone by his next swing (about 712 ms at level 6)", () => {
    for (const take of TAKES) for (let level = 4; level <= 6; level += 1) expect(shardLastsMs(take, level)).toBeLessThanOrEqual(712);
  });
});

describe("the atlases", () => {
  it("hold each take's pieces for both looks", () => {
    for (const look of LOOKS) {
      const a = Object.keys(cellsOf("a", look));
      for (let i = 1; i <= 4; i += 1) for (const keep of [30, 45, 65, 100]) expect(a).toContain(`cone${i}@${keep}`);
      for (const piece of ["muzzle", "crescent", "puff-a", "puff-b", "splinters"]) expect(a).toContain(piece);
      const b = Object.keys(cellsOf("b", look));
      for (const piece of ["harpoon1", "harpoon2", "harpoon3", "muzzle1", "muzzle2", "muzzle3", "puff-a", "puff-b"]) expect(b).toContain(piece);
      for (const piece of ["shatter1", "shatter2", "shatter3", "shatter4", "chips"]) expect(b).toContain(piece);
    }
  });
});

describe("take a, the Permafrost Lance", () => {
  const cone = (pieces: ReturnType<typeof at>) => pieces.find((p) => p.cell.startsWith("cone"))!;

  it("is rooted at his head and reaches the flyer, straight, when it lands", () => {
    for (const look of LOOKS) {
      const c = cone(at("a", LANCE_LANDS_MS + 10, 6, far, look));
      expect(c.x).toBe(head.x);
      expect(c.y).toBe(head.y);
      expect(c.rotation).toBeCloseTo(0, 5);
      const w = cellsOf("a", look)[c.cell]![2]!;
      expect(w * c.scaleX).toBeGreaterThan(175);
      expect(w * c.scaleX).toBeLessThanOrEqual(185);
    }
  });

  it("grows out from his head before it lands", () => {
    const early = cone(at("a", 30));
    const w = cellsOf("a", "modern")[early.cell]![2]!;
    expect(w * early.scaleX).toBeLessThan(120);
  });

  it("is never squashed more than 1.6 along its length", () => {
    for (const target of [far, { x: 160, y: 170 }, { x: 125, y: 190 }]) {
      for (const t of [40, 120, 250]) {
        const c = cone(at("a", t, 6, target));
        const [, , w, h] = cellsOf("a", "modern")[c.cell]!;
        // drawn length over far width, against the painting's own
        const drawn = (w! * c.scaleX) / (h! * c.scaleY);
        expect(drawn / (w! / h!)).toBeLessThanOrEqual(1.6 * 1.05 + 1e-6);
      }
    }
    expect(coneCrop("modern", "cone1", 0.5, 1.6).cell).toBe("cone1@30");
  });

  it("is thicker at a higher level", () => {
    const thick = (level: number) => {
      const c = cone(at("a", 150, level));
      return cellsOf("a", "modern")[c.cell]![3]! * c.scaleY;
    };
    expect(thick(4)).toBeLessThan(thick(5));
    expect(thick(5)).toBeLessThan(thick(6));
  });

  it("clamps the crescent on the flyer only once it lands, and is gone at the end", () => {
    expect(at("a", 40).some((p) => p.cell === "crescent")).toBe(false);
    const crescent = at("a", LANCE_LANDS_MS + 30).find((p) => p.cell === "crescent")!;
    expect(crescent.x).toBeGreaterThan(far.x - 12);
    expect(at("a", LANCE_DIES_MS + 1)).toEqual([]);
  });

  it("draws fewer bits under Reduce effects", () => {
    expect(at("a", 330, 6, far, "modern", true).length).toBeLessThan(at("a", 330).length);
  });
});

describe("take b, the Glacier Volley", () => {
  const harpoons = (pieces: ReturnType<typeof at>) => pieces.filter((p) => p.cell.startsWith("harpoon"));

  it("throws 3, 4 and 5 stalactites at levels 4, 5 and 6", () => {
    for (let level = 4; level <= 6; level += 1) {
      const n = VOLLEY_COUNT[level]!;
      const last = (n - 1) * VOLLEY_STAGGER[level]!;
      const flying = Array.from({ length: n }, (_, i) => last + 5 - i * VOLLEY_STAGGER[level]!).filter((age) => age < VOLLEY_FLIGHT_MS);
      expect(harpoons(at("b", last + 5, level)).length).toBe(flying.length);
      // one shatter on the flyer at a time: the last stalactite's
      const shatters = at("b", last + VOLLEY_FLIGHT_MS + 5, level).filter((p) => p.cell.startsWith("shatter"));
      expect(shatters.length).toBe(1);
      expect(at("b", last + VOLLEY_FLIGHT_MS + 5, level).filter((p) => p.cell === "chips").length).toBe(
        Array.from({ length: n }, (_, j) => 5 + (n - 1 - j) * VOLLEY_STAGGER[level]!).filter((age) => age < SHATTER_MS - 2).length,
      );
    }
  });

  it("flies each one straight from his head to the flyer, its tip landing there", () => {
    const first = harpoons(at("b", 2))[0]!;
    expect(Math.hypot(first.x - head.x, first.y - head.y)).toBeLessThan(20);
    expect(first.x).toBeGreaterThan(head.x);
    const landing = harpoons(at("b", VOLLEY_FLIGHT_MS - 2))[0]!;
    expect(Math.hypot(landing.x - far.x, landing.y - far.y)).toBeLessThan(5);
    expect(Math.abs(landing.rotation)).toBeLessThan(0.1);
  });

  it("shatters on the flyer and is gone when the last shatter ends", () => {
    const n = VOLLEY_COUNT[6]!;
    expect(at("b", VOLLEY_FLIGHT_MS + 10).some((p) => p.cell === "shatter1")).toBe(true);
    expect(at("b", (n - 1) * VOLLEY_STAGGER[6]! + VOLLEY_FLIGHT_MS + SHATTER_MS + 21)).toEqual([]);
  });
});
