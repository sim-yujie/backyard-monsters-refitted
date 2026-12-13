/**
 * Each champion's story, shown in the Champion Cage's Story view
 * (`ChampionPanel.ts`, owner 13 Dec 2026, beta 12): dark and epic, stand-alone,
 * built on the champion's Flash line (`championCatalogue.ts` `description`).
 * Same text in Classic and Modern.
 *
 * Owner's picks (desk champion-lore1, 13 Dec): Gorgo take B (found on an
 * island in the Bermuda Triangle), Drull A, Korath B, Krallen A (hunts for
 * sport). Fomor and Krampus were rewritten in round 2 (Fomor leans into the
 * Flying Frog of Death; Krampus is set in the real Alps, not the Ice Throne);
 * their take A is shown until the owner picks from
 * `review-desk/drafts/champion-lore.md`. At most {@link STORY_MAX_WORDS} words
 * and 4-6 sentences each (championStories.test.ts).
 */

export const STORY_MAX_WORDS = 110;

/** By champion id (`G1`..`G5`, `G7`). */
export const CHAMPION_STORIES: Readonly<Record<string, string>> = {
  // Gorgo
  G1: "Sailors who cross the Bermuda Triangle still tell of the night every compass on board pointed at a small island that was on no map. They rowed ashore and found a giant ape sitting on its black rocks, as if he had been waiting for them. Cannonballs bounced off his chest, and lightning struck him twice without making him blink. The sailors believe he was guarding something buried under that island, and that he never let anything get past him. When Gorgo walks into battle now, he fights the same way: in front, taking every blow, refusing to fall.",
  // Drull
  G2: "Deep under a burning mountain, melted rock cooled into red glass as sharp as knives. In the middle of it lay an egg with two hearts beating inside. Drull hatched with two heads, and each head was born hungry: one to crush, the other to tear. As he grew, the red obsidian stuck to his skin and hardened into scales that no blade could cut. On the day both heads finally agreed on something, the mountain split open, and Drull walked out to find something worth destroying.",
  // Fomor
  G3: "In the northern isles, the dead were once laid on a black rock by the sea, and every night something came out of the fog to take them. The islanders never saw it, only heard a wet croak and the slow beat of huge wings. One night the fog lifted, and there it was: a giant frog with gray wings of stretched skin, pale as a drowned man. They named it the Flying Frog of Death, and no one went near the rock again. Only monsters dare to march beside Fomor, and its shadow makes their hides hard as armor and their legs fast as the wind.",
  // Korath
  G4: "The miners of the deep tell of a tunnel that went too far. They broke through into the magma pits of Inferno, and the heat that poured out of the hole had a heartbeat. Korath climbed out after it, a hill of stone with fire glowing through every crack. The miners ran, and the tunnel melted shut behind them as he passed. They say that when the ground shakes for no reason, it is Korath turning over in his sleep, and that his fiery core is still getting hotter.",
  // Krallen
  G5: "Krallen was born in the blood-soaked grasslands of southeast Asia, where the grass grows taller than a man and every animal is either a hunter or a meal. From the very first day, Krallen chose to be the hunter. Floods came, then months of burning drought, and the young beast learned to live through both, drinking from mud and waiting in the heat. Other hunters kill because they are hungry, but Krallen kills for the thrill of the hunt and leaves the meat to rot in the grass. Even with a full belly, Krallen thinks only of the next kill.",
  // Krampus
  G7: "High in the Austrian Alps, above the Gastein valley near Salzburg, there is a pass where the snow never melts, even in summer. Long ago a goat herder was lost there in a winter storm, and in spring the village found only his staff and a trail of black hoofprints going up the mountain. Every winter after that, something with horns and chains came down in the dark, and cattle froze solid wherever it passed. The villagers named it Krampus. The cold follows him into every fight: enemy monsters near him slow and shiver, and towers he strikes turn to ice.",
};

/** The champion's story, or null for an id with none. */
export const championStory = (id: string): string | null =>
  CHAMPION_STORIES[id] ?? null;
