import type { EntityManager } from "@mikro-orm/postgresql";

import { infernoConfig } from "../../config/InfernoConfig.js";
import { playerAchievementsAnswer } from "../../controllers/achievements/player.js";
import { EVENTS, type EventDefinition } from "../../game-data/events/events.js";
import { FOUNDER_JOINED_BEFORE, TITLES, titleById, titlesInPlay, type TitleDef, type TitleGroup, type TitleRule } from "../../game-data/titles.js";
import { WINNER_TITLES, winnerTitleById } from "../../game-data/winnerTitles.js";
import { logger } from "../../utils/logger.js";
import { titleRarity, type TitleRarity } from "./rarity.js";
import { givenTitlesOf, heldStaffTitle, staffTitlesOf } from "./staffTitles.js";
import { winsOf, type TitleWin } from "./winners/winnerStore.js";

/**
 * Player titles (beta 12, `game-data/titles.ts`): which a player has earned,
 * and the one they show.
 *
 * EARNED = stored ∪ worked out. {@link earnedTitles} works every title out
 * from the game's own data in one query (plus the achievements record the
 * profile already reads), then stores any it finds that were not stored yet
 * in `bym.player_title` (`20270107_CreatePlayerTitles.ts`). So a player who
 * earned a title before titles existed has it the first time they look
 * (backfill, no migration), and a source that is reset later cannot take one
 * away. The one source that IS reset, Frostmaw's Wasteland on a new run,
 * stores its title before the reset too ({@link keepFrostmawTitle}).
 *
 * SHOWN = `bym.player_profile.title`, set only to a title the player earned
 * ({@link showTitle}); another player's profile shows it as stored.
 *
 * WINNER TITLES (`game-data/winnerTitles.ts`) are apart: only a settled
 * event's stored places prove one (`winners/`), read here and never worked out.
 *
 * Staff titles (The Architect, Warden) are neither earned nor stored: the
 * role is asked each time (`staffTitles.ts`). Titles given by hand (Winter's
 * Wrath) work the same way, from the server's `GIVEN_TITLES` setting.
 *
 * LOAD: the title list is read only when the player opens their own title
 * picker or sets a title: one query of index lookups on primary keys that
 * start with `userid` (event_clear, event_progress, inferno_progress,
 * frostmaw_wasteland, player_title), the achievements record (one save
 * row's few columns), and an insert only when something new was found.
 * Profiles read the shown title from the row they already read. Nothing runs
 * on a timer and nothing reads more than one player.
 */

/** One title as the player's own picker lists it. */
export interface TitleView {
  id: string;
  name: string;
  how: string;
  group: TitleGroup;
  /** How many players hold it, as a colour (`rarity.ts`). */
  rarity: TitleRarity;
  earned: boolean;
  /** Unix seconds it was first seen earned; earned only. */
  earnedAt?: number;
  /** A winner title's place and event, once won. */
  win?: TitleWin;
}

/** The shown title as profiles carry it. */
export interface ShownTitle {
  id: string;
  name: string;
  /** How many players hold it, as a colour (`rarity.ts`): the client only colours. */
  rarity: TitleRarity;
  /** A winner title's place and event, the line under it. */
  win?: TitleWin;
}

export interface TitleList {
  titles: TitleView[];
  /** The shown title's id, or null for none. */
  shown: string | null;
}

/** The last ladder tier's need of every event `prefix` names (`halloween-` → halloween-2026: 100). */
export const ladderTops = (prefix: string, events: readonly EventDefinition[] = EVENTS): { id: string; need: number }[] =>
  events
    .filter((event) => event.id.startsWith(prefix) && (event.ladder?.tiers.length ?? 0) > 0)
    .map((event) => ({ id: event.id, need: event.ladder!.tiers[event.ladder!.tiers.length - 1]!.need }));

/** `LIKE` patterns for wave event runs (`wmi1-<start>`). */
const runPatterns = (events: readonly string[]): string[] => events.map((event) => `${event.replace(/[%_\\]/g, "")}-%`);

/** Founder: players whose main yard was made before `cutOff`; everybody while it is null. */
export const founderSource = (cutOff: string | null): { table: string; where: string; params: unknown[] } =>
  cutOff === null
    ? { table: `bym."user"`, where: `true`, params: [] }
    : {
        table: `(SELECT u.userid, s.created_at AS joined FROM bym."user" u JOIN bym.save s ON s.basesaveid = u.save_basesaveid) AS main`,
        where: `main.joined < ?::timestamptz`,
        params: [cutOff],
      };

