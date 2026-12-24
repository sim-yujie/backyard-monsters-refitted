import { artUrl } from "@/artUrl";
import type { ChangelogRelease } from "./types";

/**
 * v2.0.0-beta.13: pictures in web/public/whats-new/beta13-*.webp (960x540,
 * 16:9), all real in-game shots of the account yardtester in the Modern look,
 * taken for these cards in a test copy of the database. In that copy only: the
 * other players, their messages, attacks and fame are invented, yardtester was
 * given a winner title and nine used traps, and for beta13-map its yards were
 * moved to the map's old edge.
 *
 * moreUrl: the beta 13 Patreon post; the same link is in
 * docs/releases/v2.0.0-beta.13.md.
 */
export const BETA_13: ChangelogRelease = {
  version: "2.0.0-beta.13",
  title: "Beta 13",
  moreUrl: "https://www.patreon.com/posts/179215843",
  moreLabel: "Full details on Patreon",
  cards: [
    {
      image: artUrl("/whats-new/beta13-messages.webp"),
      title: "Messages and emojis",
      text: "Mail is now the Messages tab in the chat, with your old messages, truce requests and invitations. Every chat box has emojis.",
    },
    {
      image: artUrl("/whats-new/beta13-goo-jam.webp"),
      title: "Goo Jam",
      text: "A fourth Catapult shot, paid in Goo. Towers and Monster Bunkers it hits stop working for 6 to 20 seconds, half as long on another player's yard. No damage.",
    },
    {
      image: artUrl("/whats-new/beta13-brukkarg.webp"),
      title: "Brukkarg War",
      text: "New rules for his next war: beat a yard at 90% damage. He fires a Catapult from wave 11, his swamp mist hurts your monsters, and Strangler Vines hold them in place.",
    },
    {
      image: artUrl("/whats-new/beta13-map.webp"),
      title: "Map Room 2 has no edge",
      text: "Scroll past any side and you come out on the other side. No yard was moved and coordinates stay the same.",
    },
    {
      image: artUrl("/whats-new/beta13-move.webp"),
      title: "Moving your main yard",
      text: "It costs 30M of each resource, plus 1% for each outpost you own. With an invitation, each player pays 15M of each, plus 1% for each of their own outposts.",
    },
    {
      image: artUrl("/whats-new/beta13-traps.webp"),
      title: "Used traps",
      text: "A trap that went off stays in its place. Tap it and choose Arm, or Arm all. Attackers never see used traps.",
    },
    {
      image: artUrl("/whats-new/beta13-attacks.webp"),
      title: "See all attacks",
      text: "The Notice Board lists every attack on you in the last 14 days, with Replay and Revenge when they are possible.",
    },
    {
      image: artUrl("/whats-new/beta13-fame.webp"),
      title: "Fame",
      text: "From level 20, give 1 fame a week to a player who helped you, from their profile. The Leaderboard has a monthly Most helpful list.",
    },
    {
      image: artUrl("/whats-new/beta13-banners.webp"),
      title: "Banners and Showcase",
      text: "21 new banners for your card, 2 of them for everyone. The Showcase tab puts up to 3 of your achievements on your card.",
    },
    {
      image: artUrl("/whats-new/beta13-titles.webp"),
      title: "Titles and achievements",
      text: "Places 1 to 5 in an event win a title that shows the place. Also 20 new achievements, worth 330 Shiny together.",
    },
    {
      image: artUrl("/whats-new/beta13-stories.webp"),
      title: "Monster stories",
      text: "The Monster Locker has a story for each of 27 monsters. Unlock a monster to read its story.",
    },
    {
      image: artUrl("/whats-new/beta13-hud.webp"),
      title: "A main screen that is easier to read",
      text: "Button names are larger and no longer slanted. In Settings, HUD size makes the buttons, resources and chat larger, and View buttons adds zoom, sound and full screen.",
    },
  ],
};
