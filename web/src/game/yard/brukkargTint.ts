import type { BrukkargPowers } from "@/game/combat/rules/brukkarg";

/**
 * How Brukkarg War's Twin Teslas and Burning Lasers are told from any other
 * (owner, 31 Dec 2026), in both looks: the tower is tinted green, with no flag
 * or sign on it. Drawing only; the powers are the yard's (`rules/brukkarg.ts`).
 */
const TESLA = 25;
const LASER = 23;

const GREEN = 0x70ff50;

const scaled = (tint: number, share: number): number =>
  [16, 8, 0].reduce((sum, shift) => sum + (Math.round(((tint >> shift) & 0xff) * share) << shift), 0);

/** The green at damage steps 0 to 3, darker each step as any building's tint; a ruin has none. */
const GREENS: readonly number[] = [1, 0.86, 0.72, 0.58].map((share) => scaled(GREEN, share));

/** A building's own tints in a yard with `powers`, or null for one that is as anywhere else. */
export const brukkargTintsOf = (type: number, powers: BrukkargPowers | undefined): readonly number[] | null =>
  (type === TESLA && powers?.twinTesla === true) || (type === LASER && powers?.burningLaser === true) ? GREENS : null;
