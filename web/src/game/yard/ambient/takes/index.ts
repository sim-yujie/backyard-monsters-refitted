import type { YardLookTake } from "../lookTake";
import { TAKE_A } from "./a";
import { TAKE_B } from "./b";
import { TAKE_C } from "./c";
import { TAKE_D } from "./d";
import { PLACEHOLDER_TAKE } from "./placeholder";

/**
 * Every look take the game knows (`../lookTake.ts` says what a take is and
 * how to add one). Add a take by importing it and listing it here.
 * A-D: the painted takes (helper yard-looks, 5 Dec 2026) for the owner to pick one.
 */
export const YARD_LOOK_TAKES: readonly YardLookTake[] = [
  PLACEHOLDER_TAKE,
  TAKE_A,
  TAKE_B,
  TAKE_C,
  TAKE_D,
];

/**
 * The take players see (production always shows this one), once the living
 * yard ships: set this to the owner's pick, then `LIVING_YARD_SHIPPED` in
 * `../ship.ts` to true.
 */
export const DEFAULT_TAKE_ID = "placeholder";

/** A take by id, or null. */
export const takeById = (id: string): YardLookTake | null =>
  YARD_LOOK_TAKES.find((take) => take.id === id) ?? null;
