import { mailRoleForSession } from "@/api/mail";
import type { DecorKind } from "@/game/yard/decorShop";
import { getSession, logout } from "@/api/auth";
import { browserStorage, draftKey, draftOf, draftYardId, removeDraft, writeDraft } from "@/game/yard/planner/draft";
import { Plan } from "@/game/yard/planner/plan";
import { setCurrentAllianceBonuses } from "@/game/alliance/allianceBonuses";
import { allianceButtonShows } from "@/game/alliance/allianceButton";
import { setAllianceTradeFrom } from "@/game/alliance/tradeSwitch";
import { chatApi, chatConfigFrom } from "@/api/chat";
import { loadAttackOn, loadOwnBase, loadOwnYard, takeAwayJobs, viewBase } from "@/api/base";
import { viewWastelandYard, wastelandLookLoad } from "@/api/wasteland";
import { handToRoom } from "@/game/wasteland/roomEntry";
import { wastelandAttacker } from "@/game/wasteland/wastelandAttack";
import { WastelandViewBar } from "@/ui/wasteland/WastelandViewBar";
import {
  INFERNO_CLOSED_TEXT,
  infernoRefusalOf,
  isInfernoClosed,
  loadInfernoYard,
  viewInfernoYard,
} from "@/api/inferno";
import { ApiError, NetworkError } from "@/api/http";
import { isNewVersionRefusal } from "@/api/rulesStamp";
import { ELSEWHERE } from "@/api/presence";
import {
  BaseMode,
  type BaseLoadResponse,
  type BuildingDataMap,
  type Resources,
  type YardLiveTicket,
} from "@/api/types";
import { bankActions } from "@/api/yardBank";
import { buildActions } from "@/api/yardBuild";
import { decorActions } from "@/api/yardDecor";
import { consumeViewTarget, setAttackTarget, setViewTarget, type ViewTarget } from "@/game/attack/attackTarget";
import { attackWithFriendWarning } from "@/game/friends/attackWarning";
import { showsAttackWindow } from "@/ui/attack/AttackWindow";
import { attackWindowWithShields } from "@/ui/attack/shieldedAttackFlow";
import { smartMoveBeforeAttack } from "@/ui/attack/smartMoveFlow";
import { hasAnythingToSend, NOTHING_IN_RANGE } from "@/game/attack/attackEntry";
import { setPlayerPool } from "@/game/friends/friendsView";
import { currentSeason } from "@/game/season";
import {
  friendRefusal,
  type FriendRefusal,
  type HelpResult,
  friendsApi,
  type Friend,
  type FriendsApi,
  type HelpBlock,
  type HelpKind,
  type HelpYardResponse,
  type ResourceAmounts,
} from "@/api/friends";
import { friendsStore } from "@/game/friends/friendsStore";
import { HelpedWatch } from "@/game/friends/helpedWatch";
import { freezeFriendRun, hopFailed, hopFriend, hopLanded, hopView, skippedText, type HopDirection } from "@/game/friends/friendHop";
import { hopToFriend, loadFriendYard, visitFailureText, visitFriend } from "@/game/friends/friendVisit";
import {
  afterHelp,
  afterRefusal,
  buildingHelp,
  fromVisitSave,
  helpAllCount,
  helpAllTargets,
  helpMarksOf,
  helpRefusalText,
  refusalStays,
  thanksText,
  type HelpTarget,
  withoutSpeedups,
} from "@/game/friends/helpModel";
import { helpAllResultText, helpAllShortText, runHelpAll, type HelpOutcome } from "@/game/friends/helpAll";
import { frameHelpMarks, type ClearBand } from "@/game/yard/helpFrame";
import { worldChat } from "@/game/chat/chatSession";
import { concealTraps, countedBuildings } from "@/game/attack/trapReveal";
import { prefersReducedMotion } from "@/game/attack/AttackBattleLayer";
import { Camera } from "@/game/Camera";
import { setMapFocus } from "@/game/maproom/mapFocus";
import { MapRoomChoice, mapRoomOf, primeFromYard, takePrimedOwnYard } from "@/game/maproom/mapRoute";
import {
  prewarmLevel,
  prewarmQuality,
  prewarmStarted,
  prewarmSwitchedOff,
  runPrewarm,
  watchDownloads,
  watchIdle,
  type PrewarmFacts,
} from "@/game/maproom/mr2Prewarm";
import { mapLowReasonHere, parallelCompileOf } from "@/game/maproom/mapLevel";
import { paintedMapOn } from "@/game/maproom/painted/paintedSwitch";
import { classicLook } from "@/game/classicLook";
import { ambientAllowed } from "@/game/yard/ambient/ambientRules";
import { livingYardOn } from "@/game/yard/ambient/ship";
import {
  leaveYardView,
  offerYardView,
  yardViewActive,
  yardViewChanged,
  type YardViewEntry,
} from "@/game/yard/ambient/yardView";
import { keepScreenAwake } from "@/game/yard/ambient/wakeLock";
import { DRIFT_RESUME_SECONDS, driftArea, driftStep } from "@/game/yard/ambient/cameraDrift";
import { YardViewBar } from "@/ui/YardViewBar";
import { DaydreamButton } from "@/ui/yard/DaydreamButton";
import { quality } from "@/game/quality";
import { currentScreenName } from "@/game/bugReport/screenCapture";
import { onJuiced } from "@/game/monsters/juiceNews";
import { onFed } from "@/game/monsters/feedNews";
import { openInfernoMap } from "@/game/inferno/tribeEntry";
import { backToInferno } from "@/game/inferno/tribeReturn";
import {
  blueprintBlock,
  plannerToolBlock,
  PlannerAccess,
  plannerAccess,
  plannerEntryTooltip,
} from "@/game/yard/planner/access";
import { BuildCategory, buildOffer, buildsAtOnce, categoryOf } from "@/game/yard/buildCatalogue";
import { spurtzAllowed } from "@/game/yard/spurtzReward";
import { topUpPrice } from "@/game/yard/resourcePacks";
import { nameOf, WALL_TYPES } from "@/game/yard/buildingCosts";
import { RIME_WALL_TYPE } from "@/game/combat/rules/frostmaw";
import { lineBudgetOf, readLineModePreference, writeLineModePreference } from "@/game/yard/wallLine";
import { BuildPlacement } from "@/game/yard/BuildPlacement";
import { CameraGlide } from "@/game/cameraGlide";
import { cameraReach } from "@/game/yard/cameraReach";
import { isDecoration } from "@/game/yard/planner/placement";
import { YardLink } from "@/api/yardSocket";
import { fixedWorkSource, type WorkSource } from "@/game/yard/buildingWork";
import { withVisitChanges } from "@/game/yard/visitChanges";
import { startBank, type AnswerBank } from "@/game/yard/bankShow";
import { harvesterNow, predictBank, type BankedByBuilding, type HarvestKey } from "@/game/yard/harvest";
import { MushroomPicker, type MushroomPickView } from "@/game/yard/mushroomPick";
import {
  consumeOwnYardTarget,
  isEmptyOutpost,
  INFERNO_YARD,
  MAIN_YARD,
  outpostBaseid,
  sameYard,
  setOwnYardTarget,
  infernoTarget,
  withCell,
  yardTitle,
  type OwnYardTarget,
} from "@/game/yard/ownYards";
import { isCountdownPaused, readYard, type Yard, type YardBuilding } from "@/game/yard/yardModel";
import { isUnderAttackRefusal, YardAttackGuard } from "@/game/yard/yardAttackGuard";
import { presence } from "@/game/presence/presencePing";
import { yardAttack } from "@/game/presence/yardAttack";
import { UnderAttackLock } from "@/ui/yard/UnderAttackLock";
import { withStoredDecorations } from "@/game/yard/decorStorage";
import { consumeYardIntent, setYardIntent, type BaiterView, type YardIntent } from "@/game/yard/yardIntent";
import { yardLifeOf } from "@/game/yard/yardLifeModel";
import {
  YardChangeReason,
  YardStore,
  type YardChange,
  type YardUiBinding,
} from "@/game/yard/YardStore";
import type { HatcheryMarks } from "@/game/yard/YardHatchMarks";
import { YardRenderer, YardView } from "@/game/yard/YardRenderer";
import { CompareView, pointerInPlanPane } from "@/game/yard/CompareView";
import { YardInput } from "@/game/yard/YardInput";
import { formatCountdown } from "@/ui/format";
import { Hud } from "@/ui/Hud";
import {
  infernoEditorStatus,
  loadInfernoEditYard,
  loadTribeYard,
  resetTribeCamps,
  saveInfernoYard,
  saveTribeYard,
  tribeEditorStatus,
  loadWastelandEditYard,
  saveWastelandYard,
  wastelandEditorStatus,
  type TribeId,
} from "@/api/tribeEditor";
import {
  consumeTribeEditTarget,
  endTribeEdit,
  isInfernoEdit,
  isWastelandEdit,
  setInfernoEditTarget,
  setTribeEditTarget,
  setWastelandEditTarget,
  startTribeEdit,
  type InfernoEdit,
  type TribeEdit,
  type WastelandEdit,
  type YardEdit,
} from "@/game/tribeEditor/tribeEditSession";
import { InfernoEditBar } from "@/ui/tribeEditor/InfernoEditorPanel";
import { WastelandEditBar } from "@/ui/tribeEditor/WastelandEditorPanel";
import { TribeEditBar, TribePicker, type EditorMode } from "@/ui/tribeEditor/TribeEditorPanel";
import { Notices } from "@/ui/maproom/Notices";
import { krallenPenaltyNotice } from "@/game/events/eventsModel";
import { showTakenOver } from "@/ui/maproom/TakeoverDialog";
import { showBuildMapRoom } from "@/ui/maproom1/MapRoomPrompt";
import { BuildingWindow, jobTabFor } from "@/ui/monsters/BuildingWindow";
import { SiegeScreen } from "@/ui/siege/SiegeScreen";
import type { SiegeSite } from "@/game/siege/siege";
import { ShopScreen } from "@/ui/yard/ShopScreen";
import { MessagesDoor } from "@/ui/messages/MessagesDoor";
import { openAttacks } from "@/ui/attacks/AttacksWindow";
import { DefencesDoor } from "@/ui/defences/DefencesDoor";
import { AllianceDoor } from "@/ui/alliance/AllianceDoor";
import { ReportsDoor } from "@/ui/moderation/ReportsDoor";
import { setWatchRun } from "@/game/autoAttack/watchRun";
import { WorldChatBox } from "@/ui/chat/WorldChatBox";
import { centredLayout, closeCentreWindow, onCentreWindowOpen, openCentreWindow, type SideRoom } from "@/ui/centreWindow";
import { openCountryPrompt } from "@/ui/chat/CountryPrompt";
import { supportReminder } from "@/game/support/supportReminder";
import { quietLogin, setQuietLoginFrom } from "@/game/quietLogin";
import { noteYardLoading } from "@/game/safeModeYard";
import { reportLook } from "@/app/lookReport";
import { takeSettingsPlace } from "@/app/settingsReopen";
import { holdReload } from "@/app/settingsReload";
import { MONSTERS_TAB_ORDER, MonsterBuilding, MonstersTabId, type MonstersFocus } from "@/ui/monsters/monstersTab";
import { monstersTabsFor } from "@/ui/monsters/tabs";
import { setResourceRealm } from "@/ui/resourceIcon";
import { setScreenTune } from "@/game/sound/sound";
import { TestReportPanel } from "@/ui/attack/TestReport";
import { BuildingPanel } from "@/ui/yard/BuildingPanel";
import { MAP_ROOM_TYPE } from "@/ui/yard/buildingActions";
import { BuildMenu, PlacementBar, spotSentence } from "@/ui/yard/BuildMenu";
import { bankFloat, showBankResult } from "@/ui/yard/CollectAll";
import { showGoldenMushroom } from "@/ui/yard/MushroomReward";
import { FriendsButton } from "@/ui/friends/FriendsButton";
import { HelpPanel } from "@/ui/friends/HelpPanel";
import { FriendHopButtons } from "@/ui/friends/FriendHopButtons";
import { HelpAllBar, type HelpAllLine } from "@/ui/friends/HelpAllBar";
import { helpAllFxMaker, type HelpAllFx, type HelpFxStage } from "@/ui/friends/helpAllFx";
import { rewardNode, VISIT_REWARD_MS } from "@/ui/friends/visitReward";
import { YardDock, dockButton, type YardDockOptions } from "@/ui/yard/YardDock";
import { HudArranger, HUD_NEW_BUBBLES } from "@/ui/yard/HudArranger";
import { hudNewOn, markHudNew } from "@/ui/hudLayout";
import { gameIcon } from "@/ui/gameIcon";
import { resourceIcon } from "@/ui/resourceIcon";
import type { YardsDrawer } from "@/ui/yard/YardSwitcher";
import { kitBoughtText, StarterKitPicker } from "@/ui/yard/StarterKitPicker";
import { YardMinimap } from "@/ui/yard/YardMinimap";
import { askForWorker } from "@/ui/yard/WorkersBusyBox";
import { ZoomControl } from "@/ui/ZoomControl";
import { YardPlanner, type AppliedStorage, type CompareVisuals } from "./YardPlanner";
import { sceneForMap } from "./MapGateScene";
import type { Scene, SceneContext } from "../SceneManager";
import { SceneName } from "../sceneName";
import { BAITER_TYPE, setBaiterRun } from "@/game/baiter/baiterSession";
import { artUrl } from "@/artUrl";
import { ArtState, resolveArt } from "@/game/yard/buildingArt";
import { giftApi } from "@/api/gift";
import { trojanApi } from "@/api/trojan";
import { sceneLocked } from "@/game/raid/frostChain";
import { setRaidRun } from "@/game/raid/raidSession";
import { CHRISTMAS_GIFT_TYPE, GIFT_UNWRAP_FAILED, findChristmasGift } from "@/game/gift/christmasGift";
import { warmGiftSheets, warmTrojanSheets } from "@/game/raid/raidSheets";
import { raidSheetQueue } from "@/game/attack/sheetQueue";
import { freeAttackArt, UNUSED_MS, type TextureCollector } from "@/game/attack/attackArt";
import { TROJAN_HORSE_TYPE, findTrojanHorse } from "@/game/trojan/trojanHorse";
import { TrojanFlow } from "@/game/trojan/trojanFlow";
import { GiftLetter } from "@/ui/gift/GiftLetter";
import { TrojanLetter } from "@/ui/trojan/TrojanLetter";
import { replayOf } from "@/game/baiter/testHistory";
import type { BaiterRun } from "@/game/baiter/baiterSession";
import { BAITER_REFUSAL_TEXT, baiterRefusalOf, baiterTestsApi, type ReceivedInvite } from "@/api/baiterTests";
import { openFriendTestWindow, openInvitesWindow } from "@/ui/yard/BaiterInvitesWindow";
import { setBaiterOpener } from "@/game/baiter/baiterOpener";
import { afterGuide } from "@/game/announcements/announcementQueue";
import { boardHoldsScreen, whenScreenFree } from "@/game/noticeBoard/startupGate";
import { isPopupOver } from "@/ui/Popup";
import { guideBus, GuideScreen } from "@/game/guide/guideBus";
import { registerCanvasTarget, TutTarget, type TargetRect } from "@/game/guide/targets";
import { footprintBox, type Point, type Rect } from "@/game/yard/YardGrid";
import { OBSERVATORY_TYPE } from "@/game/yard/recycle";
import { opensRadio } from "@/game/radio/radioTower";
import { openRadioWindow } from "@/ui/radio/RadioWindow";
import { mountYardPlugins, type YardSceneControls } from "@/game/yard/yardPlugins";
import "@/game/yard/plugins";
import { devStats } from "../devDetails";
import { GOLDEN_POP_SECONDS } from "@/game/yard/YardTurkeys";
import { SMOOTH_NOTE_MS, SmoothGuard, smoothReportWords, windowCoverWatch } from "@/game/smooth/smoothGuard";
import { yardLookQuality } from "@/game/smooth/yardLook";
import { reportGraphicsProblem } from "@/game/graphicsLog";

/**
 * How long the golden-turkey popup waits: the turkey's whole golden hop plays
 * on the yard first, so the popup's dimmer does not cover it.
 */
const GOLDEN_TURKEY_DELAY_MS = GOLDEN_POP_SECONDS * 1000 + 100;

/**
 * A yard: the player's own, or — handed a {@link ViewTarget} by the map —
 * anyone else's, read-only.
 *
 * Wiring only, the same division as Map Room 2: the camera owns the view, the
 * renderer owns the scene graph and the panel owns the DOM. What lives here is
 * the load, the failure paths and the once-a-second tick that keeps the
 * countdowns honest.
 *
 * The player's own yard is held by a {@link YardStore}
 * (`docs/design/yard-buildings.md` §2.1, §2.4): the store owns the save, this
 * scene redraws from it on every change, ticks it once a second so a finished
 * job flips at once and is confirmed by one `state` call, asks it for a
 * `state` call when the tab becomes visible again, and hands it to the
 * building panel and the HUD through one {@link YardUiBinding}. A foreign yard
 * is one request and then static, with no store.
 *
 * A foreign yard is the same screen with the own-yard doors shut
 * (`docs/design/attack-flow.md` §F1, §4.1): the load is a `view`/`wmview`
 * rather than a `build`, there is no planner (`plannerAccess` with `ownYard`
 * false: it gave away levels, ranges and traps, owner report 2026-10-22),
 * and the HUD shows no resources because the response's pool is the
 * defender's. The one thing it gains is an Attack button, offered only when
 * the map's gate passed, which issues the attack load while this yard stays
 * on screen and hands the response straight to the attack scene.
 *
 * The player's own yard is the main yard or one of their outposts (outposts
 * WP5, #146), named by an {@link OwnYardTarget} the map, the HUD's yard
 * switcher or a takeover hands over (`ownYards.ts`). An outpost opens by its
 * `baseid`, its store sends that `baseid` on every request, and the doors an
 * outpost does not have are left shut: Collect and banking (it banks by
 * itself), Recycle, Cancel on a construction, mushrooms, and the Unlock, Train
 * and Lab tabs of the Monsters screen.
 */

/** The calls a yard can be loaded with, so the choice can be tested. */
export interface YardLoaders {
  loadOwnYard: typeof loadOwnYard;
  loadOwnBase: typeof loadOwnBase;
  viewBase: typeof viewBase;
  /** A friend's main yard, to help in (#372). */
  loadFriendYard: (userid: number) => Promise<BaseLoadResponse>;
  /** The player's Inferno yard (WP 1.18). */
  loadInfernoYard: typeof loadInfernoYard;
  /** Another player's Inferno yard, to look at only (WP 3.4). */
  viewInfernoYard: (baseid: string) => Promise<BaseLoadResponse>;
  /** A Frozen Wasteland yard's View (owner, 12 Dec 2026): the own map's, or a friend's called yard. */
  viewWasteland: (baseid: string, owner: number | null) => Promise<BaseLoadResponse>;
}

/**
 * Loads the yard a target names: the player's own in build mode when there
 * is no target (the main yard, or the outpost `own` names), otherwise the
 * foreign yard read-only. Pure in the sense that matters — which call is made
 * is decided by the targets and nothing else.
 */
export const loadYardFor = (
  target: ViewTarget | null,
  api: YardLoaders = {
    loadOwnYard,
    loadOwnBase,
    viewBase,
    loadFriendYard: (userid) => loadFriendYard(userid),
    loadInfernoYard,
    viewInfernoYard,
    viewWasteland: async (baseid, owner) => wastelandLookLoad(await viewWastelandYard(baseid, owner)),
  },
  own: OwnYardTarget = MAIN_YARD,
): Promise<BaseLoadResponse> =>
  !target
    ? own.kind === "outpost"
      ? api.loadOwnBase(own.baseid)
      : own.kind === "inferno"
        ? api.loadInfernoYard()
        : api.loadOwnYard({ screen: "yard" })
    : target.kind === "friend"
      ? api.loadFriendYard(target.friend ?? 0)
      : target.inferno
        ? api.viewInfernoYard(target.baseid)
        : target.wastelandLook
        ? api.viewWasteland(target.baseid, target.wastelandLook.owner)
        : target.mapversion === undefined
        ? api.viewBase(target.baseid, target.kind)
        : api.viewBase(target.baseid, target.kind, { mapversion: target.mapversion });

/**
 * Why another player's Inferno yard did not open (WP 3.4): attacked right
 * now (`targetUnderAttack`, when Flash greyed View out), no longer theirs or
 * not a player's, or the server out of reach.
 */
export const infernoViewFailureText = (name: string, caught: unknown): string => {
  if (caught instanceof NetworkError) return `Could not reach the server to look at ${name}'s Inferno yard.`;
  const reason = infernoRefusalOf(caught);
  if (reason === "targetUnderAttack") return `${name}'s Inferno yard is under attack. Look again when it is over.`;
  if (reason === "notInfernoPlayer") return `${name}'s Inferno yard cannot be looked at any more.`;
  return `Could not load ${name}'s Inferno yard.`;
};

/** Whether the yard on screen is another player's (not a camp's, nor a Frozen Wasteland yard's View). */
export const visitsPlayer = (target: Pick<ViewTarget, "kind" | "wastelandLook"> | null): boolean =>
  target !== null && !target.wastelandLook && target.kind !== "wild";

/** "your yard", "your outpost", "your Inferno yard", "Name's yard" or "Name's Inferno yard" (WP 3.4). */
export const whoseYard = (target: ViewTarget | null, own: OwnYardTarget): string => {
  // A Frozen Wasteland yard is anonymous: its name on the map ("Drift 3").
  if (target?.wastelandLook) return target.name;
  if (target) return `${target.name}'s ${target.inferno ? "Inferno yard" : "yard"}`;
  return own.kind === "outpost" ? "your outpost" : own.kind === "inferno" ? "your Inferno yard" : "your yard";
};

/**
 * What an outpost holding nothing but its core says, with a way to the
 * Starter Kits, as Flash's help popup offered them there
 * (`client/scripts/BASE.as:2321-2324`, `newmap_sk_hlp`; outposts WP9).
 */
export const EMPTY_OUTPOST_HINT =
  "This outpost has only its core. Open Kits for a ready-made layout, or Build to add buildings one at a time; both are paid from your main yard's storage.";

/**
 * Why a visit has no Attack button, said as text when the yard opens (#153):
 * the map's refusal was only its cell panel's tooltip, which a touch screen
 * never shows, and the visit left the button out without a word. Null for the
 * own yard and for a visit that can attack.
 */
export const refusalNotice = (target: ViewTarget | null): string | null =>
  target && !target.attack && target.refusal ? `No attack from here: ${target.refusal}` : null;

/**
 * The pool the HUD shows over a yard: the yard's own when it is the player's,
 * and the visitor's own, as the map read it, on a visit (#60). A visit's load
 * carries the defender's resources, which are never shown as the player's.
 * Null leaves the HUD at its placeholders.
 */
export const hudPoolFor = (
  target: ViewTarget | null,
  yard: { readonly resources: Resources; readonly credits?: number | undefined },
): { resources: Resources; credits?: number | undefined } | null => {
  if (!target) return { resources: yard.resources, credits: yard.credits };
  const own = target.own;
  return own?.resources ? { resources: own.resources, credits: own.credits } : null;
};

/**
 * Whether the planner opens over this yard: the player's own, loaded in build
 * mode, always; any visit (a map view, a wild camp, a friend's yard) never,
 * since the planner reads out levels, ranges and traps the yard itself keeps
 * hidden (owner report 2026-10-22).
 */
export const plannerAccessFor = (target: ViewTarget | null): PlannerAccess =>
  plannerAccess(
    target ? (target.kind === "wild" ? BaseMode.WORLD_MAP_VIEW : BaseMode.VIEW) : BaseMode.BUILD,
    target === null,
  );

/**
 * Whether world chat's box shows over this yard: the player's own yards and a
 * friend's yard (to help in) yes; a look at anyone else's yard (a player's,
 * a camp, an Inferno or Frozen Wasteland yard), the step before an attack, no.
 * There the folded chat sat across the yard between Home/Map and Attack on a
 * phone (bug report 111, beta 12), and the attack itself has no chat either.
 * The connection stays up; the box is back on the next own yard.
 */
export const chatOnYard = (target: ViewTarget | null): boolean => !target || target.kind === "friend";

/** The new HUD's chat drawer's second tab: the yard switcher's list. */
const YARDS_PAGE = "yards";

