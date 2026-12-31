import { Container, Graphics, Rectangle, Sprite, Texture, type Renderer } from "pixi.js";
import { YardBuildings } from "./YardBuildings";
import { NO_WORK, readWork, type WorkSource } from "./buildingWork";
import { flightEnds, flightTotals, planFlights, TOWN_HALL_TYPE, type BankSource, type Flight } from "./collectFx";
import { CollectFxLayer, type LandListener } from "./CollectFxLayer";
import type { HarvestKey } from "./harvest";
import { YardGround } from "./YardGround";
import { LOAD_TRIES, loadWithRetries } from "./retryLoad";
import { CHOSEN_FILL, YardHatchMarks, type HatcheryMarks } from "./YardHatchMarks";
import { YardHelpMarks, type HelpMarkExit, type HelpMarksBox } from "./YardHelpMarks";
import type { HelpMark } from "@/game/friends/helpModel";
import { BAR_HEIGHT, jobBarScale, YardJobBars } from "./YardJobBars";
import { MAX_JUICE_WALKERS, YardLifeLayer } from "./YardLifeLayer";
import { holdBack, juicerDoor, type LifeHold, type YardLife, type YardPoint } from "./yardLifeModel";
import { YardGibletsLayer } from "./YardGibletsLayer";
import { blendOf, isInfernoMonster, JUICER_SPOUT, JuicerBlend, planGiblets } from "./juicerShow";
import type { JuicedNews } from "@/game/monsters/juiceNews";
import type { FedNews } from "@/game/monsters/feedNews";
import { FEED_BURST_HEIGHT, feedGiblets, MAX_FEED_WALKERS } from "./feedShow";
import { flyerAltitude } from "@/game/attack/monsterSprites";
import { playEffect } from "@/game/sound/sound";
import { routeBetween } from "@/game/guide/MonsterWalkIn";
import { yardArtAtlas, type YardArtAtlas } from "./yardAtlas";
import { MonsterSheetTextures, prefersReducedMotion } from "@/game/attack/AttackBattleLayer";
import { loadYardSheet } from "@/game/attack/sheetQueue";
import { yardArtGate } from "./yardArtGate";
import { currentSeason, onSeasonChange, type Season } from "@/game/season";
import {
  SWEEP_FADE_SECONDS,
  SWEEP_HOLD_SECONDS,
  SWEEP_SECONDS,
  SWEEP_WAIT_SECONDS,
  THAW_HOLD_SECONDS,
  THAW_SECONDS,
  beyondFront,
  easeInOutCubic,
  easeInOutSine,
  easeOutQuad,
  frostSnowOn,
  onFrostSnowChange,
} from "@/game/raid/frostSnow";
import { onGroundChange } from "./groundChoice";
import { classicLook } from "@/game/classicLook";
import { thanksgivingSkin } from "./thanksgivingSkin";
import { YardTurkeys } from "./YardTurkeys";
import { thanksgivingDressUp, YardDressUp } from "./YardDressUp";
import { winterDressUp } from "./winterSkin";
import {
  FROST_STORM_DIM,
  FROST_STORM_EDGE,
  FROST_STORM_EDGE_LIVING,
  FROST_STORM_FLAKES,
  FROST_STORM_HAZE,
  FROST_STORM_SHEETS,
  StormAtmosphere,
  MAX_FROST_STORM_FLAKES,
  MAX_SNOW_FLAKES,
  MAX_STORM_FLAKES,
  SNOW_FLAKES,
  STORM_FLAKES,
  YardSnowfall,
  flakeCount,
} from "./YardSnowfall";
import { PresentGlows } from "./presentGlow";
import { onQualityChange } from "@/game/quality";
import { onSmoothMarks } from "@/game/smooth/smoothMarks";
import { yardLookQuality } from "@/game/smooth/yardLook";
import { YardAmbient } from "./ambient/YardAmbient";
import { activeTake, onActiveTake } from "./ambient/activeTake";
import type { YardLookTake } from "./ambient/lookTake";
import { onWeatherChoice, shownWeatherChoice } from "./ambient/weather";
import { grassyGround, mixColour } from "./ambient/ambientRules";
import { devAmbientOff } from "./ambient/devOverrides";
import { livingYardOn } from "./ambient/ship";
import { ambientSound } from "@/game/sound/ambientSound";
import { reduceEffects } from "@/game/attack/juice";
import { currentGround } from "./groundChoice";
import { UpgradePreview } from "./UpgradePreview";
import { upgradeLook } from "./upgradeLook";
import { BlueprintLayer, type ReferenceBlueprint } from "./planner/BlueprintLayer";
import { blueprintToYard, blueprintToWorld, rectCorners, tileRect } from "./planner/blueprint";
import { PlannerOverlay, type PlannerVisuals } from "./planner/PlannerOverlay";
import { diamondCorners, type Corners, type Diamond } from "./planner/marquee";
import { footprintCorners, fromIso, toIso, yardFitRect, yardToWorld, type Point, type Rect } from "./YardGrid";
import { loadMushroomArt, mushroomAnchor, mushroomArtIndex, mushroomPictureFor } from "./mushroomArt";
import { mushroomAt, mushroomKey, mushroomZIndex } from "./mushroomPick";
import { MUSHROOM_POP_SECONDS, mushroomPopScale, newMushroomKeys } from "./mushroomPop";
import { isFrostYard, type Yard, type YardBuilding, type YardMushroom } from "./yardModel";
import { isDecoration } from "./planner/placement";
import { rangeRadii } from "./planner/RangeLayer";
import {
  SNAPSHOT_BACKGROUND,
  SNAPSHOT_SIZE,
  snapshotFrame,
  snapshotHiddenIds,
  unionRect,
  type SnapshotSize,
} from "./yardSnapshot";
import {
  hoverRange,
  RANGE_COLOUR,
  RANGE_EDGE_ALPHA,
  RANGE_FILL_ALPHA,
  rangeHoverFrame,
} from "./towerRangeHover";
import { artUrl } from "../../artUrl";
import { PRESENT_SCALE, presentArtUrl, presentPicture } from "./presentArt";
import { freeWorkers } from "./workers";

/**
 * The yard's scene graph: ground, mushrooms, buildings and the selection
 * chrome, stacked in that order — plus the blueprint, a flat top-down drawing
 * of the same yard that the planner can switch to.
 *
 * This is composition and layer order only. The buildings — far and away the
 * expensive part — are `YardBuildings`, the tiled ground is `YardGround`, the
 * blueprint is `BlueprintLayer`, and the glyphs everything else is drawn from
 * are `yardAtlas`. What is left here is which container sits above which, the
 * hover and selection outlines, and the one question the two views answer
 * differently: where on screen is building `id` right now.
 *
 * Both views live in the same world-pixel space and under the same camera, so
 * switching is showing one set of containers and hiding the other. The world
 * has a different size in each, which the scene reads from `worldSize` when it
 * re-bounds the camera.
 */

/** Which drawing of the yard is showing. */
export const YardView = {
  /** The isometric yard with its real art. */
  ISO: "iso",
  /** The planner's flat view: footprints as coloured tiles. */
  BLUEPRINT: "blueprint",
} as const;
export type YardView = (typeof YardView)[keyof typeof YardView];

/** What {@link YardRenderer.throwBank} threw. */
export interface BankThrown {
  readonly totals: Partial<Record<HarvestKey, number>>;
  /** When each resource's last ball lands, seconds from the throw. */
  readonly ends: Partial<Record<HarvestKey, number>>;
  readonly balls: number;
  /** For `cancelBank`; 0 when nothing was thrown. */
  readonly group: number;
}

export class YardRenderer {
  readonly root = new Container();

  private readonly ground = new YardGround();
  private readonly buildings = new YardBuildings();
  /** Thanksgiving: turkeys roam in place of the mushrooms (`YardTurkeys.ts`). */
  private readonly turkeys = new YardTurkeys(this.buildings);
  /** Thanksgiving and Christmas: the props round the plot (`YardDressUp.ts`). */
  private readonly dressUp = new YardDressUp(this.buildings);
  /** Christmas: the falling snow (`YardSnowfall.ts`), sized for the screen and the Quality. */
  private readonly snowfall = new YardSnowfall();
  /** Frostmaw's storm's air: dim light, dark edges, gusts of haze (`YardSnowfall.ts`). */
  private readonly stormAir = new StormAtmosphere();
  /** Christmas: the gold glow on the ground under each hunt present (`presentGlow.ts`). */
  private readonly presentGlows = new PresentGlows();
  /** The screen size the snow was counted for. */
  private snowScreen = "";
  /** A new Quality pick counts the snow again (Low stops it, Medium halves it) without waiting for a resize. */
  private readonly unwatchSnowQuality = onQualityChange(() => {
    this.snowScreen = "";
    this.ambient.refresh();
  });
  /**
   * The living yard (owner, 5 Dec 2026, `ambient/`): day and night, weather,
   * grass, critters, puddles and weather sounds. Only on while a scene says
   * so ({@link setAmbient}: the player's own Modern main yard).
   */
  private readonly ambient = new YardAmbient(activeTake(), {
    choice: shownWeatherChoice,
    quality: () => yardLookQuality(),
    reducedMotion: prefersReducedMotion,
    reduceEffects: () => reduceEffects(),
    groundIsSnow: () => (currentGround() === "snow" && this.yard?.swamp !== true) || (this.yard !== null && isFrostYard(this.yard)),
    groundIsGrassy: () => grassyGround(currentGround()) && this.yard?.swamp !== true && !(this.yard !== null && isFrostYard(this.yard)),
    sound: (take, scene) => ambientSound().set(take.sounds, scene),
    silence: () => ambientSound().silence(),
  });
  /** Whether a scene asked for the living yard ({@link setAmbient}). */
  private ambientWanted = false;
  /** A new Weather pick (Settings) shows at once ({@link showPick}), or once Frostmaw's storm ends. */
  private readonly unwatchWeather = onWeatherChoice(() => this.showPick());
  /**
   * The smoothness guard stepped the yard down (patch 11.6, `game/smooth/`): its Clear or its Low
   * shows at once, as a Settings pick does, so the relief is not a minute's ease away.
   */
  private readonly unwatchSmooth = onSmoothMarks(() => {
    this.snowScreen = "";
    this.showPick();
  });
  /**
   * A new Look pick (Settings, or the dev chip) swaps the look take live
   * (`ambient/yardChoice.ts`), or once Frostmaw's storm ends ({@link heldTake}).
   */
  private readonly unwatchTake = onActiveTake((take) => {
    if (this.stormOn) {
      this.heldTake = take;
      this.pickHeld = true;
      return;
    }
    this.ambient.setTake(take);
    this.showPick();
  });
  /** A Look pick made during Frostmaw's storm, shown when the storm ends ({@link releasePick}). */
  private heldTake: YardLookTake | null = null;
  /** A Weather or Look pick was made during Frostmaw's storm: it shows at once when the storm ends. */
  private pickHeld = false;
  /** The ghost of a building's next look while its window offers the upgrade (beta 8); see `setUpgradePreview`. */
  private readonly upgradePreview = new UpgradePreview();
  /** Holds the ghost, so the blueprint view can hide it while the ghost keeps its own visibility. */
  private readonly upgradePreviewLayer = new Container();
  /** Each mushroom's sprite by `mushroomKey`, rebuilt with every `show`. */
  private readonly mushroomSprites = new Map<string, Sprite>();
  /** Mushrooms shaking for a pick, by `mushroomKey` (`BMUSHROOM.as:76-81`). */
  private readonly shaking = new Set<string>();
  /**
   * Mushrooms popping up (#263), by `mushroomKey`: seconds since the pop
   * began. Kept across `show`, so a redraw mid-pop carries on rather than
   * snapping the mushroom to full size.
   */
  private readonly popping = new Map<string, number>();
  private readonly blueprint = new BlueprintLayer(this.buildings.art);
  private readonly chrome = new Graphics();
  /**
   * The range oval of the defence the mouse rests on (`towerRangeHover.ts`):
   * on the ground under the buildings, as Flash drew it on
   * `MAP._BUILDINGFOOTPRINTS`. One ellipse, redrawn only when the tower
   * changes; the grow-in is a scale and alpha write per frame.
   */
  private readonly rangeOval = new Graphics();
  private rangeTarget: YardBuilding | null = null;
  private rangeElapsed = 0;
  private readonly planner = new PlannerOverlay();
  /** Progress bars over running builds and upgrades, own yard only (#139). */
  private readonly jobBars = new YardJobBars((id) => this.jobBarAnchor(id));
  /** The hatchery numbers while the Hatch tab is open (#268), above a job bar where there is one. */
  private readonly hatchMarks = new YardHatchMarks((id) => this.hatchMarkAnchor(id));
  /** The wrenches over a friend's yard on a visit (#374); see `YardHelpMarks`. */
  private readonly helpMarks = new YardHelpMarks(
    (id) => this.hatchMarkAnchor(id),
    (id) => (this.currentView === YardView.ISO ? this.cornersOf(id) : null),
    { reducedMotion: prefersReducedMotion() },
  );
  /** See `setHelpMarksTop`. */
  private helpMarksTop: number | null = null;
  /** Opens {@link sheetsAllowed}; see there. */
  private allowSheets: () => void = () => {};
  /**
   * Settles once the first yard shown has every picture in or known missing,
   * its shadows and strips as well as its tops (beta 9), or once no building
   * picture has arrived for {@link SHEET_STALL_MS}, or after
   * {@link SHEET_HOLD_MAX_MS} at most. The creatures' sheets wait for it, and
   * the page's music for the first one (`yardArtGate.ts`): a painted monster
   * sheet is up to 10 MB, and fetched alongside the building pictures they
   * held those back for half a minute on Slow 4G (beta 9 measurements; the
   * old fixed 4 s wait opened long before the pictures were in). Once open it
   * stays open. Past it they load two at a time (`yardSheetQueue`, patch 7.11).
   */
  private readonly sheetsAllowed = new Promise<void>((resolve) => {
    this.allowSheets = resolve;
  });
  private sheetsOpen = false;
  private sheetHold: ReturnType<typeof setTimeout> | null = null;
  private sheetStall: ReturnType<typeof setTimeout> | null = null;
  private unwatchSheetArt: (() => void) | null = null;
  /** What lives on the yard (#158, #159): scenery, never in the battle. */
  private readonly life = new YardLifeLayer({
    reducedMotion: prefersReducedMotion(),
    textures: new MonsterSheetTextures((url) => loadYardSheet(url, this.sheetsAllowed)),
  });
  /** The planner is open: the creatures step out of the way until it closes. */
  private lifeHidden = false;
  /** The life last set, before {@link lifeHolds} cut it. */
  private lifeShown: YardLife | null = null;
  /** New monsters still walking home, kept out of their pens until they arrive (#228). */
  private readonly lifeHolds = new Set<LifeHold>();
  /** The resource balls a bank throws at the Town Hall (#208), over every building. */
  private readonly collect = new CollectFxLayer();
  /** The Monster Juicer's spurt (`juicerShow.ts`), over every building. */
  private readonly giblets = new YardGibletsLayer(Math.random, () => playEffect("splat5"));
  /** Each Juicer at work, by building id, and what its arrivals carry. */
  private readonly blends = new Map<number, JuicerBlend>();
  private readonly juiceNews = new Map<number, JuicedNews>();
  /** One of each monster's hatch cost, from the feeds heard: how much blood it bursts into. */
  private readonly feedCosts = new Map<string, number>();
  /** Blend of monsters juiced but not walked there, added with the next arrival. */
  private readonly unwalked = new Map<number, number>();
  /** Juicers whose last arrival was an Inferno monster: their balls are magma (`_lastType` 8). */
  private readonly magmaLast = new Set<number>();

