import type { EntityManager } from "@mikro-orm/postgresql";

import { CALENDAR_LOOK_SECONDS, EVENT_END_AHEAD_SECONDS, LOOK_GAP_MANY_SECONDS, LOOK_GAP_SECONDS, MANY_OUTPOSTS, PROTECTION_AHEAD_SECONDS, type RadioKind } from "../../config/RadioTowerConfig.js";
import { BaseType } from "../../enums/Base.js";
import { costOf } from "../../game-data/buildingCosts.js";
import { monsterName } from "../../game-rules/combat/report.js";
import { siegeData } from "../../game-rules/combat/siege.js";
import { championNameOfType } from "../../game-rules/combat/stats.js";
import type { BuildingDataMap, BuildingHealthData } from "../../types/BuildingData.js";
import type { JsonObject } from "../../types/JsonObject.js";
import { visibleEvents } from "../events/schedule.js";
import { attackHeldUntil, type RecordedAttackStart } from "../base/attackWindow.js";
import { MAP_DATA_VERSION } from "../maproom/v2/mapDataVersion.js";
import { cellCoordsFromBaseId } from "../maproom/v2/rangeCheck.js";
import { RELATIVE_TRAINING_LIMIT } from "../yard/academy.js";
import { CHAMPION_STATUS, readChampions, statusOf } from "../yard/champion.js";
import { someJobSql } from "../yard/buildingJobs.js";
import { yardAsOf } from "../yard/clock/asOf.js";
import { clockStart, fromLegacy } from "../yard/clock/legacy.js";
import { labResearch } from "../yard/lab.js";
import { inRealm, monsterRealmOf, overdriveWindow, runningUnlock, unlockFinishAt } from "../yard/locker.js";
import { SIEGE_LAB_TYPE, siegeJob } from "../yard/siege.js";
import type { BuildingDetail, NewsDetail, Place } from "./words.js";

/**
 * What ended in a player's yards while they were away, and when to look next
 * (docs/design/radio-tower.md, step 2). It only reads: no yard is written, no
 * points are paid, nothing is finished.
 */

/** The columns a look reads. An outpost has only the first six (`buildingdata` is its map slice). */
export interface LookRow {
  readonly baseid: string;
  readonly type: string;
  readonly savetime: number | string | null;
  readonly buildingdata: BuildingDataMap | null;
  readonly buildinghealthdata: BuildingHealthData | null;
  /** Only while `attackid` names one. */
  readonly attacks?: readonly RecordedAttackStart[] | null;
  readonly createtime?: number | string | null;
  readonly protected?: number | string | null;
  readonly lockerdata?: JsonObject | null;
  readonly academy?: JsonObject | null;
  readonly storedata?: JsonObject | null;
  readonly champion?: unknown;
  /** A main yard: how many outposts its player owns. */
  readonly owned?: number | string | null;
}

export interface Found {
  /** The same for a job however it is heard of: from a look, or from the notice of whoever settled the yard. */
  readonly key: string;
  readonly kind: RadioKind;
  readonly at: number;
  readonly detail: BuildingDetail | NewsDetail;
}

/** How a yard is named in {@link Found.key}: notices leave the main yard's id out. */
const yardKey = (row: LookRow): string => (row.type === BaseType.MAIN ? "main" : row.baseid);
/** A building reaches a level once, whatever second it is said to have ended at. */
const buildingKey = (yard: string, id: unknown, job: string, level: number): string => `${yard}:${id}:${job}:${level}`;

const placeOf = (row: LookRow): Place =>
  row.type === BaseType.OUTPOST ? (cellCoordsFromBaseId(row.baseid) ?? "main") : row.type === BaseType.INFERNO ? "inferno" : "main";

const buildingName = (t: number, type: string): string =>
  costOf(t, type === BaseType.OUTPOST ? "outpost" : type === BaseType.INFERNO ? "inferno" : "main")?.name ?? costOf(t, "main")?.name ?? "A building";

/** Finished builds, upgrades and fortifications of one yard up to `now`, and the next one's end. */
export const buildingsOf = (row: LookRow, now: number): { found: Found[]; next: number | null } => {
  const { events, next } = yardAsOf(fromLegacy(row, now), now);
  const place = placeOf(row);
  const found = events.flatMap((event): Found[] => {
    if (event.kind === "repair") return [];
    const level = event.kind === "fortify" ? (event.fort ?? 1) : event.level;
    return [
      {
        key: buildingKey(yardKey(row), event.id, event.kind, level),
        kind: "buildings",
        at: event.at,
        detail: { job: event.kind, name: buildingName(event.t, row.type), level, place },
      },
    ];
  });
  return { found, next };
};

type MonsterNews = Extract<NewsDetail, { news: "unlock" | "hatch" | "hungry" | "weaponResearch" | "weapon" | "train" | "research" }>;
const monsterFound = (yard: string, at: number, detail: MonsterNews): Found => ({
  key: `${yard}:${detail.news}:${detail.name}:${"level" in detail ? detail.level : at}`,
  kind: "monsters",
  at,
  detail,
});

