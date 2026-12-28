/** Why the Radio Tower's window is refused something, in the player's words. */
export const RADIO_REFUSALS = {
  off: "The Radio Tower is switched off right now. Try again later.",
  noTower: "Build a Radio Tower first.",
  notConnected: "Connect Discord first.",
  tooOften: "Too many tries. Wait a few minutes.",
} as const;
export type RadioRefusal = Exclude<keyof typeof RADIO_REFUSALS, "tooOften">;
