/**
 * Site-wide settings. Change a link here and every page picks it up.
 */
export const SITE = {
  name: "Backyard Monsters Revamped",
  shortName: "BYM Revamped",
  url: "https://bymrevamped.com",
  description:
    "A free, fan-made revamp of Backyard Monsters. Build your yard, hatch monsters and raid wild tribes and other players in your browser. No Flash, no download.",
  gameUrl: "https://play.bymrevamped.com",
  playerCountUrl: "https://api.bymrevamped.com/public/player-count",
  privacyUrl: "https://play.bymrevamped.com/privacy",
  termsUrl: "https://play.bymrevamped.com/terms",
  patreonUrl: "https://www.patreon.com/c/TheMonsterLab",
  refittedUrl: "https://bymrefitted.com",
  licenceUrl: "https://polyformproject.org/licenses/noncommercial/1.0.0/",
  /**
   * The community Discord invite (never expires; it lands in #welcome). Set
   * it to "" and every Discord button and link is hidden.
   */
  discordUrl: "https://discord.gg/wthryBRZHz",
  /** The game's Facebook page. Set it to "" and every Facebook button and link is hidden. */
  facebookUrl: "https://www.facebook.com/BackyardMonstersRevamped",
  /**
   * The Ko-fi page for one-time gifts. Leave it empty and every Ko-fi button
   * and all "one-time gift" wording stays hidden; paste the page link here
   * (e.g. "https://ko-fi.com/yourname") once it exists.
   */
  kofiUrl: "https://ko-fi.com/themonsterlab",
  // Self-hosted clips. Both wait for the visitor to press play.
  trailer: {
    src: "/video/trailer-beta11.mp4",
    poster: "/video/trailer-beta11-poster.webp",
  },
  showcaseVideo: {
    src: "/video/raid-kozu.mp4",
    poster: "/video/raid-kozu-poster.webp",
    uploaded: "2026-12-23",
    seconds: 14,
  },
} as const;
