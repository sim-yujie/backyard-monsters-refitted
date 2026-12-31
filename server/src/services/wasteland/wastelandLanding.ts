import { LockMode, type EntityManager } from "@mikro-orm/core";
import type { Context } from "koa";
import type { TypeOf } from "zod";

import { combatConfig } from "../../config/CombatConfig.js";
import { monsterUpdateHandler } from "../../controllers/base/save/handlers/monsterUpdateHandler.js";
import { Save } from "../../database/models/save.model.js";
import type { User } from "../../database/models/user.model.js";
import { attackNotBoundErr, attackResultPendingErr, baseGoneErr } from "../../errors/errors.js";
import { damagePercent, derivedDestroyed, THRONE_KRAMPUS, toCombatYard, type FlingLog, type ResourceAmounts } from "../../game-rules/combat/index.js";
import type { ClientSafeError } from "../../middleware/clientSafeError.js";
import { BaseSaveSchema } from "../../schemas/BaseSaveSchema.js";
import { postgres } from "../../server.js";
import type { JsonObject } from "../../types/JsonObject.js";
import { getCurrentDateTime } from "../../utils/getCurrentDateTime.js";
import { logger } from "../../utils/logger.js";
import { checkpointSession, parseFlingLog } from "../base/attackCheckpoint.js";
import { noteLandedBattle } from "../base/landedBattle.js";
import { checkAttackBinding, type AttackSession } from "../base/attackSession.js";
import type { AbandonedOutcome } from "../base/combat/abandonedAttack.js";
import { bankAttackLoot, krallenBuffOf } from "../base/combat/attackLoot.js";
import { championsAfterAttack, championsAfterBattle, siegeAfterAttack } from "../base/combat/attackerRow.js";
import { battleReplayInput, battleTick } from "../base/combat/battle.js";
import { bombSpendOf, catapultLevelOf, chargeBombSpend, type BombSpend } from "../base/combat/bombSpend.js";
import { championsAfterLessons } from "../base/combat/championBrain.js";
import { recordBombSpend } from "../base/combat/recordBombSpend.js";
import { requireFlingsInRoom } from "../base/combat/recordFlingRoom.js";
import { replayAbandonedInWorker } from "../base/combat/replayRunner.js";
import { startedOnOldPage, stampOf } from "../base/combat/rulesStamp.js";
import { recordBattleMismatches, replayBattleForSave } from "../base/combat/saveBattle.js";
import { keepDeferredSave } from "../base/deferredSave.js";
import { isLateRefusal, lateRowlessAnswer, recordLandedResult, submittedAttackId } from "../base/landedResult.js";
import {
  discardRowlessCheckpoint,
  endRowlessAttack,
  landRowlessOnce,
  type RowlessCheckpoint,
} from "../base/rowlessCheckpoint.js";
import { storedDamage } from "../base/storedDamage.js";
import { creditableMR1Loot, mr1TribePool } from "../maproom/v1/mr1TribeRules.js";
import { recordQuestEvents } from "../quests/record.js";
import { flungInLog, recordMonsterUsage, safely } from "../stats/monsterUsage.js";
import { wastelandSlotOf } from "../../game-data/events/wastelandMap.js";
import { angryLoot } from "./frostmawAnswer.js";
import { landWastelandYard, releaseWastelandYard } from "./wastelandFight.js";
import { helperCappedHealth } from "./helperCap.js";
import { keptDefenders } from "./wastelandServe.js";
import {
  acquireWastelandFinalLock,
  readWastelandFacts,
  readWastelandSession,
  releaseWastelandFinalLock,
  settleWastelandFacts,
  type WastelandAttackFacts,
} from "./wastelandSession.js";

type BaseSaveData = TypeOf<typeof BaseSaveSchema>;