  /**
   * Where the planner hangs its world-space decals: the tower range discs and
   * the centre mark.
   *
   * Two containers because "under the buildings" is a different place in each
   * view. In the isometric yard it is above the ground and below the sprites,
   * so a disc reads as paint on the grass. The blueprint draws its own ground,
   * its grid and its tiles inside one container, so its decal slot lives in
   * there, between the grid and the tiles, and shows and hides with it.
   *
   * Public because the planner owns what goes in them and the renderer has no
   * opinion about it; empty and invisible until something is put in.
   */
  readonly isoDecals = new Container();
  readonly flatDecals: Container = this.blueprint.decals;

  private atlas: YardArtAtlas | null = null;
  /** The game's renderer, from `attach`: the yard picture is drawn with it. */
  private pixi: Renderer | null = null;
  /** The world rectangle the last frame drew, for putting the culling back after a picture. */
  private lastVisible: Rect | null = null;
  /** The season the yard is dressed for (`game/season.ts`); see `setSeason`. */
  private season: Season = "normal";
  /** The Halloween pumpkin that stands in for a mushroom, once it has loaded. */
  private pumpkin: Texture | null = null;
  /** Whether the pumpkin is being asked for, so a second Halloween does not ask twice. */
  private pumpkinLoading = false;
  /** The Christmas present that stands in for a mushroom (`presentArt.ts`), once it has loaded. */
  private present: Texture | null = null;
  /** Whether the present is being asked for. */
  private presentLoading = false;
  /**
   * The painted mushrooms of this page's look, one per art variant
   * (`mushroomArt.ts`), once they have loaded; a missing one is null and its
   * mushrooms keep the drawn glyph.
   */
  private mushroomArt: readonly (Texture | null)[] | null = null;
  /** Whether `destroy` has run: a pumpkin still being retried then gives up. */
  private destroyed = false;
  private unwatchSeason: (() => void) | null = null;
  /** A frost raid's snowfield (beta 10, `game/raid/frostSnow.ts`): the yard snowed over. */
  private frostOn = false;
  /**
   * Frostmaw's storm (the Christmas chain's steps 1 and 2, owner 8 Dec 2026,
   * `game/raid/frostChain.ts`): the snowfield, and a heavy wind-driven
   * snowfall over it, whatever the player's weather and in every build (the
   * living yard need not be on).
   */
  private stormOn = false;
  private unwatchFrost: (() => void) | null = null;
  /** The snow sweeping in, or thawing away, while it does. */
  private frostFx: FrostSweep | null = null;
  /**
   * A Snowstorm's snow on the ground (living yard, owner 5 Dec 2026): the
   * Christmas snow ground laid over the yard's own and faded in as the storm
   * whitens it (`YardAmbient.snowCover`). Made the first time a storm whitens
   * the ground, so no snow tiles are fetched before.
   */
  private stormGround: YardGround | null = null;
  private stormGroundLaid: Parameters<YardGround["layout"]> | null = null;
  /** The snow-coloured wash that carries the ground into and out of a storm's snow ({@link coverGround}). */
  private stormWash: Sprite | null = null;
  /** How the ground was last laid, for the sweep's veil to be laid the same. */
  private groundLaid: Parameters<YardGround["layout"]> | null = null;
  /** Follows the ground the player picks in Settings (`groundChoice.ts`). */
  private unwatchGround: (() => void) | null = null;
  private yard: Yard | null = null;
  /** Which buildings are working and the clock to read it on (#255); see `setWork`. */
  private work: WorkSource | null = null;
  private readonly byId = new Map<number, YardBuilding>();
  /**
   * Buildings the planner has taken off the yard and into its drawer.
   *
   * Held here as well as on the two views because everything that asks *where*
   * a building is has to answer "nowhere" for these: the minimap paints every
   * id it knows, and a stored building left answering would go on being
   * painted at the spot it was lifted from.
   */
  private readonly stored = new Set<number>();
  /**
   * Buildings hidden from a viewer who must not know they are there: an
   * enemy's traps until they fire (issue #66). Kept apart from `stored` so the
   * planner's drawer never gains or loses an entry it did not put there.
   */
  private readonly concealed = new Set<number>();

  private hovered: YardBuilding | null = null;
  private selected: YardBuilding | null = null;
  private chromeDirty = true;
  private plannerVisuals: PlannerVisuals | null = null;
  private currentView: YardView = YardView.ISO;
  private zoomLevel = 1;
  private zoomWatcher: ((zoom: number) => void) | null = null;

  constructor() {
    this.buildings.onAllArtReady(() => this.openSheets());
    this.life.onJuiceArrive = (monster, juicer) => this.juiceArrived(monster, juicer);
    this.life.onFeedArrive = (monster, at, altitude) => this.feedBurst(monster, at, altitude);
    this.isoDecals.eventMode = "none";
    this.upgradePreviewLayer.eventMode = "none";
    this.upgradePreviewLayer.addChild(this.upgradePreview.root);
    this.rangeOval.eventMode = "none";
    this.rangeOval.visible = false;
    this.root.addChild(
      this.ground.root,
      this.isoDecals,
      this.giblets.ground,
      this.rangeOval,
      this.helpMarks.ground,
      this.ambient.ground,
      this.buildings.shadows,
      this.buildings.runes,
      this.presentGlows.root,
      this.buildings.tops,
      this.giblets.root,
      this.ambient.air,
      // Over the living yard's grade, as the rain is, so a Snowstorm's flakes
      // stay white over the dimmed snow (tinted for the night in `fallSnow`).
      // Off the living yard the grade is hidden, so the Christmas snow is as before.
      this.ambient.grade,
      this.stormAir.root,
      this.snowfall.root,
      this.ambient.rain,
      this.ambient.glow,
      this.collect.root,
      this.blueprint.root,
      this.chrome,
      this.upgradePreviewLayer,
      this.planner.root,
      this.buildings.markers,
      this.jobBars.root,
      this.jobBars.helperRoot,
      this.hatchMarks.root,
      this.helpMarks.root,
      this.buildings.labels,
    );
  }

  /** Bakes the vector glyphs. Call once, before the first `show`. */
  attach(renderer: Renderer): void {
    this.atlas ??= yardArtAtlas(renderer);
    this.pixi = renderer;
    this.buildings.useRenderer(renderer);
    this.life.useRenderer(renderer);
    if (!this.mushroomArt) this.loadMushroomArt();
    // The yard follows the season from here on (`game/season.ts`).
    if (!this.unwatchSeason) {
      this.setSeason(currentSeason());
      this.unwatchSeason = onSeasonChange((season) => this.setSeason(season));
    }
    // A frost raid's snowfield, as the fight left it (beta 10): the yard after
    // the fight opens snowed over; the aftermath thaws it.
    if (!this.unwatchFrost) {
      if (frostSnowOn()) this.setFrostSnow(true, "now");
      this.unwatchFrost = onFrostSnowChange((on) => this.setFrostSnow(on || this.stormOn, on ? "now" : "thaw"));
    }
    // And the ground the player picks, at once (owner, 12 Nov 2026).
    this.unwatchGround ??= onGroundChange((ground) => {
      this.ground.setGround(ground);
      this.refreshSnowContact();
      this.ambient.refresh();
    });
  }

  /**
   * Dresses the yard for `season`: the ground's tiles, and pumpkins in place
   * of the mushrooms at Halloween. The mushrooms keep the glyph until the
   * pumpkin picture arrives, and keep it for good if it never does. The
   * picture gets the yard's five tries (`retryLoad.ts`), so one broken answer
   * on a first load does not leave mushrooms all Halloween.
   */
  setSeason(season: Season): void {
    if (season === this.season) return;
    this.season = season;
    this.ground.setSeason(season);
    this.ambient.setSeason(season);
    if (season === "halloween" && !this.pumpkin && !this.pumpkinLoading) {
      this.pumpkinLoading = true;
      void loadWithRetries(PUMPKIN_ART, () => this.destroyed)
        .then(
          (texture) => {
            if (this.destroyed) return;
            this.pumpkin = texture;
            this.redrawMushrooms();
          },
          (caught: unknown) =>
            console.warn(`The Halloween pumpkin did not load in ${LOAD_TRIES} tries; mushrooms stay.`, caught),
        )
        .finally(() => {
          this.pumpkinLoading = false;
        });
    }
    if (season === "christmas" && !this.present && !this.presentLoading) {
      this.presentLoading = true;
      void loadWithRetries(presentArtUrl(), () => this.destroyed)
        .then(
          (texture) => {
            if (this.destroyed) return;
            this.present = texture;
            this.redrawMushrooms();
          },
          (caught: unknown) =>
            console.warn(`The Christmas present did not load in ${LOAD_TRIES} tries; mushrooms stay.`, caught),
        )
        .finally(() => {
          this.presentLoading = false;
        });
    }
    if (season === "thanksgiving") {
      // The mushrooms stay until the turkeys arrive, and for good if they never do.
      // Behind the buildings' pictures, like the monsters (beta 9).
      void this.sheetsAllowed.then(() => (this.destroyed ? false : this.turkeys.load())).then((ready) => {
        if (ready && !this.destroyed && this.season === "thanksgiving") this.replaceFinds();
      });
    } else if (this.turkeys.count > 0) {
      this.turkeys.clear();
      this.replaceFinds();
    }
    this.dressYard();
    this.redrawMushrooms();
    this.refreshSnowContact();
  }

  /**
   * A frost raid's snowfield on or off (beta 10, owner 29 Nov 2026; neon's
   * direction A): the Christmas snow over the whole ground, falling snow by
   * the Quality, no props and no presents. `sweep` brings it in behind a
   * diagonal front that crosses the screen in about 2 s, a mist band riding
   * the front on the ground (a fade on Low); `thaw` fades it away in about 1.4 s; `now`
   * (and reduced motion) at once. Call it with `sweep` before the yard is
   * shown, so the snow's contact patches are laid with the buildings rather
   * than by showing the yard again mid-fight.
   */
  setFrostSnow(on: boolean, how: "now" | "sweep" | "thaw" = "now"): void {
    if (on === this.frostOn) return;
    this.frostOn = on;
    this.endFrostFx();
    const animate = how !== "now" && !prefersReducedMotion() && this.yard?.kind !== "inferno";
    // The veil is the yard as it looked before: laid over the new ground and taken away.
    if (animate) this.startFrostFx(on ? "in" : "thaw");
    this.ground.setFrost(on);
    this.ambient.setFrost(on);
    this.snowScreen = "";
    this.refreshSnowContact();
  }

