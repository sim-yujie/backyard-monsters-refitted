/**
 * The "immune" pop over a champion that shrugged something off (the champion
 * pentagon, owner 1 Dec 2026; the engine's `immune` visual event,
 * `champions.ts` `immuneTo`): Drull with Obsidian Hide against a burn, a chill
 * or frostbite, Korath with his Burn power against a chill or frostbite,
 * Krampus against Gorgo's Ground Slam.
 *
 * The painted pop (art helper champ-immune-art, `server/public/assets/fx/
 * immune.<look>.webp`, its own Modern and Classic glyphs): the hazard's glyph
 * (a flame for a burn, an ice shard for a chill or frostbite, a stun swirl for
 * a stun) grows in over a ward arc, a slash cleaves it along its painted crack,
 * its two halves drift apart and fade, and two sprays fly off along the slash.
 * Half a second in all ({@link IMMUNE_POP_LIFE}). Every piece is laid again
 * each frame on {@link AbilityBits} from {@link popPieces}' timeline.
 *
 * The engine sends an event every time something is blocked (a frost aura
 * looks round every 30 ticks), so the pops keep their own pace: one per
 * champion per kind a second, one at a time over a champion (a newer one
 * takes the place of the one showing), at most {@link IMMUNE_POPS_SHOWN} on
 * screen. On low effects only the glyph, its halves and the slash.
 * Drawing only; nothing here reaches the battle.
 */

import { Container, type Texture } from "pixi.js";
import type { ImmuneTo } from "@/game/combat/rules";
import { TICKS_PER_SECOND } from "@/game/combat/rules";
import { artUrl } from "../../artUrl";
import { AbilityBits, type AbilityAtlas } from "./abilityBits";

/** The glyph each blocked effect shows: a chill and frostbite are both frost. */
export type ImmuneKind = "fire" | "frost" | "stun";
export const IMMUNE_KIND: Readonly<Record<ImmuneTo, ImmuneKind>> = {
  burn: "fire",
  chill: "frost",
  frostbite: "frost",
  stun: "stun",
};

/** The pop's sheet: 12 cells of 192 px, 6 across (the ability-fx grid). */
export const IMMUNE_CELLS = [
  "fire",
  "fire-a",
  "fire-b",
  "frost",
  "frost-a",
  "frost-b",
  "stun",
  "stun-a",
  "stun-b",
  "ward",
  "slash",
  "spray",
] as const;
export type ImmuneCell = (typeof IMMUNE_CELLS)[number];

/** The pop's sheet for the look: `server/public/assets/fx/immune.<look>.webp`. */
export const immuneAtlas = (): AbilityAtlas => ({
  url: (classic) => artUrl(`/assets/fx/immune.${classic ? "classic" : "modern"}.webp`),
  cells: IMMUNE_CELLS,
  columns: 6,
});

/** A pop's whole life: 0.5 s. */
export const IMMUNE_POP_LIFE = Math.round(0.5 * TICKS_PER_SECOND);
/** Ticks before the same champion pops for the same kind again: 1 s. */
export const IMMUNE_POP_GAP = TICKS_PER_SECOND;
/** Pops on screen at once; a further one takes the oldest one's place. */
export const IMMUNE_POPS_SHOWN = 3;

/** Each cell's width in world px (the whole 192 px cell; the paint inside is a little less). */
const GLYPH_SIZE: Readonly<Record<ImmuneKind, number>> = { fire: 28, frost: 26, stun: 26 };
const LIGHT_SIZE: Readonly<Record<"ward" | "slash" | "spray", number>> = { ward: 37, slash: 38, spray: 18.5 };
/** The ink copy under a light piece: this much larger, at this opacity. */
const INK_GROW = 1.12;
const INK_ALPHA = 0.88;
const SPRAY_INK_ALPHA = 0.45;

/** Stroke, spark and ink, per kind and look (the art helper's palette). */
interface Palette {
  readonly stroke: number;
  readonly spark: number;
  readonly ink: number;
}
export const IMMUNE_PALETTE: Readonly<Record<"modern" | "classic", Readonly<Record<ImmuneKind, Palette>>>> = {
  modern: {
    fire: { stroke: 0xe6eef5, spark: 0xffb347, ink: 0x1c0d0a },
    frost: { stroke: 0xdcebff, spark: 0x5ce1ff, ink: 0x0e141c },
    stun: { stroke: 0xe5c0ff, spark: 0xffd147, ink: 0x21102e },
  },
  classic: {
    fire: { stroke: 0xc7bfb0, spark: 0xe8a84c, ink: 0x1c0d0a },
    frost: { stroke: 0xf2faff, spark: 0xcbe4f5, ink: 0x142330 },
    stun: { stroke: 0xb8a2c4, spark: 0xdfb5f2, ink: 0x21102e },
  },
};

