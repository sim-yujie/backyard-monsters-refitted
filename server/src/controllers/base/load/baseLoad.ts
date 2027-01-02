import { announcementMarker } from "../../../services/announcements/announcementMarker.js";
import { pendingNotice } from "../../../services/admin/moderation.js";
import { readWaveStatus } from "../../../services/events/waves/waveFight.js";
import { weekendState } from "../../../services/events/weekendSchedule.js";
import { weekendSettings } from "../../../services/events/weekendSettings.js";
import { coinStore } from "../../../services/events/eventCoins.js";
import { weekendCheckinState, type WeekendCheckinState } from "../../../services/events/weekendCoins.js";
import { devConfig } from "../../../config/GameConfig.js";
import { Save } from "../../../database/models/save.model.js";
import { postgres, redis } from "../../../server.js";
import type { KoaController } from "../../../utils/KoaController.js";
import { storeItems } from "../../../game-data/store/storeItems.js";
import { User } from "../../../database/models/user.model.js";
import { getFlags } from "../../../game-data/flags.js";
import { getCurrentDateTime } from "../../../utils/getCurrentDateTime.js";
import { ATTACK_MODES, BaseMode, BaseType } from "../../../enums/Base.js";
import { EnumYardType } from "../../../enums/EnumYardType.js";
import { MapRoomVersion } from "../../../enums/MapRoom.js";
import { WORLD_SIZE, mr2PaintedMapFor } from "../../../config/MapRoom2Config.js";
import { RESOURCE_PRODUCTION_RATES, RESOURCE_CAPACITIES, DEFENDER_DAMAGE_REDUCTION, STRONGHOLD_BONUSES, STRUCTURE_RANGE } from "../../../config/MapRoom3Config.js";
import { WorldMapCell } from "../../../database/models/worldmapcell.model.js";
import { getDefenderCoords, isDefensiveStructure } from "../../../services/maproom/v3/getDefenderCoords.js";
import { getHexDistance } from "../../../services/maproom/v3/getHexNeighborOffsets.js";
import { Status } from "../../../enums/StatusCodes.js";
import {
  type OutpostNoticeJob,
} from "../../../services/maproom/v2/outpostNotices.js";
import { notifyAndCount } from "../../../services/notifications/notifications.js";
import { baseModeView } from "./modes/baseModeView.js";
import { baseModeHelp } from "./modes/baseModeHelp.js";
import { helpBlockFor } from "../../../services/friends/helpHook.js";
import { baseModeBuild } from "./modes/baseModeBuild.js";
import { baseModeAttack } from "./modes/baseModeAttack.js";
import { INFERNO_MODES, refuseOldInferno } from "../../../services/inferno/infernoGate.js";
import { validateAttack } from "../../../services/maproom/validateAttack.js";
import { playerMapVersion } from "../../../services/maproom/playerMapVersion.js";
import { BaseLoadSchema } from "../../../schemas/BaseLoadSchema.js";
import { baseNotFoundErr, discordAgeErr, mapRoom3ClosedErr } from "../../../errors/errors.js";
import { EnumBaseRelationship } from "../../../enums/EnumBaseRelationship.js";
import { canAttack } from "../../../services/base/canAttack.js";
import { mr1AttackVerdict } from "../../../services/maproom/v1/mr1AttackCheck.js";
import { createMR1Tribes } from "../../../services/maproom/v1/createMR1Tribes.js";
import { MR1_TRIBES } from "../../../enums/Tribes.js";
import { MR1_TRIBE_IDS } from "../../../game-data/tribes/v1/index.js";
import { isEventYardId } from "../../../game-data/tribes/events/index.js";
import { attackLootPercent } from "../../../services/alliance/allianceBonuses.js";
import { lootExtrasOf } from "../../../services/base/lootExtras.js";
import { calculateBaseLevel, playerLevelOf, playerPointsOf } from "../../../services/base/calculateBaseLevel.js";
import { RESOURCE_KEYS } from "../../../services/base/updateResources.js";
import { tellAway, type OutpostJob } from "../../../services/yard/finishedOnOutposts.js";
import { yardLive } from "../../../services/yard/live/yardTicket.js";
import { mapSaveData } from "../../../services/base/mapSaveData.js";
import { outpostLabelsOnLoad } from "../../../services/outposts/outpostLabels.js";
import { onboardingSummary } from "../../../services/onboarding/summary.js";
import { unseenAchievements } from "../../../services/achievements/record.js";
import { loginTipKinds } from "../../../services/loginTip/loginTip.js";
import { recordLogin, recordVisit } from "../../../services/achievements/daily.js";
import { clearExpiredStoreItems } from "../../../services/base/clearExpiredStoreItems.js";
import { syncDerivedLevels } from "../../../services/yard/derivedLevels.js";
import { catchUpOwnerOutpost, catchUpOwnerYard } from "../../yard/yardRoute.js";
import { infernoLoadState, underHallOnceDescended } from "../../inferno/infernoState.js";
import { rosterOnceDescended } from "../../../services/yard/hccInferno.js";
import { infernoAcademyOf, infernoMonstersAcademy } from "../../../services/inferno/surfaceLevels.js";
import { emergenceOnLoad, type EmergenceOnLoad } from "../../../services/inferno/emergenceOnLoad.js";
import {
  frostChainLoadState,
  frostChainOnLoad,
  type FrostChainOnLoad,
} from "../../../services/raids/frostChainOnLoad.js";
import type { CompletedJob } from "../../../services/yard/catchUp.js";
import { extractTownHall } from "../../../utils/extractTownHall.js";
import { getChatChannel, getOrCreateChatToken } from "../../../chat/chatChannels.js";
import { getAllianceData } from "../../../services/alliance/allianceData.js";
import { cellRelationship, findRelationships } from "../../../services/alliance/relationships.js";
import { INFERNO_CHAT_CHANNEL, countryChannelFor } from "../../../config/ChatConfig.js";
import { finaliseBeforeLoad, finaliseExpiredOnBase } from "../../../services/base/finaliseAttack.js";
import { planStampOf } from "../../../services/base/autoAttack/planBook.js";
import { startOnceLanded } from "../../../services/base/ownAttacks.js";
import { requirePageRules, requirePageStats, stampForLog, stampOf, statsStampOf } from "../../../services/base/combat/rulesStamp.js";
import { infernoConfig } from "../../../config/InfernoConfig.js";
import { quietLoginOn } from "../../../config/QuietLoginConfig.js";
import { loginPromptFields } from "./loginPrompts.js";
import type { KrallenPenaltyNotice } from "../../../services/events/progressStore.js";
import { closeInfernoPlayerAttacksOf } from "../../../services/inferno/infernoPlayerFinalise.js";
import { combatCellHeight, combatLandFeature, outpostNeighbourCount } from "../../../services/base/combat/cellHeight.js";
import type { DefenderForces } from "../../../game-rules/combat/index.js";
import type { AcademyLevels, AcademyRanks, ChampionBrains, ChampionHealth } from "../../../services/base/attackSession.js";
import { touchLastSeen } from "../../../services/user/lastSeen.js";
import { noteRadioSeen } from "../../../services/radio/state.js";
import { noteActivePlayer } from "../../../services/stats/activity.js";
import { logger } from "../../../utils/logger.js";
import { cancelRaidOnYardLoad, presenceLapsed } from "../../../services/raids/raidStore.js";
import { settleRaidOnYardLoad } from "../../../services/raids/raidFlow.js";
import type { RaidResult } from "../../../services/raids/raidLanding.js";
import { readSchedule } from "../../../services/raids/raidSchedule.js";
import { giftView } from "../../../services/raids/christmasGift.js";
import type { EntryHoused } from "../../../services/yard/attackRoster.js";
import { startWithSmartMoves, type SmartMoved } from "../../../services/base/autoAttack/smartMove.js";
import { readAttackSession } from "../../../services/base/attackSessionStore.js";
import { activeEventKinds } from "../../../services/yard/season.js";
import {
  defenceReplayLoadOf,
  isDefenceReplayTarget,
  keepDefenceReplayLoad,
} from "../../../services/defences/defenceReplayLoad.js";
import { noteLiveSeen } from "../../../services/maproom/live/liveOnline.js";
import { everydayLoadState, everydayOnLoad, type EverydayOnLoad } from "../../../services/wasteland/everyday/everydayOnLoad.js";
import { krampusClaimState } from "../../../services/wasteland/krampusNotice.js";