/**
 * The result of a Frozen Wasteland attack (Frostmaw): a `/base/save` naming
 * a Wasteland yard, `"301"`-`"343"`, which has no row. Built on the Brukkarg
 * event yard landing (`events/yards/eventYardLanding.ts`), whose rules it keeps:
 *
 * - Bound to the attack the start minted for this caller
 *   (`wastelandSession.ts`); anything else is refused before anything is
 *   written, and only the save carrying `over` lands, once, under a lock.
 * - The battle is the server's: the fling log replayed over the yard exactly
 *   as the start served it (the engine's `"tribe"` kind, the frost defences,
 *   the health it kept), under the Frostmaw rules (`frostmaw: true`: the warm
 *   bonus, and the yard's caged Krampus from the session's defence).
 * - The army leaves the main yard's housing by the fling log; bombs, siege
 *   and champions settle as on Map Room 1. The replay's loot, capped by the
 *   yard's pool (`mr1TribePool`, already less what earlier attacks took), is
 *   banked on the attacker's main yard, up to its storage.
 * - What the yard keeps (its health, its Krampus's health, the loot
 *   given) or its clearing at 90% damage (the owner's alone: a helping
 *   friend's attack is held at 89%, `helperCap.ts`), a helping friend's
 *   Shiny and the throne's mark are the map's: `landWastelandYard` (wasteland-map), in the
 *   same transaction. It also lets the yard's lock go.
 *
 * Like the event yards, the loot counts for no other event, earns no loot
 * points or tribe goals. The army sent is counted (`monsterUsage.ts`).
 *
 * An attack left without its final save lands from its last checkpoint
 * through {@link landWastelandFromCheckpoint} (`finaliseRowlessAttack.ts`).
 */

/** What the landing answers about the Wasteland yard (`wasteland` of the save's answer). */
export interface WastelandLanded {
  readonly baseid: string;
  /** Whose map: null for the attacker's own. */
  readonly owner: number | null;
  /** The yard's damage after the attack, 0-100, with what earlier attacks left. */
  readonly damage: number;
  /**
   * A helping friend's attack went past 89%: the yard is held at 89% (`damage`)
   * for its owner to finish (owner, 13 Dec 2026). Sent only when true.
   */
  readonly capped?: true;
  /** This attack cleared the yard (90% or more; never a helping friend's). */
  readonly cleared: boolean;
  /** This attack cleared the Ice Throne. */
  readonly throneCleared: boolean;
  /** The yard's ring, 0 (Drift) to 4 (the Ice Throne): Frostmaw's word on a Keep (ring 3) after the fight. */
  readonly ring?: number;
  /** This attack cleared the map's last yard: all 43 are cleared now. Sent only when true. */
  readonly mapCleared?: true;
  /** Shiny paid to the attacker for helping on a friend's yard (20 points of damage of its own). */
  readonly helperShiny: number;
  /** The clear's prize, paid to the map's owner clearing their own yard (`WASTELAND_CLEAR_PRIZES`). */
  readonly prize?: { readonly glimmers: number; readonly shiny: number };
  /** The winter trophy the fallen Throne paid, its building type. Sent only when paid. */
  readonly decoration?: number;
  /** The yard was angry (`frostmawAnswer.ts`): its towers stood a level higher and its loot paid 25% more. Sent only when true. */
  readonly angry?: true;
  /** The attack this landed, for the player's answer to Frostmaw after it (`POST /bm/wasteland/answer`). */
  readonly attackid?: number;
}

/** The yard's ring for the landing's answer, or nothing for a base that is not one of the map's. */
const ringOf = (baseid: string): { ring?: number } => {
  const slot = wastelandSlotOf(baseid);
  return slot ? { ring: slot.ring } : {};
};

/** What a late final save of a landed attack is answered with (`landedResult.ts`). */
export interface WastelandLate {
  readonly credited: ResourceAmounts;
  readonly landed: WastelandLanded;
  readonly health: JsonObject;
}

/** What a Wasteland save is answered with (`baseSave.ts`). */
export interface WastelandAnswer {
  readonly save: Save;
  readonly credited: ResourceAmounts | null;
  readonly landed: WastelandLanded | null;
  readonly alreadySaved?: true;
}

const ZERO: ResourceAmounts = { r1: 0, r2: 0, r3: 0, r4: 0 };