/**
 * Where a rule's proof lives: one table and the test on its rows, the
 * player's id left out. Null for a direct award. {@link ruleSql} asks it of one player. The rarity
 * count (`rarity.ts`) asks it of everyone.
 */
export const ruleSource = (
  rule: TitleRule,
  events: readonly EventDefinition[] = EVENTS,
): { table: string; where: string; params: unknown[] } | null => {
  switch (rule.kind) {
    case "awarded":
      return null;
    case "eventClear":
      return { table: "bym.event_clear", where: `event_key = ANY(?::text[])`, params: [`{${rule.events.join(",")}}`] };
    case "waveBeaten": {
      const patterns = runPatterns(rule.events);
      return {
        table: "bym.event_progress",
        where: `event_id LIKE ANY(?::text[]) AND counter >= ?`,
        params: [`{${patterns.join(",")}}`, rule.wave],
      };
    }
    case "ladderTop": {
      const tops = ladderTops(rule.prefix, events);
      // No such event in the config: never earned.
      if (tops.length === 0) return { table: "bym.event_progress", where: `false`, params: [] };
      const clauses = tops.map(() => `(event_id = ? AND counter >= ?)`).join(" OR ");
      return { table: "bym.event_progress", where: `(${clauses})`, params: tops.flatMap((top) => [top.id, top.need]) };
    }
    case "ladderClaimed":
      return {
        table: "bym.event_progress",
        where: `event_id LIKE ? AND claimed_tiers @> ?::jsonb`,
        params: [`${rule.prefix.replace(/[%_\\]/g, "")}%`, JSON.stringify([rule.tier])],
      };
    case "descentPassed":
      return { table: "bym.inferno_progress", where: `descent_passed_at IS NOT NULL`, params: [] };
    case "pitFloor":
      return {
        table: "bym.inferno_progress",
        where: `jsonb_typeof(pit_destroyed) = 'array' AND COALESCE((pit_destroyed->>(?::int))::numeric, 0) >= 1`,
        params: [rule.floor - 1],
      };
    case "frostmawThrone":
      return { table: "bym.frostmaw_wasteland", where: `throne_cleared_at IS NOT NULL`, params: [] };
    case "achievement":
      // The main yard's achievements record (`save.achievements.c`, keyed by Flash's number).
      return {
        table: `(SELECT u.userid, s.achievements FROM bym."user" u JOIN bym.save s ON s.basesaveid = u.save_basesaveid) AS main`,
        where: `(main.achievements->'c'->(?::text)) IS NOT NULL`,
        params: [String(rule.id)],
      };
    case "fame":
      return {
        table: `(SELECT receiver_userid AS userid, count(*) AS fame FROM bym.fame GROUP BY receiver_userid) AS famed`,
        where: `famed.fame >= ?`,
        params: [rule.need],
      };
    case "founder":
      return founderSource(FOUNDER_JOINED_BEFORE);
  }
};

/** One SQL test for a rule, its parameters after the player's id; null for rules worked out elsewhere. */
export const ruleSql = (rule: TitleRule, events: readonly EventDefinition[] = EVENTS): { sql: string; params: unknown[] } | null => {
  // Achievements go through the Achievements window's own count (a record never worked out is backfilled on the fly).
  if (rule.kind === "achievement") return null;
  const source = ruleSource(rule, events);
  return source && {
    sql: `EXISTS (SELECT 1 FROM ${source.table} WHERE userid = ? AND ${source.where})`,
    params: source.params,
  };
};

/** The achievements the player has earned, as the Achievements window counts them; none when they cannot be read. */
export const earnedAchievements = async (em: EntityManager, userid: number, now: Date = new Date()): Promise<ReadonlySet<number>> => {
  try {
    const answer = await playerAchievementsAnswer(em, { userid }, Math.floor(now.getTime() / 1000));
    const list = (answer.body as { achievements?: { id: number; status: string }[] }).achievements ?? [];
    return new Set(list.filter((entry) => entry.status === "earned").map((entry) => entry.id));
  } catch (error) {
    logger.warn(`Titles: achievements of ${userid} could not be read: ${String(error)}`);
    return new Set();
  }
};