/** What the dock's buttons do, one handler each; which of them a yard gets is {@link yardDockOptions}. */
export interface YardDockActions {
  readonly map: () => void;
  readonly home: () => void;
  readonly layout: () => void;
  readonly build: () => void;
  readonly yardSelect: (next: OwnYardTarget) => void;
  readonly kits: () => void;
  readonly attack: () => void;
}

/**
 * The dock's buttons for this yard. Layout, Build, the switcher and Kits are
 * the own yard's; a visit gets Home, and Attack only when the map's gate
 * passed. No planner on a visit: see {@link plannerAccessFor}.
 */
export const yardDockOptions = (target: ViewTarget | null, actions: YardDockActions): YardDockOptions => ({
  onMap: actions.map,
  ...(target
    ? { onHome: actions.home }
    : {
        onLayout: actions.layout,
        onBuild: actions.build,
        onYardSelect: actions.yardSelect,
        onKits: actions.kits,
      }),
  ...(target?.attack ? { onAttack: actions.attack } : {}),
});

/** How often the open panel's countdowns are refreshed. */
const UI_TICK_SECONDS = 1;
/** A frame this soon after the camera moved is part of a pan (ms), for the smoothness guard. */
const SMOOTH_PAN_MS = 400;

/** The notice key of the empty-outpost hint. */
const OUTPOST_HINT_NOTICE = "outpost-empty";

/** The notice for a yard request refused while a wild monster raid is fought on the yard (#309). */
const RAID_FIGHT_NOTICE = "raid-in-progress";

/** What it says when the refusal carried no sentence of its own. */
const RAID_FIGHT_TEXT = "Wild monsters are raiding your yard right now. Try again when the raid is over.";

/** How far inside the screen edge, in screen pixels, a building just put down is kept. */
const PLACED_MARGIN = 96;

/** Zoom the yard opens at, over the town hall. 1 is art at native size. */
const OPENING_ZOOM = 0.9;

/**
 * Closest zoom. The art is 1:1 at zoom 1, so past about 2 it is visibly soft;
 * 2.5 matches the map's ceiling and is a deliberate "look closely" step rather
 * than a useful working zoom.
 */
const MAX_ZOOM = 2.5;

/**
 * What one press of a zoom key, or of the slider's minus and plus, multiplies
 * the zoom by. One constant so the keyboard and the buttons cannot drift.
 */
const ZOOM_STEP = 1.5;

export class YardScene implements Scene {
  private readonly renderer = new YardRenderer();
  private readonly notices = new Notices();
  /**
   * The smoothness guard (patch 11.6, `game/smooth/`): a yard that stays under ~20 fps for 10 s
   * turns its weather to Clear, then its look to Low, and says so once a step.
   */
  private smooth: SmoothGuard | null = null;
  /** The yard on show has loaded: the guard may count its frames (after its own settling time). */
  private smoothReady = false;
  /** When the camera last moved (ms, `performance.now()`): a pan in progress counts for the guard. */
  private movedAt = -Infinity;

  private camera: Camera | null = null;
  private context: SceneContext | null = null;
  /**
   * The current viewport size in CSS px. `SceneContext.width`/`height` are a
   * one-time snapshot taken at `enter`, never updated after — `resize` is the
   * only place the manager hands us a live size, so it is mirrored here for
   * every other method that needs "the viewport right now" (fitYard, setView,
   * zoomBy, the inset recompute). Reading `this.context.width` instead is the
   * bug that leaves the zoom floor pinned to the size the scene opened at.
   */
  private viewportWidth = 0;
  private viewportHeight = 0;
  private hud: Hud | null = null;
  private input: YardInput | null = null;
  private panel: BuildingPanel | null = null;
  private panelDock: HTMLElement | null = null;
  /** Stops hearing middle windows open (`ui/centreWindow.ts`). */
  private stopCentreWatch: (() => void) | null = null;
  /**
   * A monster building's own window (owner, 15 Dec 2026), hosting the
   * building panel as its Upgrade tab; built the first time one opens.
   */
  private buildingWindow: BuildingWindow | null = null;
  /** The Chaos Lab and Chaos Factory screen (Inferno WP 6.4), made on first open. */
  private siege: SiegeScreen | null = null;
  /** The Shop (§8.2), made on first open; own yard only. */
  private shop: ShopScreen | null = null;
  /** The chat's Messages tab (beta 13): wherever the chat is. */
  private messages: MessagesDoor | null = null;
  /** The Defences button and screen (#363): the own yard of a Map Room 2 player. */
  private defences: DefencesDoor | null = null;
  /** The Alliance button in the More fan and its window (beta 7): the own yard of a Map Room 2 player. */
  private alliance: AllianceDoor | null = null;
  /** Moderators only (owner, 12 Nov 2026): chat reports in the game. */
  private reports: ReportsDoor | null = null;
  /**
   * World chat's box (#282), on every yard while the player's "World chat"
   * switch is on; the connection is `worldChat`'s and outlives it.
   */
  private chat: WorldChatBox | null = null;
  /** The Starter Kit picker, while open (outposts WP9). */
  private kitPicker: StarterKitPicker | null = null;
  /** Picks a tapped mushroom on the own yard (§5.6); null on a foreign one. */
  private mushroomPicker: MushroomPicker | null = null;
  /**
   * Locks the own yard while someone attacks it, and reloads it after
   * (#275, `yardAttackGuard.ts`); null on a visit.
   */
  private attackGuard: YardAttackGuard | null = null;

  private yard: Yard | null = null;
  /** The save the yard was built from; on the own yard, always the store's. */
  private save: BaseLoadResponse | null = null;
  /** The own yard's store; null on a visit and before the load answers. */
  private store: YardStore | null = null;
  /** Takes back this yard's offer of a place for the support reminder. */
  private stopSupportOffer: (() => void) | null = null;
  /** The country prompt waiting for Bob's guided start to end (`afterGuide`). */
  private stopCountryAsk: (() => void) | null = null;
  private unsubscribeStore: (() => void) | null = null;
  /** Stops showing juices in the yard (`juiceNews.ts`). */
  private unsubscribeJuice: (() => void) | null = null;
  /** Stops showing champion feeds in the yard (`feedNews.ts`). */
  private unsubscribeFeed: (() => void) | null = null;
  /** Stops waiting for the yard to go quiet before Map Room 2's warm-up (`mr2Prewarm.ts`). */
  private stopMr2Prewarm: (() => void) | null = null;
  /** Lets the raid queue start again once this yard's pictures are in (beta 9); see `load`. */
  private releaseRaidSheets: (() => void) | null = null;
  /** What the panel and the HUD are handed on the own yard. */
  private binding: YardUiBinding | null = null;
  /** The tab came back while the planner was open; refresh once it closes. */
  private refreshAfterPlanner = false;
  private planner: YardPlanner | null = null;
  /**
   * The round buttons (#171): Build, Collect all, Monsters, Layout, Map and
   * the yard switcher on the own yard; Layout, Map, Home and Attack on a visit.
   */
  private dock: YardDock | null = null;
  /** The new HUD's arrangement (owner 16 Dec 2026; `?hud=old` for the one before): the own yards only. */
  private hudArranger: HudArranger | null = null;
  private unmarkHud: (() => void) | null = null;
  /** The friends bar (#371): own yard only; null on a visit. */
  private friendsButton: FriendsButton | null = null;
  /** Takes back the pool the Gifts tab reads and refreshes after a collect (#375). */
  private clearPlayerPool: (() => void) | null = null;
  /**
   * A friend's visit (#372, #374): what the help-mode load said can be
   * helped, kept current after each help; null on every other yard.
   */
  private helpBlock: HelpBlock | null = null;
  /** The holder at the top of a friend's yard for the one visit bar (beta 8). */
  private visitHolder: HTMLElement | null = null;
  /** Keeps the clear band under the visit bar as the bar's height changes. */
  private visitHolderWatch: ResizeObserver | null = null;
  /** The one visit bar: "Bob's yard", the tools and "3", Help all; a friend's visit only (beta 8). */
  private helpAllBar: HelpAllBar | null = null;
  /** Prev and Next beside Map on a friend's yard (beta 8). */
  private friendHop: FriendHopButtons | null = null;
  /** Stops Prev and Next following the friends list. */
  private stopHopWatch: (() => void) | null = null;
  /** Help all's effect while one plays (`helpAllFx.ts`); null plays none. */
  private helpFx: HelpAllFx | null = null;
  /** Keeps the wrenches' "-18m" tags current while visiting. */
  private helpMarkTimer: ReturnType<typeof setInterval> | null = null;
  /** Whether this visit's camera has been framed on the marks. */
  private helpMarksFramed = false;
  /** The help panel, while open on a friend's building. */
  private helpPanel: HelpPanel | null = null;
  /**
   * The visitor's own pool on a visit, as the screen they came from read it,
   * so a help's reward can be added to what the HUD shows (#374).
   */
  private visitorPool: { resources: Resources; credits?: number | undefined } | null = null;
  /** Stops listening for helps landing in the own main yard (#374). */
  private stopHelpedWatch: (() => void) | null = null;
  /** The routes a help uses; a test may replace them. */
  private readonly friends: FriendsApi = friendsApi;
  /**
   * What the player may do with the planner in the yard now open (§8, Q5).
   *
   * Locked until the yard has loaded, because the rule is read off the
   * buildings and there are none to read before then.
   */
  private access: PlannerAccess = PlannerAccess.LOCKED;
  /** The build menu, made the first time it opens. */
  private buildMenu: BuildMenu | null = null;
  /** The Trojan Horse's letter popup, open between a click on the horse and an answer (#327). */
  private trojanLetter: TrojanLetter | null = null;
  /** The Christmas present's letter (beta 13), open between a tap on it and its button or its X. */
  private giftLetter: GiftLetter | null = null;
  /** A new building in hand, and the bar that says what it is; null otherwise. */
  private placement: BuildPlacement | null = null;
  /** The camera goes all over the ground a decoration may stand on ({@link letRoam}). */
  private roaming = false;
  /** Extra ground at the right the camera may show while a building's card stands there, world px ({@link makeRoom}). */
  private cardRoom = 0;
  /** The yard sliding out from under a card, or back. */
  private glide: CameraGlide | null = null;
  private placementBar: PlacementBar | null = null;
  /**
   * The foreign cell this visit is looking at, or null for the player's own
   * yard. Taken from the map's handoff once, in `enter`, and never changed.
   */
  private target: ViewTarget | null = null;
  /**
   * Which own yard this is when there is no visit target: the main yard, or
   * the outpost the map, the switcher or a takeover asked for. Taken once,
   * in `enter`.
   */
  private own: OwnYardTarget = MAIN_YARD;
  /** An outpost just taken over: "Veni, Vidi, Vici!" once it has loaded. */
  private takenOver: OwnYardTarget["takenOver"] | null = null;
  /**
   * The tribe yard editor (LOCAL game only): the Map Room 2 camp yard open in
   * place of the player's own, whose yard routes the browser answers
   * (`game/tribeEditor`). Taken once, in `enter`; ended in `exit`.
   */
  private tribe: YardEdit | null = null;
  private tribeBar: TribeEditBar | InfernoEditBar | WastelandEditBar | null = null;
  /** A Frozen Wasteland yard's View: its bar in place of the dock (`WastelandViewBar`). */
  private wastelandView: WastelandViewBar | null = null;
  private tribePicker: TribePicker | null = null;
  private tribeOpenButton: HTMLButtonElement | null = null;
  /** True while the attack load is in flight, so a second click does nothing. */
  private attacking = false;
  private selected: YardBuilding | null = null;
  /**
   * One word the planner adds to the status line: what the pointer is over.
   *
   * Null whenever it is over nothing worth naming, and always null once the
   * planner has gone, because the planner clears it on its way out.
   */
  private hint: string | null = null;
  private sinceUiTick = 0;
  /** The zoom at which the whole plot fits the viewport; also the floor. */
  private fitZoom = 0.05;
  /**
   * How much of the canvas, in CSS px from the top and bottom edges, is
   * covered by HTML chrome (the HUD and toolbar, or the planner's bars) and so
   * should not count toward the fit-to-plot floor. Kept current by `enter`
   * and by the planner's `onInset` reports.
   */
  private inset = { top: 0, bottom: 0 };
  /** Rolling average of the scene's own per-frame cost, in milliseconds. */
  private frameCostMs = 0;
  /**
   * Daydream (5 Dec 2026, `game/yard/ambient/yardView.ts`): open, its
   * Back bar, the wake lock's release, the drift's clock and the last time
   * the player panned or zoomed (seconds on the page's clock).
   */
  private yardView: {
    readonly bar: YardViewBar;
    readonly wake: () => void;
    readonly stopListening: () => void;
    clock: number;
    lastTouch: number;
  } | null = null;
  /** Daydream's bubble in the More fan (own Modern main yard; `ui/yard/DaydreamButton.ts`). */
  private daydreamButton: DaydreamButton | null = null;
  /** Withdraws the offer of Daydream (leaving the screen). */
  private withdrawYardView: (() => void) | null = null;
  /** Unsaved Yard Planner work holds back a Settings reload (`app/settingsReload.ts`). */
  private releaseReload: (() => void) | null = null;
  private status: HTMLElement | null = null;

  /**
   * The canvas's bottom-right corner furniture (design §4.1): the zoom slider
   * and the minimap. Both belong to the yard rather than to the planner — the
   * design puts them on the canvas, and a player reading a yard wants to zoom
   * and to know where they are just as much as one editing it.
   */
  private viewTools: HTMLElement | null = null;
  private zoomControl: ZoomControl | null = null;
  private minimap: YardMinimap | null = null;

  /**
   * The planner's compare (#9): a saved layout beside the plan, sharing the
   * canvas and the camera (`CompareView`). While it lives, the camera's
   * viewport — `viewportWidth` and `viewportHeight` — is the plan's pane, and
   * these are the whole canvas.
   */
  private compare: CompareView | null = null;
  private compareLabels: HTMLElement[] = [];
  /**
   * The new-player tutorial's packages on the own yard (`yardPlugins.ts`,
   * issue #227): their teardown while mounted, and the canvas targets this
   * scene registers for Bob to point at.
   */
  private unmountPlugins: (() => void) | null = null;
  /** The visited yard's changes, pushed while it is on screen. */
  private visitLink: YardLink | null = null;
  private readonly unregisterTargets: (() => void)[] = [];
  /** Clears the way in to the Baiter's friend tabs from a notice (beta 9 #4). */
  private clearBaiterOpener: (() => void) | null = null;
  /** The load on its way, if any ({@link load}). */
  private loading: Promise<void> | null = null;
  private canvasWidth = 0;
  private canvasHeight = 0;

  async enter(context: SceneContext): Promise<void> {
    this.context = context;
    this.smooth = this.makeSmoothGuard(context);
    if (import.meta.env.DEV || import.meta.env.VITE_LAYOUT_CHECK === "1") {
      // For film scripts and the layout check's own build: open a building's pop-up by id, centred on screen.
      (window as unknown as { __yardSelect?: (id: number) => boolean }).__yardSelect = (id) => {
        const building = this.yard?.buildings.find((one) => one.id === id) ?? null;
        if (!building) return false;
        const camera = this.camera;
        if (camera) {
          camera.centreOn(this.renderer.yardToWorld(building.x, building.y));
          camera.dirty = true;
        }
        this.select(building);
        return true;
      };
      // And to find them: every building's id, type, level, name and its middle on the canvas now.
      (window as unknown as { __yardBuildings?: () => unknown[] }).__yardBuildings = () =>
        (this.yard?.buildings ?? []).map(({ id, type, level, name, centreX, centreY }) => ({
          id,
          type,
          level,
          name,
          at: this.camera?.worldToScreen({ x: centreX, y: centreY }) ?? null,
        }));
      // And to go to another of the player's yards: the Inferno, an outpost.
      (window as unknown as { __yardOpen?: (target: OwnYardTarget) => void }).__yardOpen = (target) =>
        this.openOwnYard(target);
      // And the planner's "Restore it?" (owner, 20 Dec 2026): keeps a draft with one
      // building in the drawer, opens the planner on it; the close drops both.
      (window as unknown as { __plannerDraftPreview?: () => (() => void) | null }).__plannerDraftPreview = () =>
        this.previewPlannerDraft();
    }
    this.viewportWidth = context.width;
    this.viewportHeight = context.height;
    this.canvasWidth = context.width;
    this.canvasHeight = context.height;
    // Consumed, not read: a target left behind would turn the next plain
    // "Yard" click into a visit to somebody else's base.
    this.target = consumeViewTarget();
    // Taken whatever happens, so it cannot open an outpost on a later visit.
    const own = consumeOwnYardTarget();
    this.own = this.target ? MAIN_YARD : (own ?? MAIN_YARD);
    this.takenOver = this.target ? null : (own?.takenOver ?? null);
    // A tribe yard the editor's picker asked for (LOCAL game only).
    const tribeTarget = this.target ? null : consumeTribeEditTarget();
    this.tribe = tribeTarget ? startTribeEdit(tribeTarget) : null;
    if (this.tribe) {
      // An Inferno yard in the editor's Inferno mode opens as the Inferno yard does:
      // its buildings, look, purse and tune (owner, 5 Dec 2026).
      this.own = isInfernoEdit(this.tribe) ? INFERNO_YARD : MAIN_YARD;
      this.takenOver = null;
    }
    // The living yard (owner, 5 Dec 2026): the player's own Modern main yard only.
    this.renderer.setAmbient(this.ownMainYard());
    const whose = this.whose();
    // Another player's Inferno yard is looked at from the Inferno: its HUD
    // shows the own purse as Bone, Coal, Sulfur and Magma, so the realm is
    // set before the HUD draws its icons.
    if (this.target?.inferno) {
      setResourceRealm("inferno");
      // Flash's `iview` played the Inferno yard tune (`game/sound/tunes.ts`, WP 7.2).
      setScreenTune("infernoYard");
    }
    context.stage.addChild(this.renderer.root);
    this.renderer.attach(context.renderer);

    /*
     * The HUD redesign (#171, option B, "a game, not a dashboard"): the
     * amounts and the account along the top (`Hud`'s corner), and the yard's
     * doors as round buttons along the bottom (`YardDock`). Map is the way to
     * the world; on a visit, Home is the way back.
     */
    // The new HUD arrangement (owner's grilling, 16 Dec 2026), the default
    // (`?hud=old` shows the one before): the player's own yards only (home,
    // outposts, the Inferno); a visit, the tribe editor and the Wasteland keep the old.
    const hudNew = hudNewOn() && !this.target && !this.tribe;
    this.unmarkHud?.();
    this.unmarkHud = markHudNew(hudNew);
    this.hud = new Hud({
      scenes: [],
      layout: "corner",
      onSceneSelect: (id) => context.goTo(id),
      onAchievementsOpen: () => this.clearRightSide(),
      onSignOut: () => {
        logout();
        context.goTo(SceneName.LOGIN);
      },
      // The Friends list's Visit (#372).
      onVisitFriend: (friend) => this.visitFriendYard(friend),
      // The Friends list's Message: the conversation with them.
      ...(!this.target && {
        onMessageFriend: (friend: Friend) =>
          this.messages?.openWith({ userid: friend.userid, name: friend.username }),
      }),
    });
    this.hud.setActiveScene(SceneName.YARD);
    this.hud.mount(context.overlay.content);
    // A friend's yard has no readouts (`visitReward.ts`), from the first frame.
    this.hud.setReadoutsHidden(this.target?.kind === "friend");

    // Not over a look at another player's yard or a camp (bug report 111): see chatOnYard.
    if (chatOnYard(this.target)) {
      this.messages = new MessagesDoor({
        container: context.overlay.content,
        // A new message shows at once (owner, beta 7): pushed over world chat, else asked every 45 s.
        live: { chat: worldChat },
        onOpen: () => this.clearRightSide(),
        onOpenAttacks: () => this.showAttacks(),
        onVisit: (userId) => this.viewChatPlayer(userId),
        onShowOnMap: (cell) => {
          setMapFocus({ cell, open: true });
          context.goTo(sceneForMap(MapRoomChoice.MAP_ROOM_2));
        },
        // An invitation to move accepted here (#205): its price left the pool, which the server now holds.
        onInviteAccepted: () => void this.store?.refresh(),
        // An alliance invite accepted here (beta 7): the yard's load carries the alliance.
        onAllianceJoined: () => void this.store?.refresh(),
      });
    }
    this.chat = chatOnYard(this.target)
      ? new WorldChatBox({
          ...(this.messages && { messages: this.messages.tab }),
          session: worldChat,
          api: chatApi,
          container: context.overlay.content,
          // The new HUD's chat drawer: Chat and My yards (the yard switcher's list).
          ...(hudNew && { page: { id: YARDS_PAGE, label: "My yards" } }),
          onViewYard: (userId) => this.viewChatPlayer(userId),
          // An Alliance room under-attack alert's Map button (beta 7): the map, opened on that yard.
          onShowOnMap: (cell) => {
            setMapFocus({ cell: { col: cell.x, row: cell.y }, open: true });
            context.goTo(sceneForMap(MapRoomChoice.MAP_ROOM_2));
          },
        })
      : null;
    this.messages?.attach(this.chat);

    this.notices.mount(context.overlay.content);
    this.notices.element.classList.add("yard-notices");

    this.status = document.createElement("div");
    this.status.className = "cell-readout";
    this.status.textContent = `Loading ${whose}…`;

    /*
     * Layout is the way into the planner (P does the same), and like Build
     * (§5.3) is the own yard's only, left out of a visit; Build is disabled
     * until the yard's store is up, because every tile reads it. A visit's way
     * into the attack (§4.1) is left out entirely, not disabled, when the
     * map's gate refused — the yard says why once it opens (#153) — and is disabled
     * until the yard has loaded, so an attack cannot start against a yard that
     * failed to open.
     */
    const target = this.target;
    // A Frozen Wasteland yard's View: its own bar (its name and damage, Attack or Help attack, Back to map), no dock.
    const look = target?.wastelandLook;
    if (look) {
      this.wastelandView = new WastelandViewBar({
        look,
        onAttack: () => this.attackFromWastelandView(),
        onBack: () => this.backToWasteland(),
      }).mount(context.overlay.content);
    }
    const dock = look
      ? null
      : new YardDock({
          ...yardDockOptions(target, {
            map: () => this.openMap(),
            home: () => {
              // A look at another player's Inferno yard goes home to the own Inferno yard (WP 3.4).
              if (target?.inferno) backToInferno(false);
              context.goTo(SceneName.YARD);
            },
            layout: () => this.togglePlanner(),
            build: () => this.toggleBuildMenu(),
            yardSelect: (next) => this.openOwnYard(next),
            kits: () => this.openKits(),
            attack: () => void this.startAttack(),
          }),
          // The new HUD: Layout has its own button; the yards list is the chat's My yards tab.
          ...(hudNew && { bubbleItems: HUD_NEW_BUBBLES, yardsDrawer: this.yardsDrawer() }),
        }).mount(context.overlay.content);
    this.dock = dock;
    dock?.setLayout({
      disabled: true,
      open: false,
      label: "Layout",
      title: `Loading ${whose}…`,
    });
    if (target?.attack) {
      dock?.setAttack({ disabled: true, title: `Attack ${target.name}'s yard` });
    }
    if (!target && !this.tribe) {
      // The Friends button beside Map; its window opens in the middle (owner, 9 Nov 2026).
      this.friendsButton = new FriendsButton({
        modal: context.overlay.modal,
        onVisit: (friend) => this.visitFriendYard(friend),
        onMessage: (friend) => this.messages?.openWith({ userid: friend.userid, name: friend.username }),
      }).mount(context.overlay.content);
      // A collected gift lands in this pool; the Gifts tab warns against its caps.
      this.clearPlayerPool = setPlayerPool({
        read: () => (this.store ? { resources: this.store.resources, caps: this.store.caps } : null),
        refresh: () => void this.store?.refresh(),
      });
      // A friend-test notice opens the Baiter window's tab (beta 9 #4).
      // Its own undo: the canvas targets' list is cleared whenever the camera is set up again.
      this.clearBaiterOpener?.();
      this.clearBaiterOpener = setBaiterOpener((view) => {
        if (this.store?.kind === "main" || view === "invitedMe") this.openBaiterView(view);
        else this.notices.show("baiter-friend", "Tests of your yard are in your main yard's Baiter.", { level: "info", timeoutMs: 6_000 });
      });
      // Defences (#363, owner §12.1): shown once the load says Map Room 2.
      this.defences = new DefencesDoor({
        container: context.overlay.content,
        onOpen: () => this.clearRightSide(),
        onWatch: (run) => {
          setWatchRun(run);
          context.goTo(SceneName.WATCH);
        },
      });
      this.dock?.placeInRow(this.defences.button.element);
      // Alliances (beta 7): in the More fan beside Defences, shown on Map Room 2; the Observatory's panel opens it too.
      this.alliance = new AllianceDoor({
        container: context.overlay.modal,
        onOpen: () => {
          this.defences?.close();
        },
        onBuildObservatory: () => this.openBuildMenu(OBSERVATORY_TYPE),
        onOpenMap: () => this.openMap(),
        onChanged: () => void this.store?.refresh(),
        // Joined, founded, left or kicked: the More menu's button follows at once.
        onMembership: () => {
          if (this.store) this.showDefences(this.store);
        },
      });
      this.defences.button.element.after(this.alliance.button);
      // Reports (owner, 12 Nov 2026): last in the More fan, shown only to moderators (the server says who).
      this.reports = new ReportsDoor({
        role: mailRoleForSession(),
        container: context.overlay.modal,
        onOpen: () => {
          this.defences?.close();
          this.alliance?.close();
        },
      });
      this.alliance.button.after(this.reports.button);
    }
    // The hover status line is gone in the new HUD (owner, 16 Dec 2026).
    if (!hudNew) context.overlay.content.append(this.status);
    if (hudNew && dock) this.arrangeNewHud(context.overlay.content, dock);
    this.inset = { top: this.hud.element.getBoundingClientRect().bottom, bottom: 0 };

    window.addEventListener("keydown", this.onKeyDown);
    document.addEventListener("visibilitychange", this.onVisibilityChange);
    // A window opening in the middle closes the building panel (owner, 9 Nov
    // 2026, option A), as the Build menu always did. Every building's panel
    // is in its own middle window since 17 Dec 2026, which another middle
    // window (or sheet, on a phone) shuts anyway; this is for a friend's
    // building's help panel, still on the right.
    this.stopCentreWatch = onCentreWindowOpen(() => {
      // Not the building's own window: it holds the panel.
      if (openCentreWindow() !== null && openCentreWindow() === this.buildingWindow?.element) return;
      if (centredLayout()) this.select(null);
    });

    // The right dock: a friend's building's help panel only (every building's
    // own panel is a middle window since 17 Dec 2026).
    this.panelDock = document.createElement("div");
    this.panelDock.className = "map-dock map-dock--right";
    context.overlay.content.append(this.panelDock);

    if (!target && !this.tribe) this.startAttackGuard(context);

    // Daydream is offered on the own Modern main yard only (owner, 5 Dec 2026):
    // a bubble in the More fan and the idle warning's offer (`App.ts`).
    if (this.ownMainYard()) {
      this.withdrawYardView = offerYardView({
        enter: (how) => this.enterYardView(how),
        // Never over unsaved planner work, a compare, or a yard being attacked.
        ready: () => this.yard !== null && !this.planner && !this.compare && !this.attackGuard?.locked && !sceneLocked(),
      });
      this.daydreamButton = new DaydreamButton();
      this.dock?.placeInRow(this.daydreamButton.element);
    }
    // A Style, Music or Monster detail change waits for unsaved planner work to be saved or dropped.
    this.releaseReload ??= holdReload(() => (this.planner?.hasUnsavedChanges ? "planner" : null));
    if (import.meta.env.DEV) {
      // For the browser checks: the living yard's state and the scene's own frame cost.
      const dev = window as unknown as Record<string, unknown>;
      dev["__yardAmbient"] = () => this.renderer.ambientState;
      dev["__yardFrameCost"] = () => this.frameCostMs;
    }

    await this.load();
    // Settings, open when its own reload fired (Style, Music or Monster detail),
    // opens again where it was, once the own yard is in (owner, 11 Dec 2026).
    if (this.context && this.yard && !this.target && !this.tribe) {
      const place = takeSettingsPlace();
      if (place) this.hud?.reopenSettings(place);
    }
  }

