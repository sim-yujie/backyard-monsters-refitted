import type { TicketChange } from "./api";
import { statusWord } from "./format";

/** The service account in a ticket's history (server `SERVICE_ACCOUNT_ID`). */
const SERVICE_ACCOUNT_ID = -2;

/** The words for one change in a report's history, on both dashboards. */
export const changeText = (change: TicketChange, player: number | null = null): string => {
  const parts: string[] =
    change.by === SERVICE_ACCOUNT_ID
      ? ["Service account"]
      : change.by !== null && change.by === player && change.status?.to === "working"
        ? ["Opened again by the player's answer"]
        : [];
  if (change.status) {
    parts.push(
      change.status.from
        ? `Status: ${statusWord(change.status.from)} → ${statusWord(change.status.to)}`
        : `Status: ${statusWord(change.status.to)}`,
    );
  }
  if (change.notes !== null)
    parts.push(change.notes ? `Notes: ${change.notes}` : "Notes cleared");
  return parts.join(" · ") || "Changed";
};
