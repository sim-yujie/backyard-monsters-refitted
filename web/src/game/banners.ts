import { artUrl } from "@/artUrl";

/**
 * Player card banners, the page's side (beta 12, owner 18 Dec 2026; server
 * `game-data/banners.ts` keeps who owns which): each banner's picture, the
 * wide painting behind a player card (`ui/card/playerCard.ts`).
 *
 * One file per banner, `web/public/ui/cards/banners/<id>.webp`, 1536 x 512
 * (3:1); the card crops it to its own shape, so a painting keeps its text
 * side (the left 55%) dark and its subject in the right middle (the banner
 * spec, cards-banner-spec.md in the lead's handoffs). Beta 13 adds rows here
 * with the server's.
 */

export interface BannerArt {
  readonly id: string;
  /** Shown in the Banners tab; the server's name wins when it sends one. */
  readonly name: string;
  /** How it is obtained, the Banners tab's line. */
  readonly how: string;
  /** Where the crop centres in thin places (the chat strip, the HUD chip): `object-position`. */
  readonly focus: string;
}

export const DEFAULT_BANNER = "backyard";

export const BANNER_ART: readonly BannerArt[] = [
  { id: "backyard", name: "The Backyard", how: "Every player's first banner", focus: "75% 60%" },
];

/** A banner's art; an unknown id (a newer server's) wears the default's. */
export const bannerArt = (id: string | null | undefined): BannerArt =>
  BANNER_ART.find((banner) => banner.id === id) ?? BANNER_ART.find((banner) => banner.id === DEFAULT_BANNER)!;

/** The banner's picture address. */
export const bannerSrc = (id: string | null | undefined): string =>
  artUrl(`${import.meta.env.BASE_URL}ui/cards/banners/${bannerArt(id).id}.webp`);
