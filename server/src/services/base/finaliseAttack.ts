import { RequestContext } from "@mikro-orm/core";
import { Save } from "../../database/models/save.model.js";
import { User } from "../../database/models/user.model.js";
import { BaseType } from "../../enums/Base.js";
import { withTribeGooBonus } from "./tribeGooBonus.js";
import { isMR2Camp, withCampLootBonus } from "./campLootBonus.js";
import { postgres, redis } from "../../server.js";
import { getCurrentDateTime } from "../../utils/getCurrentDateTime.js";
import { logger } from "../../utils/logger.js";
import { buildingDataHandler } from "../../controllers/base/save/handlers/buildingDataHandler.js";
import { heldToOwnersBank, landDefenderLoss } from "./combat/defenderLoss.js";
import { protectAfterAttack } from "../maproom/v2/damageProtection.js";
import { gaveAny, isShieldUp, spendOrder } from "../maproom/v2/shieldedYards.js";
import { takeoverOffer, type TakeoverOffer } from "../maproom/v2/takeoverOffer.js";
import { noticeOutpostAttack } from "../maproom/v2/outpostNotices.js";
import { afterYardDefended } from "./afterYardDefended.js";
import { discardDefenceReplayLoad } from "../defences/defenceReplayLoad.js";
import { recordDefenceReplay } from "../defences/recordDefenceReplay.js";
import { isMR3Structure } from "../maproom/v3/utils/isMR3Structure.js";
import { advanceBuildingTimers } from "./advanceBuildingTimers.js";
import { invalidateSightAfterLanding } from "../maproom/sight/sightService.js";
import { syncAttackedYardLevels } from "../yard/derivedLevels.js";
import { beginAttackLanding, commitAttackLanding, rollbackAttackLanding } from "./attackLanding.js";
import { recordMonsterUsage, rowFacts } from "../stats/monsterUsage.js";
import {
  ATTACK_CHECKPOINT_TTL,
  MAX_CHECKPOINT_TICK,
  checkpointExpired,
  checkpointSession,
  landingRetryDelaySeconds,
  type AttackCheckpoint,
} from "./attackCheckpoint.js";
import { recordLandedResult } from "./landedResult.js";
import {
  acquireFinalLock,
  discardCheckpoint,
  listCheckpoints,
  readCheckpoint,
  releaseFinalLock,
} from "./attackCheckpointStore.js";
import { attackerSessionKey } from "./attackSession.js";
import { awaitOwnLanding } from "./awaitOwnLanding.js";
import { finaliseExpiredRowlessAttacks, finaliseRowlessAttacksOf } from "./finaliseRowlessAttack.js";
import { endAttackSession, readAttackSession } from "./attackSessionStore.js";
import { buildingDataWithout, spendFlung, withoutRefusedDrops, type SourceCell } from "./combat/abandonedAttack.js";
import { battleReplayInput, foughtLoot } from "./combat/battle.js";
import { isReplayDeferred, isReplayWorkerLoadError, replayAbandonedInWorker } from "./combat/replayRunner.js";
import { attackLootOf, bankAttackLoot } from "./combat/attackLoot.js";
import { awardLootPoints } from "./combat/lootPoints.js";
import { bombSpendOf, catapultLevelOf, chargeBombSpend } from "./combat/bombSpend.js";
import { combatCellHeight } from "./combat/cellHeight.js";
import { garrisonsAfterBattle } from "./combat/bunkerGarrison.js";
import { championsAfterDefence } from "./combat/defenderChampion.js";
import { healChampions } from "../yard/catchUpChampions.js";
import { championsAfterLessons } from "./combat/championBrain.js";
import { landHousingLoss, lostCount, reportWithHousingLoss } from "./combat/housingLoss.js";
import { getHousingOwner, getOutpostOwnerSave } from "./getOutpostOwnerSave.js";
import { storedDamage } from "./storedDamage.js";
import { armyQuestEvents, catchUpArmyRow } from "../yard/armies.js";
import { asTheAttackFoundIt, giveUpAttack } from "./attackHold.js";
import { settledFor, yardAfterAttack } from "../yard/landOnClock.js";
import { watchLanding } from "../yard/clockWatch.js";
import { addQuestEvents, type QuestEvents } from "../quests/state.js";
import { MapRoomVersion } from "../../enums/MapRoom.js";
import { TICKS_PER_SECOND, type FlingLog, type ResourceAmounts } from "../../game-rules/combat/index.js";
import type { AbandonedOutcome } from "./combat/abandonedAttack.js";
import { recordAttackPlan } from "./autoAttack/attackPlanStore.js";
import { recordAttackAchievements } from "../achievements/events.js";
import { countAttackLoot } from "../events/lootEvents.js";
import { plunderPercent, withPlunderBonus } from "../events/weekendBoosts.js";
import { attackLootPercent, mapByPercent } from "../alliance/allianceBonuses.js";
import { attackQuestEvents, defenceQuestEvents } from "../quests/hooks.js";
import { recordQuestEvents, recordUserQuestEvents } from "../quests/record.js";
import { isPlayerYard, noteOutpostDefended } from "../alliance/allianceProgress.js";

