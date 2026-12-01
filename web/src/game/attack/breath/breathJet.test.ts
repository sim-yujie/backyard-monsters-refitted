import { describe, expect, it } from "vitest";
import {
  JET_DIES_MS,
  JET_LANDS_MS,
  MAX_SQUASH,
  SHORT_SPAN,
  type BreathLook,
  coneCrop,
  jetPieces,
  korathMouth,
} from "./breathJet";
import atlas from "./breathAtlas.json";
import { BREATH_JET_LOOK } from "../creepFx";
import { JET_LANDS_TICKS, JET_LASTS_TICKS } from "./breathJet";

const LOOKS: BreathLook[] = ["modern", "classic"];
const cellOf = (look: BreathLook, cell: string): number[] =>
  (atlas as unknown as Record<string, { cells: Record<string, number[]> }>)[look]!.cells[cell]!;
const isCone = (cell: string): boolean => cell.startsWith("cone");
const held = JET_LANDS_MS + 50;

describe("the flyer-shot look", () => {
  it("lands and lasts as the jet is drawn", () => {
    expect(BREATH_JET_LOOK.form).toBe("jet");
    expect(BREATH_JET_LOOK.lands).toBe(JET_LANDS_TICKS);
    expect(BREATH_JET_LOOK.lasts).toBe(JET_LASTS_TICKS);
  });
});

describe("the atlas", () => {
  it("holds the Cinder-Wedge's pieces for both looks, and nothing of the dropped torrent", () => {
    for (const look of LOOKS) {
      const cells = Object.keys((atlas as unknown as Record<string, { cells: Record<string, number[]> }>)[look]!.cells);
      for (const cone of ["cone4-a", "cone4-b", "cone6-a", "cone6-b"]) expect(cells).toContain(`${cone}@100`);
      for (const piece of ["mouth", "splash-a", "smoke-a", "smoke-b", "embers"]) expect(cells).toContain(piece);
      expect(cells.filter((cell) => cell.startsWith("billow") || cell === "splash-b" || cell.startsWith("cone-"))).toEqual([]);
    }
    expect(Object.keys(atlas).sort()).toEqual(["classic", "modern"]);
  });
});

describe("Korath's mouth", () => {
  it("is above his feet, and hidden only when he faces away", () => {
    for (const look of LOOKS) {
      for (let level = 4; level <= 6; level += 1) {
        for (let column = 0; column < 16; column += 1) {
          const m = korathMouth(level, look, column, 0);
          expect(m.y).toBeLessThan(-8);
          expect(Math.abs(m.x)).toBeLessThan(60);
        }
        expect(korathMouth(level, look, 9, 0).hidden).toBe(true); // straight up the screen: his back
        expect(korathMouth(level, look, 2, 0).hidden).toBe(false); // straight down: his face
      }
    }
  });

  it("follows the attack frame, and reads the rest pose off the attack cycle", () => {
    expect(korathMouth(6, "modern", 2, 4)).not.toEqual(korathMouth(6, "modern", 2, 0));
    expect(korathMouth(6, "classic", 3, -1)).toEqual(korathMouth(6, "classic", 3, 0));
    expect(korathMouth(6, "classic", 3, 12)).toEqual(korathMouth(6, "classic", 3, 0));
  });
});

