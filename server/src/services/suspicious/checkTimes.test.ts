import { describe, expect, test } from "bun:test";

import type { BotCheckLogRow } from "../user/botCheckLog.js";
import { CHALLENGE_PENDING_TTL_SECONDS } from "../user/online.js";
import { checkTimes, median, scriptFlagBlocks } from "./checkTimes.js";

/**
 * The report's picture-check solve times and script-flag blocks (owner,
 * 12 Dec 2026, decisions 7 and 10), from the bot-check log.
 */

const DAY = "2031-05-01";
const T = Date.parse(`${DAY}T00:00:00Z`) / 1000;
const A = 11;
const B = 12;
/** Log rows given oldest first; the log itself is newest first. */
const log = (...rows: BotCheckLogRow[]): BotCheckLogRow[] => [...rows].reverse();
const row = (at: number, userid: number, event: BotCheckLogRow["event"], rule?: string, detail = ""): BotCheckLogRow => ({
  at: T + at,
  userid,
  event,
  ...(rule ? { rule } : {}),
  detail,
});

describe("median", () => {
  test("the middle, the lower middle for an even count, null for none", () => {
    expect(median([5, 1, 9])).toBe(5);
    expect(median([4, 1, 9, 2])).toBe(2);
    expect(median([])).toBeNull();
  });
});

describe("checkTimes", () => {
  test("seconds from each check to its solve, wrong answers between, per player", () => {
    const rows = log(
      row(100, A, "trigger", "regular"),
      row(104, A, "wrong"),
      row(110, A, "solved"),
      row(3600, A, "trigger", "longday"),
      row(3603, A, "solved"),
      row(200, B, "trigger", "admin"),
      row(290, B, "solved"),
    );
    const times = checkTimes(rows, DAY, 24);
    expect(times).toEqual([
      { userid: A, raised: 2, solved: 2, wrong: 1, solveSecs: [10, 3], medianSecs: 3, fastestSecs: 3, rules: { regular: 1, longday: 1 } },
      { userid: B, raised: 1, solved: 1, wrong: 0, solveSecs: [90], medianSecs: 90, fastestSecs: 90, rules: { admin: 1 } },
    ]);
  });

  test("a check still waiting has no time; a check from the day before is not this day's", () => {
    const rows = log(row(-50, A, "trigger", "stay"), row(20, A, "solved"), row(500, B, "trigger", "repeat"), row(520, B, "wrong"));
    expect(checkTimes(rows, DAY, 24)).toEqual([
      { userid: B, raised: 1, solved: 0, wrong: 1, solveSecs: [], medianSecs: null, fastestSecs: null, rules: { repeat: 1 } },
    ]);
  });

  test("a check raised before midnight's end counts there even when solved the next day", () => {
    const rows = log(row(86_000, A, "trigger", "longday"), row(86_500, A, "solved"));
    expect(checkTimes(rows, DAY, 24)[0]).toMatchObject({ raised: 1, solved: 1, solveSecs: [500] });
  });

  test("a part day stops at the hours covered", () => {
    const rows = log(row(100, A, "trigger", "regular"), row(5 * 3600, B, "trigger", "regular"));
    expect(checkTimes(rows, DAY, 2).map((t) => t.userid)).toEqual([A]);
  });

  test("a check that ran out unanswered is closed: the next check's answer is timed from the next trigger", () => {
    // Patch 11.8 (bot report review): a 10 s solve was credited as 605,010 s to the expired check's day.
    const expired = -CHALLENGE_PENDING_TTL_SECONDS - 100;
    const rows = log(row(expired, A, "trigger", "regular"), row(100, A, "trigger", "admin"), row(110, A, "solved"));
    expect(checkTimes(rows, DAY, 24)).toEqual([
      { userid: A, raised: 1, solved: 1, wrong: 0, solveSecs: [10], medianSecs: 10, fastestSecs: 10, rules: { admin: 1 } },
    ]);
    const dayBefore = new Date((T + expired) * 1000).toISOString().slice(0, 10);
    expect(checkTimes(rows, dayBefore, 24)).toEqual([
      { userid: A, raised: 1, solved: 0, wrong: 0, solveSecs: [], medianSecs: null, fastestSecs: null, rules: { regular: 1 } },
    ]);
  });

  test("a check answered just before it runs out still counts", () => {
    const rows = log(row(100, A, "trigger", "regular"), row(100 + CHALLENGE_PENDING_TTL_SECONDS - 1, A, "solved"));
    expect(checkTimes(rows, DAY, 24)[0]).toMatchObject({ solved: 1, solveSecs: [CHALLENGE_PENDING_TTL_SECONDS - 1] });
  });

  test("an answer and the next trigger in the same second stay two checks", () => {
    // Patch 11.8: the newest-first log put the trigger before the answer, merging two checks into one.
    const rows = log(row(100, A, "trigger", "regular"), row(110, A, "solved"), row(110, A, "trigger", "regular"), row(120, A, "solved"));
    expect(checkTimes(rows, DAY, 24)[0]).toMatchObject({ raised: 2, solved: 2, solveSecs: [10, 10] });
  });

  test("blocked rows are not checks", () => {
    expect(checkTimes(log(row(10, A, "blocked", "script-flag", "sign-in refused")), DAY, 24)).toEqual([]);
  });
});

describe("scriptFlagBlocks", () => {
  test("each player's refused sign-ins and sign-outs, when, and the last browser", () => {
    const rows = log(
      row(3600, A, "blocked", "script-flag", "sign-in refused: x; agent: Chrome/130"),
      row(7200, A, "blocked", "script-flag", "in-game request refused and signed out: x; agent: HeadlessChrome/131"),
      row(7300, A, "blocked", "script-flag", "sign-in refused: x; agent: HeadlessChrome/131"),
      row(100, B, "blocked", "script-flag", "sign-in refused: x; agent: none"),
      row(120, B, "trigger", "regular"),
    );
    expect(scriptFlagBlocks(rows, DAY, 24)).toEqual([
      {
        userid: A,
        check: "scriptFlag",
        why: "2 sign-ins refused, signed out 1 time mid-game (01:00-02:01 UTC); browser: HeadlessChrome/131",
      },
      { userid: B, check: "scriptFlag", why: "1 sign-in refused (00:01 UTC); browser: none" },
    ]);
  });
});
