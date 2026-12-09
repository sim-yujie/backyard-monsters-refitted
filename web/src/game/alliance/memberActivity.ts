import type { AllianceMember, MemberActivity } from "@/api/alliance";

/**
 * The Members tab's activity view for the Leader and Officers (owner, 9 Dec
 * 2026: "who has helped during the current day, outpost count of each
 * member"). The server sends `activity` to those ranks only; these rules only
 * shape what came.
 */

/** The order of the list (every member always shows). */
export type MemberView = "rank" | "notHelped" | "fewestOutposts";

export const MEMBER_VIEWS: readonly MemberView[] = ["rank", "notHelped", "fewestOutposts"];

/** Whether the list came with activity (the viewer is the Leader or an Officer). */
export const hasActivity = (members: readonly AllianceMember[]): boolean => members.some((member) => member.activity !== undefined);

/** How many members have not helped today. */
export const notHelpedCount = (members: readonly AllianceMember[]): number =>
  members.filter((member) => member.activity && !member.activity.helped_today).length;

const helpedToday = (member: AllianceMember): boolean => member.activity?.helped_today ?? true;

/**
 * The list in a view's order. `members` is already in rank order
 * (`orderMembers`), and every view keeps it among equals (a stable sort):
 * - rank: as it is;
 * - notHelped: those who have not helped today first (owner, 9 Dec 2026);
 * - fewestOutposts: fewest outposts first.
 */
export const viewMembers = (members: readonly AllianceMember[], view: MemberView): AllianceMember[] => {
  if (view === "notHelped") return [...members].sort((a, b) => Number(helpedToday(a)) - Number(helpedToday(b)));
  if (view === "fewestOutposts") return [...members].sort((a, b) => (a.activity?.outposts ?? 0) - (b.activity?.outposts ?? 0));
  return [...members];
};

const plural = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;

/** "2 quests · 40% of a goal": what a member did today, for the row's Today column; empty when nothing. */
export const helpedDetail = (activity: MemberActivity): string => {
  const parts: string[] = [];
  if (activity.quests_today > 0) parts.push(plural(activity.quests_today, "quest", "quests"));
  if (activity.goal_share_today > 0) parts.push(`${activity.goal_share_today}% of a goal`);
  return parts.join(" · ");
};

/** The row's helped mark read out in full: "Helped today: 2 daily quests, 40% of a goal". */
export const helpedTitle = (activity: MemberActivity): string => {
  if (!activity.helped_today) return "Not helped yet today (no daily quest or goal progress since 00:00 UTC)";
  const parts: string[] = [];
  if (activity.quests_today > 0) parts.push(plural(activity.quests_today, "daily quest", "daily quests"));
  if (activity.goal_share_today > 0) parts.push(`${activity.goal_share_today}% of a goal`);
  return parts.length > 0 ? `Helped today: ${parts.join(", ")}` : "Helped today";
};

/** "6 outposts" / "1 outpost" / "No outposts". */
export const outpostsTitle = (count: number): string => (count === 0 ? "No outposts" : plural(count, "outpost", "outposts"));

/** Seconds until the next 00:00 UTC, when "today" starts again. */
export const secondsToUtcMidnight = (now: number): number => {
  const DAY = 24 * 60 * 60;
  return DAY - (((now % DAY) + DAY) % DAY);
};