  /** Whether the yard is snowed over for a frost raid. */
  get frostSnow(): boolean {
    return this.frostOn;
  }

  /**
   * Frostmaw's storm on or off (`game/raid/frostChain.ts`): the snowfield
   * comes as a frost raid's does (`sweep`, `now`, `thaw`), and the snow
   * falls heavy and blown, as the living yard's Snowstorm, whatever the
   * player picked.
   */
  setFrostStorm(on: boolean, how: "now" | "sweep" | "thaw" = "now"): void {
    if (on === this.stormOn) return;
    this.stormOn = on;
    this.ambient.setStorm(on);
    this.snowScreen = "";
    this.setFrostSnow(on || frostSnowOn(), how);
    if (!on) this.releasePick();
  }

  /**
   * A Weather or Look pick in Settings shows straight away, never only after a
   * reload (owner, 9 Dec 2026), rather than easing in. Frostmaw's storm for
   * this visit (steps 1 and 2, `game/raid/frostChain.ts`) stays over a pick
   * (owner, desk 10 Dec 2026: "storm = KEEP"): the pick is held and shows the
   * moment the storm ends ({@link releasePick}); leaving the yard screen makes
   * a new renderer, which opens on the pick anyway.
   */
  private showPick(): void {
    if (this.stormOn) {
      this.pickHeld = true;
      return;
    }
    this.ambient.showPick();
  }

  /** Frostmaw's storm ended: a Weather or Look pick made under it shows now. */
  private releasePick(): void {
    const take = this.heldTake;
    const held = this.pickHeld;
    this.heldTake = null;
    this.pickHeld = false;
    if (take) this.ambient.setTake(take);
    if (held) this.ambient.showPick();
  }

  /** A gust through Frostmaw's storm for `seconds`: the watcher's arrival cue (neon r1). */
  frostGust(seconds: number): void {
    this.snowfall.gust(seconds);
  }

  /** Whether Frostmaw's storm blows on this yard. */
  get frostStorm(): boolean {
    return this.stormOn;
  }

  private startFrostFx(kind: "in" | "thaw"): void {
    const veil = new YardGround();
    veil.setSeason(this.season);
    // The thaw's veil is the snow; the sweep's is the yard as it was.
    veil.setFrost(kind === "thaw");
    veil.root.eventMode = "none";
    this.root.addChildAt(veil.root, this.root.getChildIndex(this.ground.root) + 1);
    const fade = kind === "thaw" || yardLookQuality() === "low";
    let mask: Graphics | null = null;
    let mist: Sprite | null = null;
    if (!fade) {
      mask = new Graphics();
      this.root.addChildAt(mask, this.root.getChildIndex(veil.root) + 1);
      veil.root.mask = mask;
      mist = new Sprite(frostMistTexture());
      mist.anchor.set(0.5);
      mist.alpha = 0;
      // On the ground, under the buildings and the monsters: a cold fog riding
      // the front, never a white flash over the fight (neon's sweep check).
      mist.tint = 0xdff3ff;
      mist.eventMode = "none";
      this.root.addChildAt(mist, this.root.getChildIndex(mask) + 1);
    }
    this.frostFx = { kind, veil, mask, mist, fade, since: frostClock(), started: false };
    this.layVeil();
  }

  /** Lays the veil as the ground is laid, and fetches its pictures. */
  private layVeil(): void {
    const fx = this.frostFx;
    if (!fx || !this.groundLaid) return;
    fx.veil.layout(...this.groundLaid);
    void fx.veil.loadTiles();
  }

  private endFrostFx(): void {
    const fx = this.frostFx;
    if (!fx) return;
    this.frostFx = null;
    fx.veil.root.mask = null;
    fx.mask?.destroy();
    fx.mist?.destroy();
    fx.veil.destroy();
    this.snowfall.root.alpha = 1;
  }

  /**
   * One frame of the sweep or the thaw. Timed by the clock, not by adding up
   * frame times, so it takes its 2 s (or 1.4 s) however many frames draw it.
   */
  private stepFrostFx(visible: Rect): void {
    const fx = this.frostFx;
    if (!fx) return;
    const elapsed = frostClock() - fx.since;
    const snowing = fx.kind === "in";
    // Christmas's own snow already falls (25 Dec to 2 Jan): it neither fades in nor out with the raid's.
    const fadeFlakes = this.season !== "christmas";
    if (!fx.started) {
      // The veil covers all until both grounds have their pictures, or the wait is up.
      const ready = (fx.veil.tilesReady && this.ground.tilesReady) || elapsed >= SWEEP_WAIT_SECONDS;
      if (fx.mask) fx.mask.clear().rect(visible.x - 4_000, visible.y - 4_000, 10_000, 10_000).fill(0xffffff);
      if (fadeFlakes) this.snowfall.root.alpha = snowing ? 0 : 1;
      if (!ready) return;
      fx.started = true;
      fx.since = frostClock();
      return;
    }
    const hold = snowing ? SWEEP_HOLD_SECONDS : THAW_HOLD_SECONDS;
    const length = !snowing ? THAW_SECONDS : fx.fade ? SWEEP_FADE_SECONDS : SWEEP_SECONDS;
    const t = (elapsed - hold) / length;
    if (t >= 1) {
      this.endFrostFx();
      return;
    }
    if (t < 0) return;
    const p = snowing ? (fx.fade ? easeInOutCubic(t) : easeInOutSine(t)) : easeOutQuad(t);
    if (fadeFlakes) this.snowfall.root.alpha = snowing ? p : 1 - p;
    if (fx.fade || !fx.mask || !fx.mist) {
      fx.veil.root.alpha = 1 - p;
      return;
    }
    // The front: the line x + y = c, from the screen's top left corner to its bottom right.
    // Just past the screen's corners, so the front is in sight from its first frame to its last.
    const pad = Math.max(visible.width, visible.height) * 0.04;
    const [left, top] = [visible.x - pad, visible.y - pad];
    const [right, bottom] = [visible.x + visible.width + pad, visible.y + visible.height + pad];
    const c = left + top + (right + bottom - left - top) * p;
    const far = 4_000;
    fx.mask.clear().poly(beyondFront(left - far, top - far, right + far, bottom + far, c)).fill(0xffffff);
    // The mist rides the front, brightest halfway across.
    const cx = visible.x + visible.width / 2;
    const cy = visible.y + visible.height / 2;
    const d = (c - (cx + cy)) / 2;
    fx.mist.position.set(cx + d, cy + d);
    fx.mist.rotation = -Math.PI / 4;
    fx.mist.width = Math.hypot(visible.width, visible.height) * 1.4;
    fx.mist.height = Math.max(visible.width, visible.height) * 0.16;
    fx.mist.alpha = Math.sin(Math.PI * p) * 0.8;
  }

  /**
   * The snow's contact patches (`snowContact.ts`) are laid when buildings are
   * shown: when the snow comes or goes under a yard already on screen (the
   * season, or the player's ground), the yard is shown again, once, keeping
   * what the planner stored and what the scene conceals (an enemy's traps).
   */
  private refreshSnowContact(): void {
    const yard = this.yard;
    if (!yard || this.buildings.snowContact === this.ground.seasonSnow) return;
    const stored = [...this.stored];
    const concealed = [...this.concealed];
    this.show(yard);
    for (const id of stored) this.setBuildingStored(id, true);
    for (const id of concealed) this.setConcealed(id, true);
  }

  /**
   * Asks for the painted mushrooms once. The yard opens on the drawn glyph and
   * swaps the pictures in where the mushrooms stand when they arrive.
   */
  private loadMushroomArt(): void {
    this.mushroomArt = [];
    void loadMushroomArt(() => this.destroyed).then((textures) => {
      if (this.destroyed) return;
      this.mushroomArt = textures;
      this.redrawMushrooms();
    });
  }

  /** Whether turkeys stand in for the mushrooms now: Thanksgiving, once their pictures are in. */
  private get turkeysOn(): boolean {
    return this.season === "thanksgiving" && this.turkeys.ready;
  }

  /** Puts the yard's finds back for the season: mushrooms (or pumpkins), or turkeys. */
  private replaceFinds(): void {
    const yard = this.yard;
    if (!yard) return;
    this.clearMushrooms();
    this.placeFinds(yard, []);
  }

  /**
   * The living yard on or off (`ambient/`): a scene asks for it on the
   * player's own Modern main yard only (`ambientRules.ts` `ambientAllowed`).
   * The planner and the blueprint view pause it.
   */
  setAmbient(on: boolean): void {
    this.ambientWanted = on;
    this.snowScreen = "";
  }

  /** Whether the living yard is showing now. */
  get ambientOn(): boolean {
    return this.ambient.isActive;
  }

  /** The living yard's state, for the dev tools and the browser checks. */
  get ambientState(): YardAmbient {
    return this.ambient;
  }

  /** One frame of the living yard, when a scene asked for it and nothing pauses it. */
  private liveYard(visible: Rect, deltaSeconds: number): void {
    const screen = this.pixi?.screen;
    const on =
      livingYardOn() &&
      this.ambientWanted &&
      !this.plannerVisuals &&
      this.yard !== null &&
      this.yard.kind === "main" &&
      !classicLook() &&
      !devAmbientOff();
    if (on !== this.ambient.isActive) {
      this.ambient.setActive(on);
      this.snowScreen = "";
    }
    if (on && screen) this.ambient.update(visible, screen.width, screen.height, deltaSeconds);
  }

  /**
   * A Snowstorm's snow lying on the ground, one frame. **One ground is drawn, never two** (patch
   * 11.6, owner's fix A): beta 11 laid the whole snow ground over the yard's own and faded it in, so
   * a storm drew the ground twice on every frame, the yard's lag on phones (8 fps against Snow's 10
   * on the test phone, on Low too). Now, by the ambient's cover (0-1, eased):
   * - up to {@link STORM_SNOW_AT}, the yard's own ground, under a wash of the snow's colour that
   *   whitens it as beta 11's fade did (without the snow's grain);
   * - from there, the snow ground alone, the yard's own hidden: exactly what beta 11 showed there
   *   (by then 94% snow), at one ground's cost.
   * The melt runs the same way back. Not where the ground is snow already (Christmas, a frost raid,
   * the Snow ground). The wash is one flat quad over the screen, under the buildings.
   */
  private coverGround(visible: Rect): void {
    const cover = this.ambient.snowCover;
    const laid = this.groundLaid;
    const need =
      cover > 0.001 && laid !== null && this.yard?.kind === "main" && !this.frostOn && !this.ground.seasonSnow && currentGround() !== "snow";
    if (!need) {
      this.hideStormGround();
      return;
    }
    if (!this.stormGround) {
      this.stormGround = new YardGround();
      this.stormGround.setFrost(true);
      this.stormGround.root.eventMode = "none";
      this.root.addChildAt(this.stormGround.root, this.root.getChildIndex(this.ground.root) + 1);
    }
    if (!this.stormWash) {
      this.stormWash = new Sprite(Texture.WHITE);
      this.stormWash.tint = STORM_WASH_COLOUR;
      this.stormWash.eventMode = "none";
      this.root.addChildAt(this.stormWash, this.root.getChildIndex(this.stormGround.root) + 1);
    }
    if (this.stormGroundLaid !== laid) {
      this.stormGroundLaid = laid;
      this.stormGround.layout(...laid);
      void this.stormGround.loadTiles();
    }
    const snowUp = cover >= STORM_SNOW_AT;
    this.stormGround.root.visible = snowUp;
    this.stormGround.root.alpha = 1;
    this.ground.root.visible = !snowUp;
    const wash = snowUp ? 0 : 1 - (1 - cover) ** STORM_WASH_LAYERS;
    this.stormWash.visible = wash > 0.004;
    if (!this.stormWash.visible) return;
    this.stormWash.alpha = wash;
    const padX = visible.width * 0.1;
    const padY = visible.height * 0.1;
    this.stormWash.position.set(visible.x - padX, visible.y - padY);
    this.stormWash.width = visible.width + padX * 2;
    this.stormWash.height = visible.height + padY * 2;
  }

  /** No storm snow on the ground: the yard's own ground back, the snow ground and its wash hidden. */
  private hideStormGround(): void {
    if (this.stormGround) this.stormGround.root.visible = false;
    if (this.stormWash) this.stormWash.visible = false;
    // The blueprint hides the ground itself (`setView`).
    this.ground.root.visible = this.currentView === YardView.ISO;
  }

