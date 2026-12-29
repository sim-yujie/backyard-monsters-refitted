import type { EntityManager } from "@mikro-orm/postgresql";

import { calculateBaseLevel } from "../base/calculateBaseLevel.js";
import type { BuildingData, BuildingHealthData } from "../../types/BuildingData.js";
import { countdownsOf, isDamaged } from "../yard/buildingJobs.js";
import { ACTIVITY_TTL_SECONDS, activeKey, utcDay } from "../stats/activity.js";
import { browserSummary } from "./bugReportsAdmin.js";
import { ownerPictures, type OwnerPicture } from "./ownerPicture.js";
import { listShinyAwards, type ShinyAwardView } from "./shinyAwards.js";

/**
 * One player for the new dashboard (docs/design/new-dashboard.md): who they
 * are, the days they played, their yard in short and the errors their game
 * had. What other lists already answer (moderation, attacks, reports) is read
 * there. Read-only. No address (IP) is ever sent, and the email only masked:
 * {@link playerEmail} is the owner's own press.
 */

/** Days of play kept, today included (`stats/activity.ts`). */
export const VISIT_DAYS = ACTIVITY_TTL_SECONDS / 86_400;

/** A building being built, upgraded or fortified in the main yard, as last saved. */
export interface YardJob {
  /** The building's type number; the page has the names. */
  readonly type: number;
  readonly level: number;
  readonly kind: "build" | "upgrade" | "fortify";
  /**
   * When its timer runs out, counted from the last save. The job is finished
   * when the yard is next opened, so a time in the past is normal while the
   * player is away. Null while the building is damaged: its timer waits.
   */
  readonly endsAt: string | null;
}

export interface PlayerYard {
  readonly townHall: number;
  readonly level: number;
  readonly shiny: number;
  /** The four resources as last saved. */
  readonly resources: { readonly twigs: number; readonly pebbles: number; readonly putty: number; readonly goo: number };
  readonly buildings: number;
  readonly damaged: number;
  readonly jobs: readonly YardJob[];
  readonly savedAt: string | null;
  readonly protectedUntil: string | null;
  readonly mapRoom: number;
}

export interface PlayerError {
  readonly message: string;
  readonly place: string;
  readonly lastSeen: string;
  readonly gameVersion: string;
  /** Where in the game: "yard", "attack". */
  readonly screen: string;
}

export interface PlayerPage {
  readonly userid: number;
  readonly username: string;
  /** What the game shows for them; a reported or hidden photo is left out. */
  readonly picture: OwnerPicture;
  readonly bot: boolean;
  readonly gameTeam: boolean;
  /** When their yard was made. */
  readonly joinedAt: string | null;
  readonly lastSeenAt: string | null;
  readonly look: string | null;
  readonly country: string | null;
  readonly alliance: string | null;
  readonly discordTag: string | null;
  /** "p•••••t@e•••••.com". */
  readonly emailMasked: string;
  /** From their latest report in the game, or null. */
  readonly device: { readonly device: string; readonly browser: string; readonly gameVersion: string; readonly at: string } | null;
  /** Oldest first, today last; null when the record could not be read. */
  readonly visits: readonly { readonly day: string; readonly played: boolean }[] | null;
  /** Null while they have no yard. */
  readonly yard: PlayerYard | null;
  readonly errors: readonly PlayerError[];
  /** Newest first. */
  readonly shinyGiven: readonly ShinyAwardView[];
}

export const maskEmail = (email: string): string => {
  const at = email.lastIndexOf("@");
  if (at < 1) return "•••••";
  const [name, host] = [email.slice(0, at), email.slice(at + 1)];
  const dot = host.lastIndexOf(".");
  return `${name[0]}•••••${name.length > 2 ? name.at(-1) : ""}@${host[0] ?? ""}•••••${dot > 0 ? host.slice(dot) : ""}`;
};

const iso = (raw: Date | string | null | undefined): string | null => (raw === null || raw === undefined ? null : new Date(raw).toISOString());
const seconds = (raw: unknown): string | null => (Number(raw) > 0 ? new Date(Number(raw) * 1000).toISOString() : null);
const whole = (raw: unknown): number => Math.floor(Number(raw)) || 0;

type Building = Record<string, unknown>;

/** The jobs running in a yard, first to finish first. */
export const yardJobs = (buildingdata: Record<string, Building> | null, health: Record<string, unknown> | null, savetime: number): YardJob[] => {
  const jobs: (YardJob & { left: number })[] = [];
  for (const [id, building] of Object.entries(buildingdata ?? {})) {
    if (!building || typeof building !== "object") continue;
    const waits = isDamaged({ ...building, id: building.id ?? id } as unknown as BuildingData, health as BuildingHealthData | null);
    for (const { kind, left } of countdownsOf(building)) {
      jobs.push({ type: whole(building.t), level: whole(building.l), kind, endsAt: waits ? null : seconds(savetime + left), left });
    }
  }
  return jobs.sort((a, b) => a.left - b.left).map(({ left: _left, ...job }) => job);
};

