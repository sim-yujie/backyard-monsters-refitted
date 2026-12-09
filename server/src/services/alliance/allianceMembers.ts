import { User } from "../../database/models/user.model.js";
import { postgres } from "../../server.js";
import { getCurrentDateTime } from "../../utils/getCurrentDateTime.js";
import { secondsOf } from "../friends/friendRules.js";
import { addPhotos } from "../profile/visiblePhoto.js";
import { onlinePlayers } from "../user/online.js";
import { seenStepOf, type SeenStep } from "../user/seenStep.js";
import { ALLIANCE_MEMBER_FIELDS, toAllianceMember, type AllianceMember } from "./allianceMember.js";
import { HELP_UNITS_PER_GOAL, utcDay } from "./allianceProgress.js";

/**
 * What the Leader and Officers see of a member on the Members tab (owner,
 * 9 Dec 2026: "who has helped during the current day, outpost count of each
 * member"). Never sent to a plain Member (`AllianceAction.VIEW_MEMBER_ACTIVITY`).
 */
export interface MemberActivity {
  /**
   * They helped today (the current UTC day): claimed a daily quest or added to
   * a goal, the same rule as the Overview's "X of Y members helped today".
   */
  helped_today: boolean;
  /** Daily quests claimed today (UTC). */
  quests_today: number;
  /** Their share of this week's goals added today, in % of one goal (at least 1 for any help). */
  goal_share_today: number;
  /** Outposts they hold now: the count of their main yard's list, never the places. */
  outposts: number;
}

/** One row of the Members tab: a member, and how recently they played. */
export interface AllianceRosterMember extends AllianceMember {
  /**
   * "Last seen" (beta 9, `services/user/seenStep.ts`): online, today, week,
   * weeks (1-4 weeks) or month (over a month); null for a member who hides
   * their online status and is still active. Every member sees it.
   * `last_seen_at` itself is never sent.
   */
  seen: SeenStep | null;
  /** Only for a Leader or Officer viewing ({@link MemberActivity}); absent otherwise. */
  activity?: MemberActivity;
}

/** How a roster is read: with the members' activity (Leader and Officers), and at what time. */
export interface RosterOptions {
  /** Add each member's {@link MemberActivity}. */
  activity?: boolean;
  /** Epoch seconds; the current time when left out (tests pin it to check the UTC day). */
  now?: number;
}

/**
 * The Members tab's columns: a member's card, plus what "last seen" needs.
 * Read only here, not for the Suggested list (players outside the alliance).
 */
const ROSTER_FIELDS = [...ALLIANCE_MEMBER_FIELDS, "hide_online", "last_seen_at", "save.outposts"] as const;

/** Today's quest and goal tallies of one alliance's members, by user id: one read. */
const contributionsToday = async (allianceId: number, now: number) => {
  const rows = await postgres.em.execute<{ userid: number; quest_points: number; goal_helps: number | string }[]>(
    `SELECT userid, quest_points, goal_helps FROM bym.alliance_contribution WHERE alliance_id = ? AND day = ?::date`,
    [allianceId, utcDay(now)]
  );
  return new Map(rows.map((row) => [Number(row.userid), { quests: Number(row.quest_points), helps: Number(row.goal_helps) }]));
};

/** A goal-help tally as % of one goal: 0 for none, at least 1 for any. */
const goalShare = (helps: number): number => (helps > 0 ? Math.max(1, Math.round((helps * 100) / HELP_UNITS_PER_GOAL)) : 0);

/**
 * Builds the Members tab roster for one alliance: one database read for the
 * members (and their yards), one for their photos and one Redis call for who
 * is online, however many members (up to 60). With `activity` (the Leader
 * and Officers) one more read adds each member's {@link MemberActivity}.
 *
 * @param {number} allianceId - The alliance whose roster is being read.
 * @param {RosterOptions} options - Whether to add activity, and the time.
 * @returns {Promise<AllianceRosterMember[]>} Members ordered by empire points, highest first.
 */
export const getAllianceMembers = async (
  allianceId: number,
  options: RosterOptions = {}
): Promise<AllianceRosterMember[]> => {
  const members = await postgres.em.find(
    User,
    { alliance_id: allianceId },
    {
      fields: ROSTER_FIELDS,
      orderBy: { userid: "ASC" },
    },
  );

  const now = options.now ?? getCurrentDateTime();
  const online = await onlinePlayers(members.map((member) => member.userid), now);
  const today = options.activity ? await contributionsToday(allianceId, now) : null;

  const roster: AllianceRosterMember[] = [];
  for (const member of members) {
    const row = toAllianceMember(member, online, now);
    if (!row) continue;
    const seen = seenStepOf(!!member.hide_online, online.has(member.userid), secondsOf(member.last_seen_at), now);
    if (!today) {
      roster.push({ ...row, seen });
      continue;
    }
    const done = today.get(member.userid) ?? { quests: 0, helps: 0 };
    const outposts = Array.isArray(member.save?.outposts) ? member.save.outposts.length : 0;
    roster.push({
      ...row,
      seen,
      activity: {
        helped_today: done.quests > 0 || done.helps > 0,
        quests_today: done.quests,
        goal_share_today: goalShare(done.helps),
        outposts,
      },
    });
  }

  await addPhotos(postgres.em, roster, (member) => member.user_id);
  return roster.sort((member, other) => other.points - member.points);
};
