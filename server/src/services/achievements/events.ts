import { LockMode, type EntityManager } from "@mikro-orm/core";
import { Save } from "../../database/models/save.model.js";
import { BaseType } from "../../enums/Base.js";
import { Tribe, Tribes } from "../../enums/Tribes.js";
import type { BuildingDataMap } from "../../types/BuildingData.js";
import { getCurrentDateTime } from "../../utils/getCurrentDateTime.js";
import { logger } from "../../utils/logger.js";
import { TOWN_HALL_TYPE } from "../yardplanner/costs.js";
import type { AchievementEvents } from "./evaluate.js";
import { recordAchievements, type AchievementsRecorded } from "./record.js";
import { readAchievements, type DailyTracks } from "./state.js";

/**
 * Achievement events the map and attacks bring about
 * (`docs/design/achievements.md` §7.2, issue #204, WP3): the ones that land
 * outside a yard action, so outside the main row's lock.
 *
 * An attack landing (the `/base/save` attack branch, the finaliser, and so
 * auto-attack) holds the defender's lock, not the attacker's main row, so its
 * event is evaluated in a short transaction of its own that takes that lock
 * (`SELECT … FOR UPDATE`, as every yard action does), as `recordTribeDestroyed`
 * counts a Map Room 1 tribe (`services/goals/tribeCounter.ts`).
 */

/** A Map Room 2 Kozu camp's `wmid`: tribe index × 10 + 1 (`tribeSaveV2.ts`). */
export const KOZU_CAMP_WMID = Tribes.indexOf(Tribe.KOZU) * 10 + 1;

/** A building health map: an id to its health, 0 for fallen. */
type HealthMap = Readonly<Record<string, unknown>> | null | undefined;

/** The defender, as {@link kozuHallFell} reads it. */
export interface DefenderLike {
  type?: string | null;
  wmid?: number | null;
  /** The player who owns the yard (an outpost's too); 0 or absent for none. */
  saveuserid?: number | null;
  buildingdata?: BuildingDataMap | null;
}

/** Fallen in a health map: present and at 0 or below. Absent is full health. */
const fallenIn = (health: HealthMap, id: string): boolean => {
  const value = health?.[id];
  return value !== undefined && value !== null && Number(value) <= 0;
};

/** Whether the defender is a Map Room 2 Kozu camp: a tribe row with the Kozu `wmid`, any level. */
export const isKozuCamp = (defender: DefenderLike): boolean =>
  defender.type === BaseType.TRIBE && Number(defender.wmid) === KOZU_CAMP_WMID;

/**
 * Whether this attack brought down a Map Room 2 camp's Town Hall, any
 * tribe's: `camps`. The Town Hall must have been standing when the attack
 * began, so a camp someone else already flattened gives nothing.
 *
 * @param defender - The camp's row, its `buildingdata` as landed.
 * @param before - `buildinghealthdata` as the attack began.
 * @param after - The battle's `buildinghealthdata`.
 */
export const campHallFell = (defender: DefenderLike, before: HealthMap, after: HealthMap): boolean => {
  if (defender.type !== BaseType.TRIBE) return false;
  return Object.entries(defender.buildingdata ?? {}).some(([key, entry]) => {
    if (Number(entry?.t) !== TOWN_HALL_TYPE) return false;
    // The id the engine knows an entry by: its `id`, else its key (`buildEngineYard`).
    const id = String(entry.id ?? key);
    return fallenIn(after, id) && !fallenIn(before, id);
  });
};

/** The same for a Kozu camp: `wm2hall` (Flash `ATTACK.as:961-963`, a Kozu Town Hall at 0 health when a wild monster attack ends). */
export const kozuHallFell = (defender: DefenderLike, before: HealthMap, after: HealthMap): boolean =>
  isKozuCamp(defender) && campHallFell(defender, before, after);

/**
 * The attacked-today tracker after attacking player `target` at `now` (Raider
 * and Warlord, beta 13); null when that player already counted this UTC day,
 * so two friends attacking each other all day count once each.
 */
export const raidStep = (daily: DailyTracks | undefined, target: number, now: number): DailyTracks | null => {
  const day = Math.floor(now / 86_400);
  const today = daily?.raidDay === day ? (daily.raided ?? []) : [];
  return today.includes(target) ? null : { ...daily, raidDay: day, raided: [...today, target] };
};

/**
 * Adds `events` to the player's achievements in a short transaction that locks
 * their main row, re-read there, and evaluates it (unlock, and pay when
 * rewards are on, `record.ts`). Null when the row is gone.
 *
 * @param em - The caller's entity manager.
 * @param basesaveid - The player's main save.
 * @param events - The event stats to add.
 * @param now - Unix seconds.
 * @param attacked - The player a landed attack hit, if one: counts once a UTC day ({@link raidStep}).
 */
