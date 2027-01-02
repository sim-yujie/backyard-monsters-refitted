import Router from "@koa/router";

import { logRequest } from "./middleware/logRequest.js";
import { apiVersion } from "./middleware/apiVersioning.js";
import { verifyUserAuth, verifyAccountStatus } from "./middleware/auth.js";
import { verifyApiConsumer } from "./middleware/apiConsumer.js";
import {
  changeUsernameLimiter,
  getAreaLimiter,
  attackLogsLimiter,
  sightLimiter,
  loginLimiter,
  forgotPasswordEmailLimiter,
  forgotPasswordIpLimiter,
  resetPasswordLimiter,
  publicReadLimiter,
  registerLimiter,
  allianceInviteLimiter,
  allianceJoinRequestLimiter,
  searchAlliancesLimiter,
  snapshotLimiter,
  alliancesLimiter,
  terrainLimiter,
  takeoverQuoteLimiter,
  autoAttackLimiter,
  autoAttackQueueLimiter,
  autoAttackPlanLimiter,
  ownArmiesLimiter,
  defencesLimiter,
  leaderboardLimiter,
  botCheckReadLimiter,
  turnstileLimiter,
  botCheckAnswerLimiter,
  chatReportLimiter,
  playerMailLimiter,
  truceRequestLimiter,
  mailTruceRequestLimiter,
  threadReportLimiter,
  allianceCreateEditLimiter,
  bugReportLimiter,
  clientErrorLimiter,
  clientTimingLimiter,
  announcementsLimiter,
  announcementImageLimiter,
  profileReadLimiter,
  profileWriteLimiter,
  showcaseLimiter,
  photoUploadLimiter,
  photoReportLimiter,
  profilePhotoLimiter,
  outpostLabelLimiter,
  blueprintCreateLimiter,
  blueprintWriteLimiter,
  blueprintReadLimiter,
  conversationLimiter,
  mailStatusLimiter,
  modReportsLimiter,
  mailFindPlayerLimiter,
  waveReadLimiter,
  waveNextLimiter,
  waveSurrenderLimiter,
  waveAnswerLimiter,
  frostSeenLimiter,
  loginTipLimiter,
  serviceKeyLimiter,
} from "./middleware/rateLimiters.js";
import { Status } from "./enums/StatusCodes.js";

import { supportedLangs } from "./controllers/supportedLangs.js";
import { publicPlayerCount } from "./controllers/publicPlayerCount.js";

import { login } from "./controllers/auth/login.js";
import { maintenanceStatus } from "./controllers/auth/maintenanceStatus.js";
import { logout } from "./controllers/auth/logout.js";
import { register } from "./controllers/auth/register.js";
import { signUpOptions } from "./controllers/auth/signUpOptions.js";
import { forgotPassword } from "./controllers/auth/forgotPassword.js";
import { resetPassword } from "./controllers/auth/resetPassword.js";
import { changeUsername } from "./controllers/auth/changeUsername.js";
import { getAccount } from "./controllers/auth/getAccount.js";
import { updateSettings } from "./controllers/auth/updateSettings.js";
import { getSoundSettings, updateSoundSettings } from "./controllers/auth/soundSettings.js";
import { reportLook } from "./controllers/auth/lookReport.js";
import { setAvatar } from "./controllers/auth/setAvatar.js";

import { baseLoad } from "./controllers/base/load/baseLoad.js";
import { baseSave } from "./controllers/base/save/baseSave.js";
import { updateSaved } from "./controllers/base/save/updateSaved.js";
import { attackCheckpoint } from "./controllers/base/attackCheckpoint.js";
import { leaveAttackRoute } from "./controllers/base/leaveAttack.js";
import { migrateBase } from "./controllers/maproom/v2/migrateBase.js";
import { randomMove } from "./controllers/maproom/v2/randomMove.js";
import { migrateToFriend, rejectMigrateToFriend } from "./controllers/maproom/v2/migrateToFriend.js";

import { getNewMap } from "./controllers/maproom/getNewMap.js";
import { setMapVersion } from "./controllers/maproom/setMapVersion.js";
import { infernoState, korathSeen } from "./controllers/inferno/infernoState.js";
import { infernoAttackStart } from "./controllers/inferno/descentAttack.js";
import { infernoLoad } from "./controllers/inferno/infernoLoad.js";
import { infernoTransferAction } from "./controllers/inferno/transfer.js";
import { infernoMap } from "./controllers/inferno/infernoMap.js";
import { infernoNeighbours } from "./controllers/inferno/infernoNeighbours.js";
import { infernoView } from "./controllers/inferno/infernoView.js";
import { infernoPit } from "./controllers/inferno/pitState.js";
import { wastelandDevAttack, wastelandHelp, wastelandHelpedSeen, wastelandState, wastelandThanksSeen } from "./controllers/wasteland/wasteland.js";
import { wastelandAnswer, wastelandAttackStart, wastelandYardView } from "./controllers/wasteland/wastelandAttack.js";
import { loginTipClaim, loginTipQuiet, loginTipShown } from "./controllers/loginTip/loginTip.js";
import { krampusNoticeSeen } from "./controllers/wasteland/krampusNotice.js";
import { everydayWastelandGone } from "./controllers/wasteland/everydayWasteland.js";
import { yardRoute } from "./controllers/yard/yardRoute.js";
import { hccPeek } from "./controllers/yard/hccPeek.js";
import { getNeighbours } from "./controllers/maproom/getNeighbours.js";
import { getMapRoom1 } from "./controllers/maproom/getMapRoom1.js";
import { presence, stayProtected } from "./controllers/maproom/presence.js";
import { waveAnswerController, waveNextController, waveStatusController, waveSurrenderController } from "./controllers/events/waveEvents.js";
import { raidDevDue, raidDevFrostChain, raidDevGift, raidDevTrojan, raidEngage, raidFinish, raidFrequency, raidGift, raidPrepare, raidStart, raidTrojan } from "./controllers/raid/raid.js";
import { raidFrostChainSeen } from "./controllers/raid/frostChainSeen.js";
import { botCheck, botCheckAnswer, botCheckForce, devCheckEnabled } from "./controllers/maproom/botCheck.js";
import { turnstileReport, turnstileStatus } from "./controllers/maproom/turnstileCheck.js";