describe("the jet's geometry", () => {
  const mouth = { x: 100, y: 200 };
  const towards = (span: number, angle: number) => ({ x: mouth.x + span * Math.cos(angle), y: mouth.y + span * Math.sin(angle) });

  for (const look of LOOKS) {
    for (const span of [30, 45, SHORT_SPAN, 90, 150, 260]) {
      for (const angle of [0, -Math.PI / 2, (-3 * Math.PI) / 4, 2.5]) {
        it(`${look}: roots at the mouth and ends on the flyer's near side at ${span} px, angle ${angle.toFixed(2)}`, () => {
          const target = towards(span, angle);
          for (let level = 4; level <= 6; level += 1) {
            const pieces = jetPieces({ look, level, mouth, target, ageMs: held });
            const cone = pieces.find((p) => isCone(p.cell) && p.blend === "normal")!;
            expect(cone).toBeDefined();
            // the root is the mouth
            expect(cone.x).toBeCloseTo(mouth.x, 6);
            expect(cone.y).toBeCloseTo(mouth.y, 6);
            expect(cone.rotation).toBeCloseTo(Math.atan2(target.y - mouth.y, target.x - mouth.x), 6);
            // its drawn length is the span, short of the flyer's middle by min(10, a fifth of it)
            const cell = cellOf(look, cone.cell);
            const length = cone.scaleX * cell[2]!;
            expect(length).toBeCloseTo(span - Math.min(10, span * 0.2), 3);
            // the burst sits on that near side, never past the flyer
            const splash = pieces.find((p) => p.cell.startsWith("splash") && p.blend === "normal")!;
            const back = Math.hypot(target.x - splash.x, target.y - splash.y);
            expect(back).toBeGreaterThan(0);
            expect(back).toBeLessThan(35);
          }
        });
      }
    }
  }

  it("never squashes a cone painting more than allowed, unless even its shortest crop is too long", () => {
    for (const look of LOOKS) {
      for (const span of [30, 45, 90, 150, 260]) {
        const pieces = jetPieces({ look, level: 6, mouth, target: towards(span, -1), ageMs: held });
        const cone = pieces.find((p) => isCone(p.cell))!;
        const squash = cone.scaleY / cone.scaleX;
        const shortest = cone.cell.endsWith("@30");
        if (!shortest) expect(squash).toBeLessThanOrEqual(MAX_SQUASH * 1.03);
      }
    }
    // the crop for a long jet is the whole painting
    expect(coneCrop("modern", "cone6-a", 10, MAX_SQUASH).cell).toBe("cone6-a@100");
  });

  /** The cone's drawn far-end width (world px) at `level`, `span` px and `ageMs` (the jet's full width when held). */
  const coneWidth = (look: BreathLook, level: number, span: number, ageMs = held): number => {
    // The jet ends min(10, a fifth) short of the flyer: aim that much further so the drawn span is `span`.
    const cone = jetPieces({ look, level, mouth, target: towards(span + Math.min(10, span / 4), -1), ageMs }).find((p) => isCone(p.cell))!;
    return cone.scaleY * cellOf(look, cone.cell)[3]!;
  };

  it("grows from level 4 to level 6", () => {
    for (const look of LOOKS) {
      const width = (level: number): number => coneWidth(look, level, 150);
      expect(width(5)).toBeGreaterThan(width(4) * 1.1);
      expect(width(6)).toBeGreaterThan(width(5) * 1.25);
      expect(width(6)).toBeCloseTo(62, 0);
    }
  });

  it("keeps level 4 a wedge at a long span (neon): wider with the span up to 40 px, and only a third thinner as it fades", () => {
    for (const look of LOOKS) {
      expect(coneWidth(look, 4, 40)).toBeCloseTo(32 * 0.7, 3);
      expect(coneWidth(look, 4, 100)).toBeCloseTo(32, 3);
      expect(coneWidth(look, 4, 130)).toBeCloseTo(130 * 0.28, 3);
      expect(coneWidth(look, 4, 160)).toBeCloseTo(40, 3);
      expect(coneWidth(look, 4, 260)).toBeCloseTo(40, 3);
      // it thins toward 65% of its width over the fade at level 4, 40% at levels 5 and 6 (380 ms: 0.896 of the way)
      expect(coneWidth(look, 4, 160, 380) / coneWidth(look, 4, 160)).toBeCloseTo(1 - 0.35 * 0.896, 3);
      expect(coneWidth(look, 6, 160, 380) / coneWidth(look, 6, 160)).toBeCloseTo(1 - 0.6 * 0.896, 3);
      // on the wedge's own straight-flaring painting, as levels 5 and 6
      const cell = jetPieces({ look, level: 4, mouth, target: towards(160, -1), ageMs: held }).find((p) => isCone(p.cell))!.cell;
      expect(cell.startsWith("cone6-")).toBe(true);
    }
  });

  it("reaches the flyer when it lands, is gone after it dies, and draws few pieces on low effects", () => {
    const target = towards(90, -1);
    const early = jetPieces({ look: "modern", level: 6, mouth, target, ageMs: 10 }).find((p) => isCone(p.cell))!;
    const landed = jetPieces({ look: "modern", level: 6, mouth, target, ageMs: JET_LANDS_MS }).find((p) => isCone(p.cell))!;
    const lengthOf = (p: typeof early) => p.scaleX * cellOf("modern", p.cell)[2]!;
    expect(lengthOf(early)).toBeLessThan(lengthOf(landed) / 3);
    expect(lengthOf(landed)).toBeCloseTo(80, 3);
    expect(jetPieces({ look: "modern", level: 6, mouth, target, ageMs: JET_DIES_MS + 1 })).toHaveLength(0);
    expect(jetPieces({ look: "modern", level: 6, mouth, target, ageMs: -1 })).toHaveLength(0);
    const full = jetPieces({ look: "modern", level: 6, mouth, target, ageMs: 200 });
    const low = jetPieces({ look: "modern", level: 6, mouth, target, ageMs: 200, low: true });
    expect(full.length).toBeLessThanOrEqual(14);
    expect(low.length).toBeLessThanOrEqual(4);
  });

  it("adds no light in the Classic look", () => {
    for (const ageMs of [60, 130, 250]) {
      const pieces = jetPieces({ look: "classic", level: 6, mouth, target: towards(90, -1), ageMs });
      expect(pieces.every((p) => p.blend === "normal")).toBe(true);
    }
  });

  it("draws the root behind him when his mouth is hidden, the burst in front", () => {
    const pieces = jetPieces({ look: "modern", level: 6, mouth, target: towards(90, -Math.PI / 2), ageMs: held, hidden: true });
    expect(pieces.filter((p) => isCone(p.cell) || p.cell === "mouth").every((p) => p.under)).toBe(true);
    expect(pieces.filter((p) => p.cell.startsWith("splash")).every((p) => !p.under)).toBe(true);
  });
});