/**
 * Finishes an attack its attacker left without saving (issue #138).
 *
 * Leaving the attack screen in any way ends the battle at that moment with
 * its results standing. The web client sends its final save as the page goes
 * (`web/src/game/attack/plugins/end.ts`), but a killed browser, a crash or a
 * lost connection sends nothing, and an attack session that simply expired
 * used to hand the attacker everything back. So the server finishes it from
 * the last checkpoint (`attackCheckpoint.ts`): the replay in
 * `combat/abandonedAttack.ts` derives what the save would have carried, its
 * battle fought on to its natural end with only what the checkpoint's log
 * flung (owner's fix A, patch 10.2: see {@link finaliseLocked}), and
 * this writes it the way `baseSave.ts` writes an attack save that carries
 * `over` — flung monsters out of the attacker's cells, bombs charged
 * (`combat/bombSpend.ts`), loot credited, the defender's damage, loss, fired
 * traps and report written, protection granted, the row's `attackid` cleared
 * and the session ended.
 *
 * The loot is the final save's own (issues #163, #165): the battle is fought
 * over the pool the attack load served, at the level it served, with only
 * what the attacker could have flung (`fightableLog`), and its result goes
 * through the save's loot rule (`attackLootOf`) as an honest client's save
 * would. So leaving an attack earns exactly what finishing it at the same
 * moment would, however the stored pool moved meanwhile (an outpost's owner
 * autobanking, say). The load's record of the battle comes from the
 * checkpoint's copy, since the session itself is gone a minute after the
 * attack's window.
 *
 * When it runs:
 *
 * - on the attacker's next yard load and before their next attack starts
 *   (`baseLoad.ts`), whether or not the session window has closed: the
 *   attacker has plainly left that battle;
 * - on the defender's own yard load, and before anyone else attacks the same
 *   row, once the window has closed (the attacker could still save before);
 * - from a sweep every minute, once the window has closed.
 *
 * Exactly once: the final save and this take the same lock
 * (`acquireFinalLock`), and each ends the attack session or drops the
 * checkpoint before letting go, so whichever comes second finds nothing to do.
 * A final save that comes second, from a phone that slept through the fight
 * or as a copy of a save that landed, is told it is saved, with what the
 * landing answered (`landedResult.ts`, `baseSave.ts`), not refused.
 */

/** What a late final save of an attack the finaliser landed is answered with (`baseSave.ts`). */
export interface YardLandedAnswer {
  /** What the attacker's pool banked (`lootcredited`). */
  readonly lootcredited: ResourceAmounts;
  /** The yard's `destroyed` as the attack left it: a camp's takeover chance reads it. */
  readonly destroyed?: number;
  /** A destroyed player outpost's one takeover chance (issue #182). */
  readonly takeovergrant?: TakeoverOffer;
  /** A hand-played camp attack that kept no Repeat plan (patch 8.2); only a save's own answer has it. */
  readonly repeatplan?: "camp-damaged";
}

export type FinaliseOutcome = "finalised" | "none" | "busy" | "stale";

/** How an attack is landed from its checkpoint. */
export interface LandOptions {
  /**
   * Whether the report says the attacker left: true (the default) for an
   * attack its attacker abandoned; false for an auto-attack, which nobody left.
   */
  readonly left?: boolean;
  /**
   * Whether the landed attack becomes the attacker's plan for the camp's tribe
   * and level (issue #221): true (the default) for an attack played by hand,
   * false for an auto-attack, which only ever repeats one.
   */
  readonly recordPlan?: boolean;
  /**
   * A Repeat attack (`autoAttack.ts`): the dashboard's monster counts mark it
   * so (`monsterUsage.ts`). False (the default) for an attack played by hand.
   */
  readonly repeat?: boolean;
}

/** What landing an attack wrote, for an auto-attack's result (issue #221). */
export interface LandedAttack {
  /** The replay's outcome: damage, health, flung, champions, report. */
  readonly outcome: AbandonedOutcome;
  /** The defender's stored damage before and after, whole (#72). */
  readonly damageBefore: number;
  readonly damageAfter: number;
  /** What the loot rule credited the attacker, before the storage cap. */
  readonly credit: ResourceAmounts;
  /** What landed in the attacker's pool, and what did not fit. */
  readonly credited: ResourceAmounts;
  readonly overflow: ResourceAmounts;
  /** The bombs charged, by id. */
  readonly bombs: readonly string[];
  /**
   * The log the replay fought (`fightableLog`), and the tick it ran to: the
   * checkpoint's, or for a Repeat attack the tick its battle ended at (bug #77).
   */
  readonly fought: FlingLog;
  readonly tick: number;
}

/** A finalisation's answer, with what it landed when it landed anything. */
export interface Finalised {
  readonly status: FinaliseOutcome;
  readonly landed?: LandedAttack;
}

/** The attacker's cells the attack was flung from, by `baseid`: the server's own list where the attack kept one. */
const flungFrom = (checkpoint: AttackCheckpoint): string[] =>
  checkpoint.entryHoused ? Object.keys(checkpoint.entryHoused) : checkpoint.sources;

/** How often the sweep looks for expired attacks. */
export const FINALISE_SWEEP_MS = 60_000;


/**
 * The attacker's source cells, each caught up to now (monsters only,
 * `services/yard/armies.ts`) so what hatched during the attack stays: the
 * main yard's housing lives on the main save, every other cell on its own
 * row, which must be theirs. A main yard whose HCC finished meanwhile also
 * gets its queue refund on `userSave.resources`.
 *
 * The cells are the ones the attack recorded at entry when it did (the
 * server's list, not the client's `sources`), spent main yard first, then
 * the outposts without a shield, then shielded ones (desk card pvp-war1,
 * `shieldedYards.ts`).
 */
const sourceCells = async (
  checkpoint: AttackCheckpoint,
  attacker: User,
  userSave: Save,
  now: number
): Promise<{ cells: SourceCell[]; rows: Map<string, Save>; hatched: QuestEvents }> => {
  const listed = flungFrom(checkpoint);
  const others = listed.filter((baseid) => baseid !== userSave.baseid);
  const found =
    others.length === 0
      ? []
      : await postgres.em.find(Save, { baseid: { $in: others }, saveuserid: attacker.userid });
  const rows = new Map(found.map((row) => [row.baseid, row]));

  const cells: SourceCell[] = [];
  const hatched: QuestEvents[] = [];
  const order = spendOrder(listed, (baseid) => baseid, userSave.baseid, (baseid) =>
    isShieldUp(rows.get(baseid)?.protected, now)
  );
  for (const baseid of order) {
    const row = baseid === userSave.baseid ? userSave : rows.get(baseid);
    if (!row) continue;
    const army = catchUpArmyRow(row, userSave, now);
    if (army.resources !== row.resources) row.resources = army.resources;
    cells.push({ baseid, m: army.monsters ?? {} });
    // Every cell is written below (`spendFlung` updates each), so its hatches are counted here.
    hatched.push(armyQuestEvents(row, army.jobs));
  }
  return { cells, rows, hatched: addQuestEvents(...hatched) };
};