  /**
   * The Christmas snowfall, one frame: counted again when the screen's size
   * changes (`flakeCount`), then moved. Off outside Christmas, on Low, in an
   * Inferno yard, with reduced motion asked for, and with `?snow=0` on the
   * page's address (for frame-time checks).
   */
  private fallSnow(visible: Rect, deltaSeconds: number): void {
    const screen = this.pixi?.screen;
    if (!screen) return;
    // On the living yard the weather says (Christmas on Auto snows; a pick of Rain does not); elsewhere as before.
    const living = this.ambient.isActive;
    const on =
      (living
        ? this.ambient.snow > 0.01 || this.frostOn || this.frostFx?.kind === "thaw"
        : this.season === "christmas" || this.frostOn || this.frostFx?.kind === "thaw") &&
      this.yard !== null &&
      this.yard.kind !== "inferno" &&
      this.yard.swamp !== true &&
      !prefersReducedMotion() &&
      !snowSwitchedOff();
    // A Snowstorm (living yard) lays more flakes and blows them (`YardSnowfall.blow`); Frostmaw's storm always.
    const stormy = this.stormOn || (living && !this.frostOn && this.ambient.storm > 0.01);
    // The living yard's plain Snow (owner, 9 Dec 2026): more, bigger flakes, the look's painted one.
    const look = living && !stormy ? this.ambient.snowLook : null;
    const key = on
      ? `${screen.width}x${screen.height}${stormy ? ":storm" : ""}${this.stormOn ? ":blizzard" : ""}${look ? `:${look.key}` : ""}`
      : "";
    if (key !== this.snowScreen) {
      this.snowScreen = key;
      // Frostmaw's storm falls on Low too, a quarter of High's (code-drawn flakes, nothing to download).
      const level = yardLookQuality();
      const flakes = !on ? 0 : this.stormOn && level === "low" ? Math.round(flakeCount(screen.width, screen.height, "high") / 4) : flakeCount(screen.width, screen.height, level);
      this.snowfall.setFlakes(
        this.stormOn
          ? Math.min(MAX_FROST_STORM_FLAKES, Math.round(flakes * FROST_STORM_FLAKES))
          : stormy
            ? Math.min(MAX_STORM_FLAKES, Math.round(flakes * STORM_FLAKES))
            : look
              ? Math.min(MAX_SNOW_FLAKES, Math.round(flakes * SNOW_FLAKES * look.density))
              : flakes,
        screen.width < 600,
        this.stormOn,
        look ? { flake: look.flake } : null,
      );
    }
    // The storm's air shows even where no flake falls (Low, reduced motion, `?snow=0`), held still with reduced motion.
    // Its blowing snow streams across too, one sheet on Low (`StormAtmosphere`).
    this.stormAir.set(
      this.stormOn && !living ? FROST_STORM_DIM : 0,
      this.stormOn ? (living ? FROST_STORM_EDGE_LIVING : FROST_STORM_EDGE) : 0,
      this.stormOn ? FROST_STORM_HAZE : 0,
      this.stormOn && this.yard?.kind !== "inferno" ? FROST_STORM_SHEETS : 0,
      yardLookQuality() === "low" ? 1 : 2,
    );
    this.stormAir.update(visible, deltaSeconds, prefersReducedMotion(), screen.width);
    this.snowfall.blow(stormy ? (this.stormOn ? 1 : this.ambient.storm) : 0, stormy, this.stormOn);
    if (this.snowfall.count === 0) return;
    this.snowfall.root.visible = true;
    // The weather's snow eases in and out; a frost raid's sweep sets its own.
    if (living && !this.frostFx) this.snowfall.root.alpha = this.frostOn ? 1 : Math.min(1, this.ambient.snow);
    // Over the grade: the night's blue on the flakes, softly, so they still catch the light.
    this.snowfall.root.tint = living ? mixColour(0xffffff, 0xaebbd8, this.ambient.daylight.night * 0.7) : 0xffffff;
    this.snowfall.update(visible, screen.width, screen.height, deltaSeconds);
  }

  /** Lays (or takes away) the season's props round the plot (Thanksgiving, Christmas), for the yard on screen. */
  private dressYard(): void {
    const yard = this.yard;
    const surface = yard !== null && yard.kind !== "inferno" && yard.swamp !== true;
    const set =
      !surface ? null
      : this.season === "thanksgiving" ? thanksgivingDressUp(thanksgivingSkin())
      : this.season === "christmas" ? winterDressUp()
      : null;
    const keepClear =
      set && yard
        ? yard.buildings.map((one) => ({
            ...yardToWorld(yard.bounds, one.x + one.footprint[0] / 2, one.y + one.footprint[1] / 2),
            // A decoration may stand on the props' own ground: they keep off all of it.
            ...(isDecoration(one.type) ? { reach: one.footprint[0] + 30 } : {}),
          }))
        : [];
    void this.dressUp.layout(set ? yard!.bounds : null, yard?.seed || 1, set, classicLook(), keepClear);
  }

  /** Buildings still waiting on, or missing, their picture. */
  get placeholderCount(): number {
    return this.buildings.placeholderCount;
  }

  /**
   * Replaces what is on screen with a yard. With `popNewMushrooms`, for a
   * server answer about the yard already on screen, every mushroom that was
   * not drawn before pops up out of the ground (#263): one a building landed
   * on, which the server moved, or one that has just grown.
   */
  show(yard: Yard, options: { popNewMushrooms?: boolean } = {}): void {
    const atlas = this.atlas;
    if (!atlas) return;

    const shownBefore = new Set(this.mushroomSprites.keys());
    const popNew = Boolean(options.popNewMushrooms) && this.yard !== null && !prefersReducedMotion();
    this.clearMushrooms();
    this.setHovered(null);
    this.setRangeHover(null);
    this.setSelected(null);
    // The sprites go; the window asks for its preview again once it has the new building.
    this.clearUpgradePreview();
    this.yard = yard;
    this.byId.clear();
    // Fresh sprites are drawn, so nothing is hidden any more. A planner that
    // is still open re-asserts its drawer through `rebase`; a scene that
    // conceals traps does so again after every `show`.
    this.stored.clear();
    this.concealed.clear();
    for (const building of yard.buildings) this.byId.set(building.id, building);

    // The base seed keeps one yard's grass the same between visits. Somebody
    // else's yard sits on open grass with no plot edge (see `Yard.foreign`).
    // An Inferno yard stands on lava (`BASE.as:1493-1495`).
    // The tribe yard editor's yard is foreign but shows its edge (`Yard.plotEdge`).
    const ground = yard.foreign && !yard.plotEdge ? "open" : "plot";
    this.groundLaid = [yard.bounds, yard.seed || 1, ground, yard.kind === "inferno" ? "lava" : "grass"];
    // A Frostmaw yard of the Frozen Wasteland stands on snow (owner, 9 Dec 2026), attacked or in the editor.
    this.ground.setFrostYard(isFrostYard(yard));
    // Brukkarg's event yards stand on the swamp (owner, 23 Dec 2026).
    this.ground.setSwampYard(yard.swamp === true);
    this.ground.layout(...this.groundLaid);
    void this.ground.loadTiles();
    this.layVeil();
    this.ambient.setYard(yard);
    this.holdSheets();

    // The creatures outlive a redraw: out of the containers the yard is about
    // to empty, and back in once it has refilled them.
    this.life.detach();
    // Christmas: a dark patch on the snow under each building (`snowContact.ts`, neon 28 Nov 2026).
    this.buildings.snowContact = this.ground.seasonSnow;
    this.buildings.show(yard, atlas, this.work ? readWork(this.work.save()) : undefined);
    this.mountLife();
    this.jobBars.show(yard);
    this.buildings.hideBadges(this.jobBars.barIds);
    this.blueprint.show(yard);
    this.blueprint.setActive(this.currentView === YardView.BLUEPRINT);

    const fresh = popNew ? newMushroomKeys(shownBefore, yard.mushrooms) : [];
    this.placeFinds(yard, fresh);
    this.dressYard();
  }

  /**
   * Stands the yard's finds: a turkey per mushroom at Thanksgiving (once the
   * turkeys are in), else a sprite per mushroom (a pumpkin at Halloween, a
   * present at Christmas).
   * `fresh` keys pop up out of the ground (#263).
   */
  private placeFinds(yard: Yard, fresh: readonly string[]): void {
    const atlas = this.atlas;
    if (!atlas) return;
    if (this.turkeysOn) {
      this.turkeys.sync(yard, new Set(fresh));
      this.popping.clear();
      return;
    }
    const keys = new Set<string>();
    for (const mushroom of yard.mushrooms) {
      const key = mushroomKey(mushroom);
      const sprite = new Sprite();
      this.dressMushroom(sprite, mushroom.variant, atlas);
      sprite.position.set(mushroom.worldX, mushroom.worldY);
      // Among the buildings, by depth: a wall behind it no longer covers it.
      sprite.eventMode = "none";
      sprite.zIndex = mushroomZIndex(mushroom);
      this.buildings.addGuest(sprite);
      this.mushroomSprites.set(key, sprite);
      // A hunt present glows gold on the snow, so it reads at full-yard zoom (neon, 28 Nov 2026).
      if (this.season === "christmas") this.presentGlows.add(key, mushroom.worldX, mushroom.worldY);
      keys.add(key);
    }
    for (const key of this.popping.keys()) if (!keys.has(key)) this.popping.delete(key);
    for (const key of fresh) this.popping.set(key, 0);
    this.popMushrooms(0);
  }

  /**
   * Advances one frame: `visible` is the world rectangle on screen and
   * `deltaSeconds` is how long the last one took, which is what the building
   * animations run on.
   */
  draw(visible: Rect, deltaSeconds = 0): void {
    this.lastVisible = visible;
    // Balls fly on in the blueprint, hidden, so the bar still counts up.
    this.collect.update(deltaSeconds);
    // The blueprint has no culling and no animation, so a hidden isometric
    // yard costs nothing per frame.
    if (this.currentView === YardView.ISO) {
      this.buildings.draw(visible, deltaSeconds, this.work?.now() ?? 0);
      this.life.update(visible, deltaSeconds);
      this.runJuicers(deltaSeconds);
      this.jobBars.update();
      // A handful of badges: cheap to place every frame.
      if (this.hatchMarks.current) this.hatchMarks.reposition();
      if (this.helpMarks.active) {
        this.helpMarks.update(deltaSeconds);
        this.helpMarks.setViewTop(
          this.helpMarksTop === null ? null : visible.y + this.helpMarksTop / Math.max(this.zoomLevel, 1e-6),
        );
        this.helpMarks.reposition();
      }
      // The buildings a visitor can speed up, lit amber; a no-op once none are and none were.
      this.buildings.setHelpLit(this.helpMarks.active ? this.helpMarks.lit : NO_HELP_LIT);
      this.shakeMushrooms();
      this.popMushrooms(deltaSeconds);
      if (this.presentGlows.count > 0) this.presentGlows.update(deltaSeconds, prefersReducedMotion());
      if (this.turkeysOn) this.turkeys.update(deltaSeconds);
      this.stepFrostFx(visible);
      this.liveYard(visible, deltaSeconds);
      this.coverGround(visible);
      this.fallSnow(visible, deltaSeconds);
    } else {
      if (this.snowfall.count > 0) this.snowfall.root.visible = false;
      this.hideStormGround();
      this.ambient.setActive(false);
    }

    if (this.chromeDirty) {
      this.chromeDirty = false;
      this.drawChrome();
    }
    this.growRangeOval(deltaSeconds);
  }

  /**
   * Shows the range oval of the defence the mouse is resting on, or hides it
   * when passed null. Pass only a mouse's hover: phones and tablets show no
   * oval (owner). Whether this building gets one at all — own yard, a
   * standing, idle defence — is `hoverRange`'s call; the planner and the
   * blueprint view never show it.
   */
  setRangeHover(building: YardBuilding | null): void {
    const yard = this.yard;
    const range =
      building &&
      yard &&
      !this.plannerVisuals &&
      this.currentView === YardView.ISO &&
      !this.stored.has(building.id) &&
      !this.concealed.has(building.id)
        ? hoverRange(building, yard)
        : null;
    const target = range === null ? null : building;
    if (target?.id === this.rangeTarget?.id) return;

    this.rangeTarget = target;
    this.rangeElapsed = 0;
    this.rangeOval.visible = false;
    this.rangeOval.clear();
    if (!target || range === null) return;

    const { rx, ry } = rangeRadii(range, YardView.ISO);
    // White, as Flash drew it, unless the ground would swallow white (Snow).
    const colour = this.ground.rangeInk() ?? RANGE_COLOUR;
    this.rangeOval
      .ellipse(0, 0, rx, ry)
      .fill({ color: colour, alpha: RANGE_FILL_ALPHA })
      .stroke({ color: colour, alpha: RANGE_EDGE_ALPHA, width: 1, pixelLine: true });
    const offset = this.buildings.offsetOf(target.id);
    this.rangeOval.position.set(target.centreX + offset.x, target.centreY + offset.y);
  }

  /** The tower the range oval belongs to, or null; for tests and the scene. */
  get rangeHoverId(): number | null {
    return this.rangeTarget?.id ?? null;
  }

  /** Runs the oval's 0.25 s wait and 0.25 s grow-in (`rangeHoverFrame`). */
  private growRangeOval(deltaSeconds: number): void {
    if (!this.rangeTarget) return;
    this.rangeElapsed += deltaSeconds;
    const frame = rangeHoverFrame(this.rangeElapsed);
    this.rangeOval.visible = frame !== null;
    if (!frame) return;
    this.rangeOval.alpha = frame.alpha;
    this.rangeOval.scale.set(frame.scaleX, frame.scaleY);
  }

