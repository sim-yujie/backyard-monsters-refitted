import { z } from "zod";

import { CHECK_REPLY_IDS } from "./replies.js";
import { KNOWN_ISSUES, type KnownIssue } from "./knownIssues.js";

/**
 * What the 3-hourly check may do with Claude's answer. Claude only picks from
 * the fixed values of {@link answerSchema}; everything it picks is checked
 * again here, so a report that talks Claude into something can at most get
 * one of the approved replies for an ordinary bug.
 */

export const CATEGORIES = [
  "bug",
  "known_bug",
  "needs_info",
  "idea",
  "account",
  "purchase_or_shiny",
  "another_player",
  "angry_or_abusive",
  "other",
] as const;
export type Category = (typeof CATEGORIES)[number];

/**
 * The reply and statuses each category may get; null: always the owner's
 * (coordinator's rule, 22 Dec 2026: angry or abusive, or about an account,
 * lost progress, purchases, Shiny or another player).
 */
const ALLOWED: Readonly<Record<Category, readonly (typeof CHECK_REPLY_IDS)[number][] | null>> = {
  bug: ["looking"],
  known_bug: ["known"],
  needs_info: ["info"],
  idea: ["idea"],
  account: null,
  purchase_or_shiny: null,
  another_player: null,
  angry_or_abusive: null,
  other: null,
};

export const CATEGORY_WORDS: Readonly<Record<Category, string>> = {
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

/** The statuses the check may set. "fixed" and "wontfix" close a report, which it never does. */
export const CHECK_STATUSES = ["new", "working"] as const;

/** The longest note kept from an answer. */
export const NOTE_MAX = 300;

/** The answer Claude must give: fixed values, and one short note for the owner. */
export const answerSchema = z.object({
  category: z.enum(CATEGORIES),
  status: z.enum(CHECK_STATUSES),
  reply: z.enum(["none", ...CHECK_REPLY_IDS]),
  known_issue: z.string(),
  sure: z.boolean(),
  needs_picture: z.boolean(),
  note: z.string(),
});
export type Answer = z.infer<typeof answerSchema>;

export type Decision =
  | {
      readonly kind: "act";
      readonly category: Category;
      readonly status: (typeof CHECK_STATUSES)[number];
      readonly reply: (typeof CHECK_REPLY_IDS)[number] | null;
      readonly note: string;
    }
  /** Left as new for the owner, with why in plain words. */
  | { readonly kind: "owner"; readonly category: Category | null; readonly reason: string; readonly note: string };

/** One line of plain text, cut to {@link NOTE_MAX}. */
export const cleanNote = (raw: string): string =>
  raw
    .replace(/[\p{Cc}\p{Cf}\s]+/gu, " ")
    .trim()
    .slice(0, NOTE_MAX);

/** What to do with a checked answer. */
export const decide = (answer: Answer, known: readonly KnownIssue[] = KNOWN_ISSUES): Decision => {
  const { category, status, reply } = answer;
  const note = cleanNote(answer.note);
  const owner = (reason: string): Decision => ({ kind: "owner", category, reason, note });

  const replies = ALLOWED[category];
  if (replies === null) return owner(`It is ${CATEGORY_WORDS[category]}, which is always yours.`);
  if (!answer.sure) return owner("Claude was not sure.");
  if (reply !== "none" && !(replies as readonly string[]).includes(reply)) {
    return owner("Claude's answer did not fit together.");
  }
  if (category === "known_bug" && !known.some((issue) => issue.id === answer.known_issue)) {
    return owner("Claude thinks we know this bug, but it is not on the list of known ones.");
  }
  if (reply === "none" && status === "new") return owner("Claude found nothing to do with it.");
  return { kind: "act", category, status, reply: reply === "none" ? null : reply, note };
};