/**
 * Writes an abandoned attack's result. Runs inside its own ORM context and
 * holding the final lock.
 */
/**
 * The mark that a row's checkpointed attack could not be landed just now: its
 * replay worker failed to load or ran past its deadline, so nothing was
 * learnt about the battle and the attack waits for the next pass. While the
 * mark names the checkpoint still held, a new attack on that row is refused
 * ({@link attackLandingDeferred}): its first checkpoint would replace this
 * one and lose the attack (22 Nov 2026). A replay that fails for any other
 * reason clears the mark, and so does a third deadline in a row
 * ({@link LANDING_DEFER_TIMEOUTS}): a checkpoint that can never land must
 * not keep the yard from being attacked for the checkpoint's 7 days. Worker
 * load failures are not counted; the server restarts itself on those
 * (`replayWorkerWatch.ts`). The mark holds `attackid:deadlines`.
 */
export const landingDeferredKey = (basesaveid: number): string => `attack-landing-deferred:${basesaveid}`;

/** Deadlines in a row after which a row's attack no longer holds the row (the rowless rule's 3). */
export const LANDING_DEFER_TIMEOUTS = 3;

const parseDeferredMark = (marked: string | null): { attackid: number; timeouts: number } | null => {
  if (!marked) return null;
  const [attackid, timeouts = "0"] = marked.split(":");
  const id = Number(attackid);
  const count = Number(timeouts);
  return Number.isSafeInteger(id) && Number.isSafeInteger(count) ? { attackid: id, timeouts: count } : null;
};

/**
 * When a row's attack whose replay ran past its deadline may be tried again
 * by a load or the sweep (patch 9.5). Without it every `/base/load` of the
 * attacker ran the same 20 s replay again and timed out again (bases 22775
 * and 20189 on 1 Dec 2026: three and two 20 s replays inside two minutes,
 * each holding a battle worker), and the sweep did the same each minute. It
 * holds `attackid:timeouts:notBefore` (unix seconds) for the attack it
 * names; a new attack on the row has a new `attackid` and is not held back.
 * Yard loads and the sweep wait; a load that starts an attack, and a Repeat,
 * still try it first, as before, so the last attack's monsters are spent
 * before the next one counts them.
 * Only a deadline sets it: a worker that failed to load says nothing about
 * the battle, and a replay that fails on its own is cheap.
 */
export const landingRetryKey = (basesaveid: number): string => `attack-landing-retry:${basesaveid}`;

// The wait itself lives beside the checkpoint, so the rowless finaliser
// (`finaliseRowlessAttack.ts`, which this file imports) shares it.
export { landingRetryDelaySeconds };

const parseRetryMark = (marked: string | null): { attackid: number; timeouts: number; notBefore: number } | null => {
  if (!marked) return null;
  const [attackid, timeouts, notBefore] = marked.split(":").map(Number);
  return Number.isSafeInteger(attackid) && Number.isSafeInteger(timeouts) && Number.isSafeInteger(notBefore)
    ? { attackid: attackid!, timeouts: timeouts!, notBefore: notBefore! }
    : null;
};

const noteLandingTimeout = async (basesaveid: number, attackid: number): Promise<void> => {
  const key = landingRetryKey(basesaveid);
  const held = parseRetryMark(await redis.get(key));
  const timeouts = (held?.attackid === attackid ? held.timeouts : 0) + 1;
  const delay = landingRetryDelaySeconds(timeouts);
  await redis.setex(key, ATTACK_CHECKPOINT_TTL, `${attackid}:${timeouts}:${getCurrentDateTime() + delay}`);
  logger.warn("An attack's replay ran past its deadline; loads leave it for {delay} s", {
    event: "attack-landing-backoff",
    basesaveid,
    attackid,
    timeouts,
    delay,
  });
};

/**
 * Whether a load or the sweep should leave this checkpoint for now: its
 * last landing ran past its deadline and the wait is not over
 * ({@link landingRetryKey}). Never throws: a mark that cannot be read lets
 * the landing go ahead, as before.
 */
export const landingBackedOff = async (basesaveid: number, attackid: number, now: number): Promise<boolean> => {
  try {
    const held = parseRetryMark(await redis.get(landingRetryKey(basesaveid)));
    return held !== null && held.attackid === attackid && now < held.notBefore;
  } catch {
    return false;
  }
};

const noteLandingFailure = async (basesaveid: number, attackid: number, err: unknown): Promise<void> => {
  const key = landingDeferredKey(basesaveid);
  try {
    if (isReplayDeferred(err) && !isReplayWorkerLoadError(err)) await noteLandingTimeout(basesaveid, attackid);
  } catch (markErr) {
    logger.warn(`The retry mark of the attack on ${basesaveid} was not written: ${markErr}`);
  }
  try {
    if (!isReplayDeferred(err)) {
      await redis.del(key);
      return;
    }
    const held = parseDeferredMark(await redis.get(key));
    const before = held?.attackid === attackid ? held.timeouts : 0;
    const timeouts = isReplayWorkerLoadError(err) ? before : before + 1;
    if (timeouts >= LANDING_DEFER_TIMEOUTS) {
      await redis.del(key);
      logger.warn("An attack's replay ran past its deadline again; its row may be attacked again", {
        event: "attack-landing-defer-ended",
        basesaveid,
        attackid,
        timeouts,
      });
      return;
    }
    await redis.setex(key, ATTACK_CHECKPOINT_TTL, `${attackid}:${timeouts}`);
  } catch (markErr) {
    logger.warn(`The landing mark of the attack on ${basesaveid} was not written: ${markErr}`);
  }
};