export const landWastelandAttack = async (ctx: Context, user: User, saveData: BaseSaveData): Promise<WastelandAnswer> => {
  const finalises = Boolean(saveData.over);
  const { userid } = user;
  const baseid = String(saveData.baseid);

  // Another copy of this save, or the finaliser, is landing it right now.
  if (finalises && !(await acquireWastelandFinalLock(userid))) throw attackResultPendingErr();

  let refused: ClientSafeError;
  try {
    return await saveWastelandAttack(ctx, user, saveData, finalises);
  } catch (err) {
    if (!finalises || !isLateRefusal(err)) throw err;
    refused = err;
  } finally {
    if (finalises) await releaseWastelandFinalLock(userid);
  }
  // A final save that comes after its attack has landed is told it is saved,
  // with that landing's result. Outside the lock: landing it now takes the lock itself.
  const late = await lateRowlessAnswer<WastelandLate>(
    user,
    { kind: "wasteland", userid, baseid },
    submittedAttackId(saveData.attackid),
    refused
  );
  const facts = submittedAttackId(saveData.attackid)
    ? await readWastelandFacts(userid, baseid, submittedAttackId(saveData.attackid)!)
    : null;
  return {
    save: facts ? yardAsStored(facts, late.health) : Object.assign(new Save(), { baseid, buildinghealthdata: late.health }),
    credited: late.credited,
    landed: late.landed,
    alreadySaved: true,
  };
};

/** The attack's facts, or the save is refused: the yard it fought is not known any more. */
const factsOf = async (user: User, baseid: string, session: AttackSession): Promise<WastelandAttackFacts> => {
  const facts = await readWastelandFacts(user.userid, baseid, session.attackid);
  if (facts) return facts;
  logger.warn("Save refused for {username} (userid {userid}): Wasteland yard {baseid} gone", {
    event: "save-base-gone",
    userid: user.userid,
    username: user.username,
    baseid,
    saveType: "attack",
    cause: "wastelandYardGone",
  });
  throw baseGoneErr("wastelandYardGone");
};

/** The yard as the response shows it. */
const yardAsStored = (facts: WastelandAttackFacts, health?: JsonObject): Save =>
  Object.assign(new Save(), {
    ...structuredClone(facts.served),
    ...(health && { buildinghealthdata: health }),
  });

const saveWastelandAttack = async (ctx: Context, user: User, saveData: BaseSaveData, finalises: boolean) => {
  const userSave = user.save!;
  const now = getCurrentDateTime();
  const baseid = String(saveData.baseid);

  const session = await requireWastelandBinding(ctx, user, saveData, now);
  const facts = await factsOf(user, baseid, session);

  if (!finalises) return { save: yardAsStored(facts), credited: null, landed: null };

  const yardSave = yardAsStored(facts);
  const bombs = recordBombSpend(ctx, user, userSave, yardSave, saveData.flinglog, combatConfig.mode, session.attackerResources);
  await requireFlingsInRoom(ctx, user, { baseid, rowless: "wasteland" }, saveData.flinglog, session, combatConfig.mode, "save");

  const battle = await wastelandBattle(ctx, user, saveData, session, facts);
  const entries = Array.isArray(saveData.monsterupdate) ? saveData.monsterupdate : [];
  return writeWastelandLanding(
    user,
    baseid,
    session,
    facts,
    battle,
    {
      entries: entries.filter((entry: { baseid?: unknown }) => String(entry?.baseid) === String(userSave.baseid)),
      attackerchampion: saveData.attackerchampion,
      flinglog: saveData.flinglog,
      bombs,
    },
    now
  );
};

type WastelandBattle = AbandonedOutcome & { destroyed: number; log: FlingLog };

interface AttackerSide {
  readonly entries: readonly unknown[];
  readonly attackerchampion: unknown;
  readonly flinglog: unknown;
  readonly bombs: BombSpend | null;
}

