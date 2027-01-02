import { noteCellOpen, type CellOpenSource } from "@/api/pointerSignal";
import { nearerOffset } from "@/game/serverClock";
import { ClusterLayer } from "@/game/maproom/cluster/ClusterLayer";
import { cellKey } from "@/game/maproom/cluster/clusterRules";
import { guideBus, GuideScreen } from "@/game/guide/guideBus";
import { logout } from "@/api/auth";
import { loadOwnYard } from "@/api/base";
import { MessagesDoor } from "@/ui/messages/MessagesDoor";
import { WorldChatBox } from "@/ui/chat/WorldChatBox";
import { openAttacks } from "@/ui/attacks/AttacksWindow";
import { worldChat } from "@/game/chat/chatSession";
import { mailApi } from "@/api/mail";
import { INVITE_SUBJECT, INVITE_WITHDRAW_TEXT } from "@/game/mail/invite";
import {
  declineTakeover,
  getOwnArmies,
  getTakeoverQuote,
  moveMainYard,
  takeOverCell,
  transferBatch,
  type TakeoverPayment,
} from "@/api/maproom";
import { openKeptMap, type MapHost } from "@/game/maproom/keptMap";
import { takePrimedOwnYard } from "@/game/maproom/mapRoute";
import { mateAllianceOf } from "@/game/maproom/mapAlliances";
import { WorkerFinishWatch, hatchFinishOf } from "@/game/maproom/workerFinish";
import { DOWN_REFRESH_SECONDS, LiveUpdates, ringTier } from "@/game/maproom/live/liveUpdates";
import { chatApi, chatSocketUrl } from "@/api/chat";
import { getAuthToken } from "@/api/http";
import { getAutoAttackPlan, type AutoAttackPlanResponse } from "@/api/autoAttack";
import { campVerdict, verdictUntil, type CampFactsHeld, type CampVerdict } from "@/game/autoAttack/campVerdict";
import { planBook } from "@/game/autoAttack/planBook";
import { repeatPlanMemory } from "@/game/autoAttack/repeatPlanMemory";
import { setWatchRun } from "@/game/autoAttack/watchRun";
import { AutoAttackFlow } from "@/ui/attack/AutoAttackFlow";
import { ApiError, NetworkError } from "@/api/http";
import {
  CellType,
  type BaseLoadResponse,
  type MapCell,
  type Resources,
  type TakeoverQuoteResponse,
} from "@/api/types";
import { AREA_ZONE_SIZE, DEFAULT_ZOOM, MIN_ZOOM, WORLD_HEIGHT, WORLD_WIDTH, ZONE_STALE_SECONDS } from "@/config";
import { mapRefreshSeconds, quality, setMapQualityCap } from "@/game/quality";
import {
  attackRefusal,
  hasAnythingToSend,
  NOTHING_IN_RANGE,
  cellDistance,
  outpostsToLoad,
  rosterInRange,
  targetKind,
  targetName,
  yardsInReach,
} from "@/game/attack/attackEntry";
import {
  setAttackTarget,
  setViewTarget,
  type AttackRoster,
  type AttackTarget,
} from "@/game/attack/attackTarget";
import { visitFriend } from "@/game/friends/friendVisit";
import { attackWithFriendWarning } from "@/game/friends/attackWarning";
import { attackWindowWithShields } from "@/ui/attack/shieldedAttackFlow";
import { smartMoveBeforeAttack } from "@/ui/attack/smartMoveFlow";
import { smartMovingOn } from "@/game/attack/smartMoveSetting";
import { storageCapOf } from "@/game/attack/attackerStorage";
import { Camera } from "@/game/Camera";
import { mapRoomGrid, setHexShape, type OffsetCell, type Point } from "@/game/HexGrid";
import { loadHexShape } from "@/game/maproom/hexShapeSetting";
import {
  MR2_CENTRE_ZONES,
  MR2_FIRST_FRAME,
  MR2_FIRST_ZONE_FRAME,
  MR2_OWN_CELL,
  MR2_READY,
  MR2_VIEW_ZONES,
  finishOpen,
  hasMark,
  markOnce,
  markOpen,
  noteGpu,
  noteInfo,
  timeSpan,
  timeSync,
} from "@/game/maproom/openMarks";
import {
  rangeSources,
  reachText,
  reachTo,
  type RangeSource,
} from "@/game/maproom/attackRange";
import { mainYardRange, outpostRange, withExtraReach } from "@/game/maproom/rules/range";
import { currentAllianceBonuses, productionFactorOf, setCurrentAllianceBonuses } from "@/game/alliance/allianceBonuses";
import { countMatches, openingFilter, sameFilter, writeIdleOnly, type FilterCount, type MapFilter } from "@/game/maproom/mapFilter";
import { IdleTour, recallIdleRun, rememberIdleRun, type KeptIdleRun } from "@/game/maproom/idleTour";
import { isPhoneLayout } from "@/ui/phoneLayout";
import { Bookmarks } from "@/game/maproom/Bookmarks";
import {
  cardOnEntry,
  consumeMapFocus,
  recallMapView,
  rememberMapView,
  type MapFocus,
  type MapView,
} from "@/game/maproom/mapFocus";
import { housedOf } from "@/game/maproom/moveYards";
import type { ArmyYard } from "@/game/maproom/transferPlan";
import { academyLevel } from "@/game/monsters/housing";
import { housingSpace } from "@/game/monsters/monsterCatalogue";
import { takenOverResources, type TakeoverCandidate } from "@/game/maproom/takeover";
import { MapInput } from "@/game/maproom/MapInput";
import { paintedMapOn } from "@/game/maproom/painted/paintedSwitch";
import { plainMapHere } from "@/game/maproom/prepareRescue";
import { mapLowReasonHere } from "@/game/maproom/mapLevel";
import { SMOOTH_NOTE_MS, SmoothGuard, smoothReportWords, windowCoverWatch } from "@/game/smooth/smoothGuard";
import { reportGraphicsProblem } from "@/game/graphicsLog";
import { MapRenderer } from "@/game/maproom/MapRenderer";
import { prewarmStatus } from "@/game/maproom/mr2Prewarm";
import { demoState, readPrepareDemo } from "@/game/maproom/prepareDemo";
import { classicLook } from "@/game/classicLook";
import {
  decideTilt,
  flatGroundResolution,
  DEFAULT_TILT,
  readTiltOverride,
  tiltFor,
  tiltMinZoom,
  tiltViewQuad,
  TILT_STRENGTHS,
  type Tilt,
  type TiltChoice,
  type TiltStrength,
} from "@/game/maproom/tilt";
import { cachedTiltChoice, loadTiltChoiceOnce, saveTiltChoice } from "@/game/maproom/tiltSetting";
import { stageChanged, TiltView } from "@/game/maproom/TiltView";
import { markerFit, uprightProjector } from "@/game/maproom/markerPins";
import type { ZoneError } from "@/game/maproom/ZoneStore";
import { inWorld, zonesForRange, type CellRange, type ZoneRef } from "@/game/maproom/zones";
import { lapHome, lapShift, lapSize, nearestImage, realCell, realPoint, wrapMinZoom } from "@/game/maproom/wrap";
import { IncomePrediction, overdriveEndOf } from "@/game/yard/outpostIncome";
import { seedOutpostLabels } from "@/game/yard/outpostLabels";
import {
  MAIN_YARD_TITLE,
  outpostsOf,
  outpostShortTitle,
  outpostTarget,
  setOwnYardTarget,
} from "@/game/yard/ownYards";
import { hoverContentFor } from "@/ui/maproom/HoverCard";
import { MapRoomUi } from "@/ui/maproom/MapRoomUi";
import { RelocateDialog } from "@/ui/maproom/RelocateDialog";
import { TransferMode } from "@/ui/maproom/TransferMode";
import { outpostName } from "@/game/yard/outpostLabels";
import { formatSpan } from "@/ui/attack/EndAttackPanel";
import { previewEndTakeover, type EndTakeoverPreviewOptions } from "@/ui/attack/endTakeoverPreview";
import { devStats } from "../devDetails";
import { connectMr2TimingReport } from "../mr2TimingReport";
import type { Scene, SceneContext } from "../SceneManager";
import { SceneName } from "../sceneName";
import { MapSnowfall } from "@/game/maproom/MapSnowfall";
import { currentSeason, onSeasonChange } from "@/game/season";

/**
 * Map Room 2.
 *
 * Wiring only. The zone cache, the renderer, the camera and the overlay each
 * own their own behaviour; this decides when they talk to each other.
 *
 * The one piece of policy that lives here is the refresh clock — how often
 * stale zones are re-requested and what a regained tab focus means — because it
 * is a product decision rather than a property of any one part.
 */

/**
 * One press of the zoom control's minus or plus button, matching a couple of
 * wheel notches. The keyboard's own step (`MapInput`'s onZoomStep) uses the
 * same ratio, so the two agree.
 */
const ZOOM_STEP = 1.5;
/** A frame this soon after the camera moved is part of a pan (ms), for the smoothness guard. */
const SMOOTH_PAN_MS = 400;
/** Move mode needs hexes wide enough for the plates: below this zoom it comes in to the usual one (beta 9 #7). */
const MOVE_MIN_ZOOM = 0.72;

/** How often the request queue is drained. Faster than this just burns budget. */
const PUMP_INTERVAL_SECONDS = 0.25;

/**
 * The longest the stage goes undrawn while nothing seems to have changed (the render gate's
 * safety net, as the tilted picture's `MAX_STILL_MS`): one extra draw a second on a still map.
 */
const STAGE_MAX_STILL_MS = 1000;

/** On a first open, the longest the portraits and town halls wait for the first zones. */
const MARKER_PICTURES_WAIT_MS = 4_000;
/** How often visible zones are checked for staleness. */
const STALE_CHECK_INTERVAL_SECONDS = 5;
/**
 * The world's size in map pixels, which the camera keeps inside: read each
 * time, because the grid takes the server's hex shape when the map opens
 * (`setHexShape`, MR2 look plan step 1).
 */
const worldBounds = (): { width: number; height: number } => mapRoomGrid.worldBounds(WORLD_WIDTH, WORLD_HEIGHT);

/**
 * The zoom floor for the grid's size: `MIN_ZOOM` fits Flash's flat-top world
 * (90,075 x 60,075) in a 1080p screen; a pointy-top world is bigger, so the
 * floor drops by as much to fit it the same way.
 */
const FLAT_WORLD = { width: 90_075, height: 60_075 };
const mapMinZoom = (): number => {
  const bounds = worldBounds();
  return MIN_ZOOM * Math.min(1, FLAT_WORLD.width / bounds.width, FLAT_WORLD.height / bounds.height);
};

/** Said when the "Tilted map" choice could not be stored on the account. */
const TILT_SAVE_FAILED = "Could not save the tilted map setting. It will reset next time.";

/**
 * A world point in the minimap's cell space (fractional columns and rows),
 * from the grid's own steps: the minimap is drawn in cells, not map pixels.
 */
const worldToCellSpace = (world: { x: number; y: number }): { col: number; row: number } => ({
  col: world.x / mapRoomGrid.colStep,
  row: world.y / mapRoomGrid.rowStep,
});

/** How often countdowns, the status line and the open cell panel are refreshed. */
const UI_TICK_SECONDS = 1;

/**
 * How long a kept map waits for its live link (which names the zones that moved on) before it asks
 * for everything in view instead.
 */
const CATCH_UP_WAIT_MS = 4_000;

/** Where "My range" remembers whether it was on (#177): this browser only. */
const RANGE_ON_KEY = "bymr.map.showRange";


/** How far round the screen's middle a jump's outpost needs to be clear of the filter panel, in pixels. */
const FILTER_JUMP_MARGIN = 48;

export class MapRoom2Scene implements Scene {
  private readonly camera = new Camera();

  /**
   * The map's data, kept while the player is in a yard or a battle (`keptMap.ts`): the zones, the
   * fog of war sight, the live map's place. This scene draws it and hands it back when it closes.
   */
  private readonly kept = openKeptMap();
  /**
   * The fog of war sight (#331, `docs/design/fog-of-war.md` §6): drawing-only
   * data kept in step with every `getarea` response's `sv`, so the fog edge
   * and the minimap never lag a zone fetch that already noticed the sight changed.
   */
  private readonly sight = this.kept.sight;
  private readonly store = this.kept.store;

  private readonly renderer = new MapRenderer(this.store, this.sight);

  private readonly bookmarks = new Bookmarks({
    onError: (message) => this.ui?.notices.show("bookmarks", message, { level: "warning" }),
    onChange: () => this.ui?.setBookmarks(this.bookmarks.all),
  });

  private context: SceneContext | null = null;
  private ui: MapRoomUi | null = null;
  /** Move mode (beta 9 #7), made on first use. */
  private transfer: TransferMode | null = null;

  /**
   * The tilted camera (`tilt.ts`, MR2 look plan step 4): the account's side
   * (the server's MR2_TILT switch and the player's "Tilted map" choice, last
   * answer kept in this browser so the map opens in the right shape), and the
   * strength that gives. Classic is always flat. Off draws today's flat map
   * with nothing in between.
   */
  private tiltChoice: TiltChoice = cachedTiltChoice();
  private tiltStrength: TiltStrength = this.openingTilt();
  private tilt: Tilt | null = null;
  private tiltView: TiltView | null = null;
  /**
   * Markers stand upright over the tilted map (`markerPins.ts`). Only the dev
   * hook turns this off, to show the squashed "before" for samples.
   */
  private uprightMarkers = true;
  /** How long standing the markers took last frame, in milliseconds (speed readout). */
  private markerMs = 0;
  private input: MapInput | null = null;
  /** Map pin clustering (beta 9): plaques and crests when zoomed out. */
  private cluster: ClusterLayer | null = null;

