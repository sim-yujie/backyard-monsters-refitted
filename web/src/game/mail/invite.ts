import type { OffsetCell } from "@/game/HexGrid";
import { dayText, type MailItem, type MessageInvite, type ThreadTruce } from "./mailbox";
import { spanText } from "./truce";
import {
  INVITE_PRICE,
  invitedMovePrice,
  movePriceText,
  type MovePayment,
  type MovePrice,
} from "@/game/maproom/rules/movePrice";

/**
 * An invitation to move and what the mailbox says about it (#205). Pure:
 * the window that shows the message draws it, with these words and prices.
 *
 * A player invites another to move their main yard onto one of their own
 * outposts (Flash's `migraterequest`). The one invited accepts and their main
 * yard replaces the outpost, whose buildings and monsters are lost; or they
 * decline. Both pay a share, each choosing resources or Shiny
 * (`game/maproom/rules/movePrice.ts`), the one who invited when sending. On
 * one sent before both paid, the invited player alone pays. The one who
 * invited may withdraw it while it waits. It lapses after 7 days unanswered,
 * and is void once the outpost changes hands. The server keeps it as the
 * request message's `migratestate` and says when it lapses (`migrateexpire`)
 * (`server/src/services/mail/inviteRules.ts`).
 */

/** How long an invitation waits for its answer, in days. */
export const INVITE_DAYS = 7;

/** Flash's own words: `invite_subject`, `invite_body`, `invite_revoke`. */
export const INVITE_SUBJECT = "Let's Join Forces";
export const INVITE_TEXT = "Move your main yard next to mine and we can work together to dominate the world map!";
export const INVITE_WITHDRAW_TEXT = "Never mind.";

/** What the inviter confirms when sending (the owner's words, 2026-09-30). */
export const INVITE_WARNING = "If they accept, this outpost and everything on it is replaced by their yard.";

export type InviteState = "pending" | "accepted" | "declined" | "withdrawn" | "lapsed" | "void";

export type InviteTone = "info" | "good" | "bad" | "muted";

/** An invitation's card: its state, what it means, and what the player may do. */
export interface InviteCard {
  readonly state: InviteState;
  readonly label: string;
  readonly tone: InviteTone;
  readonly detail: string;
  /** The player was invited and it waits: Accept, Decline, View on map. */
  readonly canAnswer: boolean;
  /** The player invited and it waits: Withdraw. */
  readonly canWithdraw: boolean;
}

/** Where an invitation stands now, or null for none. A waiting one past its lapse reads as lapsed. */
export const inviteState = (invite: ThreadTruce | null, now: number): InviteState | null => {
  if (!invite) return null;
  switch (invite.status) {
    case "requested":
      return invite.until !== null && now >= invite.until ? "lapsed" : "pending";
    case "accepted":
      return "accepted";
    case "rejected":
      return "declined";
    case "revoked":
      return "withdrawn";
    case "expired":
      return "lapsed";
    case "void":
      return "void";
    default:
      return null;
  }
};

/** The message the thread's invitation belongs to: its last one, or -1. */
export const inviteIndex = (items: readonly MailItem[]): number => {
  for (let index = items.length - 1; index >= 0; index -= 1) {
    if (items[index]!.type === "migraterequest") return index;
  }
  return -1;
};

const LABELS: Readonly<Record<InviteState, { label: string; tone: InviteTone; tag: string }>> = {
  pending: { label: "Waiting", tone: "info", tag: "Move invitation" },
  accepted: { label: "Accepted", tone: "good", tag: "Move accepted" },
  declined: { label: "Declined", tone: "bad", tag: "Move declined" },
  withdrawn: { label: "Withdrawn", tone: "muted", tag: "Move withdrawn" },
  lapsed: { label: "Lapsed", tone: "muted", tag: "Move invitation lapsed" },
  void: { label: "Void", tone: "muted", tag: "Move invitation void" },
};

/** The thread list's tag for a thread's invitation. */
export const inviteTag = (state: InviteState): { label: string; tone: InviteTone } => ({
  label: LABELS[state].tag,
  tone: LABELS[state].tone,
});

