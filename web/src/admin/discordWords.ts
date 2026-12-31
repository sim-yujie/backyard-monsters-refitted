import { h, type Child } from "./dom";

/** What both dashboards say about Discord's tickets and suggestions, without either's styles. */

export type OtherKind = "ban_appeal" | "payment" | "account" | "player_report" | "question" | "other";

export const KIND_WORDS: Readonly<Record<OtherKind, string>> = {
  ban_appeal: "Ban or mute",
  payment: "Payment",
  account: "Account",
  player_report: "About a player",
  question: "Question",
  other: "Other",
};

/** Only Discord's own address becomes a link. */
export const isDiscordAddress = (url: string | null): url is string => url !== null && /^https:\/\/discord\.com\/channels\/\d+\/\d+$/.test(url);

export const discordLink = (url: string | null, words: Child, cls = "discord-link"): HTMLElement =>
  isDiscordAddress(url)
    ? h("a", { class: cls, attrs: { href: url, target: "_blank", rel: "noopener noreferrer" } }, words, h("span", { class: "sr-only" }, " (opens Discord)"))
    : h("span", { class: cls }, words);

export const STATUSES = ["under_review", "planned", "not_doing", "already_exists"] as const;
export type SuggestionStatus = (typeof STATUSES)[number];

/** The tags as the owner named them on Discord. */
export const STATUS_WORDS: Readonly<Record<SuggestionStatus, string>> = {
  under_review: "Under review",
  planned: "Planned",
  not_doing: "Not planned",
  already_exists: "Already exists",
};

/** What the owner can answer: a status, or Done. */
export const ANSWERS = [...STATUSES, "done"] as const;
export type IdeaAnswer = (typeof ANSWERS)[number];
export const ANSWER_WORDS: Readonly<Record<IdeaAnswer, string>> = { ...STATUS_WORDS, done: "Done" };
/** The answer a post has on Discord. */
export const answerOf = (post: { readonly status: SuggestionStatus | null; readonly done: boolean }): IdeaAnswer | null => (post.done ? "done" : post.status);
