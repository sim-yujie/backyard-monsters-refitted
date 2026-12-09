import { describe, expect, test } from "vitest";

import { activityOf, membersOf, type AllianceMember } from "@/api/alliance";
import {
  hasActivity,
  helpedDetail,
  helpedTitle,
  notHelpedCount,
  outpostsTitle,
  secondsToUtcMidnight,
  viewMembers,
} from "./memberActivity";

const member = (user_id: number, helped: boolean | null, outposts = 0): AllianceMember => ({
  user_id,
  display_name: `m${user_id}`,
  pic_square: null,
  level: 30,
  points: 0,
  online: false,
  role: "member",
  ...(helped === null ? {} : { activity: { helped_today: helped, quests_today: helped ? 1 : 0, goal_share_today: 0, outposts } }),
});

describe("member activity (Leader and Officers)", () => {
  test("a list without activity (a plain Member viewing) has none", () => {
    expect(hasActivity([member(1, null), member(2, null)])).toBe(false);
    expect(hasActivity([member(1, true)])).toBe(true);
  });

  test("not helped today first; everyone still shows, rank order among equals", () => {
    const list = [member(1, true), member(2, false), member(3, false), member(4, true)];
    expect(viewMembers(list, "notHelped").map((m) => m.user_id)).toEqual([2, 3, 1, 4]);
    expect(notHelpedCount(list)).toBe(2);
  });

  test("fewest outposts first; equal counts keep the rank order", () => {
    const list = [member(1, true, 4), member(2, false, 0), member(3, true, 4), member(4, true, 1)];
    expect(viewMembers(list, "fewestOutposts").map((m) => m.user_id)).toEqual([2, 4, 1, 3]);
    expect(viewMembers(list, "rank").map((m) => m.user_id)).toEqual([1, 2, 3, 4]);
  });

  test("the words", () => {
    expect(helpedDetail({ helped_today: true, quests_today: 2, goal_share_today: 40, outposts: 0 })).toBe("2 quests · 40% of a goal");
    expect(helpedDetail({ helped_today: true, quests_today: 1, goal_share_today: 0, outposts: 0 })).toBe("1 quest");
    expect(helpedTitle({ helped_today: true, quests_today: 1, goal_share_today: 5, outposts: 0 })).toBe("Helped today: 1 daily quest, 5% of a goal");
    expect(helpedTitle({ helped_today: false, quests_today: 0, goal_share_today: 0, outposts: 0 })).toMatch(/^Not helped yet today/);
    expect(outpostsTitle(0)).toBe("No outposts");
    expect(outpostsTitle(1)).toBe("1 outpost");
    expect(outpostsTitle(12)).toBe("12 outposts");
  });

  test("today ends at 00:00 UTC", () => {
    const at = (iso: string) => Math.floor(Date.parse(iso) / 1000);
    expect(secondsToUtcMidnight(at("2026-12-09T23:00:00Z"))).toBe(3600);
    expect(secondsToUtcMidnight(at("2026-12-10T00:00:00Z"))).toBe(86400);
  });

  test("the API keeps activity only when the server sent it, as numbers", () => {
    expect(activityOf(undefined)).toBeUndefined();
    expect(activityOf({ helped_today: 1, quests_today: "2", goal_share_today: -3, outposts: 6 })).toEqual({
      helped_today: true,
      quests_today: 2,
      goal_share_today: 0,
      outposts: 6,
    });
    const [plain, officerView] = membersOf([
      { user_id: 1, display_name: "A", status: { online: false } },
      { user_id: 2, display_name: "B", activity: { helped_today: false, quests_today: 0, goal_share_today: 0, outposts: 3 } },
    ]);
    expect(plain && "activity" in plain).toBe(false);
    expect(officerView?.activity?.outposts).toBe(3);
  });
});
