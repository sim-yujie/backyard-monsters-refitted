import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { PROJECTILE_TICKS } from "../creepFx";
import {
  BOLT_PALETTES,
  BOLT_SHEET,
  IMPACT_TICKS,
  LAUNCH_FRAMES,
  LAUNCH_TICKS,
  type BoltLook,
  boltLasts,
  boltPieces,
  paintedFomorBoltFrom,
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
    expect(existsSync(resolve(__dirname, "../../../../../server/public", `.${BOLT_SHEET}`))).toBe(true);
  });
});