/** Title ids whose achievement the player has earned. */
const achievementTitles = async (em: EntityManager, userid: number, titles: readonly TitleDef[], now: Date): Promise<string[]> => {
  const wanted = titles.filter((title) => title.rule.kind === "achievement");
  if (wanted.length === 0) return [];
  const earned = await earnedAchievements(em, userid, now);
  return wanted.filter((title) => title.rule.kind === "achievement" && earned.has(title.rule.id)).map((title) => title.id);
};

/**
 * The titles the game's data says `userid` has earned now (stored ones not
 * counted). Only the titles in play: one tied to `INFERNO_NEXT` content is
 * not earned while that switch is off ({@link titlesInPlay}).
 */
export const workOutTitles = async (
  em: EntityManager,
  userid: number,
  now: Date = new Date(),
  titles: readonly TitleDef[] = titlesInPlay(infernoConfig.next),
): Promise<string[]> => {
  const tests: string[] = [];
  const params: unknown[] = [];
  const ids: string[] = [];
  for (const title of titles) {
    const test = ruleSql(title.rule);
    if (!test) continue;
    tests.push(`(${test.sql}) AS "t${ids.length}"`);
    params.push(userid, ...test.params);
    ids.push(title.id);
  }
  const found: string[] = [];
  if (tests.length > 0) {
    const [row] = await em.execute<Record<string, boolean>[]>(`SELECT ${tests.join(", ")}`, params);
    ids.forEach((id, index) => {
      if (row?.[`t${index}`] === true) found.push(id);
    });
  }
  found.push(...(await achievementTitles(em, userid, titles, now)));
  return found;
};

/** The stored titles: id → unix seconds first seen. */
const storedTitles = async (em: EntityManager, userid: number): Promise<Map<string, number>> => {
  const rows = await em.execute<{ title_id: string; earned_at: Date | string }[]>(
    `SELECT title_id, earned_at FROM bym.player_title WHERE userid = ?`,
    [userid],
  );
  return new Map(rows.map((row) => [row.title_id, Math.floor(new Date(row.earned_at).getTime() / 1000)]));
};

/**
 * Every title `userid` has earned (id → unix seconds first seen), storing the
 * ones the data shows that were not stored yet. Titles no longer in the
 * catalogue are left out.
 */
export const earnedTitles = async (em: EntityManager, userid: number, now: Date = new Date()): Promise<Map<string, number>> => {
  const [stored, found] = await Promise.all([storedTitles(em, userid), workOutTitles(em, userid, now)]);
  const fresh = found.filter((id) => !stored.has(id));
  if (fresh.length > 0) {
    await em.execute(
      `INSERT INTO bym.player_title (userid, title_id, earned_at)
       SELECT ?, id, ? FROM unnest(?::text[]) AS id ON CONFLICT DO NOTHING`,
      [userid, now, `{${fresh.join(",")}}`],
    );
    const at = Math.floor(now.getTime() / 1000);
    for (const id of fresh) stored.set(id, at);
  }
  for (const id of [...stored.keys()]) if (!titleById(id)) stored.delete(id);
  return stored;
};

/** The player's shown title id as stored (not checked against the catalogue). */
const shownTitleId = async (em: EntityManager, userid: number): Promise<string | null> => {
  const [row] = await em.execute<{ title: string | null }[]>(`SELECT title FROM bym.player_profile WHERE userid = ?`, [userid]);
  return row?.title ?? null;
};

/** The winner titles, won ones marked, as the list's first entries. */
const winnerViews = (wins: Awaited<ReturnType<typeof winsOf>>): TitleView[] =>
  WINNER_TITLES.map(({ id, name, how }) => {
    const win = wins.get(id);
    return {
      id,
      name,
      how,
      group: "event",
      rarity: "winner",
      earned: win !== undefined,
      ...(win && { earnedAt: win.endedAt, win: { place: win.place, event: win.event } }),
    };
  });

/**
 * The player's own title list: the winner titles, then every title in play in the catalogue's order,
 * earned or not, and the shown one. Titles out of play (`INFERNO_NEXT` off)
 * and direct awards (Dominion Champion) are listed only for players who
 * already hold them. Staff titles and given ones come first, and only for who
 * holds them: nobody else learns of them here.
 */