  /**
   * The current viewport size in CSS px. `SceneContext.width`/`height` are a
   * one-time snapshot taken at `enter`, never updated after — `resize` is the
   * only place the manager hands us a live size, so it is mirrored here for
   * every other method that needs "the viewport right now" (the keyboard zoom
   * anchor). Reading `this.context.width` instead is the bug that leaves the
   * zoom anchored at the size the scene opened at.
   */
  private viewportWidth = 0;
  private viewportHeight = 0;

  private home: OffsetCell | null = null;
  private selected: OffsetCell | null = null;
  /**
   * Camps the player has a saved Repeat plan for, as the cell panel's Repeat
   * answers said (smart moving, beta 9): only these may open Attack with
   * nothing in range, to offer to move the plan's army in.
   */
  private readonly plannedCamps = new Set<string>();
  /** The player's saved Repeat attacks, kept for the session. */
  private readonly book = planBook();
  /** The player's pool as the server last said, for what a Repeat attack can pay. */
  private serverPool: Resources | null = null;
  /** When a Repeat attack last landed from this map, and when the own yard was last asked for since, ms. */
  private repeatLandedAt = 0;
  private ownSaveAskedAt = 0;
  /** The last camp's verdict, for as long as nothing it was worked out from changes. */
  private verdictHeld: { from: readonly unknown[]; until: number; verdict: CampVerdict } | null = null;

  /** The attack window is up (`ui/attack/AttackWindow.ts`): Attack again opens no second one. */
  private attackWindowOpen = false;
  /** The cell under the pointer, for the hover card (#176). */
  private hovered: OffsetCell | null = null;
  /**
   * Whether this device has a real pointer to hover with. A touch screen gets
   * no hover card: a tap opens the cell panel, which says the same and more.
   */
  private readonly canHover =
    typeof matchMedia === "function" && matchMedia("(hover: hover) and (pointer: fine)").matches;
  private range: CellRange = { minCol: 0, maxCol: 0, minRow: 0, maxRow: 0 };
  /**
   * The own-yard load that found the home cell, kept for what an attack needs
   * of the player rather than of any one cell: champions, academy levels and
   * the catapult (`game/attack/attackEntry.ts`, `rosterInRange`).
   */
  private ownSave: BaseLoadResponse | null = null;
  /** The chat and its Messages tab (beta 13; it was the mailbox). */
  private messages: MessagesDoor | null = null;
  private chat: WorldChatBox | null = null;
  /** The pool the HUD shows, so a takeover can take its price off at once. */
  private resources: Resources | null = null;
  private credits: number | undefined;
  /**
   * The outpost income the HUD adds between the load and the map's resource
   * syncs, neither of which pays it (#207), with the cap it fills to and the
   * server's clock less the browser's.
   */
  private income: IncomePrediction | null = null;
  private incomeCap = 0;
  private clockOffset = 0;
  /** `clockOffset` is from an answer. */
  private clockSet = false;
  /** Own outposts' build ends already asked about (`workerFinish.ts`). */
  private readonly workerFinish = new WorkerFinishWatch();
  /** Own cells' next hatch (`nh`): asked again then, like a finished worker (live map, beta 9). */
  private readonly hatchFinish = new WorkerFinishWatch(hatchFinishOf, 30);
  /** The live map's connection and what it does (beta 9); null until the own yard says where. */
  private live: LiveUpdates | null = null;
  /**
   * Where the map should open instead of the home cell: the target of the
   * attack just finished, or the outpost just taken over (`mapFocus.ts`).
   */
  private pendingFocus: MapFocus | null = null;

  /**
   * True once the home cell is known, or known to be unavailable.
   *
   * Nothing is fetched before this. The request queue is ordered by distance
   * from the viewport centre, and until the home cell arrives that centre is
   * the middle of the world — so fetching early would spend the opening burst
   * on zones the player is about to be moved away from.
   */
  private ready = false;
  /**
   * The smoothness guard (patch 11.6, `game/smooth/`): a map that pans under ~20 fps for 10 s is
   * held at Low, then put on its plain tiles, and says so once a step.
   */
  private smooth: SmoothGuard | null = null;
  /** When the camera last moved (ms, `performance.now()`): a pan in progress counts for the guard. */
  private movedAt = -Infinity;
  /** The "Preparing map" card shows: the map is loading, not judged. */
  private preparingShown = false;

  /** "My range" is on (#177), and the flingers the range is drawn from. */
  private rangeOn = readRangeOn();
  private rangeSources: RangeSource[] = [];
  /**
   * The active map filter (Starter Kit, idle workers, camps). Every visit starts with none, except
   * "Only idle workers", which is kept until the player turns it off (owner, 9 Dec 2026, Review
   * Desk; it was reset on every visit before). `openingFilter` in `mapFilter.ts`.
   */
  private filter: MapFilter = openingFilter();
  /** The filter panel's last count, and the filter and map version it was made for. */
  private filterCount: { filter: MapFilter; version: number; count: FilterCount } | null = null;
  /** The filter's "Next idle" run (owner, 9 Dec 2026), and where the last press left the camera. */
  private readonly idleTour = new IdleTour();
  private tourStop: { cell: OffsetCell; x: number; y: number } | null = null;
  /**
   * The run left on the last visit (owner, 9 Dec 2026, Review Desk: kept until turned off), taken up
   * once every own outpost's cell has loaded, so no shown outpost is dropped for not being known yet.
   */
  private keptRun: KeptIdleRun | null = null;

  // Starts at the interval so the first update after `ready` pumps at once.
  private sincePump = PUMP_INTERVAL_SECONDS;
  private sinceStaleCheck = 0;
  private sinceUiTick = 0;
  /** Rolling average of the scene's own per-frame cost, in milliseconds. */
  private frameCostMs = 0;

  /**
   * The open's timing (`openMarks.ts`): the zones round the view's centre when fetching began (up
   * to 3 x 3, those in view), and whether the first frame, the first frame with a zone, and the
   * zone marks are done.
   */
  private centreZones: ZoneRef[] | null = null;
  /** The portraits and town halls: started yet, and the fallback that starts them. */
  private markerPicturesStarted = false;
  private markerPicturesTimer: ReturnType<typeof setTimeout> | null = null;
  private framesMarked = 0;
  /** When a kept map stops waiting for the live link to say what moved on (ms, `performance.now()`). */
  private catchUpBy = Infinity;
  /** Something this frame changed what the stage shows in a way its change lists miss. */
  private stageMustDraw = true;
  private stageDrawnAt = 0;
  /** Christmas: snow falling over the map (`MapSnowfall.ts`), on its own canvas under the HUD. */
  private readonly snowfall = new MapSnowfall();
  private unwatchSnowSeason: (() => void) | null = null;
  /**
   * Whether the stage needs drawing this frame (App asks after `update`, `setRenderGate`): only
   * when something changed (the camera, the tilted picture, a painted animation step, anything
   * Pixi's change lists hold), or a second has passed. Otherwise the canvas keeps the last frame.
   */
  private readonly renderGate = (): boolean => {
    const now = performance.now();
    const stage = this.context?.stage;
    const draw = this.stageMustDraw || !stage || stageChanged(stage) || now - this.stageDrawnAt >= STAGE_MAX_STILL_MS;
    if (draw) {
      this.stageMustDraw = false;
      this.stageDrawnAt = now;
      this.stageDraws += 1;
    }
    return draw;
  };
  /** How many frames drew the stage, for the speed check (`__bymrMr2TiltDebug`). */
  private stageDraws = 0;
  /** When the "Preparing map" demo's made-up progress began (`?prepbar-demo=1`, this open), or null without it. */
  private prepareDemoFrom: number | null = null;
  private zoneMarksDone = false;