import { getArea, getAreas } from "./controllers/maproom/v2/getArea.js";
import { areaGate } from "./middleware/areaGate.js";
import { getSight } from "./controllers/maproom/v2/getSight.js";
import { getSnapshot } from "./controllers/maproom/v2/bulk/getSnapshot.js";
import { getTerrain } from "./controllers/maproom/v2/bulk/getTerrain.js";
import { getAlliances } from "./controllers/maproom/v2/bulk/getAlliances.js";
import { takeoverCell } from "./controllers/maproom/v2/takeoverCell.js";
import { declineTakeover } from "./controllers/maproom/v2/declineTakeover.js";
import { takeoverQuote } from "./controllers/maproom/v2/takeoverQuote.js";
import { autoAttack, autoAttackPlan, autoAttackQueue, autoAttackReplay, repeatPlans, smartMove } from "./controllers/maproom/v2/autoAttack.js";
import { transferMonsters } from "./controllers/maproom/v2/transferMonsters.js";
import { transferBatch } from "./controllers/maproom/v2/transferBatch.js";
import { ownArmies } from "./controllers/maproom/v2/ownArmies.js";
import { saveBookmarks } from "./controllers/maproom/v2/saveBookmarks.js";


import { getMessageTargets } from "./controllers/mail/getMessageTargets.js";
import { getMessageThreads } from "./controllers/mail/getMessageThreads.js";
import { getMessageThread } from "./controllers/mail/getMessageThread.js";
import { getAttacks, getConversation, getConversations, reportPlayerMessage } from "./controllers/mail/conversations.js";
import { sendMessage } from "./controllers/mail/sendMessage.js";
import { requestTruce } from "./controllers/mail/requestTruce.js";
import { reportMessageThread } from "./controllers/mail/reportMessageThread.js";
import { findMailPlayer, getMailStatus } from "./controllers/mail/mailStatus.js";

import { getTemplates } from "./controllers/yardplanner/getTemplates.js";
import { saveTemplate } from "./controllers/yardplanner/saveTemplate.js";
import { getLayouts } from "./controllers/yardplanner/getLayouts.js";
import { saveLayout } from "./controllers/yardplanner/saveLayout.js";
import { deleteLayout } from "./controllers/yardplanner/deleteLayout.js";
import { applyLayout } from "./controllers/yardplanner/applyLayout.js";
import { upgradeWalls } from "./controllers/yardplanner/upgradeWalls.js";
import { rearmTraps } from "./controllers/yardplanner/rearmTraps.js";
import { layoutRoute } from "./controllers/yardplanner/layoutRoute.js";
import { yardRoutes } from "./controllers/yard/index.js";
import { registerTribeEditorRoutes } from "./controllers/tribeEditor/tribeEditor.js";
import { registerPitTestRoutes } from "./controllers/pitTest/pitTest.js";
import {
  getNotifications,
  getUnreadNotifications,
  readAllNotifications,
  readNotification,
} from "./controllers/notifications/routes.js";
import { chatPlayerYard, reportChatMessage } from "./controllers/chat/routes.js";
import { getModerationNotice, seeModerationNotice } from "./controllers/moderation/notice.js";
import { getDefenceReplay, getDefences } from "./controllers/defences/routes.js";
import { mountFriendsRoutes } from "./controllers/friends/routes.js";
import { mountBaiterRoutes } from "./controllers/baiter/routes.js";
import { mountDiscordLinkRoutes } from "./controllers/discordLink/routes.js";
import { mountRadioRoutes } from "./controllers/radio/routes.js";
import { mountEventsRoutes } from "./controllers/events/routes.js";
import { mountSupportRoutes } from "./controllers/support/routes.js";
import { adminOnly, moderationEffects, mountAdminRoutes } from "./controllers/admin/routes.js";
import { mountServiceRoutes } from "./controllers/service/routes.js";
import { mountModReportsRoutes } from "./controllers/moderator/routes.js";
import { removeChatLine, removeRecentChatLines } from "./services/chat/removeChatLines.js";
import { mountAnnouncementRoutes } from "./controllers/announcements/routes.js";
import { mountServerFundRoutes } from "./controllers/serverFund/routes.js";
import { mountProfileRoutes } from "./controllers/profile/routes.js";
import { mountOutpostLabelRoutes } from "./controllers/outposts/labelRoutes.js";
import { mountBlueprintRoutes } from "./controllers/yardplanner/blueprintRoutes.js";
import { infernoConfig } from "./config/InfernoConfig.js";
import { sharedWordFilter } from "./services/chat/badWords.js";
import { postgres, redis } from "./server.js";
import { clientErrors, guestClientErrors } from "./controllers/errors/clientErrors.js";
import { clientTiming } from "./controllers/maproom/clientTiming.js";

import { getAvailableWorlds } from "./controllers/leaderboards/getAvailableWorlds.js";
import { getLeaderboards } from "./controllers/leaderboards/getLeaderboards.js";
import { getEmpireBoard } from "./controllers/leaderboards/getEmpireBoard.js";
import { getFameBoard } from "./controllers/leaderboards/getFameBoard.js";
import { getAttackLogs } from "./controllers/attacklogs/getAttackLogs.js";


