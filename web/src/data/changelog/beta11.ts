import { artUrl } from "@/artUrl";
import type { ChangelogRelease } from "./types";

/**
 * v2.0.0-beta.11: pictures in web/public/whats-new/beta11-*.webp (960x540,
 * 16:9), all real in-game shots of the account yardtester in the Modern look,
 * taken for these cards in a test copy of the database (list and setup:
 * archive/patreon-beta11/shots.md). In that copy only: a Moloch raid was made
 * due at once and sized for Inferno level 35 (the Moloch card), nine test
 * accounts joined yardtester's alliance with some help today (the alliance
 * card), and the main yard's damaged buildings were left unrepaired (the
 * repair card). Frostmaw, the Frozen Wasteland, frost buildings and the
 * owned Krampus ship hidden: no card names them.
 *
 * moreUrl: the beta 11 Patreon post (draft 177892735, published by the owner
 * 12 Dec); the same link is in docs/releases/v2.0.0-beta.11.md.
 */
export const BETA_11: ChangelogRelease = {
  version: "2.0.0-beta.11",
  title: "Beta 11",
  moreUrl: "https://www.patreon.com/posts/beta-11-is-live-177892735",
  moreLabel: "Full details on Patreon",
  cards: [
    {
      image: artUrl("/whats-new/beta11-moloch.webp"),
      title: "Moloch raids the Inferno",
      text: "Moloch's monsters now raid your Inferno yard while you are there. Higher Inferno levels bring more sides, and from level 30 a wild Korath. 90% or more pays 10 Shiny.",
    },
    {
      image: artUrl("/whats-new/beta11-yard.webp"),
      title: "Your yard comes alive",
      text: "In the Modern look your main yard has weather, grass, flowers and critters. Pick the look, weather and sounds in Settings → Look and sound.",
    },
    {
      image: artUrl("/whats-new/beta11-daydream.webp"),
      title: "Daydream",
      text: "More → Daydream shows your yard with no buttons, with day and night. You are offline while it runs. Tap, then Back to game.",
    },
    {
      image: artUrl("/whats-new/beta11-map.webp"),
      title: "Map Room 2 filters",
      text: "Filter shows only your outposts with idle workers, and Next idle jumps to each one. Camps filter by destroyed or not and by tribe.",
    },
    {
      image: artUrl("/whats-new/beta11-alliance.webp"),
      title: "Alliance members",
      text: "Leaders and Officers see who helped today and each member's outposts on the Members tab, and can sort by them.",
    },
    {
      image: artUrl("/whats-new/beta11-outpost.webp"),
      title: "Outpost bonus",
      text: "Your own outposts show their land, height and neighbours bonus under the top bar. Tap a row to see what it does.",
    },
    {
      image: artUrl("/whats-new/beta11-repair.webp"),
      title: "Call the repairman!",
      text: "Flash's repair window is back when your yard has damaged buildings: start the repairs for free, or finish them now in the Shop.",
    },
  ],
};
