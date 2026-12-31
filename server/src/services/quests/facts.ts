import type { EntityManager } from "@mikro-orm/core";
import type { EntityManager as SqlEntityManager } from "@mikro-orm/postgresql";

import { infernoConfig } from "../../config/InfernoConfig.js";
import { BaseType } from "../../enums/Base.js";
import { AttackPermission, MapRoom2, MapRoomCell, MapRoomVersion } from "../../enums/MapRoom.js";
import { mainYardRange, outpostRange } from "../../game-rules/maproom/range.js";
import type { NeighbourData } from "../../types/NeighbourData.js";
import { logger } from "../../utils/logger.js";
import { calculateBaseLevel } from "../base/calculateBaseLevel.js";
import { findOverworldNeighbours } from "../maproom/v1/findOverworldNeighbours.js";
import { mr1LevelPermission, vengeanceOwed } from "../maproom/v1/mr1AttackRules.js";
import { hasCoords, yardsInReach, type CellCoords, type OutpostEntry } from "../maproom/v2/rangeCheck.js";
import { sqlCanGiftToday, sqlHasFriend } from "./friends.js";
import { nextUtcMidnight, utcDay } from "./period.js";
import { questsJson, readQuests, type QuestSave } from "./state.js";

/**
 * What only the database knows about whether a daily quest can be done today
 * (owner, Review Desk quest-feed1, 17 Dec 2026; the rule is `doable.ts`):
 *
 * - **Send a gift**: a friend of level 5+, friends for 12 hours, with a main
 *   yard and no gift from the player yet today (`controllers/friends/gift.ts`).
 * - **Attack a player**: a yard of another player the player can launch an
 *   attack on today, as `baseModeAttack.ts` decides, by the player's own Map
 *   Room (`playerMapVersion`):
 *   - Map Room 1: only neighbours on the player's list, within the level gap
 *     or with vengeance (`v1/mr1AttackRules.ts`). The list is re-searched when
 *     the Map Room opens and too few can be attacked, so: an entry on the
 *     cached list the level rule allows, or else one real player a fresh
 *     search would find (`findOverworldNeighbours`: Map Room 1 main yards
 *     within 7 levels, seen in 30 days). One row read, then at most one
 *     indexed search.
 *   - Map Room 2: another player's main yard or outpost on the player's world
 *     within the Flinger reach of their main yard or one of their outposts
 *     (`v2/rangeCheck.ts`, the attack's own rule), whose damage protection
 *     ends before the day does. One query on `world_map_cell` by the
 *     (world, map version, x, y) index over the boxes the yards reach, plus
 *     the Flinger levels (`flingerLevelsNow`). The alliance's extra cell of
 *     reach is left out, so a yard only it reaches does not count.
 *   - Map Room 3: attacks are closed (`mapRoom3ClosedErr`), so never.
 *   - Any Map Room, when nothing above is in reach: the player's own Inferno
 *     yard with a neighbour on its kept list ({@link sqlInfernoAttackable},
 *     one row by its key), since an attack on a player's Inferno yard counts
 *     too (owner, 31 Dec 2026). The list is not searched again here.
 *   Online players and truces block an attack for a while only; they are not
 *   read.
 *
 * Read once a day per player, before the day's quests are picked
 * ({@link refreshQuestFacts}), and on the free swap. Both run only once the
 * server has set the reader at boot ({@link setQuestFactsReader}); unset in
 * tests, so the yard action wrapper stays pure there.
 */

const sql = (em: EntityManager): SqlEntityManager => em as SqlEntityManager;

/** The Map Room building: no attack quest without it (`game-data/quests.ts`). */
const MAP_ROOM_TYPE = 11;

/** The facts read for one player. */
export interface QuestFacts {
  /** A friend to help or gift (the social quests' choice, `sqlHasFriend`). */
  hasFriend: boolean;
  /** A friend who can still take a gift from the player today. */
  canGift: boolean;
  /** A player's yard in attack reach today. */
  attackable: boolean;
}