import { createAlliance } from "./controllers/alliance/createAlliance.js";
import { editAlliance } from "./controllers/alliance/editAlliance.js";
import { changeAllianceType } from "./controllers/alliance/changeAllianceType.js";
import { leaveAlliance } from "./controllers/alliance/leaveAlliance.js";
import { myAlliance } from "./controllers/alliance/myAlliance.js";
import { searchAlliances } from "./controllers/alliance/searchAlliances.js";
import { myAllianceMembers } from "./controllers/alliance/myAllianceMembers.js";
import { suggestedMembers } from "./controllers/alliance/suggestedMembers.js";
import { requestJoin } from "./controllers/alliance/requestJoin.js";
import { inviteUser } from "./controllers/alliance/inviteUser.js";
import { changeInviteStatus } from "./controllers/alliance/changeInviteStatus.js";
import { getMessages } from "./controllers/alliance/getMessages.js";
import { deleteMessages } from "./controllers/alliance/deleteMessages.js";
import { kickMember } from "./controllers/alliance/kickMember.js";
import { promoteMember } from "./controllers/alliance/promoteMember.js";
import { setMemberRank } from "./controllers/alliance/setMemberRank.js";
import { takeOverAlliance } from "./controllers/alliance/takeOverAlliance.js";
import { renameAllianceController } from "./controllers/alliance/renameAlliance.js";
import { reportAllianceController } from "./controllers/alliance/reportAlliance.js";
import { changeRelationship } from "./controllers/alliance/changeRelationship.js";
import {
  lightStarController,
  removeGoalController,
  setGoalController,
  suggestStarController,
  territoryController,
  allianceNewsController,
} from "./controllers/alliance/allianceProgress.js";
import {
  tradePostController,
  tradeCancelController,
  tradeAcceptController,
  tradeViewController,
} from "./controllers/alliance/trade.js";
import { tradeSwitchGate } from "./services/alliance/tradeSwitch.js";
import { submitBugReportController, submitGuestBugReportController } from "./controllers/bugReports/submitBugReport.js";

const router = new Router();

/**  ────────────────────────────────────────────────
* 📦 General
* ──────────────────────────────────────────────── */
router.get("/connection", (ctx) => (ctx.status = Status.OK));
router.get("/public/player-count", publicPlayerCount);

/**  ────────────────────────────────────────────────
* 📦 Auth
* ──────────────────────────────────────────────── */
router.post("/api/:apiVersion/player/getinfo", apiVersion, loginLimiter, logRequest, login);
router.post("/api/:apiVersion/player/logout", apiVersion, verifyUserAuth, logRequest, logout);
router.post("/api/:apiVersion/player/register", apiVersion, registerLimiter, logRequest, register);
router.get("/api/:apiVersion/player/signupoptions", apiVersion, signUpOptions);
router.post("/api/:apiVersion/player/forgotPassword", apiVersion, forgotPasswordIpLimiter, forgotPasswordEmailLimiter, forgotPassword);
router.post("/api/:apiVersion/player/reset-password", resetPasswordLimiter, resetPassword);
router.get("/api/:apiVersion/supportedLangs", apiVersion, logRequest, supportedLangs);
// The maintenance switch, for the sign-in screen and a game without chat (`controllers/auth/maintenanceStatus.ts`).
router.get("/api/:apiVersion/maintenance", apiVersion, maintenanceStatus);
router.get("/api/:apiVersion/player/account", apiVersion, verifyUserAuth, getAccount);
router.post("/api/:apiVersion/player/changeusername", apiVersion, verifyUserAuth, changeUsernameLimiter, logRequest, changeUsername);
router.post("/api/:apiVersion/player/settings", apiVersion, verifyUserAuth, logRequest, updateSettings);
// The music and effects switches, saved with the main yard (beta.5, `services/sound/soundSettings.ts`).
router.get("/api/:apiVersion/player/sound", apiVersion, verifyUserAuth, getSoundSettings);
router.post("/api/:apiVersion/player/sound", apiVersion, verifyUserAuth, logRequest, updateSoundSettings);
// Which look the player uses (Modern/Classic and the rest), for the owner's dashboard (`services/user/lookReport.ts`).
router.post("/api/:apiVersion/player/look", apiVersion, verifyUserAuth, reportLook);
router.post("/api/:apiVersion/player/avatar", apiVersion, verifyUserAuth, logRequest, setAvatar);

/**  ────────────────────────────────────────────────
* 📦 Base
* ──────────────────────────────────────────────── */
router.post("/base/load", verifyUserAuth, logRequest, baseLoad);
router.post("/base/save", verifyUserAuth, logRequest, baseSave);
router.post("/base/updatesaved", verifyUserAuth, logRequest, updateSaved);
router.post("/base/migrate", verifyUserAuth, verifyAccountStatus, logRequest, migrateBase);
// An invitation to move onto another player's outpost, answered (#205; Flash's `MapRoom.as:263`, `:337`).
router.post("/base/migratetofriend", verifyUserAuth, verifyAccountStatus, logRequest, migrateToFriend);
router.post("/base/rejectmigratetofriend", verifyUserAuth, verifyAccountStatus, logRequest, rejectMigrateToFriend);
// Every few seconds during a web attack, so it is not echoed by logRequest (issue #138).
router.post("/base/checkpoint", verifyUserAuth, attackCheckpoint);
// The attack page left with no result to save: its yard is free at once.
router.post("/base/leave", verifyUserAuth, leaveAttackRoute);

