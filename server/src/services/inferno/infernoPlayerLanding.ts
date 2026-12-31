import { LockMode, type EntityManager } from "@mikro-orm/core";
import type { Context } from "koa";
import type { TypeOf } from "zod";

import { combatConfig } from "../../config/CombatConfig.js";
import { buildingDataHandler } from "../../controllers/base/save/handlers/buildingDataHandler.js";
import { InfernoMaproom } from "../../database/models/infernomaproom.model.js";
import { Save } from "../../database/models/save.model.js";
import { User } from "../../database/models/user.model.js";
import { BaseType } from "../../enums/Base.js";
import { attackNotBoundErr, attackResultPendingErr, noInfernoYardErr } from "../../errors/errors.js";
import type { ClientSafeError } from "../../middleware/clientSafeError.js";
import {
  LOW_LEVEL_LOOT_CEILING,
  RESOURCE_KEYS,
  lowLevelLootBonus,
  type FlingLog,
  type ResourceAmounts,
} from "../../game-rules/combat/index.js";
import { BaseSaveSchema } from "../../schemas/BaseSaveSchema.js";
import { postgres } from "../../server.js";
import type { JsonObject } from "../../types/JsonObject.js";
import type { NeighbourData } from "../../types/NeighbourData.js";
import { getCurrentDateTime } from "../../utils/getCurrentDateTime.js";
import { logger } from "../../utils/logger.js";
import { awardLootPoints } from "../base/combat/lootPoints.js";
import { isLateRowRefusal, readLandedResult, recordLandedResult, submittedAttackId } from "../base/landedResult.js";
import { parseFlingLog } from "../base/attackCheckpoint.js";
import { checkAttackBinding } from "../base/attackSession.js";
import { buildingDataWithout, type AbandonedInput, type AbandonedOutcome } from "../base/combat/abandonedAttack.js";
import { attackLootOf, type AttackLoot } from "../base/combat/attackLoot.js";
import { battleReplayInput, battleTick, foughtLoot } from "../base/combat/battle.js";
import { garrisonsAfterBattle } from "../base/combat/bunkerGarrison.js";
import { housedDefenders } from "../base/combat/defenderForces.js";
import { recordBattleMismatches, replayBattleForSave } from "../base/combat/saveBattle.js";
import { keepDeferredSave } from "../base/deferredSave.js";
import { startedOnOldPage, stampOf } from "../base/combat/rulesStamp.js";
import { fightWon } from "../quests/hooks.js";
import { recordQuests } from "../quests/state.js";
import { recordMonsterUsage } from "../stats/monsterUsage.js";
import { isAttackActive } from "../base/isAttackActive.js";
import { lockYards, yardIdOf } from "../base/lockYards.js";
import { storedDamage } from "../base/storedDamage.js";
import { createNeighbourData } from "../maproom/createNeighbourData.js";
import { damageProtection } from "../maproom/v2/damageProtection.js";
import { noticeInfernoAttack } from "../maproom/v2/outpostNotices.js";
import { countsOf, flungPerYard, subtractHoused, type Counts } from "../yard/attackRoster.js";
import { catchUpYard } from "../yard/catchUp.js";
import { fundPurse, lootPurse } from "../yard/surfaceInferno.js";
import { descentFightableLog, purseAmounts } from "./descent.js";
import { requireInfernoEnabled } from "./infernoGate.js";
import { syncInfernoCap } from "./infernoLoad.js";
import {
  acquireInfernoPlayerFinalLock,
  endInfernoPlayerSession,
  readInfernoPlayerSession,
  releaseInfernoPlayerFinalLock,
  type InfernoPlayerSession,
} from "./infernoPlayerSession.js";
import { housedAfterBattle, inInfernoRange, monsterBunkersOnly, withAttackFrom, withAttackOn } from "./infernoPvp.js";
import { infernoYardLevel } from "./infernoTribes.js";
import { addAmounts, landProducerLoot } from "./producerLoot.js";

type BaseSaveData = TypeOf<typeof BaseSaveSchema>;