  async enter(context: SceneContext): Promise<void> {
    this.context = context;
    // Real players' open timings go to the server's logs (at most two a page load).
    connectMr2TimingReport();
    // Low on a device where the map's loading never finished at the player's level (bug report 72),
    // or on a small device that compiles one program at a time and never chose a Quality (patch 9.3).
    setMapQualityCap(null);
    const lowWhy = mapLowReasonHere((context.renderer as { gl?: WebGLRenderingContext }).gl);
    setMapQualityCap(lowWhy === null ? null : "low");
    // Nothing is reported here (patch 10.3). A held-back device is a settled state, not an error:
    // it is reported once, where it is first held (`MapRenderer.stallPrepare`), and counted from
    // `user.look_map` (`app/lookReport.ts`). This line used to go on every single page load.
    // Whether the yard's warm-up ran first this page (`mr2Prewarm.ts`): none, running, done or partial.
    markOpen({ quality: quality(), classic: classicLook(), prewarm: prewarmStatus() });
    this.smooth = this.makeSmoothGuard(context);
    this.smooth.start();
    this.prepareDemoFrom = readPrepareDemo() ? performance.now() : null;
    // The world's hex shape (MR2 look plan step 1) before anything is drawn
    // or picked: the grid's geometry follows the server's rules. Classic gets
    // its own pointy-top cell size (never tilted, Flash's 3/4 tiles).
    const shape = await timeSpan("account-hexshape", () => loadHexShape());
    if (this.context !== context) return;
    setHexShape(shape, classicLook());
    this.camera.setMinZoom(mapMinZoom());
    this.pendingFocus = consumeMapFocus();
    this.viewportWidth = context.width;
    this.viewportHeight = context.height;
    context.stage.addChild(this.renderer.root);
    // Bakes the sprite atlas the chunk renderer draws from.
    timeSync("atlas-bake", () => this.renderer.attach(context.renderer));
    // From here on what arrives is drawn here (answers still on their way from the last visit too).
    this.kept.open(this.mapHost());
    noteGpu((context.renderer as { gl?: WebGLRenderingContext }).gl);
    // The pictures are a network fetch, so they are started and not waited on:
    // the map opens on tent glyphs and plain markers and swaps in the art the
    // moment it lands. The ground's pictures go now; the tribe portraits,
    // players' critters and town halls wait for the first zones on a first
    // open, so they do not crowd the getarea answers (`releaseMarkerPictures`).
    void timeSpan("pictures", () => this.renderer.loadGroundPictures());
    if (MapRenderer.markerPicturesKnown) this.releaseMarkerPictures();
    else this.markerPicturesTimer = setTimeout(() => this.releaseMarkerPictures(), MARKER_PICTURES_WAIT_MS);

    this.camera.resize(context.width, context.height);
    this.camera.attach(context.canvas);
    this.setTilt(this.tiltStrength);
    this.cluster = this.makeClusterLayer(context.canvas);

    this.ui = new MapRoomUi(
      {
        onSceneSelect: (id) => context.goTo(id),
        onSignOut: () => {
          logout();
          context.goTo(SceneName.LOGIN);
        },
        // The achievements screen docks where the cell panel does.
        onAchievementsOpen: () => {
          this.clearSelection();
        },
        // The Friends list's Visit (#372): the friend's main yard, wherever it is.
        onVisitFriend: (friend) => {
          visitFriend(
            friend,
            this.ownSave ? { resources: this.ownSave.resources ?? null, credits: this.ownSave.credits } : undefined,
          );
          context.goTo(SceneName.YARD);
        },
        // The Friends list's Message: a new message to them.
        onMessageFriend: (friend) => this.messages?.openWith({ userid: friend.userid, name: friend.username }),
        onHome: () => this.goHome(),
        onRefresh: () => this.refreshNow(),
        onJump: (cell, source) => this.jumpTo(cell, undefined, true, source),
        onBookmarkAdd: (name) => this.addBookmark(name),
        onBookmarkRemove: (index) => {
          this.bookmarks.remove(index);
          this.ui?.setBookmarks(this.bookmarks.all);
          this.updateBookmarkTarget();
        },
        onBookmarkCell: (cell) => this.addBookmark("", cell),
        canBookmark: () => !this.bookmarks.isFull,
        onViewYard: () => this.viewYard(),
        attackRefusal: (payload) => this.attackRefusalFor(payload),
        onAttack: () => this.startAttack(),
        takeoverQuote: (baseid) => getTakeoverQuote(baseid),
        takeOver: (baseid, payment) => takeOverCell(baseid, payment),
        declineTakeover: (baseid) => declineTakeover(baseid),
        onTakeoverDeclined: (cell, protectedUntil) => {
          this.store.invalidateCell(cell.col, cell.row);
          void this.store.pump();
          const left = (protectedUntil ?? 0) - Date.now() / 1000;
          this.ui?.notices.show(
            "takeover",
            left > 0
              ? `You turned the offer down. The outpost is now under damage protection for ${formatSpan(left)}.`
              : "You turned the offer down.",
            { level: "info", timeoutMs: 6_000 },
          );
        },
        onTakenOver: (cell, candidate, quote, payment) => this.tookOver(cell, candidate, quote, payment),
        onZoom: (zoom) => this.zoomTo(zoom),
        onZoomStep: (direction) => this.zoomTo(this.camera.zoom * Math.pow(ZOOM_STEP, direction)),
        onCellPanelClose: () => this.clearSelection(),
        onRangeToggle: (on) => {
          this.rangeOn = on;
          writeRangeOn(on);
          this.updateRange();
        },
        onFilterChange: (filter) => {
          if (filter.idleOnly !== this.filter.idleOnly) writeIdleOnly(filter.idleOnly);
          this.filter = filter;
          this.renderer.setFilter(filter);
          this.refreshFilterInfo();
        },
        onFilterJump: (cell) => {
          this.takeUpKeptRun(true);
          // A jump button counts as shown, so Next idle goes on from it, not back to it (neon, r1).
          this.idleTour.markShown(cell);
          this.showIdle(cell);
        },
        onNextIdle: () => this.nextIdle(),
        onStopIdle: () => {
          this.keptRun = null;
          this.idleTour.reset();
          this.tourStop = null;
          this.markIdle(null);
          this.refreshFilterInfo();
        },
        onFilterOpen: () => this.refreshFilterInfo(),
        onTiltToggle: (tilted) => this.chooseTilt(tilted),
        reach: (cell) => {
          const answer = reachTo(cell, this.rangeSources);
          const text = reachText(answer);
          return text ? { text, inRange: answer.inRange } : null;
        },
        ownFlinger: (_cell, payload) => {
          const own = payload.b === CellType.OUTPOST ? outpostRange(payload.f) : mainYardRange(payload.f);
          const reach = withExtraReach(own, currentAllianceBonuses().reach);
          return { level: payload.f ?? 0, reach };
        },
        ownMoves: (_cell, payload) => ({
          // Flash offered the transfer only to a player with an outpost
          // (`PopupInfoMine.as:80-84`); relocating is an own outpost's alone.
          monsters: this.ownSave !== null && outpostsOf(this.ownSave).length > 0,
          relocate: payload.b === CellType.OUTPOST,
        }),
        onMoveMonsters: (_cell, payload) => this.startMove(payload.bid, "out"),
        // The own yard's info card (beta 7, owner's design B).
        yardCard: {
          sizeOf: (id) => (this.ownSave ? housingSpace(id, academyLevel(this.ownSave.academy, id)) ?? 1 : 1),
          cellsFromHome: (cell) => (this.home ? cellDistance(this.home, cell) : null),
          onBringMonsters: (_cell, payload) => this.startMove(payload.bid, "in"),
        },
        onRelocate: (cell, payload) => this.openRelocate(cell, payload),
        onMessage: (payload) => this.messages?.openWith({ userid: payload.uid, name: payload.n }),
        onTruce: (payload) => this.messages?.openTruce({ userid: payload.uid, name: payload.n, baseid: payload.bid }),
        // Invitations to move (#205): from the player's own outpost, or to another player's yard.
        onInvite: (cell, payload) =>
          this.messages?.openInvite({ to: null, outposts: [{ baseid: payload.bid, cell }], ...this.invitePurse() }),
        onWithdrawInvite: (cell, payload) => void this.withdrawInvite(cell, payload.pi),
        onInviteToOutpost: (payload) =>
          this.messages?.openInvite({
            to: { userid: payload.uid, name: payload.n },
            outposts: this.ownSave ? outpostsOf(this.ownSave) : [],
            ...this.invitePurse(),
          }),
        // An outpost is needed to offer. Alliance mates may be invited too (beta 7: the rule is gone).
        canInviteToOutpost: () => this.ownSave !== null && outpostsOf(this.ownSave).length > 0,
        // The owner's alliance on the cell panel (beta 7, from the map's roster).
        allianceOf: (id) => this.renderer.allianceNamed(id),
        myAlliance: () => this.renderer.myAllianceId,
        // Repeat attack on a wild camp (#221).
        autoAttackPlan: (baseid) => this.repeatPlanFor(baseid),
        campVerdict: (cell, payload) => this.campVerdictFor(cell, payload),
        onRepeatAttack: (cell, baseid, answer, options) => this.openAutoAttack(cell, baseid, answer, options?.confirm === true),
      },
      SceneName.MAP_ROOM_2,
      [
        { id: SceneName.MAP_ROOM_2, label: "Map" },
        { id: SceneName.YARD, label: "Yard" },
      ],
    ).mount(context.overlay.content, context.overlay.modal);
    // The loading card also ends between frames, or with none (its stall timer, a lost context):
    // it must still go then (patch 9.3). The demo's made-up card is left to the frames.
    this.renderer.onPrepareEnd = (state) => {
      if (this.prepareDemoFrom === null) this.ui?.setPreparing(state);
    };

    // Christmas: snow over the map (owner, 28 Nov 2026), as on the yard.
    const snowFor = (season: string): void => {
      if (season === "christmas") this.snowfall.start(context.overlay.content);
      else this.snowfall.stop();
    };
    snowFor(currentSeason());
    this.unwatchSnowSeason = onSeasonChange(snowFor);

    // The chat, with the player's messages (beta 13): Message, Truce and Invite on a cell open there.
    this.messages = new MessagesDoor({
      container: context.overlay.content,
      live: { chat: worldChat },
      onOpen: () => {
        this.ui?.achievements?.close();
        this.clearSelection();
      },
      onOpenAttacks: () => openAttacks({ goTo: (id) => this.context?.goTo(id) }),
      onVisit: (userId) => this.visitPlayer(userId),
      onShowOnMap: (cell) => this.jumpTo(cell, undefined, true, "mail"),
      // A truce accepted: its mark and its Attack block come with fresh zones (#203).
      onTruceAccepted: () => this.store.refreshVisible(),
      // An invitation sent or withdrawn: the outpost's pending mark comes with fresh zones (#205).
      onInviteChanged: () => this.store.refreshVisible(),
      onInviteAccepted: (coords) => this.movedByInvite(coords),
    });
    this.chat = new WorldChatBox({
      session: worldChat,
      api: chatApi,
      container: context.overlay.content,
      messages: this.messages.tab,
      onMap: true,
      onViewYard: (userId) => this.visitPlayer(userId),
      onShowOnMap: (cell) => this.jumpTo({ col: cell.x, row: cell.y }, undefined, true, "mail"),
    });
    this.messages.attach(this.chat);

    this.ui.setBookmarks(this.bookmarks.all);
    this.updateBookmarkTarget();
    this.ui.setZoom(this.camera.zoom);
    this.ui.setRangeOn(this.rangeOn);
    this.ui.setFilter(this.filter);
    this.renderer.setFilter(this.filter);
    this.syncTiltUi();
    void this.refreshTiltChoice();

    this.input = new MapInput({
      camera: this.camera,
      canvas: context.canvas,
      onHover: (cell) => this.handleHover(cell),
      // A tap on a plaque or crest zooms in to it (map pin clustering); not in move mode, which
      // ticks yards by tapping them.
      onTap: (point) => !this.transfer?.active && (this.cluster?.tapAt(point.x, point.y) ?? false),
      // In move mode a tap on one of the player's yards ticks it (beta 9 #7).
      onSelect: (cell) => {
        if (this.transfer?.tapCell(cell.col, cell.row)) return;
        this.selectCell(cell, "click");
      },
      onZoomToCell: (cell) => {
        if (this.transfer?.tapCell(cell.col, cell.row)) return;
        this.zoomToCell(cell);
      },
      onZoomStep: (direction) => this.zoomTo(this.camera.zoom * Math.pow(ZOOM_STEP, direction)),
      onCancel: () => {
        if (this.transfer?.active) {
          this.transfer.end();
          return;
        }
        this.clearSelection();
      },
      liftOf: this.renderer.liftAt,
      screenToFlat: () => this.tiltToFlat,
      // The "Preparing map" screen is up: the map waits (its pointer events stop at the screen).
      blocked: () => this.ui?.preparingShown ?? false,
    });
    this.input.attach();
    context.setRenderGate?.(this.renderGate);

    if (import.meta.env.DEV) {
      // The camera and the tilted picture's redraw count, for samples and the speed check.
      (globalThis as Record<string, unknown>)["__bymrMr2TiltDebug"] = {
        camera: this.camera,
        renderer: this.renderer,
        draws: () => this.tiltView?.draws ?? 0,
        stageDraws: () => this.stageDraws,
        resolution: () => this.tiltView?.textureResolution ?? 0,
        markers: () => ({ count: this.renderer.markerCount, ms: this.markerMs, drawn: this.renderer.drawnMarkerCount }),
        // Map pin clustering's layer (its `stats`, `update` for timing).
        cluster: this.cluster,
        // Markers upright (true) or warped flat with the ground (false, the "before").
        upright: (on: boolean) => {
          this.uprightMarkers = on;
          if (!on) this.renderer.setMarkerProjector(null, "");
          this.tiltView?.invalidate();
          this.standMarkers();
          return on;
        },
      };
      // Switches the tilt live at any strength, for the owner's samples (not saved).
      (globalThis as Record<string, unknown>)["__bymrMr2Tilt"] = (strength: TiltStrength) => {
        if (classicLook() || !TILT_STRENGTHS.includes(strength)) return this.tiltStrength;
        this.setTilt(strength);
        return strength;
      };
      // The end panel's takeover offer, without finishing a real attack (#82).
      (globalThis as Record<string, unknown>)["__takeoverPreview"] = {
        endPanel: (options: EndTakeoverPreviewOptions) => previewEndTakeover(context.overlay.modal, options),
      };
      // The live map's test hooks (beta 9): open a cell, hold the rings for stills, read the link.
      (globalThis as Record<string, unknown>)["__liveMap"] = {
        select: (col: number, row: number, zoom?: number) => this.jumpTo({ col, row }, zoom, true, "test"),
        view: (col: number, row: number, zoom?: number) => this.jumpTo({ col, row }, zoom, false),
        freezeRings: (fraction: number | null) => this.renderer.rings.freeze(fraction),
        rings: () => this.renderer.rings.active,
        up: () => this.live?.up ?? false,
      };
    }

    window.addEventListener("focus", this.handleFocus);
    document.addEventListener("visibilitychange", this.handleFocus);
    window.addEventListener("online", this.handleOnline);
    window.addEventListener("offline", this.handleOffline);

    // A sensible view before the network answers, replaced by the home cell.
    this.camera.centreOn(mapRoomGrid.cellToPixel(WORLD_WIDTH / 2, WORLD_HEIGHT / 2));
    void timeSpan("sight", () => this.sight.refresh());
    // The map of the last visit, on screen at once; the yard is read again behind it.
    if (this.showKept()) void this.loadOwnCell(true);
    else await this.loadOwnCell();
    // The tutorial's tips (issue #227).
    if (this.context === context) {
      guideBus.emit("mapOpened", { map: "mr2" });
      guideBus.emit("screen", { id: GuideScreen.MR2, root: context.overlay.content, header: null });
    }
  }

  exit(): void {
    this.smooth?.stop();
    this.smooth = null;
    setMapQualityCap(null);
    // An open the player left before it was done is summarised with what it had.
    finishOpen("left");
    // A scene change sweeps the attack window off with the overlay.
    this.attackWindowOpen = false;
    // Where the map was left, for the next time it opens (#153).
    if (this.ownSave) {
      const view = this.camera.visibleWorldRect();
      rememberMapView({
        yard: this.ownSave.baseid,
        centre: realPoint({ x: (view.left + view.right) / 2, y: (view.top + view.bottom) / 2 }),
        zoom: this.camera.zoom,
      });
      // The Next idle run, for the next visit (owner, 9 Dec 2026, Review Desk). One not yet taken up
      // (the player left before the outposts loaded) is passed on as it was.
      rememberIdleRun(
        this.keptRun ?? { yard: this.ownSave.baseid, run: this.idleTour.snapshot(), stop: this.tourStop },
      );
    }
    if (this.markerPicturesTimer !== null) clearTimeout(this.markerPicturesTimer);
    this.markerPicturesTimer = null;
    this.input?.detach();
    this.input = null;
    this.cluster?.destroy();
    this.cluster = null;
    this.camera.setPointerMap(null);
    this.camera.detach();
    this.tiltView?.destroy();
    this.tiltView = null;
    this.tilt = null;
    if (import.meta.env.DEV) {
      delete (globalThis as Record<string, unknown>)["__bymrMr2Tilt"];
      delete (globalThis as Record<string, unknown>)["__bymrMr2TiltDebug"];
    }

    window.removeEventListener("focus", this.handleFocus);
    document.removeEventListener("visibilitychange", this.handleFocus);
    window.removeEventListener("online", this.handleOnline);
    window.removeEventListener("offline", this.handleOffline);
    if (import.meta.env.DEV) delete (globalThis as Record<string, unknown>)["__takeoverPreview"];
    if (import.meta.env.DEV) delete (globalThis as Record<string, unknown>)["__liveMap"];

    this.transfer?.destroy();
    this.transfer = null;
    this.chat?.destroy();
    this.chat = null;
    this.messages?.destroy();
    this.messages = null;
    this.ui?.destroy();
    this.ui = null;
    this.unwatchSnowSeason?.();
    this.unwatchSnowSeason = null;
    this.snowfall.stop();
    this.renderer.destroy();
    // Nothing new is fetched for a map nobody is looking at; what it holds is kept for the way back.
    this.kept.close(this.live?.stop() ?? null);
    this.live = null;
    this.context = null;
  }

  resize(width: number, height: number): void {
    this.viewportWidth = width;
    this.viewportHeight = height;
    // A resized canvas is blank until drawn.
    this.stageMustDraw = true;
    this.cluster?.hudChanged();
    this.camera.resize(width, height);
    if (this.tilt) this.setTilt(this.tiltStrength);
    else this.setFlatFloor();
  }

  /** The flat map's zoom floor: no cell may be seen twice, whatever the screen's size (`wrap.ts`). */
  private setFlatFloor(): void {
    this.camera.setMinZoom(wrapMinZoom({ width: this.viewportWidth, height: this.viewportHeight }, mapMinZoom()));
    this.ui?.setMinZoom(this.camera.minZoom);
  }