/**  ────────────────────────────────────────────────
* 📦 Map Room 1 / Inferno
* ──────────────────────────────────────────────── */
router.post("/api/:apiVersion/bm/getnewmap", apiVersion, verifyUserAuth, logRequest, getNewMap);
router.post("/api/:apiVersion/bm/base/load", apiVersion, verifyUserAuth, logRequest, baseLoad);
router.post("/api/:apiVersion/bm/base/updatesaved", verifyUserAuth, logRequest, updateSaved);
router.post("/api/:apiVersion/bm/neighbours/get", apiVersion, verifyUserAuth, logRequest, getNeighbours);
// The new Inferno (docs/design/inferno.md §3.2), refused while `infernoConfig.enabled` is off.
router.get("/api/:apiVersion/bm/inferno/state", apiVersion, verifyUserAuth, verifyAccountStatus, infernoState);
router.post("/api/:apiVersion/bm/inferno/korath/seen", apiVersion, verifyUserAuth, verifyAccountStatus, logRequest, korathSeen);
// "Krampus unlocked" shown (patch 11.10, the Ice Throne's prize): the main yard's load stops asking for it.
router.post("/api/:apiVersion/bm/wasteland/krampus/seen", apiVersion, verifyUserAuth, frostSeenLimiter, logRequest, krampusNoticeSeen);
// The login tip (beta 13): about to open, and on the screen.
router.post("/api/:apiVersion/bm/login-tip/claim", apiVersion, verifyUserAuth, loginTipLimiter, logRequest, loginTipClaim);
router.post("/api/:apiVersion/bm/login-tip/shown", apiVersion, verifyUserAuth, loginTipLimiter, logRequest, loginTipShown);
router.post("/api/:apiVersion/bm/login-tip/quiet", apiVersion, verifyUserAuth, loginTipLimiter, logRequest, loginTipQuiet);
router.post("/api/:apiVersion/bm/inferno/attack/start", apiVersion, verifyUserAuth, verifyAccountStatus, logRequest, infernoAttackStart);
router.get("/api/:apiVersion/bm/inferno/map", apiVersion, verifyUserAuth, verifyAccountStatus, infernoMap);
router.get("/api/:apiVersion/bm/inferno/neighbours", apiVersion, verifyUserAuth, verifyAccountStatus, infernoNeighbours);
router.get("/api/:apiVersion/bm/inferno/pit", apiVersion, verifyUserAuth, verifyAccountStatus, infernoPit);
router.post("/api/:apiVersion/bm/inferno/view", apiVersion, verifyUserAuth, verifyAccountStatus, infernoView);
router.post("/api/:apiVersion/bm/inferno/load", apiVersion, verifyUserAuth, verifyAccountStatus, infernoLoad);
router.post("/api/:apiVersion/bm/inferno/transfer", apiVersion, verifyUserAuth, verifyAccountStatus, logRequest, yardRoute(infernoTransferAction));
// The web client's Map Room 1 screen (issue #132); re-read while the map is open, so not echoed by logRequest.
router.get("/api/:apiVersion/bm/maproom1", apiVersion, verifyUserAuth, getMapRoom1);
// The web client's presence ping (#242), every 30 s while its tab is visible, so not echoed by logRequest.
router.post("/api/:apiVersion/bm/presence", apiVersion, verifyUserAuth, presence);
// The "Stay protected?" tap (#275): a real game action, unlike the ping.
router.post("/api/:apiVersion/bm/presence/stay", apiVersion, verifyUserAuth, logRequest, stayProtected);
// The in-game check (#273): the one waiting, and a tap on it (a real action when right).
router.post("/api/:apiVersion/bm/presence/check", apiVersion, verifyUserAuth, botCheckReadLimiter, logRequest, botCheck);
router.post("/api/:apiVersion/bm/presence/check/answer", apiVersion, verifyUserAuth, botCheckAnswerLimiter, logRequest, botCheckAnswer);
// DEV only, never mounted in production: asks the caller for a check now.
if (devCheckEnabled()) {
  router.post("/api/:apiVersion/bm/presence/check/dev", apiVersion, verifyUserAuth, botCheckReadLimiter, logRequest, botCheckForce);
}
// The invisible Turnstile check (record only): the switch, and one token report at sign-in and every 30 min.
router.post("/api/:apiVersion/bm/presence/turnstile/status", apiVersion, verifyUserAuth, turnstileLimiter, turnstileStatus);
router.post("/api/:apiVersion/bm/presence/turnstile", apiVersion, verifyUserAuth, turnstileLimiter, turnstileReport);
// A wild monster raid on the player's yard (#226): the ping opens one; these answer it.
router.post("/api/:apiVersion/bm/raid/engage", apiVersion, verifyUserAuth, logRequest, raidEngage);
router.post("/api/:apiVersion/bm/raid/prepare", apiVersion, verifyUserAuth, logRequest, raidPrepare);
router.post("/api/:apiVersion/bm/raid/start", apiVersion, verifyUserAuth, logRequest, raidStart);
// The Trojan Horse's spring (#306 WP3): no warning, opens the fight at once; its own fight lands through `finish` above.
router.post("/api/:apiVersion/bm/raid/trojan", apiVersion, verifyUserAuth, logRequest, raidTrojan);
// The Christmas present (beta 13): unwrapped as the horse is sprung.
router.post("/api/:apiVersion/bm/raid/gift", apiVersion, verifyUserAuth, logRequest, raidGift);
router.post("/api/:apiVersion/bm/raid/finish", apiVersion, verifyUserAuth, logRequest, raidFinish);
// Wave events (beta 10, Wild Monster Invasion): the event on now, and "Next wave"; a wave lands through `finish` above.
router.get("/api/:apiVersion/bm/events/wave", apiVersion, verifyUserAuth, waveReadLimiter, waveStatusController);
router.post("/api/:apiVersion/bm/events/wave/next", apiVersion, verifyUserAuth, waveNextLimiter, logRequest, waveNextController);
router.post("/api/:apiVersion/bm/events/wave/surrender", apiVersion, verifyUserAuth, waveSurrenderLimiter, logRequest, waveSurrenderController);
router.post("/api/:apiVersion/bm/events/wave/answer", apiVersion, verifyUserAuth, waveAnswerLimiter, logRequest, waveAnswerController);
router.post("/api/:apiVersion/bm/raid/frequency", apiVersion, verifyUserAuth, logRequest, raidFrequency);
// Frostmaw's scene seen (patch 11.1): its watchers faded in, so it does not come back on any device.
router.post("/api/:apiVersion/bm/raid/frostchain/seen", apiVersion, verifyUserAuth, frostSeenLimiter, logRequest, raidFrostChainSeen);
// DEV only, never mounted in production: the next raid is due now.
if (devCheckEnabled()) {
  router.post("/api/:apiVersion/bm/raid/dev/due", apiVersion, verifyUserAuth, logRequest, raidDevDue);
}
// DEV only, never mounted in production: Frostmaw's Christmas chain fast-forwarded.
if (devCheckEnabled()) {
  router.post("/api/:apiVersion/bm/raid/dev/frostchain", apiVersion, verifyUserAuth, logRequest, raidDevFrostChain);
}
// The Frozen Wasteland (Frostmaw, `services/wasteland/`): the map screen and Call for help.
router.get("/api/:apiVersion/bm/wasteland/state", apiVersion, verifyUserAuth, verifyAccountStatus, wastelandState);
router.post("/api/:apiVersion/bm/wasteland/help", apiVersion, verifyUserAuth, verifyAccountStatus, logRequest, wastelandHelp);
// Who helped (patch 11.9): the caller's note shown, so it does not come back on another device.
router.post("/api/:apiVersion/bm/wasteland/helped/seen", apiVersion, verifyUserAuth, frostSeenLimiter, logRequest, wastelandHelpedSeen);
// The helper's thank-you note shown (patch 11.10), likewise.
router.post("/api/:apiVersion/bm/wasteland/thanks/seen", apiVersion, verifyUserAuth, frostSeenLimiter, logRequest, wastelandThanksSeen);
// The everyday Wasteland's portal is gone under the snow (`controllers/wasteland/everydayWasteland.ts`).
router.post("/api/:apiVersion/bm/wasteland/everyday/gone", apiVersion, verifyUserAuth, frostSeenLimiter, logRequest, everydayWastelandGone);
// Its attacks: the start (`controllers/wasteland/wastelandAttack.ts`); `/base/save` lands them (`wastelandLanding.ts`).
router.post("/api/:apiVersion/bm/wasteland/attack/start", apiVersion, verifyUserAuth, verifyAccountStatus, logRequest, wastelandAttackStart);
// The player's answer to Frostmaw after a landed attack (owner, 13 Dec 2026): trash talk makes the next yard angry.
router.post("/api/:apiVersion/bm/wasteland/answer", apiVersion, verifyUserAuth, verifyAccountStatus, logRequest, wastelandAnswer);
// A yard's View (owner, 12 Dec 2026): the yard as the next attack would find it, to look at only; reads only.
router.get("/api/:apiVersion/bm/wasteland/view", apiVersion, verifyUserAuth, verifyAccountStatus, wastelandYardView);
// DEV only, never mounted in production: a stand-in Wasteland attack until the fight's own route exists.
if (devCheckEnabled()) {
  router.post("/api/:apiVersion/bm/wasteland/dev/attack", apiVersion, verifyUserAuth, logRequest, wastelandDevAttack);
}
// DEV only, never mounted in production: a Trojan Horse now (#324).
if (devCheckEnabled()) {
  router.post("/api/:apiVersion/bm/raid/dev/trojan", apiVersion, verifyUserAuth, logRequest, raidDevTrojan);
}
// DEV only, never mounted in production: a Christmas present now (beta 13).
if (devCheckEnabled()) {
  router.post("/api/:apiVersion/bm/raid/dev/gift", apiVersion, verifyUserAuth, logRequest, raidDevGift);
}

