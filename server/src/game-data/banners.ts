/**
 * Player card banners (beta 12, owner 18 Dec 2026): the wide painting behind
 * a player's card (their name, title, level and alliance), on their profile,
 * the chat name strip and their HUD chip. The picture of each lives in the
 * page (`web/src/game/banners.ts`, `web/public/ui/cards/banners/<id>.webp`);
 * the server keeps which banners a player owns and which one they show.
 *
 * Beta 12 shipped ONE banner, `backyard`, which every player owns. Beta 13
 * adds the painted set (owner, 22 Dec 2026). To add one: a row here with its
 * `obtain`, its row in the page's list, and its picture. Most banners go with
 * something the game already proves (a title, a winner title, an
 * achievement), so whoever did it before the banner existed owns it too; the
 * rest are given with `grantBanner` (`services/banners/banners.ts`).
 */

import { FAME_BANNER } from "./fame.js";

/** How a banner is obtained. */
export type BannerObtain =
  /** Every player owns it from the start (no row stored, so nobody needs a backfill). */
  | { readonly kind: "starter" }
  /** Given by the game (an event prize, an achievement, a reward): a row in `bym.player_banner`. */
  | { readonly kind: "granted"; readonly source: "event" | "achievement" | "reward" }
  /** Goes with a title (`titles.ts`): owned once that title is earned. */
  | { readonly kind: "title"; readonly title: string }
  /** Goes with a winner title (`winnerTitles.ts`): a top 5 place in that event. */
  | { readonly kind: "winner"; readonly title: string }
  /** Goes with an achievement no title goes with (`achievements.ts`). */
  | { readonly kind: "achievement"; readonly id: number };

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
  /**
   * Its painting is ready, but nothing in the game hands it out yet: nobody
   * sees the banner or can equip it. Take this off with the rule.
   */
  readonly rulePending?: true;
}

/** Longest id, for the columns' checks (`20270108_CreatePlayerBanners.ts`). */
export const BANNER_ID_MAX = 32;

/** The banner a player shows when they never picked one. */
export const DEFAULT_BANNER = "backyard";

/** Every banner, those still waiting for their painting or their rule too. */
export const ALL_BANNERS: readonly BannerDef[] = [
  { id: "backyard", name: "The Backyard", how: "Every player's first banner", obtain: { kind: "starter" } },
  { id: "moonlit-yard", name: "Moonlit Yard", how: "Every player owns it", obtain: { kind: "starter" } },
  { id: "pokey-stampede", name: "Pokey Stampede", how: "Every player owns it", obtain: { kind: "starter" } },
  // Events.
  { id: "frostmaws-throne", name: "Frostmaw's Throne", how: "Clear Frostmaw's throne yard", obtain: { kind: "title", title: "frostmaw-slayer" } },
  { id: "swamp-tyrant", name: "Swamp Tyrant", how: "Beat the 5th yard of Brukkarg War", obtain: { kind: "title", title: "brukkarg-breaker" } },
  { id: "krallens-hunt", name: "Krallen's Hunt", how: "Win Krallen (or level her up) in a Krallen Hunt", obtain: { kind: "title", title: "krallen-keeper" } },
  { id: "molten-fury", name: "Molten Fury", how: "Reach 100M points in Monster Madness", obtain: { kind: "title", title: "madness-master" } },
  { id: "last-wave", name: "Last Wave", how: "Beat wave 30 of Wild Monster Invasion", obtain: { kind: "title", title: "wave-breaker" } },
  // Waits for Monster Dominion's seasons to be in the game.
  { id: "dominion", name: "Dominion", how: "Finish a Monster Dominion season", obtain: { kind: "granted", source: "event" }, rulePending: true },
  { id: "snowed-in", name: "Snowed In", how: "Find 200 presents at Christmas", obtain: { kind: "title", title: "present-hoarder" } },
  { id: "pumpkin-night", name: "Pumpkin Night", how: "Find 100 pumpkins at Halloween", obtain: { kind: "title", title: "pumpkin-king" } },
  { id: "turkey-run", name: "Turkey Run", how: "Catch 200 turkeys at Thanksgiving", obtain: { kind: "title", title: "turkey-wrangler" } },
  // Big achievements.
  { id: "heap-kings-hall", name: "Heap King's Hall", how: "Upgrade your Town Hall to level 10", obtain: { kind: "title", title: "top-of-the-heap" } },
  { id: "champions-cage", name: "Champion's Cage", how: "Fully evolve Gorgo, Drull and Fomor", obtain: { kind: "title", title: "beastmaster" } },
  { id: "land-baron", name: "Land Baron", how: "Hold 100 outposts at once", obtain: { kind: "title", title: "landlord" } },
  { id: "into-the-fire", name: "Into the Fire", how: "Pass the whole Inferno Descent", obtain: { kind: "title", title: "deep-diver" } },
  { id: "golden-mushroom", name: "Golden Mushroom", how: "Pick 100 golden mushrooms", obtain: { kind: "title", title: "gold-cap" } },
  { id: "good-neighbours", name: "Good Neighbours", how: "Help friends 1,000 times", obtain: { kind: "achievement", id: 42 } },
  {
    id: FAME_BANNER,
    name: "Backyard Hero",
    how: "Get 100 fame from other players",
    obtain: { kind: "granted", source: "reward" },
  },
  // The top 5 of a ranked event.
  { id: "madness-king", name: "Madness King", how: "Finish top 5 in Monster Madness", obtain: { kind: "winner", title: "madness-king" } },
  { id: "warchief", name: "Warchief", how: "Finish top 5 in Brukkarg War", obtain: { kind: "winner", title: "warchief" } },
  { id: "last-bastion", name: "Last Bastion", how: "Finish top 5 in Wild Monster Invasion", obtain: { kind: "winner", title: "last-bastion" } },
  { id: "frostlord", name: "Frostlord", how: "Be one of the first 5 to clear Frostmaw's throne", obtain: { kind: "winner", title: "frostlord" } },
];

/** The banners in the game: those with their painting and a way to get them. */
export const BANNERS: readonly BannerDef[] = ALL_BANNERS.filter((banner) => !banner.artPending && !banner.rulePending);

export const bannerById = (id: string): BannerDef | undefined => BANNERS.find((banner) => banner.id === id);