  setHovered(building: YardBuilding | null): void {
    if (this.hovered?.id === building?.id) return;
    this.hovered = building;
    this.chromeDirty = true;
  }

  setSelected(building: YardBuilding | null): void {
    if (this.selected?.id === building?.id) return;
    this.selected = building;
    this.chromeDirty = true;
    // The preview belongs to the selected building's window.
    if (this.upgradePreview.buildingId !== null && this.upgradePreview.buildingId !== building?.id) {
      this.clearUpgradePreview();
    }
  }

  /* ── Upgrade preview (beta 8, owner 15 Nov 2026) ────────────────────── */

  /**
   * Shows the selected building as a blue ghost of its look at level `to`,
   * over itself drawn faded, while its window offers that upgrade; or puts it
   * back when passed null. Only when the look changes (`upgradeLook`: never
   * with the Classic look, nor for a level of the same tier), only on the
   * building selected, and not while the planner is drawing. Asking again for
   * the ghost already up costs nothing; the building window asks on every
   * redraw.
   */
  setUpgradePreview(building: YardBuilding | null, to: number | null): void {
    const yard = this.yard;
    const shown = building ? this.byId.get(building.id) : undefined;
    const art =
      yard && shown && to !== null && this.selected?.id === shown.id && !this.plannerVisuals
        ? upgradeLook(shown.type, Math.max(shown.level, 1), to, yard.kind)
        : null;
    const shape = art && shown && !this.stored.has(shown.id) && !this.concealed.has(shown.id) ? this.isoShapeOf(shown.id) : null;
    if (!art || !shown || to === null || !shape) {
      this.clearUpgradePreview();
      return;
    }
    this.upgradePreview.show({ building: shown, art, level: to, corners: diamondCorners(shape) });
    this.buildings.setFaded(shown.id);
    this.chromeDirty = true;
  }

  /** The building whose upgrade preview is up, or null. */
  get upgradePreviewId(): number | null {
    return this.upgradePreview.buildingId;
  }

  private clearUpgradePreview(): void {
    if (this.upgradePreview.buildingId === null && this.buildings.fadedId === null) return;
    this.upgradePreview.clear();
    this.buildings.setFaded(null);
    this.chromeDirty = true;
  }

  /* ── Views ──────────────────────────────────────────────────────────── */

  get view(): YardView {
    return this.currentView;
  }

  /** Shows one drawing of the yard and hides the other. */
  setView(view: YardView): void {
    if (this.currentView === view) return;
    this.currentView = view;
    const iso = view === YardView.ISO;
    for (const layer of [
      this.ground.root,
      this.isoDecals,
      this.giblets.ground,
      this.helpMarks.ground,
      this.buildings.shadows,
      this.buildings.runes,
      this.buildings.tops,
      this.giblets.root,
      this.collect.root,
      this.upgradePreviewLayer,
      this.buildings.markers,
      this.jobBars.root,
      this.jobBars.helperRoot,
      this.hatchMarks.root,
      this.helpMarks.root,
      this.buildings.labels,
    ]) {
      layer.visible = iso;
    }
    if (!iso) this.setRangeHover(null);
    this.blueprint.setActive(!iso);
    this.life.setHidden(!iso || this.lifeHidden);
    this.chromeDirty = true;
    if (this.plannerVisuals) this.setPlannerVisuals(this.plannerVisuals);
  }

  /* ── Life ───────────────────────────────────────────────────────────── */

  /**
   * Shows what lives on the yard (#158), as `yardLifeModel` reads it off the
   * save, or clears it when passed null. The yard scene calls this after every
   * `show`, the own yard's and a visit's (#159); the attack scene once, and
   * again when a Housing falls.
   */
  setLife(life: YardLife | null): void {
    this.lifeShown = life;
    this.applyLife();
  }

  /**
   * Draws at most `cap` of `monster` in the pens until the returned release is
   * called (#228): the new ones are walking home and join the pen when they
   * get there. Holds outlive {@link setLife}, so a save read again meanwhile
   * stays cut; releasing twice does nothing.
   */
  holdLife(monster: string, cap: number): () => void {
    const hold: LifeHold = { monster, cap };
    this.lifeHolds.add(hold);
    this.applyLife();
    return () => {
      if (this.lifeHolds.delete(hold)) this.applyLife();
    };
  }

  /**
   * Hides the creatures while the planner is open, whose moves they would
   * otherwise stand in the middle of, or shows them again.
   */
  setLifeHidden(hidden: boolean): void {
    this.lifeHidden = hidden;
    this.life.setHidden(hidden || this.currentView !== YardView.ISO);
  }

  /** How many living things are being drawn. */
  get lifeCount(): number {
    return this.life.count;
  }

  private applyLife(): void {
    const yard = this.yard;
    if (!yard) return;
    const life = this.lifeShown;
    // A frozen or thawed champion walks round the buildings, as a hatched monster does (#314).
    const route = (from: YardPoint, to: YardPoint) => routeBetween(yard, from, to);
    this.life.set(life && holdBack(life, [...this.lifeHolds]), yard.bounds, route);
    this.mountLife();
  }

  /**
   * Puts the creatures into the yard's building containers and, when there are
   * any, switches the depth sort on so they stand among the buildings. A yard
   * with nothing alive keeps its unsorted draw list.
   */
  private mountLife(): void {
    if (this.life.attach(this.buildings.tops, this.buildings.shadows)) {
      this.buildings.resortByDepth();
    }
  }

  /**
   * Tells the views the camera's zoom.
   *
   * The blueprint cares because its tile labels are 11 px of text drawn in
   * yard units, so past a certain zoom out they are noise rather than writing.
   * The isometric yard sizes nothing by zoom. The decals care because a
   * fixed-size mark — the planner's centre crosshair — has to hold its size on
   * screen rather than shrink with the yard.
   */
  setZoom(zoom: number): void {
    this.zoomLevel = zoom;
    this.buildings.setZoom(zoom);
    this.blueprint.setZoom(zoom);
    this.jobBars.setZoom(zoom);
    this.upgradePreview.setZoom(zoom);
    this.hatchMarks.setZoom(zoom);
    this.helpMarks.setZoom(zoom);
    this.zoomWatcher?.(zoom);
  }

  /**
   * Draws a progress bar with the time left over every building with a build
   * or upgrade running, counted against `clock` (server unix seconds), or
   * stops drawing them when passed null (#139). The yard scene passes its
   * store's clock on the player's own yard; a visit and an attack never call
   * this, and a foreign yard gets no bars regardless.
   */
  setJobClock(clock: (() => number) | null): void {
    this.jobBars.setClock(clock);
    // A bar stands in for the countdown badge (#230); with no clock the badges come back.
    this.buildings.hideBadges(this.jobBars.barIds);
  }

  /**
   * Where the yard's work is read from (#255): the save being drawn, whose
   * harvesters, Locker, hatcheries, Academy and Lab animate only while they
   * work, and the server clock their work ends on. Read again on every
   * `show`, so the yard scene passes its store once and every store change
   * re-reads it; a visit or an attack passes a `fixedWorkSource`. With none,
   * those buildings hold still.
   */
  setWork(source: WorkSource | null): void {
    this.work = source;
    if (this.yard) this.buildings.setWork(source ? readWork(source.save()) : NO_WORK);
  }

  /** Whether a building's animation is running now, on the work clock (#255). */
  isAnimating(id: number): boolean {
    return this.buildings.isAnimating(id, this.work?.now() ?? 0);
  }

  /**
   * The building whose own window is open (a monster building's, owner 15 Dec
   * 2026), or null: its progress bar steps aside, the window showing the
   * same countdown.
   */
  setWindowBuilding(id: number | null): void {
    this.jobBars.hide(id);
    this.chromeDirty = true;
  }

  /**
   * Numbers the hatcheries and outlines the chosen one while the Hatch tab is
   * open (#268), or clears them when passed null; see `YardHatchMarks`.
   */
  setHatcheryMarks(marks: HatcheryMarks | null): void {
    if (this.hatchMarks.set(marks)) this.chromeDirty = true;
  }

  /**
   * Marks these buildings of a friend's yard (#374, beta 8): a ground ring, a
   * wrench and what a speed-up would save; none when empty. See `YardHelpMarks`.
   */
  setHelpMarks(marks: readonly HelpMark[]): void {
    this.helpMarks.set(marks);
  }

  /** Keeps these wrenches drawn after their helps land, until each leaves (`YardHelpMarks.hold`). */
  holdHelpMarks(ids: readonly number[]): void {
    this.helpMarks.hold(ids);
  }

  /** Lets a held wrench go, playing `exit` where it stands (`YardHelpMarks.leave`). */
  leaveHelpMark(id: number, exit?: HelpMarkExit): void {
    this.helpMarks.leave(id, exit);
  }

  /** Lets every held wrench go at once, with no exit. */
  releaseHelpMarks(): void {
    this.helpMarks.releaseHeld();
  }

  /**
   * How far down the screen (px from the canvas top) the visit's top column
   * reaches: no big wrench stands above it (`YardHelpMarks.setViewTop`). Null
   * off a visit.
   */
  setHelpMarksTop(screenY: number | null): void {
    this.helpMarksTop = screenY;
  }

  /** The big wrenches' discs, world pixels (see `YardHelpMarks.discs`). */
  helpMarkDiscs(): { id: number; x: number; y: number; radius: number; visible: boolean }[] {
    return this.helpMarks.discs;
  }

  /** The world rectangle the friend's marks take (see `YardHelpMarks.worldBox`); null with none. */
  helpMarksBox(): HelpMarksBox | null {
    return this.helpMarks.worldBox();
  }

  /** The tag on each friend's wrench now ("-18m", or null), by building id. */
  get helpMarkTags(): Map<number, string | null> {
    return this.helpMarks.tags;
  }

  /** The helper badge on each of the player's own jobs now ("2/5"), by building id. */
  get helperBadges(): { id: number; text: string; full: boolean }[] {
    return this.jobBars.helperBadges;
  }

  /** The buildings wearing a wrench now, by id. */
  get helpMarkIds(): number[] {
    return this.helpMarks.drawn;
  }

  /** The hatchery badges drawn now: number and whether it is the chosen one. */
  get hatcheryMarks(): { id: number; number: number; chosen: boolean }[] {
    return this.hatchMarks.drawn;
  }

  /** The ids of the buildings showing a progress bar, in drawing order. */
  get jobBarIds(): number[] {
    return this.jobBars.ids;
  }

  /** The camera's zoom, as the scene last reported it. */
  get zoom(): number {
    return this.zoomLevel;
  }

  /**
   * Asks to be told when the zoom changes, or stops asking when passed null.
   *
   * One watcher, because there is one thing in the decals that needs it and a
   * list would outlive its only member. The planner registers on the way in
   * and clears it on the way out.
   */
  watchZoom(watcher: ((zoom: number) => void) | null): void {
    this.zoomWatcher = watcher;
    if (watcher) watcher(this.zoomLevel);
  }

  /** The world extent of the active view, for the camera's clamp. */
  worldSize(): { width: number; height: number } {
    if (this.currentView === YardView.BLUEPRINT) return this.blueprint.worldSize();
    const bounds = this.yard?.bounds;
    return { width: bounds?.width ?? 1, height: bounds?.height ?? 1 };
  }

  /** The world rectangle "zoom to fit" should frame in the active view. */
  fitRect(): Rect {
    if (this.currentView === YardView.BLUEPRINT) return this.blueprint.fitRect();
    const bounds = this.yard?.bounds;
    if (!bounds) return { x: 0, y: 0, width: 1, height: 1 };
    // The plot plus its headroom; a foreign yard's wider world stays pannable
    // but is not what "fit" shows.
    return yardFitRect(bounds);
  }

  /** Yard units to world pixels in the active view. */
  yardToWorld(x: number, y: number): Point {
    if (this.currentView === YardView.BLUEPRINT) return blueprintToWorld(x, y);
    const bounds = this.yard?.bounds;
    if (!bounds) return { x, y };
    return yardToWorld(bounds, x, y);
  }

  /** World pixels in the active view to yard units. */
  worldToYard(worldX: number, worldY: number): Point {
    if (this.currentView === YardView.BLUEPRINT) return blueprintToYard(worldX, worldY);
    const bounds = this.yard?.bounds;
    if (!bounds) return { x: worldX, y: worldY };
    return fromIso(worldX - bounds.originX, worldY - bounds.originY);
  }

  /** The plot outline in the active view, in world pixels. */
  plotCorners(): Corners {
    if (this.currentView === YardView.BLUEPRINT) return this.blueprint.plotCorners();
    return (this.yard?.bounds.corners ?? []).map((point) => [point.x, point.y] as const);
  }

  /* ── Planner ────────────────────────────────────────────────────────── */