/**  ────────────────────────────────────────────────
* 📦 Map Room 2
* ──────────────────────────────────────────────── */
router.post("/worldmapv2/getarea", areaGate(), verifyUserAuth, verifyAccountStatus, getAreaLimiter, logRequest, getArea);
// Several zones in one call: the live map's re-asks (beta 9). Same budget as getarea, and the same back-pressure,
// which comes first so a "busy" answer costs no sign-in query.
router.post("/worldmapv2/getareas", areaGate(), verifyUserAuth, verifyAccountStatus, getAreaLimiter, logRequest, getAreas);
router.post("/worldmapv2/sight", verifyUserAuth, verifyAccountStatus, sightLimiter, logRequest, getSight);
router.get("/worldmapv2/terrain", verifyApiConsumer, terrainLimiter, logRequest, getTerrain);
router.get("/worldmapv2/snapshot", verifyApiConsumer, snapshotLimiter, logRequest, getSnapshot);
router.get("/worldmapv2/alliances", verifyApiConsumer, alliancesLimiter, logRequest, getAlliances);
router.post("/worldmapv2/setmapversion", verifyUserAuth, logRequest, setMapVersion);
router.post("/worldmapv2/takeoverCell", verifyUserAuth, verifyAccountStatus, logRequest, takeoverCell);
router.post("/worldmapv2/takeoverquote", verifyUserAuth, verifyAccountStatus, takeoverQuoteLimiter, logRequest, takeoverQuote);
router.post("/worldmapv2/declinetakeover", verifyUserAuth, verifyAccountStatus, logRequest, declineTakeover);
router.post("/worldmapv2/randommove", verifyUserAuth, verifyAccountStatus, logRequest, randomMove);
// Auto-attack on a wild monster camp (#221): the plan, the attack, and its replay for Watch.
router.post("/worldmapv2/autoattackplan", verifyUserAuth, verifyAccountStatus, autoAttackPlanLimiter, logRequest, autoAttackPlan);
// Every saved plan at once, for the map to keep: one ask a session.
router.get("/worldmapv2/repeatplans", verifyUserAuth, verifyAccountStatus, autoAttackPlanLimiter, logRequest, repeatPlans);
router.post("/worldmapv2/smartmove", verifyUserAuth, verifyAccountStatus, autoAttackPlanLimiter, logRequest, smartMove);
router.post("/worldmapv2/autoattack", verifyUserAuth, verifyAccountStatus, autoAttackLimiter, logRequest, autoAttack);
router.get("/worldmapv2/autoattackreplay", verifyUserAuth, verifyAccountStatus, autoAttackPlanLimiter, autoAttackReplay);
// Patch 9.1: the player's place in the battle line while their Repeat attack waits.
router.get("/worldmapv2/autoattackqueue", verifyUserAuth, autoAttackQueueLimiter, autoAttackQueue);
router.post("/worldmapv2/transferassets", verifyUserAuth, verifyAccountStatus, logRequest, transferMonsters);
// The world map's move tray (beta 9 #7): every own yard's army, and one move of several pairs.
router.post("/worldmapv2/ownarmies", verifyUserAuth, verifyAccountStatus, ownArmiesLimiter, logRequest, ownArmies);
router.post("/worldmapv2/transferbatch", verifyUserAuth, verifyAccountStatus, logRequest, transferBatch);
router.post("/api/:apiVersion/player/savebookmarks", apiVersion, verifyUserAuth, verifyAccountStatus, logRequest, saveBookmarks);

