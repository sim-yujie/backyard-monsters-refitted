import type { EntityManager } from "@mikro-orm/core";
import z from "zod";

import type { Save } from "../../database/models/save.model.js";
import { jsonField } from "../../schemas/jsonField.js";
import { markKorathNoticeSeen } from "../../services/inferno/korath.js";
import { awayView, unlocksFor, type AwayView, type UnlockView } from "../../services/noticeBoard/away.js";
import {
  guideOf,
  KEY_MAX_LENGTH,
  KEYS_PER_CALL,
  markOpened,
  markSeen,
  marksOf,
  noticeBoardJson,
  readNoticeBoard,
  visitOf,
  type NoticeBoardMarks,
} from "../../services/noticeBoard/state.js";
import { sqlHasFriend } from "../../services/quests/friends.js";
import { questsJson, updateQuests } from "../../services/quests/state.js";
import { questsView, type QuestsView } from "../../services/quests/view.js";
import type { HasFriend } from "./questsActions.js";
import { defineYardAction } from "./yardAction.js";

/**
 * The Notice Board's yard actions (beta 12, `services/noticeBoard/`), bound
 * under `/bm/yard/noticeboard/` by `noticeBoard.ts`. Main yard only (no
 * `outposts` policy), each under the main row's lock.
 *
 * - `noticeboard/state {}` → `{ board, quests }`: the board's record
 *   (`autoOpen`: open by itself now; `seen`: poster keys seen; `openedAt`),
 *   "while you were away" (attacks since the last visit, with loot and
 *   damage, and finished builds), the unlocks not yet seen (Korath), and
 *   today's quests (the `quests/state` view, the day turned over if it has).
 *   It starts a new visit when the last read is over half an hour old.
 * - `noticeboard/opened { auto }` → `{ board }` (the record only): the board
 *   opened; `auto=1` (by itself) writes today's UTC day, so it does not open
 *   by itself again today.
 * - `noticeboard/seen { keys }` → `{ board }`: poster keys seen, a JSON
 *   array of at most 50 strings. `unlock:korath` among them also tells the
 *   Inferno that Korath was shown (as `/bm/inferno/korath/seen` does).
 *
 * The claims stay on the quest routes (`quests/login/claim`, `quests/claim`,
 * `quests/bonus/claim`).
 */

export interface NoticeBoardView extends NoticeBoardMarks {
  now: number;
  away: AwayView;
  unlocks: UnlockView[];
}

export interface NoticeBoardReport {
  board: NoticeBoardView;
  quests: QuestsView;
}

export interface NoticeBoardMarksReport {
  board: NoticeBoardMarks;
}

export const NoticeBoardStateSchema = z.object({}).passthrough();
export const NoticeBoardOpenedSchema = z.object({ auto: z.coerce.number().int().min(0).max(1).default(0) });
export const NoticeBoardSeenSchema = z.object({
  keys: jsonField("keys must be a JSON array of strings").pipe(
    z.array(z.string().min(1).max(KEY_MAX_LENGTH)).max(KEYS_PER_CALL),
  ),
});

/** The key the Korath poster is seen under (web `ui/noticeBoard/todayTab.ts`). */
export const KORATH_KEY = "unlock:korath";

const savetimeOf = (save: Save): number => Math.floor(Number(save.savetime));

/** The parts that read other tables, so tests can hand in stand-ins. */
export interface NoticeBoardDeps {
  hasFriend?: HasFriend;
  away?: typeof awayView;
  unlocks?: (em: EntityManager, userid: number, now: number) => Promise<UnlockView[]>;
  korathSeen?: (em: EntityManager, userid: number, now: number) => Promise<unknown>;
}

export const noticeBoardActions = ({
  hasFriend = sqlHasFriend,
  away: readAway = awayView,
  unlocks: readUnlocks = unlocksFor,
  korathSeen = markKorathNoticeSeen,
}: NoticeBoardDeps = {}) => ({
  state: defineYardAction({
    schema: NoticeBoardStateSchema,
    run: async ({ save, user, now, em }) => {
      const friend = await hasFriend(em, user.userid, now).catch(() => undefined);
      const quests = updateQuests(save, now, null, friend).record;
      const record = visitOf(readNoticeBoard(save.noticeboard), now);
      const away = await readAway(em, user.userid, record.awayFrom, now);
      const unlocks = await readUnlocks(em, user.userid, now);
      const board: NoticeBoardView = { ...marksOf(record, guideOf(save.onboarding), now), now, away, unlocks };
      const report: NoticeBoardReport = { board, quests: questsView(quests, now) };
      return { report, slices: { dailyquests: questsJson(quests), noticeboard: noticeBoardJson(record) } };
    },
    // The quests as the wrapper left them, after it counted this request's progress.
    reportAfterAchievements: (save: Save, report: NoticeBoardReport): NoticeBoardReport => {
      const now = savetimeOf(save);
      return { ...report, quests: questsView(updateQuests(save, now, null).record, now) };
    },
  }),

  opened: defineYardAction({
    schema: NoticeBoardOpenedSchema,
    run: ({ save, body, now }) => {
      const record = markOpened(readNoticeBoard(save.noticeboard), body.auto === 1, now);
      const report: NoticeBoardMarksReport = { board: marksOf(record, guideOf(save.onboarding), now) };
      return { report, slices: { noticeboard: noticeBoardJson(record) } };
    },
  }),

  seen: defineYardAction({
    schema: NoticeBoardSeenSchema,
    run: async ({ save, user, body, now, em }) => {
      const record = markSeen(readNoticeBoard(save.noticeboard), body.keys, now);
      // Korath's poster seen: the Inferno stops asking for "Korath unlocked".
      if (body.keys.includes(KORATH_KEY)) await korathSeen(em, user.userid, now);
      const report: NoticeBoardMarksReport = { board: marksOf(record, guideOf(save.onboarding), now) };
      return { report, slices: { noticeboard: noticeBoardJson(record) } };
    },
  }),
});