/** The parts of a main save the facts read. */
export interface QuestFactsSave extends QuestSave {
  type?: string;
  baseid?: string;
  mapversion?: number | null;
  worldid?: string | null;
  homebase?: readonly (string | number)[] | null;
  outposts?: readonly OutpostEntry[] | null;
  /** The base id of their Inferno yard, 0 or absent without one. */
  baseid_inferno?: number | null;
  flinger?: number;
  points?: string;
  basevalue?: string;
}

/** Flinger levels as of now, by base id (`flingerLevelsNow`); a stand-in for tests. */
export type FlingerLevels = (baseids: readonly string[]) => Promise<ReadonlyMap<string, number | undefined>>;

const flingerLevelsNow: FlingerLevels = async (baseids) =>
  (await import("../yard/flingerLevelsNow.js")).flingerLevelsNow(baseids);

// --- Map Room 2 ---------------------------------------------------------------

/** A box of cells, inclusive, inside the map (no wrap). */
export interface CellBox {
  x0: number;
  x1: number;
  y0: number;
  y1: number;
}

/** `[from, to]` on a ring of `size`, as one or two plain ranges. */
const ringRanges = (from: number, to: number, size: number): [number, number][] => {
  if (to - from + 1 >= size) return [[0, size - 1]];
  const a = ((from % size) + size) % size;
  const b = ((to % size) + size) % size;
  return a <= b ? [[a, b]] : [[a, size - 1], [0, b]];
};

/**
 * The boxes of cells within `range` steps of each yard, split where the world
 * wraps. A hex step moves x and y by at most one each, so the box holds every
 * cell in reach (the range rule's own sweep, `outpostsNearCell`).
 */
export const reachBoxes = (yards: readonly { x: number; y: number; range: number }[]): CellBox[] => {
  const boxes: CellBox[] = [];
  for (const { x, y, range } of yards) {
    if (!(range > 0) || !Number.isFinite(x) || !Number.isFinite(y)) continue;
    for (const [x0, x1] of ringRanges(x - range, x + range, MapRoom2.WIDTH)) {
      for (const [y0, y1] of ringRanges(y - range, y + range, MapRoom2.HEIGHT)) boxes.push({ x0, x1, y0, y1 });
    }
  }
  return boxes;
};

/** The player's yards and their Flinger levels, as the Map Room 2 range rule reads them. */
export interface Mr2Reach {
  mainBaseid: string;
  homebase: readonly (string | number)[] | null | undefined;
  flinger: number | undefined;
  outposts: readonly OutpostEntry[];
  outpostFlingers: ReadonlyMap<string, number | undefined>;
}

/** The boxes the player's main yard and outposts reach. */
export const mr2Boxes = (reach: Mr2Reach): CellBox[] => {
  const [homeX, homeY] = (reach.homebase ?? []).map(Number);
  const yards = [
    { x: homeX!, y: homeY!, range: mainYardRange(reach.flinger) },
    ...reach.outposts.map(([x, y, baseid]) => ({ x: Number(x), y: Number(y), range: outpostRange(reach.outpostFlingers.get(baseid)) })),
  ];
  return reachBoxes(yards);
};

/** Whether any of `cells` is in the player's reach, by the attack's own rule (`yardsInReach`). */
export const anyInReach = (cells: readonly CellCoords[], reach: Mr2Reach): boolean =>
  cells.some((cell) => hasCoords(cell) && yardsInReach({ ...reach, cell }).length > 0);

/** At most this many candidate cells are read; the boxes are close to the reach, so the first few decide. */
const MR2_CANDIDATES = 200;

/**
 * Whether a Map Room 2 player has another player's yard in reach whose
 * protection ends before `dayEnd`.
 */