  /**
   * Turns the tilted camera on at a strength, or off (MR2_TILT prototype).
   *
   * On, the map's root leaves the stage and is drawn into the tilt view's
   * texture each frame; the camera keeps working in flat-screen terms, with
   * every pointer position un-tilted first, so drag, wheel and pinch stay
   * pinned to the ground under the pointer.
   */
  private setTilt(strength: TiltStrength): void {
    const context = this.context;
    if (!context) return;
    this.tiltStrength = strength;
    this.tilt = tiltFor(strength, this.viewportWidth, this.viewportHeight);
    const tilt = this.tilt;
    if (tilt) {
      if (!this.tiltView) this.tiltView = new TiltView(context.renderer.resolution);
      if (this.renderer.root.parent) this.renderer.root.parent.removeChild(this.renderer.root);
      if (!this.tiltView.mesh.parent) context.stage.addChildAt(this.tiltView.mesh, 0);
      // The upright markers stand over the tilted picture (`markerPins.ts`).
      if (!this.renderer.markers.parent) {
        context.stage.addChildAt(this.renderer.markers, context.stage.getChildIndex(this.tiltView.mesh) + 1);
      }
      this.camera.setPointerMap((point) => tilt.toFlat(point));
      // The zoom floor for what the tilted screen really sees, which is more
      // than the screen at the top: no cell twice there either.
      this.camera.setMinZoom(tiltMinZoom(tilt, mapMinZoom()));
      this.tiltView.invalidate();
      this.standMarkers();
    } else {
      this.renderer.markers.parent?.removeChild(this.renderer.markers);
      this.renderer.setMarkerProjector(null, "");
      this.tiltView?.mesh.parent?.removeChild(this.tiltView.mesh);
      this.tiltView?.destroy();
      this.tiltView = null;
      if (!this.renderer.root.parent) context.stage.addChildAt(this.renderer.root, 0);
      this.camera.setPointerMap(null);
      this.setFlatFloor();
      // The root was moved for the tilt texture; put it back for the flat camera.
      this.applyCamera();
    }
    this.camera.dirty = true;
    this.syncTiltUi();
  }

  /** The strength the map opens at: Classic flat, then a testing override, then the account's choice. */
  private openingTilt(): TiltStrength {
    return decideTilt({ classic: classicLook(), override: readTiltOverride(), choice: this.tiltChoice });
  }

  /** The "Tilted map" button and the zoom floor, in step with the tilt. */
  private syncTiltUi(): void {
    this.ui?.setTilt({ available: !classicLook() && this.tiltChoice.allowed, tilted: this.tilt !== null });
    this.ui?.setMinZoom(this.camera.minZoom);
  }

  /**
   * Asks the account for the tilt switch and the player's choice, and turns
   * the map to match if the answer differs from the one this browser kept.
   * A failed fetch keeps the map as it opened.
   */
  private async refreshTiltChoice(): Promise<void> {
    try {
      // Asked once a page: the hex shape's account call brings it on the first open.
      this.tiltChoice = await timeSpan("account-tilt", () => loadTiltChoiceOnce());
    } catch {
      return;
    }
    if (!this.context) return;
    const strength = this.openingTilt();
    if (strength !== this.tiltStrength) this.setTilt(strength);
    else this.syncTiltUi();
  }

  /**
   * The player pressed "Tilted map": the map turns at once, and the choice is
   * stored on the account (`user.map_flat`). If the save fails the map stays
   * as chosen for this visit and a notice says it was not kept.
   */
  private chooseTilt(tilted: boolean): void {
    if (classicLook()) return;
    this.tiltChoice = { ...this.tiltChoice, tilted };
    this.setTilt(tilted ? DEFAULT_TILT : "off");
    saveTiltChoice(tilted).then(
      (choice) => {
        this.tiltChoice = choice;
        this.syncTiltUi();
      },
      () => this.ui?.notices.show("tilt", TILT_SAVE_FAILED, { level: "warning" }),
    );
  }

  /** Map pin clustering's layer (beta 9), fed from the map's own camera, tilt, zones and HUD. */
  /**
   * The map's step (`game/smooth/smoothGuard.ts`): held at Low (as the stall rescue holds it), at
   * once on this open, and on every open for the week after. Never the plain tiles (patch 12.1).
   */
  private makeSmoothGuard(context: SceneContext): SmoothGuard {
    const covered = windowCoverWatch(() => context.overlay.content);
    const guard = new SmoothGuard({
      scene: "map",
      // The map's one step is Low (patch 12.1: never the plain tiles, which look like Classic's map).
      changes: (step) => step === "mapLow" && quality() !== "low",
      apply: (step) => {
        if (step === "mapLow") setMapQualityCap("low");
        this.stageMustDraw = true;
      },
      notify: (text) => this.ui?.notices.show("smooth-guard", text, { level: "info", timeoutMs: SMOOTH_NOTE_MS }),
      report: (step, verdict) => reportGraphicsProblem("smooth-step", `map ${step}`, smoothReportWords("map", step, verdict)),
      covered,
    });
    if (import.meta.env.DEV) {
      // For the browser checks and film scripts: take the next step now, as a slow map would.
      (window as unknown as { __smoothStep?: () => boolean }).__smoothStep = () =>
        guard.stepDown({ fps: 0, slowShare: 0, judgedMs: 0 });
      // And what it holds now, and why a frame is not counted.
      (window as unknown as { __smoothState?: () => unknown }).__smoothState = () => ({
        counted: guard.countedMs,
        ready: this.ready,
        preparing: this.preparingShown,
        sinceMoved: performance.now() - this.movedAt,
        covered: covered(),
      });
    }
    return guard;
  }

  private makeClusterLayer(canvas: HTMLCanvasElement): ClusterLayer {
    const renderer = this.renderer;
    const camera = this.camera;
    // Filled in place every frame: the layer asks each frame and must not allocate.
    const cam = { zoom: 0, x: 0, y: 0 };
    const view = { width: 0, height: 0 };
    return new ClusterLayer({
      filter: renderer.markerFilter,
      quietBorders: (keys) => renderer.setQuietBorders(keys),
      groupBorders: (on) => renderer.setGroupBorders(on),
      zones: () => this.store.loadedZoneRefs(),
      getCell: (col, row) => this.store.getCell(col, row),
      cellsVersion: () => renderer.cellsVersion,
      viewer: () => renderer.viewerContext,
      camera: () => {
        cam.zoom = camera.zoom;
        cam.x = camera.position.x;
        cam.y = camera.position.y;
        return cam;
      },
      projectionKey: () => this.tilt,
      project: (wx, wy, out) => {
        // Each cell where the view shows it: across the world's edge, on the next lap (`wrap.ts`).
        const { centre, lap } = this.seen;
        out.lapX = lapShift(wx, centre.x, lap.width);
        out.lapY = lapShift(wy, centre.y, lap.height);
        const fx = (wx + out.lapX - camera.position.x) * camera.zoom;
        const fy = (wy + out.lapY - camera.position.y) * camera.zoom;
        if (this.tilt) return this.tilt.toScreenInto(fx, fy, out);
        out.x = fx;
        out.y = fy;
        return true;
      },
      viewport: () => {
        // Asked first each frame, so every projection after it measures from this frame's view.
        this.seen = { centre: this.viewCentre(), lap: lapSize() };
        view.width = this.viewportWidth;
        view.height = this.viewportHeight;
        return view;
      },
      obstacles: () => {
        const box = canvas.getBoundingClientRect();
        return (this.ui?.coverRects() ?? []).map((r) => ({
          left: r.left - box.left,
          top: r.top - box.top,
          right: r.right - box.left,
          bottom: r.bottom - box.top,
        }));
      },
      zoomToFit: (box, insets) => this.zoomToFit(box, insets),
      openCell: (col, row) => this.selectCell({ col, row }, "click"),
      scaleAt: (y) => (this.tilt ? this.tilt.scaleAt(y) : 1),
      squash: () => (this.tilt ? this.tilt.squash : 1),
      canvas,
    });
  }

  /**
   * Zooms in so a box of map pixels fills the screen between the HUD's bars, at least a good step
   * in and never past play zoom (a tap on a plaque), with the box in the middle of that space.
   */
  private zoomToFit(
    box: { minX: number; minY: number; maxX: number; maxY: number },
    insets: { top: number; bottom: number; left: number; right: number },
  ): void {
    const camera = this.camera;
    const pad = mapRoomGrid.colStep;
    const usableW = Math.max(100, this.viewportWidth - insets.left - insets.right);
    const usableH = Math.max(100, this.viewportHeight - insets.top - insets.bottom);
    // The tilt squeezes rows towards the top of the screen and widens them towards the bottom:
    // fit with room to spare both ways (neon r2: a phone clipped hexes at the sides).
    const squash = this.tilt ? this.tilt.squash * 0.8 : 1;
    const widen = this.tilt ? 1.3 : 1;
    const fit = Math.min(
      usableW / ((box.maxX - box.minX + pad * 2) * widen),
      usableH / ((box.maxY - box.minY + pad * 2) * squash),
    );
    camera.settle();
    // The fit wins; a small step in at least, so a tap always moves.
    camera.zoom = Math.min(DEFAULT_ZOOM, Math.max(fit, camera.zoom * 1.1), camera.maxZoom);
    camera.centreOn({ x: (box.minX + box.maxX) / 2, y: (box.minY + box.maxY) / 2 });
    camera.panByScreen((insets.left - insets.right) / 2, (insets.top - insets.bottom) / 2);
    camera.dirty = true;
  }

  /**
   * Stands the map's markers upright over the tilted picture, for the camera
   * as it is now. Re-placing happens only when the camera or the tilt moved
   * (the key) or a chunk's markers changed.
   */
  private standMarkers(): void {
    const tilt = this.tilt;
    if (!tilt || !this.uprightMarkers) return;
    const camera = { zoom: this.camera.zoom, position: { ...this.camera.position } };
    const key = `${tilt.pitchDeg}|${tilt.width}x${tilt.height}|${camera.zoom}|${camera.position.x},${camera.position.y}`;
    const fit = markerFit(tilt, mapRoomGrid.rowStep);
    const started = performance.now();
    this.renderer.setMarkerProjector(uprightProjector(tilt, camera, fit), `${key}|${fit}`);
    this.markerMs = performance.now() - started;
  }

  /** Undoes the tilt for a canvas point, or null when flat. */
  private get tiltToFlat(): ((point: { x: number; y: number }) => { x: number; y: number }) | null {
    const tilt = this.tilt;
    return tilt ? (point) => tilt.toFlat(point) : null;
  }

  /** Where a world point is seen on the canvas, tilted or not. */
  private worldToCanvas(world: { x: number; y: number }): { x: number; y: number } {
    const flat = this.camera.worldToScreen(world);
    return this.tilt ? this.tilt.toScreen(flat) : flat;
  }

  update(deltaSeconds: number): void {
    const started = performance.now();

    if (this.camera.dirty) {
      this.comeHome();
      this.camera.dirty = false;
      this.movedAt = started;
      this.stageMustDraw = true;
      this.applyCamera();
      this.range = this.visibleRange();
      if (this.ready) {
        this.store.ensureVisible(this.range);
        this.checkZoneMarks();
        this.live?.viewChanged();
      }
      this.ui?.setViewport(this.range);
      this.ui?.setViewShape(this.tiltViewCells());
      this.ui?.setZoom(this.camera.zoom);
      // The card follows its cell as the map moves under a still pointer.
      this.showHoverCard();
      // Move mode's plates follow their yards (beta 9 #7).
      this.transfer?.place();
    }

    // Before the map draws, so the markers a plaque or crest stands for are left out this frame.
    if (this.cluster?.update()) this.stageMustDraw = true;
    // A flat map at Low draws its painted ground at half resolution, as the tilted picture is (patch 12.1).
    if (this.context) {
      const ground = flatGroundResolution(this.context.renderer.resolution, quality(), this.tilt !== null);
      if (this.renderer.setGroundResolution(ground)) this.stageMustDraw = true;
    }
    this.renderer.draw(this.range, this.camera.zoom);
    if (this.framesMarked < 2) this.markFrames();
    if (this.tilt && this.tiltView && this.context) {
      if (this.renderer.paintedStepped) this.tiltView.invalidate();
      const drew = this.tiltView.render(this.context.renderer, this.renderer.root, this.tilt, this.camera.zoom, this.camera.position);
      // The new picture is in the mesh's texture, which the stage's change lists do not see.
      if (drew) this.stageMustDraw = true;
      this.standMarkers();
    } else if (this.renderer.paintedStepped) {
      this.stageMustDraw = true;
    }
    this.ui?.drawMinimap();
    // The "Preparing map" loading screen while the painted look compiles (owner, 8 Nov 2026; mostly Firefox).
    // `?prepbar-demo=1` on a test server: a made-up 0-100% on every open, in any browser and in Classic.
    const preparing = this.prepareDemoFrom === null ? this.renderer.prepareState() : demoState(performance.now() - this.prepareDemoFrom);
    this.preparingShown = preparing.show;
    this.ui?.setPreparing(preparing);
    // Only a pan of a map that is in and drawn counts (the map draws only when something changed).
    this.smooth?.frame(this.ready && !this.preparingShown && started - this.movedAt < SMOOTH_PAN_MS);

    if (this.ready) {
      // A kept map whose live link did not come up in time has not heard what moved on: asked for.
      if (started >= this.catchUpBy) {
        this.catchUpBy = Infinity;
        if (!this.live?.up) this.store.refreshVisible();
        if (!this.live?.up || !this.live.ownHeard) this.kept.refreshOwn();
      }
      this.sincePump += deltaSeconds;
      if (this.sincePump >= PUMP_INTERVAL_SECONDS) {
        this.sincePump = 0;
        void this.store.pump();
        // The live map's re-asks of zones a push said changed (on screen, batched).
        void this.store.pumpLive();
      }

      this.sinceStaleCheck += deltaSeconds;
      if (this.sinceStaleCheck >= STALE_CHECK_INTERVAL_SECONDS) {
        this.sinceStaleCheck = 0;
        // The live map (beta 9, owner 25 Nov 2026): no timed re-asks while its connection is up;
        // only while it is down, visible zones older than 4 minutes are asked again.
        if (!this.live?.up) this.store.refreshStale(Math.max(DOWN_REFRESH_SECONDS, mapRefreshSeconds(ZONE_STALE_SECONDS)));
      }
    }

    this.sinceUiTick += deltaSeconds;
    if (this.sinceUiTick >= UI_TICK_SECONDS) {
      this.sinceUiTick = 0;
      this.refreshUi();
      this.tickIncome();
      this.askFinishedWorkers();
      // Shields, truces and camps' damage that ran out by now, without asking (live map).
      this.store.expireDue(Date.now() / 1000 + this.clockOffset);
    }

    // Exponential moving average: one slow frame should show, but not dominate.
    this.frameCostMs += (performance.now() - started - this.frameCostMs) * 0.1;
  }