/**
 * Whether the row still holds an attack the finaliser could not land just
 * now ({@link landingDeferredKey}): a new attack on it must wait
 * (`lastAttackLandingErr`, `baseModeAttack.ts`).
 *
 * @param basesaveid - The row about to be attacked.
 */
export const attackLandingDeferred = async (basesaveid: number): Promise<boolean> => {
  const held = parseDeferredMark(await redis.get(landingDeferredKey(basesaveid)));
  if (!held) return false;
  const checkpoint = await readCheckpoint(basesaveid);
  return checkpoint !== null && checkpoint.attackid === held.attackid;
};

/** Drops an attack that cannot land any more, and lets go of a yard it holds by the clock. */
const giveUp = async (basesaveid: number, checkpoint: AttackCheckpoint, held: boolean, trigger: string, reason: string): Promise<Finalised> => {
  if (held) await giveUpAttack(basesaveid, checkpoint.attackid);
  await discardCheckpoint(basesaveid);
  logger.warn("Abandoned attack on {basesaveid} was given up: {reason}", {
    event: "attack-given-up",
    basesaveid,
    trigger,
    attackid: checkpoint.attackid,
    reason,
  });
  return { status: "stale" };
};

const finaliseLocked = async (basesaveid: number, trigger: string, options: LandOptions): Promise<Finalised> => {
  const checkpoint = await readCheckpoint(basesaveid);
  if (!checkpoint) return { status: "none" };

  const defender = await postgres.em.findOne(Save, { basesaveid });

  // The row has moved on: the attack was saved after all, or a new one began.
  // Nothing of this one can be written against it any more.
  if (!defender || defender.attackid !== checkpoint.attackid) {
    await discardCheckpoint(basesaveid);
    logger.warn("Abandoned attack on {basesaveid} could not be finalised: the row moved on", {
      event: "attack-finalise-stale",
      basesaveid,
      trigger,
      attackid: checkpoint.attackid,
      storedAttackId: defender?.attackid ?? null,
    });
    return { status: "stale" };
  }

  // It held the yard for as long as it may, unlanded, and the owner has used it since: the jobs and buildings the
  // battle was fought on are not these any more, so nothing of it can land.
  const asof = settledFor(defender);
  if (asof !== null && !asTheAttackFoundIt(defender, asof)) return giveUp(basesaveid, checkpoint, asof !== null, trigger, "yardUsedSince");

  const attacker = await postgres.em.findOne(User, { userid: checkpoint.attackerid }, { populate: ["save"] });
  const userSave = attacker?.save;
  if (!attacker || !userSave) return giveUp(basesaveid, checkpoint, asof !== null, trigger, "attackerGone");

  const outpostOwnerSave = await getOutpostOwnerSave(defender, attacker);
  const height = await combatCellHeight(defender);

  // The attack as its load recorded it: the roster, the pool and the level
  // the client fought with (`checkpointSession`).
  const session = checkpointSession(checkpoint);
  const pool = (outpostOwnerSave ?? defender).resources;

  // The same battle the attack save replays (`battle.ts`), fought on to its
  // natural end: only what the checkpoint's log flung, never a new drop, until
  // the yard falls, every flung monster is dead or home, or the countdown runs
  // out (`AbandonedInput.fightOn`). A Repeat attack always fought on (bug #77),
  // to its own checkpoint's cap; every other landing now does too (owner's fix
  // A, patch 10.2), the checkpoint's tick no cap: it is only when the attacker
  // was last seen, and a phone put to sleep mid-fight was last seen as it
  // slept, while the woken phone plays the same battle on (`battleWallClock.ts`)
  // and showed more than landed. In a worker, off the event loop (issue #23,
  // C5): a replay past its deadline throws and the checkpoint stays for the
  // next pass.
  const input = battleReplayInput({
    flinglog: checkpoint.flinglog,
    session,
    defender: {
      type: defender.type,
      buildingdata: defender.buildingdata,
      buildinghealthdata: defender.buildinghealthdata,
      resources: pool,
      height,
    },
    attacker: userSave,
    tick: checkpoint.fightOn ? checkpoint.tick : MAX_CHECKPOINT_TICK,
    left: options.left ?? true,
    fightOn: true,
    // Only a Repeat's checkpoint is the server's own (never a client's): its
    // plan was held to the drop rule before it ran (patch 11.4).
    serverPlan: checkpoint.fightOn === true,
  });
  if (!input) return giveUp(basesaveid, checkpoint, asof !== null, trigger, "nothingFought");
  let outcome: AbandonedOutcome;
  try {
    outcome = await replayAbandonedInWorker(input);
  } catch (err) {
    await noteLandingFailure(basesaveid, checkpoint.attackid, err);
    throw err;
  }

  // Both sides' loot by the final save's rule, the replay standing in for the
  // client's figures, against the rows before anything below is written (the
  // attacker's champions above all), as `baseSave.ts` reads them. The replay
  // is also the rule's bound: it fought only the fightable log, over the
  // served pool at the served level, and stopped no later than the longest
  // end, so running the battle again to that end could only give as much.
  const fought = attackLootOf({
    sent: outcome.attackloot,
    reported: outcome.defenderDelta,
    flinglog: checkpoint.flinglog,
    session,
    defender: {
      type: defender.type,
      buildingdata: defender.buildingdata,
      buildinghealthdata: defender.buildinghealthdata,
      resources: pool,
      height,
    },
    attacker: userSave,
    mapRoom3: userSave.mapversion === MapRoomVersion.V3,
    fought: foughtLoot(outcome),
  });

  // Read first, in a fork and so on a connection of its own, which a landing
  // holding one already must not wait on.
  const housingOwner = await getHousingOwner(defender);

  // From here on in one transaction, on the rows locked and read afresh, as
  // the save lands its attack (`beginAttackLanding`, audit 2026-10-29): the
  // loot commits with `attackid = 0` or not at all, so a failure part-way
  // leaves the checkpoint for the next pass to land once.
  await beginAttackLanding(userSave, defender, outpostOwnerSave, flungFrom(checkpoint));
  if (defender.attackid !== checkpoint.attackid) {
    await rollbackAttackLanding();
    await discardCheckpoint(basesaveid);
    logger.warn("Abandoned attack on {basesaveid} could not be finalised: the row moved on", {
      event: "attack-finalise-stale",
      basesaveid,
      trigger,
      attackid: checkpoint.attackid,
      storedAttackId: defender.attackid,
    });
    return { status: "stale" };
  }
  if (asof !== null && !asTheAttackFoundIt(defender, asof)) {
    await rollbackAttackLanding();
    return giveUp(basesaveid, checkpoint, asof !== null, trigger, "yardUsedSince");
  }

  // Read under the locks: the replay takes seconds, and a source yard used meanwhile is already of a later one than
  // its start. Caught up to that, the seconds between would hatch twice.
  const now = getCurrentDateTime();

  // An outpost's loot, no more than its owner's bank holds now.
  const loot = heldToOwnersBank(defender, outpostOwnerSave, fought, session.attackerlevel);

  // The attacker: what was flung leaves its cells for good, and the rest of
  // the attacker's keys land as the save would land them (`baseSave.ts`).
  const { cells, rows, hatched } = await sourceCells(checkpoint, attacker, userSave, now);
  const { updates, unpaid, taken } = spendFlung(cells, outcome.flung);
  for (const update of updates) {
    if (update.baseid === userSave.baseid) {
      userSave.monsters = update.m;
      continue;
    }
    const row = rows.get(update.baseid);
    if (!row) continue;
    // Only a cell that flung loses its shield (desk card pvp-war1).
    if (gaveAny(taken[update.baseid])) row.protected = 0;
    row.monsters = update.m;
    postgres.em.persist(row);
  }
  if (Object.keys(unpaid).length > 0) {
    logger.warn("Abandoned attack on {basesaveid} flung monsters its cells no longer hold", {
      event: "attack-finalise-unpaid",
      basesaveid,
      attackerid: attacker.userid,
      unpaid,
    });
  }

  if (outcome.attackerchampion) userSave.champion = outcome.attackerchampion;
  // Each champion that fought learns from it, once, under the final lock (issue #219).
  userSave.champion = championsAfterLessons(userSave.champion, outcome.lessons, input.log) ?? userSave.champion;
  if (outcome.attackersiege) userSave.siege = outcome.attackersiege;

  // Priced against the pool the attack began with, as `recordBombSpend` prices a save's.
  const bombs = bombSpendOf(checkpoint.flinglog, {
    resources: session.attackerResources ?? userSave.resources,
    catapultLevel: catapultLevelOf(userSave),
  });
  // Bombs, then loot up to the attacker's storage cap, as `baseSave.ts` lands them (issue #166).
  if (bombs.charges.length > 0) userSave.resources = chargeBombSpend(bombs.spend, userSave.resources);
  // Tribe Plunder and the wild-tribe Goo bonus, as `baseSave.ts` lands them.
  const fromTribe = defender.type === BaseType.TRIBE;
  const plunder = plunderPercent(fromTribe, now);
  const alliancePercent = await attackLootPercent(postgres.em, attacker.userid, defender.saveuserid);
  const gain = withPlunderBonus(
    withCampLootBonus(
      withTribeGooBonus(mapByPercent(loot.credit, alliancePercent), fromTribe, now),
      isMR2Camp(defender.type, userSave.mapversion)
    ),
    plunder
  );
  const banked = bankAttackLoot(userSave, gain, loot.krallenBuff);
  // Its points, as the save lands them (patch 7.7.2, `lootPoints.ts`).
  awardLootPoints(userSave, gain);
  postgres.em.persist(userSave);

  // The defender.
  const clockCompared =
    defender.type === BaseType.MAIN || defender.type === BaseType.OUTPOST
      ? watchLanding(defender, session.startedat, outcome.tick / TICKS_PER_SECOND)
      : undefined;
  const damageBefore = defender.damage ?? 0;
  const storedHealthData = defender.buildinghealthdata;
  buildingDataHandler(buildingDataWithout(defender.buildingdata, outcome.firedTraps), defender);
  // A bunker the battle brought down loses its garrison, and each the battle
  // fought with holds what it left it, as the save's own would (issues #130,
  // #195, `bunkerGarrison.ts`); the caged champion keeps what health it has.
  defender.buildingdata = garrisonsAfterBattle(defender.buildingdata, outcome);
  // An attack started with `YARD_CLOCK_ATTACKS` on: a player's yard keeps the time each hit job had left at the
  // attack's start, and the row stays as of the second it was settled at (`landOnClock.ts`), landed late or not.
  const landTimers = asof !== null
    ? () =>
        yardAfterAttack(
          {
            type: defender.type,
            buildingdata: defender.buildingdata,
            buildinghealthdata: storedHealthData,
            savetime: defender.savetime,
          },
          {
            asof,
            fought: outcome.tick / TICKS_PER_SECOND,
            health: outcome.buildinghealthdata,
            now,
          }
        )
    : null;
  // Healed up to the moment `savetime` moves to, as `baseSave.ts` does.
  healChampions(defender, Number(defender.savetime), landTimers?.().savetime ?? now);
  defender.champion = championsAfterDefence(defender.champion, outcome.defenderChampions) ?? defender.champion;
  defender.buildinghealthdata = outcome.buildinghealthdata;
  // Whole and cut down, as the attack's own save stores it (#72).
  defender.damage = storedDamage(outcome.damage) ?? defender.damage;
  if (outcome.destroyed !== undefined) defender.destroyed = outcome.destroyed;
  // A Housing that fell takes its share of the housed monsters, the overflow
  // is culled, and the report says so, as the save lands it (issue #160,
  // `housingLoss.ts`).
  const housingLoss = landHousingLoss(
    defender,
    { before: storedHealthData, after: outcome.buildinghealthdata },
    housingOwner,
    now
  );
  (defender as unknown as { attackreport: unknown }).attackreport = reportWithHousingLoss(
    outcome.attackreport,
    housingLoss
  );

  // A main yard's or a camp's producers pay for what they were robbed of, its bank for the rest.
  postgres.em.persist(landDefenderLoss(defender, outpostOwnerSave, loot.defenderDelta, outcome.harvesterLoss));

  const isProtectable = defender.type === BaseType.MAIN || defender.type === BaseType.OUTPOST;
  // A destroyed player outpost gives the attacker their one chance at it even
  // when the server finishes the attack (issue #182, `takeoverGrant.ts`).
  const grant =
    isProtectable && !isMR3Structure(defender.wmid) ? await protectAfterAttack(defender, attacker.userid, damageBefore) : null;
  // Its owner is told of an attack on an outpost however it ended (outposts WP8, #187).
  if (!isMR3Structure(defender.wmid)) {
    await noticeOutpostAttack(postgres.em, {
      outpost: defender,
      attacker,
      defenderDelta: loot.defenderDelta,
      housedLost: lostCount(housingLoss),
      now,
    });
  }

  // As they stood before the timers below, for the defence replay after the commit.
  const landedReport = (defender as unknown as { attackreport: unknown }).attackreport;
  const landedDamage = defender.damage ?? 0;

  defender.attackid = 0;
  const flingerBefore = defender.flinger;
  let savetime = now;
  if (defender.buildingdata) {
    // What today's code makes of it, which the silent comparison still wants when the clock lands the attack.
    const { buildingdata, buildinghealthdata } = defender;
    const advanced = () => advanceBuildingTimers(buildingdata, storedHealthData, now - defender.savetime);
    if (landTimers) {
      clockCompared?.(() => ({ buildingdata: advanced(), buildinghealthdata }), now);
      const landed = landTimers();
      defender.buildingdata = landed.buildingdata;
      defender.buildinghealthdata = landed.buildinghealthdata;
      savetime = landed.savetime;
    } else {
      defender.buildingdata = advanced();
      clockCompared?.(defender, now);
    }
    // An upgrade the catch-up just finished counts for the cached levels too.
    syncAttackedYardLevels(defender);
  }
  defender.id = defender.savetime;
  defender.savetime = savetime;
  postgres.em.persist(defender);
  await postgres.em.flush();
  // The loot on both sides and `attackid = 0` together.
  await commitAttackLanding();
  await invalidateSightAfterLanding(defender, flingerBefore);

  // What a late final save of this attack is answered with (`baseSave.ts`):
  // a phone that slept through the fight wakes and sends its save after this
  // landed it. Before the session ends, so that save finds it. A Repeat
  // attack has no save to answer.
  if (!options.repeat) await recordYardLanded(attacker.userid, basesaveid, checkpoint.attackid, banked.credited, defender, grant, userSave);

  // The dashboard's monster counts, from this replay, after the commit and
  // not waited on: a write that fails is logged, the attack stays landed.
  const facts = rowFacts(defender, userSave.mapversion);
  if (facts) {
    void recordMonsterUsage({
      ...facts,
      repeat: options.repeat ?? false,
      session,
      battle: outcome,
      damageBefore,
      damageAfter: landedDamage,
      now,
    });
  }

  // Event loot (the monthly Krallen Hunt), before the cap, once: still under
  // the final lock, and after the commit, so a counter that fails to write
  // (logged and lost) cannot take the landing down with it.
  await countAttackLoot(postgres.em, attacker.userid, userSave, loot.credit, now);

  // Quests, as the hand-landed save counts them (`controllers/base/save/baseSave.ts`),
  // the monsters that hatched on the attacker's yards during the attack included.
  await recordQuestEvents(
    postgres.em,
    userSave.basesaveid,
    addQuestEvents(hatched, attackQuestEvents({
      defender,
      damageBefore,
      damageAfter: landedDamage,
      before: storedHealthData,
      after: outcome.buildinghealthdata,
      log: input.log,
      loot: loot.credit,
      playerYard: await isPlayerYard(postgres.em, defender, attacker.userid),
    })),
    now
  );
  if (defender.type !== BaseType.TRIBE && defender.saveuserid && defender.saveuserid !== attacker.userid) {
    await recordUserQuestEvents(postgres.em, defender.saveuserid, defenceQuestEvents(landedDamage), now);
    // Fortress's "Outposts attacked but not taken" goal (design v5 §16).
    if (defender.type === BaseType.OUTPOST) {
      await noteOutpostDefended(
        postgres.em,
        { userid: defender.saveuserid, outpost: Number(defender.basesaveid) },
        attacker.userid,
        landedDamage,
        now
      );
    }
  }

  await endAttackSession(basesaveid);
  await discardCheckpoint(basesaveid);

  // The defence replay is written on a connection of its own, so only once
  // the landing has committed: a landing rolled back leaves none behind.
  // Landed, a notice that fails costs the attack nothing.
  if (!isMR3Structure(defender.wmid)) {
    try {
      // A Map Room 2 main yard's defence replay, the whole battle as it
      // landed, to the tick it ended at (patch 10.2), recorded before the
      // notice so the notice can open it (#359).
      const replayId = await recordDefenceReplay(postgres.em, {
        yard: defender,
        attacker,
        session,
        // The battle as fought: without any drop it refused (patch 11.4).
        input: { ...input, log: withoutRefusedDrops(input.log, outcome.refusedDrops), tick: outcome.tick },
        report: landedReport,
        damageBefore,
        damageAfter: landedDamage,
        defenderDelta: loot.defenderDelta,
        housedLost: lostCount(housingLoss),
        now,
      });
      // And a Map Room 1 or 2 main yard's, the same (#361); an attacked Map
      // Room 1 bot books its repair and maybe a revenge (bot neighbours, #241).
      await afterYardDefended(postgres.em, {
        yard: defender,
        attacker,
        defenderDelta: loot.defenderDelta,
        housedLost: lostCount(housingLoss),
        now,
        replayId,
      });
    } catch (err) {
      logger.error(`The defence notice for yard ${defender.baseid} failed: ${err}`);
    }
  }
  await discardDefenceReplayLoad(basesaveid);

  // An attack played by hand on a Map Room 2 camp is the attacker's plan for
  // its tribe and level from now on (issue #221), only from a camp untouched
  // before the attack (patch 8.2); an auto-attack never is.
  if (options.recordPlan ?? true) {
    // To the tick the battle ended at, as a hand-played save's own tick.
    await recordAttackPlan(attacker.userid, defender, input.log, outcome.tick, storedHealthData);
  }

  // A Map Room 2 Kozu Town Hall the battle brought down, and each biggest
  // Putty bomb fired, count towards the attacker's achievements, hand-played
  // or auto-attack alike (issue #204, #299).
  await recordAttackAchievements(postgres.em, {
    attackerBasesaveid: userSave.basesaveid,
    defender,
    before: storedHealthData,
    after: outcome.buildinghealthdata,
    bombs: bombs.charges,
    damage: outcome.damage,
    damageBefore,
    damageAfter: landedDamage,
  });

  logger.info("Finalised {username}'s abandoned attack on base {baseid} at tick {tick}", {
    event: "attack-finalised",
    trigger,
    username: attacker.username,
    attackerid: attacker.userid,
    baseid: defender.baseid,
    basesaveid,
    tick: outcome.tick,
    damage: outcome.damage,
    loot: loot.credit,
    lootBasis: loot.basis,
    flung: outcome.flung,
    bunkerLosses: outcome.bunkerLosses,
    housingLosses: housingLoss?.lost ?? {},
    bombs: bombs.charges.map(({ id }) => id),
  });

  return {
    status: "finalised",
    landed: {
      outcome,
      damageBefore,
      damageAfter: defender.damage ?? 0,
      credit: loot.credit,
      credited: banked.credited,
      overflow: banked.overflow,
      bombs: bombs.charges.map(({ id }) => id),
      fought: input.log,
      // Where the battle stopped (bug #77), which a Repeat's Watch plays to.
      tick: outcome.tick,
    },
  };
};

