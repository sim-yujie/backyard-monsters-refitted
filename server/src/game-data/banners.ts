/**
 * Player card banners (beta 12, owner 18 Dec 2026): the wide painting behind
 * a player's card (their name, title, level and alliance), on their profile,
 * the chat name strip and their HUD chip. The picture of each lives in the
 * page (`web/src/game/banners.ts`, `web/public/ui/cards/banners/<id>.webp`);
 * the server keeps which banners a player owns and which one they show.
 *
 * Beta 12 ships ONE banner, `backyard`, which every player owns. Beta 13
 * adds banners players obtain (starter picks, events, achievements, rarity
 * rewards): add a row here with its `obtain`, give it out with
 * `grantBanner` (`services/banners/banners.ts`), and paint its picture.
 */

import { FAME_BANNER } from "./fame.js";

/** How a banner is obtained. */
export type BannerObtain =
  /** Every player owns it from the start (no row stored, so nobody needs a backfill). */
  | { readonly kind: "starter" }
  /** Given by the game (an event prize, an achievement, a reward): a row in `bym.player_banner`. */
  | { readonly kind: "granted"; readonly source: "event" | "achievement" | "reward" };

export interface BannerDef {
  /** Stored in `player_profile.banner` and `player_banner.banner_id`: never change one once live. */
  readonly id: string;
  readonly name: string;
  /** How it is obtained, a few words for the Banners tab. */
  readonly how: string;
  readonly obtain: BannerObtain;
  /**
   * Its painting is not in the game yet: nobody sees the banner or can equip
   * it, but it can already be given, so it is there the day the painting is.
   * Take this off with the painting (`banners.test.ts` checks the two agree).
   */
  readonly artPending?: true;
}

/** Longest id, for the columns' checks (`20270108_CreatePlayerBanners.ts`). */
export const BANNER_ID_MAX = 32;

/** The banner a player shows when they never picked one. */
export const DEFAULT_BANNER = "backyard";

/** Every banner, those still waiting for their painting too. */
export const ALL_BANNERS: readonly BannerDef[] = [
  { id: "backyard", name: "The Backyard", how: "Every player's first banner", obtain: { kind: "starter" } },
  {
    id: FAME_BANNER,
    name: "Backyard Hero",
    how: "Get 100 fame from other players",
    obtain: { kind: "granted", source: "reward" },
    artPending: true,
  },
];

/** The banners in the game: those with their painting. */
export const BANNERS: readonly BannerDef[] = ALL_BANNERS.filter((banner) => !banner.artPending);

export const bannerById = (id: string): BannerDef | undefined => BANNERS.find((banner) => banner.id === id);
