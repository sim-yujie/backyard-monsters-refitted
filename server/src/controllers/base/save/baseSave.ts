import type { Context } from "koa";
import type { KoaController } from "../../../utils/KoaController.js";
import { Save } from "../../../database/models/save.model.js";
import { User } from "../../../database/models/user.model.js";
import { postgres, redis } from "../../../server.js";
import { buildSaveData, mapSaveData } from "../../../services/base/mapSaveData.js";
import { getCurrentDateTime } from "../../../utils/getCurrentDateTime.js";
import { logger } from "../../../utils/logger.js";
import { Status } from "../../../enums/StatusCodes.js";
import { SaveKeys } from "../../../enums/SaveKeys.js";
import { BaseSaveSchema } from "../../../schemas/BaseSaveSchema.js";
import { resourcesHandler } from "./handlers/resourceHandler.js";
import { purchaseHandler } from "./handlers/purchaseHandler.js";
import { creditsAsDelta } from "../../../services/base/creditsDelta.js";
import { academyHandler } from "./handlers/academyHandler.js";
import { BaseType } from "../../../enums/Base.js";
import {
  attackNotBoundErr,
  attackResultPendingErr,
  permissionErr,
} from "../../../errors/errors.js";
import { refuseMissingBase } from "../../../services/base/missingBase.js";
import { combatConfig } from "../../../config/CombatConfig.js";
import { chargeBombSpend } from "../../../services/base/combat/bombSpend.js";
import { recordBombSpend } from "../../../services/base/combat/recordBombSpend.js";
import { requireFlingsInRoom } from "../../../services/base/combat/recordFlingRoom.js";
import { monsterUpdateHandler, monsterUpdateMode } from "./handlers/monsterUpdateHandler.js";
import { validateSave } from "../../../scripts/anticheat/anticheat.js";
import { getHousingOwner, getOutpostOwnerSave } from "../../../services/base/getOutpostOwnerSave.js";
import { advanceBuildingTimers } from "../../../services/base/advanceBuildingTimers.js";
import { watchLanding } from "../../../services/yard/clockWatch.js";
import { asTheAttackFoundIt } from "../../../services/base/attackHold.js";
import { settledFor, yardAfterAttack } from "../../../services/yard/landOnClock.js";
import { invalidateSightAfterLanding } from "../../../services/maproom/sight/sightService.js";
import { syncAttackedYardLevels } from "../../../services/yard/derivedLevels.js";
import { championHandler } from "./handlers/championHandler.js";
import { buildingDataHandler } from "./handlers/buildingDataHandler.js";
import { protectServerProps } from "../../../services/raids/trojanHorse.js";
import { takeoverCellMR3, type TakeoverData } from "../../../services/maproom/v3/takeoverCellMR3.js";
import { protectAfterAttack } from "../../../services/maproom/v2/damageProtection.js";
import { noticeOutpostAttack } from "../../../services/maproom/v2/outpostNotices.js";
import { afterYardDefended } from "../../../services/base/afterYardDefended.js";
import { takeoverOffer, type TakeoverOffer } from "../../../services/maproom/v2/takeoverOffer.js";
import { isMR3Structure } from "../../../services/maproom/v3/utils/isMR3Structure.js";
import { WorldMapCell } from "../../../database/models/worldmapcell.model.js";
import { MapRoomVersion } from "../../../enums/MapRoom.js";
import { MR1_TRIBE_IDS } from "../../../game-data/tribes/v1/index.js";
import { isEventYardId } from "../../../game-data/tribes/events/index.js";
import { landEventYardAttack } from "../../../services/events/yards/eventYardLanding.js";
import { landWastelandAttack } from "../../../services/wasteland/wastelandLanding.js";
import { isWastelandBaseid } from "../../../game-data/events/wastelandMap.js";
import { scaledMR1Tribes } from "../../../services/maproom/v1/scaledMR1Tribes.js";
import { withTribeGooBonus } from "../../../services/base/tribeGooBonus.js";
import { isMR2Camp, withCampLootBonus } from "../../../services/base/campLootBonus.js";
import { isDescentBaseid } from "../../../services/inferno/descent.js";
import { landDescentAttack } from "../../../services/inferno/descentLanding.js";
import { landInfernoPlayerAttack } from "../../../services/inferno/infernoPlayerLanding.js";
import { landInfernoTribeAttack } from "../../../services/inferno/infernoTribeLanding.js";
import { isInfernoTribeBaseid } from "../../../services/inferno/infernoTribes.js";
import { isPitBaseid } from "../../../services/inferno/pit.js";
import { landPitAttack } from "../../../services/inferno/pitLanding.js";
import { economyConfig } from "../../../config/EconomyConfig.js";
import {
  auditEconomySave,
  type EconomyAuditKind,
} from "../../../services/base/economy/auditEconomySave.js";
import {
  applyDerivedFields,
  recordEconomyVerdict,
} from "../../../services/base/economy/recordVerdict.js";
import { checkAttackBinding, type AttackSession } from "../../../services/base/attackSession.js";
import {
  endAttackSession,
  readAttackSession,
} from "../../../services/base/attackSessionStore.js";
import {
  acquireFinalLock,
  discardCheckpoint,
  releaseFinalLock,
} from "../../../services/base/attackCheckpointStore.js";
import { beginAttackLanding, commitAttackLanding, rollbackAttackLanding } from "../../../services/base/attackLanding.js";
import { ownerSaveConfig } from "../../../config/OwnerSaveConfig.js";
import { requireOwnerSaveAllowed } from "../../../services/base/ownerSave.js";
import { cappedLootMessage, reportFlag } from "../../../services/base/flagReports.js";
import { storedDamage } from "../../../services/base/storedDamage.js";
import {
  attackLootOf,
  bankAttackLoot,
  wholeAmounts,
  type AttackLoot,
} from "../../../services/base/combat/attackLoot.js";
import { battleReplayInput, battleTick, foughtLoot } from "../../../services/base/combat/battle.js";
import { awardLootPoints } from "../../../services/base/combat/lootPoints.js";
import { buildingDataWithout, withoutRefusedDrops } from "../../../services/base/combat/abandonedAttack.js";
import { flingsLeftOut, recordBattleMismatches, replayBattleForSave } from "../../../services/base/combat/saveBattle.js";
import { keepDeferredSave } from "../../../services/base/deferredSave.js";
import { startedOnOldPage, startedOnOtherStats, stampOf } from "../../../services/base/combat/rulesStamp.js";
import { recordMonsterUsage, rowFacts } from "../../../services/stats/monsterUsage.js";
import { combatCellHeight } from "../../../services/base/combat/cellHeight.js";
import { championsAfterAttack, championsAfterBattle, siegeAfterAttack } from "../../../services/base/combat/attackerRow.js";
import { garrisonsAfterBattle } from "../../../services/base/combat/bunkerGarrison.js";
import {
  landHousingLoss,
  lostCount,
  reportWithHousingLoss,
  type HousingLoss,
} from "../../../services/base/combat/housingLoss.js";
import { heldToOwnersBank, landDefenderLoss } from "../../../services/base/combat/defenderLoss.js";
import { championsAfterDefence } from "../../../services/base/combat/defenderChampion.js";
import { healChampions } from "../../../services/yard/catchUpChampions.js";
import { championsAfterLessons } from "../../../services/base/combat/championBrain.js";
import { countAttackLoot } from "../../../services/events/lootEvents.js";
import { plunderPercent, withPlunderBonus } from "../../../services/events/weekendBoosts.js";
import { attackLootPercent, mapByPercent } from "../../../services/alliance/allianceBonuses.js";
import { RESOURCE_KEYS, TICKS_PER_SECOND, type ResourceAmounts } from "../../../game-rules/combat/index.js";
import { recordAttackPlan, type PlanRecord } from "../../../services/base/autoAttack/attackPlanStore.js";
import { campKeyOf } from "../../../services/base/autoAttack/attackPlan.js";
import { savedPlanFor } from "../../../services/base/autoAttack/planBook.js";
import { discardDefenceReplayLoad } from "../../../services/defences/defenceReplayLoad.js";
import { recordDefenceReplay } from "../../../services/defences/recordDefenceReplay.js";
import { recordAttackAchievements } from "../../../services/achievements/events.js";
import { attackQuestEvents, defenceQuestEvents } from "../../../services/quests/hooks.js";
import { recordQuestEvents, recordUserQuestEvents } from "../../../services/quests/record.js";
import { addQuestEvents, type QuestEvents } from "../../../services/quests/state.js";
import { INFERNO_SAVE_TYPES, refuseOldInferno } from "../../../services/inferno/infernoGate.js";
import { infernoConfig } from "../../../config/InfernoConfig.js";
import { isPlayerYard, noteOutpostDefended } from "../../../services/alliance/allianceProgress.js";
import { noteLiveSeen } from "../../../services/maproom/live/liveOnline.js";
import type { ClientSafeError } from "../../../middleware/clientSafeError.js";
import { isLateRowRefusal, recordLandedResult, SAVED_RESULT_TTL } from "../../../services/base/landedResult.js";
import { landedBattleField } from "../../../services/base/landedBattle.js";
import { lateYardAnswer } from "../../../services/base/lateYardSave.js";
import type { YardLandedAnswer } from "../../../services/base/finaliseAttack.js";