  /**
   * Opens Daydream (the app has already gone offline, `App.ts`): the HUD
   * and every window hidden, building picks off, the Back bar ready on a
   * tap, the screen kept awake, and the camera drifting. Opened for the
   * player when their protection ran out (`wakeOnTap`), a tap wakes them.
   */
  private enterYardView(how: YardViewEntry = {}): void {
    const context = this.context;
    if (!context || this.yardView) return;
    if (this.planner) this.closePlanner();
    this.select(null);
    this.renderer.setRangeHover(null);
    // No picks: a tap shows the bar, a drag still pans and a pinch zooms.
    this.input?.detach();
    this.input = null;
    const host = context.overlay.root.parentElement ?? document.body;
    host.classList.add("is-yard-view");
    const bar = new YardViewBar(host, undefined, { wakeOnTap: how.wakeOnTap ?? false });
    bar.mount();
    const touched = (): void => {
      if (this.yardView) this.yardView.lastTouch = performance.now() / 1000;
    };
    const canvas = context.canvas;
    for (const type of ["pointerdown", "wheel"] as const) canvas.addEventListener(type, touched, { passive: true });
    this.yardView = {
      bar,
      wake: keepScreenAwake(),
      stopListening: () => {
        for (const type of ["pointerdown", "wheel"] as const) canvas.removeEventListener(type, touched);
        host.classList.remove("is-yard-view");
      },
      clock: 0,
      lastTouch: Number.NEGATIVE_INFINITY,
    };
  }

  /** Daydream's drift, one frame: only while the player has not touched the camera for a while. */
  private driftYardView(camera: Camera, deltaSeconds: number): void {
    const view = this.yardView;
    const yard = this.yard;
    if (!view || !yard) return;
    view.clock += Math.min(deltaSeconds, 0.1);
    if (camera.isInteracting || performance.now() / 1000 - view.lastTouch < DRIFT_RESUME_SECONDS) return;
    const rect = camera.visibleWorldRect();
    const centre = { x: (rect.left + rect.right) / 2, y: (rect.top + rect.bottom) / 2 };
    // Round the buildings, not the whole plot, and always on them (`driftArea`).
    const spots = yard.buildings.length > 0 ? yard.buildings.map((one) => ({ x: one.centreX, y: one.centreY })) : yard.bounds.corners;
    const area = driftArea(spots, { halfWidth: (rect.right - rect.left) / 2, halfHeight: (rect.bottom - rect.top) / 2 });
    camera.centreOn(driftStep(centre, view.clock, deltaSeconds, area));
    camera.dirty = true;
  }

  private endYardView(): void {
    const view = this.yardView;
    this.yardView = null;
    if (!view) return;
    // The yard goes back to the day (owner, 6 Dec 2026), should it outlive this screen.
    leaveYardView();
    view.stopListening();
    view.wake();
    view.bar.destroy();
  }

  /**
   * The player's own main yard in the Modern look: where the living yard and
   * Daydream are (in production while shipped, `ambient/ship.ts`).
   */
  private ownMainYard(): boolean {
    return livingYardOn() && ambientAllowed({ classic: classicLook(), kind: this.own.kind, own: !this.target && !this.tribe });
  }

  exit(): void {
    this.visitLink?.stop();
    this.visitLink = null;
    this.smooth?.stop();
    this.smooth = null;
    this.smoothReady = false;
    this.withdrawYardView?.();
    this.withdrawYardView = null;
    this.releaseReload?.();
    this.releaseReload = null;
    this.daydreamButton?.destroy();
    this.daydreamButton = null;
    this.endYardView();
    presence.setScreen(ELSEWHERE);
    this.clearBaiterOpener?.();
    this.clearBaiterOpener = null;
    this.releaseRaidSheets?.();
    this.stopSupportOffer?.();
    this.stopSupportOffer = null;
    this.stopCountryAsk?.();
    this.stopCountryAsk = null;
    this.tribeBar?.close();
    this.tribeBar = null;
    this.tribePicker?.close();
    this.tribePicker = null;
    this.tribeOpenButton?.remove();
    this.tribeOpenButton = null;
    // Leaving the screen leaves the tribe editor: the yard routes go to the server again.
    if (this.tribe) endTribeEdit();
    this.tribe = null;
    for (const unregister of this.unregisterTargets.splice(0)) unregister();
    this.attackGuard?.destroy();
    this.attackGuard = null;
    window.removeEventListener("keydown", this.onKeyDown);
    document.removeEventListener("visibilitychange", this.onVisibilityChange);
    this.stopCentreWatch?.();
    this.stopCentreWatch = null;
    this.dropStore();
    this.endCompare();
    this.planner?.destroy();
    this.planner = null;
    this.messages?.destroy();
    this.messages = null;
    this.defences?.destroy();
    this.defences = null;
    this.alliance?.destroy();
    this.alliance = null;
    this.reports?.destroy();
    this.reports = null;
    this.chat?.destroy();
    this.chat = null;
    this.friendsButton?.destroy();
    this.friendsButton = null;
    this.clearPlayerPool?.();
    this.clearPlayerPool = null;
    this.stopHelpedWatch?.();
    this.stopHelpedWatch = null;
    this.helpPanel?.close();
    this.helpPanel = null;
    this.helpFx?.cancel();
    this.helpFx = null;
    this.helpAllBar?.destroy();
    this.helpAllBar = null;
    this.stopHopWatch?.();
    this.stopHopWatch = null;
    this.friendHop?.destroy();
    this.friendHop = null;
    this.visitHolderWatch?.disconnect();
    this.visitHolderWatch = null;
    this.visitHolder?.remove();
    this.visitHolder = null;
    if (this.helpMarkTimer) clearInterval(this.helpMarkTimer);
    this.helpMarkTimer = null;
    this.helpMarksFramed = false;
    this.renderer.setHelpMarksTop(null);
    if (import.meta.env.DEV) delete (window as unknown as { __helpMarks?: unknown }).__helpMarks;
    this.helpBlock = null;
    this.visitorPool = null;
    this.hudArranger?.destroy();
    this.hudArranger = null;
    this.dock?.destroy();
    this.dock = null;
    this.unmarkHud?.();
    this.unmarkHud = null;
    this.wastelandView?.destroy();
    this.wastelandView = null;
    this.input?.detach();
    this.input = null;
    this.camera?.detach();
    this.camera = null;
    this.glide = null;
    this.cardRoom = 0;

    this.minimap?.destroy();
    this.minimap = null;
    this.zoomControl?.destroy();
    this.zoomControl = null;
    this.viewTools?.remove();
    this.viewTools = null;

    this.panel?.close();
    this.panel = null;
    this.panelDock?.remove();
    this.panelDock = null;
    this.closeTrojanLetter();
    this.closeGiftLetter();
    this.status?.remove();
    this.status = null;

    this.hud?.destroy();
    this.hud = null;
    this.notices.destroy();
    this.renderer.destroy();
    this.yard = null;
    this.context = null;
  }

  resize(width: number, height: number): void {
    this.canvasWidth = width;
    this.canvasHeight = height;
    // In compare the camera sees the plan's pane, not the whole canvas.
    const pane = this.compare ? this.compare.resize(width, height)[0] : { width, height };
    this.viewportWidth = pane.width;
    this.viewportHeight = pane.height;
    this.camera?.resize(pane.width, pane.height);
    if (this.yard) this.applyZoomLimits(pane.width, pane.height);
    // A friend's yard keeps its top edge clear of the visit bar at any size.
    if (this.visitHolder) this.applyVisitExtent();
    this.placeCompareLabels();
    // A different viewport is a different visible rectangle even when the
    // camera did not move.
    this.minimap?.markDirty();
  }

  update(deltaSeconds: number): void {
    const started = performance.now();
    const camera = this.camera;

    if (camera && this.yardView) this.driftYardView(camera, deltaSeconds);
    if (camera && this.glide?.running) {
      this.glide.step(deltaSeconds);
      camera.dirty = true;
    }
    if (camera) {
      if (camera.dirty) {
        camera.dirty = false;
        this.movedAt = started;
        this.renderer.root.scale.set(camera.zoom);
        this.renderer.root.position.set(
          -camera.position.x * camera.zoom,
          -camera.position.y * camera.zoom,
        );
        this.renderer.setZoom(camera.zoom);
        this.placement?.setZoom(camera.zoom);
        this.compare?.place(camera);
        // The camera is the only thing that knows a wheel or a pinch happened;
        // it goes straight through `Camera`'s own listeners without passing
        // through this scene, so this is where the slider and the minimap find
        // out about it.
        this.zoomControl?.setZoom(camera.zoom);
        this.minimap?.markDirty();
      }

      const view = camera.visibleWorldRect();
      this.renderer.draw(
        {
          x: view.left,
          y: view.top,
          width: view.right - view.left,
          height: view.bottom - view.top,
        },
        deltaSeconds,
      );
    }

    if (camera && this.compare) {
      const view = camera.visibleWorldRect();
      this.compare.draw(
        { x: view.left, y: view.top, width: view.right - view.left, height: view.bottom - view.top },
        deltaSeconds,
      );
    }

    // A no-op on every frame nothing moved; see YardMinimap's dirty flag.
    this.minimap?.draw();

    this.sinceUiTick += deltaSeconds;
    // Daydream is offline with no HUD: nothing to count down or show.
    if (this.sinceUiTick >= UI_TICK_SECONDS && !this.yardView) {
      this.sinceUiTick = 0;
      // Not while the planner is open: a flip rebuilds the sprites, which a
      // drag in progress holds. The jobs stay due and flip on the first tick
      // after it closes.
      if (!this.planner) this.store?.tick();
      this.panel?.tick(Date.now() / 1000);
      this.buildingWindow?.tick();
      this.siege?.tick();
      this.shop?.tick();
      this.refreshStatus();
    }

    this.smooth?.frame(this.smoothCounts(started));

    // Exponential moving average: one slow frame should show, not dominate.
    this.frameCostMs += (performance.now() - started - this.frameCostMs) * 0.1;
  }

  /**
   * Whether this frame is one the smoothness guard counts: the yard loaded and shown as itself (not
   * the planner, not Daydream), and the player panning, or the living yard's weather moving.
   */
  private smoothCounts(now: number): boolean {
    if (!this.smoothReady || !this.camera || this.planner || this.yardView) return false;
    if (this.renderer.view !== YardView.ISO) return false;
    return now - this.movedAt < SMOOTH_PAN_MS || this.renderer.ambientState.isActive;
  }

  /**
   * The yard's steps (`game/smooth/smoothGuard.ts`): the weather to Clear where the living yard
   * shows a weather (and no story storm holds it), then the look to Low. Both show at once through
   * the renderer's own watch on the marks (`YardRenderer.unwatchSmooth`).
   */
  private makeSmoothGuard(context: SceneContext): SmoothGuard {
    const guard = new SmoothGuard({
      scene: "yard",
      changes: (step) => {
        if (step === "weather") {
          const ambient = this.renderer.ambientState;
          return ambient.isActive && ambient.weatherNow !== "clear" && !this.renderer.frostStorm && !this.renderer.frostSnow;
        }
        return step === "low" && yardLookQuality() !== "low";
      },
      apply: () => undefined,
      notify: (text) => this.notices.show("smooth-guard", text, { level: "info", timeoutMs: SMOOTH_NOTE_MS }),
      report: (step, verdict) => reportGraphicsProblem("smooth-step", `yard ${step}`, smoothReportWords("yard", step, verdict)),
      covered: windowCoverWatch(() => context.overlay.content),
    });
    if (import.meta.env.DEV) {
      // For the browser checks and film scripts: take the next step now, as a slow yard would.
      (window as unknown as { __smoothStep?: () => boolean }).__smoothStep = () =>
        guard.stepDown({ fps: 0, slowShare: 0, judgedMs: 0 });
      // And the living yard itself, to film a storm whitening the ground from the start.
      (window as unknown as { __yardAmbient?: () => unknown }).__yardAmbient = () => this.renderer.ambientState;
    }
    return guard;
  }

  /* ── Loading ────────────────────────────────────────────────────────────── */

  /**
   * Switches between the isometric yard and the planner's blueprint.
   *
   * The two views are different worlds under one camera, so the camera is
   * re-bounded and its zoom floor recomputed, and the point that was in the
   * middle of the screen is carried across in yard units so the player is
   * looking at the same part of the yard afterwards.
   */
  private setView(view: YardView): void {
    const camera = this.camera;
    if (!camera) return;
    if (this.renderer.view === view) return;

    const middle = camera.screenToWorld({
      x: this.viewportWidth / 2,
      y: this.viewportHeight / 2,
    });
    const focus = this.renderer.worldToYard(middle.x, middle.y);

    this.renderer.setView(view);
    this.compare?.setView(view);
    this.boundCamera();
    this.applyZoomLimits(this.viewportWidth, this.viewportHeight);
    camera.centreOn(this.renderer.yardToWorld(focus.x, focus.y));
    camera.dirty = true;
    // A different world size and a different projection: everything the
    // minimap draws is in the other view's coordinates now.
    this.minimap?.markDirty();
  }

  /**
   * Loads the yard, one load at a time: Retry tapped again while one is on its
   * way waits for that one. Each answer mounts the yard, and eight of them once
   * left seven yards' taps and drags listening on the canvas (patch 13.7).
   */
  private load(): Promise<void> {
    this.loading ??= this.loadOnce().finally(() => (this.loading = null));
    return this.loading;
  }

  private async loadOnce(): Promise<void> {
    const context = this.context;
    if (!context) return;
    // A yard loading is not one the guard judges.
    this.smoothReady = false;

    const target = this.target;
    const own = this.own;
    const whose = this.whose();

    try {
      // The own-yard load that sent a player with no Map Room here from the
      // map door (issue #162), when there was one: always the main yard's.
      const tribe = this.tribe;
      const primed = !target && !tribe && own.kind === "main" ? takePrimedOwnYard() : null;
      // The tribe editor's camp yard comes from the editor, never the player's row.
      const response = tribe ? tribe.sim.yard() : (primed ?? (await loadYardFor(target, undefined, own)));
      // The scene may have been swapped out while the request was in flight.
      if (this.context !== context) return;
      // The Inferno load names the yard, whose baseid every yard route sends.
      if (!target && own.kind === "inferno" && response.baseid) {
        this.own = infernoTarget(String(response.baseid));
      }

      // A visit is somebody else's yard: open grass and no plot edge, as the
      // Flash client drew it outside BUILD mode. The own yard keeps its edge,
      // and is held by a store from here on.
      const store = target ? null : this.startStore(response, context);
      // A local test server's `QUIET_LOGIN` (`game/quietLogin.ts`): the own yard's load says so.
      if (store && !tribe) setQuietLoginFrom(response);
      const yard = store ? store.yard : readYard(response, { foreign: true });
      this.yard = yard;
      this.save = response;
      this.notices.clear("yard-load");
      // The guard counts from here, after its settling time (the pictures still arrive meanwhile).
      this.smoothReady = true;
      this.smooth?.start();
      // Daydream can open now the yard is in (`ambient/yardView.ts`).
      yardViewChanged();
      // The owner's load carries world chat's token and room (#282).
      const chat = target || tribe ? null : chatConfigFrom(response, getSession()?.userId ?? 0, location.protocol === "https:");
      // Only the main yard's load says which alliance the player is in; an
      // outpost's or the Inferno's leaves the Alliance room as it was.
      if (chat) worldChat.configure(store?.kind === "main" ? chat : { ...chat, alliance: undefined });
      // The alliance's strengths and weaknesses, for prices outside the yard store (Starter Kits, outpost hatching).
      if (!target && !tribe && store?.kind === "main") {
        setCurrentAllianceBonuses(response.alliancedata);
        // The store started (and drew the More menu) before this was known: the Alliance button asks again.
        this.showDefences(store);
        // Alliance trading's switch, for chat's Send and Trade buttons (off in beta 7).
        setAllianceTradeFrom(response.alliancedata);
      }
      // Once, after login: where the player is from, for a country chat room
      // (owner 3 Nov 2026). The server sends `countryask` until it is answered or put off.
      // Not over Bob's guided start (owner, 11 Dec 2026): it waits until the guide is over.
      this.stopCountryAsk?.();
      this.stopCountryAsk = null;
      if (store?.kind === "main" && response.countryask && !quietLogin()) {
        // It takes its turn after the Notice Board and the other pop-ups (beta 12: it used to open over them).
        let stopWait: (() => void) | null = null;
        const stopGuide = afterGuide(store, () => {
          stopWait = whenScreenFree(
            () => boardHoldsScreen() || isPopupOver(document.body),
            () => {
              this.stopCountryAsk = null;
              if (this.context !== context || this.store !== store) return;
              openCountryPrompt({
                container: context.overlay.modal,
                onSaved: (settings) => worldChat.setCountryRoom(settings.countryChannel, settings.country),
              });
            },
          );
        });
        this.stopCountryAsk = () => {
          stopGuide();
          stopWait?.();
        };
      }
      // The rare "Support the game" reminder may show only here, on the own
      // main yard, and never while Bob's guided start runs
      // (`game/support/supportReminder.ts` keeps the rest of the rule).
      this.stopSupportOffer?.();
      this.stopSupportOffer = null;
      if (store?.kind === "main" && !tribe && !quietLogin()) {
        this.stopSupportOffer = supportReminder.offer(() => {
          if (this.context !== context || this.store !== store) return null;
          const guide = store.save.onboarding?.guide.state;
          // Not while the Notice Board has the screen (beta 12): it waits its turn.
          if (boardHoldsScreen()) return null;
          return guide === "pending" || guide === "active" ? null : context.overlay.modal;
        });
      }
      // Which look the player uses, for the owner's dashboard (owner 4 Nov 2026): once per load.
      if (store?.kind === "main") reportLook();
      // Map Room 2's code, shaders and pictures, once the yard has gone quiet (`mr2Prewarm.ts`).
      if (store && !tribe) this.watchMr2Prewarm(store, context);

      // The planner's entry rule: the own yard's, never a visit's. The
      // Inferno yard has one too (owner decision 2026-10-29), unlike Flash's.
      this.access = plannerAccessFor(target);
      this.refreshPlannerButton();

      // Bars over running jobs are the own yard's alone (#139), on the
      // store's server-corrected clock.
      this.renderer.setJobClock(store ? () => store.now() : null);
      // Harvesters, hatcheries and the rest animate only while working
      // (#255): read off the store's save on its clock, or the visit's load.
      this.renderer.setWork(
        store ? { save: () => store.save, now: () => store.now() } : this.visitWork(response),
      );
      // Safe mode's mark, before the yard's art starts loading (patch 7.11).
      noteYardLoading();
      this.renderer.show(yard);
      // Buildings first (beta 9): a raid's or the Trojan Horse's sheets warmed
      // here wait until this yard's pictures are in, as its monsters' do.
      if (!this.releaseRaidSheets) {
        const release = raidSheetQueue.hold();
        this.releaseRaidSheets = release;
        void this.renderer.artIn.then(release);
      }
      // The last attack's pictures come off the graphics card once this yard's own are in
      // (`attackArt.ts`, beta 9): Pixi's collector took 60-95 s, 45-55 MB on a phone meanwhile.
      void this.renderer.artIn.then(() => {
        // A moment later, so the yard has drawn (and so kept) what it uses.
        // Asked again while no frame is being drawn (a hidden tab), for up to a minute.
        let tries = 0;
        const free = (): void => {
          if (this.context !== context) return;
          const result = freeAttackArt((context.renderer as { gc?: TextureCollector }).gc);
          if (result === "wait" && ++tries < 240) setTimeout(free, 250);
        };
        setTimeout(free, UNUSED_MS + 500);
      });
      // What lives on the yard (#158). A visit's load carries the defender's
      // monsters, champion and workers, which Flash drew there too (#159).
      this.renderer.setLife(yardLifeOf(response, yard, store ? "own" : "visit"));
      // A visitor never sees another yard's traps (`BTRAP.as:33-43`, #66);
      // the player's own yard shows them, as build mode always did.
      if (target) concealTraps(this.renderer, yard);
      this.startCamera(yard, context);
      // The Trojan Horse was just placed (issue #327, design §3.1): the
      // camera pans to it once, no popup, no sound. Own main yard only —
      // `trojanNew` never comes with a visit's or an outpost's load.
      // A horse on the own main yard: its army's small sheets start now, as
      // its fight has no warning to fetch them in (`raidSheets.ts`).
      if (store?.kind === "main" && findTrojanHorse(yard.buildings)) warmTrojanSheets(false);
      if (store?.kind === "main" && findChristmasGift(yard.buildings)) warmGiftSheets(false);
      // The Krallen Hunt took a level, or Krallen, since the last load
      // (owner, 13 Nov 2026): told once, the server marks it told.
      const krallenPenalty = store?.kind === "main" ? krallenPenaltyNotice(response.krallenpenalty ?? []) : null;
      if (krallenPenalty) this.notices.show("krallen-penalty", krallenPenalty, { level: "warning", timeoutMs: 10_000 });
      // So does the Christmas present (beta 13), whose own load says so.
      if (store?.kind === "main" && (response.trojanNew || response.christmasgift?.new)) {
        const prop = response.christmasgift?.new ? findChristmasGift(yard.buildings) : findTrojanHorse(yard.buildings);
        if (prop && this.camera) {
          this.camera.centreOn({ x: prop.centreX, y: prop.centreY });
          this.camera.dirty = true;
        }
      }

      // A visit's response carries the defender's pool, not the player's, so
      // the HUD shows the visitor's own, as the map read it (#60), and never
      // somebody else's twigs as if they were the player's own.
      const pool = hudPoolFor(target, yard);
      if (pool) this.hud?.setResources(pool.resources, pool.credits);
      this.visitorPool = target ? pool : null;
      // A friend's yard (#372, #374): the helping line and the wrenches.
      if (target?.kind === "friend") this.startHelping(response as HelpYardResponse, target.name);
      this.wastelandView?.setReady(true);
      if (this.target?.attack) {
        this.dock?.setAttack({ disabled: false, title: `Attack ${this.target.name}'s yard` });
      } else {
        const refused = refusalNotice(this.target);
        if (refused) this.notices.show("attack-refused", refused, { level: "info" });
      }
      if (target && response.yardlive) this.startVisitLive(response.yardlive);
      this.refreshBuildButton();
      // Once the yard is drawn, because the first answer may redraw it.
      store?.start();
      if (tribe) {
        // The tribe editor: none of the player's own yard's packages, pings or helps.
        presence.setScreen(ELSEWHERE);
        this.startTribeBar(tribe, context);
        return;
      }
      // The tutorial's packages (issue #227), then the screen event they listen for.
      if (store) this.mountPlugins(store, context);
      // The presence ping says the player is here (#226): a raid may be due.
      this.tellPresence();
      // What the screen the player came from asked for, on the own yard only.
      if (store) this.applyIntent(consumeYardIntent());
      // Dev only: `?baiterView=invite` opens the Baiter window on a friend tab, for pictures and checks
      // (`?arena=1&baiterView=arena`: on the local test game's Champion Arena).
      if (import.meta.env.DEV && store?.kind === "main") {
        const view = new URLSearchParams(window.location.search).get("baiterView");
        if (view === "army" || view === "invite" || view === "invitedMe" || view === "results" || view === "arena") {
          this.openBaiterView(view);
        }
      }
      if (store?.kind === "outpost") this.arriveAtOutpost(store, context);
      // A friend's help landing while the player is here refreshes the yard (#374).
      if (store?.kind === "main") this.watchHelps(store);
      // The tribe yard editor's way in, on a local server that has it on.
      if (store?.kind === "main") void this.offerTribeEditor(context);
    } catch (caught) {
      // No Inferno yard to open (the Descent not won, or the Inferno switched
      // off, both refusals rather than a lost sign-in): back to the main yard,
      // saying why.
      if (!target && own.kind === "inferno" && isInfernoClosed(caught)) {
        setYardIntent({ kind: "notice", text: (caught as Error).message || INFERNO_CLOSED_TEXT });
        context.goTo(SceneName.YARD);
        return;
      }
      if (caught instanceof ApiError && caught.isAuthFailure) {
        context.goTo(SceneName.LOGIN);
        return;
      }
      // A friend's yard that will not open (not friends any more, gone, the
      // server down) sends the player home, saying why (#372).
      if (target?.kind === "friend") {
        // A Next or Previous whose yard will not open: on to the friend
        // after, or back to the one the hop started from (`friendHop.ts`).
        // Not while the server is out of reach, which would try them all.
        const onward = caught instanceof NetworkError ? null : hopFailed(target.friend ?? 0, target.name);
        if (onward) {
          hopToFriend(onward, target.own);
          context.goTo(SceneName.YARD);
          return;
        }
        setYardIntent({ kind: "notice", text: visitFailureText(target.name, caught) });
        context.goTo(SceneName.YARD);
        return;
      }
      // A Wasteland yard that will not open (its ring ended, the call ended, the server down): back to its map, saying why.
      if (target?.wastelandLook) {
        this.backToWasteland(
          caught instanceof NetworkError
            ? `Could not reach the server to look at ${target.name}.`
            : caught instanceof ApiError && caught.message
              ? caught.message
              : `Could not load ${target.name}.`,
        );
        return;
      }
      // Another player's Inferno yard that will not open: back to the own Inferno yard, saying why (WP 3.4).
      if (target?.inferno) {
        setYardIntent({ kind: "notice", text: infernoViewFailureText(target.name, caught) });
        backToInferno(false);
        context.goTo(SceneName.YARD);
        return;
      }

      // Someone is attacking it: the lock says so, and loads it once they are done.
      if (!target && this.attackGuard && isUnderAttackRefusal(caught)) {
        this.attackGuard.refused();
        if (this.status) {
          this.status.hidden = false;
          this.status.textContent = "Your yard opens when the attack is over.";
        }
        return;
      }
      this.notices.show(
        "yard-load",
        caught instanceof NetworkError
          ? `Could not reach the server to load ${whose}.`
          : caught instanceof ApiError && target
            ? `Could not load ${whose}: ${caught.message}`
            : `Could not load ${whose}.`,
        {
          level: "error",
          actionLabel: "Retry",
          onAction: () => {
            // The tap was heard; the notice comes back if this load fails too.
            this.notices.clear("yard-load");
            void this.load();
          },
        },
      );
      if (this.status) {
        this.status.hidden = false;
        this.status.textContent = target
          ? "This yard did not load."
          : own.kind === "outpost"
            ? "Your outpost did not load."
            : own.kind === "inferno"
              ? "Your Inferno yard did not load."
              : "Your yard did not load.";
      }
    }
  }

