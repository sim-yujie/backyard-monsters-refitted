import type { SuggestionStatus } from "./claude.js";
import type { DiscordTag } from "./types.js";

/**
 * The owner's status tags on #suggestions, found by name whatever the
 * capitals or signs around them. A tag like "Done" says the game has it now;
 * the owner's Done puts it on. Every other tag is a category.
 */

export const STATUS_TAGS: Readonly<Record<SuggestionStatus, string>> = {
  not_doing: "Not planned",
  already_exists: "Already exists",
  planned: "Planned",
  under_review: "Under review",
};

export const CATEGORY_NAMES = { none: "none" } as const;

const bare = (name: string): string => name.toLowerCase().replace(/[^a-z]/g, "");
const BY_NAME = new Map(Object.entries(STATUS_TAGS).map(([status, name]) => [bare(name), status as SuggestionStatus]));
// Another word for "Not planned".
BY_NAME.set("notdoing", "not_doing");

export const statusOfTag = (tag: DiscordTag): SuggestionStatus | null => BY_NAME.get(bare(tag.name)) ?? null;

const DONE = new Set(["done", "implemented", "completed", "complete", "finished", "added", "shipped", "released", "live", "ingame", "fixed"]);
export const isDoneTag = (tag: DiscordTag): boolean => DONE.has(bare(tag.name));

/** What the owner can answer: a status, or Done (30 Dec 2026). */
export type IdeaAnswer = SuggestionStatus | "done";
export const IDEA_ANSWERS: readonly IdeaAnswer[] = ["under_review", "planned", "not_doing", "already_exists", "done"];
export const isIdeaAnswer = (value: unknown): value is IdeaAnswer => (IDEA_ANSWERS as readonly unknown[]).includes(value);

/** The forum's tag for an answer; for Done the one called that, else one that means it. */
export const tagOfAnswer = (answer: IdeaAnswer, available: readonly DiscordTag[]): DiscordTag | undefined =>
  answer === "done" ? (available.find((tag) => bare(tag.name) === "done") ?? available.find(isDoneTag)) : available.find((tag) => statusOfTag(tag) === answer);

/** A post's tags without any answer: its topics. */
export const withoutAnswer = (applied: readonly string[], available: readonly DiscordTag[]): string[] => {
  const answers = new Set(available.filter((tag) => statusOfTag(tag) !== null || isDoneTag(tag)).map((tag) => tag.id));
  return applied.filter((id) => !answers.has(id));
};

/** What a post's tags say: the owner's status, if it has one, whether it is marked done, and its categories. */
export const readTags = (
  applied: readonly string[],
  available: readonly DiscordTag[]
): { readonly status: SuggestionStatus | null; readonly done: boolean; readonly category: string } => {
  const tags = applied.map((id) => available.find((tag) => tag.id === id)).filter((tag) => tag !== undefined);
  const statuses = tags.map(statusOfTag).filter((status) => status !== null);
  return {
    // With several, the most final one counts.
    status: (["already_exists", "not_doing", "planned", "under_review"] as const).find((status) => statuses.includes(status)) ?? null,
    done: tags.some(isDoneTag),
    category: tags
      .filter((tag) => statusOfTag(tag) === null && !isDoneTag(tag))
      .map((tag) => tag.name)
      .join(", "),
  };
};

/** The status tags the forum lacks, by the owner's names for them. */
export const missingStatusTags = (available: readonly DiscordTag[]): string[] => {
  const found = new Set(available.map(statusOfTag));
  return Object.entries(STATUS_TAGS)
    .filter(([status]) => !found.has(status as SuggestionStatus))
    .map(([, name]) => name);
};