/**
 * Keeps what a late final save of a landed attack is answered with
 * (`landedResult.ts`); a destroyed player outpost's takeover offer with it.
 * Never throws: the attack has landed whatever happens here.
 */
const recordYardLanded = async (
  attackerid: number,
  basesaveid: number,
  attackid: number,
  lootcredited: ResourceAmounts,
  defender: Save,
  grant: Awaited<ReturnType<typeof protectAfterAttack>>,
  userSave: Save
): Promise<void> => {
  let offer: TakeoverOffer | null = null;
  try {
    if (grant) offer = await takeoverOffer(grant, userSave, defender);
  } catch (err) {
    logger.error(`The takeover offer of the landed attack on ${basesaveid} failed: ${err}`);
  }
  const answer: YardLandedAnswer = {
    lootcredited,
    ...(defender.destroyed !== undefined && defender.destroyed !== null && { destroyed: Number(defender.destroyed) }),
    ...(offer && { takeovergrant: offer }),
  };
  await recordLandedResult("yard", attackerid, basesaveid, attackid, answer);
};

/**
 * Finishes one defender row's abandoned attack, if it has a checkpoint.
 *
 * Runs in an ORM context of its own, so it can be called from inside a
 * request without sharing — or flushing — that request's entities. A caller
 * inside a request must call it before it loads any row this may write: the
 * attacker's own save, above all.
 *
 * @param basesaveid - The defender row.
 * @param trigger - What asked, for the log line.
 */