export const readTitleList = async (em: EntityManager, userid: number, now: Date = new Date()): Promise<TitleList> => {
  const [earned, shown, staff, wins] = await Promise.all([
    earnedTitles(em, userid, now),
    shownTitleId(em, userid),
    staffTitlesOf(em, userid),
    winsOf(em, userid),
  ]);
  const given = givenTitlesOf(userid);
  const inPlay = new Set(titlesInPlay(infernoConfig.next).map((title) => title.id));
  return {
    titles: [
      ...staff.map(({ id, name, how, group }): TitleView => ({ id, name, how, group, rarity: "staff", earned: true })),
      ...given.map(({ id, name, how, group }): TitleView => ({ id, name, how, group, rarity: "legendary", earned: true })),
      ...winnerViews(wins),
      ...TITLES.filter((title) => earned.has(title.id) || (title.rule.kind !== "awarded" && inPlay.has(title.id))).map((title): TitleView => {
        const at = earned.get(title.id);
        return {
          id: title.id,
          name: title.name,
          how: title.how,
          group: title.group,
          rarity: titleRarity(title.id),
          earned: at !== undefined,
          ...(at !== undefined && { earnedAt: at }),
        };
      }),
    ],
    shown: shown && (earned.has(shown) || wins.has(shown) || [...staff, ...given].some((title) => title.id === shown)) ? shown : null,
  };
};

export type ShowTitleResult = { outcome: "shown"; shown: string | null } | { outcome: "unknown" | "notEarned" };

/** Shows `titleId` under the player's name, or none for null. Only an earned title can be shown. */
export const showTitle = async (
  em: EntityManager,
  userid: number,
  titleId: string | null,
  now: Date = new Date(),
): Promise<ShowTitleResult> => {
  // A staff or given title nobody but its holder knows of is "unknown" to everyone else.
  if (titleId !== null && !givenTitlesOf(userid).some((title) => title.id === titleId) && !(await heldStaffTitle(em, userid, titleId))) {
    const winner = winnerTitleById(titleId) !== undefined;
    if (!winner && !titleById(titleId)) return { outcome: "unknown" };
    const held = winner ? await winsOf(em, userid) : await earnedTitles(em, userid, now);
    if (!held.has(titleId)) return { outcome: "notEarned" };
  }
  await em.execute(
    `INSERT INTO bym.player_profile (userid, bio, photo_version, photo_hidden, upload_blocked, updated_at, title)
     VALUES (?, '', 0, false, false, now(), ?)
     ON CONFLICT (userid) DO UPDATE SET title = EXCLUDED.title, updated_at = now()`,
    [userid, titleId],
  );
  return { outcome: "shown", shown: titleId };
};

/**
 * A stored shown title as a profile carries it; null for none or one no
 * longer in the catalogue. `win`: the player's win of it (`shownWinSql`);
 * without one a winner title is not shown.
 */
export const shownTitleOf = (stored: string | null | undefined, win: TitleWin | null = null): ShownTitle | null => {
  const winner = stored ? winnerTitleById(stored) : undefined;
  if (winner) return win && { id: winner.id, name: winner.name, rarity: "winner", win };
  const title = stored ? titleById(stored) : undefined;
  return title ? { id: title.id, name: title.name, rarity: titleRarity(title.id) } : null;
};

/** The title `userid`'s profile shows: {@link shownTitleOf}, or a staff or given title while they hold it. */
export const profileTitleOf = async (
  em: EntityManager,
  userid: number,
  stored: string | null | undefined,
  win: TitleWin | null = null,
): Promise<ShownTitle | null> => {
  if (!stored) return null;
  const given = givenTitlesOf(userid).find((title) => title.id === stored);
  if (given) return { id: given.id, name: given.name, rarity: "legendary" };
  const staff = await heldStaffTitle(em, userid, stored);
  return staff ? { id: staff.id, name: staff.name, rarity: "staff" } : shownTitleOf(stored, win);
};

/**
 * Stores the Frostmaw title of a player whose Wasteland row is about to start
 * the run that began at `runStart` (unix s), which clears
 * `throne_cleared_at`. Call it inside the reset's transaction, just before
 * it (`wastelandStore.ts` `lockWasteland`); a row already in that run is left alone.
 */
export const keepFrostmawTitle = async (em: EntityManager, userid: number, runStart: number): Promise<void> => {
  const title = TITLES.find((one) => one.rule.kind === "frostmawThrone");
  if (!title) return;
  await em.execute(
    `INSERT INTO bym.player_title (userid, title_id, earned_at)
     SELECT userid, ?, throne_cleared_at FROM bym.frostmaw_wasteland
      WHERE userid = ? AND throne_cleared_at IS NOT NULL AND run_start IS DISTINCT FROM to_timestamp(?)
     ON CONFLICT DO NOTHING`,
    [title.id, userid, runStart],
  );
};