type Stronghold = { level: number; cell?: { x: number; y: number } | null };

const STRONGHOLD_FIELDS = ["level", "cell.x", "cell.y"] as const;

/** The own main yard's Krampus fields (patch 11.10, `services/wasteland/krampusNotice.ts`); none when nothing is open. */
const krampusLoadFields = async (userid: number): Promise<{ krampusclaim?: true; krampusnotice?: true; krampusunlocked?: true }> => {
  const state = await krampusClaimState(postgres.em, userid);
  return {
    ...(state.claim && { krampusclaim: true as const }),
    ...(state.notice && { krampusnotice: true as const }),
    ...(state.unlocked && { krampusunlocked: true as const }),
  };
};

/**
 * Controller responsible for loading base modes based on the user's request.
 *
 * @param {Context} ctx - The Koa context object.
 * @returns {Promise<void>} A promise that resolves when the base load process is complete.
 * @throws Will throw an error if the base load process fails.
 */
/**
 * The owner's event coins on a main-yard load, and the weekend event's
 * check-in (`weekendCoins.ts`) when one runs. Null when the coin tables
 * cannot be read.
 */
const ownCoinsOnLoad = async (
  userid: number,
  now: number
): Promise<{ balance: number; checkin: WeekendCheckinState | null } | null> => {
  try {
    const em = postgres.em.fork();
    const balance = await coinStore().balance(em, userid);
    return { balance, checkin: await weekendCheckinState(em, userid, now) };
  } catch (error) {
    logger.warn(`event coins not read for user ${userid}: ${error}`);
    return null;
  }
};

type BaseLoadRequest = ReturnType<typeof BaseLoadSchema.parse>;

export const baseLoad: KoaController = async (ctx) => {
  const user: User = ctx.authUser;
  const request: BaseLoadRequest = BaseLoadSchema.parse(ctx.request.body);
  const { baseid, type } = request;

  // The Flash Inferno's modes are gone: the Inferno loads through `/bm/inferno/*` (WP 7.1).
  if (INFERNO_MODES.has(type)) refuseOldInferno(ctx, user, `load ${type}`);

  // An attack from a page with older battle rules is refused before anything
  // below runs (owner's fix 1, 23 Nov 2026, `rulesStamp.ts`).
  const attacking = type === BaseMode.ATTACK || type === BaseMode.WMATTACK;
  if (attacking) {
    requirePageRules(ctx, user, stampOf(ctx.request.body), `base/load:${type}`, baseid);
    // And one whose monster and champion stats are another release's, the
    // training and hatching ladders the rules leave out above all (beta 10).
    requirePageStats(ctx, user, statsStampOf(ctx.request.body), `base/load:${type}`);
  }
  /** What the "old page" line of `validateAttack` says besides the player. */
  const oldPageLog = {
    route: `base/load:${type}`,
    sent: stampForLog(statsStampOf(ctx.request.body)),
    ip: ctx.ip,
  };

  // An attack the player left without saving is finished before anything
  // below reads a row it writes — the player's own save above all — so their
  // yard shows its monsters spent and its bombs paid for (issue #138). A new
  // attack waits until every one of them has landed (`ownAttacks.ts`), and
  // lands the target's own last attack first.
  if (attacking) {
    return startOnceLanded(user.userid, type, async () => {
      await finaliseExpiredOnBase(baseid);
      await serveLoad(ctx, request, attacking, oldPageLog);
    });
  }
  if (type === BaseMode.BUILD) {
    await finaliseBeforeLoad(user.userid, type);
    // So is an Inferno player attack they left (`infernoPlayerFinalise.ts`).
    if (infernoConfig.enabled) await closeInfernoPlayerAttacksOf(user.userid, type, false);
  }
  await serveLoad(ctx, request, attacking, oldPageLog);
};

