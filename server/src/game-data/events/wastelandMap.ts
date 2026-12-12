import { WASTELAND_RINGS } from "./wastelandNumbers.js";

/**
 * The Frozen Wasteland's map (owner's grilling and drawing, 8 Dec 2026): a
 * snowflake of 43 Frostmaw yards. Six arms, each with two green junctions on
 * its spine and five red leaves off it, round the Ice Throne in the middle.
 *
 * Read from the outside in, five rings, one opening a day:
 *
 * | ring | in the game | what              | yards | base ids | toughness | yard                 |
 * |------|-------------|-------------------|-------|----------|-----------|----------------------|
 * | 0    | Drift       | outer leaves      | 18    | 301-318  | 1         | drawn per player     |
 * | 1    | Gate        | outer junctions   | 6     | 319-324  | 2         | drawn per player     |
 * | 2    | Hollow      | inner leaves      | 12    | 325-336  | 3         | drawn per player     |
 * | 3    | Keep        | inner junctions   | 6     | 337-342  | 4         | fixed, for everyone  |
 * | 4    | Ice Throne  | the throne        | 1     | 343      | 5         | fixed, for everyone  |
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
   * How hard the yard is, 1-5, one more each ring in (owner, 11 Dec 2026:
   * "difficulty goes up ring by ring"): its frost towers' level.
   */
  readonly toughness: number;
  /**
   * The layout the yard is built from (`services/wasteland/wastelandLayouts.ts`):
   *
   * - `frost:<n>` on the Keeps and the Ice Throne: Wasteland yard `n` =
   *   index + 1, the same for every player, a live yard copied read-only and
   *   anonymously and tuned by the owner in the tribe yard editor's Wasteland
   *   mode (`wasteland-yards/yard-NN.ts`);
   * - `pool:<ring>` on Drift, Gate and Hollow: a yard drawn for each player
   *   from the ring's pool of live yards (owner, 11 Dec 2026: "random yards
   *   per player"; `wasteland-pools/`, `wastelandYardPools.ts`).
   */
  readonly layoutId: string;
}

/** Each ring's toughness (owner, 11 Dec 2026): Drift 1, Gate 2, Hollow 3, Keep 4, the Ice Throne 5. */
export const WASTELAND_RING_TOUGHNESS: readonly number[] = [1, 2, 3, 4, 5];

/** The rings whose yards are drawn per player from a pool: Drift, Gate, Hollow. */
export const WASTELAND_POOL_RINGS: readonly number[] = [0, 1, 2];

/** Whether ring `ring`'s yards are drawn per player ({@link WASTELAND_POOL_RINGS}). */
export const isPoolRing = (ring: number): boolean => WASTELAND_POOL_RINGS.includes(ring);

/** The layout id of Wasteland yard `n` (1-43): `frost:<n>`, its own saved yard. */
export const wastelandLayoutId = (n: number): string => `frost:${n}`;

/** The layout id of a ring drawn per player: `pool:<ring>`. */
export const wastelandPoolLayoutId = (ring: number): string => `pool:${ring}`;

/** The first index of each ring. */
export const RING_START = [0, 18, 24, 36, 42] as const;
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
      slots.push({
        index,
        baseid: String(WASTELAND_FIRST_BASEID + index),
        ring,
        arm,
        place: ring === 4 ? 0 : offset % perArm!,
        kind: KIND[ring]!,
        fedBy: fedByOf(ring, arm),
        toughness: WASTELAND_RING_TOUGHNESS[ring]!,
        layoutId: isPoolRing(ring) ? wastelandPoolLayoutId(ring) : wastelandLayoutId(index + 1),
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

/** How many yards ring `ring` has. */
export const ringSize = (ring: number): number => RING_SIZE[ring as 0 | 1 | 2 | 3 | 4] ?? 0;

/** A slot's place among its ring's yards, 0 to the ring's size - 1. */
export const placeInRing = (slot: Pick<WastelandSlot, "index" | "ring">): number => slot.index - (RING_START[slot.ring as 0 | 1 | 2 | 3 | 4] ?? 0);