  /**
   * Back from a Wasteland yard's View to the player's own map, the yard's card again (a friend's called yard's
   * card over the own map, never the friend's map); `notice` said there.
   */
  private backToWasteland(notice: string | null = null): void {
    const context = this.context;
    const look = this.target?.wastelandLook;
    if (!context || !look) return;
    handToRoom({ save: null, notice, owner: look.owner, own: this.target?.own, pick: this.target?.baseid ?? null });
    context.goTo(SceneName.WASTELAND);
  }

  /**
   * A Wasteland yard's View's Attack or Help attack: the real Wasteland attack
   * (`POST /bm/wasteland/attack/start`, `wastelandAttack.ts`), as the map's
   * card starts it, with the own main yard's housing. A refusal (the yard
   * taken by someone else's attack, nothing housed) is said here, the yard
   * left on the screen.
   */
  private async attackFromWastelandView(): Promise<void> {
    const context = this.context;
    const target = this.target;
    const look = target?.wastelandLook;
    if (!context || !target || !look?.go) return;
    const say = (message: string) => this.notices.show("wasteland-view", message, { level: "warning", timeoutMs: 6_000 });
    try {
      const save = await loadOwnYard({ screen: "map" });
      if (this.context !== context) return;
      await wastelandAttacker({
        save: () => save,
        notice: say,
        openAttack: (attack) => {
          setAttackTarget(attack);
          context.goTo(SceneName.ATTACK);
        },
      })(target.baseid, look.owner);
    } catch (caught) {
      if (this.context !== context) return;
      say(caught instanceof ApiError && caught.message ? caught.message : "Could not reach the server.");
    }
  }

  /**
   * Starts the attack from inside a visit (§F1 "Attacking from inside View
   * yard needs a second load").
   *
   * A view load minted no `attackid` and no session, so this is a genuine
   * second `/base/load`, now in attack mode. The yard already on screen stays
   * there while it resolves — there is no map screen in between — and the
   * response goes to the attack scene inside the target so it need not fetch
   * again. A refusal (protection, a truce, the defender online, range) comes
   * back as the server's own message and is shown here, with the yard intact.
   */
  private async startAttack(): Promise<void> {
    const attack = this.target?.attack;
    const context = this.context;
    if (!attack || !context || this.attacking) return;
    const title = `Attack ${attack.name}'s yard`;

    this.attacking = true;
    this.dock?.setAttack({ disabled: true, title });
    let confirmed = false;
    // Smart moving first (beta 9, `smartMoveFlow.ts`), as from the map: on a
    // camp whose saved Repeat army the yards in range lack, "Bring saved
    // army?", whose Move & attack goes straight into the battle.
    const windowed = showsAttackWindow(attack);
    const smart = windowed
      ? await smartMoveBeforeAttack({ modal: context.overlay.modal, attack })
      : ({ kind: "window", note: null } as const);
    if (this.context !== context) return;
    if (smart.kind === "moved") {
      setAttackTarget(smart.target);
      context.goTo(SceneName.ATTACK);
      return;
    }
    // Nothing moved in and nothing in range to send (the map let Attack
    // through for smart moving): said here, as the map would have.
    if (smart.kind === "window" && windowed && !hasAnythingToSend(attack.roster)) {
      this.notices.show("attack", NOTHING_IN_RANGE, { level: "info", timeoutMs: 4_000 });
    }
    // The map's attack window next (`ui/attack/AttackWindow.ts`): what the
    // player can bring, then Attack or Cancel, as from the map itself.
    // The shielded outposts in reach sit out when they can (desk card pvp-war1).
    const chosen =
      smart.kind !== "window"
        ? null
        : !windowed
          ? attack
          : hasAnythingToSend(attack.roster)
            ? await attackWindowWithShields(context.overlay.modal, attack, { note: smart.note })
            : null;
    if (chosen && this.context === context) {
      await attackWithFriendWarning(chosen, context.overlay.modal, () => {
        confirmed = true;
      });
    }
    if (!confirmed) {
      if (this.context !== context) return;
      this.attacking = false;
      this.dock?.setAttack({ disabled: false, title });
      return;
    }
    // What the window settled on: the roster without the shielded outposts, or with them.
    const target = chosen ?? attack;
    // The Attack button shows the start (busy) until the scene changes: no notice.
    this.dock?.setAttack({ disabled: true, title: `Starting the attack on ${attack.name}…`, busy: true });

    try {
      const load = await loadAttackOn(target);
      if (this.context !== context) return;
      setAttackTarget({ ...target, load });
      context.goTo(SceneName.ATTACK);
    } catch (caught) {
      if (this.context !== context) return;
      if (caught instanceof ApiError && caught.isAuthFailure) {
        context.goTo(SceneName.LOGIN);
        return;
      }
      // "New version": the card with its Reload button says it (`api/rulesStamp.ts`).
      if (isNewVersionRefusal(caught)) {
        this.attacking = false;
        this.dock?.setAttack({ disabled: false, title });
        return;
      }
      this.notices.show(
        "attack",
        caught instanceof NetworkError
          ? "Could not reach the server to start the attack."
          : caught instanceof Error
            ? `The attack could not start: ${caught.message}`
            : "The attack could not start.",
        { level: "error", timeoutMs: 8_000 },
      );
      this.attacking = false;
      this.dock?.setAttack({ disabled: false, title });
    }
  }

  /**
   * Puts the camera on the town hall, or on the middle of the plot when the
   * yard has none.
   *
   * The town hall is where a player's eye goes first and it is the one building
   * every yard is laid out around, so it is a better opening frame than the
   * geometric centre — which in a wide yard can be empty grass.
   */
  private startCamera(yard: Yard, context: SceneContext): void {
    this.roaming = false;
    const camera = new Camera({
      bounds: cameraReach(yard),
      maxZoom: MAX_ZOOM,
      minZoom: 0.05,
      zoom: OPENING_ZOOM,
    });
    camera.resize(this.viewportWidth, this.viewportHeight);
    this.applyZoomLimits(this.viewportWidth, this.viewportHeight, camera);
    this.renderer.setZoom(camera.zoom);

    const focus = yard.townHall
      ? { x: yard.townHall.centreX, y: yard.townHall.centreY }
      : { x: yard.bounds.width / 2, y: yard.bounds.height / 2 };
    camera.centreOn(focus);
    camera.dirty = true;

    camera.attach(context.canvas);
    this.camera = camera;
    this.registerTargets(camera, context);

    this.input = new YardInput({
      camera,
      canvas: context.canvas,
      pick: (x, y) => this.renderer.pick(x, y),
      // Carrying a new building, the ghost is what the pointer is over.
      onHover: (building, mouse) => {
        // Nor while the Planner draws a wall line: its Blocks are the outlines.
        const over = this.placement || this.planner?.drawingLine ? null : building;
        this.renderer.setHovered(over);
        // A defence's range oval: mouse only, not while carrying a building
        // or in the planner, which draws its own rings.
        this.renderer.setRangeHover(mouse && !this.planner ? over : null);
      },
      onSelect: (building) => this.tap(building),
      // Not while carrying a new building: that click is a drop.
      pickMushroom: (x, y) =>
        this.mushroomPicker && !this.planner && !this.placement
          ? this.renderer.pickMushroom(x, y)
          : null,
      onMushroom: (mushroom) => {
        if (sceneLocked()) return;
        this.select(null);
        void this.mushroomPicker?.pick(mushroom);
      },
      findsOnTop: () => this.renderer.findsOnTop,
      onZoomStep: (direction) => this.zoomBy(Math.pow(ZOOM_STEP, direction)),
      onZoomReset: () => this.fitYard(),
      onCancel: () => this.select(null),
    });
    this.input.attach();

    this.startViewTools(camera, context);
  }

  /**
   * Builds the Yard Planner's zoom control and minimap: the slider, Fit and
   * the minimap in the bottom-right corner, shown only while the planner is
   * open.
   *
   * Outside the planner the yard has no view tools on screen (owner, beta 12:
   * the bottom-right strip of +, -, Yard overview and music is "no longer
   * necessary"): zoom is the wheel, a pinch or the keys, and music is in the
   * Account menu.
   *
   * Both are created once the camera exists and destroyed with the scene; the
   * planner never owns them, it only marks the minimap dirty when it moves
   * something. That keeps the plan and the session free of any knowledge of
   * the DOM, which is the reason the planner reports through a callback rather
   * than being handed the canvas.
   */
  private startViewTools(camera: Camera, context: SceneContext): void {
    const tools = document.createElement("div");
    tools.className = "yard-viewtools";
    tools.hidden = !this.planner;
    context.overlay.content.append(tools);
    this.viewTools = tools;

    this.zoomControl = new ZoomControl({
      onZoom: (zoom) =>
        camera.zoomAt(zoom, { x: this.viewportWidth / 2, y: this.viewportHeight / 2 }),
      onStep: (direction) => this.zoomBy(Math.pow(ZOOM_STEP, direction)),
      onFit: () => this.fitYard(),
    }).mount(tools);
    this.zoomControl.setRange(this.fitZoom, MAX_ZOOM);
    this.zoomControl.setZoom(camera.zoom);

    this.minimap = new YardMinimap({
      renderer: this.renderer,
      camera,
      onJump: (world) => {
        camera.centreOn(world);
        camera.dirty = true;
      },
    }).mount(tools);
    this.minimap.refreshBuildings();

    this.placeViewTools();
  }

  /**
   * Keeps the planner's bottom-right furniture clear of its action bar, and
   * the status line above it on the left, where "Yard centre" is read (#56:
   * it sat behind the bar). Out of the planner the tools are hidden and the
   * line is back beside Map.
   *
   * The same number `applyZoomLimits` keeps the fit floor out from under, so
   * the two cannot disagree about where the bottom of the canvas is.
   */
  private placeViewTools(): void {
    const above = this.planner ? `calc(${this.inset.bottom}px + var(--space-3))` : "";
    if (this.status) this.status.style.bottom = above;
    if (!this.viewTools) return;
    this.viewTools.style.bottom = above;
  }

  /**
   * Sets the floor on zoom so the whole plot fits, and no further.
   *
   * Pulling back past the point where the yard fits shows nothing but the
   * surround, so the floor is the fit and `fitYard` is exactly `minZoom`.
   * Recomputed on resize because the fit depends on the viewport.
   */
  private applyZoomLimits(width: number, height: number, target = this.camera): void {
    const yard = this.yard;
    if (!yard || !target) return;

    const frame = this.renderer.fitRect();
    // The HUD, toolbar and (in planner mode) the two planner bars overlay the
    // canvas top and bottom, so the fit is against the band still visible
    // between them, not the whole canvas.
    const visibleHeight = Math.max(height - this.inset.top - this.inset.bottom, 1);
    const fit = Math.min(width / frame.width, visibleHeight / frame.height);
    this.fitZoom = Math.min(fit, MAX_ZOOM);
    // The camera enforces this floor itself, so wheel and pinch zoom (which go
    // straight through Camera's own listeners, not through this scene) respect
    // it too, not just the keyboard and toolbar paths that call back in here.
    target.setMinZoom(this.fitZoom);

    // The slider's left end *is* the fit floor, so it moves with it.
    this.zoomControl?.setRange(this.fitZoom, MAX_ZOOM);
    this.zoomControl?.setZoom(target.zoom);
  }

  private fitYard(): void {
    const camera = this.camera;
    const yard = this.yard;
    if (!camera || !yard) return;
    const frame = this.renderer.fitRect();
    camera.zoom = this.fitZoom;
    // Centre on the visible band, not the whole canvas: the same top/bottom
    // offset applied in applyZoomLimits, translated to a screen-space shift.
    const centreX = this.viewportWidth / 2;
    const centreY = this.viewportHeight / 2 + (this.inset.top - this.inset.bottom) / 2;
    camera.setPosition(
      frame.x + frame.width / 2 - centreX / camera.zoom,
      frame.y + frame.height / 2 - centreY / camera.zoom,
    );
    camera.dirty = true;
  }

  /**
   * Called by the planner (and, back to the default, when it closes) with how
   * much of the canvas its bars cover. Recomputes the fit against the new
   * band immediately, matching a viewport resize.
   */
  private setInset(inset: { top: number; bottom: number }): void {
    this.inset = inset;
    this.applyZoomLimits(this.viewportWidth, this.viewportHeight);
    this.placeViewTools();
  }

  private zoomBy(factor: number): void {
    const camera = this.camera;
    if (!camera) return;
    // The floor lives on the camera now (see applyZoomLimits), so this needs
    // no clamp of its own.
    camera.zoomBy(factor, { x: this.viewportWidth / 2, y: this.viewportHeight / 2 });
  }

  /* ── Selection ──────────────────────────────────────────────────────────── */

  /**
   * A tap on the yard. On the player's own yard a harvester with something
   * to bank banks it — one request, through the store's queue — as its panel
   * opens (design §5.1, decision D12), and the amount rises off the building
   * when the answer comes. Anything else is a plain selection.
   */
  private tap(building: YardBuilding | null): void {
    // Carrying a new building, a click is a drop, which the placement takes.
    if (this.placement) return;
    // Frostmaw's scene has the yard (owner, 10 Dec 2026): a tap does nothing until the watchers have gone.
    if (sceneLocked()) return;
    if (building?.type === TROJAN_HORSE_TYPE) {
      // Never selectable or movable (design §3, §8): own yard, build mode,
      // opens the letter; a visit, an attack or the planner does nothing,
      // the same as Flash's untargetable prop (`champions.ts`).
      if (this.binding && !this.planner) this.openTrojanLetter();
      return;
    }
    if (building?.type === CHRISTMAS_GIFT_TYPE) {
      // As the horse: the own yard in build mode opens its letter, anywhere else it is scenery.
      if (this.binding && !this.planner) this.openGiftLetter();
      return;
    }
    this.select(building);
    const store = this.store;
    const binding = this.binding;
    // An outpost banks by itself (`BUILDINGINFO.as:130-131`): a tap only selects.
    if (!building || !store || !binding || this.planner || store.kind === "outpost") return;
    const waiting = harvesterNow(building.raw, store.save, store.now());
    if (!waiting?.bankable || waiting.offer <= 0) return;

    // The balls leave on the tap; the answer only corrects the totals (#208).
    const answer = this.startBank(
      predictBank(store.save, store.now(), [building.id], store.resources, store.caps),
    );
    void bankActions(store)
      .one(building.id)
      .then((result) => {
        answer?.(result.ok ? { banked: result.report.banked } : null);
        if (this.binding !== binding) return;
        showBankResult(binding.notices, result);
        const amount = result.ok ? (result.report.byBuilding[String(building.id)]?.amount ?? 0) : 0;
        if (amount > 0) this.floatBanked(building.id, waiting.resource, amount);
      });
  }

  /**
   * The letter (design §3.3, issue #327): clicking the horse in build mode
   * opens it. Either button springs the trap (`TrojanFlow`); the server
   * answers with the fight already fought, exactly as `/raid/start` does, and
   * the raid scene plays it, the trap banner ahead of "Don't Panic!"
   * (`raidPlugin.ts`).
   */
  private openTrojanLetter(): void {
    const store = this.store;
    const context = this.context;
    if (!store || !context || this.trojanLetter) return;
    // The fight is a click away: its paintings start too, after the stand-ins.
    warmTrojanSheets(true);
    const flow = new TrojanFlow({
      api: trojanApi,
      fight: (response) => {
        setRaidRun({ raid: response.raid, fight: response.fight, save: store.save, trojan: true });
        this.closeTrojanLetter();
        context.goTo(SceneName.RAID);
      },
      notice: (message) => {
        this.closeTrojanLetter();
        this.notices.show("trojan", message, { level: "info", timeoutMs: 6_000 });
      },
    });
    this.trojanLetter = new TrojanLetter(store.save.name ?? "", {
      onAnswer: () => void flow.spring(),
    }).mount(context.overlay.modal);
  }

  /**
   * The Christmas present's letter (beta 13, `docs/design/christmas-present.md`):
   * a tap on the present opens it, "Unwrap now" lets the giant Pokey out (the
   * horse's flow on its own route), the X leaves it for later.
   */
  private openGiftLetter(): void {
    const store = this.store;
    const context = this.context;
    if (!store || !context || this.giftLetter) return;
    warmGiftSheets(true);
    const flow = new TrojanFlow({
      api: giftApi,
      failed: GIFT_UNWRAP_FAILED,
      fight: (response) => {
        setRaidRun({ raid: response.raid, fight: response.fight, save: store.save, gift: true });
        this.closeGiftLetter();
        context.goTo(SceneName.RAID);
      },
      notice: (message) => {
        this.closeGiftLetter();
        this.notices.show("gift", message, { level: "info", timeoutMs: 6_000 });
      },
    });
    const picture = resolveArt(CHRISTMAS_GIFT_TYPE, 1, ArtState.DEFAULT)?.top.url ?? "";
    this.giftLetter = new GiftLetter(store.save.name ?? "", store.save.christmasgift?.from ?? "Kozu", artUrl(picture), {
      onUnwrap: () => void flow.spring(),
      onClose: () => {
        this.giftLetter = null;
      },
    }).mount(context.overlay.modal);
  }

  private closeGiftLetter(): void {
    this.giftLetter?.close();
    this.giftLetter = null;
  }

  private closeTrojanLetter(): void {
    this.trojanLetter?.close();
    this.trojanLetter = null;
  }

  /**
   * A bank's resource balls fly from each harvester in `predicted` to the
   * Town Hall as it is pressed, and the HUD counts up across their flight; the
   * returned function takes the server's answer (#208, `bankShow.ts`). Under
   * `prefers-reduced-motion` nothing flies and the HUD shows the new amounts
   * at once, as the answer leaves them.
   */
  private startBank(predicted: BankedByBuilding): AnswerBank | null {
    const hud = this.hud;
    if (!hud || prefersReducedMotion()) return null;
    return startBank(predicted, this.renderer, hud);
  }

  /** "+720" with the resource's icon (`bankFloat`), rising off a building and fading. */
  private floatBanked(id: number, resource: HarvestKey, amount: number): void {
    const camera = this.camera;
    const context = this.context;
    const building = this.yard?.buildings.find((one) => one.id === id);
    if (!camera || !context || !building) return;

    const screen = camera.worldToScreen({ x: building.centreX, y: building.centreY });
    const canvas = context.canvas.getBoundingClientRect();
    const float = bankFloat(resource, amount);
    float.style.left = `${Math.round(canvas.left + screen.x)}px`;
    float.style.top = `${Math.round(canvas.top + screen.y)}px`;
    document.body.append(float);
    const remove = (): void => float.remove();
    float.addEventListener("animationend", remove, { once: true });
    window.setTimeout(remove, 2_000);
  }

