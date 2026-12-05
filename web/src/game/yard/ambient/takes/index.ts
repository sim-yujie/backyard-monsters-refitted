import type { YardLookTake } from "../lookTake";
import { PLACEHOLDER_TAKE } from "./placeholder";

/**
 * Every look take the game knows (`../lookTake.ts` says what a take is and
 * how to add one). Add a take by importing it and listing it here.
 */
export const YARD_LOOK_TAKES: readonly YardLookTake[] = [PLACEHOLDER_TAKE];

/** The take players see (production always shows this one). */
export const DEFAULT_TAKE_ID = "placeholder";

/** A take by id, or null. */
export const takeById = (id: string): YardLookTake | null => YARD_LOOK_TAKES.find((take) => take.id === id) ?? null;