export const finaliseAbandonedAttack = async (basesaveid: number, trigger: string): Promise<FinaliseOutcome> =>
  (await landCheckpointedAttack(basesaveid, trigger)).status;

/**
 * Lands one defender row's checkpointed attack now, as the finaliser does,
 * and says what it wrote: the finaliser's own path, which an auto-attack
 * lands through too (issue #221), with its checkpoint written by the server.
 *
 * @param basesaveid - The defender row.
 * @param trigger - What asked, for the log line.
 * @param options - How to land it ({@link LandOptions}).
 */
export const landCheckpointedAttack = (
  basesaveid: number,
  trigger: string,
  options: LandOptions = {}
): Promise<Finalised> =>
  RequestContext.create(postgres.orm.em, async () => {
    if (!(await acquireFinalLock(basesaveid))) return { status: "busy" as const };
    try {
      return await finaliseLocked(basesaveid, trigger, options);
    } catch (err) {
      // A landing that failed part-way leaves nothing behind, and its
      // checkpoint for the next pass (`beginAttackLanding`).
      await rollbackAttackLanding();
      throw err;
    } finally {
      await releaseFinalLock(basesaveid);
    }
  });

/**
 * Finishes every abandoned attack `choose` picks, one at a time, logging and
 * carrying on past a failure so one bad checkpoint cannot block a load.
 *
 * @param mayWait - Whether a landing that just ran past its deadline may be
 *   left for later ({@link landingBackedOff}): true for a yard load and the
 *   sweep; false before an attack starts, which must spend the last
 *   attack's monsters before it counts what the player has, so it tries
 *   once more as it always did.
 */
