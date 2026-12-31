import { artUrl } from "@/artUrl";
import type { ChangelogRelease } from "./types";

/**
 * v2.0.0-beta.14: pictures in web/public/whats-new/beta14-*.webp (960x540,
 * 16:9), real in-game shots from a test copy of the database.
 *
 * moreUrl: the site's Updates page, as the Patreon post was not published yet
 * when beta 14 was made; the same link is in
 * docs/releases/v2.0.0-beta.14.md.
 */

export const BETA_14: ChangelogRelease = {
  version: "2.0.0-beta.14",
  title: "Beta 14",
  moreUrl: "https://bymrevamped.com/changelog",
  moreLabel: "Full details",
  cards: [
    {
      image: artUrl("/whats-new/beta14-discord.webp"),
      title: "Connect Discord",
      text: "Tap your picture, then Connect Discord, to link your account and join our server. The goal Fan-Tastic then pays 100 Shiny, once.",
    },
    {
      image: artUrl("/whats-new/beta14-radio.webp"),
      title: "Radio Tower",
      text: "Build it from Town Hall 2 and connect Discord. While you are away, it sends you direct messages about attacks and other news. You choose which news, and how many messages a day.",
    },
    {
      image: artUrl("/whats-new/beta14-pit.webp"),
      title: "Cinder Pit",
      text: "From Under Hall 3, Moloch raids your Inferno yard. Keep 90% of it standing to open the pit: 40 floors with loot and Shiny, where you unlock new Inferno monsters. Moloch's other raids wait until the pit is open.",
    },
    {
      image: artUrl("/whats-new/beta14-underhall.webp"),
      title: "Under Hall 7 to 10",
      text: "The Inferno yard grows: a third and a fourth Compound, more Resource Pods and Blocks, and Block levels 4 and 5.",
    },
    {
      image: artUrl("/whats-new/beta14-runes.webp"),
      title: "Brimstone runes",
      text: "From Under Hall 7, carve runes into your Under Hall, Resource Pods and Inferno towers. They get up to 100% more health and slow attackers near them.",
    },
    {
      image: artUrl("/whats-new/beta14-compounds.webp"),
      title: "A second Compound",
      text: "Build it at Under Hall 4. Compounds of levels 4 to 6 now hold less. If you already have one, it keeps its old room until all your Compounds together hold more.",
    },
    {
      image: artUrl("/whats-new/beta14-raids.webp"),
      title: "Moloch's raids",
      text: "Their size now depends on what stands in your Inferno yard. Their Threat starts at 0: it goes up when you keep 90% of the yard, and down when you don't.",
    },
    {
      image: artUrl("/whats-new/beta14-towers.webp"),
      title: "Also new",
      text: "A fourth Laser and Tesla Tower at Town Hall 10. Claim All on the Notice Board. Free gifts to friends. And if you quit an attack, the battle ends there. See Full details for the rest.",
    },
  ],
};