const writeWastelandLanding = async (
  user: User,
  baseid: string,
  session: AttackSession,
  facts: WastelandAttackFacts,
  battle: WastelandBattle | null,
  attacker: AttackerSide,
  now: number
): Promise<{ save: Save; credited: ResourceAmounts; landed: WastelandLanded }> => {
  const userSave = user.save!;
  const ref = { kind: "wasteland" as const, userid: user.userid, baseid };
  const startHealth = (facts.served.buildinghealthdata ?? {}) as JsonObject;

  const { credited, hatched, landed, health } = await landRowlessOnce(ref, session, () =>
    postgres.em.transactional(async (tx) => {
      // The attacker's main row as it stands now, locked: the attack's results
      // are added to it, never written over it from the copy this request loaded.
      const main = await lockAttackerMain(tx, userSave.basesaveid);
      const hatched = await monsterUpdateHandler([...attacker.entries], main, {
        session,
        finalises: true,
        flinglog: attacker.flinglog,
        now,
        mapRoom3: false,
      });

      const krallenBuff = krallenBuffOf(parseFlingLog(attacker.flinglog), main.champion);
      if (attacker.attackerchampion) {
        main.champion = championsAfterAttack(main.champion, attacker.attackerchampion as never, attacker.flinglog);
      }
      if (battle) main.champion = championsAfterBattle(main.champion, battle, session.championHealth);
      if (battle) main.champion = championsAfterLessons(main.champion, battle.lessons, battle.log) ?? main.champion;
      main.siege = siegeAfterAttack(main.siege, attacker.flinglog);
      if (attacker.bombs) main.resources = chargeBombSpend(attacker.bombs.spend, main.resources);

      // The replay's gain, capped by what the yard has left to give (its pool is already less earlier loot).
      const credit = battle ? creditableMR1Loot(battle.attackloot, mr1TribePool(facts.served), undefined) : { ...ZERO };
      // An angry yard (the player's trash talk, `frostmawAnswer.ts`) pays 25% more on top;
      // the yard's own pool only loses what the replay took (`loot: credit` below).
      const credited: ResourceAmounts = bankAttackLoot(main, facts.angry ? angryLoot(credit) : credit, krallenBuff).credited;
      tx.persist(main);
      // Written before the map's landing, which may add a helper's Shiny to this
      // same row with an UPDATE of its own (`addShinyToMainYard`).
      await tx.flush();

      const owner = facts.ownerId === user.userid ? null : facts.ownerId;
      // A helping friend's attack is held at 89% (owner, 13 Dec 2026): the yard keeps enough of
      // its health back that its owner, and only its owner, lands the final blow (`helperCap.ts`).
      const health = !battle
        ? startHealth
        : owner === null
          ? (battle.buildinghealthdata as JsonObject)
          : (helperCappedHealth(
              facts.served.buildingdata as Parameters<typeof helperCappedHealth>[0],
              startHealth as Record<string, number>,
              battle.buildinghealthdata as Record<string, number>,
              battle.firedTraps
            ).health as JsonObject);
      if (!battle) {
        // A replay that kept failing: the army is spent, the yard keeps what it had.
        const landed: WastelandLanded = {
          baseid,
          owner,
          damage: 0,
          cleared: false,
          throneCleared: false,
          ...ringOf(baseid),
          helperShiny: 0,
          ...(facts.angry && { angry: true as const }),
          attackid: session.attackid,
        };
        return { credited, hatched, landed, health };
      }
      const damage = storedDamage(battle.damage) ?? 0;
      const monsters = keptDefenders(facts.krampusHp, battle.defenderChampions);
      const report = await landWastelandYard(tx, {
        attackerId: user.userid,
        ownerId: facts.ownerId,
        runStart: facts.runStart,
        baseid,
        damage,
        health: health as Record<string, number>,
        ...(monsters && { monsters }),
        loot: credit,
        now,
        ...(facts.everyday && { everyday: true }),
      });
      const landed: WastelandLanded = {
        baseid,
        owner,
        damage: report.damage,
        ...(report.capped && { capped: true as const }),
        cleared: report.cleared,
        throneCleared: report.throneCleared,
        ...ringOf(baseid),
        ...(report.mapCleared && { mapCleared: true as const }),
        helperShiny: report.helperShiny,
        ...((report.prize.glimmers > 0 || report.prize.shiny > 0) && { prize: report.prize }),
        ...(report.decoration !== null && { decoration: report.decoration }),
        ...(facts.angry && { angry: true as const }),
        attackid: session.attackid,
      };
      return { credited, hatched, landed, health };
    })
  );

  // The map's landing lets the yard go; without a battle it was never called.
  if (!battle) await releaseWastelandYard(facts.ownerId, baseid, user.userid);

  const late: WastelandLate = { credited, landed, health };
  await recordLandedResult("wasteland", user.userid, baseid, session.attackid, late);
  await recordQuestEvents(postgres.em, userSave.basesaveid, hatched, now);

  if (landed.cleared) {
    logger.info("Wasteland yard cleared", {
      event: "wasteland-yard-cleared",
      userid: user.userid,
      owner: facts.ownerId,
      baseid,
      throne: landed.throneCleared,
      helperShiny: landed.helperShiny,
    });
  }

  // The army sent, for balancing the event (owner, 23 Dec 2026): by ring, 1 (Drift) to 5 (the Ice Throne).
  void recordMonsterUsage({
    session,
    arena: "frostmaw",
    mode: "camp",
    baseType: "wasteland",
    tribe: "frostmaw",
    campLevel: landed.ring === undefined ? null : landed.ring + 1,
    battle,
    flung: flungInLog(attacker.flinglog),
    log: attacker.flinglog,
    damageBefore: safely(() => servedDamage(facts), null),
    damageAfter: battle ? landed.damage : null,
    now,
  });

  await endRowlessAttack(ref, session.attackid);
  await settleWastelandFacts(user.userid, baseid, session.attackid);
  return { save: yardAsStored(facts, health), credited, landed };
};

