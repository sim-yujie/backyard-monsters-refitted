import type { EntityManager } from "@mikro-orm/core";
import { DefenceReplay } from "../../database/models/defencereplay.model.js";
import { Notification } from "../../database/models/notification.model.js";
import { infernoConfig } from "../../config/InfernoConfig.js";
import { readInfernoProgress } from "../inferno/infernoProgress.js";
import { korathUnlocked } from "../inferno/korath.js";
import { playersAndPhotos } from "../profile/visiblePhoto.js";
import { utcDay } from "./state.js";

/**
 * What the Notice Board's Today tab gathers from records that already exist
 * (beta 12): "while you were away" from the defence replays (who attacked,
 * the loot they took, the damage) and the notifications the catch-up wrote
 * (builds and upgrades that finished), and the unlocks not yet seen (Korath,
 * from `inferno_progress`).
 */

/** The most attacks and the most finished builds listed. */
export const AWAY_ATTACKS = 6;
export const AWAY_BUILDS = 6;

/** With no visit before (a first read), the list looks back this far: one day. */
export const FIRST_LOOK_BACK_S = 24 * 60 * 60;

export interface AwayAttack {
  id: number;
  attacker: { name: string; pic: string | null; userid: number | null; photo: number | null };
  landedAt: number;
  damageDone: number;
  damageAfter: number;
  loot: Partial<Record<"r1" | "r2" | "r3" | "r4", number>>;
}

export interface AwayBuild {
  kind: "build" | "upgrade" | "fortify";
  id: number;
  type: number;
  level: number;
  at: number;
}

export interface AwayView {
  since: number | null;
  attacks: AwayAttack[];
  builds: AwayBuild[];
}

export interface UnlockView {
  id: "korath";
  at: number | null;
}

const secondsOf = (at: Date | string): number => Math.floor(new Date(at).getTime() / 1000);

const lootOf = (raw: unknown): AwayAttack["loot"] => {
  const loot: AwayAttack["loot"] = {};
  if (typeof raw !== "object" || raw === null) return loot;
  for (const key of ["r1", "r2", "r3", "r4"] as const) {
    const amount = Number((raw as Record<string, unknown>)[key]);
    if (Number.isFinite(amount) && amount > 0) loot[key] = Math.floor(amount);
  }
  return loot;
};

/** The attacks on the player's yards that landed after `since`, newest first. */
export const awayAttacks = async (em: EntityManager, userid: number, since: number): Promise<AwayAttack[]> => {
  const rows = await em.find(
    DefenceReplay,
    { defender_userid: userid, landed_at: { $gt: new Date(since * 1000) } },
    {
      fields: ["id", "attacker_userid", "attacker_username", "attacker_pic_square", "landed_at", "damage_before", "damage_after", "loot"],
      orderBy: { landed_at: "DESC", id: "DESC" },
      limit: AWAY_ATTACKS,
    },
  );
  if (rows.length === 0) return [];
  // `execute` is the Postgres manager's; every caller hands one in.
  const attackers = await playersAndPhotos(em as never, rows.map((row) => Number(row.attacker_userid)));
  return rows.map((row) => {
    const attacker = Number(row.attacker_userid);
    const known = attackers.has(attacker);
    return {
      id: Number(row.id),
      attacker: {
        name: row.attacker_username,
        pic: row.attacker_pic_square ?? null,
        userid: known ? attacker : null,
        photo: attackers.get(attacker) ?? null,
      },
      landedAt: secondsOf(row.landed_at),
      damageDone: Math.max(0, Number(row.damage_after) - Number(row.damage_before)),
      damageAfter: Number(row.damage_after),
      loot: lootOf(row.loot),
    };
  });
};

const BUILD_KINDS = new Set(["build", "upgrade", "fortify"]);

/**
 * A notification row's finished builds. Each `completed` entry is
 * `{ kind, id, t, at, detail: { level, fort? } }` (`catchUp`'s jobs).
 */
export const buildsOf = (jobs: readonly unknown[]): AwayBuild[] => {
  const builds: AwayBuild[] = [];
  for (const job of jobs) {
    if (typeof job !== "object" || job === null) continue;
    const entry = job as Record<string, unknown>;
    if (typeof entry.kind !== "string" || !BUILD_KINDS.has(entry.kind)) continue;
    const detail = (typeof entry.detail === "object" && entry.detail !== null ? entry.detail : {}) as Record<string, unknown>;
    const level = Number(entry.kind === "fortify" ? (detail.fort ?? detail.level) : detail.level);
    const id = Number(entry.id);
    const type = Number(entry.t);
    const at = Number(entry.at);
    if (![level, id, type, at].every(Number.isFinite)) continue;
    builds.push({ kind: entry.kind as AwayBuild["kind"], id, type, level, at });
  }
  return builds;
};

/**
 * Builds, upgrades and fortifies that finished on the main yard after
 * `since`, from the notification list (`services/notifications`), newest
 * first, one line per building (its highest level).
 */
export const awayBuilds = async (em: EntityManager, userid: number, since: number): Promise<AwayBuild[]> => {
  const rows = await em.find(
    Notification,
    { userid, baseid: null, kind: { $in: ["away", "jobs"] }, created_at: { $gt: new Date(since * 1000) } },
    { orderBy: { created_at: "DESC", id: "DESC" }, limit: 20 },
  );
  const byBuilding = new Map<number, AwayBuild>();
  for (const row of rows) {
    for (const build of buildsOf(row.jobs ?? [])) {
      if (build.at <= since) continue;
      const kept = byBuilding.get(build.id);
      if (!kept || build.level > kept.level || (build.level === kept.level && build.at > kept.at)) byBuilding.set(build.id, build);
    }
  }
  return [...byBuilding.values()].sort((a, b) => b.at - a.at || b.id - a.id).slice(0, AWAY_BUILDS);
};

/** "While you were away" from `awayFrom` (a first read looks back {@link FIRST_LOOK_BACK_S}). */
export const awayView = async (em: EntityManager, userid: number, awayFrom: number | null, now: number): Promise<AwayView> => {
  const since = awayFrom ?? now - FIRST_LOOK_BACK_S;
  // One after the other: both run on the yard request's own transaction.
  const attacks = await awayAttacks(em, userid, since);
  const builds = await awayBuilds(em, userid, since);
  return { since: awayFrom, attacks, builds };
};

/**
 * The unlocks to show: Korath once he is unlocked and the new Inferno is on,
 * until the UTC day after the player was shown him (his poster stays up for
 * the rest of that day, no longer NEW).
 */
export const unlocksFor = async (
  em: EntityManager,
  userid: number,
  now: number,
  enabled: boolean = infernoConfig.enabled,
): Promise<UnlockView[]> => {
  if (!enabled) return [];
  const progress = await readInfernoProgress(em, userid);
  if (!korathUnlocked(progress)) return [];
  if (progress.korathNoticeAt !== null && utcDay(progress.korathNoticeAt) !== utcDay(now)) return [];
  return [{ id: "korath", at: progress.korathUnlockedAt }];
};