/**
 * Controller responsible for saving the user's base data.
 *
 * @param {Context} ctx - The Koa context object.
 * @returns {Promise<void>} A promise that resolves when the base save process is complete.
 * @throws Will throw an error if the save operation fails.
 */
export const baseSave: KoaController = async (ctx) => {
  const user: User = ctx.authUser;
  await postgres.em.populate(user, ["save"]);

  const userSave = user.save!;

  const body = ctx.request.body as Record<string, unknown>;
  const saveData = BaseSaveSchema.parse(body);

  const { basesaveid } = saveData;
  const baseSave =
    Number.isSafeInteger(basesaveid) && basesaveid > 0
      ? await postgres.em.findOne(Save, { basesaveid })
      : null;

  // A Map Room 1 tribe has no row of its own; its attack is bound to the
  // attacker and the tribe base instead (issue #161, `scaledMR1Tribes.ts`).
  if (!baseSave && MR1_TRIBE_IDS.has(saveData.baseid)) {
    const { save: tribeSave, credited, alreadySaved } = await scaledMR1Tribes(ctx, user, saveData);
    const filteredSave = await mapSaveData(tribeSave, user);

    ctx.status = Status.OK;
    // `alreadysaved`: a late save of an attack that had landed, answered with that landing.
    ctx.body = {
      error: 0,
      ...filteredSave,
      ...(credited && { lootcredited: credited }),
      ...(alreadySaved && { alreadysaved: 1, ...(await landedBattleField(user.userid, saveData.attackid)) }),
    };
    return;
  }

  // Nor does a Brukkarg event yard (beta 10, `services/events/yards/eventYardLanding.ts`).
  if (!baseSave && isEventYardId(saveData.baseid)) {
    const { save: yardSave, credited, landed, alreadySaved } = await landEventYardAttack(ctx, user, saveData);
    const filteredSave = await mapSaveData(yardSave, user, { attack: true });

    ctx.status = Status.OK;
    ctx.body = {
      error: 0,
      ...filteredSave,
      ...(credited && { lootcredited: credited }),
      ...(landed && { eventyard: landed }),
      ...(alreadySaved && { alreadysaved: 1, ...(await landedBattleField(user.userid, saveData.attackid)) }),
    };
    return;
  }

  // Nor does a Frozen Wasteland yard (Frostmaw, `services/wasteland/wastelandLanding.ts`).
  if (!baseSave && isWastelandBaseid(saveData.baseid)) {
    const { save: yardSave, credited, landed, alreadySaved } = await landWastelandAttack(ctx, user, saveData);
    const filteredSave = await mapSaveData(yardSave, user, { attack: true });

    ctx.status = Status.OK;
    ctx.body = {
      error: 0,
      ...filteredSave,
      frostmaw: true,
      ...(credited && { lootcredited: credited }),
      ...(landed && { wasteland: landed }),
      ...(alreadySaved && { alreadysaved: 1, ...(await landedBattleField(user.userid, saveData.attackid)) }),
    };
    return;
  }

  // A Descent yard has no row either: its attack is bound to the attacker
  // (`POST /bm/inferno/attack/start`, `services/inferno/descentLanding.ts`).
  if (!baseSave && isDescentBaseid(saveData.baseid)) {
    const { save: yardSave, descent, alreadySaved } = await landDescentAttack(ctx, user, saveData);
    const filteredSave = await mapSaveData(yardSave, user, { attack: true });

    ctx.status = Status.OK;
    ctx.body = { error: 0, ...filteredSave, ...(descent && { descent }), ...(alreadySaved && { alreadysaved: 1, ...(await landedBattleField(user.userid, saveData.attackid)) }) };
    return;
  }

  // Nor does a floor of the Cinder Pit (beta 12): bound as a tribe's
  // (`services/inferno/pitLanding.ts`), answered in the same `tribe` block.
  if (!baseSave && isPitBaseid(saveData.baseid)) {
    const { save: yardSave, tribe, alreadySaved } = await landPitAttack(ctx, user, saveData);
    const filteredSave = await mapSaveData(yardSave, user, { attack: true });

    ctx.status = Status.OK;
    ctx.body = { error: 0, ...filteredSave, ...(tribe && { tribe, pit: tribe.pit }), ...(alreadySaved && { alreadysaved: 1, ...(await landedBattleField(user.userid, saveData.attackid)) }) };
    return;
  }

  // Nor does a Moloch tribe of the Inferno map: its attack is bound to the
  // attacker too (`services/inferno/infernoTribeLanding.ts`).
  if (!baseSave && isInfernoTribeBaseid(saveData.baseid)) {
    const { save: yardSave, tribe, alreadySaved } = await landInfernoTribeAttack(ctx, user, saveData);
    const filteredSave = await mapSaveData(yardSave, user, { attack: true });

    ctx.status = Status.OK;
    ctx.body = { error: 0, ...filteredSave, ...(tribe && { tribe }), ...(alreadySaved && { alreadysaved: 1, ...(await landedBattleField(user.userid, saveData.attackid)) }) };
    return;
  }

  // A row that is gone: answered as an expected refusal, and logged (`missingBase.ts`).
  if (!baseSave) {
    return refuseMissingBase(ctx, user, {
      baseid: saveData.baseid,
      basesaveid,
      saveType: Number(saveData.attackid) ? "attack" : "own",
    });
  }

  // Another player's Inferno yard, attacked through the new Inferno: its
  // attack is bound to its row (`services/inferno/infernoPlayerLanding.ts`).
  // The owner's own saves of it stay on the old, closed route below.
  if (baseSave.type === BaseType.INFERNO && baseSave.saveuserid !== user.userid && infernoConfig.enabled) {
    const { save: yardSave, player, alreadySaved } = await landInfernoPlayerAttack(ctx, user, saveData, baseSave);
    // A late save's answer shows the yard as the owner's other visitors see it.
    const filteredSave = await mapSaveData(yardSave, user, alreadySaved ? {} : { attack: true });

    ctx.status = Status.OK;
    ctx.body = { error: 0, ...filteredSave, ...(player && { player }), ...(alreadySaved && { alreadysaved: 1, ...(await landedBattleField(user.userid, saveData.attackid)) }) };
    return;
  }

  const isOwner = baseSave.saveuserid === user.userid;
  const isOutpostOwner = isOwner && baseSave.type === BaseType.OUTPOST;
  const isAttack = !isOwner && baseSave.attackid !== 0;

  // Not the owner and not in an attack: unless this is the final save of an
  // attack that has landed already (a phone that slept through the fight, or
  // a copy of a save that landed), told it is saved (patch 10.2, `lateYardSave.ts`).
  if (!isOwner && baseSave.attackid === 0) {
    if (!saveData.over) throw permissionErr();
    return answerLate(ctx, user, saveData, baseSave.basesaveid, permissionErr());
  }

  // Any other save of an Inferno yard or a Moloch tribe row is the Flash
  // Inferno's: the new one changes them through its own routes (WP 7.1).
  if (INFERNO_SAVE_TYPES.has(baseSave.type)) refuseOldInferno(ctx, user, `base/save on ${baseSave.type}`);

  // Owner saves of a main yard (issue #101) or an outpost (outposts plan WP0b)
  // are retired: yards change through the server's action routes now, and this
  // path would let a request overwrite one wholesale. Refused before anything
  // else runs; attack saves pass. `OWNER_SAVE_MODE=allow` turns it back on.
  await requireOwnerSaveAllowed(ctx, user, baseSave, ownerSaveConfig.mode);

  // An attack's result lands once (issue #138). The save that ends it, a copy
  // of that save the web client sends again as the page closes, and the server
  // finishing the attack from its last checkpoint (`finaliseAttack.ts`) all
  // take this lock, and whichever holds it ends the attack session before
  // letting go — so the next one is refused by the binding check below, or
  // told it is saved when it is the same attack (`lateYardSave.ts`).
  const finalises = isAttack && Boolean(saveData.over);

  // Another copy of this save, or the finaliser, is landing it right now: that
  // copy is told the result is on its way (`replayTimeout`), never refused.
  if (finalises && !(await acquireFinalLock(baseSave.basesaveid))) throw attackResultPendingErr();

  let refused: ClientSafeError;
  try {
    await saveBase(ctx, { user, userSave, body, saveData, baseSave, isOutpostOwner, isAttack });
    return;
  } catch (err) {
    // A landing that failed part-way leaves nothing of itself behind: the
    // attack stays open for this save sent again, or for the finaliser
    // (`beginAttackLanding`).
    if (finalises) await rollbackAttackLanding();
    if (!finalises || !isLateRowRefusal(err)) throw err;
    refused = err;
  } finally {
    if (finalises) await releaseFinalLock(baseSave.basesaveid);
  }
  // Outside the lock: landing it now takes the lock itself.
  return answerLate(ctx, user, saveData, baseSave.basesaveid, refused);
};

