import type { FameGive, FameReason } from "@/api/fame";
import type { GameIconName } from "@/ui/gameIcon";

/**
 * Fame's words (beta 13, owner 22 Dec 2026): the four fixed reasons with a
 * painted icon each, and why it cannot be given now, short enough for a
 * greyed button. Pure.
 */

export interface FameReasonEntry {
  readonly id: FameReason;
  readonly label: string;
  readonly icon: GameIconName;
}

/** The server's reasons (`game-data/fame.ts`), in the order the window lists them. */
export const FAME_REASONS: readonly FameReasonEntry[] = [
  { id: "battle", label: "Helped me in battle", icon: "swords" },
  { id: "taught", label: "Taught me something", icon: "levelup" },
  { id: "trade", label: "Good trade", icon: "tradetax" },
  { id: "mate", label: "Great alliance mate", icon: "alliance" },
];

export const GIVE_FAME = "Give fame";

const DAY_S = 86_400;

/** The next Monday, 00:00 UTC, when a new fame can be given (server `services/fame/fame.ts`); unix seconds. */
export const nextFameWeek = (nowS: number = Date.now() / 1000): number => {
  const day = Math.floor(nowS / DAY_S);
  // 1 January 1970 was a Thursday.
  return (day + 7 - ((day + 3) % 7)) * DAY_S;
};

/**
 * Why fame cannot be given, for the greyed button. Days and dates are the
 * player's own clock's: the week starts on Monday 00:00 UTC, which is Sunday
 * evening in America.
 */
export const whyNoFame = (give: Extract<FameGive, { can: false }>, nowS: number = Date.now() / 1000): string => {
  switch (give.reason) {
    case "usedThisWeek": {
      const left = (give.nextAt ?? 0) - nowS;
      if (give.nextAt === undefined || left <= 0) return "Next fame Monday";
      if (left < DAY_S) return `Next fame in ${Math.max(1, Math.ceil(left / 3600))} h`;
      return `Next fame ${new Date(give.nextAt * 1000).toLocaleDateString("en-GB", { weekday: "long" })}`;
    }
    case "recently":
      return give.nextAt === undefined
        ? "Given"
        : `Given · again ${new Date(give.nextAt * 1000).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}`;
    case "lowLevel":
      return "Level 20 to give fame";
    case "samePlace":
      return "Same place as you";
    default:
      return "Can't give fame";
  }
};