/**  ────────────────────────────────────────────────
* 📦 Map Room 3
* ──────────────────────────────────────────────── */
// None of it is mounted (security audit 2026-10-29, C1 and M2): the web client
// never had Map Room 3, which took an attack's cost and result from the client,
// and `/worldmapv3/relocate` moved any player off their Map Room 2 world for
// free. `setmapversion` refuses version 3 on the Map Room 2 route above.

/**  ────────────────────────────────────────────────
* 📦 Mail
* ──────────────────────────────────────────────── */
router.get("/api/:apiVersion/player/getmessagetargets", apiVersion, verifyUserAuth, logRequest, getMessageTargets);
router.get("/api/:apiVersion/player/getmessagethreads", apiVersion, verifyUserAuth, logRequest, getMessageThreads);
router.post("/api/:apiVersion/player/getmessagethread", apiVersion, verifyUserAuth, logRequest, getMessageThread);
router.post("/api/:apiVersion/player/sendmessage", apiVersion, verifyUserAuth, playerMailLimiter, mailTruceRequestLimiter, logRequest, sendMessage);
router.post("/api/:apiVersion/player/requesttruce", apiVersion, verifyUserAuth, truceRequestLimiter, logRequest, requestTruce);
router.post("/api/:apiVersion/player/reportmessage", apiVersion, verifyUserAuth, chatReportLimiter, logRequest, reportPlayerMessage);
router.post("/api/:apiVersion/player/reportmessagethread", apiVersion, verifyUserAuth, threadReportLimiter, logRequest, reportMessageThread);
// Live mail (owner, beta 7): the game's check on a chat nudge or every so
// often (not logged: it is frequent), and a moderator's find-any-player.
router.get("/api/:apiVersion/player/mailstatus", apiVersion, verifyUserAuth, mailStatusLimiter, getMailStatus);
// The chat's Messages tab and the Notice Board's "See all attacks" (beta 13, `controllers/mail/conversations.ts`).
router.get("/api/:apiVersion/player/conversations", apiVersion, verifyUserAuth, conversationLimiter, getConversations);
router.post("/api/:apiVersion/player/conversation", apiVersion, verifyUserAuth, conversationLimiter, getConversation);
router.get("/api/:apiVersion/player/attacks", apiVersion, verifyUserAuth, conversationLimiter, getAttacks);
router.post("/api/:apiVersion/player/mail/findplayer", apiVersion, verifyUserAuth, mailFindPlayerLimiter, logRequest, findMailPlayer);

/**  ────────────────────────────────────────────────
* 📦 Yard Planner
* ──────────────────────────────────────────────── */
router.get("/api/:apiVersion/bm/yardplanner/layouts", apiVersion, verifyUserAuth, logRequest, layoutRoute(getLayouts));
router.put("/api/:apiVersion/bm/yardplanner/layouts/:slot", apiVersion, verifyUserAuth, logRequest, layoutRoute(saveLayout));
router.delete("/api/:apiVersion/bm/yardplanner/layouts/:slot", apiVersion, verifyUserAuth, logRequest, layoutRoute(deleteLayout));
router.post("/api/:apiVersion/bm/yardplanner/apply", apiVersion, verifyUserAuth, logRequest, layoutRoute(applyLayout));
router.post("/api/:apiVersion/bm/yardplanner/walls/upgrade", apiVersion, verifyUserAuth, logRequest, layoutRoute(upgradeWalls));
router.post("/api/:apiVersion/bm/yardplanner/traps/rearm", apiVersion, verifyUserAuth, logRequest, layoutRoute(rearmTraps));

// Deprecated aliases for the Flash client. `deletetemplate` is the route it has
// always called and the server never implemented (`BasePlannerService.as:64-67`).
router.get("/api/:apiVersion/bm/yardplanner/gettemplates", apiVersion, verifyUserAuth, logRequest, getTemplates);
router.post("/api/:apiVersion/bm/yardplanner/savetemplate", apiVersion, verifyUserAuth, logRequest, layoutRoute(saveTemplate));
router.post("/api/:apiVersion/bm/yardplanner/deletetemplate", apiVersion, verifyUserAuth, logRequest, layoutRoute(deleteLayout));

/**  ────────────────────────────────────────────────
* 📦 Yard actions (server-authoritative, `controllers/yard/index.ts`)
* ──────────────────────────────────────────────── */
for (const { path, controller, limiter } of yardRoutes) {
  if (limiter) {
    router.post(`/api/:apiVersion/bm/yard/${path}`, apiVersion, verifyUserAuth, limiter, logRequest, controller);
  } else {
    router.post(`/api/:apiVersion/bm/yard/${path}`, apiVersion, verifyUserAuth, logRequest, controller);
  }
}
// The level 3 HCC's read-only look at a few outposts for its yard switcher (patch 10.1, `services/yard/hccPeek.ts`).
router.post("/api/:apiVersion/bm/hcc/peek", apiVersion, verifyUserAuth, logRequest, hccPeek);

/**  ────────────────────────────────────────────────
* 🛠️ Tribe yard editor (LOCAL servers only: `TRIBE_EDITOR=on` with `ENV=local`
*    and no production `NODE_ENV`, `config/TribeEditorConfig.ts`). Off, its
*    routes are not registered at all, so they answer 404.
* ──────────────────────────────────────────────── */
registerTribeEditorRoutes(router);

/**  ────────────────────────────────────────────────
* 🧪 The Pit test page (LOCAL servers only: `PIT_PLAYTEST=on` with `ENV=local`
*    and no production `NODE_ENV`, `config/PitTestConfig.ts`). Off, its
*    routes are not registered at all, so they answer 404.
* ──────────────────────────────────────────────── */
registerPitTestRoutes(router);

/**  ────────────────────────────────────────────────
* 📦 Notifications (the yard's bell, issue #257, `controllers/notifications/notifications.ts`)
* ──────────────────────────────────────────────── */
router.get("/api/:apiVersion/bm/notifications", apiVersion, verifyUserAuth, getNotifications);
router.get("/api/:apiVersion/bm/notifications/unread", apiVersion, verifyUserAuth, getUnreadNotifications);
router.post("/api/:apiVersion/bm/notifications/read", apiVersion, verifyUserAuth, logRequest, readNotification);
router.post("/api/:apiVersion/bm/notifications/readall", apiVersion, verifyUserAuth, logRequest, readAllNotifications);

