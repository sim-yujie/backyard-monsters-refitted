import { describe, expect, test } from "bun:test";

import { QUEST_KINDS } from "../../game-data/quests.js";
import { catchUpChampions } from "../yard/catchUpChampions.js";
import { CHAMPION_CAGE_TYPE, planChampionFeed } from "../yard/champion.js";
import { utcDay } from "./period.js";
import {
  emptyQuests,
  isUnlocked,
  questPlayerOf,
  questsJson,
  readQuests,
  swapDaily,
  updateQuests,
  type QuestEntry,
  type QuestRecord,
  type QuestSave,
} from "./state.js";

/**
 * "Feed your champion" (daily) must be completable the day it is shown
 * (player report, 17 Dec 2026, BrewMasterG). The champion can be fed only
 * once its feed time `ft` has passed, so a quest handed out when `ft` is after
 * the quest day's end can never be done.
 */

const HOUR = 3600;
const DAY = 24 * HOUR;
/** 17 Dec 2026 00:00 UTC: the quest day. */
const D = Date.parse("2026-12-17T00:00:00Z") / 1000;
const DAY_END = D + DAY;
const FEED_TIME = 23 * HOUR;

/** A save with Fomor (t 3, level 3) in the cage, last fed at `fedAt`. */
const saveFedAt = (userid: number, fedAt: number, extra: Partial<QuestSave> = {}): QuestSave & Record<string, unknown> => ({
  userid,
  poolCap: 6_730_000,
  // Town Hall 6, a harvester, Juicer, Map Room, Hatchery, a tower, the catapult.
  buildingdata: Object.fromEntries(
    [CHAMPION_CAGE_TYPE, 14, 1, 9, 11, 13, 20, 51].map((t, i) => [String(i + 1), { id: i + 1, t, X: i * 10, Y: 0, l: t === 14 ? 6 : 1 }])
  ),
  champion: [{ t: 3, l: 3, fd: 4, fb: 0, ft: fedAt + FEED_TIME, hp: 20_000, status: 0, pl: 1 }],
  monsters: { housed: { C1: 500, C2: 500, C3: 500, C4: 500, C5: 500, C6: 500, C7: 500, C8: 500 } },
  ...extra,
});

const feedQuest = (record: QuestRecord): QuestEntry | undefined =>
  record.daily?.quests.find((one) => one.kind === "feedChampion");

describe("Feed your champion: a feed after the quest is shown counts", () => {
  test("rolled first, then fed: 1/1", () => {
    for (let userid = 1; userid < 200; userid++) {
      const save = saveFedAt(userid, D - 2 * HOUR);
      const rolled = updateQuests(save, D + HOUR).record;
      if (!feedQuest(rolled)) continue;
      save.dailyquests = questsJson(rolled);
      const after = updateQuests(save, D + 2 * HOUR, { feedChampion: 1 }).record;
      expect(feedQuest(after)!.have).toBe(1);
      return;
    }
    throw new Error("no player was picked the feed quest");
  });
});

describe("Feed your champion is never handed out when it cannot be done today", () => {
  test("the live case: fed at 02:49 UTC, then the 05:36 free swap hands out the feed quest", () => {
    const fedAt = D + 2 * HOUR + 49 * 60 + 22;
    const swapAt = D + 5 * HOUR + 36 * 60 + 6;
    const offenders: number[] = [];
    for (let userid = 1; userid < 300; userid++) {
      const save = saveFedAt(userid, fedAt);
      // Today's quests, rolled without the feed quest, as BrewMasterG's were.
      const rolled = updateQuests(save, swapAt).record;
      if (feedQuest(rolled)) continue;
      const slot = rolled.daily!.quests.find((one) => one.kind !== "destroyTribe")!.slot;
      const swapped = swapDaily(rolled, questPlayerOf(save, rolled.hasFriend), slot);
      if (!swapped.ok || swapped.value.kind !== "feedChampion") continue;
      // The champion cannot eat again before the quest day ends.
      expect(() => planChampionFeed(save, "monsters", DAY_END - 1)).toThrow();
      offenders.push(userid);
    }
    expect(offenders).toEqual([]);
  });

  test("a starving champion's timer restarts on the catch-up, so the day's roll must not pick the feed quest", () => {
    const offenders: number[] = [];
    for (let userid = 1; userid < 200; userid++) {
      // Fed three days ago; back at 05:32 UTC.
      const save = saveFedAt(userid, D - 3 * DAY);
      const back = D + 5 * HOUR + 32 * 60;
      catchUpChampions(save, D - 3 * DAY, back);
      expect(Number((save.champion as { ft: number }[])[0]!.ft)).toBe(back + FEED_TIME);
      if (feedQuest(updateQuests(save, back).record)) offenders.push(userid);
    }
    expect(offenders).toEqual([]);
  });

  test("only Krallen (no basic champion in the cage): the feed button has nothing to feed", () => {
    const save = saveFedAt(7, D - 2 * DAY, { champion: [{ t: 5, l: 1, fd: 0, ft: D - DAY, hp: 1000, status: 0 }] });
    expect(() => planChampionFeed(save, "monsters", D + HOUR)).toThrow();
    const kind = QUEST_KINDS.get("feedChampion")!;
    expect(isUnlocked(kind, questPlayerOf(save, false))).toBe(false);
  });
});

describe("sanity", () => {
  test("the fixtures' day", () => {
    expect(utcDay(D)).toBe("2026-12-17");
    expect(readQuests(questsJson(emptyQuests())).daily).toBeNull();
  });
});