  /** Selects a building (its panel, or its own window with `focus` for the job tab), or none. */
  private select(building: YardBuilding | null, focus: MonstersFocus = {}): void {
    // In planner mode the selection belongs to the planner, which draws its own
    // chrome and has its own multi-selection; the read-only panel stays shut.
    if (this.planner) return;
    // A friend's building with a help to give opens the help panel instead (#374).
    if (this.helpPanel && this.helpPanel.shown?.id !== building?.id) this.helpPanel.close();
    if (building && this.target?.kind === "friend") {
      const help = buildingHelp(this.helpBlock, building.id);
      if (help) {
        this.showHelp(building);
        return;
      }
    }
    // Another player's building opens nothing on a visit (owner, 28 Dec 2026: "not needed").
    if (building && visitsPlayer(this.target)) return;
    // A whole Radio Tower opens its own window at once (owner, 28 Dec 2026).
    // Hurt or on a job, its card opens, with Repair and the window's button.
    if (building && this.binding?.store.kind === "main" && opensRadio(building)) {
      this.select(null);
      closeCentreWindow();
      this.buildMenu?.close();
      if (this.context) openRadioWindow({ container: this.context.overlay.modal });
      return;
    }
    this.selected = building;
    this.renderer.setSelected(building);
    this.tribeBar?.select(building?.id ?? null);

    if (!building) {
      const open = this.panel !== null;
      this.dropRoom();
      this.buildingWindow?.close(true);
      this.renderer.setWindowBuilding(null);
      this.panel?.close();
      this.panel = null;
      if (open) guideBus.emit("panel", { building: null });
      return;
    }

    // Every building's panel is a middle window now (owner, 17 Dec 2026): the
    // window in the middle (the Build menu, the Shop, ...) shuts as it opens,
    // as it did for the side panel (owner, 9 Nov 2026, option A), and a
    // phone's sheet too. The building window steps aside quietly; it opens
    // again below. Still on its first build (level 0), a building has no
    // working job yet: its card's construction info is all a click opens (#281).
    const job =
      this.binding && !this.planner && building.level > 0 ? jobTabFor(this.binding, building.type) : null;
    this.buildingWindow?.close(true);
    this.renderer.setWindowBuilding(null);

    if (centredLayout()) closeCentreWindow();
    else this.buildMenu?.close();

    const context = this.context;
    if (!context) return;
    if (!this.panel) {
      this.panel = new BuildingPanel({
        ...(this.binding ? { yard: this.binding } : {}),
        // The Map Room's door: on the own yard only, where the map is the player's.
        ...(this.binding ? { openMap: () => this.openMap() } : {}),
        onClose: () => {
          this.panel = null;
          this.buildingWindow?.close(true);
          this.renderer.setWindowBuilding(null);
          this.selected = null;
          this.renderer.setSelected(null);
          guideBus.emit("panel", { building: null });
        },
        // Clicking the Yard Planner should open the yard planner. The offer is
        // left out entirely where there is none to open: someone else's yard.
        ...(this.access === PlannerAccess.LOCKED
          ? {}
          : {
              planner: {
                label: "Open layout planner",
                title: plannerEntryTooltip(this.access),
                open: () => this.togglePlanner(),
              },
              upgradeWalls: (id: number) => this.openWallPick(id),
            }),
      });
    }
    // The building's own window (owner, 15 Dec 2026): a monster building's
    // job first (Unlock, Hatch, ...), the panel as its Upgrade tab; every
    // other building's panel alone in the same fitted card, centred (owner,
    // 17 Dec 2026). On a phone a sheet from the bottom.
    this.buildingWindow ??= new BuildingWindow({
      binding: this.binding,
      onClose: () => this.select(null),
      openJob: (id, next) => this.openMonsters(id, next),
      spotOf: (one) => this.spotOf(one),
      makeRoom: (room) => this.makeRoom(room),
    }).mount(context.overlay.content);
    this.panel.setHosted(true);
    if (this.panel.element.parentElement !== this.buildingWindow.upgradeSlot) {
      this.buildingWindow.upgradeSlot.append(this.panel.element);
    }
    this.panel.show(building);
    this.buildingWindow.open(building, job, focus);
    if (job) this.renderer.setWindowBuilding(building.id);
    guideBus.emit("panel", { building: { id: building.id, type: building.type } });
  }

  /** How far the camera may go: the yard's own reach, and past its right edge while a card stands there. */
  private reach(yard: Yard): Rect {
    const reach = cameraReach(yard, this.roaming);
    return { ...reach, width: reach.width + this.cardRoom };
  }

  /**
   * A building's card stands at the right (owner, 31 Dec 2026: always there):
   * the yard slides left until the building is clear of it. A building near
   * the plot's right corner needs ground past the camera's edge for that.
   */
  private makeRoom({ shift, taken }: SideRoom): void {
    const { camera, yard } = this;
    if (!camera || !yard || shift <= 0) return;
    // The tap that opened the card may still be easing the camera.
    camera.settle();
    this.cardRoom = Math.max(this.cardRoom, taken / camera.zoom);
    this.slideTo({ x: camera.position.x + shift / camera.zoom, y: camera.position.y });
  }

  /** The card is gone: back to the camera's own reach, sliding when it stands past it. */
  private dropRoom(): void {
    if (!this.camera || this.cardRoom === 0) return;
    this.cardRoom = 0;
    this.slideTo(this.camera.position);
  }

  /** Slides the camera to the nearest spot to `spot` it may stand at; its bounds rest on the way, so nothing jumps. */
  private slideTo(spot: Point): void {
    const { camera } = this;
    if (!camera) return;
    const held = { ...camera.position };
    const { x, y } = spot;
    this.boundCamera();
    camera.setPosition(x, y);
    const to = { ...camera.position };
    camera.dirty = true;
    if (to.x === held.x && to.y === held.y) return;
    camera.setBounds(null);
    camera.setPosition(held.x, held.y);
    this.glide ??= new CameraGlide(camera);
    this.glide.start(to, prefersReducedMotion(), () => this.boundCamera());
  }

  /** Where a building stands on the page now, left to right in px (its small card stands clear of it). */
  private spotOf(building: YardBuilding): { readonly left: number; readonly right: number } | null {
    const { camera, context } = this;
    if (!camera || !context) return null;
    const page = context.canvas.getBoundingClientRect();
    const at = (x: number): number => page.left + camera.worldToScreen({ x, y: building.centreY }).x;
    const half = Math.max(building.box.width / 2, 1);
    return { left: at(building.centreX - half), right: at(building.centreX + half) };
  }

  /**
   * Opens the window of the building that does a job (owner, 15 Dec 2026:
   * the Monsters screen and its HUD button are gone): a Map Room 1 card's
   * Hatch, the events' champion abilities, a tab's link to another job
   * (the Locker's "Hatch", Housing's "Juice some"). The building is the one
   * `focus` names when it does that job, else the HCC before a Hatchery,
   * else the first built. With none built a note says to build one. Own
   * yard only, and not over the planner.
   */
  private openMonsters(tab: MonstersTabId, focus: MonstersFocus = {}): void {
    const binding = this.binding;
    if (!binding || !this.context || this.planner) return;
    const kind = binding.store.kind;
    // The Champion Chamber's frozen champions are its own Freeze window now.
    const id = tab === MonstersTabId.CHAMPION && focus.view === "chamber" ? MonstersTabId.FREEZE : tab;
    const job = monstersTabsFor(kind).find((one) => one.id === id);
    if (!job) return;
    const buildings = binding.store.yard.buildings;
    const named = focus.buildingId === undefined ? undefined : buildings.find((one) => one.id === focus.buildingId);
    const building =
      (named && job.buildings.includes(named.type) && named.level > 0 ? named : undefined) ??
      job.buildings
        .map((type) =>
          buildings.filter((one) => one.type === type && one.level > 0).sort((a, b) => a.id - b.id)[0],
        )
        .find((one) => one !== undefined);
    if (!building) {
      const type = job.id === MonstersTabId.HATCH ? MonsterBuilding.HATCHERY : (job.buildings[0] ?? 0);
      const name = nameOf(type, kind) || job.label;
      this.notices.show("build-first", `Build ${/^[aeiou]/i.test(name) ? "an" : "a"} ${name} first.`, {
        level: "info",
        timeoutMs: 6_000,
      });
      return;
    }
    const open = this.buildingWindow;
    if (open?.isOpen && open.buildingId === building.id && open.jobId === job.id) {
      open.show("job", focus);
      return;
    }
    this.buildMenu?.close();
    this.shop?.close();
    this.defences?.close();
    this.hud?.achievements?.close();
    this.siege?.close();
    this.select(building, focus);
  }

  /**
   * Opens the Siege screen on its Chaos Lab or Chaos Factory tab (Inferno WP
   * 6.4): a Siege Lab's or Factory's Open button comes here. Own main yard
   * only, and not over the planner. It docks where the Monsters screen does,
   * so the two make way for each other.
   */
  private openSiege(site: SiegeSite): void {
    const binding = this.binding;
    const context = this.context;
    if (!binding || !context || this.planner || binding.store.kind === "outpost") return;
    this.buildMenu?.close();
    this.shop?.close();
    this.defences?.close();
    this.hud?.achievements?.close();
    this.buildingWindow?.close();
    this.siege ??= new SiegeScreen({ binding, openMap: () => this.openMap() }).mount(context.overlay.content);
    this.siege.open(site);
  }

  /**
   * The Hatch tab's hatchery numbers and its chosen hatchery (#268), drawn
   * over the yard. An open hatchery panel follows the window's choice, so the
   * panel, the outline and the window all name the same building.
   */
  private markHatcheries(marks: HatcheryMarks | null): void {
    this.renderer.setHatcheryMarks(marks);
    const chosen = marks?.chosen ?? null;
    const selected = this.selected;
    // A hatchery's own window stays the clicked one's: its title and its
    // Upgrade tab (owner, desk mon-panels1 "follow=clicked").
    if (this.buildingWindow?.isOpen) return;
    if (chosen === null || !this.panel || !selected || selected.id === chosen) return;
    if (selected.type !== MonsterBuilding.HATCHERY) return;
    const building = this.yard?.buildings.find((one) => one.id === chosen);
    if (!building) return;
    this.selected = building;
    this.renderer.setSelected(building);
    this.panel.show(building);
    guideBus.emit("panel", { building: { id: building.id, type: building.type } });
  }

  /**
   * Closes the Monsters screen, the Shop, the building panel and the rest: for
   * a window that docks where they do, or a conversation opened in the chat.
   */
  private clearRightSide(): void {
    this.defences?.close();
    this.hud?.achievements?.close();
    this.endPlacement();
    this.select(null);
    this.buildMenu?.close();
    this.buildingWindow?.close();
    this.siege?.close();
    this.shop?.close();
  }

  /**
   * Opens the Shop (§8.2): the HUD's Shiny counter and the General Store's
   * Open Shop button come here. It docks where the Monsters screen does, so
   * that one closes. Own yard only, and not over the planner.
   */
  /**
   * The new HUD's own buttons (owner, 16 Dec 2026): Settings, out of the
   * account menu, and Shop, the Shiny shop (a tap on Shiny still opens it), in
   * the right-hand column with the game's existing icons for now; then the
   * arrangement itself (`HudArranger`).
   */
  private arrangeNewHud(layer: HTMLElement, dock: YardDock): void {
    if (!this.hud) return;
    const hud = this.hud;
    const settings = dockButton("settings", "Settings", gameIcon("tools", { size: 32, decorative: true }), () =>
      hud.openSettings(),
    );
    settings.element.title = "Settings";
    const shop = dockButton("shop", "Shop", resourceIcon("shiny", { decorative: true }), () => this.openShop());
    shop.element.title = "The Shiny shop";
    dock.element.append(settings.element, shop.element);
    this.hudArranger = new HudArranger({
      layer,
      dock: dock.element,
      hud: hud.element,
      refit: () => hud.fit(),
      onZoom: (direction) => this.zoomBy(Math.pow(ZOOM_STEP, direction)),
    });
  }

  /** The new HUD's chat drawer for the yard switcher's list: World chat's My yards tab. */
  private yardsDrawer(): YardsDrawer {
    return {
      page: () => this.chat?.pageElement ?? null,
      open: () => this.chat?.setOpen(true, YARDS_PAGE),
      close: () => this.chat?.setOpen(false),
      watch: (listener) => this.chat?.onPage((page) => listener(page === YARDS_PAGE)) ?? (() => undefined),
      setAvailable: (available) => this.chat?.setPageAvailable(available),
    };
  }

  private openShop(): void {
    const binding = this.binding;
    const context = this.context;
    if (!binding || !context || this.planner) return;
    this.endPlacement();
    this.buildMenu?.close();
    this.buildingWindow?.close();
    this.siege?.close();
    this.defences?.close();
    this.hud?.achievements?.close();
    this.shop ??= new ShopScreen({ binding }).mount(context.overlay.content);
    this.shop.open();
  }

  /* ── Build ──────────────────────────────────────────────────────────── */

  /**
   * The Build control: opens the menu, closes it, or puts down a building in
   * hand (§5.3). Own yard only, and not over the planner.
   */
  private toggleBuildMenu(): void {
    if (this.placement) {
      this.endPlacement();
      return;
    }
    if (this.buildMenu?.isOpen) {
      this.buildMenu.close();
      return;
    }
    this.openBuildMenu();
  }

  /** Opens the Build window on its Decorations tab (the HUD's event coin counter). */
  private openDecorations(kind?: DecorKind): void {
    this.openBuildMenu();
    this.buildMenu?.open(BuildCategory.DECORATIONS);
    if (kind) this.buildMenu?.openKind(kind);
  }

  /**
   * Opens the Build window, on one building's tile when `type` is given
   * (the Map link's "Build Map Room", a Map Room 1 card's "Build Flinger").
   */
  private openBuildMenu(type?: number): void {
    const binding = this.binding;
    const context = this.context;
    if (!binding || !context || this.planner) return;
    this.endPlacement();

    // The menu docks where the building panel and the Monsters screen do.
    this.select(null);
    this.buildingWindow?.close();
    this.siege?.close();
    this.shop?.close();
    this.defences?.close();
    this.hud?.achievements?.close();
    this.buildMenu ??= new BuildMenu({
      binding,
      onPick: (picked, instant, topUp) => this.startPlacement(picked, instant, topUp),
      onTownHall: () => this.showTownHall(),
      onClose: () => {
        this.refreshBuildButton();
        guideBus.emit("buildMenu", { open: false });
      },
    }).mount(context.overlay.content);
    // A Spurtz Cannon won from an event clear is on no tab's list: the
    // Defensive tab adds it (`buildCatalogue.ts`), so that is where it opens.
    const won = type !== undefined && binding.store.kind === "main" && spurtzAllowed(type, binding.store.save.rewards) > 0;
    const category = type === undefined ? null : (categoryOf(type, binding.store.kind) ?? (won ? BuildCategory.DEFENSIVE : null));
    if (category) {
      this.buildMenu.open(category);
      this.buildMenu.pick(type!);
    } else {
      this.buildMenu.open();
    }
    this.refreshBuildButton();
    guideBus.emit("buildMenu", { open: true, ...(category ? { tab: category } : {}) });
  }

  /* ── Friends: visiting and helping (#372, #374) ─────────────────────── */

  /**
   * The friends bar's and the Friends list's Visit (#372): the friend's main
   * yard, read-only, with Home on the dock. The pool the HUD shows comes
   * along, so a help's reward can be added to it.
   */
  private visitFriendYard(friend: Friend): void {
    const context = this.context;
    if (!context) return;
    const store = this.store;
    visitFriend(friend, store ? { resources: store.resources, credits: store.credits } : this.target?.own);
    context.goTo(SceneName.YARD);
  }

  /**
   * Prev and Next beside Map on a friend's yard (beta 8, `friendHop.ts`):
   * this yard ends the hop that opened it (saying whom it skipped), and the
   * discs follow the friends list, which freezes the run's order if it had
   * not loaded when the run began.
   */
  private watchHop(layer: HTMLElement): void {
    const friend = this.target?.kind === "friend" ? (this.target.friend ?? 0) : 0;
    if (!friend) return;
    const skipped = hopLanded(friend);
    if (skipped.length > 0) this.notices.show("friend-hop-skipped", skippedText(skipped), { level: "info" });
    this.friendHop = new FriendHopButtons({ onHop: (direction) => this.stepFriend(direction) }).mount(layer);
    this.stopHopWatch = friendsStore.subscribe((snapshot) => {
      if (snapshot.loaded) freezeFriendRun(snapshot.friends);
      this.friendHop?.setView(snapshot.loaded ? hopView(friend, snapshot.friends) : null);
    });
  }

  /** Prev (-1) or Next (1) beside Map: that friend's yard, in the same run. */
  private stepFriend(direction: HopDirection): boolean {
    const context = this.context;
    const target = this.target;
    if (!context || target?.kind !== "friend" || this.helpAllBar?.running) return false;
    const next = hopFriend(target.friend ?? 0, direction);
    if (!next) return false;
    hopToFriend(next, this.visitorPool ?? target.own);
    context.goTo(SceneName.YARD);
    return true;
  }

  /** A friend's yard has loaded: the one visit bar and the wrenches (#374). */
  private startHelping(response: HelpYardResponse, name: string): void {
    const context = this.context;
    if (!context) return;
    this.helpBlock = response.help ?? { buildings: {} };
    if (!this.visitHolder) {
      this.visitHolder = document.createElement("div");
      this.visitHolder.className = "friend-visit";
      context.overlay.content.append(this.visitHolder);
    }
    if (!this.helpAllBar) {
      this.helpAllBar = new HelpAllBar({
        onHelpAll: async () => {
          // Prev and Next wait while Help all runs.
          this.friendHop?.setBusy(true);
          try {
            return await this.helpAll();
          } finally {
            this.friendHop?.setBusy(false);
          }
        },
      });
      this.visitHolder.append(this.helpAllBar.element);
      this.watchHop(context.overlay.content);
      // The bar is lower with the name alone than with Help all: the
      // wrenches' clear band follows it.
      if (typeof ResizeObserver !== "undefined") {
        this.visitHolderWatch = new ResizeObserver(() => this.applyVisitExtent());
        this.visitHolderWatch.observe(this.visitHolder);
      }
    }
    this.helpAllBar.element.dataset["name"] = name;
    this.showHelpBlock();
    // No wrench under the HUD or the visit bar when the yard opens (lead, 15 Nov 2026).
    this.applyVisitExtent();
    this.frameHelpMarksOnce();
    if (import.meta.env.DEV) {
      // For looking at the marks from a test script: where each wrench is on screen.
      (window as unknown as { __helpMarks?: () => unknown }).__helpMarks = () => {
        const camera = this.camera;
        if (!camera) return null;
        const at = (x: number, y: number) => camera.worldToScreen({ x, y });
        return {
          zoom: camera.zoom,
          minZoom: camera.minZoom,
          band: this.visitBand(),
          box: this.renderer.helpMarksBox(),
          position: { ...camera.position },
          tags: Object.fromEntries(this.renderer.helpMarkTags),
          discs: this.renderer.helpMarkDiscs().map((disc) => ({
            ...disc,
            ...at(disc.x, disc.y),
            radius: disc.radius * camera.zoom,
          })),
        };
      };
    }
    // The "-18m" tags shrink as the friend's jobs run on.
    this.helpMarkTimer ??= setInterval(() => this.showHelpMarks(), 15_000);
    this.refreshStatus();
  }

  /**
   * The screen band a friend's yard is seen in: below the HUD and the
   * one visit bar, above the bottom bars. Null off a visit.
   */
  private visitBand(): ClearBand | null {
    const context = this.context;
    if (!context || !this.visitHolder) return null;
    const canvasTop = context.canvas.getBoundingClientRect().top;
    const column = this.visitHolder.getBoundingClientRect();
    const columnBottom = column.height > 0 ? column.bottom - canvasTop : 0;
    return {
      width: this.viewportWidth,
      top: Math.max(this.inset.top, columnBottom),
      bottom: this.viewportHeight - this.inset.bottom,
    };
  }

  /**
   * Lets the camera bring a friend's yard's top edge down to just under the
   * visit bar, as if the screen began there, so the top row of buildings can
   * always be panned clear of it.
   */
  private applyVisitExtent(): void {
    const camera = this.camera;
    const band = this.visitBand();
    if (!camera || !band) return;
    camera.setViewExtent({ left: 0, top: band.top, right: this.viewportWidth, bottom: this.viewportHeight });
    // No big wrench hides under the column after a pan either.
    this.renderer.setHelpMarksTop(band.top);
  }

  /**
   * Once a visit, as the yard opens: if any wrench sits under the HUD or the
   * visit bar, the camera pans the marks into the clear band, at the zoom
   * the yard opened at (`frameHelpMarks`).
   */
  private frameHelpMarksOnce(): void {
    const camera = this.camera;
    const band = this.visitBand();
    const box = this.renderer.helpMarksBox();
    if (this.helpMarksFramed || !camera || !band || !box) return;
    this.helpMarksFramed = true;
    const next = frameHelpMarks(box, band, {
      zoom: camera.zoom,
      minZoom: camera.minZoom,
      x: camera.position.x,
      y: camera.position.y,
    });
    if (!next) return;
    camera.zoom = next.zoom;
    camera.setPosition(next.x, next.y);
    camera.dirty = true;
  }

  /** The wrenches, rings and tags, read off the block and the yard as they stand now. */
  private showHelpMarks(): void {
    const block = this.helpBlock;
    if (!block) return;
    this.renderer.setHelpMarks(helpMarksOf(block, this.yard?.buildings ?? [], Date.now() / 1000));
  }

  /** Puts the help block on screen: the bar, the wrenches and the open panel. */
  private showHelpBlock(): void {
    const block = this.helpBlock;
    if (!block) return;
    this.helpAllBar?.setName(this.whose());
    this.showHelpMarks();
    this.helpAllBar?.setCount(helpAllCount(block));
    const shown = this.helpPanel?.shown;
    if (shown) this.helpPanel?.show(shown, buildingHelp(block, shown.id));
  }

  /** Opens the help panel on a friend's building, docked where the building panel docks. */
  private showHelp(picked: YardBuilding): void {
    const dock = this.panelDock;
    // Help all is giving helps: one at a time.
    if (!dock || this.helpAllBar?.running) return;
    // The yard's copy, which a help keeps current; the drawn one is as loaded.
    const building = this.yard?.buildings.find((one) => one.id === picked.id) ?? picked;
    this.panel?.close();
    this.buildMenu?.close();
    this.selected = building;
    this.renderer.setSelected(building);
    if (!this.helpPanel) {
      this.helpPanel = new HelpPanel({
        onHelp: (target, kind) => this.help(target, kind),
        onClose: () => {
          this.helpPanel = null;
          this.selected = null;
          this.renderer.setSelected(null);
        },
      }).mount(dock);
    }
    this.helpPanel.show(building, buildingHelp(this.helpBlock, building.id));
  }

  /**
   * One help from the help panel (#374): the thank-you or the refusal, in
   * words under its buttons. Nothing while Help all runs.
   */
  private async help(building: YardBuilding, kind: HelpKind): Promise<void> {
    if (this.helpAllBar?.running) return;
    const outcome = await this.giveHelp(building, kind);
    if (!outcome) return;
    this.helpPanel?.setMessage(outcome.text, outcome.ok ? "thanks" : "error");
  }

  /**
   * One help (#374): the server decides and answers with the building as it
   * now is, the reward and the rewarded helps left today. A refusal stands
   * on the building from then on, unless it is about the whole visit. The
   * help panel gives its help here; Help all gives its helps in one request
   * (`giveHelps`) and lands each the same way. Null when the visit is over
   * (left, or signed out).
   */
  private async giveHelp(
    building: YardBuilding,
    kind: HelpKind,
  ): Promise<(HelpOutcome & { readonly text: string }) | null> {
    const target = this.target;
    const friend = target?.friend;
    const context = this.context;
    if (!target || friend === undefined || !this.helpBlock || !context) return null;
    try {
      const result = await this.friends.help(friend, building.id, kind);
      if (this.context !== context || !this.helpBlock) return null;
      const outcome = this.helpLanded(building, kind, result, target.name);
      this.helpShown();
      return outcome;
    } catch (caught) {
      if (this.context !== context || !this.helpBlock) return null;
      if (caught instanceof ApiError && caught.isAuthFailure) {
        context.goTo(SceneName.LOGIN);
        return null;
      }
      // A reason the client does not know says the server's own words (`friendRefusal`, bug report #50).
      const outcome = this.helpRefused(building, kind, friendRefusal(caught));
      this.showHelpBlock();
      return outcome;
    }
  }

