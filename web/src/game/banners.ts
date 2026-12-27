import { artUrl } from "@/artUrl";

/**
 * Player card banners, the page's side (beta 12, owner 18 Dec 2026; server
 * `game-data/banners.ts` keeps who owns which): each banner's picture, the
 * wide painting behind a player card (`ui/card/playerCard.ts`).
 *
 * One file per banner, `web/public/ui/cards/banners/<id>.webp` (or its `file`),
 * 1536 x 512 (3:1); the card crops it to its own shape, so a painting keeps its text
 * side (the left 55%) dark and its subject in the right middle (the banner
 * spec, cards-banner-spec.md in the lead's handoffs). The rows are the
 * server's, in its order (`server/src/game-data/banners.test.ts` checks it).
 */

export interface BannerArt {
  readonly id: string;
  /** Shown in the Banners tab; the server's name wins when it sends one. */
  readonly name: string;
  /** How it is obtained, the Banners tab's line. */
  readonly how: string;
  /** Where the crop centres in thin places (the chat strip, the HUD chip): `object-position`. */
  readonly focus: string;
  /** Only an event's winners own it (the server's `obtain.kind` "winner"): its edge always glows pearl (owner, 23 Dec 2026). */
  readonly winner?: true;
  /** Its picture's file name when it is not the id: a repainted banner takes a new one, as browsers keep the old file. */
  readonly file?: string;
}

export const DEFAULT_BANNER = "backyard";

export const BANNER_ART: readonly BannerArt[] = [
  { id: "backyard", name: "The Backyard", how: "Every player's first banner", focus: "75% 60%" },
  { id: "moonlit-yard", name: "Moonlit Yard", how: "Every player owns it", focus: "82% 34%" },
  { id: "pokey-stampede", name: "Pokey Stampede", how: "Every player owns it", focus: "82% 58%" },
  { id: "frostmaws-throne", name: "Frostmaw's Throne", how: "Clear Frostmaw's throne yard", focus: "78% 28%" },
  { id: "swamp-tyrant", name: "Swamp Tyrant", how: "Beat the 5th yard of Brukkarg War", focus: "78% 38%", file: "swamp-tyrant-mound" },
  { id: "krallens-hunt", name: "Krallen's Hunt", how: "Win Krallen (or level her up) in a Krallen Hunt", focus: "76% 45%" },
  { id: "molten-fury", name: "Molten Fury", how: "Reach 100M points in Monster Madness", focus: "76% 42%" },
  { id: "last-wave", name: "Last Wave", how: "Beat wave 30 of Wild Monster Invasion", focus: "80% 38%" },
  { id: "dominion", name: "Dominion", how: "Finish a Monster Dominion season", focus: "80% 45%" },
  { id: "snowed-in", name: "Snowed In", how: "Find 200 presents at Christmas", focus: "80% 40%" },
  { id: "pumpkin-night", name: "Pumpkin Night", how: "Find 100 pumpkins at Halloween", focus: "84% 38%" },
  { id: "turkey-run", name: "Turkey Run", how: "Catch 200 turkeys at Thanksgiving", focus: "80% 58%" },
  { id: "heap-kings-hall", name: "Heap King's Hall", how: "Upgrade your Town Hall to level 10", focus: "80% 35%" },
  { id: "champions-cage", name: "Champion's Cage", how: "Fully evolve Gorgo, Drull and Fomor", focus: "82% 18%" },
  { id: "land-baron", name: "Land Baron", how: "Hold 100 outposts at once", focus: "78% 38%" },
  { id: "into-the-fire", name: "Into the Fire", how: "Pass the whole Inferno Descent", focus: "80% 22%" },
  { id: "golden-mushroom", name: "Golden Mushroom", how: "Pick 100 golden mushrooms", focus: "82% 45%" },
  { id: "good-neighbours", name: "Good Neighbours", how: "Help friends 1,000 times", focus: "80% 35%" },
  { id: "backyard-hero", name: "Backyard Hero", how: "Get 100 fame from other players", focus: "76% 32%" },
  { id: "madness-king", name: "Madness King", how: "Finish top 5 in Monster Madness", focus: "82% 35%", winner: true },
  { id: "warchief", name: "Warchief", how: "Finish top 5 in Brukkarg War", focus: "82% 10%", winner: true },
  { id: "last-bastion", name: "Last Bastion", how: "Finish top 5 in Wild Monster Invasion", focus: "82% 35%", winner: true },
  { id: "frostlord", name: "Frostlord", how: "Be one of the first 5 to clear Frostmaw's throne", focus: "78% 14%", winner: true },
];

/** A banner's art; an unknown id (a newer server's) wears the default's. */
export const bannerArt = (id: string | null | undefined): BannerArt =>
  BANNER_ART.find((banner) => banner.id === id) ?? BANNER_ART.find((banner) => banner.id === DEFAULT_BANNER)!;

/** The banner's picture address. */
export const bannerSrc = (id: string | null | undefined): string => {
  const art = bannerArt(id);
  return artUrl(`${import.meta.env.BASE_URL}ui/cards/banners/${art.file ?? art.id}.webp`);
};