const finaliseWhere = async (
  choose: (checkpoint: AttackCheckpoint) => boolean,
  trigger: string,
  mayWait: boolean
): Promise<number> => {
  let finalised = 0;
  const now = getCurrentDateTime();
  for (const { basesaveid, checkpoint } of await listCheckpoints()) {
    if (!choose(checkpoint)) continue;
    // A landing that just ran past its deadline waits its turn (patch 9.5).
    if (mayWait && (await landingBackedOff(basesaveid, checkpoint.attackid, now))) continue;
    try {
      if ((await finaliseAbandonedAttack(basesaveid, trigger)) === "finalised") finalised++;
    } catch (err) {
      logger.error(`Finalising the abandoned attack on ${basesaveid} failed: ${err}`);
    }
  }
  return finalised;
};

/**
 * Before a player's yard load or attack: every attack they left without a
 * save, and — once its window has closed — every attack left on their own yard.
 *
 * @param userid - The player loading.
 * @param trigger - What asked, for the log line.
 * @param startingAttack - An attack is about to start (an attack load, a
 *   Repeat): a landing that just ran past its deadline is tried again now
 *   rather than left to wait (`finaliseWhere`). False for a yard load.
 */
export const finaliseAttacksFor = (userid: number, trigger: string, startingAttack = true): Promise<number> => {
  const now = getCurrentDateTime();
  return finaliseWhere(
    (checkpoint) =>
      checkpoint.attackerid === userid ||
      (checkpoint.defenderid === userid && checkpointExpired(checkpoint, now)),
    trigger,
    !startingAttack
  );
};