/**
 * The result of an attack on another player's Inferno yard
 * (`docs/design/inferno.md` §2.7, WP 3.3): a `/base/save` naming that yard's
 * row, from anyone but its owner.
 *
 * Bound to the attack `POST /bm/inferno/attack/start` minted on this yard for
 * this caller (`infernoPlayerSession.ts`, the row's `attackid`): anything else
 * is refused before anything is written, and only the save carrying `over`
 * lands, once, under a lock. A save without `over` writes nothing. A final
 * save with no battle the server can fight, past a 10-second grace, lands as
 * having used its whole army (`spendsWholeArmy`: no free look). An attack
 * left without a final save is closed by the server from its last checkpoint
 * (`infernoPlayerFinalise.ts`, owner 27 Oct), through the same landing, as far
 * as its battle had got. A final
 * save that comes after its attack has landed is told it is saved, with that
 * landing's `player` block (`answerLateSave`), not refused.
 *
 * The battle is the server's: the fling log cut to what the attack can do (no
 * bombs, no siege, each fling within a Housing Bunker's load), replayed over
 * the yard as it stood when the attack began, with the defence and the purse
 * the start served. What lands, in one transaction, the attacker's rows
 * locked first, then the defender's, each main row before its Inferno yard:
 * - the monsters that fought leave the attacker's Housing Bunkers;
 * - the loot (`attackLootOf`, the client's claim held to the replay's): the
 *   defender loses at least what was credited and at most what the replay
 *   took. What it took out of a producer leaves that producer, the rest the
 *   purse, neither below 0 (`producerLoot.ts`, bug #119), and the attacker's
 *   Inferno purse gains no more than both really gave up (`creditPaidFor`),
 *   up to its caps;
 * - the defender's yard keeps the replay's health, damage, fired traps and
 *   report; each Housing Bunker still standing keeps the monsters the battle
 *   left it, one that fell loses all it housed (`housedAfterBattle`); the
 *   attack mark is cleared;
 * - the defender gets Inferno damage protection by the surface rule
 *   (`damageProtection.ts`, §2.7: 4 attacks in an hour, 1 hour; 50% or more,
 *   36 hours);
 * - the revenge counters: one more attack from the attacker on the
 *   defender's list, one more on the defender on the attacker's, paid back
 *   when it was out of range (`withAttackFrom`, `withAttackOn`).
 * Then the defender is told (`noticeInfernoAttack`, WP 3.4): who attacked,
 * the damage, the loot and the housed monsters lost.
 */

/** What the landing answers about the attack, for the client. */
export interface InfernoPlayerLanded {
  /** The server's damage, 0-100. */
  damage: number;
  /** What the attack took from the defender: their producers and their purse. */
  loot: ResourceAmounts;
  /** What of it the attacker's purse took, up to its caps. */
  lootcredited: ResourceAmounts;
  /** The attacker's purse now. */
  total: ResourceAmounts;
  /** The housed monsters the defender lost with their fallen Housing Bunkers. */
  housedlost: Counts;
}

/** What the landing hands back: the yard, and on the final save what landed with the notice's facts. */
export interface InfernoPlayerLanding {
  save: Save;
  player: InfernoPlayerLanded | null;
  /** A late save of an attack that had already landed, answered with that landing. */
  alreadySaved?: true;
}

export const landInfernoPlayerAttack = async (
  ctx: Context,
  user: User,
  saveData: BaseSaveData,
  yard: Save
): Promise<InfernoPlayerLanding> => {
  requireInfernoEnabled();
  const finalises = Boolean(saveData.over);
  const key = yard.basesaveid;

  // Another copy of this save, or the finaliser, is landing it right now: the
  // web client sends its save again in a few seconds (`replayTimeout`), and
  // that copy is told it is saved.
  if (finalises && !(await acquireInfernoPlayerFinalLock(key))) throw attackResultPendingErr();

  let refused: ClientSafeError;
  try {
    return await land(ctx, user, saveData, yard, finalises);
  } catch (err) {
    if (!finalises || !isLateRowRefusal(err)) throw err;
    refused = err;
  } finally {
    if (finalises) await releaseInfernoPlayerFinalLock(key);
  }
  // Outside the lock: landing it now takes the lock itself.
  return answerLateSave(user, saveData, yard, refused);
};

