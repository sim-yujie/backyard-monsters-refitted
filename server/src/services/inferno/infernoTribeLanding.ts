import { plunderPercent, withPlunderBonus } from "../events/weekendBoosts.js";
import { LockMode, type EntityManager } from "@mikro-orm/core";
import type { Context } from "koa";
import type { TypeOf } from "zod";

import { combatConfig } from "../../config/CombatConfig.js";
import { InfernoMaproom } from "../../database/models/infernomaproom.model.js";
import { Save } from "../../database/models/save.model.js";
import type { User } from "../../database/models/user.model.js";
import { BaseType } from "../../enums/Base.js";
import { attackNotBoundErr, attackResultPendingErr, noInfernoYardErr } from "../../errors/errors.js";
import type { ClientSafeError } from "../../middleware/clientSafeError.js";
import { RESOURCE_KEYS, type FlingLog, type ResourceAmounts } from "../../game-rules/combat/index.js";
import { BaseSaveSchema } from "../../schemas/BaseSaveSchema.js";
import { postgres } from "../../server.js";
import type { JsonObject } from "../../types/JsonObject.js";
import type { SaveData } from "../../types/EntityData.js";
import type { TribeData } from "../../types/TribeData.js";
import { getCurrentDateTime } from "../../utils/getCurrentDateTime.js";
import { logger } from "../../utils/logger.js";
import { awardLootPoints } from "../base/combat/lootPoints.js";
import { MAX_CHECKPOINT_TICK, checkpointSession, parseFlingLog } from "../base/attackCheckpoint.js";
import { flungOf, type AbandonedOutcome } from "../base/combat/abandonedAttack.js";
import { replayAbandonedInWorker } from "../base/combat/replayRunner.js";
import { endRowlessAttack, landRowlessOnce, type RowlessCheckpoint } from "../base/rowlessCheckpoint.js";
import { isLateRefusal, lateRowlessAnswer, recordLandedResult, submittedAttackId } from "../base/landedResult.js";
import { checkAttackBinding } from "../base/attackSession.js";
import { battleReplayInput, battleTick } from "../base/combat/battle.js";
import { recordBattleMismatches, replayBattleForSave } from "../base/combat/saveBattle.js";
import { startedOnOldPage, stampOf } from "../base/combat/rulesStamp.js";
import { isAttackActive } from "../base/isAttackActive.js";
import { creditableMR1Loot, mr1TribePool } from "../maproom/v1/mr1TribeRules.js";
import { countsOf, flungPerYard, subtractHoused, type Counts } from "../yard/attackRoster.js";
import { catchUpYard } from "../yard/catchUp.js";
import { fundPurse } from "../yard/surfaceInferno.js";
import { descentFightableLog, purseAmounts } from "./descent.js";
import { requireInfernoEnabled } from "./infernoGate.js";
import { syncInfernoCap } from "./infernoLoad.js";
import { infernoTribeOf, servedInfernoTribeYard } from "./infernoTribeMap.js";
import { defendersAfterBattle } from "./infernoPvp.js";
import {
  currentInfernoTribes,
  infernoTribeRespawnAt,
  infernoTribeYardOf,
  infernoYardLevel,
  underHallFallen,
} from "./infernoTribes.js";
import { recordMonsterUsage } from "../stats/monsterUsage.js";
import {
  acquireInfernoTribeFinalLock,
  readInfernoTribeSession,
  releaseInfernoTribeFinalLock,
  type InfernoTribeSession,
} from "./infernoTribeSession.js";

type BaseSaveData = TypeOf<typeof BaseSaveSchema>;