export const sqlMr2Attackable = async (
  em: EntityManager,
  save: QuestFactsSave,
  dayEnd: number,
  flingers: FlingerLevels = flingerLevelsNow
): Promise<boolean> => {
  if (!save.worldid || !save.baseid) return false;
  const outposts = (save.outposts ?? []).filter((one) => Array.isArray(one) && typeof one[2] === "string");
  const levels = await flingers([save.baseid, ...outposts.map((one) => one[2])]);
  const reach: Mr2Reach = {
    mainBaseid: save.baseid,
    homebase: save.homebase,
    flinger: levels.has(save.baseid) ? levels.get(save.baseid) : save.flinger,
    outposts,
    outpostFlingers: levels,
  };
  const boxes = mr2Boxes(reach);
  if (boxes.length === 0) return false;
  const where = boxes.map(() => "(c.x BETWEEN ? AND ? AND c.y BETWEEN ? AND ?)").join(" OR ");
  const rows = await sql(em).execute<{ x: number; y: number }[]>(
    `SELECT c.x, c.y
       FROM bym.world_map_cell c
       JOIN bym.save s ON s.baseid = c.baseid
      WHERE c.world_id = ? AND c.map_version = ?
        AND c.base_type IN (?, ?) AND c.uid > 0 AND c.uid <> ?
        AND s.type IN (?, ?) AND COALESCE(s.protected, 0) < ?
        AND (${where})
      LIMIT ?`,
    [
      save.worldid,
      MapRoomVersion.V2,
      MapRoomCell.HOMECELL,
      MapRoomCell.OUTPOST,
      save.userid,
      BaseType.MAIN,
      BaseType.OUTPOST,
      dayEnd,
      ...boxes.flatMap((box) => [box.x0, box.x1, box.y0, box.y1]),
      MR2_CANDIDATES,
    ]
  );
  return anyInReach(rows.map((row) => ({ x: Number(row.x), y: Number(row.y) })), reach);
};

// --- Map Room 1 ---------------------------------------------------------------

/** Whether the cached Map Room 1 list holds a neighbour the level rule lets the player attack. */
export const mr1ListAttackable = (
  neighbours: readonly NeighbourData[] | null | undefined,
  userid: number,
  level: number,
  now: number
): boolean =>
  (neighbours ?? []).some(
    (entry) =>
      Number(entry?.userid) > 0 &&
      Number(entry.userid) !== userid &&
      mr1LevelPermission({
        attackerLevel: level,
        defenderLevel: Number(entry.level) || 1,
        vengeance: vengeanceOwed(entry, now),
      }) !== AttackPermission.LEVEL_RESTRICTION
  );

/** Whether a Map Room 1 player has a neighbour to attack, or a fresh search would find one. */
export const sqlMr1Attackable = async (em: EntityManager, save: QuestFactsSave, now: number): Promise<boolean> => {
  const level = calculateBaseLevel(String(save.points ?? "0"), String(save.basevalue ?? "0"));
  const [row] = await sql(em).execute<{ neighbors: NeighbourData[] | string | null }[]>(
    `SELECT neighbors FROM bym.maproom WHERE userid = ?`,
    [save.userid]
  );
  const cached = typeof row?.neighbors === "string" ? (JSON.parse(row.neighbors) as NeighbourData[]) : row?.neighbors;
  if (mr1ListAttackable(cached, save.userid, level, now)) return true;
  const found = await findOverworldNeighbours(
    sql(em),
    { userid: save.userid },
    { points: String(save.points ?? "0"), basevalue: String(save.basevalue ?? "0") },
    { now: new Date(now * 1000) }
  );
  return found.length > 0;
};

// --- The Inferno ----------------------------------------------------------------

/**
 * Whether the Inferno map's kept list names another player. Everyone on it was
 * within the level range when it was made (or is owed revenge), and the map
 * searches again by itself when it runs thin (`infernoNeighbours.ts`).
 */