/**
 * Answers a final save its binding refused because its attack is over (owner's
 * fix A, patch 10.2): a phone that slept through the fight and woke to play it
 * on, or a copy of a save that landed whose answer was lost.
 *
 * - The attack this save names has landed (by an earlier copy of this save,
 *   or from its checkpoint by the finaliser): the save is told it is saved,
 *   with that landing's `player` block and the yard as it now stands. Nothing
 *   is written; the save's own figures are never read.
 * - It has not, but its window has closed with the attack still open: it is
 *   closed now, exactly as the minute sweep would close it
 *   (`infernoPlayerFinalise.ts`), and answered the same way.
 * - Anything else, a save naming no attack among them, keeps its refusal.
 *
 * @throws {ClientSafeError} `refused`, or `attackResultPendingErr` when the
 *   close is busy elsewhere or failed (the sweep still lands it).
 */
const answerLateSave = async (
  user: User,
  saveData: BaseSaveData,
  yard: Save,
  refused: ClientSafeError
): Promise<InfernoPlayerLanding> => {
  const submitted = submittedAttackId(saveData.attackid);
  if (submitted === undefined) throw refused;
  const basesaveid = yard.basesaveid;
  const read = () => readLandedResult<InfernoPlayerLanded>("inferno-player", user.userid, basesaveid, submitted, false);

  let player = await read();
  let landedNow = false;
  if (!player) {
    const open = await readInfernoPlayerSession(basesaveid);
    if (open?.session.attackerid !== user.userid || open.session.attackid !== submitted) throw refused;

    // Imported here: the finaliser imports this module's landing.
    const { closeInfernoPlayerAttack } = await import("./infernoPlayerFinalise.js");
    let outcome;
    try {
      outcome = await closeInfernoPlayerAttack(basesaveid, "late-save");
    } catch (err) {
      logger.error(`Closing the Inferno attack of ${user.username} on ${yard.baseid} for its late save failed: ${err}`);
      throw attackResultPendingErr();
    }
    if (outcome === "busy") throw attackResultPendingErr();
    player = await read();
    landedNow = outcome === "landed";
    if (!player) throw refused;
  }

  logger.info("Late Inferno player save of {username} (userid {userid}) on yard {baseid} answered as saved", {
    event: "late-save-already-saved",
    kind: "inferno-player",
    userid: user.userid,
    username: user.username,
    baseid: yard.baseid,
    attackid: submitted,
    reason: (refused.data as { reason?: unknown } | undefined)?.reason,
    landedNow,
  });

  // The yard as it stands now, read afresh: the landing wrote it in a context of its own.
  const stored = await postgres.em.fork().findOne(Save, { basesaveid });
  return { save: stored ?? yard, player, alreadySaved: true };
};

const land = async (
  ctx: Context,
  user: User,
  saveData: BaseSaveData,
  yard: Save,
  finalises: boolean
): Promise<InfernoPlayerLanding> => {
  const now = getCurrentDateTime();
  const attack = await requirePlayerBinding(ctx, user, saveData, yard, now);
  if (!finalises) return { save: yard, player: null };

  const battle = await playerBattle(ctx, user, saveData, attack, yard);
  // No battle the server can fight, past the grace: the army is used all the
  // same, or a save with its log left out would be a free look (owner, 27 Oct).
  if (!battle && spendsWholeArmy(attack, now)) {
    return writePlayerLanding(user, attack, yard, null, NO_LOOT, now, committedArmy(attack));
  }
  const loot = playerLoot(
    attack,
    yard,
    { sent: saveData.attackloot, reported: saveData.resources, flinglog: saveData.flinglog },
    battle
  );
  return writePlayerLanding(user, attack, yard, battle, loot, now);
};

/**
 * How long an attack may run with no battle the server can fight (no
 * checkpoint, no usable fling log) and still end as if it never began: a
 * disconnect in the first seconds, before anything could be flung.
 */
export const INFERNO_NO_BATTLE_GRACE = 10;