/** The load itself, once `baseLoad` has settled what the player's last attacks left. */
const serveLoad = async (
  ctx: Parameters<KoaController>[0],
  request: BaseLoadRequest,
  attacking: boolean,
  oldPageLog: Parameters<typeof validateAttack>[3]
): Promise<void> => {
  const user: User = ctx.authUser;
  const { baseid, type, mapversion: requestedVersion, attackData, screen, smartmoves, shields } = request;

  await postgres.em.populate(user, ["save"]);

  // The player's Map Room is the one their own save records, not the
  // request's: every rule below follows it, the attack's range check above
  // all, which a forged 3 or 1 used to skip (issue #165, `playerMapVersion.ts`).
  const mapversion = playerMapVersion(user.save);

  // Map Room 3 is closed (security audit 2026-10-29, C1): a save still on it
  // loads, views and builds its yard as before, but starts no attack, whose
  // cost and result Map Room 3 took from the client. With no attack load there
  // is no attack binding, so no Map Room 3 attack save is taken either.
  if (attacking && mapversion === MapRoomVersion.V3) throw mapRoom3ClosedErr();

  let baseSave: Save | null = null;
  /** The defence an attack is fought against (issue #195), served beside the yard. */
  let defenderForces: DefenderForces | undefined;
  /** The attacker's champions' brains, as the attack froze them (issue #219), served to the client. */
  let championBrains: ChampionBrains | undefined;
  /** Their health, as the attack froze it, served to the client: each goes out at this. */
  let championHealth: ChampionHealth | undefined;
  /** The attacker's academy levels, as the attack froze them (issue #201), served to the client. */
  let attackerAcademy: AcademyLevels | undefined;
  /** The attacker's Monster Lab ranks, frozen with it (issue #352), served to the client. */
  let attackerRanks: AcademyRanks | undefined;
  // What one fling of the attack may carry (patch 10.1), served as `flingroom`.
  let flingRoom: number | undefined;
  /** What each yard the attack can fling from housed at its start, as the session holds it: served as `attackerhoused`. */
  let attackerHoused: EntryHoused | undefined;
  /** No presence mark before this load: the game had been closed (#226, `raidStore.ts`). */
  let gameWasClosed = false;
  /** Smart moving (beta 9): the moves made before this attack started. */
  let smartMoved: SmartMoved | undefined;

  // The attacker's level for the engine's low-level loot bonus, served to the
  // client and kept in the attack session for the loot replay, so both run
  // the battle at the same level (issue #167).
  const attackerLevel = attacking ? playerLevelOf(user.save!) : undefined;

  switch (type) {
    case BaseMode.BUILD:
      // Read before the mark is refreshed below (wild monster raids, #226).
      gameWasClosed = await presenceLapsed(user.userid);
      baseSave = await baseModeBuild(user, baseid);
      redis.setex(`last-seen:main:${user.userid}`, 120, getCurrentDateTime().toString());
      noteLiveSeen(redis, user.userid);
      noteRadioSeen(user.userid, getCurrentDateTime());
      // Played today, for the owner's dashboard (`services/stats/activity.ts`).
      noteActivePlayer(user.userid);
      // Seen in the last 30 days is what earns a Map Room 1 neighbour place (issue #235).
      await touchLastSeen(postgres.em, user).catch((err) =>
        logger.warn(`last_seen_at not written for user ${user.userid}: ${err}`)
      );
      break;

    case BaseMode.VIEW:
      baseSave = await baseModeView(baseid, mapversion, user.save!.worldid, user);
      break;

    case BaseMode.HELP:
      baseSave = await baseModeHelp(user, baseid);
      break;

    case BaseMode.ATTACK:
      if (!ctx.meetsDiscordAgeCheck) throw discordAgeErr();

      await validateAttack(user, attackData, mapversion, oldPageLog);
      ({ save: baseSave, defenderForces, championBrains, championHealth, attackerAcademy, attackerRanks, flingRoom, attackerHoused } =
        await baseModeAttack({
        user,
        baseid,
        mapversion,
        attackerLevel,
        keepShields: shields === "keep",
      }));
      break;

    case BaseMode.WMVIEW:
      baseSave = await baseModeView(baseid, mapversion, user.save!.worldid, user);
      break;

    case BaseMode.WMATTACK: {
      // Not for a Map Room 1 tribe or a Brukkarg event yard: no other player is touched.
      if (!ctx.meetsDiscordAgeCheck && !MR1_TRIBE_IDS.has(baseid) && !isEventYardId(baseid)) throw discordAgeErr();
      
      await validateAttack(user, attackData, mapversion, oldPageLog);
      const start = (keepShields: boolean) => baseModeAttack({ user, baseid, mapversion, attackerLevel, keepShields });
      // Smart moving (beta 9): the saved plan's army moves into the yards in
      // range first, in this same request, and goes back should the attack
      // not start (`smartMove.ts`). Whether the shielded outposts in reach
      // fling is then the moves' to say (desk card pvp-war1).
      const started =
        smartmoves === undefined
          ? await start(shields === "keep")
          : await startWithSmartMoves(user, baseid, smartmoves, start, shields === "use");
      ({ save: baseSave, defenderForces, championBrains, championHealth, attackerAcademy, attackerRanks, flingRoom, attackerHoused } =
        started);
      smartMoved = (started as { smartMoved?: SmartMoved }).smartMoved;
      break;
    }

    default:
      throw new Error(`Base type not handled, type: ${type}.`);
  }

  if (!baseSave) throw baseNotFoundErr();

  const userSave = user.save!;
  const isOwner = user.userid === baseSave.userid;
  const isInferno = baseSave.type === BaseType.INFERNO;
  const isAttack = ATTACK_MODES.has(type);
  // What the landing will add to the loot, for the battle's counter.
  const yardOwner = baseSave.saveuserid;
  const lootExtras = attacking
    ? await lootExtrasOf({ baseid, type: baseSave.type }, userSave.mapversion, getCurrentDateTime(), () =>
        attackLootPercent(postgres.em, user.userid, yardOwner),
        attackerLevel
      )
    : undefined;

  // Read before any catch-up below might finish a Flinger upgrade or heal
  // historic drift (issue #94); compared against the post-sync value near
  // the bottom of this function to invalidate the Map Room 2 fog of war
  // sight cache only when it actually moved (issue #329, #330 WP1).
  const flingerBefore = isOwner ? baseSave.flinger : undefined;

  // The target cell's height, which stretches an outpost's tower range in the
  // engine; the attack save's loot replay reads the same stored value, so both
  // fight the same battle (issue #179, `cellHeight.ts`). The owner's own
  // outpost build load reads it too (issue #262): without it the planner has
  // no way to draw the same range the engine will actually fire at.
  const ownOutpostBuild = isOwner && type === BaseMode.BUILD && baseSave.type === BaseType.OUTPOST;
  const cellHeight =
    attacking || ownOutpostBuild ? await combatCellHeight(baseSave) : undefined;
  // Its land feature the same way, for the range rings (`combatLandFeature`).
  const landFeature = attacking || ownOutpostBuild ? await combatLandFeature(baseSave) : 0;
  // And its friendly neighbours, for the outpost view's bonus chips: an
  // attack load carries its own frozen copy in `defenderforces` instead.
  // 0 is sent too (the bonus is on, no friend next to it); absent, it is off.
  const cellNeighbours = ownOutpostBuild ? await outpostNeighbourCount(baseSave) : undefined;

  // The owner opening their own main yard: finish whatever ended while they
  // were away and write it, before anything below reads the yard
  // (docs/design/yard-buildings.md §2.3). What finished goes back as
  // `completed`, for the client's "While you were away" notice (issue #135).
  // An own Map Room 2 outpost gets the same, on its own rows: timers, repairs,
  // hatcheries and damage, and the core when it is empty (outposts WP3).
  // Both also pay the player's Map Room 2 outpost income into the main pool
  // under the main row's lock (`autobankYard`, outposts WP4).
  // That notice is no longer a toast but one entry in the player's
  // notification list, written here; the answer carries the list's unread
  // count as `notifications`, for the yard's bell (issue #257).
  let completed: (CompletedJob | OutpostJob | OutpostNoticeJob)[] | undefined;
  let notifications: number | undefined;
  let trojanNew = false;
  /** A listed player's Christmas present was just placed (beta 13): the camera pans to it once. */
  let giftNew = false;
  let krallenPenalties: KrallenPenaltyNotice[] = [];
  let emergence: EmergenceOnLoad | undefined;
  let frostChain: FrostChainOnLoad | undefined;
  /** The everyday Wasteland's five steps and portal, when no Frostmaw run is on (`wasteland/everyday/`). */
  let everyday: EverydayOnLoad | undefined;
  let underHall: number | undefined;
  /** Inferno monsters the main yard's HCC may hatch, at their Inferno Academy levels (13 Dec 2026). */
  let infernoHatch: Record<string, number> | null = null;
  /** A wild monster raid this load landed (patch 7.5), for the yard's result popup. */
  let raidLanded: RaidResult | null = null;
  let raidKept: string | undefined;
  /**
   * The last raid landed on the yard this load answers ("" for none), so the
   * client can tell a result it holds is not in this yard yet and open it
   * afresh (patch 7.5, sol's second review).
   */
  let lastRaid: string | undefined;
  if (type === BaseMode.BUILD && isOwner && baseSave.type === BaseType.MAIN) {
    // Wild monster raids (patch 7.5): a fight whose finish could already
    // land, with the game open, is landed now rather than cancelled below,
    // before the catch-up reads the yard, so the yard comes back with it. The
    // player came back to the yard with its finish still on the way.
    // A landing that failed keeps its fight open for the finish (`keep`).
    const settled = await settleRaidOnYardLoad(postgres.em, user, gameWasClosed, getCurrentDateTime());
    raidLanded = settled.landed;
    raidKept = settled.keep;
    // The catch-up also counts this load as one more session towards the
    // next wild monster raid, in the same write (`catchUpOwnerYard`, #226),
    // and places the Trojan Horse the moment the player qualifies for one
    // (issue #324); `trojanNew` tells the client to pan the camera to it once.
    let jobs: CompletedJob[];
    ({ save: baseSave, completed: jobs, trojanPlaced: trojanNew, giftPlaced: giftNew, krallenPenalties = [] } = await catchUpOwnerYard(baseSave, raidKept));
    // Outpost attacks and takeovers since the player last looked, told once
    // in the same notice and kept in the mailbox (outposts WP8, #187).
    ({ completed, notifications } = await tellAway(user, jobs));
    // Wild monster raids (#226, `docs/design/wild-raids.md` §7.1, §8.1): a
    // fight left by this load and not landed above is cancelled, as is a
    // warning when the game had been closed. After the catch-up, whose session count lifts the yard's
    // fight lock (`startSession`): a fight a raid start set going meanwhile
    // is cancelled here, not left open on an unlocked yard.
    await cancelRaidOnYardLoad(user.userid, gameWasClosed, raidKept);
    lastRaid = readSchedule(baseSave.aiattacks).lastRaidId ?? "";
    // Frostmaw's Christmas chain (owner, 8 Dec 2026, `frostChain.ts`): while
    // the Frostmaw run is on, its next step plays on this load when due (the
    // storm, the watcher, or a frost raid's warning). Before Moloch's
    // emergence, which waits for a later load when a step played.
    frostChain = await frostChainOnLoad(
      postgres.em,
      user.userid,
      baseSave,
      getCurrentDateTime(),
      screen ?? "unknown",
      quietLoginOn()
    );
    // After the event, a finished Town Hall 7 plays the same steps by itself, while the owner has it switched on.
    if (!frostChain) {
      everyday = await everydayOnLoad(postgres.em, user.userid, baseSave, getCurrentDateTime(), screen ?? "unknown", quietLoginOn());
    }
    // Moloch's emergence (docs/design/inferno.md §2.2, §3.2): with the new
    // Inferno on, the cave goes up a level when its next raid is due, written
    // before the raid starts. After the raid cancel above, so a raid this load
    // cancelled does not hold it back. A stage raised on an earlier load and
    // not played yet is answered again (patch 7.12); `screen` (the yard or a
    // map) is only logged.
    emergence = await emergenceOnLoad(
      postgres.em,
      user.userid,
      baseSave,
      getCurrentDateTime(),
      infernoConfig.enabled,
      quietLoginOn(),
      screen ?? "unknown",
      [frostChain, everyday].some((chain) => chain !== undefined && (chain.played !== null || chain.raidStep !== null))
    );
    // The Under Hall the main yard's Inferno buildings count by (WP 6.1).
    underHall = emergence && (await underHallOnceDescended(postgres.em, user.userid, emergence.progress, baseSave));
    // Which Inferno monsters its HCC hatches, once the Descent is beaten (`hccInferno.ts`).
    infernoHatch = emergence ? await rosterOnceDescended(postgres.em, user.userid, emergence.progress, baseSave) : null;
  } else if (
    type === BaseMode.BUILD &&
    isOwner &&
    baseSave.type === BaseType.OUTPOST &&
    baseSave.mapversion !== MapRoomVersion.V3
  ) {
    ({ save: baseSave, completed } = await catchUpOwnerOutpost(user, baseSave));
    const outpost = baseSave.type === BaseType.OUTPOST ? String(baseSave.baseid) : null;
    notifications = await notifyAndCount(postgres.em, user.userid, outpost, "away", completed);
  }

  // The owner's Inferno monsters' Inferno levels and Infernal Lab ranks, on a
  // build load of a main yard or outpost, as the server's defence and attack
  // starts read them (desk inferno-ranks1, `infernoMonstersAcademy`).
  const infernoAcademy =
    type === BaseMode.BUILD && isOwner && !isInferno
      ? infernoMonstersAcademy(await infernoAcademyOf(userSave))
      : null;

  // Only a client on Map Room 1 asks for its tribes (the web never does).
  if (type === BaseMode.BUILD && requestedVersion === MapRoomVersion.V1 && mapversion === MapRoomVersion.V1) {
    userSave.level = calculateBaseLevel(userSave.points, userSave.basevalue);
    
    const mr1Tribes = await createMR1Tribes(userSave, MR1_TRIBES);
    const wmstatus = new Map(userSave.wmstatus.map((status) => [status[0], status]));

    mr1Tribes.forEach((tribe) => wmstatus.set(tribe[0], tribe));
    userSave.wmstatus = [...wmstatus.values()];
    
    postgres.em.persist(userSave);
    await postgres.em.flush();
  }

  // Both run for an owner, so the Flinger/Catapult cache heals on the next load (issue #94).
  const levelsChanged = isOwner && syncDerivedLevels(baseSave);

  if (isOwner && (clearExpiredStoreItems(baseSave) || levelsChanged)) {
    postgres.em.persist(baseSave);
    await postgres.em.flush();
  }

  if (isOwner) {
    // Imported on use: `sightService.ts` reaches the server's shared Redis
    // handle through a chain that loops back to this module (`tips.ts` ->
    // `yardAction.ts` -> `armies.ts` -> ... ), the same reason
    // `services/yard/mapRoom.ts`'s `joinWorld` imports late too.
    const { invalidateSightIfFlingerChanged } = await import(
      "../../../services/maproom/sight/sightService.js"
    );
    await invalidateSightIfFlingerChanged(user, flingerBefore, baseSave.flinger, baseSave.baseid);
  }

  // An attack load is committed by now (`baseModeAttack`):
  // its attacker gets the whole yard; a view, a visit or a help gets it masked.
  // The Christmas present on the player's own yard (beta 13): read off the row, no query.
  const christmasGift =
    type === BaseMode.BUILD && isOwner && baseSave.type === BaseType.MAIN ? giftView(baseSave, getCurrentDateTime()) : null;
  const filteredSave = await mapSaveData(baseSave, user, { attack: isAttack });
  const isTutorialEnabled = devConfig.skipTutorial ? 205 : filteredSave.tutorialstage;

  const flags = getFlags();
  flags.discordOldEnough = Number(ctx.meetsDiscordAgeCheck);

  const townHall = extractTownHall(userSave.buildingdata || {});

  flags.maproom2 = userSave.mr2upgraded || (townHall && townHall.l >= 6) ? 1 : 0;
  flags.mr2upgraded = userSave.mr2upgraded ? 1 : 0;
  // Map Room 2's painted look (MR2_PAINTED_MAP); the client keeps Classic on the tile map.
  flags.mr2painted = mr2PaintedMapFor(user.userid) ? 1 : 0;

  let totalResourceRate = 0;
  let totalResourceCapacity = 0;
  let totalStrongholdBonus = 0;
  let totalDefenderStrongholdBonus = 0;
  let defenderReduction = 0;

  if (mapversion === MapRoomVersion.V3) {
    // Sum production rate and storage capacity from all player-owned MR3 resource outposts.
    if (isOwner && !isInferno) {
      const resourceOutposts = await postgres.em.find(
        Save,
        {
          saveuserid: user.userid,
          type: BaseType.OUTPOST,
          wmid: EnumYardType.RESOURCE,
        },
        { fields: ["level"] },
      );

      for (const { level } of resourceOutposts) {
        totalResourceRate += RESOURCE_PRODUCTION_RATES[level];
        totalResourceCapacity += RESOURCE_CAPACITIES[level];
      }

      // Auto-bank calculates and applies resources accumulated since the player's last session.
      if (type === BaseMode.BUILD && totalResourceRate > 0) {
        const now = getCurrentDateTime();
        const lastAccumulated = userSave.buildingresources?.t;

        if (lastAccumulated) {
          const elapsed = now - lastAccumulated;
          const accumulated = Math.floor(totalResourceRate * elapsed);

          if (accumulated > 0 && userSave.resources) {
            for (const resource of RESOURCE_KEYS)
              userSave.resources[resource] += accumulated;
          }
        }

        userSave.buildingresources!.t = now;
        postgres.em.persist(userSave);
        await postgres.em.flush();
      }
    }

    // Strongholds boost monster damage (attacker) and tower damage (defender),
    // but only if the target cell falls within their attack range.
    if (type === BaseMode.ATTACK && baseSave.cell) {
      const targetCell: WorldMapCell = baseSave.cell;

      const [attackerStrongholds, defenderStrongholds] = await Promise.all([
        postgres.em.find(
          Save,
          {
            saveuserid: user.userid,
            type: BaseType.OUTPOST,
            wmid: EnumYardType.STRONGHOLD,
          },
          { populate: ["cell"], fields: STRONGHOLD_FIELDS },
        ),

        postgres.em.find(
          Save,
          {
            saveuserid: baseSave.saveuserid,
            type: BaseType.OUTPOST,
            wmid: EnumYardType.STRONGHOLD,
          },
          { populate: ["cell"], fields: STRONGHOLD_FIELDS },
        ),
      ]);

      const strongholdBonus = (strongholds: Stronghold[]) => {
        let bonus = 0;

        for (const { level, cell } of strongholds) {
          const distance = cell && getHexDistance(cell.x, cell.y, targetCell.x, targetCell.y);
            
          if (distance && distance <= STRUCTURE_RANGE[EnumYardType.STRONGHOLD][level])
            bonus += STRONGHOLD_BONUSES[level];
        }
        return bonus;
      };

      totalStrongholdBonus = strongholdBonus(attackerStrongholds);
      totalDefenderStrongholdBonus = strongholdBonus(defenderStrongholds);
    }
  }

  // Set damage reduction buff for attacking bases with defenders
  if (mapversion === MapRoomVersion.V3 && !isOwner && type === BaseMode.ATTACK) {
    const attackedCell = baseSave.cell;

    if (attackedCell?.uid && isDefensiveStructure(attackedCell.base_type)) {
      const defenderCoords = getDefenderCoords(attackedCell.x, attackedCell.y, attackedCell.base_type);

      const defenderCells = await postgres.em.find(WorldMapCell, {
        $and: [
          { $or: defenderCoords.map(([x, y]) => ({ x, y })) },
          { base_type: EnumYardType.FORTIFICATION },
          { uid: attackedCell.uid },
          { map_version: MapRoomVersion.V3 },
          { world: user.save!.worldid },
        ],
      });

      defenderReduction = DEFENDER_DAMAGE_REDUCTION[defenderCells.length];
    }
  }

  // A visit is look-only: nothing to attack from it (friends WP2, #369).
  // Map Room 1's neighbour and level rules (`mr1AttackRules.ts`), as the
  // attack load applies them, for someone else's Map Room 1 main yard seen
  // without attacking it (an attack load has passed them already).
  const mr1Target =
    !attacking &&
    mapversion === MapRoomVersion.V1 &&
    !isOwner &&
    baseSave.type === BaseType.MAIN &&
    baseSave.mapversion === MapRoomVersion.V1;
  const attackAllowed =
    type === BaseMode.HELP
      ? false
      : canAttack(userSave, baseSave, mapversion) &&
        (!mr1Target ||
          (await mr1AttackVerdict(user.userid, userSave, baseSave.saveuserid, baseSave, getCurrentDateTime())).ok);

  let baseOwner;

  if (isOwner) {
    baseOwner = user;
  } else {
    baseOwner = await postgres.em.findOne(
      User,
      { userid: baseSave.userid },
      { fields: ["pic_square", "alliance_id"] }
    );
  }

  const avatar = baseOwner?.pic_square;
  let chattoken: string | undefined;
  let chatchannel: string | undefined;
  // The player's country room beside Global (owner 3 Nov 2026), when their
  // stored country has one; the chat server checks it again on join.
  let chatcountrychannel: string | null = null;

  if (isOwner) {
    chattoken = await getOrCreateChatToken(user.userid);
    chatchannel = isInferno ? INFERNO_CHAT_CHANNEL : getChatChannel(userSave.mapversion);
    chatcountrychannel = countryChannelFor(user.country);
  }

  const isOwnMainYard = isOwner && !isInferno;

  const ownerAllianceId = isInferno ? 0 : (baseOwner?.alliance_id ?? 0);
  const flaggedAlliances = ownerAllianceId ? [ownerAllianceId] : [];
  
  const stances = await findRelationships(user.alliance_id, flaggedAlliances);

  const alliance = isOwnMainYard ? await getAllianceData(user) : null;

  const relationship = isOwnMainYard
    ? EnumBaseRelationship.SELF
    : cellRelationship(user.alliance_id, ownerAllianceId, stances);

  // Hidden achievements (#392, `services/achievements/daily.ts`): the day's
  // first load of the player's own main yard counts a day on the login run
  // (Regular) and the friends held (Popular); opening someone else's yard to
  // look or help counts a yard visited today (Neighbourly). Each writes only
  // when there is something new, and never fails the load.
  if (type === BaseMode.BUILD && isOwner && baseSave.type === BaseType.MAIN) {
    await recordLogin(postgres.em, userSave);
  } else if (type === BaseMode.VIEW || type === BaseMode.HELP) {
    await recordVisit(postgres.em, userSave, baseSave);
  }

  // The account's paid achievement unlocks not yet shown, on the owner's
  // build-mode load, main yard or outpost (issue #204,
  // `docs/design/achievements.md` §9.3). The catch-up above evaluated them.
  const achievements = isOwner && !isInferno && type === BaseMode.BUILD ? unseenAchievements(user.save!) : [];

  const activeKinds = activeEventKinds(getCurrentDateTime());

  // Event coins on the owner's main-yard load (`services/events/eventCoins.ts`):
  // the purse for the HUD and the decorations shop, and a running weekend
  // event's check-in (`weekendCoins.ts`) for its Events card. Left out if the read
  // fails (a server before the migration): the client then shows none.
  const coins =
    isOwner && type === BaseMode.BUILD && baseSave.type === BaseType.MAIN
      ? await ownCoinsOnLoad(user.userid, getCurrentDateTime())
      : null;

  // The player's outpost names and pins (beta 7, `services/outposts/outpostLabels.ts`)
  // on the owner's build-mode load, main yard or outpost: the yard list and the HUD
  // title read them. Left out when there are none or the read fails.
  const outpostLabels =
    isOwner && !isInferno && type === BaseMode.BUILD ? await outpostLabelsOnLoad(() => postgres.em.fork(), user.userid) : null;

  // A local test server's `QUIET_LOGIN` (`config/QuietLoginConfig.ts`): the
  // owner's build-mode loads say so, and the web client leaves the pop-ups that
  // open by themselves on login shut. Never on a production server.
  const quietLogin = isOwner && type === BaseMode.BUILD && quietLoginOn();

  // The kinds of login tip that may show now (beta 13, `services/loginTip/loginTip.ts`),
  // on the own main yard: read off the row already loaded.
  const loginTips =
    isOwner && type === BaseMode.BUILD && baseSave.type === BaseType.MAIN && !quietLogin
      ? loginTipKinds(userSave, getCurrentDateTime())
      : [];

  const response: Record<string, unknown> = {
    ...filteredSave,
    relationship,
    canattack: attackAllowed,
    flags,
    worldsize: WORLD_SIZE,
    error: 0,
    id: filteredSave.basesaveid,
    storeitems: storeItems,
    tutorialstage: isTutorialEnabled,
    currenttime: getCurrentDateTime(),
    pic_square: avatar,
    // The seasonal events on now, by kind (`services/yard/season.ts`): the
    // web client dresses every yard for them (Halloween: dusky ground,
    // pumpkins). Left out when none is on.
    ...(activeKinds.length > 0 && { activeevents: activeKinds }),
    // Own main yard only: the yard's wave plugin reads this instead of asking; null with none on.
    ...(isOwner && type === BaseMode.BUILD && baseSave.type === BaseType.MAIN && {
      wave: await readWaveStatus(postgres.em, user.userid, getCurrentDateTime()),
      // Publication metadata is shared; the notice is one indexed lookup for this player.
      announcementMarker: await announcementMarker(postgres.em, new Date(getCurrentDateTime() * 1000)),
      moderationNotice: await pendingNotice(postgres.em, user.userid),
      // Krampus (patch 11.10): the Ice Throne fell and he is not claimed yet (the game claims him),
      // and "Krampus unlocked" not shown yet. One row by key.
      ...(await krampusLoadFields(user.userid)),
      // How new the player's saved Repeat plans are: a map holding older ones reads them again.
      ...(baseSave.mapversion === MapRoomVersion.V2 && { repeatstamp: await planStampOf(user.userid) }),
    }),
    // The weekend event on now and the next (`services/events/weekendSchedule.ts`):
    // the web client's banner, Friday pop-up and boosted prices and times.
    weekend: weekendState(weekendSettings(), getCurrentDateTime()),
    ...(coins && { eventcoins: coins.balance }),
    ...(coins?.checkin && { weekendcheckin: coins.checkin }),
    ...(outpostLabels && { outpostlabels: outpostLabels }),
    chatservers: [process.env.CHAT_WS_HOST!],
    ...((type === BaseMode.VIEW || type === BaseMode.HELP) && (await yardLive(baseSave, user.userid, filteredSave))),
    ...(type === BaseMode.HELP && { help: await helpBlockFor(user.userid, baseSave) }),
    ...(attackerLevel !== undefined && { attackerlevel: attackerLevel }),
    ...(lootExtras && { lootextras: lootExtras }),
    // Smart moving (beta 9): what moved, and what each yard in range houses
    // now, as the attack session recorded it, so the battle's army counts
    // the monsters that just moved in.
    ...(smartMoved && {
      smartmoved: {
        moves: smartMoved.moves,
        housed: (await readAttackSession(baseSave.basesaveid))?.entryHoused ?? {},
      },
    }),
    // The player's own level for the yard HUD (#192): their main save's, on
    // an outpost too, as the map shows it (`userCell.ts`).
    ...(isOwner &&
      !isInferno && {
        playerlevel: playerLevelOf(user.save!),
        playerpoints: playerPointsOf(user.save!),
      }),
    // The account's new-player tutorial summary on the owner's build-mode
    // load, main yard or outpost (issue #227, `services/onboarding/summary.ts`).
    // The column itself is server-only and never sent.
    ...(isOwner && !isInferno && type === BaseMode.BUILD && { onboarding: onboardingSummary(user.save!) }),
    ...(achievements.length > 0 && { achievements }),
    ...(loginTips.length > 0 && { logintip: loginTips }),
    ...(cellHeight !== undefined && { cellheight: cellHeight }),
    ...(landFeature !== 0 && { landfeature: landFeature }),
    ...(cellNeighbours !== undefined && { cellneighbours: cellNeighbours }),
    // Whether the player folded the outpost view's bonus panel: one choice
    // for every outpost (`user.outpost_bonus_collapsed`, owner 9 Dec 2026).
    ...(ownOutpostBuild && { outpostbonuscollapsed: user.outpost_bonus_collapsed === true }),
    ...(defenderForces && { defenderforces: defenderForces }),
    ...(championBrains && { attackerbrains: championBrains }),
    ...(championHealth && { attackerhealth: championHealth }),
    ...(attackerAcademy && { attackeracademy: attackerAcademy }),
    ...(attackerRanks && Object.keys(attackerRanks).length > 0 && { attackerranks: attackerRanks }),
    // The fling room the session holds (patch 10.1): the attack meter's "of",
    // and what the server judges every fling by. Absent: 2,250.
    ...(flingRoom !== undefined && { flingroom: flingRoom }),
    // The army the replay lets the attack fling (`fightableLog`). The map's copy
    // of it can be old (a Repeat just spent it), and the browser then fought with
    // monsters the replay left out, so the result was refused (26 Dec 2026).
    ...(attackerHoused && { attackerhoused: attackerHoused }),
    ...(completed && { completed }),
    ...(notifications !== undefined && { notifications }),
    // The Trojan Horse was just placed on this load (issue #324): the
    // client's one-time camera pan (design §3.1).
    ...(trojanNew && { trojanNew: true }),
    // The Christmas present waiting on the own yard (beta 13): who sent it and until when.
    ...(christmasGift && { christmasgift: { ...christmasGift, ...(giftNew && { new: true }) } }),
    // The Krallen Hunt's penalties not told yet: the yard's one-time notice.
    ...(krallenPenalties.length > 0 && { krallenpenalty: krallenPenalties.map(({ from, to }) => ({ from, to })) }),
    // Monster Madness clears paid on this load: the yard's "Crystal earned" pop-up.
    // The cave and Moloch's emergence (docs/design/inferno.md §3.2), with
    // `raised` when this load set its next raid going.
    ...(raidLanded && { raidresult: raidLanded }),
    ...(lastRaid !== undefined && { lastraid: lastRaid }),
    ...(emergence && { infernostate: infernoLoadState(emergence, baseSave, getCurrentDateTime(), underHall) }),
    // The Inferno monsters the main yard's HCC may hatch, id → Inferno Academy level.
    ...(infernoHatch && { infernohatch: infernoHatch }),
    // The Inferno monsters' Inferno levels and Infernal Lab ranks on the surface.
    ...(infernoAcademy && { infernoacademy: infernoAcademy }),
    // Frostmaw's Christmas chain, while its run is on: the storm and the
    // watcher this load played, and the watcher's footprints.
    ...(frostChain && { frostchain: frostChainLoadState(frostChain) }),
    // The everyday Wasteland's, in the same field, marked `everyday`.
    ...(everyday && { frostchain: everydayLoadState(everyday) }),
    ...(isOwner && {
      chatenabled: 1,
      chattoken,
      chatchannel,
      ...(chatcountrychannel && { chatcountrychannel, chatcountry: user.country }),
      // The one-time "Where are you playing from?" prompt, until it is answered or put off,
      // and the test server's `QUIET_LOGIN` (`loginPrompts.ts`).
      ...loginPromptFields({
        ownMainYard: isOwnMainYard,
        tutorialStage: Number(isTutorialEnabled),
        country: user.country,
        countryAsked: user.country_asked,
        quiet: quietLogin,
      }),
      ...(alliance && { alliancedata: alliance }),
    }),
  };

  if (isOwner && !isInferno && mapversion === MapRoomVersion.V3) {
    response.player = { buffs: { 2: totalResourceRate, 10: totalResourceCapacity } };
  }

  if (defenderReduction > 0) {
    response.player = { buffs: { 1: defenderReduction } };
  }

  if (type === BaseMode.ATTACK && mapversion === MapRoomVersion.V3) {
    if (totalStrongholdBonus > 0) response.attackingplayer = { buffs: { 5: totalStrongholdBonus } };
    if (totalDefenderStrongholdBonus > 0) response.defendingplayer = { buffs: { 6: totalDefenderStrongholdBonus } };
  }

  // The yard as this attack is served it, kept for the defender's replay of
  // it should the attack land (defence replays, #359): another account's Map
  // Room 2 main yard only. A failure is logged and the attack goes ahead.
  if (attacking && isDefenceReplayTarget(baseSave, user.userid)) {
    const { basesaveid, baseid: defenderBaseid, attackid } = baseSave;
    await keepDefenceReplayLoad(basesaveid, attackid, defenceReplayLoadOf(response)).catch((err) =>
      logger.error(`Defence replay load not kept for base ${defenderBaseid}: ${err}`)
    );
  }

  ctx.status = Status.OK;
  ctx.body = response;
};