interface PageRow {
  userid: number;
  username: string;
  email: string;
  last_seen_at: Date | string | null;
  look_style: string | null;
  country: string | null;
  discord_tag: string | null;
  alliance: string | null;
  bot: boolean;
  basesaveid: number | null;
  thlevel: number | null;
  credits: string | number | null;
  points: string | null;
  basevalue: string | null;
  savetime: string | number | null;
  createtime: string | number | null;
  protected: string | number | null;
  mapversion: number | null;
  resources: Record<string, unknown> | null;
  buildingdata: Record<string, Building> | null;
  buildinghealthdata: Record<string, unknown> | null;
}

export interface VisitRedis {
  send(command: string, args: string[]): Promise<unknown>;
}

const visitsOf = async (redis: VisitRedis, userid: number, now: number): Promise<PlayerPage["visits"]> => {
  const days = Array.from({ length: VISIT_DAYS }, (_, i) => utcDay(now - (VISIT_DAYS - 1 - i) * 86_400_000));
  try {
    return await Promise.all(days.map(async (day) => ({ day, played: Number(await redis.send("SISMEMBER", [activeKey(day), String(userid)])) === 1 })));
  } catch {
    return null;
  }
};

/** The player's page, or null when there is no such player. */
export const playerPage = async (
  em: EntityManager,
  redis: VisitRedis,
  userid: number,
  isGameTeam: (userid: number) => boolean,
  now = Date.now()
): Promise<PlayerPage | null> => {
  const [row] = await em.execute<PageRow[]>(
    `SELECT u.userid, u.username, u.email, u.last_seen_at, u.look_style, u.country, u.discord_tag, a.name AS alliance,
            (b.userid IS NOT NULL AND b.state <> 'seeded') AS bot,
            s.basesaveid, s.thlevel, s.credits, s.points, s.basevalue, s.savetime, s.createtime, s.protected, s.mapversion,
            s.resources, s.buildingdata, s.buildinghealthdata
       FROM bym."user" u
       LEFT JOIN bym.alliance a ON a.id = u.alliance_id
       LEFT JOIN bym.bot b ON b.userid = u.userid
       LEFT JOIN bym.save s ON s.basesaveid = u.save_basesaveid
      WHERE u.userid = ?`,
    [userid]
  );
  if (!row) return null;
  const [visits, [report], errors, awards, pictures] = await Promise.all([
    visitsOf(redis, userid, now),
    em.execute<{ device: string; user_agent: string; game_version: string; created_at: Date | string }[]>(
      `SELECT device, user_agent, game_version, created_at FROM bym.bug_report WHERE userid = ? AND source = 'game' ORDER BY id DESC LIMIT 1`,
      [userid]
    ),
    em.execute<{ message: string; place: string; last_seen: Date | string; game_version: string; screen: string }[]>(
      `SELECT e.message, e.place, max(r.last_seen) AS last_seen, e.game_version, e.screen
         FROM bym.app_error_reporter r JOIN bym.app_error e ON e.id = r.error_id
        WHERE r.userid = ? AND e.level = 'error' GROUP BY e.id ORDER BY 3 DESC LIMIT 5`,
      [userid]
    ),
    listShinyAwards(em, { userid, limit: 20 }),
    ownerPictures(em, [userid]),
  ]);
  const resources = row.resources ?? {};
  const buildings = Object.values(row.buildingdata ?? {});
  const protectedUntil = Number(row.protected) * 1000 > now ? seconds(row.protected) : null;
  return {
    userid: Number(row.userid),
    username: row.username,
    picture: pictures.get(Number(row.userid)) ?? { pic: null, photo: null },
    bot: row.bot === true,
    gameTeam: isGameTeam(Number(row.userid)),
    joinedAt: seconds(row.createtime),
    lastSeenAt: iso(row.last_seen_at),
    look: row.look_style,
    country: row.country,
    alliance: row.alliance,
    discordTag: row.discord_tag,
    emailMasked: maskEmail(row.email),
    device: report ? { device: report.device, browser: browserSummary(report.user_agent), gameVersion: report.game_version, at: iso(report.created_at)! } : null,
    visits,
    yard:
      row.basesaveid === null
        ? null
        : {
            townHall: whole(row.thlevel),
            level: calculateBaseLevel(String(row.points ?? 0), String(row.basevalue ?? 0)),
            shiny: whole(row.credits),
            resources: { twigs: whole(resources.r1), pebbles: whole(resources.r2), putty: whole(resources.r3), goo: whole(resources.r4) },
            buildings: buildings.length,
            damaged: Object.keys(row.buildinghealthdata ?? {}).length,
            jobs: yardJobs(row.buildingdata, row.buildinghealthdata, Number(row.savetime)),
            savedAt: seconds(row.savetime),
            protectedUntil,
            mapRoom: whole(row.mapversion),
          },
    errors: errors.map((error) => ({ message: error.message, place: error.place, lastSeen: iso(error.last_seen)!, gameVersion: error.game_version, screen: error.screen })),
    shinyGiven: awards.awards,
  };
};

/** The whole email, for the owner's "Show email". */
export const playerEmail = async (em: EntityManager, userid: number): Promise<string | null> =>
  (await em.execute<{ email: string }[]>(`SELECT email FROM bym."user" WHERE userid = ?`, [userid]))[0]?.email ?? null;
