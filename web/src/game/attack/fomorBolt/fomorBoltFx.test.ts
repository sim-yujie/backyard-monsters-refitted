import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { PROJECTILE_TICKS } from "../creepFx";
import {
  BOLT_DESIGNS,
  BOLT_PALETTES,
  DESIGNS,
  IMPACT_TICKS,
  LAUNCH_FRAMES,
  LAUNCH_TICKS,
  type BoltLook,
  boltLasts,
  boltPieces,
  fomorBoltDesignFrom,
  paintedFomorBoltFrom,
  sheetUrl,
} from "./fomorBoltFx";

const from = { x: 100, y: 100 };
const to = { x: 220, y: 100 };
const at = (age: number, look: BoltLook = "modern", low = false) => boltPieces({ look, from, to, age, low });
const parts = (age: number, look: BoltLook = "modern") => [...new Set(at(age, look).map((p) => p.part))];

/** Fomor spits every ~9 ticks at every level (112 ms, measured at L1 and L6). */
const SWING_GAP_TICKS = 9;

describe("Fomor's painted bolt", () => {
  it("flashes at his mouth only before his next spit", () => {
    expect(LAUNCH_FRAMES.length).toBeGreaterThanOrEqual(3);
    expect(LAUNCH_FRAMES.length).toBeLessThanOrEqual(4);
    expect(LAUNCH_TICKS).toBeLessThan(SWING_GAP_TICKS);
    expect(parts(0)).toEqual(["launch", "bolt"]);
    expect(parts(LAUNCH_TICKS - 0.01)).toContain("launch");
    expect(parts(LAUNCH_TICKS)).toEqual(["bolt"]);
  });

  it("flies for the shot's flight, then bursts where it lands, and is gone", () => {
    expect(parts(PROJECTILE_TICKS - 0.01)).toEqual(["bolt"]);
    expect(parts(PROJECTILE_TICKS)).toEqual(["impact"]);
    const impact = at(PROJECTILE_TICKS).find((p) => p.part === "impact")!;
    expect(impact.x).toBe(to.x);
    expect(impact.y).toBe(to.y);
    expect(impact.rotation).toBe(0);
    expect(IMPACT_TICKS).toBe(16);
    expect(boltLasts()).toBe(PROJECTILE_TICKS + IMPACT_TICKS);
    expect(at(boltLasts())).toEqual([]);
    expect(at(-1)).toEqual([]);
  });

  it("points the bolt along its arc", () => {
    const rising = at(2).find((p) => p.part === "bolt" && p.layer === "core")!;
    const falling = at(14).find((p) => p.part === "bolt" && p.layer === "core")!;
    expect(rising.rotation).toBeLessThan(0);
    expect(falling.rotation).toBeGreaterThan(0);
  });

  it("lays ink under the stroke, and a glow in Modern only (not on low effects)", () => {
    const layers = (pieces: ReturnType<typeof at>) => pieces.filter((p) => p.part === "bolt").map((p) => p.layer);
    expect(layers(at(10, "modern"))).toEqual(["ink", "core", "glow"]);
    expect(layers(at(10, "modern", true))).toEqual(["ink", "core"]);
    expect(layers(at(10, "classic"))).toEqual(["ink", "core"]);
    const [ink, core] = at(10, "classic");
    expect(ink!.scaleX).toBeGreaterThan(core!.scaleX);
    expect(ink!.scaleY).toBeGreaterThan(core!.scaleY);
    expect(core!.tint).not.toBe(ink!.tint);
    expect(BOLT_PALETTES.classic.main).toBeUndefined();
  });

  it("keeps Classic's launch flash off his face (neon, in-game round 1)", () => {
    const launch = (look: BoltLook) => at(0, look).find((p) => p.part === "launch" && p.layer === "core")!;
    expect(launch("classic").x - from.x).toBeGreaterThan(launch("modern").x - from.x);
    expect(at(0, "classic").find((p) => p.part === "launch" && p.layer === "ink")!.alpha).toBeLessThan(1);
  });

  it("draws the bolt 28 world px long at every zoom's scale 1", () => {
    const core = at(8).find((p) => p.part === "bolt" && p.layer === "core")!;
    expect(core.scaleX * 176).toBeCloseTo(28, 5);
  });

  it("is on unless the address asks for the old orb", () => {
    expect(paintedFomorBoltFrom("")).toBe(true);
    expect(paintedFomorBoltFrom("?fomorbolt=old")).toBe(false);
    expect(paintedFomorBoltFrom("?fomorbolt=new")).toBe(true);
  });

  it("has its sheet on disk", () => {
    expect(existsSync(resolve(__dirname, "../../../../../server/public/assets/fx/fomorbolt.webp"))).toBe(true);
  });
});