/** Every monster and champion job of a main or Inferno yard with a known end, past or to come. */
export const monstersOf = (row: LookRow, now: number): Found[] => {
  const found: Found[] = [];
  const add = (at: number, detail: MonsterNews): void => {
    if (Number.isFinite(at) && at > 0) found.push(monsterFound(yardKey(row), Math.ceil(at), detail));
  };
  const from = clockStart(row, now);
  const realm = monsterRealmOf(row);

  const unlock = runningUnlock(row.lockerdata, realm);
  if (unlock) {
    const started = Number(unlock.entry.s);
    add(unlockFinishAt(Number(unlock.entry.e), Number.isFinite(started) ? Math.max(from, started) : from, overdriveWindow(row.storedata)), {
      news: "unlock",
      name: monsterName(unlock.monster),
    });
  }
  for (const [id, entry] of Object.entries(row.academy ?? {})) {
    if (!inRealm(id, realm) || !entry || typeof entry !== "object") continue;
    const { time, level } = entry as { time?: unknown; level?: unknown };
    const ends = Number(time);
    if (time == null || !(ends > 0)) continue;
    // An old save keeps the seconds left (`catchUpTraining.ts`).
    add(ends <= RELATIVE_TRAINING_LIMIT ? ends + from : ends, { news: "train", name: monsterName(id), level: Math.max(1, Math.floor(Number(level)) || 1) + 1 });
  }
  for (const building of Object.values(row.buildingdata ?? {})) {
    const research = labResearch(building);
    if (research) add(research.endsAt, { news: "research", name: monsterName(research.monster), level: research.rank });
    const siege = siegeJob(building);
    if (siege) {
      add(siege.endsAt, { news: Number(building.t) === SIEGE_LAB_TYPE ? "weaponResearch" : "weapon", name: siegeData(siege.weapon)?.name ?? "Chaos Weapon" });
    }
  }
  for (const champion of readChampions(row.champion)) {
    const status = statusOf(champion);
    const name = championNameOfType(Number(champion.t));
    if (status === CHAMPION_STATUS.EGG) add(Number(champion.ft), { news: "hatch", name });
    // `ft` is when it wants its next meal; a day later it starves.
    if (status === CHAMPION_STATUS.ACTIVE) add(Number(champion.ft), { news: "hungry", name });
  }
  return found;
};

/** The hour before a main yard's Protection ends. */
export const protectionOf = (row: LookRow): Found[] => {
  const ends = Number(row.protected);
  return row.type === BaseType.MAIN && ends > 0 ? [{ key: `protection:${ends}`, kind: "protection", at: ends - PROTECTION_AHEAD_SECONDS, detail: { news: "protection", until: ends } }] : [];
};

/** Every shown event's start, and the day before its end when it runs longer than two. */
export const eventsOf = (now: number, shown = visibleEvents(now)): Found[] =>
  shown.flatMap(({ event, window }): Found[] => {
    const { startsAt, endsAt } = window;
    const start: Found = { key: `event:${event.title}:${startsAt}`, kind: "events", at: startsAt, detail: { news: "eventStart", name: event.title } };
    if (endsAt - startsAt <= 2 * EVENT_END_AHEAD_SECONDS) return [start];
    return [start, { key: `event:${event.title}:${endsAt}`, kind: "events", at: endsAt - EVENT_END_AHEAD_SECONDS, detail: { news: "eventEnd", name: event.title, until: endsAt } }];
  });

/** A job as a yard's catch-up lists it (`CompletedJob`), or null for one no alert tells of. `baseid` null: the main yard. */
export const finishedJob = (job: unknown, baseid: string | null, inferno: boolean): Found | null => {
  const { kind, id, t, at, detail } = job as { kind?: string; id?: unknown; t?: unknown; at?: unknown; detail?: Record<string, unknown> };
  const ended = Math.ceil(Number(at));
  // Outposts told of together, as their owner leaves them, are told as numbers (`outpostJobs`), and in the game.
  if (!(ended > 0) || !detail || detail.outpost) return null;
  const yard = baseid ?? "main";
  const monster = (news: MonsterNews): Found => monsterFound(yard, ended, news);
  switch (kind) {
    case "build":
    case "upgrade":
    case "fortify": {
      const type = inferno ? BaseType.INFERNO : baseid === null ? BaseType.MAIN : BaseType.OUTPOST;
      const level = Number(kind === "fortify" ? (detail.fort ?? detail.rune ?? 1) : detail.level);
      const place = inferno ? "inferno" : baseid === null ? "main" : (cellCoordsFromBaseId(baseid) ?? "main");
      return { key: buildingKey(yard, id, kind, level), kind: "buildings", at: ended, detail: { job: kind, name: buildingName(Number(t), type), level, place } };
    }
    case "unlock":
      return monster({ news: "unlock", name: monsterName(String(id)) });
    case "train":
      return monster({ news: "train", name: monsterName(String(id)), level: Number(detail.level) });
    case "research":
      return monster({ news: "research", name: monsterName(String(id)), level: Number(detail.rank) });
    case "siege":
      return monster({ news: Number(t) === SIEGE_LAB_TYPE ? "weaponResearch" : "weapon", name: siegeData(id as never)?.name ?? "Chaos Weapon" });
    case "championHatch":
      return monster({ news: "hatch", name: championNameOfType(Number(String(id).slice(1))) });
    default:
      return null;
  }
};