/** A late final save of an attack on a row, answered as saved or refused as before (`lateYardSave.ts`). */
const answerLate = async (
  ctx: Context,
  user: User,
  saveData: ReturnType<typeof BaseSaveSchema.parse>,
  basesaveid: number,
  refused: ClientSafeError
): Promise<void> => {
  ctx.body = await lateYardAnswer(user, saveData, basesaveid, refused);
  ctx.status = Status.OK;
};

interface SaveInput {
  user: User;
  userSave: Save;
  body: Record<string, unknown>;
  saveData: ReturnType<typeof BaseSaveSchema.parse>;
  baseSave: Save;
  isOutpostOwner: boolean;
  isAttack: boolean;
}

/**
 * The save itself, once `baseSave` has decided who is saving what and, for a
 * save that ends an attack, holds the lock that makes it land once.
 */
const saveBase = async (
  ctx: Context,
  { user, userSave, body, saveData, baseSave, isOutpostOwner, isAttack }: SaveInput
): Promise<void> => {
  let now = getCurrentDateTime();

  // The attack must be this caller's (issue #25). A non-zero `attackid` on the
  // row is not on its own permission to write to it: the save has to come from
  // the account the server recorded when the attack started, inside the same
  // window `isAttackActive` uses (`attackWindow.ts`). Checked before `validateSave` and
  // before the economy audit so a refusal touches nothing at all.
  const session = isAttack
    ? await requireAttackBinding(ctx, user, baseSave, saveData.attackid, now)
    : null;

  // The private anticheat (`scripts/anticheat`, not in this repository) is
  // not shown a save of an attack started under other battle rules or other
  // monster numbers: only a page left open across a release sends one (an
  // attack in flight while the server restarted), and a stale page must never
  // be banned (beta 10, owner's pick B+). The replay and the audits below
  // still judge it, as any save.
  if (session && (startedOnOldPage(session.rules) || startedOnOtherStats(session.stats))) {
    logger.info("Save of an attack started on an older page: the anticheat skips it", {
      event: "save-old-page",
      userid: user.userid,
      attackid: session.attackid,
      sessionRules: session.rules ?? null,
      sessionStats: session.stats ?? null,
    });
  } else {
    await validateSave(user, baseSave, body);
  }

  // What the attack's resource bombs cost the attacker (issue #90), worked out
  // from the fling log and the bomb table before any key is applied, so a
  // refusal in `reject` mode leaves every row untouched. Charged further down,
  // before the loot is banked, on the save that ends the attack only, and
  // priced against the pool the attack began with (issue #23, C3).
  const bombs =
    isAttack && saveData.over
      ? recordBombSpend(
          ctx,
          user,
          userSave,
          baseSave,
          saveData.flinglog,
          combatConfig.mode,
          session?.attackerResources
        )
      : null;

  // Every fling within the Flinger's room, the champion's first (owner, 12 Nov
  // 2026): an over-full one is an edited game, refused in `reject` mode
  // before any key is applied (`recordFlingRoom.ts`).
  if (isAttack && saveData.over) {
    await requireFlingsInRoom(
      ctx,
      user,
      baseSave,
      saveData.flinglog,
      session,
      combatConfig.mode,
      "save"
    );
  }

  const outpostOwnerSave = await getOutpostOwnerSave(baseSave, user);

  // Map Room 3 is the attacker's own save's say, never the attack load's
  // `mapversion`, which the client picks (issues #163, #164).
  const mapRoom3 = userSave.mapversion === MapRoomVersion.V3;

  // The loot on both sides (issue #163), worked out from the rows as they
  // stand before any key of this save is applied — the attacker's champions
  // above all. Only the save that ends the attack lands any: every save of an
  // attack repeats the whole log, and that one holds the final lock.
  const lootArgs =
    isAttack && saveData.over
      ? {
          flinglog: saveData.flinglog,
          session,
          defender: {
            type: baseSave.type,
            buildingdata: baseSave.buildingdata,
            buildinghealthdata: baseSave.buildinghealthdata,
            resources: (outpostOwnerSave ?? baseSave).resources,
            height: await combatCellHeight(baseSave),
          },
          attacker: userSave,
        }
      : null;

  // The battle is the server's (issue #23, C3): the save that ends a Map Room 1
  // or 2 attack (its session carries a roster) replays the fightable log to the
  // client's battle clock, and everything the battle did to the defender is
  // written from that replay, never from the save. It runs in a worker, so the
  // event loop stays free (C5); past its deadline the attack is left to the
  // finaliser before anything here is written. A Map Room 3 attack has no
  // replay and keeps the client's figures, as before.
  const clientBattle = isAttack && !session?.entryHoused && mapRoom3;
  const battleInput =
    lootArgs && session?.entryHoused
      ? battleReplayInput({
          ...lootArgs,
          tick: battleTick(saveData.tick),
          // Only the report reads it: "Left the attack" when the client says so.
          left: saveData.left,
        })
      : null;
  const battle = battleInput
    ? await replayBattleForSave(ctx, user, baseSave, battleInput, "the finaliser will land it", (arrivedAt) =>
      keepDeferredSave({ kind: "row", row: baseSave }, session!, saveData, arrivedAt)
    )
    : null;
  // Where the save disagrees with it: logged, or refused under
  // `COMBAT_SAVE_VALIDATION=reject` before anything is written (C7).
  // Whether the replay check already gave this save its Flagged entry: the
  // loot check below then writes none, so one save is one entry (count once).
  let replayFlagged = false;
  if (battle) {
    await recordBattleMismatches(
      ctx,
      user,
      baseSave,
      {
        damage: body.damage,
        destroyed: saveData.destroyed,
        buildinghealthdata: saveData.buildinghealthdata,
        buildingdata: saveData.buildingdata,
        attackloot: saveData.attackloot,
        attackerchampion: saveData.attackerchampion,
        attackersiege: saveData.attackersiege,
        champion: saveData.champion,
      },
      battle,
      baseSave.buildingdata,
      combatConfig.mode,
      {
        oldPage: startedOnOldPage(session?.rules),
        pageRules: stampOf(body),
        ...(battleInput && { leftOut: flingsLeftOut(saveData.flinglog, battleInput.log) }),
        onFlagged: () => {
          replayFlagged = true;
        },
      }
    );
  }

  let loot = lootArgs
    ? attackLootOf({
        ...lootArgs,
        sent: saveData.attackloot,
        reported: saveData.resources,
        mapRoom3,
        fought: battle ? foughtLoot(battle) : null,
      })
    : null;

  if (loot) await logCappedLoot(ctx, user, baseSave, saveData.attackloot, loot, replayFlagged);

  // The economy audit (docs/design/economy-save-validation.md §3.3). It runs
  // before any key is applied, so a refusal in `reject` mode leaves the stored
  // row untouched. Attacks, Map Room 1 tribes and anything that is not a main
  // or outpost yard are not audited (§2.1), and `off` skips it entirely.
  const auditKind = economyAuditKind(isAttack, isOutpostOwner, baseSave.type);

  const verdict =
    economyConfig.mode === "off" || auditKind === "none"
      ? null
      : auditEconomySave({
          kind: auditKind,
          stored: baseSave,
          // An outpost session's delta lands on the player's main pool.
          pool: isOutpostOwner ? userSave : baseSave,
          submitted: {
            ...saveData,
            points: body.points,
            basevalue: body.basevalue,
            researchdata: body.researchdata,
          },
          now,
          config: economyConfig,
        });

  if (verdict) await recordEconomyVerdict(ctx, user, baseSave, verdict, economyConfig.mode);

  // The save that ends an attack writes from here on in one transaction, on
  // its rows locked and read afresh, and commits it only once the attack is
  // closed (`beginAttackLanding`).
  const lands = isAttack && Boolean(saveData.over);
  // Read first, in a fork and so on a connection of its own, which a landing
  // holding one already must not wait on. Only a replayed battle reads it.
  const housingOwner = battle ? await getHousingOwner(baseSave) : null;
  if (lands) {
    await beginAttackLanding(
      userSave,
      baseSave,
      outpostOwnerSave,
      session?.entryHoused ? Object.keys(session.entryHoused) : (saveData.monsterupdate ?? []).map(({ baseid }: { baseid: string | number }) => String(baseid))
    );
    // Under the lock, the row must still be this attack's: one another landing
    // has closed since lands nothing of this one.
    if (Number(baseSave.attackid) !== session!.attackid) throw attackNotBoundErr("superseded");
    // And still the yard the battle was fought on (`attackHold.ts`).
    const asof = settledFor(baseSave);
    if (asof !== null && !asTheAttackFoundIt(baseSave, asof)) throw attackNotBoundErr("superseded");
    // An outpost's loot, no more than its owner's bank holds now.
    if (loot) loot = heldToOwnersBank(baseSave, outpostOwnerSave, loot, session?.attackerlevel);
    // Read again under the locks: the replay takes seconds, and a source yard used meanwhile is already of a later
    // one than its start. Caught up to that, the seconds between would hatch twice.
    now = getCurrentDateTime();
  }

  const storedHealthData = baseSave.buildinghealthdata;
  const clockCompared =
    lands && battle && session && (baseSave.type === BaseType.MAIN || baseSave.type === BaseType.OUTPOST)
      ? watchLanding(baseSave, session.startedat, battle.tick / TICKS_PER_SECOND)
      : undefined;
  // The yard's damage before this attack, for its defence replay (#359).
  const damageBefore = baseSave.damage ?? 0;

  // For an attack started with `YARD_CLOCK_ATTACKS` on (`landOnClock.ts`), a player's yard keeps the
  // time each hit job had left at the attack's start: a save in mid-attack
  // leaves its timers and `savetime` alone, and the last one leaves the row as
  // of the attack's start or the battle's end, not now. A Map Room 3 attack, which the server
  // does not fight, lands as before.
  const asof = isAttack && session !== null && !mapRoom3 ? settledFor(baseSave) : null;
  const onClock = asof !== null;
  const landTimers =
    onClock && lands
      ? () =>
          yardAfterAttack(
            {
              type: baseSave.type,
              buildingdata: baseSave.buildingdata,
              buildinghealthdata: storedHealthData,
              savetime: baseSave.savetime,
            },
            {
              asof,
              fought: battle ? battle.tick / TICKS_PER_SECOND : now - session!.startedat,
              health: (battle ?? baseSave).buildinghealthdata ?? {},
              now,
            }
          )
      : null;
  // The moment `savetime` moves to below: where it stands already, for a save in mid-attack.
  const stamp = landTimers ? landTimers().savetime : onClock ? Number(baseSave.savetime) : now;

  // `savetime` moves on below, so the caged champions heal up to then
  // first, before the battle's health lands on them: the defence fought at
  // that healed health (`servedDefenderForces`), and healing skipped here
  // would be lost for good.
  healChampions(baseSave, Number(baseSave.savetime), stamp);

  // Standard save logic
  for (const key of isAttack ? Save.attackSaveKeys : Save.saveKeys) {
    const value = body[key] as string;

    // What the battle did to the defender is written from the replay below,
    // never from the save, unless there is no replay (Map Room 3).
    if (isAttack && !clientBattle && BATTLE_KEYS.has(key)) continue;

    switch (key) {
      case SaveKeys.RESOURCES:
        if (isOutpostOwner) {
          resourcesHandler(userSave, value, { skipCapacity: true });
        } else {
          resourcesHandler(baseSave, value);
        }
        break;

      case SaveKeys.POINTS:
        baseSave.points = value.toString();
        break;

      case SaveKeys.BASEVALUE:
        baseSave.basevalue = value.toString();
        break;

      case SaveKeys.IRESOURCES:
        resourcesHandler(baseSave, value, { key: SaveKeys.IRESOURCES });
        break;

      case SaveKeys.ACADEMY:
        academyHandler(ctx, baseSave);
        break;

      case SaveKeys.BUILDINGDATA:
        if (saveData.buildingdata == null) break;

        if (isAttack) {
          // Non-trap buildings are already taken from the DB, untouched
          // (`buildingDataHandler`), so the Trojan Horse cannot be touched
          // here either.
          buildingDataHandler(saveData.buildingdata, baseSave);
        } else {
          // The owner-save path is retired by default (`requireOwnerSaveAllowed`
          // above) and writes `buildingdata` wholesale when `allow` turns it
          // back on; the stored Trojan Horse survives that regardless (design
          // §7 "Save protection", issue #324).
          baseSave[SaveKeys.BUILDINGDATA] =
            baseSave.type === BaseType.MAIN
              ? protectServerProps(baseSave.buildingdata, saveData.buildingdata)
              : saveData.buildingdata;
        }
        break;

      case SaveKeys.CHAMPION:
        if (isAttack) {
          // The attacker's champion takes only its health from the save, only
          // downwards, and only on the save that ends the attack (#23, C1).
          if (saveData.over && saveData.attackerchampion) {
            userSave.champion = championsAfterAttack(
              userSave.champion,
              saveData.attackerchampion,
              saveData.flinglog
            );
          }
          // Where the server replayed the battle, a champion it flung comes
          // home at the replay's health, Vorg heals kept, as the finaliser
          // lands it; the client's figure is not read for it.
          if (battle && saveData.over) {
            userSave.champion = championsAfterBattle(userSave.champion, battle, session?.championHealth);
          }

          // A replayed battle writes the defender's champion from the replay
          // below (issue #195); only a Map Room 3 attack takes the save's.
          if (saveData.champion && clientBattle) {
            championHandler(saveData.champion, baseSave);
          }
        }
        // An owner save never writes the champion list: every change to it is
        // a server action (the cage, the chamber, an event's Krallen,
        // `services/events/krallenReward.ts`), so a hand-made list could only
        // add a champion, raise one or forge its brain (issue #219).
        break;

      // The stock less what the log used, on the save that ends the attack;
      // the client's copy is never written (#23, C1).
      case SaveKeys.ATTACKERSIEGE:
        if (isAttack && saveData.over) {
          userSave.siege = siegeAfterAttack(userSave.siege, saveData.flinglog);
        }
        break;

      // The outpost income rates and the time they are paid up to are the
      // server's (`services/maproom/v2/autobank.ts`, outposts WP4): a client
      // copy, the owner's or an attacker's, is never written.
      case SaveKeys.BUILDING_RESOURCES:
        break;

      // A whole number, cut down, as Flash sent it: the column is an integer
      // and Postgres would round 99.95 up to 100 (#72).
      case SaveKeys.DAMAGE: {
        const damage = storedDamage(value);
        if (damage !== null) baseSave.damage = damage;
        break;
      }

      default:
        if (value) {
          const save = baseSave as unknown as Record<string, unknown>;
          try {
            save[key] = JSON.parse(value);
          } catch (_) {
            save[key] = value;
          }
        }
    }

    if (isOutpostOwner) updateOutposts(userSave, baseSave, key);
  }

  if (!isAttack && saveData.purchase) {
    purchaseHandler(ctx, saveData.purchase, userSave);
    // Spent or gained as an addition to the row, so Shiny the server added
    // since this request read the save (a dashboard award) is kept.
    creditsAsDelta(userSave);
  }

  // The replay's battle, on the defender (issue #23, C3), as the finaliser
  // writes an abandoned one: the traps that fired, the health, the damage
  // (whole, cut down, #72) and `destroyed`. The takeover grant and damage
  // protection below read this damage, not the client's.
  if (battle) {
    buildingDataHandler(buildingDataWithout(baseSave.buildingdata, battle.firedTraps), baseSave);
    baseSave.buildinghealthdata = battle.buildinghealthdata;
    baseSave.damage = storedDamage(battle.damage) ?? baseSave.damage;
    if (battle.destroyed !== undefined) baseSave.destroyed = battle.destroyed;
    // The report too is the replay's, in the web client's words (C6).
    (baseSave as unknown as { attackreport: unknown }).attackreport = battle.attackreport;
    // The caged champion keeps what health the battle left it (issue #195).
    baseSave.champion = championsAfterDefence(baseSave.champion, battle.defenderChampions) ?? baseSave.champion;
  }

  // In `reject` mode the storage caps and the base value are the server's to
  // work out, so the client's copies are overwritten once the purchase has been
  // applied (§3.3). `log` mode derives nothing: the promise it makes is that
  // not one byte written changes (§6, item 8). Only a main-yard audit derives
  // anything of its own — an outpost verdict carries the main pool's caps.
  if (verdict && economyConfig.mode === "reject" && auditKind === "main") {
    applyDerivedFields(baseSave, verdict.derived);
  }

  let takeoverData: TakeoverData | null = null;
  /** The attacker's one chance at the outpost they just destroyed (issue #182). */
  let takeoverGrant: TakeoverOffer | null = null;
  /** What the attacker's pool took of the loot (issue #166), for the response. */
  let banked: ResourceAmounts | null = null;
  /** The defence replay and the yard owner's notice, written once the landing has committed. */
  let afterLanding: (() => Promise<void>) | null = null;

  /** Monsters the settle's catch-up hatched on the attacker's yards: the hatch quest's, counted after the commit. */
  let attackerHatched: QuestEvents = {};

  if (isAttack) {
    if (saveData.monsterupdate) {
      attackerHatched = await monsterUpdateHandler(saveData.monsterupdate, userSave, {
        session,
        finalises: Boolean(saveData.over),
        flinglog: saveData.flinglog,
        now,
        mapRoom3,
      });
    }

    // Flash's whole-army blob, kept for a Map Room 3 attack alone: Map Room 1
    // and 2 attacks (their sessions carry `entryHoused`) settle through
    // `monsterupdate` and never write one, and nobody else writes one at all
    // (issue #164).
    if (
      monsterUpdateMode({ session, mapRoom3 }) === "mapRoom3" &&
      isRecord(saveData.attackcreatures)
    ) {
      userSave.monsters = saveData.attackcreatures;
    }

    // Bombs first: Flash takes a bomb's cost out of the pool as it is fired
    // (`ResourceBombs.as:301-306`), and the loot after it fills the room that
    // leaves, up to the attacker's cap (issue #166, `bankAttackLoot`).
    if (bombs) {
      userSave.resources = chargeBombSpend(bombs.spend, userSave.resources);
    }

    if (loot) {
      // Tribe Plunder: a wild tribe's loot lands that much more, on top of
      // the credit the server's battle allowed (`weekendBoosts.ts`); wild
      // tribes also give more Goo (patch 6.9; steps down from 9.1, `tribeGooBonus.ts`).
      const fromTribe = baseSave.type === BaseType.TRIBE;
      const plunder = plunderPercent(fromTribe, now);
      // The attacker's alliance loot bonus and the defender's raiders-carry (`allianceBonuses.ts`).
      const alliancePercent = await attackLootPercent(postgres.em, user.userid, baseSave.saveuserid);
      const gain = withPlunderBonus(
        withCampLootBonus(
          withTribeGooBonus(mapByPercent(loot.credit, alliancePercent), fromTribe, now),
          isMR2Camp(baseSave.type, userSave.mapversion)
        ),
        plunder
      );
      banked = bankAttackLoot(userSave, gain, loot.krallenBuff).credited;
      // One point per resource taken, loot that did not fit included, on the
      // main save, as Flash's `BASE.PointsAdd` gave them (patch 7.7.2, `lootPoints.ts`).
      awardLootPoints(userSave, gain);
    }

    // Each champion that fought learns from the server's battle, once: this
    // save holds the final lock and ends the attack (issue #219).
    if (battle && battleInput && saveData.over) {
      userSave.champion =
        championsAfterLessons(userSave.champion, battle.lessons, battleInput.log) ?? userSave.champion;
    }

    // The defender's loss lands with the attacker's gain, held between what
    // the battle credited and what it could take (`attackLootOf`). Loot that
    // did not fit in the attacker's storage is still lost, as in Flash.
    const defenderDelta = loot?.defenderDelta;

    if (defenderDelta) {
      if (baseSave.type === BaseType.OUTPOST && !outpostOwnerSave) {
        logger.error(`Outpost ${baseSave.baseid} has no owner main save - loot applied to a dead column`);
      }

      // A main yard's or a camp's producers pay for what they were robbed of, its bank for the rest.
      postgres.em.persist(landDefenderLoss(baseSave, outpostOwnerSave, defenderDelta, battle?.harvesterLoss));
    }

    // A bunker that fell takes its garrison with it, as Flash's Export leaves
    // a fallen bunker empty (issue #130, `bunkerGarrison.ts`): the bunkers the
    // server's own battle brought down (issue #23, C3). Each bunker the battle
    // fought with then holds what it left it (issue #195).
    if (battle) {
      baseSave.buildingdata = garrisonsAfterBattle(baseSave.buildingdata, battle);
    }

    // A Housing that fell takes its share of the housed monsters, and what no
    // longer fits the Housings left standing is culled (issue #160,
    // `housingLoss.ts`); the stored report says what was lost.
    let housingLoss: HousingLoss | null = null;
    if (battle) {
      housingLoss = landHousingLoss(
        baseSave,
        { before: storedHealthData, after: battle.buildinghealthdata },
        housingOwner,
        now
      );
      (baseSave as unknown as { attackreport: unknown }).attackreport = reportWithHousingLoss(
        baseSave.attackreport,
        housingLoss
      );
    }

    postgres.em.persist(userSave);
    await postgres.em.flush();

    // MR3 Takeover Logic:
    // If the attack is over and damage >= 90, trigger takeover or destroy logic.
    // MR3 capturable structures (RESOURCE, STRONGHOLD, FORTIFICATION) allow re-capture
    // from OUTPOST type (player-owned) in addition to first capture from TRIBE type.
    if (saveData.over && baseSave.damage >= 90) {
      if (isMR3Structure(baseSave.wmid)) {
        if (baseSave.type === BaseType.TRIBE || baseSave.type === BaseType.OUTPOST) {
          takeoverData = await takeoverCellMR3(baseSave, user, userSave);
        }
      } else if (baseSave.type === BaseType.TRIBE) {
        const cell = await postgres.em.findOne(WorldMapCell, {
          baseid: baseSave.baseid,
          map_version: MapRoomVersion.V3,
        });

        if (cell && !cell.destroyed_at) cell.destroyed_at = new Date();
      }
    }
    // Grant damage protection to the defender when the attack ends, or, for a
    // player outpost left at 90% or more, the attacker's one chance to take it
    // over, with the protection starting when that chance ends (`takeoverGrant.ts`).
    const isProtectable = baseSave.type === BaseType.MAIN || baseSave.type === BaseType.OUTPOST;

    if (saveData.over && isProtectable && !isMR3Structure(baseSave.wmid)) {
      const grant = await protectAfterAttack(baseSave, user.userid, damageBefore);
      if (grant) takeoverGrant = await takeoverOffer(grant, userSave, baseSave);
    }

    // The outpost's owner is told who attacked it, the damage and the loot
    // (outposts WP8, #187).
    if (saveData.over && !isMR3Structure(baseSave.wmid)) {
      await noticeOutpostAttack(postgres.em, {
        outpost: baseSave,
        attacker: user,
        defenderDelta,
        housedLost: lostCount(housingLoss),
        now,
      });
      // The replay is written on a connection of its own (`recordDefenceReplay`),
      // so it waits for the landing's commit: a landing rolled back leaves none
      // behind, and the one that lands records it once.
      const report = (baseSave as unknown as { attackreport: unknown }).attackreport;
      const damageAfter = baseSave.damage ?? 0;
      const housedLost = lostCount(housingLoss);
      afterLanding = async () => {
        // A Map Room 2 main yard's defence replay, recorded before the notice
        // so the notice can open it (defence replays, #359).
        const replayId =
          battle && battleInput
            ? await recordDefenceReplay(postgres.em, {
                yard: baseSave,
                attacker: user,
                session,
                // The battle as fought: without any drop it refused (patch 11.4).
                input: { ...battleInput, log: withoutRefusedDrops(battleInput.log, battle.refusedDrops) },
                report,
                damageBefore,
                damageAfter,
                defenderDelta,
                housedLost,
                now,
              })
            : null;
        // A Map Room 1 or 2 main yard's owner is told the same (#361), and an
        // attacked Map Room 1 bot books its repair and maybe a revenge (bot
        // neighbours, #241).
        await afterYardDefended(postgres.em, {
          yard: baseSave,
          attacker: user,
          defenderDelta,
          housedLost,
          now,
          replayId,
        });
      };
    }
  }

  baseSave.attackid = saveData.over ? 0 : baseSave.attackid;

  // Attack saves store health from the attacker's replay but keep buildingdata from the DB,
  // so the owner's countdowns are brought up to the attack before savetime moves to it.
  const flingerBefore = baseSave.flinger;
  if (isAttack && baseSave.buildingdata && (!onClock || landTimers)) {
    // What today's code makes of it, which the silent comparison still wants when the clock lands the attack.
    const { buildingdata, buildinghealthdata, savetime } = baseSave;
    const advanced = () => advanceBuildingTimers(buildingdata, storedHealthData, now - savetime);
    if (landTimers) {
      clockCompared?.(() => ({ buildingdata: advanced(), buildinghealthdata }), now);
      const landed = landTimers();
      baseSave.buildingdata = landed.buildingdata;
      baseSave.buildinghealthdata = landed.buildinghealthdata;
    } else {
      baseSave.buildingdata = advanced();
      clockCompared?.(baseSave, now);
    }
    // An upgrade the catch-up just finished counts for the cached levels too.
    syncAttackedYardLevels(baseSave);
  }

  baseSave.id = baseSave.savetime;
  baseSave.savetime = stamp;

  if (!isAttack) {
    await redis.setex(`last-seen:main:${user.userid}`, 120, getCurrentDateTime().toString());
    noteLiveSeen(redis, user.userid);
  }

  postgres.em.persist(baseSave);
  await postgres.em.flush();
  // Sight reads each Flinger off the yard's own clock (`flingerLevelsNow`), so
  // dropping it before the landing commits shows nothing early; it only skips the cache.
  if (isAttack) await invalidateSightAfterLanding(baseSave, flingerBefore);

  if (lands) {
    // The loot on both sides and `attackid = 0` commit together: a copy of
    // this save, or the finaliser, finds the attack closed from now on.
    await commitAttackLanding();

    // The dashboard's monster counts, from the server's battle only, after
    // the commit and not waited on: a write that fails is logged, and the
    // attack stays landed (`monsterUsage.ts`).
    const facts = battle && session ? rowFacts(baseSave, userSave.mapversion) : null;
    if (facts && battle && session) {
      void recordMonsterUsage({
        ...facts,
        session,
        battle,
        damageBefore,
        damageAfter: Number(baseSave.damage) || 0,
        now,
      });
    }

    // The attack is finished, so its session is spent. Dropping it now frees the
    // row immediately instead of leaving a key that authorises nothing until it
    // times out (issue #25).
    await endAttackSession(baseSave.basesaveid);
    // Nothing is left for the server to finish from (issue #138), nor to
    // keep a defence replay of (#359).
    await discardCheckpoint(baseSave.basesaveid);
    // The attack has landed: a notice that fails now costs it nothing, as the
    // Inferno's (`infernoPlayerLanding.ts`).
    if (afterLanding) await runAfterLanding(afterLanding, baseSave);
    await discardDefenceReplayLoad(baseSave.basesaveid);

    // Event loot (the monthly Krallen Hunt) counts the credit before the cap,
    // once: this save holds the final lock (`services/events/lootEvents.ts`).
    // After the commit: a counter it fails to write is logged and lost, and
    // must not take the landing's transaction down with it.
    if (loot) await countAttackLoot(postgres.em, user.userid, userSave, loot.credit, now);

    // Quests (`services/quests/hooks.ts`), each on its player's main row
    // under its own lock, after the commit: a won attack, a tribe camp
    // destroyed, catapult hits and loot (before the cap) for the attacker,
    // and the monsters that hatched on their yards during the attack (the
    // settle above wrote them, so no later catch-up will count them); a held
    // defence for the owner of a player's yard. Logged and lost on a failure.
    const damageAfter = Number(baseSave.damage) || 0;
    await recordQuestEvents(
      postgres.em,
      userSave.basesaveid,
      addQuestEvents(attackerHatched, attackQuestEvents({
        defender: baseSave,
        damageBefore,
        damageAfter,
        before: storedHealthData,
        after: battle?.buildinghealthdata,
        log: battleInput?.log,
        loot: loot?.credit,
        playerYard: await isPlayerYard(postgres.em, baseSave, user.userid),
      })),
      now
    );
    if (baseSave.type !== BaseType.TRIBE && baseSave.saveuserid && baseSave.saveuserid !== user.userid) {
      await recordUserQuestEvents(postgres.em, baseSave.saveuserid, defenceQuestEvents(damageAfter), now);
      // Fortress's "Outposts attacked but not taken" goal (design v5 §16).
      if (baseSave.type === BaseType.OUTPOST) {
      await noteOutpostDefended(
        postgres.em,
        { userid: baseSave.saveuserid, outpost: Number(baseSave.basesaveid) },
        user.userid,
        damageAfter,
        now
      );
    }
    }
  }

  // A Map Room 2 camp attack played by hand is the player's plan for the
  // camp's tribe and level from now on (issue #221): the log the server fought,
  // to the tick it fought it to. Only from a camp untouched before the attack
  // (patch 8.2); otherwise the old plan stays and the result screen says so.
  let planRecord: PlanRecord = "none";
  if (battle && battleInput && saveData.over && userSave.mapversion === MapRoomVersion.V2) {
    planRecord = await recordAttackPlan(user.userid, baseSave, battleInput.log, battleInput.tick, storedHealthData);
  }

  const planKey = planRecord === "recorded" ? campKeyOf(baseSave) : null;
  const repeatSaved = planKey && (await savedPlanFor(user.userid, planKey));

  // A Map Room 2 Kozu Town Hall the battle brought down, and each biggest
  // Putty bomb fired, count towards the attacker's achievements, on their main
  // row under its own lock (issue #204, #299).
  if (saveData.over && (battle || bombs)) {
    await recordAttackAchievements(postgres.em, {
      attackerBasesaveid: userSave.basesaveid,
      defender: baseSave,
      before: storedHealthData,
      after: battle?.buildinghealthdata,
      bombs: bombs?.charges,
      damage: battle?.damage,
      damageBefore,
      damageAfter: battle ? Number(baseSave.damage) || 0 : damageBefore,
    });
  }

  // What a copy of this save sent again, its answer lost, is told
  // (`lateYardSave.ts`): only a copy needs it, so it is kept a short while.
  if (isAttack && saveData.over && session) {
    await recordLandedResult(
      "yard",
      user.userid,
      baseSave.basesaveid,
      session.attackid,
      {
        lootcredited: banked ?? { r1: 0, r2: 0, r3: 0, r4: 0 },
        ...(baseSave.destroyed !== undefined && baseSave.destroyed !== null && { destroyed: Number(baseSave.destroyed) }),
        ...(takeoverGrant && { takeovergrant: takeoverGrant }),
        ...(planRecord === "camp-damaged" && { repeatplan: "camp-damaged" as const }),
      } satisfies YardLandedAnswer,
      SAVED_RESULT_TTL
    );
  }

  // An attack save has passed its binding check: the attacker keeps the whole yard.
  const filteredSave = buildSaveData(baseSave, user, outpostOwnerSave, { attack: isAttack });
  logger.info(`Saving ${user.username}'s base | IP: ${ctx.ip}`);

  const responseBody = {
    error: 0,
    basesaveid: baseSave.basesaveid,
    ...filteredSave,
    ...(takeoverData && { takeover: takeoverData }),
    ...(takeoverGrant && { takeovergrant: takeoverGrant }),
    ...(banked && { lootcredited: banked }),
    ...(planRecord === "camp-damaged" && { repeatplan: "camp-damaged" }),
    // The plan just saved, for the map's plan book: it asks for no other.
    ...(repeatSaved && { repeatsaved: repeatSaved }),
  };

  ctx.status = Status.OK;
  ctx.body = responseBody;
};