  /**
   * Help all's helps in one request (`POST /bm/friends/help/all`; owner,
   * 26 Nov 2026), each landed or refused on the screen in order as one help
   * is (`helpLanded`, `helpRefused`), and Help all's effect told of each.
   * Answers one outcome per help the server reached; a refused request is one
   * stopping outcome on the first. Empty when the visit is over.
   */
  private async giveHelps(steps: readonly HelpTarget[], fx: HelpAllFx | null): Promise<HelpOutcome[]> {
    const target = this.target;
    const friend = target?.friend;
    const context = this.context;
    const buildings = new Map<number, YardBuilding>();
    for (const step of steps) {
      const building = this.yard?.buildings.find((one) => one.id === step.id);
      if (building) buildings.set(step.id, building);
    }
    const first = steps[0];
    if (!target || friend === undefined || !this.helpBlock || !context || !first) return [];
    const play = (id: number, outcome: HelpOutcome): HelpOutcome => {
      if (this.helpFx === fx && fx) {
        if (outcome.ok) fx.helped({ id, secondsSaved: outcome.secondsSaved, reward: outcome.reward });
        else fx.missed(id);
      }
      return outcome;
    };
    // A building the yard no longer has is passed over here, as one help would be.
    const gone = (id: number): HelpOutcome => play(id, { ok: false, reason: "nothingToHelp", text: helpRefusalText("nothingToHelp") });
    const sent = steps.filter((step) => buildings.has(step.id));
    if (sent.length === 0) return steps.map((step) => gone(step.id));
    try {
      const answer = await this.friends.helpAll(
        friend,
        sent.map((step) => ({ buildingId: step.id, kind: step.kind })),
      );
      if (this.context !== context || !this.helpBlock) return [];
      const outcomes: HelpOutcome[] = [];
      let next = 0;
      for (const step of steps) {
        const building = buildings.get(step.id);
        if (!building) {
          outcomes.push(gone(step.id));
          continue;
        }
        const item = answer.helps[next++];
        // Past the server's stop (or an answer that left this one out): not reached.
        if (!item || item.buildingId !== step.id || item.kind !== step.kind) break;
        const outcome = item.ok
          ? this.helpLanded(building, step.kind, item.result, target.name)
          : this.helpRefused(building, step.kind, item.refusal);
        outcomes.push(play(step.id, outcome));
      }
      if (outcomes.some((outcome) => outcome.ok)) this.helpShown();
      else this.showHelpBlock();
      return outcomes;
    } catch (caught) {
      if (this.context !== context || !this.helpBlock) return [];
      if (caught instanceof ApiError && caught.isAuthFailure) {
        context.goTo(SceneName.LOGIN);
        return [];
      }
      // Refused as a whole (not friends, under attack, `tooNew`, the spam limit): as the first help's refusal was.
      const head = sent[0]!;
      const outcome = this.helpRefused(buildings.get(head.id)!, head.kind, friendRefusal(caught));
      this.showHelpBlock();
      return [play(head.id, outcome)];
    }
  }

  /**
   * A help the server took: the block, the building, and the reward in the
   * visitor's own pool. The caller redraws once (`helpShown`).
   */
  private helpLanded(
    building: YardBuilding,
    kind: HelpKind,
    result: HelpResult,
    owner: string,
  ): HelpOutcome & { readonly text: string } {
    if (this.helpBlock) this.helpBlock = afterHelp(this.helpBlock, building.id, kind, result.rewardsLeft);
    if (result.building) this.patchVisitBuilding(building, result.building);
    // The reward lands in the visitor's own pool (#374), kept in the hidden readouts for the way home.
    const pool = this.visitorPool;
    const fx = this.helpFx;
    if (pool) {
      const resources: Resources = { ...pool.resources };
      for (const key of ["r1", "r2", "r3", "r4"] as const) {
        const add = result.reward[key] ?? 0;
        if (add <= 0) continue;
        resources[key] = (resources[key] ?? 0) + add;
        // Help all's effect delivers it in its own time; held in the same task, so the readout never jumps.
        if (fx) this.hud?.hold(key, add);
      }
      this.visitorPool = { ...pool, resources };
      this.hud?.setResources(resources, pool.credits, fx ? { float: false } : {});
    }
    // No readouts to float it on: one help's reward shows as Help all's does.
    if (!fx) this.showVisitReward(result.reward);
    return {
      ok: true,
      secondsSaved: result.secondsSaved ?? 0,
      reward: result.reward,
      text: thanksText(kind, result, owner, building.name),
    };
  }

  /** A help the server refused: it stands on the building, unless it is about the whole visit. The caller redraws once. */
  private helpRefused(building: YardBuilding, kind: HelpKind, refusal: FriendRefusal): HelpOutcome & { readonly text: string } {
    const known = refusal.reason !== "unknown" && refusal.reason !== "network";
    const text = known ? helpRefusalText(refusal.reason, refusal) : refusal.message;
    if (known && refusalStays(refusal.reason) && this.helpBlock) {
      this.helpBlock = afterRefusal(this.helpBlock, building.id, kind, refusal.reason, refusal);
    }
    return { ok: false, reason: refusal.reason, text };
  }

  /** After a help lands: the marks, the bar's count and the panel redrawn; the friends bar's wrench follows (a refusal only redraws). */
  private helpShown(): void {
    this.showHelpBlock();
    friendsStore.nudge();
  }

  /**
   * Help all (beta 8, owner 15 Nov 2026): every speed-up the visitor can
   * still give (`runHelpAll`), all in one request since 26 Nov 2026
   * (`giveHelps`); the marks and the count follow each as the effect plays
   * it. Resolves with the short line the bar shows after; a stop's reason
   * also goes up as a notice, as the bar has no room for a sentence on a
   * phone.
   */
  private async helpAll(): Promise<HelpAllLine> {
    const context = this.context;
    this.helpPanel?.close();
    const targets = helpAllTargets(this.helpBlock);
    const stage = this.helpFxStage();
    const fx = stage ? (helpAllFxMaker()?.(stage) ?? null) : null;
    this.helpFx?.cancel();
    this.helpFx = fx;
    fx?.start(targets.map((target) => target.id));
    const summary = await runHelpAll(targets, {
      block: () => this.helpBlock,
      goOn: () => this.context === context && this.helpBlock !== null,
      // An effect counts the bar on as it plays each help, not as each lands.
      onStep: (done, total) => (fx ? undefined : this.helpAllBar?.setProgress(done, total)),
      helpMany: (steps) => this.giveHelps(steps, fx),
    });
    const full = helpAllResultText(summary);
    if (summary.stoppedBy && this.context === context) {
      this.notices.show("help-all-stopped", full, { level: "warning", timeoutMs: 8_000 });
    }
    const line: HelpAllLine = { text: helpAllShortText(summary), full, kind: summary.stoppedBy ? "error" : "thanks" };
    if (!fx || this.helpFx !== fx) return line;
    const played = await fx.done(summary, line);
    if (this.helpFx === fx) this.helpFx = null;
    return played ?? line;
  }

  /** One help's reward on a friend's yard, which has no readouts: in the visit bar's line. */
  private showVisitReward(reward: ResourceAmounts): void {
    const node = rewardNode(reward);
    if (!node) return;
    this.helpAllBar?.showResult({ text: "Reward added", kind: "thanks", node, ms: VISIT_REWARD_MS });
  }

  /** What Help all's effect plays on (`helpAllFx.ts`); null off a visit. */
  private helpFxStage(): HelpFxStage | null {
    const hud = this.hud;
    const bar = this.helpAllBar;
    const context = this.context;
    if (!hud || !bar || !context) return null;
    const renderer = this.renderer;
    return {
      hud,
      bar,
      reward: "bar",
      marks: {
        hold: (ids) => renderer.holdHelpMarks(ids),
        leave: (id, exit) => renderer.leaveHelpMark(id, exit),
        release: () => renderer.releaseHelpMarks(),
      },
      reducedMotion: prefersReducedMotion(),
    };
  }

  /** The visit's clock and save, whose buildings change under it when the server pushes them. */
  private visitWork(response: BaseLoadResponse): WorkSource {
    const { now } = fixedWorkSource(response);
    return { save: () => this.save ?? response, now };
  }

  /** Hears what changes in the yard on screen (`api/yardSocket.ts`): a building is finished at the second it is. */
  private startVisitLive(ticket: YardLiveTicket): void {
    const { context, target } = this;
    const here = (): boolean => this.context === context && this.target === target;
    this.visitLink?.stop();
    this.visitLink = new YardLink({
      onChange: (changes, all) => {
        if (here() && this.save) this.showVisitYard(withVisitChanges(this.save, changes, all));
      },
      reload: async () => {
        const response = await loadYardFor(target);
        if (!here() || !this.save) return null;
        this.showVisitYard({
          ...this.save,
          buildingdata: response.buildingdata ?? null,
          buildinghealthdata: response.buildinghealthdata ?? null,
        });
        return response.yardlive ?? null;
      },
    });
    this.visitLink.start(ticket);
  }

  /** Redraws the visited yard from `save`: its buildings, and whatever is open on one. */
  private showVisitYard(save: BaseLoadResponse): void {
    const yard = readYard(save, { foreign: true });
    this.save = save;
    this.yard = yard;
    this.renderer.show(yard);
    concealTraps(this.renderer, yard);
    this.renderer.setLife(yardLifeOf(save, yard, "visit"));
    this.minimap?.refreshBuildings();
    if (this.helpBlock) {
      // Nothing left to speed up on a building that is done.
      const working = new Set(yard.buildings.filter((one) => one.countdown).map((one) => String(one.id)));
      this.helpBlock = withoutSpeedups(this.helpBlock, (id) => !working.has(id));
      this.showHelpBlock();
    }
    // `show` drops the selection with the old sprites; put it back.
    const selected = this.selected;
    if (!selected) return;
    const same = yard.buildings.find((one) => one.id === selected.id) ?? null;
    if (!same) {
      this.helpPanel?.close();
      this.select(null);
      return;
    }
    this.selected = same;
    this.renderer.setSelected(same);
    this.panel?.show(same);
    this.buildingWindow?.refresh(same);
    if (this.helpPanel?.shown?.id === same.id) this.helpPanel.show(same, buildingHelp(this.helpBlock, same.id));
  }

  /**
   * The friend's building as the server now has it, put in the visit's save
   * and yard so the read-only panel and the help panel read the new
   * countdown and helpers. Nothing is redrawn: a visit shows no job bars and
   * no damage outside a battle.
   */
  private patchVisitBuilding(building: YardBuilding, raw: Record<string, unknown>): void {
    const save = this.save;
    const yard = this.yard;
    if (!save || !yard) return;
    const key = Object.keys(save.buildingdata ?? {}).find(
      (one) => Number((save.buildingdata?.[one] as { id?: unknown } | undefined)?.id ?? one) === building.id,
    );
    if (!key || !save.buildingdata) return;
    const answer = raw as BuildingDataMap[string];
    const paused = isCountdownPaused(answer, save.buildinghealthdata ?? null);
    const patched = fromVisitSave(answer, Date.now() / 1000 - yard.savedAt, paused);
    save.buildingdata = { ...save.buildingdata, [key]: patched };
    const next = readYard(save, { foreign: true }).buildings.find((one) => one.id === building.id);
    if (!next) return;
    this.yard = { ...yard, buildings: yard.buildings.map((one) => (one.id === building.id ? next : one)) };
    if (this.helpPanel?.shown?.id === building.id) this.helpPanel.show(next, buildingHelp(this.helpBlock, next.id));
  }

  /**
   * The own main yard hears when a friend helps in it (#374): the presence
   * ping's `helped` is newer than the yard, so the store asks the server
   * again, which brings the shorter countdown, the full health and the bell.
   */
  private watchHelps(store: YardStore): void {
    this.stopHelpedWatch?.();
    const watch = new HelpedWatch(store.now(), () => void this.store?.refresh());
    this.stopHelpedWatch = presence.onAnswer((answer) => watch.hear(answer));
  }

  /**
   * World chat's "View yard" (#282): the player's main yard, read-only, by
   * the map rooms' way in (`setViewTarget`). Chat does not know where they
   * are on the map, so the visit has no cell and no Attack button. Throws
   * when the yard cannot be found, for the box to say so.
   */
  private showAttacks(): void {
    openAttacks({ goTo: (id) => this.context?.goTo(id) });
  }

  private async viewChatPlayer(userId: number): Promise<void> {
    const context = this.context;
    const yard = await chatApi.yardOf(userId);
    if (!yard) throw new Error("No yard");
    if (this.context !== context || !context) return;
    const store = this.store;
    const own = store
      ? { resources: store.resources, credits: store.credits }
      : this.target?.own;
    setViewTarget({
      baseid: yard.baseid,
      kind: "main",
      name: yard.name,
      attack: null,
      refusal: null,
      own,
    });
    context.goTo(SceneName.YARD);
  }

  /**
   * The HUD's Map and the Map Room's Open map (issue #162): Map Room 2 for a
   * player who has moved, Map Room 1 for a built Map Room, and with none,
   * the way to build one — never the Map Room 2 world, which is a dead end
   * without a home cell in it. A visit (or a yard not loaded yet) asks the
   * map door, which loads the own yard to decide.
   */
  private openMap(): void {
    const context = this.context;
    if (!context) return;
    const store = this.store;
    // A Wasteland yard's View: back to its map.
    if (this.target?.wastelandLook) {
      this.backToWasteland();
      return;
    }
    // A look at another player's Inferno yard: back to the Inferno map, over the own Inferno yard (WP 3.4).
    if (this.target?.inferno) {
      backToInferno(true);
      context.goTo(SceneName.YARD);
      return;
    }
    if (this.target || !store) {
      context.goTo(SceneName.MAP);
      return;
    }
    // The Inferno's own map, Moloch's tribes and the other players
    // (`MAPROOM_INFERNO`, WP 2.9, 3.5): no Map Room, and the surface map is
    // no way out of the Inferno.
    if (store.kind === "inferno") {
      void openInfernoMap({
        modal: context.overlay.modal,
        own: () => store.save,
        notice: (message) => this.notices.show("inferno-map", message, { level: "warning", timeoutMs: 6_000 }),
        openAttack: (target) => {
          setAttackTarget(target);
          context.goTo(SceneName.ATTACK);
        },
        openView: (target) => {
          setViewTarget(target);
          context.goTo(SceneName.YARD);
        },
      });
      return;
    }
    // An outpost is a Map Room 2 cell: its map is that world, opened on it.
    if (store.kind === "outpost") {
      // Centred on the outpost just left, its card shut: the player asked for the map, not the card (owner, 12 Nov 2026).
      if (store.target.cell) setMapFocus({ cell: store.target.cell });
      context.goTo(sceneForMap(MapRoomChoice.MAP_ROOM_2));
      return;
    }
    const choice = mapRoomOf(store.save);
    if (choice !== MapRoomChoice.NONE) {
      // Map Room 2 opens on the yard as held here instead of loading it again (when settled).
      if (choice === MapRoomChoice.MAP_ROOM_2 && !this.tribe) primeFromYard(store);
      context.goTo(sceneForMap(choice));
      return;
    }
    showBuildMapRoom(context.overlay.modal, () => this.openBuildMenu(MAP_ROOM_TYPE));
  }

  /** The Defences button: only Map Room 2 keeps defence replays (until #246); an outpost is a Map Room 2 cell. */
  private showDefences(store: YardStore): void {
    this.defences?.setAvailable(store.kind === "outpost" || mapRoomOf(store.save) === MapRoomChoice.MAP_ROOM_2);
    // Alliances are the player's, so Map Room 2's main yard and outposts may show the button; the Inferno does not.
    // It waits for a finished Observatory in the main yard, or for the player to be in an alliance already
    // (owner, 13 Nov 2026; `game/alliance/allianceButton.ts`).
    const mapRoom2 = store.kind === "outpost" || (store.kind !== "inferno" && mapRoomOf(store.save) === MapRoomChoice.MAP_ROOM_2);
    this.alliance?.setAvailable(allianceButtonShows({ kind: store.kind, mapRoom2, buildings: store.yard.buildings }));
  }

  /** Carries out what another screen asked the own yard to open (`yardIntent.ts`). */
  private applyIntent(intent: YardIntent | null): void {
    if (!intent) return;
    if (intent.kind === "notice") {
      this.notices.show("friend-visit", intent.text, { level: "warning", timeoutMs: 8_000 });
      return;
    }
    if (intent.kind === "infernoMap") {
      if (this.store?.kind === "inferno") this.openMap();
      return;
    }
    if (intent.kind === "build") this.openBuildMenu(intent.type);
    else if (intent.kind === "defences") {
      if (this.defences && !this.defences.button.element.hidden) void this.defences.open();
    } else if (intent.kind === "baiter") {
      this.openBaiterView(intent.view);
    } else if (intent.kind === "baiterFriend") {
      // "Change army" after a test of a friend's yard: their invite, if it is still open.
      baiterTestsApi.list().then(
        (data) => {
          const invite = data.invitedMe.find((one) => one.userid === intent.inviter);
          if (invite) this.openFriendTest(invite);
          else this.notices.show("baiter-friend", BAITER_REFUSAL_TEXT.noInvite, { level: "warning", timeoutMs: 6_000 });
        },
        (error: unknown) => this.notices.show("baiter-friend", BAITER_REFUSAL_TEXT[baiterRefusalOf(error)], { level: "error" }),
      );
    } else {
      const tab = MONSTERS_TAB_ORDER.find((one) => one === intent.tab);
      if (tab) this.openMonsters(tab);
    }
  }

  /**
   * Opens the Baiter window on `view` (beta 9 #4). A player with no Baiter of
   * their own still reaches a friend's invite: Invited me opens on its own.
   */
  openBaiterView(view?: BaiterView): void {
    const baiter = this.yard?.buildings.find((one) => one.type === BAITER_TYPE && one.level >= 1);
    if (baiter) {
      this.focusBuilding(baiter.id);
      this.panel?.openBaiter(view);
      return;
    }
    const modal = this.context?.overlay.modal;
    if (view !== "invitedMe" || !modal || !this.store) return;
    openInvitesWindow({ container: modal, ...this.friendTestOptions() });
  }

  /** The army window for a friend's yard (beta 9 #4). */
  private openFriendTest(invite: ReceivedInvite): void {
    const modal = this.context?.overlay.modal;
    if (!modal || !this.store) return;
    openFriendTestWindow(modal, invite, this.friendTestOptions());
  }

  private friendTestOptions() {
    const store = this.store!;
    return {
      save: () => store.save,
      onRun: (run: BaiterRun) => {
        setBaiterRun(run);
        this.context?.goTo(SceneName.BAITER);
      },
    };
  }

  /** The Build window's "Upgrade Town Hall": close it and open the hall's panel. */
  private showTownHall(): void {
    const hall = this.yard?.townHall;
    if (!hall) return;
    this.buildMenu?.close();
    this.focusBuilding(hall.id);
  }

  /** Enabled on the own yard once it has loaded, and not over the planner. */
  private refreshBuildButton(): void {
    const carrying = this.placement !== null;
    this.dock?.setBuild({
      disabled: !this.store || this.planner !== null,
      carrying,
      open: carrying || this.buildMenu?.isOpen === true,
    });
  }

  /**
   * Starts carrying a new building of `type`, from a tile of the menu: the
   * menu closes, the building appears in the middle of the screen and follows
   * the pointer, and a click builds it (`BuildPlacement.ts`). A wall or trap
   * stays in hand after each block; anything else is done after one, and its
   * panel opens on the new building. A decoration from the Decorations tab
   * comes out of storage (`decor/place`, §8.3): free and finished; one sold
   * for event coins is bought as it goes down (`decor/buy`, owner 2026-11-04).
   */
  /** `topUp`: the Shiny the player agreed to pay for the resources it is short (issue #393). */
  private startPlacement(type: number, instant: boolean, topUp?: number): void {
    const store = this.store;
    const camera = this.camera;
    const context = this.context;
    if (!store || !camera || !context || this.planner) return;
    const offer = buildOffer(type, store);
    if (!offer) return;

    this.endPlacement();
    this.buildMenu?.close();
    this.select(null);

    const actions = buildActions(store);
    const storage = offer.stored !== null ? decorActions(store) : null;
    const buying = offer.price !== undefined;
    // In the tribe yard editor everything is built at once, so any building
    // stays in hand after it lands, like a wall: 30 towers are 30 clicks.
    const atOnce = buildsAtOnce(type, store.kind) || this.tribe !== null;
    const repeat = atOnce && !instant && !storage && topUp === undefined;
    // A wall Block can be drawn as a line or L (walls Option B, owner 8 Nov 2026); so can a
    // Rime Wall in the tribe editor's Wasteland mode, the only place one is built (owner, 9 Dec 2026).
    const lineable = repeat && (WALL_TYPES.includes(type) || type === RIME_WALL_TYPE);
    const lineOn = lineable && readLineModePreference();
    let placed: number | null = null;

    const bar = new PlacementBar({
      ...(lineable && {
        line: {
          on: lineOn,
          onToggle: (on: boolean) => {
            writeLineModePreference(on);
            bar.setMessage(null);
            placement.setLineMode(on);
          },
          onConfirm: () => void placement.confirmLine(),
          onClear: () => placement.clearLine(),
          onUndo: () => placement.undoAnchor(),
        },
      }),
      type,
      kind: store.kind,
      instant,
      instantPrice: offer.instantPrice,
      ...(buying && { price: offer.price }),
      cost: offer.cost,
      ...(offer.inferno && { realm: "inferno" as const }),
      time: offer.atOnce || this.tribe !== null ? "At once" : formatCountdown(offer.seconds),
      onCancel: () => this.endPlacement(),
      onBuildHere: () => placement.dropHere(),
    }).mount(context.overlay.content);
    this.placementBar = bar;

    const placement = new BuildPlacement({
      type,
      yard: store.yard,
      camera,
      canvas: context.canvas,
      layer: this.renderer.root,
      worldToYard: (x, y) => this.renderer.worldToYard(x, y),
      repeat,
      onSpot: (check) =>
        bar.setSpot(
          check?.problem ? spotSentence(check, (id) => placement.grid.nameOf(id)) : null,
        ),
      onDrop: async (x, y) => {
        // Every worker busy: the building waits on its spot under the "all
        // workers busy" box, and is built there once one is free (#345).
        // Closing the box puts it back in hand, with nothing spent on it.
        const binding = this.binding;
        if (!storage && !instant && binding && buildOffer(type, store)?.gate?.reason === "workers") {
          const freed = await askForWorker(binding);
          if (this.placement !== placement) return "refused";
          if (!freed) {
            bar.setMessage("Not built: every worker is still busy.", "bad");
            return "refused";
          }
        }
        // A one-off building is down; the bar says so until the answer (#277).
        // A top-up is paid at today's shortfall, never above the price agreed:
        // the server refuses any price but its own.
        let paid: number | undefined;
        if (topUp !== undefined && !storage && !instant) {
          const gate = buildOffer(type, store)?.gate;
          if (gate?.reason === "shortfall" && !gate.overCap) {
            paid = topUpPrice(gate.shortfall);
            if (paid > topUp) {
              bar.setMessage("The top-up costs more now. Try again.", "bad");
              return "refused";
            }
          }
        }
        if (!repeat) bar.setBuilding(true);
        const result = storage
          ? await (buying ? storage.buy(type, x, y) : storage.place(type, x, y))
          : instant
            ? await actions.instant(type, x, y)
            : await actions.build(type, x, y, paid);
        if (this.placement !== placement) return result.ok ? "placed" : "refused";
        if (!result.ok) {
          bar.setBuilding(false);
          bar.setMessage(result.refusal.message, "bad");
          return "refused";
        }
        placed = result.report.id;
        guideBus.emit("placed", { type, id: result.report.id });
        if (repeat) bar.setBuiltAgain();
        else bar.setMessage(null);
        return "placed";
      },
      onCancel: () => this.endPlacement(),
      onDone: () => {
        this.endPlacement();
        // The new building's panel: its countdown, Finish now and Cancel build.
        if (placed !== null) this.showPlaced(placed);
      },
      ...(lineable && {
        line: {
          on: lineOn,
          budget: () => lineBudgetOf(buildOffer(type, store), store.resources),
          unitCost: offer.cost,
          onPlan: (plan, stage) => bar.setLine(plan, stage),
          onBuild: async (cells) => {
            const result = await actions.walls(type, cells);
            if (this.placement !== placement) return result.ok ? "placed" : "refused";
            if (!result.ok) {
              bar.setMessage(result.refusal.message, "bad");
              return "refused";
            }
            const { built, refused } = result.report;
            for (const one of built) guideBus.emit("placed", { type, id: one.id });
            const skipped = refused.length;
            bar.setMessage(
              skipped > 0 ? `Built ${built.length}. ${skipped} left out.` : `Built ${built.length}.`,
              "good",
            );
            return "placed";
          },
        },
      }),
    });
    this.placement = placement;
    if (isDecoration(type)) this.letRoam();

    // In the middle of the view, so a touch screen has something to tap.
    const middle = camera.screenToWorld({
      x: this.viewportWidth / 2,
      y: this.viewportHeight / 2 + (this.inset.top - this.inset.bottom) / 2,
    });
    const point = this.renderer.worldToYard(middle.x, middle.y);
    const spot = placement.grid.spotAt(type, point.x, point.y);
    placement.moveTo(spot.x, spot.y);
    this.renderer.setHovered(null);
    this.renderer.setRangeHover(null);
    this.refreshBuildButton();
    guideBus.emit("carry", { type });
  }

