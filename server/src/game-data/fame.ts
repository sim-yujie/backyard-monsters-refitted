/**
 * Fame (beta 13, owner 22 Dec 2026): once a week a player thanks one other
 * player who really helped them. Looks only: a number on the profile, three
 * titles (`titles.ts`, rule `fame`) and one card banner. Never Shiny,
 * resources or any power, and never negative. The rules are applied in
 * `services/fame/fame.ts`.
 */

/** The fixed reasons (no free text), by the id stored in `bym.fame.reason`: never change an id once live. */
export const FAME_REASONS = {
  battle: "Helped me in battle",
  taught: "Taught me something",
  trade: "Good trade",
  mate: "Great alliance mate",
} as const;

export type FameReason = keyof typeof FAME_REASONS;

export const isFameReason = (value: unknown): value is FameReason =>
  typeof value === "string" && Object.hasOwn(FAME_REASONS, value);

/** The level (the profile's) a player needs to give fame. Anyone can receive it. */
export const FAME_MIN_LEVEL = 20;
/** The same player can be given fame again only after this many days (4 weeks). */
export const FAME_SAME_PLAYER_DAYS = 28;

/** The fame that unlocks {@link FAME_BANNER} for good. */
export const FAME_BANNER_AT = 100;
/** The painted card banner for {@link FAME_BANNER_AT} fame (`banners.ts`). */
export const FAME_BANNER = "backyard-hero";
