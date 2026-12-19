import { artUrl } from "@/artUrl";
import type { ChangelogRelease } from "./types";

/**
 * v2.0.0-beta.12: pictures in web/public/whats-new/beta12-*.webp (960x540,
 * 16:9), all real in-game shots of the account yardtester in the Modern look,
 * taken for these cards in a test copy of the database (list and setup:
 * archive/patreon-beta12/shots.md). In that copy only: yardtester was given
 * Glimmers to place four landmarks, yardtester and the test account
 * agenttester wrote the chat lines, and agenttester pasted yardtester's
 * shared blueprint. beta12-blueprints was re-shot on 19 Dec after the Yard
 * Planner bars and Blueprints window moved to the junkyard kit (PR #817). The bigger Inferno yard, Brimstone runes and Moloch's
 * Pit ship hidden (INFERNO_NEXT off): no card names them.
 *
 * moreUrl: the beta 12 Patreon post (draft 178645273, published by the owner
 * at release); the same link is in docs/releases/v2.0.0-beta.12.md.
 */
export const BETA_12: ChangelogRelease = {
  version: "2.0.0-beta.12",
  title: "Beta 12",
  moreUrl: "https://www.patreon.com/posts/178645273",
  moreLabel: "Full details on Patreon",
  cards: [
    {
      image: artUrl("/whats-new/beta12-board.webp"),
      title: "Notice Board",
      text: "The BOARD button holds your daily Shiny, quests, alerts, events and news. It opens once a day. Tap a quest to swap it, tap a finished one to claim.",
    },
    {
      image: artUrl("/whats-new/beta12-cards.webp"),
      title: "Player cards",
      text: "Your card: a painted banner with your name, level, alliance and a title you earned. Tap your picture, then your card, to pick a title. Gold titles are the rarest.",
    },
    {
      image: artUrl("/whats-new/beta12-hud.webp"),
      title: "A new main screen",
      text: "Your card top left, Board, Settings, Mail, Shop and Layout on the right, painted buttons at the bottom right, and new resource pictures.",
    },
    {
      image: artUrl("/whats-new/beta12-windows.webp"),
      title: "Windows in the junkyard look",
      text: "Every window, pop-up, toast and bar now has the Hatchery's painted look: Shop, Build, the Map Room, the Yard Planner, attack bars and more. How-to lines sit behind the ? keys.",
    },
    {
      image: artUrl("/whats-new/beta12-chat.webp"),
      title: "Chat",
      text: "The chat sits at the bottom left and opens upwards, with a My yards tab for your yards list. Tap a name to see that player's card.",
    },
    {
      image: artUrl("/whats-new/beta12-monsters.webp"),
      title: "Monster buildings",
      text: "The Monsters button is gone. Tap a monster building: its job opens first, Upgrade second, as in Flash. The Hatchery has a new painted look.",
    },
    {
      image: artUrl("/whats-new/beta12-blueprints.webp"),
      title: "Share a layout",
      text: "In the Yard Planner, Blueprints turns your layout into a code. Paste a friend's code to see their layout over your yard in Blueprint view.",
    },
    {
      image: artUrl("/whats-new/beta12-inferno.webp"),
      title: "Inferno monsters on the surface",
      text: "After the Descent, hatch your Inferno monsters on your main yard for Magma. On the surface they fight at their Inferno Academy level and keep their Lab ranks.",
    },
    {
      image: artUrl("/whats-new/beta12-landmarks.webp"),
      title: "Glimmer landmarks",
      text: "8 world landmarks in Build → Decorations → Premium, from 500 to 750 Glimmers: Colosseum, Stonehenge, Angkor Wat and more.",
    },
    {
      image: artUrl("/whats-new/beta12-stories.webp"),
      title: "Champion stories",
      text: "In the Champion Cage, switch from Stats to Story to read your champion's tale.",
    },
  ],
};
