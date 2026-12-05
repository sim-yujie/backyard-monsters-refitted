import { describe, expect, it } from "vitest";
import { BREATH3D_TAKES, breath3dPickFrom, type Breath3dTakeId } from "./breath3dPicker";
import {
  BREATH3D_C_BEAT_TICKS,
  BREATH3D_C_HIT_TICKS,
  BREATH3D_C_PACE,
  BREATH3D_CUT_MS,
  BREATH3D_LASTS_MS,
  BREATH3D_PACE,
  breath3dPieces,
  breath3dSheetUrl,
} from "./breath3d";
import { breathFrame, holdsBreathPose } from "./breathPose";
import { JET_LANDS_MS, jetPieces } from "./breathJet";
import atlasA from "./breath3d_a_atlas.json";
import atlasB from "./breath3d_b_atlas.json";
import atlasC from "./breath3d_c_atlas.json";
import atlasD from "./breath3d_d_atlas.json";

const ATLAS_CELLS: Record<Breath3dTakeId, Record<string, number[]>> = {
  a: atlasA.cells as Record<string, number[]>,
  b: atlasB.cells as Record<string, number[]>,
  c: atlasC.cells as Record<string, number[]>,
  d: atlasD.cells as Record<string, number[]>,
};

describe("breath3d picker (owner, 5 Dec 2026: Take C replaces the jet in Modern)", () => {
  it("defaults to Take C without the query parameter", () => {
    expect(breath3dPickFrom("", true)).toBe("c");
    expect(breath3dPickFrom("?arena=1", true)).toBe("c");
  });

  it("parses valid picks in dev (case-insensitive) and falls back to Take C for unknown values", () => {
    expect(breath3dPickFrom("?breath3d=today", true)).toBe("today");
    expect(breath3dPickFrom("?breath3d=a", true)).toBe("a");
    expect(breath3dPickFrom("?breath3d=B", true)).toBe("b");
    expect(breath3dPickFrom("?breath3d=c&arena=1", true)).toBe("c");
    expect(breath3dPickFrom("?breath3d=d", true)).toBe("d");
    expect(breath3dPickFrom("?breath3d=e", true)).toBe("c");
    expect(breath3dPickFrom("?breath3d=invalid", true)).toBe("c");
    expect(breath3dPickFrom("?breath3d=", true)).toBe("c");
  });

  it("always resolves to Take C in production builds regardless of the query string", () => {
    for (const q of ["", "?breath3d=a", "?breath3d=b", "?breath3d=c", "?breath3d=d", "?breath3d=today"]) {
      expect(breath3dPickFrom(q, false)).toBe("c");
    }
  });

  it("leaves the Cinder-Wedge jet's look unchanged (Classic, and ?breath3d=today)", () => {
    expect(breath3dPickFrom("?breath3d=today", true)).toBe("today");
    const pieces = jetPieces({
      look: "modern",
      level: 6,
      mouth: { x: 100, y: 200 },
      target: { x: 240, y: 120 },
      ageMs: JET_LANDS_MS + 40,
    });
    expect(pieces.some((p) => p.cell.startsWith("cone6-"))).toBe(true);
  });
});