/**
 * Whether an attack with no battle the server can fight is landed as having
 * used its whole army (owner, 27 Oct: an abandoned attack counts, no free
 * retry). The client's own word on what it flung cannot be checked, so once
 * the grace is over the server takes the worst case: every monster committed
 * at the start was flung.
 */
export const spendsWholeArmy = (attack: InfernoPlayerSession, now: number): boolean =>
  Boolean(attack.session.entryHoused) && now - attack.session.startedat >= INFERNO_NO_BATTLE_GRACE;

/** An attack that took nothing. */
export const NO_LOOT: AttackLoot = {
  credit: { r1: 0, r2: 0, r3: 0, r4: 0 },
  cap: { r1: 0, r2: 0, r3: 0, r4: 0 },
  defenderDelta: { r1: 0, r2: 0, r3: 0, r4: 0 },
  basis: "no-log",
  krallenBuff: 0,
  fallen: null,
};

/** The fightable part of a fling log, replayed over the yard as an Inferno yard (see the file comment). */
export const playerReplayInput = (
  attack: InfernoPlayerSession,
  yard: Save,
  log: FlingLog,
  tick: number,
  left: boolean | undefined
): AbandonedInput | null =>
  battleReplayInput({
    flinglog: descentFightableLog(log, attack.flingerCapacity, attack.session.attackerAcademy),
    session: attack.session,
    defender: {
      type: String(yard.type),
      kind: "inferno",
      buildingdata: yard.buildingdata as JsonObject | undefined,
      buildinghealthdata: (yard.buildinghealthdata ?? {}) as JsonObject,
      resources: null,
    },
    // The Inferno yard has no champion, catapult or siege.
    attacker: { champion: [], catapult: 0, siege: null },
    tick,
    left,
  });

/**
 * The loot by the surface save's rule (`attackLootOf`): the client's claim
 * (or the replay's own figures, for an attack closed from its checkpoint)
 * held to the server's battle, over the purse the start froze.
 */
export const playerLoot = (
  attack: InfernoPlayerSession,
  yard: Save,
  claim: { sent: unknown; reported: unknown; flinglog: unknown },
  battle: AbandonedOutcome | null
): AttackLoot => {
  const purseAtStart = attack.session.defenderResources ?? { r1: 0, r2: 0, r3: 0, r4: 0 };
  return attackLootOf({
    ...claim,
    session: attack.session,
    defender: {
      type: String(yard.type),
      buildingdata: yard.buildingdata as never,
      buildinghealthdata: yard.buildinghealthdata as never,
      resources: purseAtStart as unknown as JsonObject,
    },
    attacker: { academy: null, champion: [], catapult: 0, buildingdata: null },
    mapRoom3: false,
    fought: battle ? foughtLoot(battle) : null,
  });
};

/**
 * Lands the attack (see the file comment) and ends its session: the final
 * save's path, and the finaliser's for an attack its attacker left
 * (`infernoPlayerFinalise.ts`). The caller holds the attack's final lock.
 *
 * @param user - The attacker, with their main save.
 * @param yard - The defender's Inferno yard.
 * @param battle - The server's battle, or null when there was none to fight.
 * @param unfought - With no battle: the monsters spent all the same, the whole
 *   army committed at the start ({@link spendsWholeArmy}) or what a log says was flung.
 */
