import { afterEach, beforeEach, describe, expect, setSystemTime, test } from "bun:test";
import type { EntityManager } from "@mikro-orm/core";
import type z from "zod";

import type { User } from "../../database/models/user.model.js";
import type { AwayView, UnlockView } from "../../services/noticeBoard/away.js";
import { readNoticeBoard, VISIT_GAP_S } from "../../services/noticeBoard/state.js";
import { noticeBoardActions, type NoticeBoardMarksReport, type NoticeBoardReport } from "./noticeBoardActions.js";
import { runYardAction, type YardAction, type YardAnswer } from "./yardAction.js";

/**
 * The Notice Board's routes end to end through the real yard action wrapper,
 * with the save as one in-memory row written only when the transaction
 * commits (as `questsActions.test.ts` does), and the other tables' reads
 * (defence replays, notifications, the Inferno's progress) by stand-ins. The
 * record's rules are `services/noticeBoard/state.test.ts`.
 */

type Row = Record<string, unknown>;

const db = { row: null as Row | null };

const em = {
  async transactional<T>(cb: (fork: unknown) => Promise<T>): Promise<T> {
    let entity: Row | null = null;
    const fork = {
      async findOne() {
        entity = db.row && structuredClone(db.row);
        return entity;
      },
      async flush() {},
    };
    const result = await cb(fork);
    if (entity) db.row = structuredClone(entity);
    return result;
  },
};

const user = { userid: 2503, shiny_locked: false, save: { basesaveid: 7 } } as unknown as User;

/** 2030-01-07 23:00 UTC: an hour before the UTC day turns. */
const LATE = Date.UTC(2030, 0, 7, 23) / 1000;
const HOUR = 3600;
const at = (seconds: number) => setSystemTime(new Date(seconds * 1000));

const rowOf = (overrides: Row = {}): Row => ({
  basesaveid: 7,
  userid: 2503,
  type: "main",
  attackid: 0,
  attacks: [],
  savetime: LATE,
  credits: 100,
  points: "100",
  flinger: 0,
  catapult: 0,
  resources: { r1: 60000, r2: 40000, r3: 20000, r4: 0 },
  buildingdata: {
    "0": { id: 0, t: 14, x: 0, y: 0, l: 3 },
    "1": { id: 1, t: 20, x: 0, y: 0, l: 2 },
    "2": { id: 2, t: 6, x: 0, y: 0, l: 10 },
    "3": { id: 3, t: 11, x: 0, y: 0, l: 1 },
  },
  buildinghealthdata: {},
  storedata: {},
  monsters: {},
  lockerdata: { C1: { t: 2 } },
  academy: {},
  champion: [],
  mushrooms: { l: [], s: LATE },
  researchdata: {},
  outposts: [],
  ...overrides,
});

const awayCalls: (number | null)[] = [];
let korathTold = 0;
const ATTACK: AwayView["attacks"][number] = {
  id: 981,
  attacker: { name: "Grumblefist", pic: "frog", userid: 77, photo: null },
  landedAt: LATE - 2 * HOUR,
  damageDone: 34,
  damageAfter: 34,
  loot: { r1: 4200, r2: 3100 },
};
let unlocks: UnlockView[] = [];

const actions = noticeBoardActions({
  hasFriend: async () => false,
  away: async (_em, _userid, awayFrom) => {
    awayCalls.push(awayFrom);
    return { since: awayFrom, attacks: [ATTACK], builds: [] };
  },
  unlocks: async () => unlocks,
  korathSeen: async () => {
    korathTold += 1;
  },
});

const call = (action: YardAction<z.ZodType, unknown>, body: unknown = {}): Promise<YardAnswer> =>
  runYardAction(em as unknown as EntityManager, user, action, body);

const stateOf = (answer: YardAnswer): NoticeBoardReport => answer.body.report as NoticeBoardReport;
const marksOf = (answer: YardAnswer): NoticeBoardMarksReport => answer.body.report as NoticeBoardMarksReport;