/** "(241, 208)", or "" when the cell is not known. */
const at = (cell: OffsetCell | null): string => (cell ? ` at (${cell.col}, ${cell.row})` : "");

/** How an invitation is paid: by both or by the invited player alone, and the sender's way. */
export type InviteDeal = Pick<MessageInvite, "shared" | "hostShiny">;

/** "15,000,000 of each resource or 750 Shiny". */
const eitherPrice = (price: MovePrice): string =>
  `${movePriceText(price.resources)} or ${movePriceText(price.shiny, "shiny")}`;

/** Accept's second step: its state, over the two prices. */
export const INVITE_PAY_STATE = "Choose how to pay";

/** Accept's second step: the button that pays one way and moves, "15M of each" or "750 Shiny". */
export const invitePayLabel = (price: MovePrice, payment: MovePayment): string =>
  payment === "shiny" ? movePriceText(price.shiny, "shiny") : `${price.resources / 1_000_000}M of each`;

/** Accept's second step: what happens and the price, above the buttons that pay it. */
export const invitePayDetail = (
  price: MovePrice,
  shared: boolean,
  otherName: string,
  cell: OffsetCell | null,
  shinyLocked: boolean,
): string =>
  `Your main yard moves${cell ? ` to (${cell.col}, ${cell.row})` : ""} at once, for ` +
  `${shinyLocked ? `${movePriceText(price.resources)} (your Shiny is locked)` : eitherPrice(price)}. ` +
  (shared ? `${otherName} pays their own share. ` : "") +
  "Your outposts stay yours, and wild monsters claim your old spot. It cannot be undone.";

/** The form that sends an invitation: what it does, under the price. */
export const INVITE_ABOUT =
  "You each pay your own share, and only when they accept. " +
  `They have ${INVITE_DAYS} days to answer, and you can withdraw it until then.`;

/** What the one who invited pays, as a clause of their card; "" when nothing. */
const hostPays = ({ shared, hostShiny }: InviteDeal): string => {
  if (!shared) return "";
  const payment: MovePayment = hostShiny ? "shiny" : "resources";
  return `, and you pay ${movePriceText(INVITE_PRICE[payment], payment)}`;
};

/**
 * The card on a thread's invitation. `mine` when the player sent it;
 * `otherName` is the other player; `deal` what it costs the reader.
 */
export const inviteCard = (
  state: InviteState,
  until: number | null,
  mine: boolean,
  otherName: string,
  cell: OffsetCell | null,
  now: number,
  deal: InviteDeal,
): InviteCard => {
  const when = until === null ? "" : ` ${dayText(until)} (${spanText(until - now)} left)`;
  let detail: string;
  switch (state) {
    case "pending":
      detail = mine
        ? `Waiting for ${otherName} to answer. If they accept, your outpost${at(cell)} and everything on it is ` +
          `replaced by their yard${hostPays(deal)}.` +
          `${until === null ? "" : ` It lapses on${when}.`}`
        : `${otherName} invites you to move your main yard onto their outpost${at(cell)}, for ` +
          eitherPrice(invitedMovePrice(deal.shared)) +
          `${deal.shared ? `. ${otherName} pays their own share` : ""}. Your outposts stay yours, and wild ` +
          `monsters claim your old spot.${until === null ? "" : ` Answer by${when}.`}`;
      break;
    case "accepted":
      detail = mine
        ? `${otherName} moved their main yard onto your outpost${at(cell)}.`
        : `You moved your main yard${cell ? ` to (${cell.col}, ${cell.row})` : ""}.`;
      break;
    case "declined":
      detail = mine ? `${otherName} declined. The outpost stays yours.` : "You declined the invitation.";
      break;
    case "withdrawn":
      detail = mine ? "You withdrew the invitation." : `${otherName} withdrew the invitation.`;
      break;
    case "lapsed":
      detail = `No answer came${until === null ? "" : ` by ${dayText(until)}`}, so the invitation lapsed.`;
      break;
    case "void":
      detail = `The outpost${at(cell)} changed hands, so the invitation is void.`;
      break;
  }
  const { label, tone } = LABELS[state];
  return {
    state,
    label,
    tone,
    detail,
    canAnswer: state === "pending" && !mine,
    canWithdraw: state === "pending" && mine,
  };
};
