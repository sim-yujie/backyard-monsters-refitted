import { describe, expect, test } from "bun:test";
import {
  autoOpenDue,
  guideOf,
  guideOverBeforeToday,
  markOpened,
  markSeen,
  marksOf,
  NEW_NOTICE_BOARD,
  noticeBoardJson,
  pruneSeen,
  readNoticeBoard,
  SEEN_LIMIT,
  SEEN_MAX_AGE_S,
  utcDay,
  VISIT_GAP_S,
  visitOf,
  type NoticeBoardRecord,
} from "./state.js";
import { buildsOf } from "./away.js";

/** 2030-01-07 23:59:59 UTC, one second before the UTC day turns. */
const LAST_SECOND = Date.UTC(2030, 0, 7, 23, 59, 59) / 1000;
const MIDNIGHT = LAST_SECOND + 1;
const DAY = 86_400;

const fresh = (over: Partial<NoticeBoardRecord> = {}): NoticeBoardRecord => ({ ...NEW_NOTICE_BOARD, seen: {}, ...over });
const legacy = { state: "legacy" };
const done = (endedAt: number) => ({ state: "done", endedAt });

describe("utcDay", () => {
  test("turns at 00:00 UTC, not local midnight", () => {
    expect(utcDay(LAST_SECOND)).toBe("2030-01-07");
    expect(utcDay(MIDNIGHT)).toBe("2030-01-08");
  });
});

describe("opening by itself once per UTC day", () => {
  test("a first visit opens it; once opened by itself, not again that day", () => {
    const record = fresh();
    expect(autoOpenDue(record, legacy, LAST_SECOND - 3600)).toBe(true);
    const opened = markOpened(record, true, LAST_SECOND - 3600);
    expect(opened.autoDay).toBe("2030-01-07");
    expect(autoOpenDue(opened, legacy, LAST_SECOND)).toBe(false);
  });

  test("the UTC day edge: opened at 23:59:59, it opens again one second later", () => {
    const opened = markOpened(fresh(), true, LAST_SECOND);
    expect(autoOpenDue(opened, legacy, LAST_SECOND)).toBe(false);
    expect(autoOpenDue(opened, legacy, MIDNIGHT)).toBe(true);
  });

  test("opening by hand does not use up the day's opening", () => {
    const opened = markOpened(fresh(), false, LAST_SECOND - 60);
    expect(opened.autoDay).toBeNull();
    expect(opened.openedAt).toBe(LAST_SECOND - 60);
    expect(autoOpenDue(opened, legacy, LAST_SECOND)).toBe(true);
  });

  test("never during the guided start", () => {
    expect(autoOpenDue(fresh(), { state: "pending" }, MIDNIGHT)).toBe(false);
    expect(autoOpenDue(fresh(), { state: "active" }, MIDNIGHT)).toBe(false);
  });

  test("a new player: not on the day the tutorial ended, from the next UTC day on", () => {
    const ended = done(LAST_SECOND - 10);
    expect(guideOverBeforeToday(ended, LAST_SECOND)).toBe(false);
    expect(autoOpenDue(fresh(), ended, LAST_SECOND)).toBe(false);
    // One second later the UTC day has turned: their next login opens it.
    expect(autoOpenDue(fresh(), ended, MIDNIGHT)).toBe(true);
    expect(autoOpenDue(fresh(), { state: "skipped", endedAt: MIDNIGHT }, MIDNIGHT + 5)).toBe(false);
  });

  test("a guide that ended without a time, or a legacy account, counts as over", () => {
    expect(guideOverBeforeToday({ state: "done" }, MIDNIGHT)).toBe(true);
    expect(guideOverBeforeToday(guideOf(null), MIDNIGHT)).toBe(true);
  });

  test("guideOf reads the save's onboarding column", () => {
    expect(guideOf({ v: 1, guide: { state: "active", step: "build-sniper" } })).toEqual({ state: "active" });
    expect(guideOf({ v: 1, guide: { state: "done", endedAt: 5 } })).toEqual({ state: "done", endedAt: 5 });
    expect(guideOf(undefined)).toEqual({ state: "legacy" });
  });
});