describe("Fomor's round-2 bolts (lance, void, shard, maw)", () => {
  const designs = BOLT_DESIGNS.filter((d) => d !== "streak");
  const looks: BoltLook[] = ["modern", "classic"];
  const pieceAt = (design: (typeof designs)[number], look: BoltLook, age: number, a = from, b = to, low = false) =>
    boltPieces({ look, from: a, to: b, age, low, design });

  it("is picked by the address; old is today's orb and anything else round 1", () => {
    expect(fomorBoltDesignFrom("?fomorbolt=old")).toBeNull();
    for (const d of designs) expect(fomorBoltDesignFrom(`?fomorbolt=${d.toUpperCase()}`)).toBe(d);
    expect(fomorBoltDesignFrom("")).toBe("streak");
    expect(fomorBoltDesignFrom("?fomorbolt=new")).toBe("streak");
  });

  it("draws nothing behind his mouth, whichever way he spits", () => {
    const FIT = 176;
    for (const d of designs) {
      for (const look of looks) {
        for (const angle of [0, 0.7, 1.6, 2.5, 3.14, -2.2, -1.2]) {
          const b = { x: from.x + Math.cos(angle) * 110, y: from.y + Math.sin(angle) * 110 };
          const ux = Math.cos(angle), uy = Math.sin(angle);
          for (let age = 0; age < PROJECTILE_TICKS; age += 0.5) {
            for (const p of pieceAt(d, look, age, from, b)) {
              if (p.part === "impact") continue;
              // The piece's back end: the launch's root, the bolt's tail (both laid along +x in the cell).
              const half = (Math.abs(p.scaleX) * FIT) / 2;
              const backX = p.x - Math.cos(p.rotation) * half;
              const backY = p.y - Math.sin(p.rotation) * half;
              const behind = (backX - from.x) * ux + (backY - from.y) * uy;
              expect(behind, `${d} ${look} ${p.part} ${p.layer} angle ${angle} age ${age}`).toBeGreaterThan(-4);
            }
          }
        }
      }
    }
  });

  it("is well over round 1's size, a launch in front of his mouth, and an impact where it lands", () => {
    // Round 1's streak was ~28 px; neon r2 trimmed the lance and void (quick spits must not chain), not below 40.
    for (const d of designs) {
      expect(DESIGNS[d].drawn.bolt).toBeGreaterThanOrEqual(40);
      expect(DESIGNS[d].drawn.impact).toBeGreaterThanOrEqual(50);
      expect(DESIGNS[d].launchFrames.length * 2).toBeLessThan(SWING_GAP_TICKS);
      for (const look of looks) {
        const launch = pieceAt(d, look, 0).find((p) => p.part === "launch" && p.layer === "core")!;
        expect(launch.x).toBeGreaterThan(from.x + DESIGNS[d].drawn.launch / 2);
        const impact = pieceAt(d, look, PROJECTILE_TICKS).find((p) => p.layer === "core")!;
        expect([impact.part, impact.x, impact.y]).toEqual(["impact", to.x, to.y]);
        expect(pieceAt(d, look, PROJECTILE_TICKS + IMPACT_TICKS)).toEqual([]);
      }
    }
  });

  it("lands its nose on the target and keeps the painting the right way up when it flies left", () => {
    for (const d of designs) {
      const late = pieceAt(d, "modern", PROJECTILE_TICKS - 0.01).find((p) => p.part === "bolt" && p.layer === "core")!;
      const nose = late.x + Math.cos(late.rotation) * ((late.scaleX * 176) / 2);
      expect(nose).toBeCloseTo(to.x, 0);
      const left = { x: from.x - 110, y: from.y };
      const flying = pieceAt(d, "modern", 8, from, left).find((p) => p.part === "bolt" && p.layer === "core")!;
      expect(flying.scaleY).toBeLessThan(0);
      const right = pieceAt(d, "modern", 8).find((p) => p.part === "bolt" && p.layer === "core")!;
      expect(right.scaleY).toBeGreaterThan(0);
    }
  });

  it("paints each look untinted over a dark copy, with added light in Modern only (not on low effects)", () => {
    for (const d of designs) {
      const layers = (look: BoltLook, low = false) =>
        pieceAt(d, look, 8, from, to, low).filter((p) => p.part === "bolt").map((p) => p.layer);
      expect(layers("modern")).toEqual(["ink", "core", "glow"]);
      expect(layers("modern", true)).toEqual(["ink", "core"]);
      expect(layers("classic")).toEqual(["ink", "core"]);
      const core = pieceAt(d, "classic", 8).find((p) => p.layer === "core")!;
      expect(core.tint).toBe(0xffffff);
    }
  });

  it("has a sheet per look on disk", () => {
    for (const d of designs) {
      for (const look of looks) {
        expect(existsSync(resolve(__dirname, `../../../../../server/public${sheetUrl(d, look)}`)), `${d} ${look}`).toBe(true);
      }
    }
  });
});