  /** What this scene does with what the kept map hears. */
  private mapHost(): MapHost {
    return {
      onZone: (zone, previous, live) => {
        this.renderer.applyZone(zone, previous);
        this.checkZoneMarks();
        // The live map (beta 9): a pushed answer rings its changed cells and updates the open panel.
        this.live?.zoneArrived(zone, previous, live);
      },
      onZoneRefreshed: (zone) => this.renderer.refreshZone(zone),
      // No longer held (the cache's cap, a sight change): they go from the picture too.
      onForgotten: (zones) => this.renderer.forgetZones(zones),
      // Filled again from the current view rather than left to look stale.
      onSightChanged: () => this.store.ensureVisible(this.range),
      onResources: (resources, credits) => this.syncPool(resources, credits),
      onAlliance: (id) => this.renderer.setMyAlliance(id),
      onAllianceRoster: (roster) => this.renderer.setAllianceRoster(roster),
      onError: (error) => this.reportError(error),
      onAuthFailure: () => this.context?.goTo(SceneName.LOGIN),
    };
  }

  /**
   * Back from a yard or a battle: the map as it was left, on screen with the first frame (owner,
   * 1 Jan 2027: "Kept map at once"), and then only what moved on is asked for: the live link
   * brings the cells that changed, names the zones whose version did and sends the player's own
   * cells (their armies move no version); the sight and the own yard are read again. False when there is
   * nothing to show: the first visit, another account, or the main yard moved from inside the yard
   * (which forgets the map's place too, `forgetMapView`).
   */
  private showKept(): boolean {
    const save = this.kept.save;
    if (!save || !this.kept.canShow || !recallMapView(save.baseid)) return false;
    this.clockOffset = this.kept.clockOffset ?? 0;
    this.clockSet = this.kept.clockOffset !== null;
    this.adoptOwnYard(save);
    this.placeCamera(save);
    this.kept.show();
    this.updateRange();
    this.openForUse();
    this.catchUpBy = performance.now() + CATCH_UP_WAIT_MS;
    noteInfo("kept", this.store.loadedZones);
    return true;
  }

  /**
   * Loads the caller's own yard to find the home cell, then centres on it.
   *
   * Centring before anything is fetched matters: the queue is ordered by
   * distance from the viewport centre, so the home zone and its neighbours go
   * out first and the screen fills from the middle outwards.
   *
   * `behind`: the kept map is already on screen ({@link showKept}), so the
   * camera stays where it is, unless the yard turns out to be another map's
   * (the main yard moved, a new world): then everything kept is forgotten and
   * the map opens as on a first visit.
   */
  private async loadOwnCell(behind = false): Promise<void> {
    const context = this.context;
    if (!context) return;
    try {
      // The load that chose this map, when there was one (issue #162).
      const primed = takePrimedOwnYard();
      noteInfo("ownYard", primed ? "primed" : "fetched");
      const base = primed ?? (await timeSpan("own-yard", () => loadOwnYard({ screen: "map" })));
      // The map closed meanwhile: its data is the next scene's now.
      if (this.context !== context) return;
      const forgot = this.kept.takeOwnYard(base, this.ready && !behind);
      this.syncClock(base.currenttime);
      this.adoptOwnYard(base, { float: !behind });
      if (!behind || forgot) this.placeCamera(base);

      // worldsize is [height, width], the server's WORLD_SIZE order.
      const size = base.worldsize;
      if (size && (size[1] !== WORLD_WIDTH || size[0] !== WORLD_HEIGHT)) {
        console.warn(
          `Server world is ${size[1]} x ${size[0]}; this client is built for ${WORLD_WIDTH} x ${WORLD_HEIGHT}`,
        );
      }
      // Every outpost's zone, so the attack roster counts it wherever it is (#187).
      for (const cell of outpostsToLoad(outpostsOf(base), (col, row) => !!this.store.getCell(col, row))) {
        this.store.invalidateCell(cell.col, cell.row);
      }
      this.updateRange();
    } catch (caught) {
      if (this.context !== context) return;
      noteInfo("ownYard", "failed");
      // No home cell to fetch round: nothing to wait for.
      this.releaseMarkerPictures();
      if (caught instanceof ApiError && caught.isAuthFailure) {
        context.goTo(SceneName.LOGIN);
        return;
      }
      if (!behind) noteInfo("painted", false);
      this.ui?.notices.show(
        "own-yard",
        caught instanceof NetworkError
          ? "Could not reach the server to find your yard."
          : behind
            ? "Could not load your yard."
            : "Could not load your yard, so the map opened at the world centre.",
        { level: "warning", actionLabel: "Retry", onAction: () => void this.loadOwnCell(behind) },
      );
    } finally {
      // Either the camera is on the home cell or it is on the world centre.
      // Whichever it is, that is now the right place to start fetching from.
      if (this.context === context && !this.ready) this.openForUse();
    }
  }

  /** The map may be fetched, drawn and used from here on, from where the camera stands. */
  private openForUse(): void {
    this.applyFocus();
    this.ready = true;
    this.camera.dirty = true;
    markOnce(MR2_READY);
  }

  /** What the map takes from an own-yard load, kept or fresh: everything but where the camera goes. */
  private adoptOwnYard(base: BaseLoadResponse, options: { float?: boolean } = {}): void {
    this.ownSave = base;
    this.serverPool = base.resources ?? null;
    void this.loadPlanBook();
    this.book.noteStamp(base.repeatstamp);
    this.startLive(base.chatservers?.[0]);
    // The alliance's extra reach (and prices) from this load, not the last yard visit.
    setCurrentAllianceBonuses(base.alliancedata);
    // The player's outpost names (beta 7) for the outpost buttons and the move picker.
    seedOutpostLabels(base.outpostlabels);
    // Map Room 2's painted look (MR2_PAINTED_MAP), never in Classic. Plain tiles only on a device where
    // its loading failed at Low too (patch 9.3, `prepareRescue.ts`); the smoothness guard stops at
    // Low and no longer puts a Modern map on the plain tiles, nor does a mark it kept (patch 12.1).
    const wanted = paintedMapOn({ serverFlag: base.flags?.["mr2painted"] });
    // Nothing reported here either (patch 10.3): the one line goes out where the device is first
    // put on the plain tiles, with the player's own Quality in it, not the map's cap.
    const painted = wanted && !plainMapHere();
    this.renderer.setPaintedMap(painted);
    noteInfo("painted", painted);
    this.income = new IncomePrediction(base.buildingresources, base.resources, productionFactorOf(base.alliancedata));
    this.incomeCap = storageCapOf(base);

    const home = base.homebase;
    if (home) {
      // `homebase` arrives as a pair of strings, not numbers.
      const cell = { col: Number(home[0]), row: Number(home[1]) };
      if (inWorld(cell.col, cell.row)) {
        this.home = cell;
        this.ui?.setHome(cell);
      }
    }
    // With the outpost income since the load's `t` already on (#207), so the
    // bar does not open on the bare pool and climb a second later. A kept pool put right never floats.
    if (base.resources) this.showResources(this.predictedPool() ?? base.resources, base.credits, options);
    this.ui?.setOutposts(outpostsOf(base));
  }

  /** Puts the camera on the home cell, or where the player left the map. */
  private placeCamera(base: BaseLoadResponse): void {
    // The map opens on the home cell with the card shut: on a phone it
    // would cover a third of the map (#381), and anywhere it popped up
    // unasked on every visit (owner, 12 Nov 2026). A click opens it.
    if (this.home) {
      this.jumpTo(this.home, DEFAULT_ZOOM, false);
      markOnce(MR2_OWN_CELL);
    }
    // Back from a yard: where the map was left, not home (#153).
    const view = recallMapView(base.baseid);
    if (view) this.restoreView(view);
    // And the Next idle run left then, taken up once the outposts are known (`takeUpKeptRun`).
    this.keptRun = recallIdleRun(base.baseid);
  }

  /** The first frame drawn, and the first with any zone in it (`openMarks.ts`). */
  private markFrames(): void {
    if (this.framesMarked === 0) {
      markOnce(MR2_FIRST_FRAME);
      this.framesMarked = 1;
    }
    if (this.store.loadedZones > 0) {
      markOnce(MR2_FIRST_ZONE_FRAME);
      this.framesMarked = 2;
    }
  }

  /**
   * Marks when the zones round the view's centre, then every zone in view, have answered (a zone
   * that is all fog is never asked for, so it counts as answered). Stops once both are marked.
   */
  private checkZoneMarks(): void {
    if (!this.ready || this.zoneMarksDone) return;
    const answered = (zone: ZoneRef): boolean =>
      this.store.getZone(zone.id) !== undefined || this.sight.isZoneFullyFogged(zone);
    const inView = zonesForRange(this.range);
    if (this.centreZones === null) {
      const col = Math.floor((this.range.minCol + this.range.maxCol) / 2);
      const row = Math.floor((this.range.minRow + this.range.maxRow) / 2);
      const around = new Set(
        zonesForRange({
          minCol: col - AREA_ZONE_SIZE,
          maxCol: col + AREA_ZONE_SIZE,
          minRow: row - AREA_ZONE_SIZE,
          maxRow: row + AREA_ZONE_SIZE,
        }).map((zone) => zone.id),
      );
      this.centreZones = inView.filter((zone) => around.has(zone.id));
      noteInfo("centreZones", this.centreZones.length);
      noteInfo("viewZones", inView.length);
    }
    if (!hasMark(MR2_CENTRE_ZONES) && this.centreZones.every(answered)) markOnce(MR2_CENTRE_ZONES);
    if (hasMark(MR2_CENTRE_ZONES)) this.releaseMarkerPictures();
    if (!hasMark(MR2_VIEW_ZONES) && inView.every(answered)) markOnce(MR2_VIEW_ZONES);
    this.zoneMarksDone = hasMark(MR2_CENTRE_ZONES) && hasMark(MR2_VIEW_ZONES);
  }

  /** Starts the portraits and town halls (once): the centre zones are in, the yard failed, or the wait ran out. */
  private releaseMarkerPictures(): void {
    if (this.markerPicturesStarted || !this.context) return;
    this.markerPicturesStarted = true;
    if (this.markerPicturesTimer !== null) clearTimeout(this.markerPicturesTimer);
    this.markerPicturesTimer = null;
    void timeSpan("marker-pictures", () => this.renderer.loadMarkerPictures());
  }

  /**
   * Puts the camera back where the map was left. The cell that was open then
   * is not opened again: its card popping up on the way back from a yard
   * looked random (owner, 12 Nov 2026).
   */
  private restoreView(view: MapView): void {
    this.camera.zoom = view.zoom;
    this.camera.centreOn(view.centre);
    this.jumpedFar = true;
    this.camera.dirty = true;
    this.clearSelection();
  }

  /**
   * Opens on the cell handed over by the screen before (`mapFocus.ts`)
   * instead of the home cell: the attack's target, or the outpost just
   * taken over, which also gets its "Veni, Vidi, Vici!".
   */
  private applyFocus(): void {
    const focus = this.pendingFocus;
    this.pendingFocus = null;
    if (!focus || !inWorld(focus.cell.col, focus.cell.row)) return;
    // Its card opens only when the player asked for that cell (`MapFocus.open`).
    this.jumpTo(focus.cell, DEFAULT_ZOOM, cardOnEntry(focus), "back");
    if (focus.takenOver) this.ui?.showTakenOver(focus.takenOver.kind, focus.takenOver.name);
  }

  /**
   * A pool the server reported without paying the outpost income (the map's
   * resource sync): shown with the ticks since the load's `t` on top.
   */
  private syncPool(resources: Resources, credits: number | undefined): void {
    this.serverPool = resources;
    this.income?.rebase(resources);
    this.showResources(this.predictedPool() ?? resources, credits);
  }

  /**
   * Once a second: an own outpost whose build or upgrade has just ended is
   * asked for again, so its construction badge and its card's "Worker:
   * Building" go now rather than when the yard is next opened (owner, 12 Nov 2026).
   */
  private askFinishedWorkers(): void {
    if (!this.ownSave || !this.ready) return;
    const now = Date.now() / 1000 + this.clockOffset;
    const due = this.workerFinish.due(
      outpostsOf(this.ownSave).map((outpost) => outpost.cell),
      (col, row) => this.store.getCell(col, row),
      now,
    );
    for (const cell of due) this.store.invalidateCell(cell.col, cell.row);
    // The next hatch on the home yard or an outpost (`nh`), so its army stays right (live map).
    const own = outpostsOf(this.ownSave).map((outpost) => outpost.cell);
    if (this.home) own.push(this.home);
    for (const cell of this.hatchFinish.due(own, (col, row) => this.store.getCell(col, row), now)) {
      this.store.invalidateCell(cell.col, cell.row);
    }
  }