/**
 * The attack on the row that lands by the yard clock (`settleAndClaim.ts`),
 * running or not landed yet: it may still pause what seems to have ended since
 * its start. Whatever ended before was told as it began.
 */
const heldBy = (row: LookRow, now: number): { from: number; until: number } | null => {
  const attack = row.attacks?.at(-1);
  if (!attack?.asof) return null;
  const until = attackHeldUntil(attack);
  return now < until ? { from: Number(attack.asof), until } : null;
};

/**
 * What `rows` hold for a player who wants `kinds`: news after `since` up to
 * `now`, when to look again, and before when not to (`scan`), whatever asks.
 * `to`: up to when all was looked at. That is before `now` while an attack
 * holds a yard, whose jobs then wait for its end.
 */
export const lookAt = (
  rows: readonly LookRow[],
  kinds: readonly string[],
  since: number,
  now: number,
  events: readonly Found[] = kinds.includes("events") ? eventsOf(now) : []
): { found: Found[]; next: number | null; scan: number; to: number } => {
  const all: Found[] = [];
  let next = Infinity;
  let outposts = 0;
  let to = now;
  for (const row of rows) {
    outposts = Math.max(outposts, Number(row.owned) || 0);
    if (kinds.includes("protection")) all.push(...protectionOf(row));
    const held = heldBy(row, now);
    if (held && (kinds.includes("buildings") || kinds.includes("monsters"))) {
      to = Math.min(to, held.from);
      next = Math.min(next, held.until);
      continue;
    }
    if (kinds.includes("buildings")) {
      const buildings = buildingsOf(row, now);
      all.push(...buildings.found);
      next = Math.min(next, buildings.next ?? Infinity);
    }
    if (kinds.includes("monsters") && row.type !== BaseType.OUTPOST) all.push(...monstersOf(row, now));
  }
  if (kinds.includes("events")) {
    all.push(...events);
    // The calendar grows without the player, so it is read again even when nothing in it is near.
    next = Math.min(next, now + CALENDAR_LOOK_SECONDS);
  }
  const found: Found[] = [];
  for (const one of all) {
    if (one.at > now) next = Math.min(next, one.at);
    else if (one.at > since) found.push(one);
  }
  const gap = outposts > MANY_OUTPOSTS && kinds.includes("buildings") ? LOOK_GAP_MANY_SECONDS : LOOK_GAP_SECONDS;
  const scan = now + gap;
  return { found: found.sort((a, b) => a.at - b.at), next: Number.isFinite(next) ? Math.max(next, scan) : null, scan, to };
};

const ATTACKS = `CASE WHEN attackid > 0 THEN attacks END AS attacks`;
const MAIN_COLUMNS = `baseid::text AS baseid, type, savetime, createtime, buildingdata, buildinghealthdata, ${ATTACKS}, protected, lockerdata, academy, storedata, champion, CASE WHEN jsonb_typeof(outposts) = 'array' THEN jsonb_array_length(outposts) END AS owned`;

/**
 * The yards a look needs: the main and Inferno yard, and for buildings each
 * outpost with a countdown, by its map slice (migration
 * `20261225_AddOutpostMapData`); an outpost without a readable slice is read whole.
 */
export const readYards = async (em: EntityManager, userid: number, kinds: readonly string[]): Promise<LookRow[]> => {
  if (!kinds.some((kind) => kind === "buildings" || kind === "monsters" || kind === "protection")) return [];
  const own = em.execute<LookRow[]>(`SELECT ${MAIN_COLUMNS} FROM bym.save WHERE userid = ? AND type IN ('${BaseType.MAIN}', '${BaseType.INFERNO}')`, [userid]);
  if (!kinds.includes("buildings")) return own;
  const slice = `mapdata->'v' = '${MAP_DATA_VERSION}'::jsonb AND mapdata->'b' IS NOT NULL`;
  const outposts = em.execute<LookRow[]>(
    `SELECT baseid::text AS baseid, type, savetime, buildinghealthdata, ${ATTACKS}, CASE WHEN ${slice} THEN mapdata->'b' ELSE buildingdata END AS buildingdata
       FROM bym.save
      WHERE saveuserid = ? AND type = '${BaseType.OUTPOST}'
        AND ((${slice}) IS NOT TRUE OR ${someJobSql("mapdata->'b'")})`,
    [userid]
  );
  return [...(await own), ...(await outposts)];
};
