import { notYet } from "../kit";

/**
 * IC3 Malphus, "Dodge": 10/20/30% chance to dodge any hit (`dodge{creepId, ix, iy}`).
 * Today's look stays, also under `?labfx=b`: the owner dropped take B (1 Dec
 * 2026; its attempt is in git history, feat/labfx-b3). A dodge shows a plain "0"
 * damage number in every look (`AttackBattleLayer` `onDodge`).
 */
export const LAB_FX = notYet("IC3", "Malphus", "Dodge");