export const writePlayerLanding = async (
  user: User,
  attack: InfernoPlayerSession,
  yard: Save,
  battle: AbandonedOutcome | null,
  loot: AttackLoot,
  now: number,
  unfought: Counts | null = null
): Promise<InfernoPlayerLanding> => {
  const em = postgres.em;
  const landed = await em.transactional(async (tx) => {
    // All four rows in the one order (`lockYards.ts`): two players attacking each other each hold two the other wants.
    await lockYards(tx, [
      user.save!.basesaveid,
      yard.basesaveid,
      await yardIdOf(tx, { baseid: String(user.save!.baseid_inferno), type: BaseType.INFERNO }),
      await yardIdOf(tx, { userid: yard.userid, type: BaseType.MAIN }),
    ]);
    const main = await lockRow(tx, { basesaveid: user.save!.basesaveid });
    const inferno = await lockArmyYard(tx, user, main);
    const defenderMain = await tx.findOne(
      Save,
      { userid: yard.userid, type: BaseType.MAIN },
      { lockMode: LockMode.PESSIMISTIC_WRITE, refresh: true }
    );
    const target = await lockRow(tx, { basesaveid: yard.basesaveid });
    // Under the lock: the yard must still be this attack's. One another attack
    // has taken over since (or that has been cleared) lands nothing of this one.
    if (Number(target.attackid) !== attack.session.attackid) throw attackNotBoundErr("superseded");
    const damageBefore = Number(target.damage) || 0;

    // The monsters that fought leave the attacker's Housing Bunkers, as caught
    // up now, capped by what they held at the start (`entryHoused`).
    if (!isAttackActive(inferno)) catchUpYard(inferno, now);
    const taken = flungPerYard({
      cells: [{ baseid: inferno.baseid, housed: countsOf(inferno.monsters?.housed) }],
      sent: {},
      entryHoused: attack.session.entryHoused,
      logged: battle?.flung ?? unfought,
    });
    inferno.monsters = subtractHoused(inferno.monsters, taken[inferno.baseid]);

    // The loot: out of the defender's producers and purse, into the attacker's up to its caps.
    const loss: ResourceAmounts = { r1: 0, r2: 0, r3: 0, r4: 0 };
    for (const key of RESOURCE_KEYS) loss[key] = -Math.min(0, loot.defenderDelta[key]);
    const produced = landProducerLoot(target.buildingdata ?? {}, loss, battle?.harvesterLoss);
    target.buildingdata = produced.buildingdata;
    // No defender's main row, no purse to take from: only the producers pay.
    const looted = defenderMain ? lootPurse(defenderMain.iresources, produced.bankLoss) : null;
    if (defenderMain && looted) defenderMain.iresources = looted.iresources;
    const lost = looted ? addAmounts(produced.taken, looted.lost) : produced.taken;
    syncInfernoCap(main, inferno);
    const gain = creditPaidFor(loot.credit, lost, attack.session.attackerlevel);
    const funded = fundPurse(main.iresources, gain);
    main.iresources = funded.iresources;
    // One point per resource taken, on the attacker's Inferno yard: its own
    // points and level (patch 7.7.2, `lootPoints.ts`).
    awardLootPoints(inferno, gain);

    // The defender's yard as the battle left it.
    let housedLost: Counts = {};
    if (battle) {
      const before = { ...(target.buildinghealthdata ?? {}) };
      buildingDataHandler(buildingDataWithout(target.buildingdata as JsonObject, battle.firedTraps), target);
      target.buildinghealthdata = battle.buildinghealthdata as Save["buildinghealthdata"];
      target.damage = storedDamage(battle.damage) ?? target.damage;
      if (battle.destroyed !== undefined) target.destroyed = battle.destroyed;
      (target as unknown as { attackreport: unknown }).attackreport = battle.attackreport;
      // A Monster Bunker keeps what the battle left it; the Housing Bunkers'
      // monsters are the yard's housed ones, never a garrison of their own.
      target.buildingdata = garrisonsAfterBattle(target.buildingdata, {
        buildinghealthdata: battle.buildinghealthdata,
        bunkerGarrisons: monsterBunkersOnly(target.buildingdata, battle.bunkerGarrisons),
      });
      const housed = housedAfterBattle({
        buildingdata: target.buildingdata,
        housed: housedDefenders(target.monsters),
        before,
        after: battle.buildinghealthdata,
        garrisons: battle.bunkerGarrisons,
      });
      target.monsters = { ...(target.monsters ?? {}), housed: housed.housed };
      housedLost = housed.lost;
    }
    target.attackid = 0;
    await damageProtection(target, undefined, tx);

    await countRevenge(tx, user, inferno, target, now);

    // The weekly quest "Win N fights" counts a win on a player's Inferno yard.
    // Plain `attackWin`, never `attackWin:player`: the alliance goal "Win attacks
    // on players" and the loot quests stay Overworld only (owner, 31 Dec 2026).
    if (fightWon(damageBefore, Number(target.damage) || 0)) recordQuests(main, now, { attackWin: 1 });

    await tx.flush();
    return {
      credited: funded.credited,
      lost,
      total: purseAmounts(main.iresources),
      housedLost,
      target,
      damageBefore,
    };
  });

  // The dashboard's monster counts, after the commit and not waited on
  // (`monsterUsage.ts`). With no battle what was spent is a worst case, not a
  // count: stored as assumed, left out of the monster numbers.
  const assumed = !battle && unfought !== null;
  if (battle || assumed) {
    void recordMonsterUsage({
      session: attack.session,
      arena: "inferno",
      mode: "player",
      baseType: BaseType.INFERNO,
      defenderUserid: yard.userid ?? null,
      battle,
      flung: assumed ? unfought : null,
      damageBefore: landed.damageBefore,
      damageAfter: Number(landed.target.damage) || 0,
      assumed,
      now,
    });
  }

  const player: InfernoPlayerLanded = {
    damage: Math.max(0, Math.min(100, Math.floor(battle?.damage ?? 0))),
    loot: landed.lost,
    lootcredited: landed.credited,
    total: landed.total,
    housedlost: landed.housedLost,
  };
  // What a late final save of this attack is answered with (`answerLateSave`).
  await recordLandedResult("inferno-player", user.userid, yard.basesaveid, attack.session.attackid, player);

  // Spent: the lock is still held, so a copy of this save is told it is saved.
  await endInfernoPlayerSession(yard.basesaveid, attack.session.attackid);

  // The defender's notice (WP 3.4), in a context of its own so it flushes
  // nothing of the request's. A notice that fails costs the attack nothing.
  try {
    await noticeInfernoAttack(postgres.em.fork(), {
      yard: landed.target,
      attacker: { userid: user.userid, username: user.username },
      loot: landed.lost,
      housedLost: Object.values(landed.housedLost).reduce((sum, count) => sum + count, 0),
      now,
    });
  } catch (err) {
    logger.error(`The Inferno attack notice for yard ${yard.baseid} failed: ${err}`);
  }

  return { save: landed.target, player };
};

