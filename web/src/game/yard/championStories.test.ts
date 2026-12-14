import { describe, expect, it } from "vitest";
import { CHAMPION_CATALOGUE } from "./championCatalogue";
import {
  CHAMPION_STORIES,
  championStory,
  STORY_MAX_WORDS,
} from "./championStories";

const words = (text: string): number => text.trim().split(/\s+/).length;
/** Sentences end in . ! or ? followed by a space or the end. */
const sentences = (text: string): number =>
  (text.trim().match(/[.!?](?=\s|$)/g) ?? []).length;

describe("championStories", () => {
  it("has a story for each of the six champions and no others", () => {
    expect(CHAMPION_CATALOGUE.map((entry) => entry.name)).toEqual([
      "Gorgo",
      "Drull",
      "Fomor",
      "Korath",
      "Krallen",
      "Krampus",
    ]);
    expect(Object.keys(CHAMPION_STORIES).sort()).toEqual(
      CHAMPION_CATALOGUE.map((entry) => entry.id).sort(),
    );
    for (const entry of CHAMPION_CATALOGUE)
      expect(championStory(entry.id), entry.name).toBeTruthy();
    expect(championStory("G6")).toBeNull();
  });

  it.each(CHAMPION_CATALOGUE.map((entry) => [entry.name, entry.id] as const))(
    "%s: 4-6 sentences, at most the word limit, and names the champion",
    (name, id) => {
      const story = championStory(id) ?? "";
      expect(words(story)).toBeLessThanOrEqual(STORY_MAX_WORDS);
      expect(sentences(story)).toBeGreaterThanOrEqual(4);
      expect(sentences(story)).toBeLessThanOrEqual(6);
      expect(story).toContain(name);
      // Plain text: no em dashes (player-posts rule) and no stray spaces.
      expect(story).not.toMatch(/[—–]|\s{2}|^\s|\s$/);
    },
  );

  it("keeps the facts each Flash line names, plus the owner's changes", () => {
    const places: Record<string, readonly string[]> = {
      G1: ["Bermuda Triangle", "ape", "island"],
      G2: ["red obsidian", "two heads"],
      G3: ["northern isles", "Flying Frog of Death", "birds go quiet", "hide like iron"],
      G4: ["magma pits", "Inferno"],
      G5: [
        "blood-soaked grasslands of southeast Asia",
        "next kill",
        "thrill of the hunt",
      ],
      // Owner, 13 Dec: Krampus is set in a real place (the Alps), not the
      // Flash line's Ice Throne; he still freezes towers.
      G7: ["Alps", "tower"],
    };
    for (const [id, facts] of Object.entries(places)) {
      for (const fact of facts) expect(championStory(id)).toContain(fact);
    }
    expect(championStory("G7")).not.toMatch(/Ice Throne|Frozen Wasteland/);
  });
});
