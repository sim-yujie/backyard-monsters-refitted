import { AWAY_SECONDS, JOIN_SECONDS, KEPT_FOR_ATTACKS, STALE_SECONDS } from "../../config/RadioTowerConfig.js";
import { localTime, quietUntil, type QuietHours } from "./quiet.js";
import { messageText, type AlertRow } from "./words.js";

/** What becomes of one player's waiting alerts now. Pure (docs/design/radio-tower.md, step 3). */

export interface DecideInput {
  readonly now: number;
  /** Oldest first. */
  readonly alerts: readonly AlertRow[];
  readonly kinds: readonly string[];
  readonly daily: number;
  readonly quiet: QuietHours;
  readonly tz: string;
  readonly day: string | null;
  readonly dayCount: number;
  readonly attackSentAt: number | null;
  /** The last sign of the player's game, or null for none known. */
  readonly seenAt: number | null;
  readonly gameUrl: string;
}

export type Decision =
  /** Nothing left to tell. */
  | { readonly do: "drop" }
  /** `drop` these, ask again at `until`. */
  | { readonly do: "wait"; readonly until: number; readonly drop: readonly number[] }
  | { readonly do: "send"; readonly content: string; readonly attack: boolean; readonly day: string; readonly dayCount: number };

export const decide = (input: DecideInput): Decision => {
  const { now, kinds, daily, quiet, tz, attackSentAt, seenAt } = input;
  const alerts = input.alerts.filter(
    (alert) =>
      kinds.includes(alert.kind) &&
      alert.at > (seenAt ?? 0) &&
      alert.due_at > now - STALE_SECONDS &&
      now < ((alert.detail as { until?: number }).until ?? Infinity)
  );
  if (alerts.length === 0) return { do: "drop" };
  const kept = new Set(alerts.map((alert) => alert.id));
  const drop = input.alerts.filter((alert) => !kept.has(alert.id)).map((alert) => alert.id);
  const wait = (until: number): Decision => ({ do: "wait", until, drop });

  // Perhaps still in the game: the next sign of it says whether they saw this.
  if (seenAt !== null && now - seenAt < AWAY_SECONDS) return wait(seenAt + AWAY_SECONDS);
  const quietEnd = quietUntil(now, quiet, tz);
  if (quietEnd !== null) return wait(quietEnd);

  const attack = alerts.some((alert) => alert.kind === "attacks");
  const joinedUntil = (attackSentAt ?? 0) + JOIN_SECONDS;
  if (joinedUntil > now) return wait(joinedUntil);
  const nextDue = Math.min(...alerts.map((alert) => alert.due_at));
  // What was due is gone (seen, or of a kind now off); the rest has its own time.
  if (nextDue > now) return wait(nextDue);

  const { day } = localTime(now, tz);
  const sent = input.day === day ? input.dayCount : 0;
  const reserve = kinds.includes("attacks") ? (KEPT_FOR_ATTACKS[daily] ?? 0) : 0;
  if (sent >= (attack ? daily : daily - reserve)) return { do: "drop" };
  const after = sent + 1;
  const last = after >= daily ? ({ kind: "all", daily } as const) : reserve > 0 && after === daily - reserve ? ({ kind: "others", daily } as const) : null;
  // Only quiet hours hold news back this much longer than the 30 minutes.
  const held = quiet.on && alerts.some((alert) => quietUntil(alert.at, quiet, tz) !== null);
  return { do: "send", content: messageText(alerts, input.gameUrl, { quiet: held, last }), attack, day, dayCount: after };
};