/**
 * The credit, held to what the defender really gave up at landing:
 * `loot.credit` is reckoned over the purse the start froze, and the purse may
 * have been spent since (or the defender's main row be gone), so no loot is
 * made from nothing. Flash's one multiplier stays: `ATTACK.Loot`
 * (`ATTACK.as:678-680`) raises every gain of a player below level 20 by 3% a
 * level, Inferno storage included (`BSTORAGE.as` calls it), so such a player
 * may bank up to that much more than the defender lost.
 */
export const creditPaidFor = (
  credit: ResourceAmounts,
  lost: ResourceAmounts,
  attackerLevel: number | undefined
): ResourceAmounts => {
  const bonus = lowLevelLootBonus(attackerLevel ?? LOW_LEVEL_LOOT_CEILING);
  const paid: ResourceAmounts = { r1: 0, r2: 0, r3: 0, r4: 0 };
  for (const key of RESOURCE_KEYS) paid[key] = Math.max(0, Math.min(credit[key], Math.floor(lost[key] * bonus)));
  return paid;
};

/** Every monster the start committed, from every yard it drew on. */
export const committedArmy = (attack: InfernoPlayerSession): Counts => {
  const army: Counts = {};
  for (const counts of Object.values(attack.session.entryHoused ?? {})) {
    for (const [id, count] of Object.entries(counts ?? {})) army[id] = (army[id] ?? 0) + Number(count);
  }
  return army;
};


/**
 * The revenge counters (`maproom_inferno.neighbors`): one more attack from
 * the attacker on the defender's list, one more on the defender on the
 * attacker's, paid back when the defender was out of the attacker's range.
 * Either row is made when missing.
 */