/** The glyph's centre over the top of the champion's sprite cell, world px (its health bar is at 8, its stickers up to 21). */
export const IMMUNE_POP_LIFT = 30;
/**
 * Champions whose sprite cell starts well above the body they paint: the pop
 * comes this much lower. Korath's cell top is about 50 px over his crown.
 */
export const IMMUNE_POP_LOWER: Readonly<Record<string, number>> = { G4: 12 };

/** The slash and the halves' crack run lower-left to upper-right; the sprays fly along it both ways. */
const ALONG = { x: Math.SQRT1_2, y: -Math.SQRT1_2 };
/** Across the crack: the upper-left half goes this way, the lower-right one the other. */
const ACROSS = { x: -Math.SQRT1_2, y: -Math.SQRT1_2 };
const DEG = Math.PI / 180;

/** Where a champion is drawn: its feet and the top of its sprite cell, world px, and who it is. */
export interface PopAnchor {
  readonly x: number;
  readonly top: number;
  readonly monsterId?: string;
}

const clamp01 = (value: number): number => Math.min(1, Math.max(0, value));
/** 0 to 1 across `from`..`to`. */
const span = (age: number, from: number, to: number): number => clamp01((age - from) / (to - from));
const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

/** One piece of a pop at an age: its offset from the glyph's centre, its share of its cell's size, turn, opacity. */
export interface PopPiece {
  readonly cell: ImmuneCell;
  readonly dx: number;
  readonly dy: number;
  readonly scale: number;
  readonly rotation: number;
  readonly alpha: number;
  /** A light piece (painted white): tinted this palette colour, over an ink copy. */
  readonly light?: "stroke" | "spark";
}

/**
 * The pieces of a `kind` pop `age` ticks in, back to front: the art helper's
 * timeline, 0.5 s at 80 ticks a second. `low`: only the glyph, its halves and
 * the slash.
 */
export const popPieces = (kind: ImmuneKind, age: number, low = false): PopPiece[] => {
  const pieces: PopPiece[] = [];
  if (age < 0 || age >= IMMUNE_POP_LIFE) return pieces;
  // The ward: 10 px under the glyph, widening 0.7 -> 1 by tick 5, fading 18-27.
  if (!low && age < 27) {
    const scale = lerp(0.7, 1, span(age, 0, 5));
    pieces.push({ cell: "ward", dx: 0, dy: 10, scale, rotation: 0, alpha: 1 - span(age, 18, 27), light: "stroke" });
  }
  const rise = -4 * span(age, 0, 5);
  if (age < 14) {
    // The whole glyph: grows 0.75 -> 1.08 and rises 4 px by tick 5, settles to 1, gone at 14.
    const scale = age <= 5 ? lerp(0.75, 1.08, span(age, 0, 5)) : lerp(1.08, 1, span(age, 5, 9));
    pieces.push({ cell: kind, dx: 0, dy: rise, scale, rotation: 0, alpha: 1 });
  } else {
    // Its halves: 3.5 -> 9 px apart across the crack, turning 15 deg, shrinking to 0.72, fading 26-40.
    const t = span(age, 14, IMMUNE_POP_LIFE);
    const half = lerp(3.5, 9, t) / 2;
    const scale = lerp(1, 0.72, t);
    const alpha = 1 - span(age, 26, IMMUNE_POP_LIFE);
    const turn = 15 * DEG * t;
    pieces.push({ cell: `${kind}-a`, dx: ACROSS.x * half, dy: rise + ACROSS.y * half, scale, rotation: -turn, alpha });
    pieces.push({ cell: `${kind}-b`, dx: -ACROSS.x * half, dy: rise - ACROSS.y * half, scale, rotation: turn, alpha });
  }
  // The slash: 0.35 -> 1.18 over ticks 7-9, fading 9-14. Painted at 45 deg already.
  if (age >= 7 && age < 14) {
    const scale = lerp(0.35, 1.18, span(age, 7, 9));
    pieces.push({ cell: "slash", dx: 0, dy: rise, scale, rotation: 0, alpha: 1 - span(age, 9, 14), light: "stroke" });
  }
  // The sprays: out 10 -> 17 px along the slash both ways, ticks 14-22, fading from 18.
  if (!low && age >= 14 && age < 22) {
    const out = lerp(10, 17, span(age, 14, 22));
    const alpha = 1 - span(age, 18, 22);
    // The fan points right from its left end: turned up the slash (40 deg) and down it (-140).
    pieces.push({ cell: "spray", dx: ALONG.x * out, dy: rise + ALONG.y * out, scale: 1, rotation: -40 * DEG, alpha, light: "spark" });
    pieces.push({ cell: "spray", dx: -ALONG.x * out, dy: rise - ALONG.y * out, scale: 1, rotation: 140 * DEG, alpha, light: "spark" });
  }
  return pieces;
};

