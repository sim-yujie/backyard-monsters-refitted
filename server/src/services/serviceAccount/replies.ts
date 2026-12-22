/**
 * The standard replies the service account may send (owner, 22 Dec 2026).
 * The owner approved all five wordings on 22 Dec 2026. A changed or new
 * wording goes to the owner first: until then `approved` is false and the
 * service account cannot send it. A text that
 * still says PLACEHOLDER is refused whatever `approved` says.
 */

/** The mail's limit on one message (`supportMail.ts`, `MAX_TEAM_TEXT`), kept here so this file imports nothing. */
export const REPLY_MAX = 580;

export const REPLIES = {
  looking: {
    name: "We are looking into it",
    text: "Thanks for the report. We're looking into it.",
    approved: true,
  },
  info: {
    name: "Please tell us more",
    text: "Thanks for the report. We couldn't tell what went wrong. Which building or screen was it, and what did you tap just before? A screenshot helps.",
    approved: true,
  },
  known: {
    name: "We know about this one",
    text: "Thanks for the report. We know about this one and it's on our list.",
    approved: true,
  },
  fixed: {
    name: "This is fixed",
    text: "This is fixed in the latest patch. Reload the game to get it. If it still happens, reply here.",
    approved: true,
  },
  idea: {
    name: "Thanks for the idea",
    text: "Thanks for the idea. We've noted it down. We can't promise if or when it gets added.",
    approved: true,
  },
} as const satisfies Record<string, Reply>;

export interface Reply {
  readonly name: string;
  readonly text: string;
  readonly approved: boolean;
}

export type ReplyId = keyof typeof REPLIES;
export type ReplyBook = Readonly<Record<ReplyId, Reply>>;

export const REPLY_IDS = Object.keys(REPLIES) as ReplyId[];

export const isReplyId = (value: unknown): value is ReplyId =>
  typeof value === "string" && (REPLY_IDS as string[]).includes(value);

/** The replies the 3-hourly check may choose: never "fixed", which only follows a live patch. */
export const CHECK_REPLY_IDS = ["looking", "info", "known", "idea"] as const satisfies readonly ReplyId[];

/** Whether a reply may go to a player: approved, really written, and short enough for the mail. */
export const canSend = (reply: Reply): boolean =>
  reply.approved && reply.text.trim() !== "" && reply.text.length <= REPLY_MAX && !/placeholder/i.test(reply.text);