  /** Puts down whatever is in hand, without building it. */
  private endPlacement(): void {
    if (this.placement) guideBus.emit("carry", { type: null });
    this.placement?.destroy();
    this.placement = null;
    this.placementBar?.destroy();
    this.placementBar = null;
    this.refreshBuildButton();
  }

  /* ── Planner ────────────────────────────────────────────────────────── */

  /**
   * Enters or leaves planner mode.
   *
   * The planner is a mode over the same scene, not a second screen: the yard
   * keeps its camera, its sprites and its art, and the planner moves them. That
   * is why entering is instant on a 575-building yard and why leaving cannot
   * leave anything half-drawn — the sprites go back to the save's positions.
   */
  /**
   * A wall pop-up's Upgrade walls (owner, 2026-11-04): the planner, open on
   * its wall picking with that wall already picked.
   */
  private openWallPick(id: number): void {
    if (!this.planner) this.togglePlanner();
    this.planner?.startWallPick([id]);
  }

  /**
   * The tribe yard editor's "2D plan" (LOCAL only; owner, 5 Dec 2026): the
   * Yard Planner, opened straight on its Blueprint view. Its bar's view
   * button switches back to the yard; Apply saves the plan into the editor's
   * yard, and its Exit returns to the editor bar.
   */
  private openPlan2d(): void {
    if (!this.tribe) return;
    if (!this.planner) this.togglePlanner();
    this.planner?.setView(YardView.BLUEPRINT);
  }

  private togglePlanner(): void {
    if (this.planner) {
      this.planner.requestExit();
      return;
    }

    // Not the player's own yard, so there is no planner to open. Checked here
    // as well as on the button because the P key does not go through it.
    if (this.access === PlannerAccess.LOCKED || this.target) return;

    const yard = this.plannerYard();
    const camera = this.camera;
    const context = this.context;
    const hud = this.hud;
    if (!yard || !camera || !context || !hud) return;

    this.select(null);
    this.buildingWindow?.close();
    this.siege?.close();
    this.shop?.close();
    this.defences?.close();
    this.hud?.achievements?.close();
    this.endPlacement();
    this.buildMenu?.close();
    // Stored decorations need sprites to be carried out of the drawer.
    if (yard !== this.renderer.shown) {
      this.renderer.show(yard);
      this.minimap?.refreshBuildings();
    }
    this.letRoam();
    // The planner takes the whole screen; chat steps aside until it closes.
    this.chat?.setOpen(false);
    this.chat?.setHidden(true);
    this.planner = new YardPlanner({
      yard,
      renderer: this.renderer,
      camera,
      canvas: context.canvas,
      overlay: context.overlay.content,
      notices: this.notices,
      readOnlyToolbar: hud.element,
      // Blueprint needs a Yard Planner in this yard, and never in an outpost.
      // The tribe yard editor (LOCAL only) always has it: its "2D plan" (owner, 5 Dec 2026).
      blueprintBlocked: this.tribe ? null : blueprintBlock(yard),
      // There, Apply takes what is left in the drawer out of the yard.
      ...(this.tribe && { drawerRemoves: true }),
      // Ranges, dead zones, Find, the yard picture, Compare, slots past the
      // first and the many-walls upgrade need one too (owner, beta 8). The
      // tribe editor (LOCAL only) designs camp yards and keeps every tool.
      toolsBlocked: this.tribe ? null : plannerToolBlock(yard),
      // An outpost's Apply and batch actions act on it (outposts WP3).
      ...(this.store?.baseid !== undefined ? { baseid: this.store.baseid } : {}),
      // The unsaved plan, kept on this device per player and yard (owner, 20 Dec 2026).
      ...(this.plannerDraftKey() ? { draftKey: this.plannerDraftKey()! } : {}),
      onApplied: (buildingdata, _moved, resources, storage) => this.onApplied(buildingdata, resources, storage),
      onYardChanged: (buildingdata, resources) => this.onYardChanged(buildingdata, resources),
      onView: (view) => this.setView(view),
      onInset: (inset) => this.setInset(inset),
      // The plan moved something. The session stays ignorant of the DOM and
      // the minimap reads the positions back off the renderer itself; all this
      // carries is "look again".
      onPlanChanged: () => this.minimap?.markDirty(),
      // One word from the planner about what the pointer is over. The line it
      // lands on is this scene's, so this scene is what rewrites it.
      onHint: (note) => {
        this.hint = note;
        this.refreshStatus();
      },
      onExit: () => this.closePlanner(),
      // The yard picture's caption (owner, 2026-11-11): who, and how far along.
      snapshotCaption: () => ({ name: getSession()?.username ?? null, level: this.store?.yardLevel ?? null }),
      // Compare (#9): the main yard's layouts beside the plan.
      ...(this.store && this.store.kind === "main"
        ? {
            save: this.store.save,
            compare: {
              start: (slotYard, labels) => this.startCompare(slotYard, labels),
              highlight: (visuals) => this.highlightCompare(visuals),
              end: () => this.endCompare(),
            },
          }
        : {}),
    });
    this.renderer.setLifeHidden(true);
    yardViewChanged();
    // The planner's constructor reports its own inset synchronously (via
    // `onInset` above), so `this.inset.top` is already the top bar's real
    // measured height here — that is what the notice dock tucks under
    // instead of the HUD, so it stops sitting partly behind the bar (#44).
    this.notices.setTopInset(this.inset.top);
    this.refreshPlannerButton();
    this.tellPresence();
    guideBus.emit("screen", {
      id: GuideScreen.PLANNER,
      root: context.overlay.content,
      header: context.overlay.content.querySelector<HTMLElement>(".planner-bar"),
    });
  }

  /**
   * Rewrites the Layout control for the access rule and for whether the
   * planner is open.
   *
   * One place, because the label, the tooltip, the pressed state and the
   * disabled state all answer the same two questions, and they drifted apart
   * while they were being set from three.
   */
  private refreshPlannerButton(): void {
    const open = this.planner !== null;
    // The planner has its own toolbars; the tribe editor's bar steps aside meanwhile.
    if (this.tribeBar) this.tribeBar.panel.element.hidden = open;
    // The Wasteland bar's 3D | 2D switch says which view the yard is in (owner, 9 Dec 2026).
    if (this.tribeBar instanceof WastelandEditBar) this.tribeBar.setView(open ? "2d" : "3d");
    this.dock?.setLayout({
      disabled: this.access === PlannerAccess.LOCKED,
      open,
      label: open ? "Close layout" : "Layout",
      title: open ? "Leave the layout planner (P)" : plannerEntryTooltip(this.access),
    });
    // The planner's slider, Fit and minimap along its bottom bar; outside it
    // the yard shows no view tools (beta 12).
    if (this.viewTools) {
      this.viewTools.hidden = !open;
      if (open) this.minimap?.markDirty();
    }
    this.placeViewTools();
    this.refreshBuildButton();
  }

  /**
   * The yard the planner works on: the store's, plus every decoration in
   * storage as a building its drawer holds (#128,
   * `decorStorage.ts` `withStoredDecorations`). The store's own yard when
   * nothing is stored, or in an outpost or the Inferno, whose plans take
   * nothing out of the main yard's storage.
   */
  /**
   * Where the planner keeps this yard's unsaved plan (`draft.ts`): the
   * player's id and the yard (main, an outpost, the Inferno). Null with no
   * session, no store, or in the tribe yard editor (LOCAL only).
   */
  private plannerDraftKey(): string | null {
    const userId = getSession()?.userId;
    const store = this.store;
    if (userId === undefined || !store || this.tribe) return null;
    return draftKey(userId, draftYardId(store.kind, store.baseid));
  }

  /**
   * The layout check's and the pictures' way to the planner's "Restore it?"
   * (dev or VITE_LAYOUT_CHECK only): a draft five minutes old with the first
   * building in the drawer, and the planner opened on it. Returns its close,
   * or null when the planner cannot open here.
   */
  private previewPlannerDraft(): (() => void) | null {
    const key = this.plannerDraftKey();
    const yard = this.plannerYard();
    if (!key || !yard || this.planner) return null;
    const plan = Plan.fromYard(yard);
    const first = plan.buildings()[0];
    if (!first) return null;
    plan.store([first.id]);
    writeDraft(browserStorage(), key, draftOf(plan, null, "", Date.now() - 5 * 60_000));
    this.togglePlanner();
    const drop = (): void => removeDraft(browserStorage(), key);
    if (!this.planner) {
      drop();
      return null;
    }
    return () => {
      if (this.planner) this.closePlanner();
      drop();
    };
  }

  private plannerYard(): Yard | null {
    const store = this.store;
    if (!store || store.kind !== "main") return this.yard;
    const save = withStoredDecorations(store.save);
    return save === store.save ? store.yard : readYard(save, this.tribe ? { wild: true, plotEdge: true } : { usedTraps: true });
  }

  /* ── Compare (#9) ───────────────────────────────────────────────────── */

  /**
   * Draws a saved layout beside the plan: the canvas splits in two, the
   * camera's viewport becomes the plan's pane, and a pointer over either pane
   * pans and zooms both. `labels` name the panes, plan's first.
   */
  private startCompare(yard: Yard, labels: readonly [string, string]): void {
    const context = this.context;
    const camera = this.camera;
    if (!context || !camera || this.compare) return;
    const compare = new CompareView({
      stage: context.stage,
      pixi: context.renderer,
      main: this.renderer,
      yard,
      view: this.renderer.view,
    });
    this.compare = compare;
    // The middle of what the player was looking at stays in the middle.
    const middle = camera.screenToWorld({ x: this.viewportWidth / 2, y: this.viewportHeight / 2 });
    camera.setPointerMap((point) => pointerInPlanPane(point, compare.layout));
    this.compareLabels = labels.map((text, index) => {
      const label = document.createElement("div");
      label.className = `compare-label compare-label--${index === 0 ? "plan" : "slot"}`;
      label.textContent = text;
      context.overlay.content.append(label);
      return label;
    });
    this.resize(this.canvasWidth, this.canvasHeight);
    camera.centreOn(middle);
    camera.dirty = true;
  }

  /** The slot pane's highlights. */
  private highlightCompare(visuals: CompareVisuals): void {
    this.compare?.setVisuals({
      selected: new Set(),
      moved: new Set(),
      invalid: new Set(),
      marquee: null,
      diff: visuals.diff,
    });
  }

  /** Back to one yard on the whole canvas. */
  private endCompare(): void {
    const compare = this.compare;
    if (!compare) return;
    const camera = this.camera;
    const middle = camera?.screenToWorld({ x: this.viewportWidth / 2, y: this.viewportHeight / 2 });
    this.compare = null;
    compare.destroy();
    for (const label of this.compareLabels) label.remove();
    this.compareLabels = [];
    camera?.setPointerMap(null);
    this.resize(this.canvasWidth, this.canvasHeight);
    if (camera && middle) {
      camera.centreOn(middle);
      camera.dirty = true;
    }
  }

  /** Puts each pane's name at the top of its pane, under the planner's bar. */
  private placeCompareLabels(): void {
    const compare = this.compare;
    if (!compare) return;
    compare.layout.forEach((pane, index) => {
      const label = this.compareLabels[index];
      if (!label) return;
      label.style.left = `${pane.x + 12}px`;
      label.style.top = `${Math.max(pane.y, this.inset.top) + 8}px`;
    });
  }

  private closePlanner(): void {
    this.endCompare();
    this.planner?.destroy();
    this.planner = null;
    yardViewChanged();
    this.chat?.setHidden(false);
    this.renderer.setLifeHidden(false);
    // The drawer's stored decorations had sprites of their own; the yard has not.
    const yard = this.store?.yard;
    if (yard && this.renderer.shown !== yard) {
      this.renderer.show(yard);
      this.minimap?.refreshBuildings();
    }
    if (this.refreshAfterPlanner) {
      this.refreshAfterPlanner = false;
      void this.store?.refresh();
    }
    // Back to the HUD's own band now the planner's bar is gone.
    this.notices.setTopInset(null);
    // Leaving puts every sprite back where the save had it, which the minimap
    // has to be told about even when the view does not change.
    this.minimap?.markDirty();
    // The blueprint is a planner view; the yard itself is always isometric.
    this.setView(YardView.ISO);
    this.refreshPlannerButton();
    this.tellPresence();
  }

  /**
   * Rebuilds the yard from the `buildingdata` the apply wrote.
   *
   * The response is authoritative — it is the save as the server now holds it —
   * so the honest thing is to re-read it rather than to assume the client's own
   * plan and the server's answer agree. It goes through the store, whose
   * change redraws the yard and which fetches the full state after it.
   */
  private onApplied(
    buildingdata: BuildingDataMap,
    resources: Resources | undefined,
    storage: AppliedStorage,
  ): void {
    const store = this.store;
    if (!store || !this.context) return;

    this.closePlanner();

    // The pool is taken from the response rather than kept as it was: Apply
    // can put resources into storage or take them out (#128), and the server
    // owns the result.
    store.mergeWrite({
      buildingdata,
      ...(resources ? { resources } : {}),
      // What Apply put into storage and took out of it (#128).
      ...(storage.researchdata ? { researchdata: storage.researchdata } : {}),
      ...(storage.buildinghealthdata ? { buildinghealthdata: storage.buildinghealthdata } : {}),
      // Mushrooms a building landed on have popped up elsewhere (#263).
      ...(storage.mushrooms ? { mushrooms: storage.mushrooms } : {}),
      // Used traps move with the layout too.
      ...(storage.firedtraps ? { firedtraps: storage.firedtraps } : {}),
    });

    // Raised here rather than by the planner because the planner has just been
    // closed and clears its own notices on the way out (§8, Q4). The moved
    // buildings show themselves; only what went into or out of storage is
    // said (owner, 13 Nov 2026).
    const stored = storageText(storage);
    if (stored) this.notices.show("yard-applied", stored, { level: "info", timeoutMs: 5_000 });
  }

  /**
   * Rebuilds the yard after a batch action, with the planner left open.
   *
   * This is the other half of `onApplied` and it differs in exactly one way
   * that matters: the planner stays up. A wall upgrade is
   * something a player does *during* a layout, so closing the planner would
   * throw away the arrangement in progress and the undo stack with it. The
   * plan is brought up to date instead, through `rebase`.
   *
   * `renderer.show` rebuilds the blueprint layer as well as the isometric one
   * and re-activates whichever view is current (`YardRenderer.show`), so the
   * flat view survives the rebuild; `rebase` then puts every sprite back where
   * the plan has it rather than where the save does.
   */
  private onYardChanged(
    buildingdata: BuildingDataMap,
    resources: Resources,
  ): void {
    // The store's change does the rebuild and the `rebase` (`onStoreChange`).
    this.store?.mergeWrite({ buildingdata, resources });
  }

  /* ── Map Room 2, ahead ──────────────────────────────────────────────── */

  /**
   * Gets Map Room 2 ready while the player is idle here (MR2 open speed, 7 Nov 2026): once the
   * yard has been settled (no request of its own in flight or waiting, no download landing, the
   * page on screen) for a few seconds, the map's code is fetched, its shaders compiled and its
   * pictures fetched one at a time, stopping between pictures whenever the yard is busy again.
   * Once a page, never on Low Quality or in Classic, and only for a player whose map is Map Room 2
   * with the painted look (`mr2Prewarm.ts` decides).
   */
  private watchMr2Prewarm(store: YardStore, context: SceneContext): void {
    this.stopMr2Prewarm?.();
    this.stopMr2Prewarm = null;
    if (prewarmStarted()) return;
    const gl = (context.renderer as { gl?: WebGL2RenderingContext }).gl;
    const facts = (): PrewarmFacts => ({
      // Patch 10.3: a device the rescue holds at Low still warms at the player's own level
      // (`prewarmQuality`); a small device still warms nothing.
      level: prewarmQuality(quality(), mapLowReasonHere(gl)),
      classic: classicLook(),
      mapRoom2: store.kind === "outpost" || (store.kind === "main" && mapRoomOf(store.save) === MapRoomChoice.MAP_ROOM_2),
      painted: paintedMapOn({ serverFlag: store.save.flags?.["mr2painted"] }),
      webGL2: (context.renderer as { context?: { webGLVersion?: number } }).context?.webGLVersion === 2,
      parallelCompile: parallelCompileOf(gl),
      switchedOff: prewarmSwitchedOff(),
    });
    // What the warm-up is waiting on, readable in the console as `__mr2Prewarm` (owner's Firefox
    // test, 7 Nov 2026: it never started and nothing said why).
    const diag: { facts: PrewarmFacts; state: string; busy: string | null; busySince: number | null; lastDownloadAt: number | null } = {
      facts: facts(),
      state: "waiting",
      busy: null,
      busySince: null,
      lastDownloadAt: null,
    };
    (globalThis as { __mr2Prewarm?: unknown }).__mr2Prewarm = diag;
    if (prewarmLevel(diag.facts) === null) {
      diag.state = "skipped";
      return;
    }
    const quiet = (): boolean => {
      const busy =
        this.context !== context || this.store !== store
          ? "left the yard"
          : !store.settled
            ? "yard request in flight or waiting"
            : document.visibilityState !== "visible"
              ? "page hidden"
              : null;
      if (busy !== diag.busy) diag.busySince = busy === null ? null : Math.round(performance.now());
      diag.busy = busy;
      return busy === null;
    };
    const downloads = watchDownloads();
    const stopIdle = watchIdle({
      settled: quiet,
      lastDownloadAt: () => (diag.lastDownloadAt = downloads.lastAt()),
      now: () => performance.now(),
      run: () => {
        downloads.stop();
        // Asked again: the player may have changed Quality or the look while waiting.
        diag.facts = facts();
        const level = prewarmLevel(diag.facts);
        diag.state = level === null ? "skipped" : "started";
        if (level === null) return;
        // The map wants the same pictures, so opening it does not stop the fetching.
        void runPrewarm(context.renderer, level, () => quiet() || currentScreenName() === SceneName.MAP_ROOM_2);
      },
    });
    this.stopMr2Prewarm = () => {
      stopIdle();
      downloads.stop();
    };
  }

  /* ── The store ──────────────────────────────────────────────────────── */

  /**
   * Creates the own yard's store over the load response, and the binding the
   * panel and the HUD are handed. Not started here: `load` starts it once the
   * yard is on screen.
   */
  private startStore(response: BaseLoadResponse, context: SceneContext): YardStore {
    this.dropStore();
    const store = new YardStore({
      save: response,
      // The yard's title needs the outpost's cell, which the load lists.
      target: withCell(this.own, response),
      // What this load, or the map's load before it, finished while the
      // player was away (#135); the store announces it once it starts.
      away: this.tribe ? [] : takeAwayJobs(outpostBaseid(this.own)),
      onAuthFailure: () => {
        if (this.context === context) context.goTo(SceneName.LOGIN);
      },
      onUnderAttack: () => this.attackGuard?.refused(),
      onRaidInProgress: (message) => {
        if (this.context !== context) return;
        this.notices.show(RAID_FIGHT_NOTICE, message || RAID_FIGHT_TEXT, { level: "info", timeoutMs: 6_000 });
      },
    });
    this.store = store;
    // Bone, Coal, Sulfur and Magma on the Inferno yard, in every panel (WP 1.19),
    // and the Inferno yard tune (`game/sound/tunes.ts`, WP 7.2).
    setResourceRealm(store.kind === "inferno" ? "inferno" : "surface");
    setScreenTune(store.kind === "inferno" ? "infernoYard" : "yard");
    this.unsubscribeStore = store.subscribe((change) => this.onStoreChange(change));
    // A juice walks the juiced monsters into the Juicer: drawing only (`juicerShow.ts`).
    this.unsubscribeJuice = onJuiced((news) => {
      if (this.store === store) this.renderer.juice(news);
    });
    // A feed walks the eaten monsters into the champion, who bursts them: drawing only (`feedShow.ts`).
    this.unsubscribeFeed = onFed((news) => {
      if (this.store === store) this.renderer.feed(news);
    });
    this.binding = {
      store,
      scene: {
        selectBuilding: (id) => this.focusBuilding(id),
        // The renderer draws it for the selected building only, so a panel left over never lights another.
        previewUpgrade: (building, to) => this.renderer.setUpgradePreview(this.planner ? null : building, to),
        openMonsters: (tab, focus) => this.openMonsters(tab, focus),
        openSiege: (site) => this.openSiege(site),
        runBaiter: (run) => {
          setBaiterRun(run);
          this.context?.goTo(SceneName.BAITER);
        },
        watchBaiter: (run) => {
          setBaiterRun(run);
          this.context?.goTo(SceneName.BAITER_REPLAY);
        },
        showBaiterReport: (test) => {
          const modal = this.context?.overlay.modal;
          if (!modal) return;
          // The yard may have changed since, so the rows show nothing on it;
          // the replay plays the yard as it was.
          const report: TestReportPanel = new TestReportPanel({
            report: test.report,
            onReplay: () => {
              report.close();
              setBaiterRun(replayOf(test));
              this.context?.goTo(SceneName.BAITER_REPLAY);
            },
            onBack: () => report.close(),
            backLabel: "Close",
          }).mount(modal);
        },
        openFriendTest: (invite) => this.openFriendTest(invite),
        showFriendReport: (report, run) => {
          const modal = this.context?.overlay.modal;
          if (!modal) return;
          const panel: TestReportPanel = new TestReportPanel({
            report,
            savedNote: "A test: nothing was lost. Your yard is as it was.",
            ...(run
              ? {
                  onReplay: () => {
                    panel.close();
                    setBaiterRun(run);
                    this.context?.goTo(SceneName.BAITER_REPLAY);
                  },
                }
              : {}),
            onBack: () => panel.close(),
            backLabel: "Close",
          }).mount(modal);
        },
        openShop: () => this.openShop(),
        openAlliance: () => this.alliance?.open(),
        openRadio: () => void openRadioWindow({ container: context.overlay.modal }),
        openDecorations: (kind) => this.openDecorations(kind),
        startBank: (predicted) => this.startBank(predicted),
        markHatcheries: (marks) => this.markHatcheries(marks),
      },
      notices: this.notices,
      modal: context.overlay.modal,
    };
    this.hud?.bindYard(this.binding);
    this.dock?.bind(this.binding);
    this.showDefences(store);
    // Mushrooms are picked in the main yard only (the route refuses an outpost).
    this.mushroomPicker =
      store.kind === "main" ? new MushroomPicker(store, this.mushroomView(context)) : null;
    return store;
  }

  /* ── The tutorial (issue #227) ─────────────────────────────────────── */

  /**
   * Mounts the tutorial's packages on the own yard (`yardPlugins.ts`) once
   * its store is up and the yard drawn, then says the yard screen opened.
   * Torn down with the store (`dropStore`).
   */
  private mountPlugins(store: YardStore, context: SceneContext): void {
    const binding = this.binding;
    const camera = this.camera;
    const dock = this.dock;
    const hud = this.hud;
    if (!binding || !camera || !dock || !hud) return;
    this.unmountPlugins?.();
    this.unmountPlugins = mountYardPlugins({
      store,
      binding,
      renderer: this.renderer,
      camera,
      canvas: context.canvas,
      overlay: context.overlay,
      dock,
      hud,
      notices: this.notices,
      scene: this.sceneControls(),
    });
    guideBus.emit("screen", { id: GuideScreen.YARD, root: context.overlay.content, header: null });
  }