/** A piece's whole-cell width at scale 1, world px. */
const sizeOf = (kind: ImmuneKind, cell: ImmuneCell): number =>
  cell === "ward" || cell === "slash" || cell === "spray" ? LIGHT_SIZE[cell] : GLYPH_SIZE[kind];

interface Pop {
  readonly creepId: number;
  readonly kind: ImmuneKind;
  readonly born: number;
  /** Where it was last drawn, for a champion no longer drawn. */
  at: PopAnchor;
}

export class ImmunePops {
  readonly root = new Container();
  private readonly bits: AbilityBits;
  private readonly last = new Map<string, number>();
  private pops: Pop[] = [];

  constructor(
    private readonly anchor: (creepId: number) => PopAnchor | null,
    private readonly classic: boolean,
    private readonly low = false,
    /** Fetches the sheet; `Assets.load` in the client, something else in a test. */
    load?: (url: string) => Promise<Texture>,
  ) {
    this.root.eventMode = "none";
    this.bits = new AbilityBits({ air: this.root, ground: () => this.root }, classic, low, load, immuneAtlas());
    // One small sheet, fetched at once: the first block already shows.
    this.bits.preload();
  }

  /** The pops showing now, oldest first; for tests. */
  get shown(): { creepId: number; kind: ImmuneKind }[] {
    return this.pops.map(({ creepId, kind }) => ({ creepId, kind }));
  }

  /**
   * A champion shrugged `what` off on `tick`: a pop over it, unless it popped
   * for the same kind under a second ago. `fallback` is where to put it when
   * the champion is not drawn. True when it shows.
   */
  pop(tick: number, creepId: number, what: ImmuneTo, fallback: PopAnchor): boolean {
    const kind = IMMUNE_KIND[what];
    const key = `${creepId}:${kind}`;
    const last = this.last.get(key);
    if (last !== undefined && tick - last < IMMUNE_POP_GAP) return false;
    this.last.set(key, tick);
    // One over a champion at a time, and a few on screen: the newest wins.
    this.pops = this.pops.filter((one) => one.creepId !== creepId);
    while (this.pops.length >= IMMUNE_POPS_SHOWN) this.pops.shift();
    this.pops.push({ creepId, kind, born: tick, at: this.anchor(creepId) ?? fallback });
    return true;
  }

  /** Lays every pop's pieces for `tick`; drops the spent ones. */
  update(tick: number): void {
    this.bits.begin();
    this.pops = this.pops.filter((pop) => tick - pop.born < IMMUNE_POP_LIFE);
    const palette = IMMUNE_PALETTE[this.classic ? "classic" : "modern"];
    for (const pop of this.pops) {
      pop.at = this.anchor(pop.creepId) ?? pop.at;
      const centre = {
        x: pop.at.x,
        y: pop.at.top - IMMUNE_POP_LIFT + (IMMUNE_POP_LOWER[pop.at.monsterId ?? ""] ?? 0),
      };
      const colours = palette[pop.kind];
      for (const piece of popPieces(pop.kind, tick - pop.born, this.low)) {
        const size = sizeOf(pop.kind, piece.cell) * piece.scale;
        const at = { x: centre.x + piece.dx, y: centre.y + piece.dy };
        const rotation = piece.rotation;
        if (piece.light) {
          const ink = piece.cell === "spray" ? SPRAY_INK_ALPHA : INK_ALPHA;
          this.bits.spot({ cell: piece.cell, at, size: size * INK_GROW, alpha: piece.alpha * ink, tint: colours.ink, rotation });
          this.bits.spot({ cell: piece.cell, at, size, alpha: piece.alpha, tint: colours[piece.light], rotation });
        } else {
          this.bits.spot({ cell: piece.cell, at, size, alpha: piece.alpha, tint: 0xffffff, rotation });
        }
      }
    }
  }

  /** Every pop off at once (the layer is torn down). */
  destroy(): void {
    this.pops = [];
    this.last.clear();
    this.bits.destroy();
  }
}