beforeEach(() => {
  at(LATE);
  db.row = rowOf();
  awayCalls.length = 0;
  korathTold = 0;
  unlocks = [];
});

afterEach(() => {
  setSystemTime();
});

describe("POST /bm/yard/noticeboard/state", () => {
  test("answers the board, today's quests and the away list, and writes the visit", async () => {
    unlocks = [{ id: "korath", at: LATE - HOUR }];
    const answer = await call(actions.state);
    expect(answer.status).toBe(200);
    const report = stateOf(answer);
    expect(report.board).toMatchObject({
      now: LATE,
      day: "2030-01-07",
      autoOpen: true,
      openedAt: null,
      seen: [],
      away: { since: null, attacks: [ATTACK], builds: [] },
      unlocks: [{ id: "korath", at: LATE - HOUR }],
    });
    expect(report.quests.login).toMatchObject({ day: 1, claimedToday: false });
    expect(report.quests.daily.quests.length).toBeGreaterThanOrEqual(3);
    expect(readNoticeBoard(db.row!.noticeboard)).toMatchObject({ visitAt: LATE, awayFrom: null });
    expect(db.row!.dailyquests).not.toBeNull();
  });

  test("a read over half an hour later is a new visit: away runs from the last read", async () => {
    await call(actions.state);
    at(LATE + VISIT_GAP_S + 10);
    await call(actions.state);
    expect(awayCalls).toEqual([null, LATE]);
  });

  test("a new player: not on the day the tutorial ended, yes on the next UTC day", async () => {
    db.row = rowOf({ onboarding: { v: 1, guide: { state: "done", endedAt: LATE - 60 } } });
    expect(stateOf(await call(actions.state)).board.autoOpen).toBe(false);
    at(LATE + HOUR);
    db.row!.savetime = LATE + HOUR;
    expect(stateOf(await call(actions.state)).board.autoOpen).toBe(true);
  });

  test("never during the guided start", async () => {
    db.row = rowOf({ onboarding: { v: 1, guide: { state: "active", step: "build-sniper" } } });
    expect(stateOf(await call(actions.state)).board.autoOpen).toBe(false);
  });
});

describe("POST /bm/yard/noticeboard/opened", () => {
  test("by itself: not again today; the next UTC day it opens again", async () => {
    const answer = await call(actions.opened, { auto: "1" });
    expect(marksOf(answer).board).toMatchObject({ autoOpen: false, openedAt: LATE, day: "2030-01-07" });
    expect(stateOf(await call(actions.state)).board.autoOpen).toBe(false);
    at(LATE + HOUR);
    expect(stateOf(await call(actions.state)).board).toMatchObject({ autoOpen: true, day: "2030-01-08" });
  });

  test("by hand: the day's opening by itself is still to come", async () => {
    const answer = await call(actions.opened, { auto: "0" });
    expect(marksOf(answer).board).toMatchObject({ autoOpen: true, openedAt: LATE });
  });
});

describe("POST /bm/yard/noticeboard/seen", () => {
  test("remembers the keys; Korath's poster also tells the Inferno", async () => {
    const answer = await call(actions.seen, { keys: JSON.stringify(["login:2030-01-07", "unlock:korath"]) });
    expect(answer.status).toBe(200);
    expect(marksOf(answer).board.seen.sort()).toEqual(["login:2030-01-07", "unlock:korath"]);
    expect(korathTold).toBe(1);
    expect(stateOf(await call(actions.state)).board.seen.sort()).toEqual(["login:2030-01-07", "unlock:korath"]);
  });

  test("refuses a body that is not a JSON array of short strings", async () => {
    expect((await call(actions.seen, { keys: "nope" })).status).toBe(400);
    expect((await call(actions.seen, { keys: JSON.stringify(["x".repeat(81)]) })).status).toBe(400);
    expect(korathTold).toBe(0);
  });
});