  /**
   * Shows the planner's chrome, or hides it when passed null.
   *
   * The planner never owns sprites of its own: it moves the buildings that are
   * already on screen and draws its outlines over them, so entering and leaving
   * it costs one `Graphics` rather than a second copy of the yard.
   *
   * Called once per change, including once per pointer move during a drag —
   * never per frame, because an idle selection has nothing to redraw.
   */
  setPlannerVisuals(visuals: PlannerVisuals | null): void {
    this.plannerVisuals = visuals;
    this.chromeDirty = true;
    // The planner draws its own rings; a hover oval would sit on top of them.
    if (visuals) this.setRangeHover(null);
    if (!visuals) {
      this.planner.clear();
      return;
    }
    this.planner.draw(visuals, (id) => this.cornersOf(id));
  }

  /**
   * Draws a building at a yard position, in both views at once.
   *
   * Keeping the hidden view in step is a container move and an offset write,
   * so switching views mid-plan needs no catch-up pass. The blueprint builds
   * its tiles on the first switch to it, so it remembers what it was told
   * before then and catches itself up when it builds.
   */
  placeBuilding(id: number, x: number, y: number): void {
    const building = this.byId.get(id);
    if (!building) return;
    const from = toIso(building.x, building.y);
    const to = toIso(x, y);
    this.buildings.offsetBuilding(id, to.x - from.x, to.y - from.y);
    this.blueprint.place(id, x, y);
    this.jobBars.reposition();
  }

  /**
   * Shows or hides one building in both views, for the planner's drawer.
   *
   * A stored building is drawn nowhere and cannot be picked, in the isometric
   * yard and on the blueprint alike, but it keeps its sprites: clearing a
   * 575-building yard and undoing it has to be two flag sweeps rather than two
   * rebuilds of the draw list.
   */
  setBuildingStored(id: number, stored: boolean): void {
    if (stored) this.stored.add(id);
    else this.stored.delete(id);
    this.applyHidden(id);
  }

  /**
   * Hides a building from the viewer altogether, or shows it again: an enemy
   * trap that has not fired (issue #66).
   *
   * Hidden the same way a stored building is — drawn in neither view, never
   * picked, no corners — so the minimap and the outlines forget it too. A
   * building both stored and concealed stays hidden until both are lifted.
   */
  setConcealed(id: number, concealed: boolean): void {
    if (concealed) this.concealed.add(id);
    else this.concealed.delete(id);
    this.applyHidden(id);
  }

  /** Whether a building is concealed from the viewer. */
  isConcealed(id: number): boolean {
    return this.concealed.has(id);
  }

  private applyHidden(id: number): void {
    const hidden = this.stored.has(id) || this.concealed.has(id);
    this.buildings.setHidden(id, hidden);
    this.blueprint.setHidden(id, hidden);
    this.jobBars.reposition();
  }

  /**
   * A shared blueprint as the Blueprint view's see-through reference layer
   * (beta 12), or null to take it away (`planner/blueprintRef.ts`).
   */
  setBlueprintReference(blueprint: ReferenceBlueprint | null): void {
    this.blueprint.setReference(blueprint);
  }

  /** The reference layer's switch and fade (`alpha` 0 to 1). */
  setBlueprintReferenceLook(look: { readonly visible: boolean; readonly alpha: number }): void {
    this.blueprint.setReferenceLook(look);
  }

  /** Re-stacks the isometric draw list after a planner move is committed. */
  resortByDepth(): void {
    this.buildings.resortByDepth();
    this.blueprint.settle();
  }

  /* ── The Monster Juicer at work (`juicerShow.ts`) ──────────────────── */

  /**
   * Shows a juice the server has made (`juiceNews.ts`): the juiced monsters
   * walk (or fly) from their pens into the Juicer, which blends each as it
   * gets there. Drawing only; the goo is banked already. With no Juicer
   * drawn nothing shows; under reduced motion, or with no way there, the
   * Juicer blends at once.
   */
  juice(news: JuicedNews): void {
    const yard = this.yard;
    const juicer = this.byId.get(news.juicer);
    if (!yard || !juicer || this.stored.has(juicer.id) || this.concealed.has(juicer.id)) return;
    const [width, height] = juicer.footprint;
    const door = juicerDoor({ x: juicer.x, y: juicer.y, width, height });
    const route = (from: YardPoint, to: YardPoint) => routeBetween(yard, from, to);
    this.juiceNews.set(juicer.id, news);
    let walking = 0;
    let unwalked = 0;
    for (const [monster, count] of Object.entries(news.monsters)) {
      const room = Math.max(0, MAX_JUICE_WALKERS - walking);
      const started = this.life.juice(monster, Math.min(count, room), juicer.id, door, route, flyerAltitude(monster));
      walking += started;
      unwalked += blendOf(news.hatchCost[monster] ?? 0) * (count - started);
    }
    const blend = this.blendFor(juicer.id, news.level);
    if (walking === 0) blend.add(unwalked);
    else if (unwalked > 0) this.unwalked.set(juicer.id, (this.unwalked.get(juicer.id) ?? 0) + unwalked);
  }

  /* ── Feeding the champion (`feedShow.ts`) ─────────────────────────── */

  /**
   * Shows a feed the server has made (`feedNews.ts`): the eaten monsters walk
   * (or fly) from their pens to the champion, each bursting into blood as it
   * gets there. Drawing only; the champion is fed already. With the champion
   * not drawn in its cage nothing shows; under reduced motion, or with no way
   * there, the champion bursts one monster's worth where it stands.
   */
  feed(news: FedNews): void {
    const yard = this.yard;
    const spot = yard ? this.life.championSpot(news.champion) : null;
    if (!yard || !spot) return;
    for (const [monster, cost] of Object.entries(news.hatchCost)) this.feedCosts.set(monster, cost);
    const route = (from: YardPoint, to: YardPoint) => routeBetween(yard, from, to);
    let walking = 0;
    let first: string | null = null;
    for (const [monster, count] of Object.entries(news.monsters)) {
      if (count <= 0) continue;
      first ??= monster;
      const room = Math.max(0, MAX_FEED_WALKERS - walking);
      walking += this.life.feed(monster, Math.min(count, room), spot, route, flyerAltitude(monster));
    }
    if (walking === 0 && first !== null) {
      const bounds = yard.bounds;
      this.feedBurst(first, { x: spot.x - spot.y + bounds.originX, y: (spot.x + spot.y) / 2 + bounds.originY }, 0);
    }
  }

  /** A monster got to the champion: its blood bursts where it stands (`CreepBase.as:1289-1291`). */
  private feedBurst(monster: string, at: { x: number; y: number }, altitude: number): void {
    const spout = { x: at.x, y: at.y - altitude };
    const count = feedGiblets(this.feedCosts.get(monster) ?? 0);
    this.giblets.throw(planGiblets(spout, count, this.giblets.inAir, Math.random, 0.8, 100, FEED_BURST_HEIGHT + altitude));
  }

  /** Juicers mid-blend, for tests and the browser checks. */
  get juicersBlending(): number {
    let count = 0;
    for (const blend of this.blends.values()) if (blend.running) count++;
    return count;
  }

  private blendFor(id: number, level: number): JuicerBlend {
    let blend = this.blends.get(id);
    if (!blend) {
      blend = new JuicerBlend(level);
      this.blends.set(id, blend);
    }
    blend.level = level;
    return blend;
  }

  /** A monster got into the Juicer: `Blend`, and its goo ball flies off (`BUILDING9.as:54-68`). */
  private juiceArrived(monster: string, id: number): void {
    const news = this.juiceNews.get(id);
    if (!news) return;
    const blend = this.blendFor(id, news.level);
    const cost = news.hatchCost[monster] ?? 0;
    blend.add(blendOf(cost) + (this.unwalked.get(id) ?? 0));
    this.unwalked.delete(id);
    if (isInfernoMonster(monster)) this.magmaLast.add(id);
    else this.magmaLast.delete(id);
    this.throwJuice(id, Math.ceil(cost * news.rate));
  }

  /**
   * Goo balls from the Juicer to the Town Hall (`ResourcePackages.Create`,
   * `BUILDING9.as:66`, `:85`): Flash's goo ball, or its magma ball when the
   * last monster in was an Inferno one. Drawing only: the goo is banked
   * already, so a landing adds nothing.
   */
  private throwJuice(id: number, amount: number): void {
    const juicer = this.byId.get(id);
    const hall = this.yard?.buildings.find(
      (building) =>
        building.type === TOWN_HALL_TYPE && !this.stored.has(building.id) && !this.concealed.has(building.id),
    );
    if (!juicer || !hall || amount <= 0) return;
    const at = (building: YardBuilding): { x: number; y: number } => {
      const offset = this.buildings.offsetOf(building.id);
      return { x: building.worldX + offset.x, y: building.worldY + offset.y };
    };
    const planned = planFlights(
      [{ type: juicer.type, ...at(juicer), resource: "r4", amount }],
      at(hall),
    );
    const dot: Flight["dot"] = this.magmaLast.has(id) ? "magma" : "r4";
    const flights = planned.map((flight) => ({ ...flight, dot }));
    if (flights.length > 0) this.collect.launch(flights, () => undefined);
  }

  /** Runs each Juicer's blend a frame: its strip, its sound, its spurt and its last goo ball. */
  private runJuicers(deltaSeconds: number): void {
    this.giblets.update(deltaSeconds);
    for (const [id, blend] of this.blends) {
      const juicer = this.byId.get(id);
      if (!juicer) {
        this.blends.delete(id);
        this.magmaLast.delete(id);
        continue;
      }
      if (!blend.running) continue;
      for (const event of blend.advance(deltaSeconds)) {
        if (event.kind === "sound") playEffect("juice");
        else if (event.kind === "goo") this.throwJuice(id, 1);
        else {
          const offset = this.buildings.offsetOf(id);
          const spout = {
            x: juicer.worldX + offset.x + JUICER_SPOUT.x,
            y: juicer.worldY + offset.y + JUICER_SPOUT.y,
          };
          this.giblets.throw(planGiblets(spout, event.amount, this.giblets.inAir));
        }
      }
      this.buildings.setAnimFrame(id, 0, blend.cell);
    }
  }

  /* ── A bank's balls ─────────────────────────────────────────────────── */

  /**
   * Throws a bank's resource balls from each harvester in `banked` to the
   * Town Hall (#208, `collectFx.ts`) and says what they carry per resource,
   * which `onLand` hears again share by share as they arrive, how many there
   * are, and the throw's number for {@link cancelBank}. Nothing is thrown with
   * no Town Hall on the yard, or for a harvester that is not drawn (stored in
   * the planner's drawer).
   */
  throwBank(
    banked: Readonly<Record<string, { resource: HarvestKey; amount: number }>>,
    onLand: LandListener,
  ): BankThrown {
    const drawn = (id: number): boolean => !this.stored.has(id) && !this.concealed.has(id);
    const at = (building: YardBuilding): { x: number; y: number } => {
      const offset = this.buildings.offsetOf(building.id);
      return { x: building.worldX + offset.x, y: building.worldY + offset.y };
    };
    const hall = this.yard?.buildings.find(
      (building) => building.type === TOWN_HALL_TYPE && drawn(building.id),
    );
    if (!hall) return { totals: {}, ends: {}, balls: 0, group: 0 };
    const sources: BankSource[] = [];
    for (const [id, { resource, amount }] of Object.entries(banked)) {
      const building = this.byId.get(Number(id));
      if (!building || !drawn(building.id)) continue;
      sources.push({ type: building.type, ...at(building), resource, amount });
    }
    const flights = planFlights(sources, at(hall));
    if (flights.length === 0) return { totals: {}, ends: {}, balls: 0, group: 0 };
    const group = this.collect.launch(flights, onLand);
    return { totals: flightTotals(flights), ends: flightEnds(flights), balls: flights.length, group };
  }

  /**
   * Throws a grant's resource balls (a claimed goal's reward, issue #227)
   * from `from`, a world point (under the Goals button), to the Town Hall:
   * the bank's balls (`throwBank`), each resource from the same point. Same
   * answer and same `cancelBank`; nothing is thrown with no Town Hall drawn.
   */
  throwGrant(
    amounts: Readonly<Partial<Record<HarvestKey, number>>>,
    from: { readonly x: number; readonly y: number },
    onLand: LandListener,
  ): BankThrown {
    const hall = this.yard?.buildings.find(
      (building) =>
        building.type === TOWN_HALL_TYPE && !this.stored.has(building.id) && !this.concealed.has(building.id),
    );
    if (!hall) return { totals: {}, ends: {}, balls: 0, group: 0 };
    const offset = this.buildings.offsetOf(hall.id);
    const sources: BankSource[] = [];
    for (const [resource, amount] of Object.entries(amounts) as [HarvestKey, number | undefined][]) {
      // A type no building has: the default spout, a little above the point.
      if (amount && amount > 0) sources.push({ type: 0, x: from.x, y: from.y, resource, amount });
    }
    const flights = planFlights(sources, { x: hall.worldX + offset.x, y: hall.worldY + offset.y });
    if (flights.length === 0) return { totals: {}, ends: {}, balls: 0, group: 0 };
    const group = this.collect.launch(flights, onLand);
    return { totals: flightTotals(flights), ends: flightEnds(flights), balls: flights.length, group };
  }

