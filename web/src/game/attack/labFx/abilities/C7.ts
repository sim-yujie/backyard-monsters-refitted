import { BANDITO_ID } from "@/game/combat/rules";
import type { Point } from "@/game/yard/YardGrid";
import type { AbilityBitSpec } from "../../abilityBits";
import {
  CLASSIC_LIGHT,
  GROUND_SQUASH,
  RANK_ALPHA,
  RANK_SIZE,
  addsLight,
  coloursOf,
  defineLabFx,
  inLook,
  noise,
  radians,
  rankIndex,
  reachOf,
  ticks,
  type LabFxContext,
  type LabFxPaint,
  type LabFxPalette,
  type LabFxPlayer,
  type LabFxSheet,
} from "../kit";
import { BANDITO_A, BANDITO_C } from "./pilotTakes";

/**
 * C7 Bandito, "Whirlwind": every swing also hurts what stands within his
 * 60 px reach, swinging 1x, 1.5x or 2x as fast with each Lab level
 * (`specialMoves.ts`). The engine sends the `hurt`s, then
 * `splash{moveId C7, radius, hits}`. Drawn: a torn wind vortex on the ground
 * at his feet and two tornado blades circling them, needles flicked out from
 * level 2, more at level 3, all inside the true reach and over before his
 * next swing, so a faster rank whirls faster without the whirls piling up.
 * A crowd of whirls gives way (fainter, fewer pieces) so thirty Banditos
 * never blow out into one white blur.
 */

/** One piece of Bandito's whirl, round his feet. */
export interface WhirlPiece extends LabFxPaint {
  /** The most other whirls round it it still shows with (always when absent): added light drops out of a crowd first. */
  readonly crowd?: number;
  /** The share of its strength it keeps once two or more other whirls turn round it. */
  readonly thin?: number;
  /** flat: its size at Lab level 1, 2, 3, as shares of `size` (the usual growth when absent; at most 1). */
  readonly grow?: readonly [number, number, number];
  /**
   * `flat`: laid in the ground's plane (squashed 2:1 as the yard is), on its
   * feet, turning; its size is a share of the reach's diameter.
   * `fling`: upright, thrown out from the middle toward the rim; size in px.
   */
  readonly plane: "flat" | "fling";
  /** Under the creeps and buildings (flat pieces only). */
  readonly ground?: boolean;
  /** Copies, spread evenly round the circle. */
  readonly copies?: number;
  /** flat: shares of the reach's diameter; fling: px. */
  readonly size: readonly [number, number];
  readonly delay: number;
  readonly life: number;
  readonly fadeIn?: number;
  readonly hold?: number;
  /** Degrees it turns over its life (flat: the whirl's sweep). */
  readonly spin?: number;
  /** flat: circles the feet this share of the reach out, facing along the circle; 0 or none turns in place. */
  readonly orbit?: number;
  /** fling: shares of the reach it starts and ends at, from the middle. */
  readonly radial?: readonly [number, number];
  readonly arc?: number;
}

export interface WhirlKit {
  readonly sheet: LabFxSheet;
  readonly pieces: readonly WhirlPiece[];
  readonly modern: LabFxPalette;
  readonly classic: LabFxPalette;
}

/**
 * Take B, "Vicious Kinetic", tuned (owner's pick, 1 Dec 2026): paint over
 * ink; Modern alone adds a soft glow on the vortex, faint once two other
 * whirls turn close by and gone from three; the vortex grows clearly with
 * each level. neon's critique round on the tuned footage set the colours.
 */
export const BANDITO_B: WhirlKit = {
  sheet: {
    cells: ["blade", "vortex", "needles"],
    columns: 3,
    oneLook: true,
    reach: { blade: 1.143, vortex: 0.952, needles: 0.956 },
  },
  pieces: [
    { cell: "vortex", light: true, tint: "ink", blend: "normal", alpha: 0.75, crowd: 3, grow: [0.74, 0.87, 1], from: 1, low: true, plane: "flat", ground: true, size: [0.62, 0.97], delay: 0, life: 270, hold: 0.55, spin: 240 },
    { cell: "vortex", look: "modern", light: true, tint: "main", alpha: 0.55, crowd: 2, thin: 0.3, grow: [0.74, 0.87, 1], from: 1, low: false, plane: "flat", ground: true, size: [0.6, 0.94], delay: 0, life: 270, hold: 0.55, spin: 240 },
    { cell: "blade", light: true, tint: "ink", blend: "normal", alpha: 0.85, from: 1, low: true, plane: "flat", copies: 2, orbit: 0.3, size: [0.58, 0.68], delay: 0, life: 250, hold: 0.5, spin: 360 },
    { cell: "blade", light: true, tint: "core", blend: "normal", alpha: 0.95, from: 1, low: true, plane: "flat", copies: 2, orbit: 0.3, size: [0.52, 0.62], delay: 0, life: 250, hold: 0.5, spin: 360 },
    { cell: "needles", light: true, tint: "ink", blend: "normal", alpha: 0.85, from: 2, low: false, plane: "fling", size: [27, 37], delay: 25, life: 225, hold: 0.35, radial: [0.25, 0.58] },
    { cell: "needles", light: true, tint: "accent", blend: "normal", alpha: 0.95, from: 2, low: false, plane: "fling", size: [24, 34], delay: 25, life: 225, hold: 0.35, radial: [0.25, 0.58] },
    { cell: "needles", light: true, tint: "accent", blend: "normal", alpha: 0.9, from: 3, low: false, plane: "fling", copies: 2, size: [18, 30], delay: 60, life: 200, hold: 0.3, radial: [0.4, 0.64] },
  ],
  modern: { main: [0xf2dcff, 0xb980ff], core: [0xfdf9ff, 0xe9d5ff], ink: [0x3b1554, 0x5a1c9c], accent: [0xf6c4fd, 0xf0abfc], hit: 0xc459ff },
  classic: { main: [0xc9bcd4, 0x7d5b99], core: [0xe8daf0, 0xdcc6e8], ink: [0x4a1d5c, 0x5e2e72], accent: [0xd69ac8, 0xc77dba], hit: 0x8a5ca8 },
};

