import { AWAY_SECONDS, JOIN_SECONDS, KEPT_FOR_ATTACKS } from "../../config/RadioTowerConfig.js";
import { countOne, quietUntil, sentIn, wasQuiet, type Budget, type QuietHours } from "./quiet.js";
import { messageText, type AlertRow } from "./words.js";

/**
 * What becomes of one player's news now. Pure (docs/design/radio-tower.md,
 * step 3). Asked when waiting alerts are due, and again (`leaving`) just
 * before each try to send the message made of them.
 */

export interface DecideInput {
  readonly now: number;
  /** Oldest first. */
  readonly alerts: readonly AlertRow[];
  readonly kinds: readonly string[];
  readonly daily: number;
  readonly quiet: QuietHours;
  readonly tz: string;
  readonly budget: Budget;
  readonly attackSentAt: number | null;
  /** News from before this is none (`radio_tower.since`). */
  readonly since: number;
  /** The last sign of the player's game, or null for none known. */
  readonly seenAt: number | null;
  readonly gameUrl: string;
  /** Already a message on its way: its 30 minutes are over. */
  readonly leaving?: boolean;
}

export type Decision =
  /** Nothing left to tell. */
  | { readonly do: "drop" }
  /** Only `alerts` are left; ask again at `until`. */
  | { readonly do: "wait"; readonly until: number; readonly alerts: readonly AlertRow[] }
  | { readonly do: "send"; readonly alerts: readonly AlertRow[]; readonly content: string; readonly attack: boolean; readonly budget: Budget };

export const decide = (input: DecideInput): Decision => {
  const { now, kinds, daily, quiet, tz, attackSentAt, seenAt, leaving = false } = input;
  const alerts = input.alerts.filter(
    (alert) =>
      kinds.includes(alert.kind) &&
      alert.at >= input.since &&
      alert.at > (seenAt ?? 0) &&
      now < alert.expires_at &&
      now < ((alert.detail as { until?: number }).until ?? Infinity)
  );
  if (alerts.length === 0) return { do: "drop" };
  const wait = (until: number): Decision => ({ do: "wait", until, alerts });

  // Perhaps still in the game: the next sign of it says whether they saw this.
  if (seenAt !== null && now - seenAt < AWAY_SECONDS) return wait(seenAt + AWAY_SECONDS);
  const quietEnd = quietUntil(now, quiet, tz);
  if (quietEnd !== null) return wait(quietEnd);

  if (!leaving) {
    const joinedUntil = (attackSentAt ?? 0) + JOIN_SECONDS;
    if (joinedUntil > now) return wait(joinedUntil);
    const nextDue = Math.min(...alerts.map((alert) => alert.due_at));
    // What was due is gone (seen, or of a kind now off); the rest has its own time.
    if (nextDue > now) return wait(nextDue);
  }

  const attack = alerts.some((alert) => alert.kind === "attacks");
  const reserve = kinds.includes("attacks") ? (KEPT_FOR_ATTACKS[daily] ?? 0) : 0;
  if (sentIn(input.budget, now) >= (attack ? daily : daily - reserve)) return { do: "drop" };
  const budget = countOne(input.budget, now, tz);
  const last =
    budget.count >= daily ? ({ kind: "all", daily } as const) : reserve > 0 && budget.count === daily - reserve ? ({ kind: "others", daily } as const) : null;
  const held = alerts.some((alert) => wasQuiet(alert.at, now, quiet, tz));
  return { do: "send", alerts, content: messageText(alerts, input.gameUrl, { quiet: held, last }), attack, budget };
};