describe("visits", () => {
  test("the first read starts a visit with nothing before it", () => {
    expect(visitOf(fresh(), MIDNIGHT)).toMatchObject({ visitAt: MIDNIGHT, awayFrom: null });
  });

  test("a read within half an hour is the same visit; later, a new one from the last read", () => {
    const first = visitOf(fresh(), MIDNIGHT);
    const again = visitOf({ ...first, awayFrom: MIDNIGHT - DAY }, MIDNIGHT + VISIT_GAP_S - 1);
    expect(again).toMatchObject({ visitAt: MIDNIGHT + VISIT_GAP_S - 1, awayFrom: MIDNIGHT - DAY });
    const next = visitOf(again, again.visitAt! + VISIT_GAP_S);
    expect(next).toMatchObject({ visitAt: again.visitAt! + VISIT_GAP_S, awayFrom: again.visitAt });
  });
});

describe("seen keys", () => {
  test("a key keeps the first time it was seen", () => {
    const once = markSeen(fresh(), ["login:2030-01-07"], 100);
    const twice = markSeen(once, ["login:2030-01-07", "quests:2030-01-07"], 200);
    expect(twice.seen).toEqual({ "login:2030-01-07": 100, "quests:2030-01-07": 200 });
  });

  test("keeps the newest few hundred, none older than 45 days", () => {
    const seen: Record<string, number> = { old: 0 };
    for (let i = 0; i < SEEN_LIMIT + 20; i += 1) seen[`k${i}`] = SEEN_MAX_AGE_S + i;
    const pruned = pruneSeen(seen, SEEN_MAX_AGE_S + 1);
    expect(Object.keys(pruned)).toHaveLength(SEEN_LIMIT);
    expect(pruned.old).toBeUndefined();
    expect(pruned[`k${SEEN_LIMIT + 19}`]).toBeDefined();
  });

  test("the marks list them, with today's day and whether it opens by itself", () => {
    const record = markSeen(fresh(), ["unlock:korath"], MIDNIGHT);
    expect(marksOf(record, legacy, MIDNIGHT)).toEqual({
      day: "2030-01-08",
      autoOpen: true,
      openedAt: null,
      seen: ["unlock:korath"],
    });
  });
});

describe("the column", () => {
  test("reads back what it wrote", () => {
    const record = markOpened(markSeen(visitOf(fresh(), MIDNIGHT), ["a"], MIDNIGHT), true, MIDNIGHT);
    expect(readNoticeBoard(JSON.parse(JSON.stringify(noticeBoardJson(record))))).toEqual(record);
  });

  test("reads junk as a new record", () => {
    expect(readNoticeBoard(null)).toEqual(NEW_NOTICE_BOARD);
    expect(readNoticeBoard({ autoDay: "yesterday", seen: { x: "no", y: 3 }, visitAt: -1 })).toEqual({
      ...NEW_NOTICE_BOARD,
      seen: { y: 3 },
    });
  });
});

describe("finished builds from a notification row", () => {
  test("takes builds, upgrades and fortifies; leaves hatches and attacks", () => {
    const jobs = [
      { kind: "upgrade", id: 4, t: 21, at: 500, detail: { from: 3, level: 4, points: 10 } },
      { kind: "fortify", id: 5, t: 23, at: 600, detail: { from: 0, level: 3, fort: 1, points: 0 } },
      { kind: "hatch", id: 9, t: 13, at: 700 },
      { kind: "yardAttacked", at: 800 },
      { kind: "build", id: 6, t: 1, at: 900, detail: { from: 0, level: 1, points: 2 } },
    ];
    expect(buildsOf(jobs)).toEqual([
      { kind: "upgrade", id: 4, type: 21, level: 4, at: 500 },
      { kind: "fortify", id: 5, type: 23, level: 1, at: 600 },
      { kind: "build", id: 6, type: 1, level: 1, at: 900 },
    ]);
  });
});