/**
 * The result of a Moloch tribe attack (`docs/design/inferno.md` §2.7, WP 2.8):
 * a `/base/save` naming a tribe yard, `"214"`-`"234"`, which has no row.
 *
 * Bound to the attack `POST /bm/inferno/attack/start` minted for this caller
 * on this tribe (`infernoTribeSession.ts`), as a Descent save is: anything
 * else is refused before anything is written, and only the save carrying
 * `over` lands, once, under a lock. A save without `over` writes nothing.
 *
 * The battle is the server's: the fling log cut to what the attack can do (no
 * bombs, no siege, each fling within a Housing Bunker's load,
 * `descentFightableLog`), replayed over the tribe as an Inferno yard with the
 * defence the start served. The attack is won when the tribe's Under Hall
 * falls (`ATTACK.as:957-967`); the tribe then lies wrecked for an hour.
 * Otherwise it keeps the health the fight left it.
 *
 * What lands, in one transaction under the main and Inferno yards' locks:
 * - the monsters that fought leave the Inferno yard's Housing Bunkers (the
 *   yard is caught up first, so what hatched meanwhile stays);
 * - the loot, the replay's gain capped by what the tribe has left to give
 *   (`creditableMR1Loot`), goes into the Inferno purse up to its caps:
 *   Flash caps loot on the Inferno yard once the Descent is passed
 *   (`ATTACK.Loot`, `ATTACK.as:703-708`). The tribe gives up the whole
 *   credit, whatever the purse kept;
 * - the tribe's health, damage, wreck and loot given, in `maproom_inferno`.
 *
 * A replay past its deadline lands nothing yet (`attackResultPendingErr`;
 * the session is kept for a resent save). An attack left without a final
 * save lands from its last checkpoint, through this same landing
 * (`landInfernoTribeFromCheckpoint`, `finaliseRowlessAttack.ts`; owner,
 * 2 Nov 2026), its battle fought on to its natural end (owner's fix A, patch
 * 10.2). A final save that comes after its attack has landed (a phone that
 * slept through the fight, or a copy of a save that landed) is told it is
 * saved, with that landing's `tribe` (`alreadySaved`, `landedResult.ts`).
 */

/** What the landing answers about the tribe, for the report and the map. */
export interface InfernoTribeLanded {
  /** The Under Hall fell. */
  won: boolean;
  /** The server's damage, 0-100. */
  damage: number;
  /** The loot the tribe gave up. */
  loot: ResourceAmounts;
  /** What of it the purse took, up to its caps. */
  lootcredited: ResourceAmounts;
  /** The purse now. */
  total: ResourceAmounts;
  /** When the tribe is back, once it has fallen (unix seconds), else 0. */
  respawnat: number;
}

export const landInfernoTribeAttack = async (
  ctx: Context,
  user: User,
  saveData: BaseSaveData
): Promise<{ save: Save; tribe: InfernoTribeLanded | null; alreadySaved?: true }> => {
  requireInfernoEnabled();
  const finalises = Boolean(saveData.over);
  const { userid } = user;

  // Another copy of this save, or the finaliser, is landing it right now: the
  // web client sends its save again in a few seconds (`replayTimeout`), and
  // that copy is told it is saved.
  if (finalises && !(await acquireInfernoTribeFinalLock(userid))) throw attackResultPendingErr();

  let refused: ClientSafeError;
  try {
    return await land(ctx, user, saveData, finalises);
  } catch (err) {
    if (!finalises || !isLateRefusal(err)) throw err;
    refused = err;
  } finally {
    if (finalises) await releaseInfernoTribeFinalLock(userid);
  }
  // Outside the lock: landing it now takes the lock itself.
  const baseid = String(saveData.baseid);
  const tribe = await lateRowlessAnswer<InfernoTribeLanded>(
    user,
    { kind: "inferno-tribe", userid, baseid },
    submittedAttackId(saveData.attackid),
    refused
  );
  return { save: (await servedInfernoTribe(user, baseid)).yard, tribe, alreadySaved: true };
};

/** The tribe as the start served it, and the player's stored copy of it. */
interface ServedInfernoTribe {
  readonly baseid: string;
  readonly template: SaveData;
  readonly kept: TribeData | undefined;
  readonly yard: Save;
}

const servedInfernoTribe = async (user: User, baseid: string): Promise<ServedInfernoTribe> => {
  const template = infernoTribeYardOf(baseid)!;
  const stored = await postgres.em.findOne(InfernoMaproom, { userid: user.userid });
  const kept = stored ? infernoTribeOf(stored, baseid) : undefined;
  return { baseid, template, kept, yard: servedInfernoTribeYard(template, baseid, kept) };
};