/**
 * Refuses an attack save that did not come from this attack's attacker
 * (issue #25, `services/base/attackSession.ts`).
 *
 * The decision itself is pure and lives in `checkAttackBinding`; this reads the
 * stored session, logs a refusal and turns it into a client error. The log line
 * carries the caller and the recorded attacker, because a `wrong-attacker`
 * refusal is somebody attempting to bank another player's attack and is worth
 * seeing in the audit trail.
 *
 * @param {Context} ctx - The Koa context, for the caller's IP.
 * @param {User} user - The account that sent the save.
 * @param {Save} baseSave - The defender's stored row.
 * @param {string | undefined} submitted - The `attackid` the client sent, if any.
 * @param {number} now - Server seconds.
 * @returns {Promise<AttackSession>} The session the save is bound to.
 * @throws {ClientSafeError} When the save is not this attack's result.
 */
const requireAttackBinding = async (
  ctx: Context,
  user: User,
  baseSave: Save,
  submitted: string | undefined,
  now: number
): Promise<AttackSession> => {
  const session = await readAttackSession(baseSave.basesaveid);

  const result = checkAttackBinding({
    session,
    callerid: user.userid,
    storedAttackId: baseSave.attackid,
    submittedAttackId: submitted ? Number(submitted) : undefined,
    now,
  });

  if (result.ok) return session!;

  logger.warn(
    "Attack save refused for {username} (userid {userid}) on base {baseid}: {reason}",
    {
      event: "attack-binding-refused",
      reason: result.reason,
      userid: user.userid,
      username: user.username,
      baseid: baseSave.baseid,
      basesaveid: baseSave.basesaveid,
      attackerid: session?.attackerid ?? null,
      attackid: baseSave.attackid,
      submittedAttackId: submitted ?? null,
      ip: ctx.ip,
    }
  );

  throw attackNotBoundErr(result.reason);
};

