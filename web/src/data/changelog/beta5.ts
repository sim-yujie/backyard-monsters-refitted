import { artUrl } from "@/artUrl";
import type { ChangelogRelease } from "./types";

/** v2.0.0-beta.5: pictures in web/public/whats-new/beta5-*.webp (960x540, 16:9). */
export const BETA_5: ChangelogRelease = {
  version: "2.0.0-beta.5",
  title: "Beta 5",
  cards: [
    {
      image: artUrl("/whats-new/beta5-inferno.webp"),
      title: "The Inferno is back!",
      text: "At Town Hall 5 a cave opens on your yard. Moloch's monsters burst out of it and raid you five times!",
    },
    {
      image: artUrl("/whats-new/beta5-descent.webp"),
      title: "The Descent",
      text: "Fight your way down through 13 of Moloch's yards. Beat the last one to capture your own yard on the lava!",
    },
    {
      image: artUrl("/whats-new/beta5-inferno-yard.webp"),
      title: "Your Inferno yard",
      text: "Harvest Bone, Coal, Sulfur and Magma, grow your Under Hall and raise 8 Inferno monsters, all the way up to King Wormzer. There's a Yard Planner too!",
    },
    {
      image: artUrl("/whats-new/beta5-korath.webp"),
      title: "Korath joins the champions",
      text: "Own an Inferno yard to unlock Korath, the fourth champion. Raise him in your Champion Cage and watch him stomp!",
    },
    {
      image: artUrl("/whats-new/beta5-siege.webp"),
      title: "Siege weapons",
      text: "Take one into an attack: the Loot-O-Tron 5000 sucks extra loot out of the Town Hall, Marilyn Monstroe lures defenders away, or Candy Jars trap enemy towers.",
    },
    {
      image: artUrl("/whats-new/beta5-music.webp"),
      title: "Music is back",
      text: "Your yard, attacks and raids have music again, with a brand-new yard tune. Flash's collect sounds pop once more!",
    },
    {
      image: artUrl("/whats-new/beta5-look.webp"),
      title: "Modern or Classic",
      text: "One switch in Account Settings: new art and effects, or the original Flash look and sound.",
    },
    {
      image: artUrl("/whats-new/beta5-towers-3d.webp"),
      title: "Towers in 3D",
      text: "With the Modern look, towers are rebuilt in 3D and their turrets turn to aim. The Tesla's film rolls and the Bunker's shutters roll up!",
    },
    {
      image: artUrl("/whats-new/beta5-quality.webp"),
      title: "Quality and faster loading",
      text: "Pick High, Medium or Low in Account Settings to suit slow internet. Yards show their buildings first, so you can play sooner.",
    },
    {
      image: artUrl("/whats-new/beta5-words.webp"),
      title: "Fewer words, more pictures",
      text: "Costs, stats and gains now show as painted icons with numbers, all across the game.",
    },
  ],
};