const land = async (ctx: Context, user: User, saveData: BaseSaveData, finalises: boolean) => {
  const now = getCurrentDateTime();
  const baseid = String(saveData.baseid);

  const tribe = await requireTribeBinding(ctx, user, saveData, now);
  const served = await servedInfernoTribe(user, baseid);

  if (!finalises) return { save: served.yard, tribe: null };

  const battle = await tribeBattle(ctx, user, saveData, tribe, served.yard);
  return writeInfernoTribeLanding(user, tribe, served, battle, battle?.flung ?? null, now);
};

/**
 * Lands a Moloch tribe attack (see the file comment) and ends it: the final
 * save's path, and the finaliser's for an attack its attacker left
 * (`finaliseRowlessAttack.ts`). The caller holds the tribe's final lock.
 *
 * @param flung - What leaves the Housing Bunkers: the battle's own count, or
 *   null for none.
 */
const writeInfernoTribeLanding = async (
  user: User,
  tribe: InfernoTribeSession,
  served: ServedInfernoTribe,
  battle: AbandonedOutcome | null,
  flung: Counts | null,
  now: number
): Promise<{ save: Save; tribe: InfernoTribeLanded }> => {
  const em = postgres.em;
  const { baseid, template, kept, yard } = served;
  const won = battle ? underHallFallen(template.buildingdata as JsonObject, battle.buildinghealthdata) : false;
  const loot = creditableMR1Loot(battle?.attackloot, mr1TribePool(template), kept?.looted);

  const ref = { kind: "inferno-tribe" as const, userid: user.userid, baseid };

  // Marked landed before anything is written: whatever a crash after the
  // write leaves behind lands nothing more (`landRowlessOnce`).
  const landed = await landRowlessOnce(ref, tribe.session, () =>
    em.transactional(async (tx) => {
      const main = await lockMain(tx, user);
      const inferno = await lockArmyYard(tx, user, main);
      // The level the map showed this tribe at, for the dashboard's camp counts.
      const campLevel = shownTribeLevel(inferno, baseid);

      // The monsters that fought leave the Housing Bunkers, as caught up now,
      // capped by what they held at the start (`entryHoused`). A yard someone
      // else is attacking right now is only measured, not caught up: their
      // attack owns its row.
      if (!isAttackActive(inferno)) catchUpYard(inferno, now);
      const taken = flungPerYard({
        cells: [{ baseid: inferno.baseid, housed: countsOf(inferno.monsters?.housed) }],
        sent: {},
        entryHoused: tribe.session.entryHoused,
        logged: flung,
      });
      inferno.monsters = subtractHoused(inferno.monsters, taken[inferno.baseid]);

      syncInfernoCap(main, inferno);
      // Tribe Plunder: the purse takes that much more; the tribe gives up only `loot` (`weekendBoosts.ts`).
      const gain = withPlunderBonus(loot, plunderPercent(true, now));
      const funded = fundPurse(main.iresources, gain);
      main.iresources = funded.iresources;
      // One point per resource taken, on the Inferno yard the attacker comes
      // home to: its own points and level (patch 7.7.2, `lootPoints.ts`).
      awardLootPoints(inferno, gain);

      const row = (await tx.findOne(InfernoMaproom, { userid: user.userid }, { lockMode: LockMode.PESSIMISTIC_WRITE })) ??
        tx.create(InfernoMaproom, { userid: user.userid });
      const tribedata = [...(row.tribedata ?? [])];
      let state = tribedata.find((entry) => String(entry.baseid) === baseid);
      if (!state) {
        state = { baseid, tribeHealthData: {} };
        tribedata.push(state);
      }
      if (battle) {
        state.tribeHealthData = battle.buildinghealthdata;
        state.damage = Math.max(0, Math.min(100, Math.floor(battle.damage)));
        // The defenders the battle killed stay dead, and a fallen Housing
        // Bunker's with it, until the tribe respawns (patch 9.7, as Flash).
        state.monsters = defendersAfterBattle(yard, battle);
      }
      if (won) {
        state.destroyed = 1;
        state.destroyedAt = now;
      }
      const looted = { ...state.looted };
      for (const key of RESOURCE_KEYS) looted[key] = (looted[key] ?? 0) + loot[key];
      state.looted = looted;
      row.tribedata = tribedata;
      tx.persist(row);

      await tx.flush();
      return { credited: funded.credited, total: purseAmounts(main.iresources), state, campLevel };
    })
  );

  const answer: InfernoTribeLanded = {
    won,
    damage: Math.max(0, Math.min(100, Math.floor(battle?.damage ?? 0))),
    loot,
    lootcredited: landed.credited,
    total: landed.total,
    respawnat: infernoTribeRespawnAt(landed.state),
  };
  // What a late final save of this attack is answered with (`landInfernoTribeAttack`).
  await recordLandedResult("inferno-tribe", user.userid, baseid, tribe.session.attackid, answer);

  // The dashboard's monster counts, after the commit and not waited on
  // (`monsterUsage.ts`): the replay's, or with none what the log spent.
  if (battle || flung) {
    void recordMonsterUsage({
      session: tribe.session,
      arena: "inferno",
      mode: "camp",
      baseType: BaseType.INFERNO_TRIBE,
      tribe: "moloch",
      campLevel: landed.campLevel,
      battle,
      flung,
      damageBefore: kept?.damage ?? 0,
      damageAfter: landed.state.damage ?? 0,
      now,
    });
  }

  // Spent: the lock is still held, so a copy of this save finds nothing, and
  // the attack's checkpoint goes with it, so the finaliser does not land it again.
  await endRowlessAttack(ref, tribe.session.attackid);

  if (battle) {
    yard.buildinghealthdata = battle.buildinghealthdata;
    yard.monsters = { ...landed.state.monsters };
  }
  return { save: yard, tribe: answer };
};