/** A landed attack's follow-up, a failure logged and never thrown into the answer. */
const runAfterLanding = async (followUp: () => Promise<void>, yard: Save): Promise<void> => {
  try {
    await followUp();
  } catch (err) {
    logger.error(`The defence notice for yard ${yard.baseid} failed: ${err}`);
  }
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/**
 * Logs an attack save whose loot the server did not credit in full (issue
 * #163). An honest client reports what the server's replay derives, so a line
 * here is either a modified client or the two runtimes disagreeing, and either
 * is worth seeing. A save that asked for more than it was credited is also an
 * entry on the dashboard's Flagged list (owner, 17 Dec 2026, `flagReports.ts`);
 * a line logged for its basis alone is not, nor a save the replay check
 * already flagged (`flagged`), so one save is one entry.
 */
const logCappedLoot = async (
  ctx: Context,
  user: User,
  baseSave: Save,
  sent: unknown,
  loot: AttackLoot,
  flagged: boolean
): Promise<void> => {
  const asked = wholeAmounts(sent);
  const capped = RESOURCE_KEYS.some((key) => loot.credit[key] < asked[key]);
  if (!capped && loot.basis !== "no-log" && loot.basis !== "no-roster") return;

  logger.warn("Attack loot capped for {username} (userid {userid}) on base {baseid}", {
    event: "attack-loot-capped",
    basis: loot.basis,
    userid: user.userid,
    username: user.username,
    baseid: baseSave.baseid,
    basesaveid: baseSave.basesaveid,
    sent,
    cap: loot.cap,
    credited: loot.credit,
    ip: ctx.ip,
  });
  const message = cappedLootMessage(baseSave.baseid, asked, loot.credit, loot.basis, baseSave.basesaveid);
  if (message && !flagged) await reportFlag(user, message);
};

/**
 * Which economy rules this save is subject to
 * (`docs/design/economy-save-validation.md` §2.1).
 *
 * `main` is an owner save of a main yard, the only yard the cost table
 * describes, and gets every rule. `outpost` is an owner save from an outpost
 * session: its delta lands on the player's main pool, so the resource rules
 * still apply, but outpost buildings have their own props table the server
 * cannot price. Everything else — attacks, Map Room 1 tribes, anything that is
 * neither a main yard nor an outpost — is `none`.
 */
/** What a replayed battle writes on the defender in the save's place (issue #23, C3). */
const BATTLE_KEYS: ReadonlySet<string> = new Set([
  "attackreport",
  "destroyed",
  SaveKeys.DAMAGE,
  SaveKeys.BUILDINGDATA,
  "buildinghealthdata",
]);

const economyAuditKind = (
  isAttack: boolean,
  isOutpostOwner: boolean,
  type: Save["type"]
): EconomyAuditKind => {
  if (isAttack) return "none";
  if (isOutpostOwner) return "outpost";
  return type === BaseType.MAIN ? "main" : "none";
};

const updateOutposts = (
  userSave: Save,
  baseSave: Save,
  key: keyof Save
) => {
  if (key === SaveKeys.QUESTS) {
    userSave.quests = baseSave.quests;
  }
};