export const sqlInfernoAttackable = async (em: EntityManager, save: QuestFactsSave): Promise<boolean> => {
  if (!(Number(save.baseid_inferno) > 0) || !infernoConfig.enabled) return false;
  const [row] = await sql(em).execute<{ neighbors: NeighbourData[] | string | null }[]>(
    `SELECT neighbors FROM bym.maproom_inferno WHERE userid = ?`,
    [save.userid]
  );
  const kept = typeof row?.neighbors === "string" ? (JSON.parse(row.neighbors) as NeighbourData[]) : row?.neighbors;
  return (kept ?? []).some((entry) => Number(entry?.userid) > 0 && Number(entry.userid) !== save.userid);
};

// --- Any Map Room ---------------------------------------------------------------

/** Whether the player has a player's yard to attack today, by their own Map Room or in the Inferno. */
export const sqlAttackable = async (
  em: EntityManager,
  save: QuestFactsSave,
  now: number,
  flingers: FlingerLevels = flingerLevelsNow
): Promise<boolean> =>
  (await sqlOverworldAttackable(em, save, now, flingers)) || (await sqlInfernoAttackable(em, save));

/** The Overworld's half of {@link sqlAttackable}. */
const sqlOverworldAttackable = async (
  em: EntityManager,
  save: QuestFactsSave,
  now: number,
  flingers: FlingerLevels
): Promise<boolean> => {
  const hasMapRoom = Object.values(save.buildingdata ?? {}).some((building) => Number(building?.t) === MAP_ROOM_TYPE);
  if (!hasMapRoom) return false;
  switch (Number(save.mapversion ?? MapRoomVersion.V1)) {
    case MapRoomVersion.V2:
      return sqlMr2Attackable(em, save, nextUtcMidnight(now), flingers);
    case MapRoomVersion.V3:
      return false;
    default:
      return sqlMr1Attackable(em, save, now);
  }
};

/** Every fact, read for one player's main save. */
export const sqlQuestFacts = async (em: EntityManager, save: QuestFactsSave, now: number): Promise<QuestFacts> => {
  const hasFriend = await sqlHasFriend(em, save.userid, now);
  const canGift = hasFriend && (await sqlCanGiftToday(em, save.userid, now));
  const attackable = await sqlAttackable(em, save, now);
  return { hasFriend, canGift, attackable };
};

// --- The reader -------------------------------------------------------------

export type QuestFactsReader = (em: EntityManager, save: QuestFactsSave, now: number) => Promise<QuestFacts>;

let questFactsReader: QuestFactsReader | null = null;

/** Sets the reader (`server.ts`: {@link sqlQuestFacts}); null turns the reads off. */
export const setQuestFactsReader = (reader: QuestFactsReader | null): void => {
  questFactsReader = reader;
};

/** The player's facts now, or null when no reader is set or the read failed (logged). */
export const readQuestFacts = async (em: EntityManager, save: QuestFactsSave, now: number): Promise<QuestFacts | null> => {
  if (!questFactsReader) return null;
  try {
    return await questFactsReader(em, save, now);
  } catch (err) {
    logger.error(`Reading the quest facts of user ${save.userid} failed: ${err}`);
    return null;
  }
};

/**
 * Before the day's quests are picked on a main save (today's not picked yet):
 * reads the facts and writes `hasFriend` and `attackable` on its quest record,
 * which the pick then reads. Nothing when today's are picked, so it costs a
 * read of the record on every other call. For code holding the main row's lock.
 */
export const refreshQuestFacts = async (em: EntityManager, save: QuestFactsSave, now: number): Promise<void> => {
  if (!questFactsReader || (save.type !== undefined && save.type !== BaseType.MAIN)) return;
  const record = readQuests(save.dailyquests);
  if (record.daily?.period === utcDay(now)) return;
  const facts = await readQuestFacts(em, save, now);
  if (!facts) return;
  save.dailyquests = questsJson({ ...record, hasFriend: facts.hasFriend, attackable: facts.attackable });
};