/**
 * Before a new attack on a row: its previous attack, if that one's window has
 * closed without a save. Without this, the new attack's `attackid` would
 * leave the old checkpoint nothing to be written against.
 *
 * @param baseid - The row about to be attacked.
 */
export const finaliseExpiredOnBase = async (baseid: string): Promise<void> => {
  const now = getCurrentDateTime();
  const row = await RequestContext.create(postgres.orm.em, () =>
    postgres.em.findOne(Save, { baseid }, { fields: ["basesaveid"] })
  );
  if (!row?.basesaveid) return;
  const checkpoint = await readCheckpoint(row.basesaveid);
  if (checkpoint && checkpointExpired(checkpoint, now)) {
    await finaliseAbandonedAttack(row.basesaveid, "superseded");
  }
};

/**
 * Before a player's yard load or attack: their own open attack that has
 * nothing to land, released. An attack left with nothing dropped sends no
 * save (`web/src/game/attack/plugins/end.ts`, #79) and leaves no checkpoint,
 * so nothing above finishes it, and its target stayed "Under attack now" for
 * the whole of `isAttackActive`'s window, to the attacker as well as to
 * everyone else. With nothing fought there is nothing to write: the
 * target's `attackid` goes back to 0 (unless a newer attack holds it) and
 * the session ends. An attack with a checkpoint is left to the finaliser.
 *
 * @param userid - The player loading.
 * @returns Whether an attack was released.
 */
export const releaseUnfoughtAttackOf = async (userid: number): Promise<boolean> => {
  const basesaveid = Number(await redis.get(attackerSessionKey(userid)));
  if (!Number.isSafeInteger(basesaveid) || basesaveid <= 0) return false;

  return RequestContext.create(postgres.orm.em, async () => {
    // The lock a save or the finaliser holds: whichever has the row first wins.
    if (!(await acquireFinalLock(basesaveid))) return false;
    try {
      const session = await readAttackSession(basesaveid);
      if (!session || session.attackerid !== userid) {
        await redis.del(attackerSessionKey(userid));
        return false;
      }
      if (await readCheckpoint(basesaveid)) return false;

      const defender = await postgres.em.findOne(Save, { basesaveid });
      if (defender && defender.attackid === session.attackid) {
        defender.attackid = 0;
        await postgres.em.flush();
      }
      await endAttackSession(basesaveid);
      await redis.del(attackerSessionKey(userid));
      logger.info("Released an attack left with nothing fought", {
        event: "attack-released-unfought",
        basesaveid,
        attackerid: userid,
        attackid: session.attackid,
      });
      return true;
    } finally {
      await releaseFinalLock(basesaveid);
    }
  });
};

/**
 * What `/base/load` runs first (`baseLoad.ts`), before it reads a single row:
 * after waiting out any of the player's own attacks still landing
 * (`awaitOwnLanding.ts`), on the player's own yard load and before their next attack, every attack
 * they left without a save, and their open attack with nothing fought
 * released; before an attack, the target's previous attack if it expired
 * unsaved. Never throws — a failure here must not cost the player
 * their yard; the sweep tries again.
 *
 * @param userid - The player loading.
 * @param mode - The load's `type`.
 * @param baseid - The base being loaded.
 * @param attacking - Whether the load starts an attack.
 */
export const finaliseBeforeLoad = async (
  userid: number,
  mode: string,
  baseid: string,
  attacking: boolean
): Promise<void> => {
  try {
    // A save of this player's attack still landing (one sent as they left by
    // a reload or Back, say) lands first, so the yard never shows it undone.
    await awaitOwnLanding(userid);
    await finaliseAttacksFor(userid, mode, attacking);
    // So is one on a Map Room 1 tribe, a Descent yard or a Moloch tribe
    // (`finaliseRowlessAttack.ts`), which have no row of their own.
    await finaliseRowlessAttacksOf(userid, mode, attacking);
    await releaseUnfoughtAttackOf(userid);
    if (attacking) await finaliseExpiredOnBase(baseid);
  } catch (err) {
    logger.error(`Finalising abandoned attacks before a ${mode} load failed: ${err}`);
  }
};

/** Every attack whose window has closed without a save. */
export const finaliseExpiredAttacks = (): Promise<number> => {
  const now = getCurrentDateTime();
  return finaliseWhere((checkpoint) => checkpointExpired(checkpoint, now), "expired", true);
};

/**
 * Starts the minute sweep. Returns the stop function.
 */
export const startAttackFinaliser = (): (() => void) => {
  let running = false;
  const timer = setInterval(async () => {
    if (running) return;
    running = true;
    try {
      await finaliseExpiredAttacks();
      await finaliseExpiredRowlessAttacks();
    } catch (err) {
      logger.error(`Abandoned attack sweep failed: ${err}`);
    } finally {
      running = false;
    }
  }, FINALISE_SWEEP_MS);
  return () => clearInterval(timer);
};