  /** What a yard package may ask of this scene (`YardSceneControls`). */
  private sceneControls(): YardSceneControls {
    return {
      openBuildMenu: (type) => this.openBuildMenu(type),
      closeBuildMenu: () => {
        this.endPlacement();
        this.buildMenu?.close();
      },
      // The Champion Cage and Chamber open their own windows (owner, 15 Dec 2026).
      focusBuilding: (id) => this.focusBuilding(id),
      openUpgrade: (id) => this.focusBuilding(id, true),
      closePanel: () => this.select(null),
      selectedBuilding: () => this.selected?.id ?? null,
      openMap: () => this.openMap(),
      openAttacks: () => this.showAttacks(),
      openMonsters: (tab, focus) => this.openMonsters(tab, focus),
      openShop: () => this.openShop(),
      centreOn: (x, y) => {
        const camera = this.camera;
        if (!camera) return;
        camera.centreOn(this.renderer.yardToWorld(x, y));
        camera.dirty = true;
      },
      plannerOpen: () => this.planner !== null,
      carrying: () => this.placement !== null,
      openRaid: () => this.context?.goTo(SceneName.RAID),
      openWasteland: () => this.context?.goTo(SceneName.WASTELAND),
      openAttack: (target) => {
        setAttackTarget(target);
        this.context?.goTo(SceneName.ATTACK);
      },
      openYard: (target) => this.openOwnYard(target),
      reload: () => this.reloadOwnYard(),
    };
  }

  /**
   * Where the presence ping says the player is (#226): the own main yard or
   * the own Inferno yard (beta 11, Moloch's raids), and whether its Yard
   * Planner is open, so the server knows when a raid may come. A visit and an
   * outpost are "elsewhere".
   */
  private tellPresence(): void {
    const own = !this.target && this.store !== null;
    const planner = this.planner !== null;
    // The own Inferno yard says so: Moloch's raids come there (beta 11).
    presence.setScreen(
      own && this.own.kind === "main"
        ? { where: "yard", planner }
        : own && this.own.kind === "inferno"
          ? { where: "inferno", planner }
          : ELSEWHERE,
    );
  }

  /**
   * The canvas things Bob can point at (`targets.ts`): any building by id
   * (`building:<id>`), and the building in hand (`carry-ghost`), each as its
   * footprint's box on screen with room above for the art.
   */
  private registerTargets(camera: Camera, context: SceneContext): void {
    for (const unregister of this.unregisterTargets.splice(0)) unregister();
    const onScreen = (box: { x: number; y: number; width: number; height: number }): TargetRect => {
      const canvas = context.canvas.getBoundingClientRect();
      // The art stands up off its footprint: half as high again.
      const lift = box.height * 0.5;
      const topLeft = camera.worldToScreen({ x: box.x, y: box.y - lift });
      return {
        left: canvas.left + topLeft.x,
        top: canvas.top + topLeft.y,
        width: box.width * camera.zoom,
        height: (box.height + lift) * camera.zoom,
      };
    };
    this.unregisterTargets.push(
      registerCanvasTarget(TutTarget.BUILDING, (param) => {
        const id = Number(param);
        const building = this.yard?.buildings.find((one) => one.id === id);
        return building && !this.planner ? onScreen(building.box) : null;
      }),
      // The first built building of a type (the Help tour's Housing, where the Pokeys live).
      registerCanvasTarget(TutTarget.BUILDING_TYPE, (param) => {
        const type = Number(param);
        const building = this.yard?.buildings
          .filter((one) => one.type === type && one.level > 0)
          .sort((a, b) => a.id - b.id)[0];
        return building && !this.planner ? onScreen(building.box) : null;
      }),
      registerCanvasTarget(TutTarget.CARRY_GHOST, () => {
        const spot = this.placement?.current;
        const yard = this.yard;
        if (!spot || !yard || !this.placement) return null;
        return onScreen(footprintBox(yard.bounds, this.placement.type, spot.x, spot.y, yard.kind));
      }),
    );
  }

  /* ── Own yards ──────────────────────────────────────────────────────── */

  /** Whose yard this is ({@link whoseYard}), for the loading lines and the help bar. */
  private whose(): string {
    if (isInfernoEdit(this.tribe)) return `the Inferno editor's yard (${this.tribe.name})`;
    if (isWastelandEdit(this.tribe)) return `Wasteland yard ${this.tribe.n} (${this.tribe.name})`;
    if (this.tribe) return `the ${this.tribe.name} level ${this.tribe.level} yard`;
    return whoseYard(this.target, this.own);
  }

  /* ── The tribe yard editor (LOCAL game only) ────────────────────────── */

  /**
   * The own main yard's way into the tribe yard editor: a button, shown only
   * when this server says the editor is on (it never is on the live server,
   * whose routes answer 404).
   */
  private async offerTribeEditor(context: SceneContext): Promise<void> {
    const status = await tribeEditorStatus().catch(() => null);
    if (!status || this.context !== context || this.tribe || this.tribeOpenButton) return;
    const open = document.createElement("button");
    open.type = "button";
    open.className = "btn tribe-editor-open";
    open.textContent = "Tribe editor";
    open.title = "Design the Map Room 2 tribe yards (local game only)";
    open.addEventListener("click", () => void this.openTribePicker());
    context.overlay.content.append(open);
    this.tribeOpenButton = open;
  }

  /** The tribe and level picker; Open re-opens the yard screen on that camp's yard. */
  private async openTribePicker(
    initial?: { tribe: TribeId; level: number },
    mode: EditorMode = "tribe",
    initialInferno?: string,
    initialWasteland?: number,
  ): Promise<void> {
    const context = this.context;
    if (!context || this.tribePicker) return;
    const [status, inferno, wasteland] = await Promise.all([
      tribeEditorStatus().catch(() => null),
      infernoEditorStatus().catch(() => null),
      wastelandEditorStatus().catch(() => null),
    ]);
    if (!status || this.context !== context) {
      this.notices.show("tribe-editor", "The tribe editor is not on for this server.", {
        level: "info",
        timeoutMs: 4_000,
      });
      return;
    }
    this.tribePicker = new TribePicker({
      status,
      ...(initial && { initial }),
      inferno,
      initialMode: mode,
      ...(initialInferno && { initialInferno }),
      wasteland,
      ...(initialWasteland && { initialWasteland }),
      onOpenWasteland: async (n) => {
        const response = await loadWastelandEditYard(n);
        if (this.context !== context || !wasteland) return;
        setWastelandEditTarget(response, wasteland);
        this.tribePicker?.close();
        context.goTo(SceneName.YARD);
      },
      onOpenInferno: async (from) => {
        const response = await loadInfernoEditYard(from);
        if (this.context !== context || !inferno) return;
        setInfernoEditTarget(response, inferno);
        this.tribePicker?.close();
        context.goTo(SceneName.YARD);
      },
      onClose: () => {
        this.tribePicker = null;
      },
      onOpen: async (tribe, level) => {
        const response = await loadTribeYard(tribe, level);
        const name = status.tribes.find((one) => one.id === tribe)?.name ?? tribe;
        if (this.context !== context) return;
        setTribeEditTarget({ ...response, name });
        this.tribePicker?.close();
        context.goTo(SceneName.YARD);
      },
    }).mount(context.overlay.modal);
  }

  /** The edit bar on the left while a tribe yard is open. */
  private startTribeBar(edit: YardEdit, context: SceneContext): void {
    this.tribeBar?.close();
    if (isInfernoEdit(edit)) {
      this.startInfernoBar(edit, context);
      return;
    }
    if (isWastelandEdit(edit)) {
      this.startWastelandBar(edit, context);
      return;
    }
    const tribe: TribeEdit = edit;
    this.tribeBar = new TribeEditBar({
      edit: tribe,
      onChanged: () => void this.store?.refresh(),
      onSave: async () => {
        const saved = await saveTribeYard({ tribe: tribe.tribe, level: tribe.level, ...tribe.sim.saveBody() });
        return `Saved ${saved.buildings} buildings to ${saved.file}.`;
      },
      onReset: async () => {
        const { removed } = await resetTribeCamps(tribe.tribe, tribe.level);
        return removed === 0
          ? "No attacked camps of this level were stored."
          : `Reset ${removed} attacked camp${removed === 1 ? "" : "s"}: they use the saved yard now.`;
      },
      onPick: () => void this.openTribePicker({ tribe: tribe.tribe, level: tribe.level }),
      onPlan2d: () => this.openPlan2d(),
      onExit: () => context.goTo(SceneName.YARD),
    }).mount(context.overlay.content);
  }

  /** The Wasteland mode's bar: Save Wasteland yard N, Frostmaw levels, Delete. */
  private startWastelandBar(edit: WastelandEdit, context: SceneContext): void {
    this.tribeBar = new WastelandEditBar({
      edit,
      onChanged: () => void this.store?.refresh(),
      onSave: async (label) => {
        const { buildingdata } = edit.sim.saveBody();
        const saved = await saveWastelandYard({ n: edit.n, label, buildingdata });
        return { status: saved, message: `Saved ${saved.buildings} buildings to ${saved.file}.` };
      },
      onPick: () => void this.openTribePicker(undefined, "wasteland", undefined, edit.n),
      onPlan2d: () => this.openPlan2d(),
      onExit: () => context.goTo(SceneName.YARD),
      onPool: (pick) =>
        void loadWastelandEditYard(edit.n, pick).then((response) => {
          if (this.context !== context) return;
          setWastelandEditTarget(response, edit.status);
          context.goTo(SceneName.YARD);
        }),
    }).mount(context.overlay.content);
  }

  /** The Inferno mode's bar: Save as Gauntlet / Moloch tier yard N, levels, the Compound's defenders. */
  private startInfernoBar(edit: InfernoEdit, context: SceneContext): void {
    this.tribeBar = new InfernoEditBar({
      edit,
      onChanged: () => void this.store?.refresh(),
      onSave: async (request) => {
        const saved = await saveInfernoYard({ ...request, from: edit.from, ...edit.sim.saveBody() });
        return { status: saved, message: `Saved ${saved.buildings} buildings to ${saved.file}.` };
      },
      onPick: () =>
        void this.openTribePicker(undefined, "inferno", edit.slot ? `${edit.slot.slot}:${edit.slot.n}` : edit.from),
      onPlan2d: () => this.openPlan2d(),
      onExit: () => context.goTo(SceneName.YARD),
    }).mount(context.overlay.content);
  }

  /**
   * The yard switcher picked another own yard: the yard screen opens again
   * on it. Not over the planner, whose unsaved plan the switch would drop.
   */
  /**
   * The own yard's lock while it is attacked (#275): a scrim and a banner on
   * the modal layer, over every door and panel, with the map still open.
   */
  private startAttackGuard(context: SceneContext): void {
    const lock = new UnderAttackLock({
      serverNow: () => this.store?.now() ?? yardAttack.serverNow(),
      onMap: () => this.openMap(),
    });
    this.attackGuard = new YardAttackGuard({
      watch: yardAttack,
      view: {
        show: (by, ends) => {
          lock.show(context.overlay.modal, by, ends);
          yardViewChanged();
        },
        hide: () => {
          lock.hide();
          yardViewChanged();
        },
      },
      reload: () => this.reloadOwnYard(),
      // Daydream is offline and its wake reloads the page, which shows the attack (owner, 18 Dec 2026).
      asleep: yardViewActive,
    });
  }

  /** Opens this own yard afresh, as the server has it now: after an attack (#275). */
  private reloadOwnYard(): void {
    const context = this.context;
    if (!context) return;
    if (this.own.kind !== "main") {
      const { takenOver: _shown, ...again } = this.own;
      setOwnYardTarget(again);
    }
    context.goTo(SceneName.YARD);
  }

  private openOwnYard(target: OwnYardTarget): void {
    const context = this.context;
    if (!context || sameYard(target, this.own)) return;
    if (this.planner) {
      this.notices.show("yard-switch", "Close the layout planner before you switch yards.", {
        level: "info",
        timeoutMs: 4_000,
      });
      return;
    }
    setOwnYardTarget(target);
    context.goTo(SceneName.YARD);
  }

  /**
   * What an outpost says as it opens: Flash's "Veni, Vidi, Vici!" when it was
   * just taken over, and the empty-outpost hint while it holds only its core.
   *
   * A fresh takeover of an empty outpost opens the Starter Kit shop straight
   * away, under the banner, so dismissing "Veni, Vidi, Vici!" already finds
   * it open (owner, 2026-10-07, issue #333): the attacker usually buys a kit
   * right after. A later visit that still finds the outpost empty (the kit
   * picker closed unbought) falls back to the dismissable hint instead.
   */
  private arriveAtOutpost(store: YardStore, context: SceneContext): void {
    const takenOver = this.takenOver;
    this.takenOver = null;
    const empty = isEmptyOutpost(store.yard);
    if (takenOver && empty) this.openKits();
    if (takenOver) showTakenOver(context.overlay.modal, takenOver.kind, takenOver.name);
    guideBus.emit("screen", { id: GuideScreen.OUTPOSTS, root: context.overlay.content, header: null });
    if (!empty || takenOver) return;
    // Stays until dismissed, or until the first building goes up (`onStoreChange`).
    this.notices.show(OUTPOST_HINT_NOTICE, EMPTY_OUTPOST_HINT, {
      level: "info",
      actionLabel: "Kits",
      onAction: () => this.openKits(),
      standing: true,
    });
  }

  /**
   * Opens the Starter Kit picker on an own outpost (outposts WP9). Not over
   * the planner, and not while a building is in hand. A kit bought redraws
   * the yard through the store, and says what it did.
   */
  private openKits(): void {
    const binding = this.binding;
    const context = this.context;
    if (!binding || !context || binding.store.kind !== "outpost" || this.planner) return;
    if (this.kitPicker?.isOpen) return;
    this.endPlacement();
    this.buildMenu?.close();
    this.select(null);
    this.kitPicker = new StarterKitPicker({
      binding,
      onBought: (report, kit) => {
        if (this.binding !== binding) return;
        this.notices.clear(OUTPOST_HINT_NOTICE);
        const text = kitBoughtText(report, kit);
        if (text) this.notices.show("starter-kit", text, { level: "info", timeoutMs: 8_000 });
      },
      onClose: () => {
        this.kitPicker = null;
      },
    }).mount(context.overlay.modal);
  }

  /** What a mushroom pick draws through: the renderer's shake, the notices, the popup. */
  private mushroomView(context: SceneContext): MushroomPickView {
    return {
      shake: (spot) => this.renderer.shakeMushroom(spot, true),
      stop: (spot) => this.renderer.shakeMushroom(spot, false),
      picked: (spot, golden) => this.renderer.pickedMushroom(spot, golden),
      // At Thanksgiving the popup waits for the golden turkey's hop on the yard.
      golden: (shiny) => {
        const season = currentSeason();
        const show = () => void showGoldenMushroom(context.overlay.modal, shiny, season);
        if (season === "thanksgiving") setTimeout(show, GOLDEN_TURKEY_DELAY_MS);
        else show();
      },
      huntCount: (line) => this.notices.show("mushroom", line, { level: "info", timeoutMs: 4000 }),
      refused: (message) =>
        this.notices.show("mushroom", message, { level: "error", timeoutMs: 5000 }),
    };
  }

  private dropStore(): void {
    this.unmountPlugins?.();
    this.unmountPlugins = null;
    this.mushroomPicker = null;
    // The menu and the placement read the store they were made with.
    this.endPlacement();
    this.buildMenu?.destroy();
    this.buildMenu = null;
    // The building's card reads the store it was made with, and stands in its window.
    this.panel?.close();
    this.panel = null;
    this.buildingWindow?.destroy();
    this.buildingWindow = null;
    this.siege?.destroy();
    this.siege = null;
    this.shop?.destroy();
    this.shop = null;
    this.kitPicker?.close();
    this.kitPicker = null;
    this.unsubscribeStore?.();
    this.unsubscribeStore = null;
    this.unsubscribeJuice?.();
    this.unsubscribeJuice = null;
    this.unsubscribeFeed?.();
    this.unsubscribeFeed = null;
    this.stopMr2Prewarm?.();
    this.stopMr2Prewarm = null;
    this.store?.destroy();
    this.store = null;
    this.binding = null;
    this.renderer.finishBank();
    setResourceRealm("surface");
    this.hud?.bindYard(null);
    this.dock?.bind(null);
  }

  /**
   * Redraws the yard from the store: the sprites, the minimap, the HUD's pool,
   * the planner's base when it is open, and the open panel, re-pointed at the
   * same building in the new yard.
   *
   * `pending` only says which requests are running, which is the panel's and
   * the HUD's business through their own subscriptions, and `away` is the
   * HUD's notice about a yard already drawn; nothing here changes. `income`
   * moves only the pool (#207), so only the HUD's readouts follow it.
   */
  private onStoreChange(change: YardChange): void {
    const store = this.store;
    if (!store || !this.camera) return;
    if (change.completed.length > 0) guideBus.emit("jobFinished", { jobs: change.completed });
    if (change.reason === YardChangeReason.PENDING || change.reason === YardChangeReason.AWAY) return;
    if (change.reason === YardChangeReason.INCOME) {
      this.save = store.save;
      this.hud?.setResources(store.resources, store.credits, { float: false });
      return;
    }

    const yard = store.yard;
    const before = this.yard;
    this.yard = yard;
    this.save = store.save;
    this.tribeBar?.refresh();
    this.showDefences(store);
    // While the planner is open its drawer's stored decorations are drawn too.
    const shown = (this.planner && this.plannerYard()) || yard;
    // A mushroom a building landed on comes back somewhere else, and pops up there (#263).
    this.renderer.show(shown, { popNewMushrooms: true });
    if (before && before.expansionLevel !== yard.expansionLevel) this.onPlotResized(before, yard);
    // A decoration put down, moved or taken away outside the plot changes how far the camera goes.
    this.boundCamera();
    this.renderer.setLife(yardLifeOf(store.save, yard));
    this.minimap?.refreshBuildings();
    this.hud?.setResources(store.resources, store.credits);
    this.planner?.rebase(shown);
    this.placement?.rebase(yard);
    if (!isEmptyOutpost(yard)) this.notices.clear(OUTPOST_HINT_NOTICE);

    // `show` drops the selection with the old sprites; put it back.
    const selected = this.selected;
    if (selected && !this.planner) {
      const same = yard.buildings.find((one) => one.id === selected.id) ?? null;
      if (same) {
        this.selected = same;
        this.renderer.setSelected(same);
        this.panel?.show(same);
        this.buildingWindow?.refresh(same);
      } else {
        this.select(null);
      }
    }
  }

  /** Keeps the camera over the view's world: in the isometric one, as far as a decoration stands or may be put. */
  private boundCamera(): void {
    const yard = this.yard;
    if (!yard) return;
    const flat = this.renderer.view === YardView.BLUEPRINT;
    this.camera?.setBounds(flat ? this.renderer.worldSize() : this.reach(yard));
  }

  /**
   * A decoration may be put down now, from the Build window or in the Yard
   * Planner: the camera goes all over the area it may stand in. It stays so
   * until the yard is left, so nothing jerks the view back once it is down.
   */
  private letRoam(): void {
    if (this.roaming || this.yard?.kind !== "main" || this.yard.wild) return;
    this.roaming = true;
    this.boundCamera();
  }

  /**
   * More Yardage (`ENL`, §8.2) was bought: the plot, and the world around it,
   * are bigger, and every world point moved with the plot's centre
   * (`yardBounds`). The camera learns the new bounds and keeps what the
   * player was looking at; the zoom floor follows the new fit.
   */
  private onPlotResized(before: Yard, after: Yard): void {
    const camera = this.camera;
    if (!camera) return;
    camera.setBounds(this.reach(after));
    camera.setPosition(
      camera.position.x + after.bounds.originX - before.bounds.originX,
      camera.position.y + after.bounds.originY - before.bounds.originY,
    );
    this.applyZoomLimits(this.viewportWidth, this.viewportHeight, camera);
    this.minimap?.markDirty();
  }

  /**
   * Pans the camera to a building and opens its panel (the binding's
   * `selectBuilding`); `upgrade`: on its Upgrade tab, not its job's.
   */
  private focusBuilding(id: number, upgrade = false): void {
    const camera = this.camera;
    const building = this.yard?.buildings.find((one) => one.id === id) ?? null;
    if (!camera || !building || this.planner) return;
    camera.centreOn({ x: building.centreX, y: building.centreY });
    camera.dirty = true;
    // From inside a monster building's window (the Hatch tab's locked slot
    // "Upgrade"): that building's window opens on its Upgrade tab.
    const onUpgrade = upgrade || this.buildingWindow?.isOpen === true;
    this.select(building);
    if (onUpgrade && this.buildingWindow?.isOpen) this.buildingWindow.show("upgrade");
  }

  /**
   * Opens the panel of a building the player has just put down. It went where
   * they were looking, so the camera stays put: centring on it, as
   * `focusBuilding` does, jerked the whole yard sideways the moment a build
   * started. It pans only to bring one dropped at the very edge on screen.
   */
  private showPlaced(id: number): void {
    const camera = this.camera;
    const building = this.yard?.buildings.find((one) => one.id === id) ?? null;
    if (!camera || !building || this.planner) return;
    camera.reveal({ x: building.centreX, y: building.centreY }, PLACED_MARGIN);
    this.select(building);
  }

  /**
   * The tab is visible again: ask the server what happened while it was not
   * (§2.4). Held while the planner is open, whose sprites a redraw would pull
   * out from under a drag, and sent when it closes.
   */
  private readonly onVisibilityChange = (): void => {
    if (document.visibilityState !== "visible" || !this.store || this.yardView) return;
    if (this.planner) {
      this.refreshAfterPlanner = true;
      return;
    }
    void this.store.refresh();
  };

  private readonly onKeyDown = (event: KeyboardEvent): void => {
    if (event.ctrlKey || event.metaKey || event.altKey || this.yardView) return;
    if (this.attackGuard?.locked || sceneLocked()) return;
    if (event.key !== "p" && event.key !== "P") return;
    const target = event.target;
    if (
      target instanceof HTMLInputElement ||
      target instanceof HTMLTextAreaElement ||
      (target instanceof HTMLElement && target.isContentEditable)
    ) {
      return;
    }
    event.preventDefault();
    this.togglePlanner();
  };

  private refreshStatus(): void {
    const status = this.status;
    const yard = this.yard;
    if (!status || !yard) return;

    const waiting = this.renderer.placeholderCount;
    // A visitor is not told how many traps the yard hides (#66), so a visit
    // counts as the attack does, traps left out (#72).
    const buildings = this.target
      ? countedBuildings(yard.buildings.map((building) => building.type))
      : yard.buildings.length;
    const own = this.store?.target;
    // A player reads whose yard this is and the planner's "Yard centre" (#54,
    // #56); the counts, the plot, the frame time and the selected id are a
    // developer's (#150), behind their own opt-in switch (`devStats`, beta 6).
    const parts = [
      // A visit says nothing here (owner, 28 Dec 2026: whose yard and
      // "read-only" are redundant and clutter the screen).
      ...(this.hint ? [this.hint] : []),
      ...(devStats()
        ? [
            ...(own?.kind === "outpost" ? [yardTitle(own)] : []),
            `${buildings} buildings · ${yard.mushrooms.length} mushrooms`,
            `plot ${yard.bounds.yardWidth} x ${yard.bounds.yardHeight} (expansion ${yard.expansionLevel})`,
            `${this.frameCostMs.toFixed(1)} ms/frame`,
            ...(waiting > 0 ? [`${waiting} awaiting art`] : []),
            ...(this.selected ? [`selected #${this.selected.id}`] : []),
          ]
        : []),
    ];
    status.textContent = parts.join(" · ");
    status.hidden = parts.length === 0;
  }
}

/** What an Apply did with decorations, for its notice (#128); empty when nothing. */
export const storageText = (storage: AppliedStorage): string => {
  const parts: string[] = [];
  const stored = storage.stored.length;
  const placed = storage.placed.length;
  if (stored > 0) parts.push(`${stored} decoration${stored === 1 ? "" : "s"} put in storage.`);
  if (placed > 0) parts.push(`${placed} decoration${placed === 1 ? "" : "s"} placed from storage.`);
  return parts.join(" ");
};