  /**
   * The live map (beta 9): connects to the chat server's port with the game's own token, so
   * cells change on screen within a second or two of the write, without timed re-asks.
   */
  private startLive(server: string | undefined): void {
    if (!server || this.live || !this.context) return;
    this.live = new LiveUpdates({
      store: this.store,
      rings: this.renderer.rings,
      refreshSight: () => void this.sight.refresh(),
      shownCell: () => this.ui?.shownCell ?? null,
      updateShown: (payload) => this.ui?.updateCell(payload, true),
      tierOf: (cell, payload) => ringTier(cell, payload, this.selected, (at) => reachTo(at, this.rangeSources).inRange),
      token: getAuthToken,
      onPlans: () => void this.book.reload(),
    });
    this.live.start(chatSocketUrl(server, location.protocol === "https:"), this.kept.livePlace);
  }

  /** Once a second: the pool with the next whole tick of outpost income, when one passed (#207). */
  private tickIncome(): void {
    const pool = this.predictedPool();
    if (pool) this.showResources(pool, this.credits, { float: false });
  }

  private syncClock(serverNow: number): void {
    this.clockOffset = nearerOffset(this.clockSet ? this.clockOffset : null, serverNow - Date.now() / 1000);
    this.clockSet = true;
    this.kept.clockOffset = this.clockOffset;
  }

  private predictedPool(): Resources | null {
    if (!this.income || !this.ownSave) return null;
    return this.income.next(Date.now() / 1000 + this.clockOffset, this.incomeCap, overdriveEndOf(this.ownSave));
  }

  private showResources(
    resources: Resources,
    credits: number | undefined,
    options: { float?: boolean } = {},
  ): void {
    this.resources = resources;
    this.credits = credits;
    this.ui?.setResources(resources, credits, options);
  }

  /* ── Camera ─────────────────────────────────────────────────────────── */

  /**
   * Moves the whole world container rather than re-projecting every vertex, so
   * panning and zooming cost one transform, not a geometry rebuild.
   */
  private applyCamera(): void {
    const { zoom, position } = this.camera;
    this.renderer.root.scale.set(zoom);
    this.renderer.root.position.set(-position.x * zoom, -position.y * zoom);
  }

  /** The middle of everything on show (the tilted screen sees more at the top), in view pixels. */
  private viewCentre(): Point {
    const view = this.tiltedWorldRect() ?? this.camera.visibleWorldRect();
    return { x: (view.left + view.right) / 2, y: (view.top + view.bottom) / 2 };
  }

  /** The view's middle and one lap's size when the clusters were last projected. */
  private seen: { centre: Point; lap: { width: number; height: number } } = {
    centre: { x: 0, y: 0 },
    lap: { width: 1, height: 1 },
  };

  /** The last jump left nothing of the picture before it on the screen. */
  private jumpedFar = true;

  /** Brings the camera back to lap 0 when nobody can see it happen (`wrap.ts` lapHome). */
  private comeHome(): void {
    const shift = lapHome(this.viewCentre(), this.jumpedFar);
    this.jumpedFar = false;
    if (shift) this.camera.shiftWorld(shift.x, shift.y);
  }

  /**
   * The view cells covering the viewport, inclusive, with a small margin. Past the world's edge they
   * go on below 0 or over 799 (`wrap.ts`); the store and the renderer turn them into real cells.
   */
  private visibleRange(): CellRange {
    const view = this.tiltedWorldRect() ?? this.camera.visibleWorldRect();
    const topLeft = mapRoomGrid.pixelToCell(view.left, view.top);
    const bottomRight = mapRoomGrid.pixelToCell(view.right, view.bottom);

    // Two cells of margin across the stagger: flat-top's odd columns reach
    // half a cell further up and down than their neighbours, pointy-top's odd
    // rows half a cell further right. One cell the other way.
    const pointy = mapRoomGrid.shape === "pointy";
    const colMargin = pointy ? 2 : 1;
    const rowMargin = pointy ? 1 : 2;
    return {
      minCol: topLeft.col - colMargin,
      maxCol: bottomRight.col + colMargin,
      minRow: topLeft.row - rowMargin,
      maxRow: bottomRight.row + rowMargin,
    };
  }

  /** The tilted screen's four corners in cells, for the minimap's trapezoid; null when flat. */
  private tiltViewCells(): { col: number; row: number }[] | null {
    if (!this.tilt) return null;
    return tiltViewQuad(this.tilt, (flat) => this.camera.screenToWorld(flat)).map((world) =>
      worldToCellSpace(world),
    );
  }

  /** The world rectangle the tilted screen can see (more than the flat one at the top), or null when flat. */
  private tiltedWorldRect(): { left: number; top: number; right: number; bottom: number } | null {
    if (!this.tilt) return null;
    const flat = this.tilt.flatBounds();
    const topLeft = this.camera.screenToWorld({ x: flat.left, y: flat.top });
    const bottomRight = this.camera.screenToWorld({ x: flat.right, y: flat.bottom });
    return { left: topLeft.x, top: topLeft.y, right: bottomRight.x, bottom: bottomRight.y };
  }

  private zoomTo(zoom: number): void {
    this.camera.zoomAt(zoom, { x: this.viewportWidth / 2, y: this.viewportHeight / 2 });
  }

  /**
   * Where a cell is drawn: its spot on the grid, raised or sunk to its height (`ground.ts`), on the
   * lap nearest the view, so every jump and card goes the short way, across the world's edge too.
   */
  private cellPoint(cell: OffsetCell): { x: number; y: number } {
    const spot = nearestImage(mapRoomGrid.cellToPixel(cell.col, cell.row), this.viewCentre());
    return { x: spot.x, y: spot.y + this.renderer.liftAt(cell.col, cell.row) };
  }

  /** Double click: zoom in a step and put that cell in the middle. */
  private zoomToCell(cell: OffsetCell): void {
    this.camera.zoom = Math.min(this.camera.zoom * 2, this.camera.maxZoom);
    this.camera.centreOn(this.cellPoint(cell));
    this.selectCell(cell, "click");
  }

  /** `source`: what asked, when the card opens (the no-press log, `api/pointerSignal.ts` noteCellOpen). */
  private jumpTo(cell: OffsetCell, zoom?: number, select = true, source?: CellOpenSource): void {
    if (!inWorld(cell.col, cell.row)) return;
    const to = this.cellPoint(cell);
    const before = this.camera.visibleWorldRect();
    this.jumpedFar ||= to.x < before.left || to.x > before.right || to.y < before.top || to.y > before.bottom;
    if (zoom !== undefined) this.camera.zoom = zoom;
    this.camera.centreOn(to);
    this.camera.dirty = true;
    if (select) this.selectCell(cell, source);
  }

  /**
   * The filter panel's idle worker list and count (owner, 9 Dec 2026), from the cells the map has
   * loaded: the own outposts' zones load at the start, so every outpost's worker is known; the
   * count covers only the zones loaded so far. Counted again only when the map or the filter changed.
   */
  private refreshFilterInfo(): void {
    const ui = this.ui;
    if (!ui) return;
    const outposts = this.store.ownCells().filter(({ cell }) => cell.b === CellType.OUTPOST);
    const idle = outposts
      .filter(({ cell }) => cell.wi === 1)
      .map(({ col, row, cell }) => ({ cell: { col, row }, label: outpostShortTitle(String(cell.bid), { col, row }) }))
      .sort((a, b) => a.label.localeCompare(b.label));
    this.idleTour.setIdle(idle);
    this.takeUpKeptRun(false);
    const version = this.renderer.cellsVersion;
    const cached = this.filterCount;
    if (!cached || cached.version !== version || !sameFilter(cached.filter, this.filter)) {
      this.filterCount = {
        filter: this.filter,
        version,
        count: countMatches(this.store.loadedZoneRefs(), this.filter, Date.now() / 1000),
      };
    }
    ui.setFilterInfo(idle, outposts.length, this.filterCount!.count, this.idleTour.position);
  }

  /**
   * Takes up the run left on the last visit, once every own outpost's cell has loaded (so the run
   * knows which are idle), or at once when `now` (a press: it goes on from what is known).
   */
  private takeUpKeptRun(now: boolean): void {
    const kept = this.keptRun;
    if (!kept || !this.ownSave) return;
    if (!now && !outpostsOf(this.ownSave).every(({ cell }) => this.store.getCell(cell.col, cell.row))) return;
    this.keptRun = null;
    this.idleTour.restore(kept.run);
    this.tourStop = kept.stop;
  }

  /** A jump from the filter: close enough to see the outpost's worker, without opening its card. */
  private filterJump(cell: OffsetCell): void {
    this.jumpTo(cell, this.camera.zoom < DEFAULT_ZOOM ? DEFAULT_ZOOM : undefined, false);
    // On a phone (and an iPad upright) the panel covers the middle of the map, where the outpost
    // now is. The map's own Next idle button carries the run on from there.
    if (isPhoneLayout() || this.ui?.filterCoversMiddle(FILTER_JUMP_MARGIN)) this.ui?.closeFilter();
  }

  /**
   * "Next idle": the nearest idle outpost not yet shown this lap, from the middle of the map
   * (`idleTour.ts`). Right after a press the middle is the outpost it showed, even where the map is
   * tilted.
   */
  private nextIdle(): void {
    this.refreshFilterInfo();
    this.takeUpKeptRun(true);
    const centre = this.camera.screenToWorld({ x: this.viewportWidth / 2, y: this.viewportHeight / 2 });
    const stop = this.tourStop;
    // The camera may have come back a lap since (`comeHome`): the same place all the same.
    const then = stop && nearestImage(stop, centre);
    const stayed = stop !== null && then !== null && Math.hypot(centre.x - then.x, centre.y - then.y) < 2;
    const from = stayed ? stop.cell : realCell(mapRoomGrid.pixelToCell(centre.x, centre.y));
    const step = this.idleTour.next(from);
    if (step) this.showIdle(step.stop.cell);
  }

  /** Centres on an idle outpost from the filter, and remembers where that left the camera. */
  private showIdle(cell: OffsetCell): void {
    this.filterJump(cell);
    this.markIdle(cell);
    const after = this.camera.screenToWorld({ x: this.viewportWidth / 2, y: this.viewportHeight / 2 });
    this.tourStop = { cell, x: after.x, y: after.y };
    this.refreshFilterInfo();
  }

  /**
   * Rings the outpost Next idle went to, as a picked cell is ringed, so it stands out from the idle
   * ones round it (critique r2); its card stays shut. A press on the map or the next jump moves it.
   */
  private markIdle(cell: OffsetCell | null): void {
    if (this.selected) return;
    this.cluster?.setSelected(cell ? cellKey(cell.col, cell.row) : -1);
    this.renderer.setSelected(cell);
  }

  private goHome(): void {
    if (!this.home) {
      this.ui?.notices.show("own-yard", "Your home cell is not known yet.", {
        level: "info",
        timeoutMs: 4_000,
      });
      return;
    }
    this.jumpTo(this.home, undefined, true, "home");
  }

  /* ── Selection ──────────────────────────────────────────────────────── */

  private handleHover(cell: OffsetCell | null): void {
    this.renderer.setHovered(cell);
    this.hovered = cell;
    if (this.transfer?.active) {
      // Move mode: a yard's whole army instead of the map's hover card.
      this.ui?.hideHover();
      this.transfer.hoverCell(cell);
      return;
    }
    this.showHoverCard();
  }

  /**
   * Names the hovered cell beside it: the map writes no names (#176), so this
   * card is where a camp's tribe and a yard's owner are read.
   */
  private showHoverCard(): void {
    const ui = this.ui;
    const cell = this.hovered;
    if (!ui) return;
    if (this.transfer?.active) {
      ui.hideHover();
      return;
    }
    const content =
      cell && this.canHover && !this.camera.isInteracting
        ? hoverContentFor(this.store.getCell(cell.col, cell.row), reachTo(cell, this.rangeSources))
        : null;
    if (!cell || !content) {
      ui.hideHover();
      return;
    }
    const centre = this.worldToCanvas(this.cellPoint(cell));
    const half = (mapRoomGrid.cellWidth / 2) * this.camera.zoom * (this.tilt ? this.tilt.scaleAt(centre.y) : 1);
    ui.showHover(content, { left: centre.x - half, right: centre.x + half, middle: centre.y });
  }

  /** `source`: how the card was opened, kept for the no-press log (`api/pointerSignal.ts`); none for a card shown again. */
  private selectCell(cell: OffsetCell, source?: CellOpenSource): void {
    if (source) noteCellOpen(source);
    this.selected = cell;
    this.cluster?.setSelected(cellKey(cell.col, cell.row));
    this.renderer.setSelected(cell);
    this.updateBookmarkTarget();
    this.ui?.showCell(cell, this.store.getCell(cell.col, cell.row));
  }

  private clearSelection(): void {
    this.selected = null;
    this.cluster?.setSelected(-1);
    this.renderer.setSelected(null);
    this.ui?.closeCell();
    this.updateBookmarkTarget();
  }

  /** The selected cell, or else the one in the middle of the view. */
  private addBookmark(name: string, cell: OffsetCell | null = this.selected): void {
    if (!cell) {
      const view = this.camera.visibleWorldRect();
      cell = realCell(mapRoomGrid.pixelToCell((view.left + view.right) / 2, (view.top + view.bottom) / 2));
    }
    const refused = this.bookmarks.add(cell.col, cell.row, name);
    if (refused) {
      this.ui?.notices.show("bookmarks", refused, { level: "info", timeoutMs: 4_000 });
      return;
    }
    this.ui?.setBookmarks(this.bookmarks.all);
    this.updateBookmarkTarget();
  }

