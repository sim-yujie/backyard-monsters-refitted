import { WASTELAND_RINGS } from "./wastelandNumbers.js";

/**
 * The Frozen Wasteland's map (owner's grilling and drawing, 8 Dec 2026): a
 * snowflake of 43 Frostmaw yards. Six arms, each with two green junctions on
 * its spine and five red leaves off it, round the Ice Throne in the middle.
 *
 * Read from the outside in, five rings, one opening a day:
 *
 * | ring | what              | yards | base ids |
 * |------|-------------------|-------|----------|
 * | 0    | outer leaves      | 18    | 301-318  |
 * | 1    | outer junctions   | 6     | 319-324  |
 * | 2    | inner leaves      | 12    | 325-336  |
 * | 3    | inner junctions   | 6     | 337-342  |
 * | 4    | the Ice Throne    | 1     | 343      |
 *
 * Arm `a` (0-5, clockwise from the top) holds outer leaves `3a`-`3a+2`, outer
 * junction `18+a`, inner leaves `24+2a` and `25+2a` and inner junction
 * `36+a`. A yard opens only once every yard feeding it is cleared: an outer
 * junction its arm's three outer leaves, an inner leaf its arm's outer
 * junction, an inner junction its arm's two inner leaves, the throne all six
 * inner junctions. Outer leaves need nothing.
 *
 * The base ids sit in the range the base id sequence leaves to the game, as
 * the Descent's (201-213), the Moloch tribes' (214-234) and the event yards'
 * (901-915) do; no player yard is below 1000. Every player fights their own
 * copy of the 43, so none has a row (`services/wasteland/`).
 *
 * Pure, and imports only numbers.
 */

export const WASTELAND_FIRST_BASEID = 301;
export const WASTELAND_YARD_COUNT = 43;
export const WASTELAND_ARMS = 6;

export type WastelandKind = "leaf" | "junction" | "throne";

export interface WastelandSlot {
  /** 0-42. */
  readonly index: number;
  /** `"301"`-`"343"`. */
  readonly baseid: string;
  /** 0 (outer leaves) to 4 (the throne). */
  readonly ring: number;
  /** 0-5, clockwise from the top; null for the throne. */
  readonly arm: number | null;
  /** Its place among its arm's yards of its ring: 0-2 outer leaves, 0-1 inner leaves, else 0. */
  readonly place: number;
  readonly kind: WastelandKind;
  /** The yards (indexes) that must all be cleared before this one opens. */
  readonly fedBy: readonly number[];
  /**
   * How hard the yard is, 1-5 (owner: "leaves easier, junctions tougher,
   * throne hardest"): the fights read it for the frost defences' levels.
   */
  readonly toughness: number;
  /**
   * The layout the yard is built from (`wastelandLayouts.ts`). Placeholders
   * for now (Map Room 2 camps, `mr2:<tribe>:<level>`); later the owner's own,
   * copied from live yards and tuned in the tribe yard editor
   * (`frost:<n>`).
   */
  readonly layoutId: string;
}

/** Each ring's toughness: outer leaves 1, outer junctions 3, inner leaves 2, inner junctions 4, throne 5. */
export const WASTELAND_RING_TOUGHNESS: readonly number[] = [1, 3, 2, 4, 5];

/** The placeholder layouts, by ring; a ring's yards take them in turn. */
export const WASTELAND_PLACEHOLDER_LAYOUTS: readonly (readonly string[])[] = [
  ["mr2:abunaki:43", "mr2:dreadnaught:42", "mr2:legionnaire:41"],
  ["mr2:abunaki:45"],
  ["mr2:dreadnaught:44", "mr2:abunaki:43"],
  ["mr2:abunaki:45", "mr2:dreadnaught:45"],
  ["mr2:abunaki:45"],
];

const RING_START = [0, 18, 24, 36, 42] as const;
const RING_SIZE = [18, 6, 12, 6, 1] as const;
const PER_ARM = [3, 1, 2, 1] as const;
const KIND: readonly WastelandKind[] = ["leaf", "junction", "leaf", "junction", "throne"];

const range = (from: number, count: number): number[] => Array.from({ length: count }, (_, offset) => from + offset);

const fedByOf = (ring: number, arm: number | null): number[] => {
  if (ring === 0 || arm === null) return ring === 4 ? range(RING_START[3], WASTELAND_ARMS) : [];
  if (ring === 1) return range(RING_START[0] + 3 * arm, 3);
  if (ring === 2) return [RING_START[1] + arm];
  return range(RING_START[2] + 2 * arm, 2);
};

const buildSlots = (): WastelandSlot[] => {
  const slots: WastelandSlot[] = [];
  for (let ring = 0; ring < WASTELAND_RINGS; ring++) {
    for (let offset = 0; offset < RING_SIZE[ring]!; offset++) {
      const index = RING_START[ring]! + offset;
      const perArm = PER_ARM[ring as 0 | 1 | 2 | 3];
      const arm = ring === 4 ? null : Math.floor(offset / perArm!);
      const layouts = WASTELAND_PLACEHOLDER_LAYOUTS[ring]!;
      slots.push({
        index,
        baseid: String(WASTELAND_FIRST_BASEID + index),
        ring,
        arm,
        place: ring === 4 ? 0 : offset % perArm!,
        kind: KIND[ring]!,
        fedBy: fedByOf(ring, arm),
        toughness: WASTELAND_RING_TOUGHNESS[ring]!,
        layoutId: layouts[offset % layouts.length]!,
      });
    }
  }
  return slots;
};

/** The 43 yards, by index. */
export const WASTELAND_SLOTS: readonly WastelandSlot[] = buildSlots();

/** The throne's index: the last. */
export const THRONE_INDEX = WASTELAND_YARD_COUNT - 1;
export const THRONE_BASEID = String(WASTELAND_FIRST_BASEID + THRONE_INDEX);

/** The slot `baseid` names, or null for any other base. */
export const wastelandSlotOf = (baseid: unknown): WastelandSlot | null => {
  const text = String(baseid ?? "");
  if (!/^\d+$/.test(text)) return null;
  return WASTELAND_SLOTS[Number(text) - WASTELAND_FIRST_BASEID] ?? null;
};

/** Whether `baseid` names one of the 43 Wasteland yards. */
export const isWastelandBaseid = (baseid: unknown): boolean => wastelandSlotOf(baseid) !== null;

/** The yards of ring `ring`. */
export const ringSlots = (ring: number): WastelandSlot[] => WASTELAND_SLOTS.filter((slot) => slot.ring === ring);
