import type { SaveData } from "../../../types/EntityData.js";

/**
 * The two kinds of Inferno yard the owner designs in the tribe yard editor's
 * Inferno mode (owner, 5 Dec 2026):
 *
 * - `gauntlet`: the pit floors, a Descent-like ladder deeper in the Inferno
 *   (Gauntlet yard 1 to {@link DESIGNED_SLOT_MAX}`.gauntlet`);
 * - `molochTier`: the new, higher Moloch tribe tiers (Under Hall 7-10).
 *
 * Each saved yard is one small file, `gauntlet/yard-NN.ts` or
 * `moloch-tiers/yard-NN.ts`, listed by that folder's `index.ts`
 * (`designedYards.ts` reads them).
 */
export type DesignedSlot = "gauntlet" | "molochTier";

export const DESIGNED_SLOTS: readonly DesignedSlot[] = ["gauntlet", "molochTier"];

/** The highest yard number each kind takes. */
export const DESIGNED_SLOT_MAX: Readonly<Record<DesignedSlot, number>> = {
  gauntlet: 300,
  molochTier: 99,
};

/** The folder each kind's files live in, under `game-data/tribes/inferno/`. */
export const DESIGNED_SLOT_FOLDER: Readonly<Record<DesignedSlot, string>> = {
  gauntlet: "gauntlet",
  molochTier: "moloch-tiers",
};

/** What the editor calls each kind. */
export const DESIGNED_SLOT_NAME: Readonly<Record<DesignedSlot, string>> = {
  gauntlet: "Gauntlet yard",
  molochTier: "Moloch tier yard",
};

/** One saved yard, as its file holds it. */
export interface DesignedYard {
  readonly slot: DesignedSlot;
  /** The yard's number in its kind: Gauntlet yard `n`. */
  readonly n: number;
  /** The short label the owner typed ("sample - replace", "spiral walls"). */
  readonly label: string;
  /** Which yard it was last started from (`blank`, `descent:1`, `moloch:214`, `gauntlet:3`, …). */
  readonly from: string;
  /** When it was saved, ISO time. */
  readonly savedAt: string;
  /** The yard, shaped like the Moloch and Descent yards (`molochTribes.ts`). */
  readonly yard: SaveData;
}