describe("breath3d atlases and piece choreography", () => {
  const mouth = { x: 100, y: 260 };
  const target = { x: 250, y: 165 };
  const targetGround = { x: 250, y: 240 };

  it("builds quality-aware sheet URLs for every take", () => {
    for (const take of BREATH3D_TAKES) {
      expect(breath3dSheetUrl(take, "high")).toContain(`/assets/fx/korath-breath3d/${take}.modern.webp`);
      expect(breath3dSheetUrl(take, "medium")).toContain(`/assets/fx/korath-breath3d/${take}.modern@0.5x.webp`);
      expect(breath3dSheetUrl(take, "low")).toContain(`/assets/fx/korath-breath3d/${take}.modern@0.25x.webp`);
    }
  });

  for (const take of BREATH3D_TAKES) {
    const hitMs = Math.round(JET_LANDS_MS * BREATH3D_PACE[take]);
    it(`take ${take}: draws valid atlas cells across levels 4-6, lands at ${hitMs} ms, and clears by ${BREATH3D_LASTS_MS[take]} ms`, () => {
      const cells = ATLAS_CELLS[take];
      for (const level of [4, 5, 6]) {
        const atHit = breath3dPieces(take, { level, mouth, target, targetGround, ageMs: hitMs });
        expect(atHit.length).toBeGreaterThan(0);
        for (const p of atHit) {
          expect(cells[p.cell]).toBeDefined();
          expect(p.alpha).toBeGreaterThan(0);
          expect(p.alpha).toBeLessThanOrEqual(1);
        }
        expect(breath3dPieces(take, { level, mouth, target, targetGround, ageMs: -1 })).toHaveLength(0);
        expect(breath3dPieces(take, { level, mouth, target, targetGround, ageMs: BREATH3D_LASTS_MS[take] + 1 })).toHaveLength(0);
        if (take === "c") {
          expect(BREATH3D_LASTS_MS.c).toBe(Math.round(580 * BREATH3D_C_PACE));
          expect(BREATH3D_C_HIT_TICKS * 12.5).toBe(275);
        } else {
          expect(BREATH3D_LASTS_MS[take]).toBeLessThan(700);
        }
      }
    });

    it(`take ${take}: respects hidden mouth, low-effects reduction, and cutMs early fade`, () => {
      const hiddenPieces = breath3dPieces(take, { level: 6, mouth, target, targetGround, ageMs: 30, hidden: true });
      expect(hiddenPieces.some((p) => p.layer === "underCaster")).toBe(true);

      const full = breath3dPieces(take, { level: 6, mouth, target, targetGround, ageMs: hitMs + 40, low: false });
      const low = breath3dPieces(take, { level: 6, mouth, target, targetGround, ageMs: hitMs + 40, low: true });
      expect(low.length).toBeLessThan(full.length);

      expect(
        breath3dPieces(take, { level: 6, mouth, target, targetGround, ageMs: 250 + BREATH3D_CUT_MS + 5, cutMs: 250 }),
      ).toHaveLength(0);
    });
  }

  it("take d places sizzling lava puddles on the ground layer after drips fall", () => {
    const late = breath3dPieces("d", { level: 6, mouth, target, targetGround, ageMs: 390 });
    expect(late.some((p) => p.layer === "ground" && p.cell.startsWith("puddle_"))).toBe(true);
  });

  it("take c plays at ~275 ms hit / ~1.33 s bloom-and-smoke and wraps billows around the flyer", () => {
    const hit = breath3dPieces("c", { level: 6, mouth, target, targetGround, ageMs: 360 });
    expect(hit.some((p) => p.layer === "behindFlyer")).toBe(true);
    expect(hit.some((p) => p.layer === "frontFlyer")).toBe(true);

    // Still visibly cooling & dissipating volcanic ash at 1.15 s, gone after ~1.33 s
    const lateSmoke = breath3dPieces("c", { level: 6, mouth, target, targetGround, ageMs: 1150 });
    expect(lateSmoke.some((p) => p.cell.startsWith("billow_"))).toBe(true);
    expect(breath3dPieces("c", { level: 6, mouth, target, targetGround, ageMs: 1340 })).toHaveLength(0);

    // Optional longer pose hold keeps Korath braced while Take C's throat flare pours out
    expect(breathFrame("modern", 50, BREATH3D_C_BEAT_TICKS)).toBe(6);
    expect(breathFrame("modern", BREATH3D_C_BEAT_TICKS, BREATH3D_C_BEAT_TICKS)).toBe(7);
    expect(holdsBreathPose({ monsterId: "G4", state: "attacking", quaking: false, targetCreep: -1 }, null, 50, BREATH3D_C_BEAT_TICKS)).toBe(true);
  });
});
