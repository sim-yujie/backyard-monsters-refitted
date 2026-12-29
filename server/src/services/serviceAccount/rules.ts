import { z } from "zod";

import { caseShape } from "../cases/answer.js";

/**
 * What Claude answers about a bug report from the game: a kind and a note
 * from here, and the cause, the repair and the draft of `cases/answer.ts`.
 * It is only ever shown to the owner (owner, 29 Dec 2026: nothing reaches a
 * player without their press).
 */

export const CATEGORIES = [
  "bug",
  "needs_info",
  "idea",
  "account",
  "purchase_or_shiny",
  "another_player",
  "angry_or_abusive",
  "other",
] as const;
export type Category = (typeof CATEGORIES)[number];

/** `known_bug` stands on reports sorted before 30 Dec 2026. */
export const CATEGORY_WORDS: Readonly<Record<Category | "known_bug", string>> = {
  bug: "a bug",
  known_bug: "a bug we know",
  needs_info: "a bug, but we need to know more",
  idea: "an idea",
  account: "about an account",
  purchase_or_shiny: "about a purchase or Shiny",
  another_player: "about another player",
  angry_or_abusive: "angry or abusive",
  other: "something else",
};

/** The longest note kept from an answer. */
export const NOTE_MAX = 300;

export const answerSchema = z.object({
  category: z.enum(CATEGORIES),
  sure: z.boolean(),
  needs_picture: z.boolean(),
  note: z.string(),
  ...caseShape,
});
export type Answer = z.infer<typeof answerSchema>;

/** One line of plain text, cut to {@link NOTE_MAX}. */
export const cleanNote = (raw: string): string =>
  raw
    .replace(/[\p{Cc}\p{Cf}\s]+/gu, " ")
    .trim()
    .slice(0, NOTE_MAX);
