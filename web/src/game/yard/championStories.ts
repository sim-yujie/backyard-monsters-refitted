/**
 * Each champion's story, shown in the Champion Cage's Story view
 * (`ChampionPanel.ts`, owner 13 Dec 2026, beta 12): dark and epic, stand-alone,
 * built on the champion's Flash line (`championCatalogue.ts` `description`),
 * every fact of that line kept. Same text in Classic and Modern.
 *
 * Take A of the two drafts in `review-desk/drafts/champion-lore.md` for now;
 * the owner's pick replaces one line per champion. At most
 * {@link STORY_MAX_WORDS} words and 4-6 sentences each (championStories.test.ts).
 */

export const STORY_MAX_WORDS = 110;

/** By champion id (`G1`..`G5`, `G7`). */
export const CHAMPION_STORIES: Readonly<Record<string, string>> = {
  // Gorgo
  G1: "Long ago, a great ape climbed onto a black rock in the middle of the sea to watch a storm, and the storm never ended. For a hundred years it spun around him, deep inside the Bermuda Triangle, and every ship that came near was pulled under. Gorgo grew up inside that storm, fighting whatever the deep sea sent up, until his hide was as thick as a ship's hull. When the sky finally cleared, sailors found him sitting on a pile of broken masts, waiting. Nothing they fired at him left a mark.",
  // Drull
  G2: "Deep under a burning mountain, melted rock cooled into red glass as sharp as knives. In the middle of it lay an egg with two hearts beating inside. Drull hatched with two heads, and each head was born hungry: one to crush, the other to tear. As he grew, the red obsidian stuck to his skin and hardened into scales that no blade could cut. On the day both heads finally agreed on something, the mountain split open, and Drull walked out to find something worth destroying.",
  // Fomor
  G3: "In the cold northern isles, fishermen once left gifts for a small green frog that lived in the marsh behind their village. One winter the sea froze, the boats were trapped and the people began to starve. The frog leapt into the storm that had trapped them and swallowed it whole. It came back huge, with wings like torn gray sky and a croak that shook every island. The people named it the Flying Frog of Death, and Fomor still guards those who march beside it, making their skin tough as armor and their legs quick as the wind.",
  // Korath
  G4: "Far below the ground lies Inferno, and at its very bottom are the magma pits, where rock is so hot it flows like water. For a thousand years the pits boiled with nothing alive in them. Then one night the magma rose up and did not sink back down. Its outside cooled into a massive body of black stone, but its core kept burning. That was how Korath was spawned, and whatever stands in his way is crushed by his weight or melted by the fire inside him.",
  // Krallen
  G5: "Krallen was born in the blood-soaked grasslands of southeast Asia, where the grass grows taller than a man and every animal is either a hunter or a meal. From the very first day, Krallen chose to be the hunter. Floods came, then months of burning drought, and the young beast learned to live through both, drinking from mud and waiting in the heat. Other hunters would eat and then rest. Krallen never rested, because a full belly only meant it was time to find the next kill.",
  // Krampus
  G7: "At the top of the Frozen Wasteland stands the Ice Throne, carved from a glacier so old it remembers the first winter. Krampus was its prize, bound to the throne by frost for longer than anyone can count. Every warrior who came to claim him froze solid before reaching the steps. At last one challenger climbed all the way up and won, and Krampus left the throne for the first time. He walks free now, but the cold walks with him: enemies near him slow and shiver, and towers he strikes turn to ice.",
};

/** The champion's story, or null for an id with none. */
export const championStory = (id: string): string | null =>
  CHAMPION_STORIES[id] ?? null;
