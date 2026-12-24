import { BOMBS } from "@/game/combat/rules";

/** The sizes a bomb comes in, smallest first (the Catapult panel's words). */
export const TIER_LABELS = ["Small", "Big", "Huge", "Massive"] as const;

/**
 * A bomb's size word, "Small" to "Massive": its place among its resource's
 * bombs (Repeat attack's sheet names a bomb by its pile and this word).
 */
export const bombSize = (id: string): string => {
  const bomb = BOMBS.find((one) => one.id === id);
  if (!bomb) return "";
  const index = BOMBS.filter((one) => one.resource === bomb.resource).indexOf(bomb);
  return TIER_LABELS[index] ?? "";
};
