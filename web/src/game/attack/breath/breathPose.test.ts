import { describe, expect, it } from "vitest";
import type { CreepSnapshot } from "@/game/combat/rules";
import { layoutCreep } from "../AttackBattleLayer";
import { MONSTER_SPRITES } from "../monsterSpriteData";
import { attackRow, spriteFor } from "../monsterSprites";
import { korathMouth } from "./breathJet";
import mouthData from "./korathMouth.json";
import {
  ARMS_UP_FRAMES,
  BREATH_BEAT_TICKS,
  BREATH_POSES,
  BREATH_RECOVER_TICKS,
  breathFrame,
  breathesAt,
  holdsBreathPose,
} from "./breathPose";

/** Korath's arms-down breath pose (owner, 1 Dec 2026: "Korath shouldn't raise his hands during the fire breath"). */

const ORIGIN = { x: 0, y: 0 };
const STILL = { reducedMotion: false } as const;
const LOOKS = ["modern", "classic"] as const;

const korathOf = (overrides: Partial<CreepSnapshot> = {}): CreepSnapshot => ({
  id: 1,
  monsterId: "G4",
  level: 6,
  champion: true,
  friendly: false,
  ix: 100,
  iy: 100,
  hp: 200,
  maxHp: 200,
  flying: false,
  state: "attacking",
  targetBuilding: -1,
  targetCreep: 2,
  ...overrides,
});

/** The sheets each look draws Korath 4-6 from: Modern's 3D sheet (the repaint layout), Classic's Flash table row. */
const sheetsOf = (level: number) => {
  const modern = spriteFor("G4", level);
  const classic = MONSTER_SPRITES[`G4_${level}`];
  if (!modern || !classic) throw new Error(`no Korath ${level} sheet`);
  return { modern, classic };
};

describe("breathFrame", () => {
  it("never shows an arms-up attack frame, before, during or after a breath, in either look", () => {
    for (const look of LOOKS) {
      const shown = [Number.NEGATIVE_INFINITY, ...Array.from({ length: 241 }, (_, tick) => tick)].map((since) =>
        breathFrame(look, since),
      );
      for (const frame of shown) expect(ARMS_UP_FRAMES).not.toContain(frame);
    }
  });

  it("stands at rest, holds the head-forward frame for the jet's life, eases back (Modern) and rests again", () => {
    const at = (look: (typeof LOOKS)[number], ticks: number[]) => ticks.map((t) => breathFrame(look, t));
    const end = BREATH_BEAT_TICKS;
    expect(at("modern", [Number.NEGATIVE_INFINITY, 0, end - 1, end, end + BREATH_RECOVER_TICKS, end + 2 * BREATH_RECOVER_TICKS, 129])).toEqual([
      0, 6, 6, 7, 8, 0, 0,
    ]);
    expect(at("classic", [Number.NEGATIVE_INFINITY, 0, end - 1, end, 129])).toEqual([0, 9, 9, 0, 0]);
  });

  it("holds the beat as long as the jet is drawn (77 ticks: lands at 22, gone by 73), back at rest before the next breath", () => {
    expect(BREATH_BEAT_TICKS).toBe(77);
    expect(BREATH_BEAT_TICKS + BREATH_POSES.modern.recover.length * BREATH_RECOVER_TICKS).toBeLessThan(130);
  });
});

describe("breathesAt", () => {
  const flyer = { flying: true };
  const walker = { flying: false };

  it("is Korath swinging at a flyer", () => {
    expect(breathesAt(korathOf(), flyer)).toBe(true);
  });

  it("is not his punch at a building or a ground monster, his walk, his quake, or anyone else's swing", () => {
    expect(breathesAt(korathOf({ targetCreep: -1, targetBuilding: 7 }), flyer)).toBe(false);
    expect(breathesAt(korathOf(), walker)).toBe(false);
    expect(breathesAt(korathOf(), undefined)).toBe(false);
    expect(breathesAt(korathOf({ state: "walking" }), flyer)).toBe(false);
    expect(breathesAt(korathOf({ quaking: true }), flyer)).toBe(false);
    expect(breathesAt(korathOf({ monsterId: "G6" }), flyer)).toBe(false);
  });
});