/**  ────────────────────────────────────────────────
* 📦 Chat box (the web client's world chat, issue #282, `controllers/chat/chat.ts`)
* ──────────────────────────────────────────────── */
router.post("/api/:apiVersion/bm/chat/report", apiVersion, verifyUserAuth, chatReportLimiter, logRequest, reportChatMessage);
router.get("/api/:apiVersion/bm/chat/yard", apiVersion, verifyUserAuth, chatPlayerYard);

/**  ────────────────────────────────────────────────
* 📦 A warning or chat mute from the game team, as the yard's pop-up (`controllers/moderation/notice.ts`)
* ──────────────────────────────────────────────── */
router.get("/api/:apiVersion/bm/moderation/notice", apiVersion, verifyUserAuth, getModerationNotice);
router.post("/api/:apiVersion/bm/moderation/notice/:id/seen", apiVersion, verifyUserAuth, seeModerationNotice);

/**  ────────────────────────────────────────────────
* 📦 Defences: attacks on the player's Map Room 2 main yard and their replays
*    (issue #360, `controllers/defences/defences.ts`). The caller's own only.
* ──────────────────────────────────────────────── */
router.get("/api/:apiVersion/defences", apiVersion, verifyUserAuth, verifyAccountStatus, defencesLimiter, getDefences);
router.get("/api/:apiVersion/defences/:id/replay", apiVersion, verifyUserAuth, verifyAccountStatus, defencesLimiter, getDefenceReplay);

/**  ────────────────────────────────────────────────
* 📦 Friends: requests, the list, search, blocking (issue #368, `controllers/friends/routes.ts`)
* ──────────────────────────────────────────────── */
mountFriendsRoutes(router);

/**  ────────────────────────────────────────────────
* 📦 Friend tests of a yard: Baiter invites, tests, results (beta 9 #4,
*    `controllers/baiter/routes.ts`)
* ──────────────────────────────────────────────── */
mountBaiterRoutes(router);

/**  ────────────────────────────────────────────────
* 📦 Leaderboards & Attack Logs
* ──────────────────────────────────────────────── */
router.get("/api/:apiVersion/worlds", publicReadLimiter, getAvailableWorlds);
router.get("/api/:apiVersion/leaderboards", publicReadLimiter, getLeaderboards);
// The leaderboard by empire points (beta.4, `services/leaderboard/empireBoard.ts`): the top 100 and the caller's own row.
router.get("/api/:apiVersion/leaderboards/empire", apiVersion, verifyUserAuth, verifyAccountStatus, leaderboardLimiter, getEmpireBoard);
// The monthly "Most helpful" list (beta 13, `services/fame/fameBoard.ts`): fame received this month.
router.get("/api/:apiVersion/leaderboards/fame", apiVersion, verifyUserAuth, verifyAccountStatus, leaderboardLimiter, getFameBoard);
router.get("/api/:apiVersion/attacklogs", verifyUserAuth, attackLogsLimiter, getAttackLogs);

/**  ────────────────────────────────────────────────
* 📦 Alliances
* ──────────────────────────────────────────────── */
router.post("/alliance/createalliance", verifyUserAuth, allianceCreateEditLimiter, logRequest, createAlliance);
router.post("/alliance/editalliance", verifyUserAuth, allianceCreateEditLimiter, logRequest, editAlliance);
router.post("/alliance/changetype", verifyUserAuth, allianceCreateEditLimiter, logRequest, changeAllianceType);
router.post("/alliance/leavealliance", verifyUserAuth, logRequest, leaveAlliance);
router.get("/alliance/myalliance", verifyUserAuth, logRequest, myAlliance);
router.get("/alliance/myalliancemembers", verifyUserAuth, logRequest, myAllianceMembers);
router.get("/alliance/getsuggestedmembers", verifyUserAuth, logRequest, suggestedMembers);
router.post("/alliance/searchalliances", verifyUserAuth, searchAlliancesLimiter, logRequest, searchAlliances);
router.post("/alliance/requestjoin", verifyUserAuth, allianceJoinRequestLimiter, logRequest, requestJoin);
router.post("/alliance/inviteuser", verifyUserAuth, allianceInviteLimiter, logRequest, inviteUser);
router.post("/alliance/changeinvitestatus", verifyUserAuth, logRequest, changeInviteStatus);
router.get("/alliance/getmessages", verifyUserAuth, logRequest, getMessages);
router.post("/alliance/deletemessages", verifyUserAuth, logRequest, deleteMessages);
router.post("/alliance/kickmember", verifyUserAuth, logRequest, kickMember);
router.post("/alliance/promotemember", verifyUserAuth, logRequest, promoteMember);
router.post("/alliance/setrank", verifyUserAuth, logRequest, setMemberRank);
router.post("/alliance/takeover", verifyUserAuth, logRequest, takeOverAlliance);
router.post("/alliance/rename", verifyUserAuth, allianceCreateEditLimiter, logRequest, renameAllianceController);
router.post("/alliance/report", verifyUserAuth, allianceCreateEditLimiter, logRequest, reportAllianceController);
router.post("/alliance/changerelationship", verifyUserAuth, logRequest, changeRelationship);
router.post("/alliance/lightstar", verifyUserAuth, logRequest, lightStarController);
router.post("/alliance/suggeststar", verifyUserAuth, logRequest, suggestStarController);
router.post("/alliance/setgoal", verifyUserAuth, logRequest, setGoalController);
router.post("/alliance/removegoal", verifyUserAuth, logRequest, removeGoalController);
router.get("/alliance/territory", verifyUserAuth, logRequest, territoryController);
// Trading (swaps only, owner 16 Nov 2026) refuses every route while ALLIANCE_TRADE_ENABLED is off (the default).
router.get("/alliance/trade", verifyUserAuth, tradeSwitchGate, logRequest, tradeViewController);
router.post("/alliance/trade/post", verifyUserAuth, tradeSwitchGate, logRequest, tradePostController);
router.post("/alliance/trade/cancel", verifyUserAuth, tradeSwitchGate, logRequest, tradeCancelController);
router.post("/alliance/trade/accept", verifyUserAuth, tradeSwitchGate, logRequest, tradeAcceptController);
router.get("/alliance/news", verifyUserAuth, logRequest, allianceNewsController);