export interface WhirlPlan {
  readonly rank: number;
  /** The whirl's reach, world px: the engine's splash radius. */
  readonly radius: number;
  /** Ticks to his next swing: the whirl is over by then. */
  readonly swingTicks: number;
  readonly classic: boolean;
  readonly low: boolean;
  readonly seed: number;
  /** Other whirls still turning within his reach: the more, the fewer and fainter the pieces. */
  readonly crowd?: number;
}

/**
 * How a whirl gives way to the others turning round it, so thirty Banditos
 * never blow out into one white blur (neon, risk 2): a little fainter with
 * each neighbour, the low set of pieces from three, one copy of each from six.
 */
export const crowdDamping = (crowd: number): { peak: number; low: boolean; single: boolean } => ({
  peak: Math.max(0.65, 1 / (1 + 0.2 * Math.max(0, crowd))),
  low: crowd >= 3,
  single: crowd >= 6,
});

/** The whirl's pieces, offsets from his feet: `flat` ones in the ground's plane (y not yet squashed). */
export interface WhirlSpecs {
  readonly flat: AbilityBitSpec[];
  readonly fling: AbilityBitSpec[];
}

/**
 * The pieces of the whirl at this rank, quality and look, with how many
 * copies each; `crowd` other whirls round it drop the pieces that give way.
 */
export const whirlPieces = (
  kit: WhirlKit,
  rank: number,
  low: boolean,
  classic = false,
  crowd = 0,
): { piece: WhirlPiece; copies: number }[] =>
  kit.pieces
    .filter(
      (piece) =>
        piece.from <= rank &&
        (!low || piece.low) &&
        inLook(piece, classic) &&
        (piece.crowd === undefined || crowd <= piece.crowd),
    )
    .map((piece) => ({ piece, copies: low ? 1 : (piece.copies ?? 1) }));

/** How long a whole whirl takes, ticks, before it is fitted into a swing. */
const whirlLength = (kit: WhirlKit): number => Math.max(...kit.pieces.map((piece) => ticks(piece.delay + piece.life)));

/** Bandito's whirl, every piece inside its reach. */
export const planWhirl = (kit: WhirlKit, plan: WhirlPlan): WhirlSpecs => {
  const index = rankIndex(plan.rank);
  const palette = plan.classic ? kit.classic : kit.modern;
  // Over before the next swing, so the whirls never stack (a rank 3 swings twice as often).
  const fit = Math.min(1, Math.max(4, plan.swingTicks) / whirlLength(kit));
  const reach = plan.radius;
  const diameter = reach * 2;
  const turn0 = noise(plan.seed, 1) * Math.PI * 2;
  const damp = crowdDamping(plan.crowd ?? 0);
  const flat: AbilityBitSpec[] = [];
  const fling: AbilityBitSpec[] = [];
  for (const { piece, copies: all } of whirlPieces(kit, plan.rank, plan.low || damp.low, plan.classic, plan.crowd ?? 0)) {
    const copies = damp.single ? 1 : all;
    const life = Math.max(2, Math.round(ticks(piece.life) * fit));
    const delay = Math.max(0, Math.round(ticks(piece.delay) * fit) - 1);
    const thin = piece.thin !== undefined && (plan.crowd ?? 0) >= 2 ? piece.thin : 1;
    const peak =
      RANK_ALPHA[index] * (piece.alpha ?? 1) * (plan.classic && addsLight(piece) ? CLASSIC_LIGHT : 1) * damp.peak * thin;
    const colours = coloursOf(piece, palette);
    const hold = piece.hold ?? 0.4;
    for (let copy = 0; copy < copies; copy += 1) {
      const around = turn0 + (copy * Math.PI * 2) / copies;
      if (piece.plane === "flat") {
        // Sizes are shares of the reach's diameter: how far the painting reaches
        // from its middle whichever way it turns.
        const grow = piece.grow ? piece.grow[index] : index === 2 ? 1 : RANK_SIZE[index] / RANK_SIZE[2];
        const size0 = (piece.size[0] * grow * diameter) / reachOf(kit.sheet, piece.cell);
        const size1 = (piece.size[1] * grow * diameter) / reachOf(kit.sheet, piece.cell);
        const orbit = (piece.orbit ?? 0) * reach;
        const sweep = radians(piece.spin ?? 0);
        flat.push({
          cell: piece.cell,
          at: { x: 0, y: 0 },
          delay,
          life,
          size0,
          size1,
          hold,
          peak,
          colours,
          // An orbiting blade faces along its circle; one in the middle turns in place.
          rotation: orbit > 0 ? Math.PI / 2 : around,
          spin: orbit > 0 ? 0 : sweep / life,
          easeOut: true,
          add: addsLight(piece),
          ...(piece.ground ? { ground: true } : {}),
          ...(orbit > 0 ? { orbit, orbitStart: around, orbitTurn: sweep } : {}),
        });
      } else {
        const [from, to] = piece.radial ?? [0.3, 0.6];
        const angle = around + (noise(plan.seed, 7 + copy) - 0.5);
        const out = (share: number): Point => ({
          x: Math.cos(angle) * share * reach,
          y: Math.sin(angle) * share * reach * GROUND_SQUASH,
        });
        const end = out(to);
        fling.push({
          cell: piece.cell,
          at: out(from),
          delay,
          life,
          size0: piece.size[0] * RANK_SIZE[index],
          size1: piece.size[1] * RANK_SIZE[index],
          hold,
          peak,
          colours,
          rotation: angle,
          easeOut: true,
          add: addsLight(piece),
          to: () => end,
          arc: piece.arc ?? 0,
        });
      }
    }
  }
  return { flat, fling };
};