  private updateBookmarkTarget(): void {
    const cell = this.selected;
    const reason = !cell
      ? undefined
      : this.bookmarks.isFull
        ? "You already have the maximum of 8 bookmarks."
        : this.bookmarks.has(cell.col, cell.row)
          ? "This cell is already bookmarked."
          : undefined;
    this.ui?.setBookmarkTarget(cell, reason);
  }

  /* ── Attack ─────────────────────────────────────────────────────────── */

  /**
   * What the player could fling at `cell` right now, read off the own cells
   * in the loaded zones and the own-yard load.
   *
   * Only loaded zones are consulted. An own outpost whose zone has not arrived
   * yet is simply not counted, which errs toward refusing; the server runs the
   * same range rule over every owned cell and is the one that decides.
   */
  private rosterFor(cell: OffsetCell): AttackRoster {
    return rosterInRange(cell, this.store.ownCells(), this.ownSave);
  }

  /**
   * The flingers the player's range is drawn from (#177): every own cell in
   * the loaded zones, with the home cell stood in for from the own-yard load
   * until its zone arrives. Cheap, and the overlay rebuilds only when they
   * change, so it runs on the UI tick and picks up an outpost's zone arriving.
   */
  private updateRange(): void {
    const sources = rangeSources(
      this.store.ownCells(),
      this.home ? { cell: this.home, flinger: this.ownSave?.flinger } : null,
    );
    this.rangeSources = sources;
    this.renderer.setRange(this.rangeOn ? sources : null);
    this.ui?.setRangeSources(sources);
  }

  /** The cell panel's Attack gate, for the cell it is showing. */
  private attackRefusalFor(payload: MapCell | undefined): string | null {
    const cell = this.selected;
    if (!cell) return "No cell is selected.";
    return this.smartMoveGate(payload, attackRefusal(payload, this.rosterFor(cell), Date.now() / 1000));
  }

  /**
   * Smart moving (beta 9): a camp whose yards in range hold nothing may still
   * have its saved army moved in, so with the setting on and a saved plan for
   * the camp (the plan book, or the cell panel's Repeat answer) Attack stays open there and
   * asks first (`smartMoveFlow.ts`); with nothing to move, the refusal is said
   * on the tap instead. Without a plan, Attack is refused as before (owner:
   * "no plan, nothing new shows").
   */
  private smartMoveGate(payload: MapCell | undefined, refusal: string | null): string | null {
    const open =
      refusal === NOTHING_IN_RANGE &&
      payload &&
      "bid" in payload &&
      targetKind(payload) === "wild" &&
      (this.plannedCamps.has(payload.bid) || this.hasPlanFor(payload)) &&
      smartMovingOn();
    return open ? null : refusal;
  }

  private hasPlanFor(camp: MapCell): boolean {
    return "n" in camp && "l" in camp && this.book.planFor(camp.n, camp.l) !== null;
  }

  /**
   * The map's own answer for a camp's Repeat attack (`campVerdict.ts`), worked
   * out again only when something it reads has changed: the same object until
   * then, so the open window can ask every second.
   */
  private campVerdictFor(cell: OffsetCell, payload: MapCell | undefined): CampVerdict | null {
    if (!payload || !("b" in payload) || payload.b !== CellType.WILD_MONSTER) return null;
    const now = Date.now() / 1000 + this.clockOffset;
    const ownCells = this.store.ownCells();
    const settled = this.repeatSettled(cell);
    const from = [payload, ownCells, this.ownSave, this.serverPool, this.book.revision, settled];
    const held = this.verdictHeld;
    if (held && now < held.until && from.every((one, index) => one === held.from[index])) return held.verdict;
    const facts: CampFactsHeld = {
      cell,
      camp: payload,
      book: this.book,
      ownCells,
      ownSave: this.ownSave,
      pool: this.serverPool as CampFactsHeld["pool"],
      now,
      settled,
    };
    const verdict = campVerdict(facts);
    this.verdictHeld = { from, until: verdictUntil(facts), verdict };
    return verdict;
  }

  /**
   * False from a Repeat attack landing until the army and the pool it spent
   * have been read again: a tap in between asks the server first.
   */
  private repeatSettled(cell: OffsetCell): boolean {
    const landed = this.repeatLandedAt;
    if (landed === 0) return true;
    if (this.ownSaveAskedAt < landed) return false;
    const fresh = yardsInReach(this.store.ownCells(), cell).every(
      (own) => own.fetchedAt >= landed,
    );
    if (fresh) this.repeatLandedAt = 0;
    return fresh;
  }

  /** The plan book is in, or moved: the open window's Repeat attack and Attack gate are drawn again. */
  private async loadPlanBook(): Promise<void> {
    await this.book.load();
    const cell = this.context ? this.selected : null;
    if (cell) this.ui?.updateCell(this.store.getCell(cell.col, cell.row));
  }

  /**
   * The cell panel's Repeat answer for a camp (#221), noting whether a plan
   * is saved for it; a plan newly known opens the panel's Attack gate again.
   */
  private async repeatPlanFor(baseid: string): Promise<AutoAttackPlanResponse> {
    const answer = await getAutoAttackPlan(baseid);
    const had = this.plannedCamps.has(baseid);
    if (answer.plan) this.plannedCamps.add(baseid);
    else this.plannedCamps.delete(baseid);
    if (had !== this.plannedCamps.has(baseid)) {
      // After the panel has taken the answer: its Attack gate is drawn again.
      setTimeout(() => {
        const cell = this.selected;
        const payload = cell ? this.store.getCell(cell.col, cell.row) : undefined;
        if (payload && "bid" in payload && payload.bid === baseid) this.ui?.updateCell(payload);
      }, 0);
    }
    return answer;
  }

  /**
   * The attack the selected cell could receive right now, or the reason it
   * cannot.
   *
   * The gate is asked here rather than trusted from the button, because the
   * zone under the panel may have refreshed since it was drawn.
   */
  private attackFor(
    cell: OffsetCell,
    payload: MapCell | undefined,
  ): { attack: AttackTarget | null; refusal: string | null } {
    const roster = this.rosterFor(cell);
    const refusal = this.smartMoveGate(payload, attackRefusal(payload, roster, Date.now() / 1000));
    const kind = payload ? targetKind(payload) : null;
    if (refusal || !payload || !kind || !("bid" in payload)) {
      return { attack: null, refusal: refusal ?? "This cell cannot be attacked." };
    }
    return {
      attack: {
        baseid: payload.bid,
        kind,
        cell,
        name: targetName(payload),
        ...("uid" in payload && payload.uid > 0 ? { owner: payload.uid } : {}),
        ...this.allyOf(payload),
        // The camp's level, for Attack over's Repeat-plan line (patch 8.3).
        ...(kind === "wild" && "l" in payload && typeof payload.l === "number" ? { campLevel: payload.l } : {}),
        roster,
      },
      refusal: null,
    };
  }

  /**
   * The player's own alliance when the cell's owner is in it too (beta 7), for
   * the "attack anyway?" confirm; nothing for anyone else or the player's own.
   */
  private allyOf(payload: MapCell): { ally?: { name: string; image: number } } {
    const ally = mateAllianceOf(payload, this.renderer.myAllianceId, (id) => this.renderer.allianceNamed(id));
    return ally ? { ally } : {};
  }

  /** Hands the selected cell to the attack scene. */
  private startAttack(): void {
    const cell = this.selected;
    const context = this.context;
    if (!cell || !context) return;

    const { attack, refusal } = this.attackFor(cell, this.store.getCell(cell.col, cell.row));
    if (!attack) {
      this.ui?.notices.show("attack", refusal ?? "This cell cannot be attacked.", {
        level: "info",
        timeoutMs: 4_000,
      });
      return;
    }

    // One at a time, however often Attack is hit.
    if (this.attackWindowOpen) return;
    this.attackWindowOpen = true;
    void this.attackFlow(attack, context).finally(() => {
      this.attackWindowOpen = false;
    });
  }

  /**
   * Smart moving first (beta 9, owner 24 Nov 2026, `smartMoveFlow.ts`): on a
   * camp with a saved Repeat army that the yards in range lack, "Bring saved
   * army?" before anything else, whose Move & attack goes straight into the
   * battle. Then Flash's PopupAttackA: what the player can bring, then Attack
   * or Cancel (owner, 9 Nov 2026).
   */
  private async attackFlow(attack: AttackTarget, context: SceneContext): Promise<void> {
    const modal = context.overlay.modal;
    const smart = await smartMoveBeforeAttack({ modal, attack });
    if (this.context !== context || smart.kind === "closed") return;
    // The player picked another cell while the offer was on its way: this Attack is over.
    const still = this.selected;
    if (smart.kind === "window" && (!still || still.col !== attack.cell?.col || still.row !== attack.cell?.row)) return;
    if (smart.kind === "moved") {
      setAttackTarget(smart.target);
      context.goTo(SceneName.ATTACK);
      return;
    }
    // Nothing moved in and nothing in range to send (the gate let it through
    // for smart moving): said here, as the button would have.
    if (!hasAnythingToSend(attack.roster)) {
      this.ui?.notices.show("attack", NOTHING_IN_RANGE, { level: "info", timeoutMs: 4_000 });
      return;
    }
    // The shielded outposts in reach sit out when they can (desk card pvp-war1).
    const chosen = await attackWindowWithShields(modal, attack, { note: smart.note });
    if (!chosen || this.context !== context) return;
    await attackWithFriendWarning(chosen, modal, () => {
      setAttackTarget(chosen);
      context.goTo(SceneName.ATTACK);
    });
  }

  /**
   * Opens the yard screen on the selected cell.
   *
   * The player's own cell opens editable: the home cell as it always has (no
   * target, so the yard scene loads the main yard), an own outpost by its
   * `baseid` (#146; Flash's "Open", `PopupInfoMine.as:220-234`). Any other
   * cell with a yard becomes a read-only visit, carrying the attack it could
   * turn into so the yard's own Attack button needs nothing from the map
   * (`docs/design/attack-flow.md` §F1).
   */
  private viewYard(): void {
    const cell = this.selected;
    const context = this.context;
    if (!cell || !context) return;

    const payload = this.store.getCell(cell.col, cell.row);
    if (!payload || !("bid" in payload)) return;
    if ("mine" in payload && payload.mine === 1) {
      if (payload.b === CellType.OUTPOST) setOwnYardTarget(outpostTarget(payload.bid, cell));
      context.goTo(SceneName.YARD);
      return;
    }

    const kind = targetKind(payload);
    if (!kind) return;
    const { attack, refusal } = this.attackFor(cell, payload);
    const own = this.ownSave
      ? { resources: this.ownSave.resources ?? null, credits: this.ownSave.credits }
      : undefined;
    setViewTarget({
      baseid: payload.bid,
      kind,
      cell,
      name: targetName(payload),
      attack,
      refusal,
      own,
    });
    context.goTo(SceneName.YARD);
  }

  /* ── Take over ──────────────────────────────────────────────────────── */

  /**
   * The server has made the cell the player's outpost (issue #82). Its zone
   * is fetched again so the map draws it as theirs next time; the HUD takes
   * off the price at once (`PopupTakeover.as:140-159`) until the outpost's
   * own load brings the server's figures; and the new outpost opens with
   * Flash's "Veni, Vidi, Vici!", as Flash opened it (`BASE.as:2292-2319`;
   * outposts WP5).
   */
  private tookOver(
    cell: OffsetCell,
    candidate: TakeoverCandidate,
    quote: TakeoverQuoteResponse,
    payment: TakeoverPayment,
  ): void {
    this.store.invalidateCell(cell.col, cell.row);
    void this.store.pump();
    if (this.resources) {
      const next = takenOverResources(this.resources, this.credits, quote, payment);
      this.showResources(next.resources, next.credits);
    }
    const context = this.context;
    if (!context) return;
    setOwnYardTarget({
      ...outpostTarget(candidate.baseid, cell),
      takenOver: { kind: candidate.kind, name: candidate.name },
    });
    context.goTo(SceneName.YARD);
  }

  /* ── Auto-attack (#221) ─────────────────────────────────────────────── */

  /**
   * Repeat attack from the base window, over the map: straight to the working
   * bar and the result (owner, 1 Dec 2026: no "Attack now" sheet), or the sheet
   * when monsters must move first or the plan was refused. A landed attack
   * spent monsters and banked loot, so the zones and the player's own yard
   * are read again, and the camp's panel asks what a repeat would do now.
   */
  private openAutoAttack(cell: OffsetCell, baseid: string, answer: AutoAttackPlanResponse | null, confirm = false): void {
    const context = this.context;
    const modal = this.ui?.modalLayer();
    if (!context || !modal) return;
    void new AutoAttackFlow({
      baseid,
      cell,
      modal,
      // The army bar while the server fights it (owner, 15 Nov 2026).
      progressBar: true,
      onWatch: (run) => {
        setWatchRun(run);
        context.goTo(SceneName.WATCH);
      },
      onRefused: (reason) => {
        // Spent or saved on another device: the window had gone by what this map held.
        if (reason === "planChanged" || reason === "noPlan" || reason === "capReached") void this.book.reload();
        else if (reason === "missing" || reason === "shielded" || reason === "noRoom" || reason === "outOfRange") {
          this.kept.refreshOwn();
          void this.refreshOwnSave();
        }
      },
      onAttacked: (result) => {
        this.repeatLandedAt = Date.now();
        if (result.startedAt !== undefined && result.repeats) this.book.noteStart(result.startedAt, result.repeats.left);
        else void this.book.reload();
        this.store.invalidateCell(cell.col, cell.row);
        // Smart Repeat attack: the yards monsters moved between hold other armies now.
        for (const move of result.moved ?? []) {
          for (const baseid of [move.from, move.to]) {
            const yard = result.yards?.[baseid];
            if (yard) this.store.invalidateCell(yard.x, yard.y);
          }
        }
        // The yards in reach gave the army: their zones too, on screen or not, so the
        // next Attack window does not count monsters that are gone (26 Dec 2026).
        for (const own of yardsInReach(this.store.ownCells(), cell)) this.store.invalidateCell(own.col, own.row);
        this.store.refreshVisible();
        void this.refreshOwnSave();
        // The army and the pool are spent: what the session remembers of the server's answers for
        // the tribe and level goes, and the window works it out again as the new ones come in.
        repeatPlanMemory.forgetKind(result.tribe, result.level);
        this.ui?.refreshAutoAttack();
        this.ui?.refreshTakeover();
      },
      // Taken over from the result: off to the new outpost, as from the map's own Take over.
      onTaken: () => {
        this.store.invalidateCell(cell.col, cell.row);
        setOwnYardTarget({
          ...outpostTarget(baseid, cell),
          takenOver: { kind: "camp", name: answer?.plan?.tribe ?? "Wild monster" },
        });
        context.goTo(SceneName.YARD);
      },
    }).start(answer ?? undefined, { direct: !confirm });
  }