/**  ────────────────────────────────────────────────
* 📦 Events
* ──────────────────────────────────────────────── */
// The Events page and "What's new" (`controllers/events/routes.ts`); the claims are yard actions.
mountEventsRoutes(router);
// "Connect Discord" (`controllers/discordLink/routes.ts`), off until its keys and its switch are on.
mountDiscordLinkRoutes(router);
// The Radio Tower's window (`controllers/radio/routes.ts`), off until `RADIO_TOWER=on` and Connect Discord are.
mountRadioRoutes(router);
// The rare "Support the game" reminder's record (`controllers/support/routes.ts`).
mountSupportRoutes(router);

/**  ────────────────────────────────────────────────
* 📦 Bug reports: the game's "Report a bug" form (`controllers/bugReports/submitBugReport.ts`).
* Not echoed by logRequest: the body carries pictures.
* ──────────────────────────────────────────────── */
router.post("/api/:apiVersion/bugreport", apiVersion, verifyUserAuth, bugReportLimiter, submitBugReportController);
router.post("/api/:apiVersion/bugreport/guest", apiVersion, bugReportLimiter, submitGuestBugReportController);

/**  ────────────────────────────────────────────────
* 📦 Browser errors the web client sends on its own, for the owner's dashboard
* (`controllers/errors/clientErrors.ts`). Not echoed by logRequest.
* ──────────────────────────────────────────────── */
router.post("/api/:apiVersion/clienterrors", apiVersion, verifyUserAuth, clientErrorLimiter, clientErrors);
router.post("/api/:apiVersion/clienterrors/guest", apiVersion, clientErrorLimiter, guestClientErrors);

/**  ────────────────────────────────────────────────
* 📦 Map Room 2 open timings from real players: one log line each, message
* "mr2-open-timing", in logs/bymr-*.jsonl (`controllers/maproom/clientTiming.ts`).
* ──────────────────────────────────────────────── */
router.post("/api/:apiVersion/clienttiming", apiVersion, verifyUserAuth, clientTimingLimiter, clientTiming);

/**  ────────────────────────────────────────────────
* 📦 The owner's dashboard (`controllers/admin/routes.ts`): 404 to anyone not in ADMIN_USER_IDS.
* ──────────────────────────────────────────────── */
mountAdminRoutes(router);

/**  ────────────────────────────────────────────────
* 📦 The service account's limited key (`controllers/service/routes.ts`): bug report tickets,
* approved replies, maintenance and what the Discord bot found, and nothing else. 404 to anyone without the key.
* ──────────────────────────────────────────────── */
mountServiceRoutes(router, {
  em: () => postgres.em.fork(),
  limiter: serviceKeyLimiter,
  redis: { send: (command, args) => redis.send(command, args) },
});

/**  ────────────────────────────────────────────────
* 📦 The game's Reports window for moderators (`controllers/moderator/routes.ts`):
* the dashboard's moderation inbox, narrowed: Close, Warn, Mute up to 7 days.
* ──────────────────────────────────────────────── */
mountModReportsRoutes(router, {
  em: () => postgres.em.fork(),
  signedIn: [verifyUserAuth, modReportsLimiter],
  effects: moderationEffects,
  removeLines: (userid, since) => removeRecentChatLines(redis, userid, since),
  removeLine: (channel, line) => removeChatLine(redis, channel, line),
});

/**  ────────────────────────────────────────────────
* 📦 Announcements: the owner writes them on the dashboard, the game pops them up
* (`controllers/announcements/routes.ts`). Not echoed by logRequest: the writes carry pictures.
* ──────────────────────────────────────────────── */
mountAnnouncementRoutes(router, {
  em: () => postgres.em.fork(),
  signedIn: [verifyUserAuth, verifyAccountStatus, announcementsLimiter],
  adminOnly,
  imageLimiter: announcementImageLimiter,
});

/**  ────────────────────────────────────────────────
* 📦 Server fund (beta 12): this month's donations (read from Patreon and Stripe, or typed by the owner on
* the dashboard) and server cost, shown on the Notice Board's News tab (`controllers/serverFund/routes.ts`).
* ──────────────────────────────────────────────── */
mountServerFundRoutes(router, {
  em: () => postgres.em.fork(),
  signedIn: [verifyUserAuth, verifyAccountStatus, announcementsLimiter],
  adminOnly,
});

/**  ────────────────────────────────────────────────
* 📦 Player profiles (beta 7): bio, photo, photo reports
* ──────────────────────────────────────────────── */
mountProfileRoutes(router, {
  em: () => postgres.em.fork(),
  signedIn: [verifyUserAuth, verifyAccountStatus],
  adminOnly,
  limiters: {
    read: profileReadLimiter,
    write: profileWriteLimiter,
    upload: photoUploadLimiter,
    report: photoReportLimiter,
    image: profilePhotoLimiter,
    showcase: showcaseLimiter,
  },
  filter: sharedWordFilter,
});

/**  ────────────────────────────────────────────────
* 📦 Outpost names and pins (beta 7): the yard list's rename and pin
* ──────────────────────────────────────────────── */
mountOutpostLabelRoutes(router, {
  em: () => postgres.em.fork(),
  signedIn: [verifyUserAuth, verifyAccountStatus],
  limiter: outpostLabelLimiter,
  filter: sharedWordFilter,
});

// Shared Yard Planner blueprints (beta 12, owner 18 Dec 2026): codes made,
// read, pasted into the player's list of the last 5, and taken off it.
mountBlueprintRoutes(router, {
  em: () => postgres.em.fork(),
  signedIn: [verifyUserAuth, verifyAccountStatus],
  limiters: { create: blueprintCreateLimiter, write: blueprintWriteLimiter, read: blueprintReadLimiter },
  filter: sharedWordFilter,
  infernoOn: () => infernoConfig.enabled,
});

export default router;
