import type { TicketChange, TicketStatus } from "./api";
import { statusWord } from "./format";

/** The service account in a ticket's history (server `SERVICE_ACCOUNT_ID`). */
const SERVICE_ACCOUNT_ID = -2;

/** The words for one change in a report's history, on both dashboards. `word`: what a status is called there. */
export const changeText = (change: TicketChange, player: number | null = null, word: (status: TicketStatus) => string = statusWord): string => {
  const parts: string[] =
    change.by === SERVICE_ACCOUNT_ID
      ? ["Service account"]
      : change.by !== null && change.by === player && change.status?.to === "working"
        ? ["Opened again by the player's answer"]
        : [];
  if (change.status) {
    parts.push(
      change.status.from
        ? `Status: ${word(change.status.from)} → ${word(change.status.to)}`
        : `Status: ${word(change.status.to)}`,
    );
  }
  if (change.notes !== null)
    parts.push(change.notes ? `Notes: ${change.notes}` : "Notes cleared");
  return parts.join(" · ") || "Changed";
};