const countRevenge = async (tx: EntityManager, user: User, inferno: Save, target: Save, now: number): Promise<void> => {
  const mine = infernoYardLevel(inferno);
  const theirs = infernoYardLevel(target);
  const clock = new Date(now * 1000);
  const owner = await tx.findOne(User, { userid: target.userid }, { fields: ["username", "pic_square"] });
  const entryOf = (save: Save, level: number, name: string, pic: string | null | undefined): NeighbourData =>
    createNeighbourData({ userid: save.userid, baseid: save.baseid, lastupdateAt: clock }, { username: name, pic_square: pic ?? "" }, level);

  const rowOf = async (userid: number) =>
    (await tx.findOne(InfernoMaproom, { userid }, { lockMode: LockMode.PESSIMISTIC_WRITE, refresh: true })) ??
    tx.create(InfernoMaproom, { userid });

  const attackerRow = await rowOf(user.userid);
  attackerRow.neighbors = withAttackOn(
    attackerRow.neighbors ?? [],
    entryOf(target, theirs, owner?.username ?? "", owner?.pic_square),
    !inInfernoRange(mine, theirs)
  );
  tx.persist(attackerRow);

  const defenderRow = await rowOf(target.userid);
  defenderRow.neighbors = withAttackFrom(
    defenderRow.neighbors ?? [],
    entryOf(inferno, mine, user.username, user.pic_square)
  );
  tx.persist(defenderRow);
};

/** A row, locked and read afresh. */
const lockRow = async (tx: EntityManager, where: { basesaveid: number }): Promise<Save> => {
  const row = await tx.findOne(Save, where, { lockMode: LockMode.PESSIMISTIC_WRITE, refresh: true });
  if (!row) throw noInfernoYardErr();
  return row;
};

/** The Inferno yard the army flung from, locked: the one the main save names, theirs. */
const lockArmyYard = async (tx: EntityManager, user: User, main: Save): Promise<Save> => {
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
 * The server's battle for the save that ends the attack, or null when there
 * is none to fight: no roster in the session, or no usable fling log.
 *
 * @throws {ClientSafeError} `attackResultPendingErr` when the replay timed out.
 */
const playerBattle = async (
  ctx: Context,
  user: User,
  saveData: BaseSaveData,
  attack: InfernoPlayerSession,
  yard: Save
) => {
  const log = parseFlingLog(saveData.flinglog);
  if (!attack.session.entryHoused || !log) return null;

  const input = playerReplayInput(attack, yard, log, battleTick(saveData.tick), saveData.left);
  if (!input) return null;

  const base = { baseid: String(saveData.baseid), basesaveid: yard.basesaveid };
  const battle = await replayBattleForSave(ctx, user, base, input, "the attack is closed from its last checkpoint", (arrivedAt) =>
      keepDeferredSave({ kind: "inferno-player", basesaveid: yard.basesaveid, defenderid: yard.saveuserid }, attack.session, saveData, arrivedAt)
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
    },
    battle,
    yard.buildingdata as JsonObject | undefined,
    combatConfig.mode,
    { oldPage: startedOnOldPage(attack.session.rules), pageRules: stampOf(ctx.request.body) }
  );
  return battle;
};

/**
 * Refuses a save on an Inferno yard that is not the result of this caller's
 * attack on it, the way a surface attack save is refused.
 */
const requirePlayerBinding = async (
  ctx: Context,
  user: User,
  saveData: BaseSaveData,
  yard: Save,
  now: number
): Promise<InfernoPlayerSession> => {
  const stored = await readInfernoPlayerSession(yard.basesaveid);
  const attack = stored && stored.baseid === yard.baseid ? stored : null;
  const submitted = saveData.attackid ? Number(saveData.attackid) : undefined;

  const result = checkAttackBinding({
    session: attack?.session ?? null,
    callerid: user.userid,
    storedAttackId: Number(yard.attackid) || 0,
    submittedAttackId: submitted,
    now,
  });

  if (result.ok) return attack!;

  logger.warn("Inferno player attack save refused for {username} (userid {userid}) on yard {baseid}: {reason}", {
    event: "attack-binding-refused",
    reason: result.reason,
    userid: user.userid,
    username: user.username,
    baseid: yard.baseid,
    submittedAttackId: saveData.attackid ?? null,
    ip: ctx.ip,
  });

  throw attackNotBoundErr(result.reason);
};