/** The yard's damage as the start served it, 0-100, with what earlier attacks left. */
const servedDamage = (facts: WastelandAttackFacts): number | null => {
  const health = (facts.served.buildinghealthdata ?? {}) as Record<string, number>;
  const buildingdata = (facts.served.buildingdata ?? {}) as Parameters<typeof helperCappedHealth>[0] & object;
  return storedDamage(damagePercent(toCombatYard({ kind: "tribe", buildingdata, buildinghealthdata: health }), health)) ?? null;
};

/** The attacker's main row, locked and read afresh. */
const lockAttackerMain = async (tx: EntityManager, basesaveid: number): Promise<Save> => {
  const main = await tx.findOne(Save, { basesaveid }, { lockMode: LockMode.PESSIMISTIC_WRITE, refresh: true });
  if (!main) throw new Error(`Wasteland landing: the attacker's main save ${basesaveid} is gone`);
  return main;
};

/** The replay's input: the served yard, the engine's `"tribe"` kind, the Frostmaw rules. */
export const wastelandReplayInput = (
  user: User,
  session: AttackSession,
  facts: WastelandAttackFacts,
  flinglog: unknown,
  tick: number,
  left: boolean | undefined
) =>
  battleReplayInput({
    flinglog,
    session,
    defender: {
      type: String(facts.served.type ?? "tribe"),
      kind: "tribe",
      buildingdata: facts.served.buildingdata as JsonObject | undefined,
      buildinghealthdata: (facts.served.buildinghealthdata ?? {}) as JsonObject,
      resources: facts.served.resources as JsonObject | undefined,
    },
    attacker: user.save!,
    tick,
    left,
    frostmaw: true,
  });

const battleOf = (fought: AbandonedOutcome, log: FlingLog): WastelandBattle => ({
  ...fought,
  destroyed: derivedDestroyed(fought.damage, "wild") ?? 0,
  log,
});