/**
 * Lands a Moloch tribe attack its attacker left without the final save, from
 * the attack's last checkpoint (`finaliseRowlessAttack.ts`; owner, 2 Nov
 * 2026), exactly as the final save lands it: the monsters that fought leave
 * the Housing Bunkers, the tribe is won only if the battle brought its Under
 * Hall down, and its damage and loot land.
 *
 * The battle is fought on to its natural end (owner's fix A, patch 10.2, as
 * `landMR1TribeFromCheckpoint`): only what the checkpoint's log flung, never
 * a new drop, until the tribe falls, every flung monster is dead or home, or
 * the countdown runs out (`AbandonedInput.fightOn`). It used to stop at the
 * moment the attacker was last seen, which for a phone put to sleep mid-fight
 * is the moment it slept, while the woken phone plays the same battle on.
 *
 * With `replay`
 * false (a replay that keeps failing) there is no battle: every monster the
 * fightable log flung is spent all the same, and nothing is won.
 * The caller holds the tribe's final lock.
 */
export const landInfernoTribeFromCheckpoint = async (
  user: User,
  stored: RowlessCheckpoint,
  now: number,
  replay = true
): Promise<{ save: Save; tribe: InfernoTribeLanded }> => {
  const { checkpoint } = stored;
  const tribe: InfernoTribeSession = {
    baseid: stored.baseid,
    flingerCapacity: stored.flingerCapacity,
    session: checkpointSession(checkpoint),
  };
  const served = await servedInfernoTribe(user, stored.baseid);
  const fightable = descentFightableLog(checkpoint.flinglog, tribe.flingerCapacity, tribe.session.attackerAcademy);

  let battle: AbandonedOutcome | null = null;
  if (replay && tribe.session.entryHoused) {
    // The checkpoint's tick is no cap: the battle is the log's, fought to its end.
    const input = tribeReplayInput(tribe, served.yard, checkpoint.flinglog, MAX_CHECKPOINT_TICK, true, true);
    if (input) battle = await replayAbandonedInWorker(input);
  }

  return writeInfernoTribeLanding(user, tribe, served, battle, battle?.flung ?? flungOf(fightable.events), now);
};

/** The level the map shows a Moloch tribe at for this Inferno yard (`currentInfernoTribes`), or null. */
const shownTribeLevel = (inferno: Save, baseid: string): number | null => {
  try {
    return currentInfernoTribes(infernoYardLevel(inferno)).find((slot) => slot.baseid === baseid)?.level ?? null;
  } catch {
    return null;
  }
};

