import type { ReplaySummary } from "../user/checkReplayStore.js";

/**
 * The Suspicious play report's "Robot-like cursor in bot checks" list (owner's
 * grilling, 14 Dec 2026, beta 12): the players whose picture check answers
 * that day scored robot-like (`user/cursorScore.ts`), one row each, the worst
 * answer's reasons first, with the replays to open. Record only: nothing
 * acts on it.
 */

/** Replays linked per player, at most. */
export const ROBOT_REPLAYS_LINKED = 5;

export interface ScanRobotCursor {
  readonly userid: number;
  readonly check: "robotCursor";
  readonly why: string;
  /** The worst score that day. */
  readonly score: number;
  /** The robot-like answers' replay ids, worst first. */
  readonly replays: number[];
}

/** One row per player, worst first. `rows` are the day's robot-like answers. */
export const robotCursorFlags = (rows: readonly ReplaySummary[]): ScanRobotCursor[] => {
  const per = new Map<number, ReplaySummary[]>();
  for (const row of rows) per.set(row.userid, [...(per.get(row.userid) ?? []), row]);
  return [...per]
    .map(([userid, answers]) => {
      const sorted = [...answers].sort((a, b) => (b.score ?? 0) - (a.score ?? 0) || b.id - a.id);
      const worst = sorted[0]!;
      const more = sorted.length > 1 ? ` (${sorted.length} answers like this that day)` : "";
      return {
        userid,
        check: "robotCursor" as const,
        why: `robot-like cursor in bot check: ${worst.reasons || "no reason kept"}. Score ${worst.score}${more}.`,
        score: worst.score ?? 0,
        replays: sorted.slice(0, ROBOT_REPLAYS_LINKED).map((row) => row.id),
      };
    })
    .sort((a, b) => b.score - a.score || b.replays.length - a.replays.length || a.userid - b.userid);
};