export const recordAchievementEvents = (
  em: EntityManager,
  basesaveid: number,
  events: AchievementEvents,
  now: number = getCurrentDateTime(),
  attacked: number | null = null
): Promise<AchievementsRecorded | null> =>
  em.transactional(async (tx) => {
    const main = await tx.findOne(Save, { basesaveid }, { lockMode: LockMode.PESSIMISTIC_WRITE, refresh: true });
    if (!main) return null;
    let all = events;
    if (attacked !== null && attacked !== main.userid) {
      const record = readAchievements(main);
      const daily = raidStep(record.d, attacked, now);
      if (daily) {
        record.d = daily;
        main.achievements = record as unknown as Save["achievements"];
        all = { ...events, playerattacks: 1 };
      }
    }
    const recorded = await recordAchievements(tx, main, now, all);
    await tx.flush();
    return recorded;
  });

/** The biggest Putty catapult bomb (`game-rules/combat/stats.ts`), which `hugerage` counts. */
export const HUGE_RAGE_BOMB = "pu3";

/** What {@link recordAttackAchievements} reads of a landed attack. */
export interface LandedAttack {
  /** The attacker's main save. */
  attackerBasesaveid: number;
  /** The defender's row, as landed. */
  defender: DefenderLike;
  /** `buildinghealthdata` as the attack began. */
  before: HealthMap;
  /** The battle's `buildinghealthdata`. */
  after: HealthMap;
  /** The bombs the attack was charged for (`combat/bombSpend.ts`), once per attack. */
  bombs?: readonly { readonly id: string }[] | null;
  /** The battle's damage, 0 to 100: Kozu Hunter counts an attack only when it did some. */
  damage?: number | null;
  /** The yard's stored damage before and after, 0 to 100: Raider counts an attack only when it did some. */
  damageBefore?: number | null;
  damageAfter?: number | null;
  /**
   * True for a Map Room 1 Kozu tribe (`tribeOfBase`), whose landing has no
   * tribe row to read; a Map Room 2 camp is told by its row ({@link isKozuCamp}).
   */
  kozuCamp?: boolean;
}

/**
 * The achievement events of a landed attack: `wm2hall` for a Map Room 2 Kozu
 * Town Hall brought down, `camps` for any tribe's, `kozuattacks` for a Kozu camp damaged, and
 * `hugerage` for each `pu3` fired (Flash
 * `ResourceBombs.as:318-319`, which Flash itself never let count).
 */
export const landedAttackEvents = (attack: LandedAttack): AchievementEvents => {
  const events: AchievementEvents = {};
  if (kozuHallFell(attack.defender, attack.before, attack.after)) events.wm2hall = 1;
  if (campHallFell(attack.defender, attack.before, attack.after)) events.camps = 1;
  // Kozu Hunter (#392): one landed attack on a Kozu camp, Map Room 1 or 2,
  // that did some damage. An attack opened and left with nothing flung does
  // no damage, so it never counts.
  if ((attack.kozuCamp || isKozuCamp(attack.defender)) && Number(attack.damage) > 0) events.kozuattacks = 1;
  const rages = (attack.bombs ?? []).filter((bomb) => bomb.id === HUGE_RAGE_BOMB).length;
  if (rages > 0) events.hugerage = rages;
  return events;
};

/** The player a landed attack hit and damaged, main yard or outpost; null for a tribe's yard or no damage done. */
export const attackedPlayer = (attack: LandedAttack): number | null => {
  const { type, saveuserid } = attack.defender;
  if (type === BaseType.TRIBE || type === BaseType.INFERNO_TRIBE || attack.kozuCamp) return null;
  if (!(Number(attack.damageAfter) > Number(attack.damageBefore ?? 0))) return null;
  const owner = Number(saveuserid);
  return Number.isInteger(owner) && owner > 0 ? owner : null;
};

/**
 * Records the achievement events of a landed attack ({@link landedAttackEvents}).
 * Called once the landing is written; the attack has landed whatever happens
 * here, so a failure is logged, never thrown.
 *
 * @returns Whether an event was recorded.
 */
export const recordAttackAchievements = async (em: EntityManager, attack: LandedAttack): Promise<boolean> => {
  const events = landedAttackEvents(attack);
  const attacked = attackedPlayer(attack);
  if (Object.keys(events).length === 0 && attacked === null) return false;
  try {
    return (await recordAchievementEvents(em, attack.attackerBasesaveid, events, undefined, attacked)) !== null;
  } catch (err) {
    logger.error(`Recording attack achievements for main save ${attack.attackerBasesaveid} failed: ${err}`);
    return false;
  }
};