/** The attacker's main row, locked and read afresh: the purse lives on it. */
export const lockMain = async (tx: EntityManager, user: User): Promise<Save> => {
  const main = await tx.findOne(
    Save,
    { basesaveid: user.save!.basesaveid },
    { lockMode: LockMode.PESSIMISTIC_WRITE, refresh: true }
  );
  if (!main) throw noInfernoYardErr();
  return main;
};

/** The Inferno yard the army flung from, locked: the one the main save names, theirs. */
export const lockArmyYard = async (tx: EntityManager, user: User, main: Save): Promise<Save> => {
  const baseid = Number(main.baseid_inferno);
  if (!(baseid > 0)) throw noInfernoYardErr();
  const inferno = await tx.findOne(
    Save,
    { baseid: String(baseid) },
    { lockMode: LockMode.PESSIMISTIC_WRITE, refresh: true }
  );
  if (!inferno || inferno.type !== BaseType.INFERNO || inferno.userid !== user.userid) throw noInfernoYardErr();
  return inferno;
};

/**
 * The replay input for a Moloch tribe attack: the log cut to what the attack
 * can do (`descentFightableLog`), over the tribe as an Inferno yard with the
 * defence the start served, to `tick`, or with `fightOn` on to the battle's
 * natural end. Shared by the save and the finaliser.
 */
export const tribeReplayInput = (
  tribe: InfernoTribeSession,
  yard: Save,
  log: FlingLog,
  tick: number,
  left: boolean | undefined,
  fightOn = false
) =>
  battleReplayInput({
    flinglog: descentFightableLog(log, tribe.flingerCapacity, tribe.session.attackerAcademy),
    session: tribe.session,
    defender: {
      type: String(yard.type),
      kind: "inferno",
      buildingdata: yard.buildingdata as JsonObject | undefined,
      buildinghealthdata: (yard.buildinghealthdata ?? {}) as JsonObject,
      resources: yard.resources as JsonObject | undefined,
    },
    // The Inferno yard has no champion, catapult or siege: the cut log has no
    // bomb or siege, and a champion fling finds no champion to send.
    attacker: { champion: [], catapult: 0, siege: null },
    tick,
    left,
    ...(fightOn && { fightOn }),
  });

/**
 * The server's battle for the save that ends a tribe attack, or null when
 * there is none to fight: no roster in the session, or no usable fling log.
 *
 * @throws {ClientSafeError} `attackResultPendingErr` when the replay timed out.
 */
export const tribeBattle = async (
  ctx: Context,
  user: User,
  saveData: BaseSaveData,
  tribe: InfernoTribeSession,
  yard: Save
) => {
  const log = parseFlingLog(saveData.flinglog);
  if (!tribe.session.entryHoused || !log) return null;

  const input = tribeReplayInput(tribe, yard, log, battleTick(saveData.tick), saveData.left);
  if (!input) return null;

  const base = { baseid: String(saveData.baseid), rowless: "inferno-tribe" as const };
  const battle = await replayBattleForSave(ctx, user, base, input, "the finaliser lands it from its checkpoint");

  // Where the save disagrees with it: logged, or refused under
  // `COMBAT_SAVE_VALIDATION=reject` before anything is written.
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
    },
    battle,
    yard.buildingdata as JsonObject | undefined,
    combatConfig.mode,
    { oldPage: startedOnOldPage(tribe.session.rules), pageRules: stampOf(ctx.request.body) }
  );
  return battle;
};

/**
 * Refuses a tribe save that is not the result of this caller's attack on this
 * tribe, the way a Descent save is refused.
 */
export const requireTribeBinding = async (
  ctx: Context,
  user: User,
  saveData: BaseSaveData,
  now: number
): Promise<InfernoTribeSession> => {
  const stored = await readInfernoTribeSession(user.userid);
  const tribe = stored && stored.baseid === String(saveData.baseid) ? stored : null;
  const submitted = saveData.attackid ? Number(saveData.attackid) : undefined;

  const result = checkAttackBinding({
    session: tribe?.session ?? null,
    callerid: user.userid,
    storedAttackId: tribe?.session.attackid ?? 0,
    submittedAttackId: submitted,
    now,
  });

  if (result.ok) return tribe!;

  logger.warn("Moloch tribe save refused for {username} (userid {userid}) on tribe {baseid}: {reason}", {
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
