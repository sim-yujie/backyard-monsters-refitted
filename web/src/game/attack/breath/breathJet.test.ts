import { describe, expect, it } from "vitest";
import {
  JET_DIES_MS,
  JET_LANDS_MS,
  MAX_SQUASH,
  SHORT_SPAN,
  breathTake,
  type BreathLook,
  type BreathTake,
  coneCrop,
  jetPieces,
  korathMouth,
} from "./breathJet";
import atlas from "./breathAtlas.json";
import { BREATH_JET_LOOK } from "../creepFx";
import { JET_LANDS_TICKS, JET_LASTS_TICKS } from "./breathJet";

const TAKES: BreathTake[] = ["a", "b"];
const LOOKS: BreathLook[] = ["modern", "classic"];
const cellOf = (take: BreathTake, look: BreathLook, cell: string): number[] =>
  (atlas as unknown as Record<string, Record<string, { cells: Record<string, number[]> }>>)[take]![look]!.cells[cell]!;
const isCone = (cell: string): boolean => cell.startsWith("cone");
const held = JET_LANDS_MS + 50;

describe("the flyer-shot look", () => {
  it("lands and lasts as the jet is drawn", () => {
    expect(BREATH_JET_LOOK.form).toBe("jet");
    expect(BREATH_JET_LOOK.lands).toBe(JET_LANDS_TICKS);
    expect(BREATH_JET_LOOK.lasts).toBe(JET_LASTS_TICKS);
  });
});

describe("the address switch", () => {
  it("reads ?breath=a and ?breath=b, nothing else", () => {
    expect(breathTake("?breath=a")).toBe("a");
    expect(breathTake("?arena=1&breath=b")).toBe("b");
    expect(breathTake("?breath=c")).toBeNull();
    expect(breathTake("")).toBeNull();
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

  for (const take of TAKES) {
    for (const look of LOOKS) {
      for (const span of [30, 45, SHORT_SPAN, 90, 150, 260]) {
        for (const angle of [0, -Math.PI / 2, (-3 * Math.PI) / 4, 2.5]) {
          it(`${take} ${look}: roots at the mouth and ends on the flyer's near side at ${span} px, angle ${angle.toFixed(2)}`, () => {
            const target = towards(span, angle);
            for (let level = 4; level <= 6; level += 1) {
              const pieces = jetPieces({ take, look, level, mouth, target, ageMs: held });
              const cone = pieces.find((p) => isCone(p.cell) && p.blend === "normal")!;
              expect(cone).toBeDefined();
              // the root is the mouth
              expect(cone.x).toBeCloseTo(mouth.x, 6);
              expect(cone.y).toBeCloseTo(mouth.y, 6);
              expect(cone.rotation).toBeCloseTo(Math.atan2(target.y - mouth.y, target.x - mouth.x), 6);
              // its drawn length is the span, short of the flyer's middle by min(10, a fifth of it)
              const cell = cellOf(take, look, cone.cell);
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
  }

  it("never squashes a cone painting more than allowed, unless even its shortest crop is too long", () => {
    for (const take of TAKES) {
      for (const look of LOOKS) {
        for (const span of [30, 45, 90, 150, 260]) {
          const pieces = jetPieces({ take, look, level: 6, mouth, target: towards(span, -1), ageMs: held });
          const cone = pieces.find((p) => isCone(p.cell))!;
          const squash = cone.scaleY / cone.scaleX;
          const shortest = cone.cell.endsWith("@30");
          if (!shortest) expect(squash).toBeLessThanOrEqual(MAX_SQUASH * 1.03);
        }
      }
    }
    // the crop for a long jet is the whole painting
    expect(coneCrop("b", "modern", "cone-a", 10, MAX_SQUASH).cell).toBe("cone-a@100");
  });

  it("grows clearly from level 4 to level 6", () => {
    for (const take of TAKES) {
      for (const look of LOOKS) {
        const width = (level: number): number => {
          const cone = jetPieces({ take, look, level, mouth, target: towards(150, -1), ageMs: held }).find((p) => isCone(p.cell))!;
          return cone.scaleY * cellOf(take, look, cone.cell)[3]!;
        };
        expect(width(5)).toBeGreaterThan(width(4) * 1.3);
        expect(width(6)).toBeGreaterThan(width(5) * 1.25);
        expect(width(6)).toBeCloseTo(take === "a" ? 62 : 44, 0);
      }
    }
  });

  it("reaches the flyer when it lands, is gone after it dies, and draws few pieces on low effects", () => {
    for (const take of TAKES) {
      const target = towards(90, -1);
      const early = jetPieces({ take, look: "modern", level: 6, mouth, target, ageMs: 10 }).find((p) => isCone(p.cell))!;
      const landed = jetPieces({ take, look: "modern", level: 6, mouth, target, ageMs: JET_LANDS_MS }).find((p) => isCone(p.cell))!;
      const lengthOf = (p: typeof early) => p.scaleX * cellOf(take, "modern", p.cell)[2]!;
      expect(lengthOf(early)).toBeLessThan(lengthOf(landed) / 3);
      expect(lengthOf(landed)).toBeCloseTo(80, 3);
      expect(jetPieces({ take, look: "modern", level: 6, mouth, target, ageMs: JET_DIES_MS + 1 })).toHaveLength(0);
      expect(jetPieces({ take, look: "modern", level: 6, mouth, target, ageMs: -1 })).toHaveLength(0);
      const full = jetPieces({ take, look: "modern", level: 6, mouth, target, ageMs: 200 });
      const low = jetPieces({ take, look: "modern", level: 6, mouth, target, ageMs: 200, low: true });
      expect(full.length).toBeLessThanOrEqual(14);
      expect(low.length).toBeLessThanOrEqual(4);
    }
  });

  it("adds no light in the Classic look", () => {
    for (const take of TAKES) {
      for (const ageMs of [60, 130, 250]) {
        const pieces = jetPieces({ take, look: "classic", level: 6, mouth, target: towards(90, -1), ageMs });
        expect(pieces.every((p) => p.blend === "normal")).toBe(true);
      }
    }
  });

  it("draws the root behind him when his mouth is hidden, the burst in front", () => {
    const pieces = jetPieces({ take: "a", look: "modern", level: 6, mouth, target: towards(90, -Math.PI / 2), ageMs: held, hidden: true });
    expect(pieces.filter((p) => isCone(p.cell) || p.cell === "mouth").every((p) => p.under)).toBe(true);
    expect(pieces.filter((p) => p.cell.startsWith("splash")).every((p) => !p.under)).toBe(true);
  });
});