/**
 * How far out a whirl's pieces reach on the ground, as a share of `radius`:
 * a flat piece's circle plus its painting's farthest pixel (whichever way it
 * turns), a flung one's farthest point (on the ground, unsquashed) plus the
 * same. 1 is the reach's edge.
 */
export const whirlExtent = (kit: WhirlKit, specs: WhirlSpecs, radius: number): number => {
  let most = 0;
  for (const spec of specs.flat) {
    const size = Math.max(spec.size0 ?? 0, spec.size1 ?? 0) * reachOf(kit.sheet, spec.cell);
    most = Math.max(most, (spec.orbit ?? 0) + size / 2);
  }
  for (const spec of specs.fling) {
    const ground = Math.max(...[spec.at, spec.to?.() ?? spec.at].map((at) => Math.hypot(at.x, at.y / GROUND_SQUASH)));
    const size = Math.max(spec.size0 ?? 0, spec.size1 ?? 0) * reachOf(kit.sheet, spec.cell);
    most = Math.max(most, ground + size / 2);
  }
  return most / radius;
};

/** Bandito's whirls in one fight. */
export const playBandito = (kit: WhirlKit, context: LabFxContext): LabFxPlayer => {
  /** Whirls still turning: where and until when (ticks), for {@link crowdDamping}. */
  let whirls: { x: number; y: number; until: number }[] = [];
  return {
    event(event) {
      if (event.kind !== "splash" || event.moveId !== BANDITO_ID) return false;
      const host = context.host;
      const id = event.creepId;
      const striker = host.creep(id);
      const feet = striker?.at ?? host.ground(event.ix, event.iy);
      const rank = Math.max(1, striker?.rank ?? 1);
      const swingTicks = striker?.swingGap ?? 32;
      const { hurts } = context.splashHurts(event);
      whirls = whirls.filter((one) => one.until > event.tick);
      const near = (event.radius * 0.8) ** 2;
      const crowd = whirls.filter((one) => (one.x - feet.x) ** 2 + ((one.y - feet.y) / GROUND_SQUASH) ** 2 < near).length;
      whirls.push({ x: feet.x, y: feet.y, until: event.tick + Math.max(4, swingTicks) });
      const whirl = planWhirl(kit, {
        crowd,
        rank,
        radius: event.radius,
        swingTicks,
        classic: context.classic,
        low: context.low,
        seed: event.tick * 31 + id,
      });
      const flatFollow = (): Point | null => {
        const at = host.creepAt(id);
        return at ? { x: at.x, y: at.y / GROUND_SQUASH } : null;
      };
      const follow = (): Point | null => host.creepAt(id);
      for (const spec of whirl.flat) context.emitFlat(event.tick, { ...spec, follow: flatFollow });
      for (const spec of whirl.fling) context.emit(event.tick, { ...spec, follow });
      for (const hurt of hurts) context.flashCreep(hurt.creepId, event.tick, kit.modern.hit);
      context.record({ move: BANDITO_ID, rank, hits: event.hits, strikes: 0, placed: 0, creeps: hurts.length, pieces: whirl.flat.length + whirl.fling.length });
      return true;
    },
    clear() {
      whirls = [];
    },
  };
};

export const LAB_FX = defineLabFx<WhirlKit>({
  id: BANDITO_ID,
  monster: "Bandito",
  name: "Whirlwind",
  kits: { b: BANDITO_B, a: BANDITO_A, c: BANDITO_C },
  play: playBandito,
});