  /** Reads the player's own yard again: its pool and its army moved. */
  private async refreshOwnSave(): Promise<void> {
    try {
      const askedAt = Date.now();
      const base = await loadOwnYard({ screen: "map" });
      if (!this.context) return;
      this.kept.takeOwnYard(base, true);
      this.ownSave = base;
      this.serverPool = base.resources ?? null;
      this.ownSaveAskedAt = askedAt;
      this.book.noteStamp(base.repeatstamp);
      setCurrentAllianceBonuses(base.alliancedata);
      this.income = new IncomePrediction(base.buildingresources, base.resources, productionFactorOf(base.alliancedata));
      this.incomeCap = storageCapOf(base);
      this.syncClock(base.currenttime);
      // With the income since the server's answer on, as at the first load (report 129).
      this.showResources(this.predictedPool() ?? base.resources ?? {}, base.credits);
    } catch {
      // The HUD catches up on the next visit; nothing here depends on it.
    }
  }

  /* ── Moving between own yards (outposts WP7, #186) ──────────────────── */

  /**
   * Move mode (beta 9 #7, the owner's "B1 steel plates", 22 Nov 2026): from a
   * yard card's "Move monsters from here" / "Bring monsters here", every one of
   * the player's yards wears a plate and a tray docks at the bottom
   * (`ui/maproom/TransferMode.ts`). Replaces the old Move Monsters dialog.
   */
  private startMove(anchor: string, mode: "out" | "in"): void {
    const save = this.ownSave;
    if (!save || outpostsOf(save).length === 0) {
      this.ui?.notices.show("transfer", "You need an outpost to move monsters.", { level: "info", timeoutMs: 4_000 });
      return;
    }
    const context = this.context;
    if (!context) return;
    this.clearSelection();
    this.ui?.hideHover();
    // Plates need a hex wide enough to read: zoomed far out, come in to the usual zoom.
    const anchorCell = anchor === String(save.baseid) ? this.home : outpostsOf(save).find((o) => o.baseid === anchor)?.cell;
    if (anchorCell && this.camera.zoom < MOVE_MIN_ZOOM) this.jumpTo(anchorCell, MOVE_MIN_ZOOM, false);
    this.transfer ??= new TransferMode({
      layer: context.overlay.content,
      sizeOf: (id) => (this.ownSave ? housingSpace(id, academyLevel(this.ownSave.academy, id)) ?? 1 : 1),
      distance: (a, b) => cellDistance({ col: a.x, row: a.y }, { col: b.x, row: b.y }),
      nameOf: (yard) => (yard.main ? MAIN_YARD_TITLE : outpostName(yard.baseid) || `${yard.x}, ${yard.y}`),
      place: (yard) => this.placeOfYard(yard),
      load: async () => {
        const answer = await getOwnArmies();
        return answer.yards ?? [];
      },
      send: async (pairs) => {
        const answer = await transferBatch(pairs);
        return { yards: answer.yards ?? [] };
      },
      onMoved: (baseids) => {
        const cells = new Map<string, OffsetCell>();
        if (this.home && this.ownSave) cells.set(String(this.ownSave.baseid), this.home);
        if (this.ownSave) for (const outpost of outpostsOf(this.ownSave)) cells.set(outpost.baseid, outpost.cell);
        for (const id of baseids) {
          const cell = cells.get(id);
          if (cell) this.store.invalidateCell(cell.col, cell.row);
        }
        void this.store.pump();
      },
      mark: (marks) =>
        this.renderer.setMarks(marks ? marks.map((mark) => ({ cell: { col: mark.col, row: mark.row }, kind: mark.kind })) : null),
      onEnd: () => {
        this.renderer.setMarks(null);
        this.showHoverCard();
      },
    });
    void this.transfer.start(anchor, mode).then(() => {
      if (anchorCell && this.transfer?.active) this.centreForMove(anchorCell);
    });
  }

  /** Puts the yard a move started from in the middle of the map left between the top bar and the tray. */
  private centreForMove(cell: OffsetCell): void {
    const ui = this.ui;
    const trayTop = this.transfer?.trayTop();
    if (!ui || trayTop === null || trayTop === undefined) return;
    const now = this.worldToCanvas(this.cellPoint(cell));
    const dx = this.viewportWidth / 2 - now.x;
    const dy = (ui.hudBottom() + trayTop) / 2 - now.y;
    if (Math.abs(dx) < 4 && Math.abs(dy) < 4) return;
    this.camera.settle();
    if (this.tilt) {
      const from = this.tilt.toFlat(now);
      const to = this.tilt.toFlat({ x: now.x + dx, y: now.y + dy });
      this.camera.panByScreen(to.x - from.x, to.y - from.y);
      return;
    }
    this.camera.panByScreen(dx, dy);
  }

  /** Where a yard is drawn on screen now and how wide its hex is, or null when out of sight. */
  private placeOfYard(yard: ArmyYard): { x: number; y: number; hexWidth: number } | null {
    const cell = { col: yard.x, row: yard.y };
    const point = this.worldToCanvas(this.cellPoint(cell));
    const scale = this.camera.zoom * (this.tilt ? this.tilt.scaleAt(point.y) : 1);
    const hexWidth = mapRoomGrid.cellWidth * scale;
    const margin = hexWidth;
    if (point.x < -margin || point.y < -margin || point.x > this.viewportWidth + margin || point.y > this.viewportHeight + margin)
      return null;
    return { x: point.x, y: point.y, hexWidth };
  }

  /** What the player holds to pay their side of an invitation to move with. */
  private invitePurse(): { held: Resources | null; storage: number } {
    return { held: this.resources, storage: this.storage() };
  }

  /** The most of each resource the player can store; 0 before their yard has loaded. */
  private storage(): number {
    return this.ownSave ? storageCapOf(this.ownSave) : 0;
  }

  /**
   * "Move main yard here" on an own outpost. On success the map reloads the
   * player's own yard, which moves home and drops the outpost from the list,
   * and jumps there.
   */
  private openRelocate(cell: OffsetCell, payload: { bid: string } & MapCell): void {
    const oldHome = this.home;
    this.ui?.openDialog(
      new RelocateDialog({
        lost: housedOf(payload),
        cell,
        held: () => this.resources,
        shiny: () => this.credits ?? null,
        storage: () => this.storage(),
        freeUntil: this.ownSave?.freemoveuntil ?? null,
        now: () => Date.now() / 1000 + this.clockOffset,
        move: (payment, price) => moveMainYard(payload.bid, payment, price),
        onMoved: () => {
          if (oldHome) this.store.invalidateCell(oldHome.col, oldHome.row);
          this.store.invalidateCell(cell.col, cell.row);
          void this.store.pump();
          // The map recentres on the new home: no notice (owner, 13 Nov 2026).
          void this.loadOwnCell();
        },
      }),
    );
  }

  /** A chat's or a conversation's Visit yard: the player's main yard, to look at. */
  private async visitPlayer(userId: number): Promise<void> {
    const yard = await chatApi.yardOf(userId);
    if (!yard) throw new Error("No yard");
    const save = this.ownSave;
    setViewTarget({
      baseid: yard.baseid,
      kind: "main",
      name: yard.name,
      attack: null,
      refusal: null,
      own: save ? { resources: save.resources ?? null, credits: save.credits } : undefined,
    });
    this.context?.goTo(SceneName.YARD);
  }

  /**
   * Withdraws the invitation waiting on one of the player's outposts (#205),
   * from its cell panel: `sendmessage` "migraterevoke" into its thread, which
   * the cell names (`pi`), with Flash's "Never mind.".
   */
  private async withdrawInvite(cell: OffsetCell, threadid: number): Promise<void> {
    const result = await mailApi.send({
      threadid,
      targetid: 0,
      subject: INVITE_SUBJECT,
      message: INVITE_WITHDRAW_TEXT,
      type: "migraterevoke",
    });
    this.store.invalidateCell(cell.col, cell.row);
    void this.store.pump();
    // Withdrawn, the invite leaves the cell panel: only a failure is said (owner, 13 Nov 2026).
    if (!result.ok) {
      this.ui?.notices.show("invite", `The invitation was not withdrawn: ${result.reason}`, {
        level: "warning",
        timeoutMs: 5_000,
      });
    }
  }

  /**
   * An invitation accepted in the mailbox (#205): the main yard stands on the
   * inviter's old outpost now, as after "Move main yard here".
   */
  private movedByInvite(coords: readonly [number, number] | null): void {
    const oldHome = this.home;
    if (oldHome) this.store.invalidateCell(oldHome.col, oldHome.row);
    if (coords) this.store.invalidateCell(coords[0], coords[1]);
    this.store.refreshVisible();
    void this.store.pump();
    void this.loadOwnCell();
  }

  /* ── Refresh and status ─────────────────────────────────────────────── */

  private refreshNow(): void {
    this.store.resume();
    this.store.refreshVisible();
    void this.store.pump();
    void this.sight.refresh();
    // The map redraws: no "Refetching" notice (owner, 13 Nov 2026).
    this.ui?.refreshTakeover();
  }

  /**
   * Regaining focus refetches everything visible.
   *
   * A backgrounded tab is throttled to roughly one frame a second, so the stale
   * clock keeps running but what the player comes back to is whatever was last
   * drawn. Refetching on focus makes "look away, look back" mean "current".
   */
  private readonly handleFocus = (): void => {
    if (document.visibilityState === "hidden") return;
    this.store.resume();
    // Live (beta 9): a version check asks only what changed; down, everything visible as before.
    if (this.live?.up) this.live.check();
    else {
      this.live?.check();
      this.store.refreshVisible();
    }
    void this.store.pump();
  };

  private readonly handleOffline = (): void => {
    this.ui?.notices.show("network", "You are offline. The map will stop updating.", {
      level: "warning",
    });
  };

  private readonly handleOnline = (): void => {
    this.ui?.notices.clear("network");
    this.live?.check();
    this.store.resume();
    void this.store.pump();
  };

  private refreshUi(): void {
    const ui = this.ui;
    if (!ui) return;

    this.updateRange();
    // The map's own Next idle button shows while "Only idle workers" is on or a run is going (one
    // kept from the last visit too), so its count stays fresh as well.
    if (ui.filterOpen || this.filter.idleOnly || this.keptRun || this.idleTour.position > 0) this.refreshFilterInfo();
    ui.tickCell(Date.now() / 1000);
    const shown = ui.shownCell;
    if (shown) ui.updateCell(this.store.getCell(shown.col, shown.row));

    ui.setSight(this.sight.sources);
    ui.setAttackers(this.revealedAttackers());
    // The counts are a developer's, behind their opt-in switch (beta 6).
    if (devStats()) {
      ui.setStatus(
        `${this.store.loadedZones} zones · ${this.store.pendingRequests} queued · ` +
          `${this.frameCostMs.toFixed(1)} ms/frame · ` +
          `${this.renderer.lastBuildMs.toFixed(2)} ms/chunk`,
      );
    }
  }

  /**
   * The minimap's "revealed attacker" dots (#331): `sight.revealed` holds the
   * player's own bases too (so they stay lit at any flinger reach), which
   * already have their own home/outpost dot — subtracted here rather than on
   * the server, which has no reason to tell the two apart.
   */
  private revealedAttackers(): OffsetCell[] {
    const own = new Set<string>();
    if (this.home) own.add(`${this.home.col},${this.home.row}`);
    if (this.ownSave) {
      for (const outpost of outpostsOf(this.ownSave)) own.add(`${outpost.cell.col},${outpost.cell.row}`);
    }
    return this.sight.revealed
      .filter((cell) => !own.has(`${cell.x},${cell.y}`))
      .map((cell) => ({ col: cell.x, row: cell.y }));
  }

  private reportError(error: ZoneError): void {
    if (error.kind === "auth") return; // The scene switch is the message.
    this.ui?.notices.show(
      `zone-${error.kind}`,
      error.message,
      error.kind === "network"
        ? { level: "warning", actionLabel: "Retry", onAction: () => this.refreshNow() }
        : { level: "warning", timeoutMs: 8_000 },
    );
  }
}

/** Whether "My range" was on when the player last left the map. Off at first. */
const readRangeOn = (): boolean => {
  try {
    return globalThis.localStorage?.getItem(RANGE_ON_KEY) === "1";
  } catch {
    return false;
  }
};

const writeRangeOn = (on: boolean): void => {
  try {
    globalThis.localStorage?.setItem(RANGE_ON_KEY, on ? "1" : "0");
  } catch {
    // Private windows and full storage: the choice lasts this visit only.
  }
};