  /** Takes a throw's balls out of the air without landing them. */
  cancelBank(group: number): void {
    this.collect.cancel(group);
  }

  /** Lands every ball still in the air at once, handing over what they carry. */
  finishBank(): void {
    this.collect.finish();
  }

  /** Balls in the air. */
  get bankBallsFlying(): number {
    return this.collect.flying;
  }

  /* ── A live battle ──────────────────────────────────────────────────── */

  /**
   * The isometric building container with depth sorting switched on, for a
   * battle layer that wants its creeps interleaved with the buildings
   * (issue #32, WP5).
   *
   * Every building's `zIndex` is `depth * 8` (see `YardBuildings.resortByDepth`)
   * and its animation layers sit at the next few keys; a caller adds children
   * of its own and gives each a `zIndex` from `depthKey` of its ground point.
   * Pixi re-sorts the container on the frames a `zIndex` changes. The caller
   * owns what it adds and must remove it before the yard is torn down.
   * The read-only yard never asks for this, so its draw order is unchanged.
   */
  depthSortedLayer(): Container {
    this.buildings.resortByDepth();
    return this.buildings.tops;
  }

  /**
   * Stands a sprite among the buildings, depth-sorted by its `zIndex` (a
   * `creepZIndex`), until {@link leaveBuildings}: new monsters walking to
   * Housing (#272). Unlike {@link depthSortedLayer} it survives a redraw. The
   * caller owns the sprite.
   */
  standAmongBuildings(child: Container): void {
    this.buildings.addGuest(child);
  }

  /** Takes out a sprite {@link standAmongBuildings} put in, without destroying it. */
  leaveBuildings(child: Container): void {
    this.buildings.removeGuest(child);
  }

  /**
   * The container every building's shadow is drawn in, beneath all the
   * buildings, for a battle layer's flyer shadows (issue #78). Flash draws
   * both at `MAP.DEPTH_SHADOW`, so a wall block stands over a flyer's shadow.
   * The same ownership rule as `depthSortedLayer` applies.
   */
  groundShadowLayer(): Container {
    return this.buildings.shadows;
  }

  /**
   * Draws a building as battered as `fraction` of its health says, 1 being
   * untouched and 0 a ruin; see `YardBuildings.setDamage`.
   */
  setBuildingDamage(id: number, fraction: number): void {
    this.buildings.setDamage(id, fraction);
  }

  /**
   * Puts one of a building's animation layers on a cell: a tower's gun turned
   * toward its target (issue #67); see `YardBuildings.setAnimFrame`.
   */
  setAnimFrame(id: number, layerIndex: number, frame: number): void {
    this.buildings.setAnimFrame(id, layerIndex, frame);
  }

  /** Shows or hides one of a building's animation layers; see `YardBuildings.showAnim`. */
  showAnim(id: number, layerIndex: number, on: boolean): void {
    this.buildings.showAnim(id, layerIndex, on);
  }

  /** Shifts one of a building's animation layers: a gun's recoil; see `YardBuildings.nudgeAnim`. */
  nudgeAnim(id: number, layerIndex: number, dx: number, dy: number): void {
    this.buildings.nudgeAnim(id, layerIndex, dx, dy);
  }

  /** Copies of a building's pictures as drawn now; see `YardBuildings.picturesOf`. */
  picturesOf(id: number): Sprite[] {
    return this.buildings.picturesOf(id);
  }

  /** Draws a building this many world px from its place; 0, 0 puts it back. Drawing only. */
  nudgeBuilding(id: number, dx: number, dy: number): void {
    this.buildings.offsetBuilding(id, dx, dy);
  }

  /** Puts every building back where the save had it, in both views. */
  resetPlacements(): void {
    for (const id of this.byId.keys()) this.buildings.offsetBuilding(id, 0, 0);
    // Leaving the planner puts back what its drawer was holding: nothing the
    // player stored was ever applied, so the yard still has all of it.
    this.buildings.showAll();
    this.stored.clear();
    this.blueprint.reset();
    // What the viewer must not see stays unseen through the planner's exit.
    for (const id of this.concealed) this.applyHidden(id);
    this.buildings.resortByDepth();
    this.jobBars.reposition();
  }

  /**
   * The corners a footprint of `type` would have with its origin at `(x, y)`
   * yard units, in the active view: what the Planner's wall line outlines
   * Blocks that are not buildings yet with.
   */
  footprintCornersAt(type: number, x: number, y: number): Corners {
    const kind = this.yard?.kind ?? "main";
    if (this.currentView === YardView.BLUEPRINT) return rectCorners(tileRect(type, x, y, kind));
    const bounds = this.yard?.bounds;
    if (!bounds) return [];
    return footprintCorners(bounds, type, x, y, kind).map((point) => [point.x, point.y] as const);
  }

  /** A building's footprint corners where it is drawn now, in the active view. */
  cornersOf(id: number): Corners | null {
    if (this.stored.has(id) || this.concealed.has(id)) return null;
    if (this.currentView === YardView.BLUEPRINT) return this.blueprint.cornersOf(id);
    const shape = this.isoShapeOf(id);
    return shape ? diamondCorners(shape) : null;
  }

  /** The middle of a building's footprint where it is drawn now. */
  centreOf(id: number): Point | null {
    if (this.stored.has(id) || this.concealed.has(id)) return null;
    if (this.currentView === YardView.BLUEPRINT) return this.blueprint.centreOf(id);
    const shape = this.isoShapeOf(id);
    if (!shape) return null;
    return {
      x: shape.x + (shape.width - shape.height) / 2,
      y: shape.y + (shape.width + shape.height) / 4,
    };
  }

  /** The yard currently on screen. */
  get shown(): Yard | null {
    return this.yard;
  }

  /** The building under a world point in the active view, or null. */
  pick(worldX: number, worldY: number): YardBuilding | null {
    if (this.currentView === YardView.BLUEPRINT) return this.blueprint.pick(worldX, worldY);
    // A friend's wrench stands above its building, often over another one (#374).
    const wrenched = this.helpMarks.pick(worldX, worldY);
    const helped = wrenched === null ? undefined : this.byId.get(wrenched);
    return helped ?? this.buildings.pick(worldX, worldY);
  }

  /**
   * Whether a find under the pointer wins over the building there: the turkeys, drawn in front, and
   * the Christmas presents, which can stand mostly hidden behind a building that then took every
   * tap (report 133, 26 Dec 2026). With no worker free a present cannot be picked, so the building
   * under it still opens.
   */
  get findsOnTop(): boolean {
    if (this.turkeysOn) return true;
    return this.season === "christmas" && this.present !== null && !!this.yard && freeWorkers(this.yard) > 0;
  }

  /** The mushroom under a world point in the isometric yard, or null. */
  pickMushroom(worldX: number, worldY: number): YardMushroom | null {
    if (this.currentView !== YardView.ISO || !this.yard) return null;
    if (this.turkeysOn) return this.turkeys.at(worldX, worldY);
    return mushroomAt(this.yard.mushrooms, worldX, worldY);
  }

  /** A pick landed: at Thanksgiving its turkey hops up and fades, gold if it was golden. */
  pickedMushroom(spot: Pick<YardMushroom, "x" | "y">, golden: boolean): void {
    if (this.turkeysOn) this.turkeys.pop(spot, golden);
  }

  /** Starts or stops a mushroom's pick shake. Stopping puts it back where it stood. */
  shakeMushroom(spot: Pick<YardMushroom, "x" | "y">, on: boolean): void {
    // A turkey being picked stops and flaps instead.
    if (this.turkeysOn) {
      this.turkeys.hold(spot, on);
      return;
    }
    const key = mushroomKey(spot);
    if (on) {
      this.shaking.add(key);
      return;
    }
    this.shaking.delete(key);
    const sprite = this.mushroomSprites.get(key);
    const mushroom = this.yard?.mushrooms.find((one) => mushroomKey(one) === key);
    if (sprite && mushroom) sprite.position.set(mushroom.worldX, mushroom.worldY);
  }

  /**
   * Settles once this yard's pictures are in, or the wait for them gave up
   * ({@link sheetsAllowed}): for what else should not share the line with
   * them, such as a raid's sheets warmed on the yard.
   */
  get artIn(): Promise<void> {
    return this.sheetsAllowed;
  }

  /** Starts the waits that open {@link sheetsAllowed} if the pictures never all come. */
  private holdSheets(): void {
    if (this.sheetsOpen) return;
    this.sheetHold ??= setTimeout(() => this.openSheets(), SHEET_HOLD_MAX_MS);
    this.unwatchSheetArt ??= this.buildings.art.watch(() => this.restartSheetStall());
    this.restartSheetStall();
  }

  /** A building picture arrived (or failed): the stall wait starts again. */
  private restartSheetStall(): void {
    if (this.sheetsOpen) return;
    if (this.sheetStall !== null) clearTimeout(this.sheetStall);
    this.sheetStall = setTimeout(() => this.openSheets(), SHEET_STALL_MS);
  }

  /** Lets the creatures' sheets load, and the page's music; see {@link sheetsAllowed}. */
  private openSheets(): void {
    this.allowSheets();
    yardArtGate.open();
    if (this.sheetsOpen) return;
    this.sheetsOpen = true;
    if (this.sheetHold !== null) clearTimeout(this.sheetHold);
    if (this.sheetStall !== null) clearTimeout(this.sheetStall);
    this.sheetHold = null;
    this.sheetStall = null;
    this.unwatchSheetArt?.();
    this.unwatchSheetArt = null;
  }

  destroy(): void {
    this.destroyed = true;
    this.openSheets();
    this.unwatchSeason?.();
    this.unwatchSeason = null;
    this.unwatchFrost?.();
    this.unwatchFrost = null;
    this.endFrostFx();
    this.unwatchGround?.();
    this.unwatchGround = null;
    this.collect.destroy();
    this.giblets.destroy();
    this.blends.clear();
    this.magmaLast.clear();
    this.life.destroy();
    this.clearMushrooms();
    this.popping.clear();
    this.turkeys.destroy();
    this.dressUp.destroy();
    this.unwatchSnowQuality();
    this.unwatchWeather();
    this.unwatchSmooth();
    this.unwatchTake();
    this.ambient.destroy();
    this.stormGround?.destroy();
    this.stormGround = null;
    this.stormWash?.destroy();
    this.stormWash = null;
    this.snowfall.destroy();
    this.stormAir.destroy();
    this.presentGlows.destroy();
    this.planner.destroy();
    this.jobBars.destroy();
    this.hatchMarks.destroy();
    this.helpMarks.destroy();
    this.blueprint.destroy();
    this.upgradePreview.destroy();
    this.byId.clear();
    this.yard = null;
    this.buildings.destroy();
    this.atlas?.destroy();
    this.atlas = null;
    this.ground.destroy();
    this.root.destroy({ children: true });
  }

  /** Where a building's progress bar goes: over its middle, at the top of its art. */
  private jobBarAnchor(id: number): Point | null {
    if (this.stored.has(id) || this.concealed.has(id)) return null;
    const building = this.byId.get(id);
    const crown = this.buildings.crownOf(id);
    if (!building || crown === null) return null;
    return { x: building.centreX + this.buildings.offsetOf(id).x, y: crown };
  }

  /** Where a hatchery's number goes: a job bar's place, or above the bar when it has one. */
  private hatchMarkAnchor(id: number): Point | null {
    const anchor = this.jobBarAnchor(id);
    if (!anchor || !this.jobBars.ids.includes(id)) return anchor;
    return { x: anchor.x, y: anchor.y - JOB_BAR_CLEARANCE * jobBarScale(this.zoomLevel) };
  }

  /** The isometric footprint diamond where a building is currently drawn. */
  private isoShapeOf(id: number): Diamond | null {
    const building = this.byId.get(id);
    if (!building) return null;
    const offset = this.buildings.offsetOf(id);
    const [width, height] = building.footprint;
    return { x: building.worldX + offset.x, y: building.worldY + offset.y, width, height };
  }

  private drawChrome(): void {
    this.chrome.clear();

    // The hover outline is suppressed on the selected building, so the two do
    // not stack into a brighter, heavier shape than either on its own.
    if (this.hovered && this.hovered.id !== this.selected?.id) {
      const corners = this.cornersOf(this.hovered.id);
      if (corners) {
        this.chrome
          .poly(flatten(corners))
          .fill({ color: 0xffffff, alpha: 0.12 })
          .stroke({ width: 2, color: 0xffffff, alpha: 0.5 });
      }
    }

    // The Hatch tab's chosen hatchery (#268) wears the window's cyan, heavier
    // than the selection, which steps aside when it is the same building.
    const chosen = this.plannerVisuals ? null : (this.hatchMarks.current?.chosen ?? null);
    if (chosen !== null) {
      const corners = this.cornersOf(chosen);
      if (corners) {
        this.chrome
          .poly(flatten(corners))
          .fill({ color: CHOSEN_FILL, alpha: 0.16 })
          .stroke({ width: 4, color: CHOSEN_FILL, alpha: 1 });
      }
    }

    // A building under its upgrade preview wears the preview's own blue diamond instead (the isometric view only:
    // the blueprint hides the preview, and keeps the selection's outline).
    const previewed = this.currentView === YardView.ISO ? this.upgradePreview.buildingId : null;
    if (this.selected && !this.plannerVisuals && this.selected.id !== chosen && this.selected.id !== previewed) {
      const corners = this.cornersOf(this.selected.id);
      if (corners) {
        this.chrome
          .poly(flatten(corners))
          .fill({ color: 0x7ec8ff, alpha: 0.16 })
          .stroke({ width: 3, color: 0x7ec8ff, alpha: 0.95 });
      }
    }
  }