describe("holdsBreathPose", () => {
  const flyer = { flying: true };

  it("holds while he is on a flyer, breath out or not", () => {
    expect(holdsBreathPose(korathOf(), flyer, Number.NEGATIVE_INFINITY)).toBe(true);
    expect(holdsBreathPose(korathOf(), flyer, 200)).toBe(true);
  });

  it("finishes a breath already out when the flyer dies or he turns on a building or a walker: no punch with the jet out", () => {
    const building = korathOf({ targetCreep: -1, targetBuilding: 7 });
    for (const since of [0, 10, BREATH_BEAT_TICKS - 1]) {
      expect(holdsBreathPose(building, null, since)).toBe(true);
      expect(holdsBreathPose(korathOf(), { flying: false }, since)).toBe(true);
      expect(breathFrame("modern", since)).toBe(BREATH_POSES.modern.beat);
    }
    // ...then punches as before.
    expect(holdsBreathPose(building, null, BREATH_BEAT_TICKS)).toBe(false);
    expect(holdsBreathPose(building, null, Number.NEGATIVE_INFINITY)).toBe(false);
  });

  it("never holds through a quake, a walk, or for anyone else", () => {
    expect(holdsBreathPose(korathOf({ quaking: true }), flyer, 5)).toBe(false);
    expect(holdsBreathPose(korathOf({ state: "walking" }), null, 5)).toBe(false);
    expect(holdsBreathPose(korathOf({ monsterId: "G6", targetCreep: -1 }), null, 5)).toBe(false);
  });
});

describe("layoutCreep with a held attack frame", () => {
  it("draws the held frame's row at every age at levels 4-6, in both looks, never an arms-up row", () => {
    for (const level of [4, 5, 6]) {
      for (const look of LOOKS) {
        const sheet = sheetsOf(level)[look];
        const attack = sheet.animations.attack!;
        for (let since = 0; since < 120; since += 1) {
          const frame = breathFrame(look, since);
          for (const age of [0, 17, 40, 79, 1003]) {
            const { row } = layoutCreep(
              korathOf({ level }),
              sheet,
              { heading: 0, moving: false, age, swingAge: since, attackFrame: frame },
              ORIGIN,
              STILL,
            );
            expect(row).toBe(attack.first + frame);
            expect(ARMS_UP_FRAMES.map((f) => attack.first + f)).not.toContain(row);
          }
        }
      }
    }
  });

  it("without it plays the punch exactly as before: the free-running attack cycle (ground swings unchanged)", () => {
    for (const level of [4, 5, 6]) {
      for (const look of LOOKS) {
        const sheet = sheetsOf(level)[look];
        for (const age of [0, 8, 16, 24, 32, 40, 79, 1003]) {
          const pose = { heading: 0, moving: false, age, swingAge: 5 };
          const { row } = layoutCreep(korathOf({ level, targetCreep: -1, targetBuilding: 7 }), sheet, pose, ORIGIN, STILL);
          expect(row).toBe(attackRow(sheet, 5, age, undefined));
        }
      }
    }
    // The punch does raise his arms: frames 2-5 come round on the animation clock.
    const sheet = sheetsOf(6).modern;
    const rows = Array.from({ length: 80 }, (_, age) =>
      layoutCreep(korathOf({ targetCreep: -1 }), sheet, { heading: 0, moving: false, age }, ORIGIN, STILL).row,
    );
    expect(rows).toContain(sheet.animations.attack!.first + 3);
  });

  it("lets his Ground Slam win: a quake plays the stomp whatever frame is held", () => {
    const sheet = sheetsOf(6).modern;
    const { row } = layoutCreep(
      korathOf({ quaking: true }),
      sheet,
      { heading: 0, moving: false, age: 3, quakeAge: 48, attackFrame: 6 },
      ORIGIN,
      STILL,
    );
    expect(row).toBe(26);
  });
});

describe("the jet's root on the breath pose", () => {
  type Table = Record<string, Record<string, Record<string, { hidden: boolean; frames: number[][] }>>>;
  const table = mouthData as unknown as Table;

  it("roots at the mouth measured for the held frames, every heading, both looks, levels 4-6", () => {
    for (const level of [4, 5, 6]) {
      for (const look of LOOKS) {
        const pose = BREATH_POSES[look];
        for (const frame of [pose.rest, pose.beat, ...pose.recover]) {
          for (let column = 0; column < 16; column += 1) {
            const row = table[String(level)]![look]![String(column)]!;
            const [x = Number.NaN, y = Number.NaN] = row.frames[frame]!;
            expect(korathMouth(level, look, column, frame)).toEqual({ x, y, hidden: row.hidden });
            // On his head: above his feet, within his body's reach.
            expect(y).toBeLessThan(0);
            expect(Math.abs(x)).toBeLessThan(70);
          }
        }
      }
    }
  });

  it("keeps the head-forward breath frame's mouth low: below where it is at the top of the punch", () => {
    for (const level of [4, 5, 6]) {
      for (const look of LOOKS) {
        const beat = BREATH_POSES[look].beat;
        for (const column of [0, 1, 2, 3, 13, 14, 15]) {
          const frames = table[String(level)]![look]![String(column)]!.frames;
          const top = Math.min(...[2, 3, 4, 5].map((f) => frames[f]![1] ?? 0));
          expect(frames[beat]![1]!).toBeGreaterThan(top);
        }
      }
    }
  });
});
