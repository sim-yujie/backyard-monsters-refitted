/**
 * The standard replies the service account may send (owner, 22 Dec 2026).
 * The owner approves each wording on the Review Desk; until then `approved`
 * stays false and the reply cannot be sent by anyone but the owner.
 *
 * To put a final text in: replace `text`, set `approved: true`. A text that
 * still says PLACEHOLDER is refused whatever `approved` says.
 */

/** The mail's limit on one message (`supportMail.ts`, `MAX_TEAM_TEXT`), kept here so this file imports nothing. */
export const REPLY_MAX = 580;

export const REPLIES = {
  looking: {
    name: "We are looking into it",
    text: "PLACEHOLDER (not approved): thank you for the report, we are looking into it.",
    approved: false,
  },
  info: {
    name: "Please tell us more",
    text: "PLACEHOLDER (not approved): thank you for the report, please tell us what you did just before it happened.",
    approved: false,
  },
  known: {
    name: "We know about this one",
    text: "PLACEHOLDER (not approved): thank you for the report, we know about this problem and are working on it.",
    approved: false,
  },
  fixed: {
    name: "This is fixed",
    text: "PLACEHOLDER (not approved): the problem you reported is fixed in the latest version.",
    approved: false,
  },
  idea: {
    name: "Thanks for the idea",
    text: "PLACEHOLDER (not approved): thank you for the idea, we have written it down.",
    approved: false,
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
