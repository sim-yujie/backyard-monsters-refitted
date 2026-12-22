import { describe, expect, it } from "vitest";
import { INFERNO_LISTED_MONSTERS, LISTED_MONSTERS } from "./monsterCatalogue";
import { MONSTER_STORIES, monsterStory } from "./monsterStories";

/** The owner edits the texts freely: check their shape here, never their wording. */
const MIN_WORDS = 50;
const MAX_WORDS = 90;

const listed = [...LISTED_MONSTERS, ...INFERNO_LISTED_MONSTERS];
const words = (text: string): number => text.trim().split(/\s+/).length;

describe("monsterStories", () => {
  it("has a story for every monster of both Lockers and no others", () => {
    expect(Object.keys(MONSTER_STORIES).sort()).toEqual(listed.map((monster) => monster.id).sort());
    // Slimeattikus Mini is never listed.
    expect(monsterStory("C18")).toBeNull();
  });

  it.each(listed.map((monster) => [monster.name, monster.id] as const))(
    "%s: 50 to 90 words, no em dash",
    (_name, id) => {
      const story = monsterStory(id) ?? "";
      expect(words(story)).toBeGreaterThanOrEqual(MIN_WORDS);
      expect(words(story)).toBeLessThanOrEqual(MAX_WORDS);
      expect(story).not.toContain("—");
    },
  );
});