  /** Swaps every mushroom sprite's picture for the season's, where they stand. */
  private redrawMushrooms(): void {
    const atlas = this.atlas;
    if (!atlas || !this.yard) return;
    for (const mushroom of this.yard.mushrooms) {
      const sprite = this.mushroomSprites.get(mushroomKey(mushroom));
      if (sprite) this.dressMushroom(sprite, mushroom.variant, atlas);
    }
  }

  /**
   * Gives a mushroom's sprite its picture, standing on its spot: the Halloween
   * pumpkin or the Christmas present in season, else its painted mushroom (`mushroomArt.ts`), else,
   * until that arrives or if it never does, the drawn glyph.
   */
  private dressMushroom(sprite: Sprite, variant: number, atlas: YardArtAtlas): void {
    const pumpkin = this.season === "halloween" ? this.pumpkin : null;
    const present = this.season === "christmas" ? this.present : null;
    const painted = this.mushroomArt?.[mushroomArtIndex(variant)] ?? null;
    if (pumpkin) {
      sprite.texture = pumpkin;
      sprite.anchor.set(0.5, PUMPKIN_BASE);
    } else if (present) {
      sprite.texture = present;
      sprite.anchor.set(0.5, presentPicture().base);
    } else if (painted) {
      sprite.texture = painted;
      const anchor = mushroomAnchor(mushroomPictureFor(variant), painted.width, painted.height);
      sprite.anchor.set(anchor.x, anchor.y);
    } else {
      // The glyph's stalk foot.
      sprite.texture = atlas.mushroom;
      sprite.anchor.set(0.5, 0.85);
    }
    sprite.scale.set(this.mushroomSize());
  }

  /** How big a mushroom sprite stands at rest: the Halloween pumpkin a bit bigger. */
  private mushroomSize(): number {
    if (this.season === "christmas" && this.present) return PRESENT_SCALE;
    return this.season === "halloween" && this.pumpkin ? PUMPKIN_SCALE : 1;
  }

  private clearMushrooms(): void {
    for (const sprite of this.mushroomSprites.values()) {
      this.buildings.removeGuest(sprite);
      sprite.destroy();
    }
    this.mushroomSprites.clear();
    this.presentGlows.clear();
  }

  /** Moves every pop on by `deltaSeconds` and scales its mushroom (`mushroomPop.ts`). */
  private popMushrooms(deltaSeconds: number): void {
    for (const [key, elapsed] of this.popping) {
      const now = elapsed + deltaSeconds;
      this.mushroomSprites.get(key)?.scale.set(mushroomPopScale(now) * this.mushroomSize());
      this.presentGlows.scale(key, mushroomPopScale(now));
      if (now >= MUSHROOM_POP_SECONDS) this.popping.delete(key);
      else this.popping.set(key, now);
    }
  }

  /**
   * One frame of every pick shake: the mushroom jumps up to 2 px from where
   * it stands, as `BMUSHROOM.HasWorker` jittered it (`client/scripts/BMUSHROOM.as:76-81`).
   * A shaking mushroom a redraw removed is simply not found.
   */
  private shakeMushrooms(): void {
    if (this.shaking.size === 0 || !this.yard) return;
    for (const mushroom of this.yard.mushrooms) {
      const key = mushroomKey(mushroom);
      if (!this.shaking.has(key)) continue;
      this.mushroomSprites
        .get(key)
        ?.position.set(
          mushroom.worldX - 2 + Math.random() * 4,
          mushroom.worldY - 2 + Math.random() * 4,
        );
    }
  }

  /* ── The yard picture (owner, 2026-11-11) ───────────────────────────── */

  /**
   * Draws the whole isometric yard into a picture to share, whichever view is
   * showing: every building on the plot in frame and centred (`snapshotFrame`), and no
   * trap in any form. The traps are concealed the way an enemy's are, so no
   * sprite, shadow, strip or tile of one is drawn, and they are left out of
   * the framing; only the ground, the shadows and the buildings are drawn, so
   * no range disc, footprint, outline, badge, bar or planner mark is either.
   * Everything is put back before this returns, so the screen never shows it.
   *
   * Returns the picture at about `size` (the caption and the exact size are
   * `snapshotPicture.ts`'s), or null before the yard is drawn or if the
   * graphics card would not give it.
   */
  snapshot(size: SnapshotSize = SNAPSHOT_SIZE): HTMLCanvasElement | null {
    const pixi = this.pixi;
    const yard = this.yard;
    if (!pixi || !yard) return null;
    const traps = snapshotHiddenIds(yard.buildings).filter((id) => !this.concealed.has(id));
    const shown = this.root.children.map((child) => [child, child.visible] as const);
    const wasGroup = this.root.isRenderGroup;
    // The picture shows the yard as built: a building under its upgrade preview is drawn whole.
    const faded = this.buildings.fadedId;
    try {
      this.buildings.setFaded(null);
      for (const id of traps) this.setConcealed(id, true);
      // Every building drawn, not only those on screen.
      this.buildings.draw(EVERYWHERE, 0, this.work?.now() ?? 0);
      const keep = new Set<Container>([this.ground.root, this.buildings.shadows, this.buildings.runes, this.buildings.tops]);
      for (const child of this.root.children) child.visible = keep.has(child);
      // A decoration far out on the grass would shrink the yard to a speck: only what is on the plot sets the frame.
      const { yardWidth, yardHeight } = yard.bounds;
      const farOut = (one: YardBuilding): boolean =>
        isDecoration(one.type) && (Math.abs(one.x) > yardWidth / 2 || Math.abs(one.y) > yardHeight / 2);
      const { frame, scale } = snapshotFrame(unionRect(this.buildings.drawnBoxes(farOut)), yardFitRect(yard.bounds), size);
      const picture = pixi.extract.canvas({
        target: this.root,
        frame: new Rectangle(frame.x, frame.y, frame.width, frame.height),
        resolution: scale,
        clearColor: SNAPSHOT_BACKGROUND,
      });
      return picture instanceof HTMLCanvasElement && picture.width > 0 && picture.height > 0 ? picture : null;
    } catch (caught) {
      console.warn("The yard picture could not be drawn.", caught);
      return null;
    } finally {
      for (const [child, visible] of shown) child.visible = visible;
      for (const id of traps) this.setConcealed(id, false);
      this.buildings.setFaded(faded);
      // Drawing a container on its own makes it a render group; the yard was not one.
      if (!wasGroup && this.root.isRenderGroup) this.root.disableRenderGroup();
      // The next frame culls to the screen again; until then, the screen as it was.
      if (this.currentView === YardView.ISO && this.lastVisible) {
        this.buildings.draw(this.lastVisible, 0, this.work?.now() ?? 0);
      }
    }
  }

  /* ── A live battle: hit flash (#63) ─────────────────────────────────── */

  /** Lights a building up for the frames after a monster strikes it; see `YardBuildings.setFlash`. */
  flashBuilding(id: number, on: boolean): void {
    this.buildings.setFlash(id, on);
  }

  /** Draws a tower frozen solid by Krampus (beta 10), or puts it back; see `YardBuildings.setFrozen`. */
  frostBuilding(id: number, on: boolean): void {
    this.buildings.setFrozen(id, on);
  }

  /** Where a building's picture stands, for the Goo Jam's goo; see `YardBuildings.pictureSpot`. */
  pictureSpot(id: number): { readonly box: Rect; readonly depth: number } | null {
    return this.buildings.pictureSpot(id);
  }

  /**
   * Lights a building up, or puts it back, for the drop an armed bomb or the
   * bucket would make (#88); see `YardBuildings.setHighlight`. The isometric
   * view only: the blueprint has no building art to light.
   */
  highlightBuilding(id: number, on: boolean): void {
    this.buildings.setHighlight(id, on);
  }
}

/**
 * The Halloween yard pumpkin: the small pumpkin decoration's top picture
 * (25 x 22), drawn at `PUMPKIN_SCALE` so it reads a little bigger than the
 * mushroom glyph (owner's call, 20 Oct 2026). `PUMPKIN_BASE` is where its
 * bottom sits, as a fraction of its height; scaling keeps it on the ground.
 */
/** No building lit for a visitor: what `setHelpLit` is handed off a visit. */
const NO_HELP_LIT: ReadonlyMap<number, number> = new Map();

/**
 * The storm's ground (patch 11.6, `coverGround`). Beta 11 faded a whole second ground in, and as
 * its fill, tiles and edges each took the fade, they stacked: at a fade of a the yard showed about
 * 1 - (1 - a)^4 of snow (measured on the screen: 0.58-0.70 at a = 0.22, 0.93+ at a = 0.5). The wash
 * follows that curve, in the snow ground's own average colour (its four painted layers,
 * `assets/yardbg/snow`, 138/156/179), so the yard whitens at beta 11's pace, flat where beta 11
 * had the snow's grain; at {@link STORM_SNOW_AT} the snow ground itself takes over, as it was.
 */
const STORM_SNOW_AT = 0.5;
const STORM_WASH_LAYERS = 4;
const STORM_WASH_COLOUR = 0x8a9cb3;


/** A world rectangle every building is inside: the yard picture culls nothing. */
const EVERYWHERE: Rect = { x: -1e7, y: -1e7, width: 2e7, height: 2e7 };

const PUMPKIN_ART = artUrl("/assets/buildings/decorations/pumpkins/top.png");
const PUMPKIN_BASE = 0.9;
const PUMPKIN_SCALE = 1.3;

/**
 * The longest the creatures' sheets wait for the building pictures, in
 * milliseconds: a building picture that never answers must not keep the
 * yard empty of monsters. On Slow 4G a Modern yard's pictures took about
 * 45 s before beta 9.
 */
const SHEET_HOLD_MAX_MS = 60_000;

/**
 * How long the sheets wait with no building picture arriving before they
 * stop waiting: a picture still coming moves at least this often on any line
 * the yard can be played on.
 */
const SHEET_STALL_MS = 10_000;

/** How far a hatchery's number is raised over a job bar and its time, world pixels at zoom 1. */
const JOB_BAR_CLEARANCE = BAR_HEIGHT + 22;

/** Corners as the flat point list `Graphics.poly` wants. */
const flatten = (corners: Corners): number[] => corners.flatMap(([x, y]) => [x, y]);

/** `?snow=0` (or `off`) on the page's address: no falling snow, to time frames with and without it. Read once. */
let snowOff: boolean | null = null;
const snowSwitchedOff = (): boolean => {
  if (snowOff === null) {
    const asked = typeof location === "undefined" ? null : new URLSearchParams(location.search).get("snow");
    snowOff = asked === "0" || asked === "off";
  }
  return snowOff;
};

/** A frost raid's snow sweeping in, or thawing away (`YardRenderer.setFrostSnow`). */
interface FrostSweep {
  readonly kind: "in" | "thaw";
  /** The ground as it was (the sweep) or the snow (the thaw), over the new ground. */
  readonly veil: YardGround;
  /** The sweep's front: the veil is masked to what it has not crossed yet. */
  readonly mask: Graphics | null;
  /** The mist band riding the front, on the ground under the buildings. */
  readonly mist: Sprite | null;
  /** A fade, not a front: the thaw, and the sweep on Low. */
  readonly fade: boolean;
  /** Seconds ({@link frostClock}) the wait began, then the sweep or thaw. */
  since: number;
  started: boolean;
}

/** Seconds on the page's clock, for the sweep and the thaw. */
const frostClock = (): number => performance.now() / 1000;

let frostMist: Texture | null = null;

/**
 * The sweep's mist band: a soft white stripe, clear at both edges, drawn
 * once on a small canvas (nothing downloaded) and stretched along the front.
 */
const frostMistTexture = (): Texture => {
  if (frostMist && !frostMist.destroyed) return frostMist;
  const canvas = document.createElement("canvas");
  canvas.width = 8;
  canvas.height = 128;
  const context = canvas.getContext("2d");
  if (context) {
    const gradient = context.createLinearGradient(0, 0, 0, canvas.height);
    gradient.addColorStop(0, "rgba(220, 240, 255, 0)");
    gradient.addColorStop(0.35, "rgba(225, 242, 255, 0.55)");
    gradient.addColorStop(0.5, "rgba(240, 250, 255, 0.9)");
    gradient.addColorStop(0.65, "rgba(225, 242, 255, 0.55)");
    gradient.addColorStop(1, "rgba(220, 240, 255, 0)");
    context.fillStyle = gradient;
    context.fillRect(0, 0, canvas.width, canvas.height);
  }
  frostMist = Texture.from(canvas);
  return frostMist;
};
