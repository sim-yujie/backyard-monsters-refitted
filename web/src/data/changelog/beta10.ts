import { artUrl } from "@/artUrl";
import type { ChangelogRelease } from "./types";

/**
 * v2.0.0-beta.10: pictures in web/public/whats-new/beta10-*.webp (960x540,
 * 16:9), all real in-game shots of the account yardtester in the Modern look,
 * taken for these cards in a test copy of the database (list and setup:
 * archive/patreon-beta10/shots.md). In that copy only: a Wild Monster
 * Invasion run was scheduled and started (the waves card), two unpicked
 * event prizes were added (the prize card), one cannon was made Gold and
 * three crystals given (the cannon and abilities cards), the raid threat was
 * raised to 12 (the raids card), a tribe camp was attacked down to 7%
 * (the map card) and Christmas was switched on early (the Christmas card's
 * snowy yard). Frostmaw's frost raids and Krampus are hidden (owner,
 * desk b10-posts-scope): no card names them.
 *
 * moreUrl: the beta 10 Patreon post (draft 177195135, published with the
 * release).
 */
export const BETA_10: ChangelogRelease = {
  version: "2.0.0-beta.10",
  title: "Beta 10",
  moreUrl: "https://www.patreon.com/posts/beta-10-is-live-177195135",
  moreLabel: "Full details on Patreon",
  cards: [
    {
      image: artUrl("/whats-new/beta10-map.webp"),
      title: "Map Room 2 base window",
      text: "Tap a camp or yard on Map Room 2 for its health bar, Repeat plan or Take over price. At 10% health left, Take over is the main button.",
    },
    {
      image: artUrl("/whats-new/beta10-raids.webp"),
      title: "Wild raids grow",
      text: "Each raid you end with 90% or more of your yard standing raises your Threat. Higher Threat brings more monsters, up to 4 sides and, from Threat 10, a wild champion.",
    },
    {
      image: artUrl("/whats-new/beta10-monsters.webp"),
      title: "Monster changes",
      text: "Crabatron hatches in 5 min, Wormzer takes 40 housing and many monsters cost less Goo. Ichi is slower, and its Lab Thorns is now 7/10/13%, with no refund.",
    },
    {
      image: artUrl("/whats-new/beta10-inferno.webp"),
      title: "Inferno level",
      text: "Your Inferno now shows its own level in the top bar, separate from your main yard. It never drops, and Inferno loot bonuses use it.",
    },
    {
      image: artUrl("/whats-new/beta10-waves.webp"),
      title: "Events in the weeks ahead",
      text: "Wild Monster Invasion 1 and 2, Brukkarg War and Monster Madness are coming. Start event waves from Events; a wave costs only repairs.",
    },
    {
      image: artUrl("/whats-new/beta10-prize.webp"),
      title: "Pick your event prize",
      text: "Clear one of these events and pick a Spurtz Cannon (up to 2), a cannon upgrade to Gold or Black, or 1 crystal. Tap Later and it waits in Events.",
    },
    {
      image: artUrl("/whats-new/beta10-cannon.webp"),
      title: "Gold Spurtz Cannon",
      text: "Gold is a new middle tier: Spurtz Cannons come plain, Gold or Black, with no levels. On your main yard they reload half as fast as in Flash.",
    },
    {
      image: artUrl("/whats-new/beta10-abilities.webp"),
      title: "Champion abilities",
      text: "Gorgo, Drull, Fomor and Korath learn 3 abilities (1 crystal each) at champion levels 3, 4 and 5. Open Monsters → Champion → Abilities.",
    },
    {
      image: artUrl("/whats-new/beta10-christmas.webp"),
      title: "Christmas",
      text: "25 Dec to 8 Jan: a gift a day, presents in your yard and snow.",
    },
  ],
};