const wastelandBattle = async (
  ctx: Context,
  user: User,
  saveData: BaseSaveData,
  session: AttackSession,
  facts: WastelandAttackFacts
): Promise<WastelandBattle | null> => {
  if (!session.entryHoused) return null;
  const input = wastelandReplayInput(user, session, facts, saveData.flinglog, battleTick(saveData.tick), saveData.left);
  if (!input) return null;

  const base = { baseid: String(saveData.baseid), rowless: "wasteland" as const };
  const battle = battleOf(
    await replayBattleForSave(ctx, user, base, input, "the finaliser lands it from its checkpoint", (arrivedAt) =>
      keepDeferredSave({ kind: "wasteland", baseid: String(saveData.baseid), flingerCapacity: 0 }, session, saveData, arrivedAt)
    ),
    input.log
  );
  await recordBattleMismatches(
    ctx,
    user,
    base,
    {
      damage: (ctx.request.body as Record<string, unknown> | undefined)?.damage,
      destroyed: saveData.destroyed,
      buildinghealthdata: saveData.buildinghealthdata,
      buildingdata: saveData.buildingdata,
      attackloot: saveData.attackloot,
      attackerchampion: saveData.attackerchampion,
      attackersiege: saveData.attackersiege,
      champion: saveData.champion,
    },
    // A Wasteland yard's Krampus (type 6) is not compared: a save's champion list cannot carry him
    // (ChampionSchema refuses 6, the Krampus no player owns), so every throne save was refused as
    // a mismatch (frostmaw-join, 9 Dec 2026). The landing keeps the replay's own figure for him
    // (`keptDefenders`), so the client's word on his health decides nothing.
    { ...battle, defenderChampions: battle.defenderChampions.filter((caged) => caged.t !== THRONE_KRAMPUS.t) },
    facts.served.buildingdata as JsonObject | undefined,
    combatConfig.mode,
    { oldPage: startedOnOldPage(session.rules), pageRules: stampOf(ctx.request.body) }
  );
  return battle;
};

/**
 * Lands a Wasteland attack its attacker left without the final save, from
 * its last checkpoint (`finaliseRowlessAttack.ts`), as the event yard's, as
 * far as its battle had got. The
 * caller holds the final lock. With the attack's facts gone (a day after its
 * start) it cannot be replayed: the checkpoint goes and the yard is let go.
 */
export const landWastelandFromCheckpoint = async (user: User, stored: RowlessCheckpoint, now: number, replay = true) => {
  const { checkpoint } = stored;
  const userSave = user.save!;
  const session = checkpointSession(checkpoint);
  const facts = await readWastelandFacts(user.userid, stored.baseid, session.attackid);
  if (!facts) {
    logger.error("Dropped a Wasteland attack's checkpoint: its facts are gone", {
      event: "wasteland-facts-gone",
      userid: user.userid,
      baseid: stored.baseid,
      attackid: session.attackid,
    });
    await discardRowlessCheckpoint(stored);
    return null;
  }

  let battle: WastelandBattle | null = null;
  if (replay && session.entryHoused) {
    const input = wastelandReplayInput(user, session, facts, checkpoint.flinglog, checkpoint.tick, checkpoint.saved !== "ended");
    if (input) battle = battleOf(await replayAbandonedInWorker(input), input.log);
  }

  const bombs = bombSpendOf(checkpoint.flinglog, {
    resources: (session.attackerResources as JsonObject | undefined) ?? userSave.resources,
    catapultLevel: catapultLevelOf(userSave),
  });

  await noteLandedBattle(checkpoint, battle);
  return writeWastelandLanding(
    user,
    stored.baseid,
    session,
    facts,
    battle,
    { entries: [{ baseid: userSave.baseid, m: {} }], attackerchampion: battle?.attackerchampion, flinglog: checkpoint.flinglog, bombs },
    now
  );
};

/** Refuses a save that is not the result of this caller's attack on this yard. */
const requireWastelandBinding = async (ctx: Context, user: User, saveData: BaseSaveData, now: number): Promise<AttackSession> => {
  const stored = await readWastelandSession(user.userid);
  const session = stored && stored.baseid === String(saveData.baseid) ? stored.session : null;
  const result = checkAttackBinding({
    session,
    callerid: user.userid,
    storedAttackId: session?.attackid ?? 0,
    submittedAttackId: saveData.attackid ? Number(saveData.attackid) : undefined,
    now,
  });
  if (result.ok) return session!;

  logger.warn("Wasteland save refused for {username} (userid {userid}) on yard {baseid}: {reason}", {
    event: "attack-binding-refused",
    reason: result.reason,
    userid: user.userid,
    username: user.username,
    baseid: saveData.baseid,
    submittedAttackId: saveData.attackid ?? null,
    ip: ctx.ip,
  });
  throw attackNotBoundErr(result.reason);
};
