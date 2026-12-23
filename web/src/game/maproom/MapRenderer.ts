import { AlphaFilter, Container, Graphics, type Renderer } from "pixi.js";
import { AREA_ZONE_SIZE, MAX_TEXT_OBJECTS, WATER_MAX_HEIGHT } from "@/config";
import { mapRoomGrid, type OffsetCell } from "@/game/HexGrid";
import { HOVER_COLOUR, SELECT_COLOUR, type CellFriend, type MapViewerContext } from "./cellVisuals";
import { NO_FILTER, sameFilter, type MapFilter } from "./mapFilter";
import {
  CHUNK_TTL_MS,
  MAX_RESIDENT_CHUNKS,
  ChunkResidency,
  chunksForRange,
} from "./chunks";
import type { RangeSource } from "./attackRange";
import { TextPool } from "./LabelLayer";
import { LodTier, sameView, tierForZoom, viewFor } from "./lod";
import { MapAtlas } from "./mapAtlas";
import { MapChunk, TextLevel, type ChunkView } from "./MapChunk";
import { MarkerFilter, type Projector } from "./markerPins";
import type { BorderLayer } from "./painted/BorderLayer";
import type { CloudLayer } from "./painted/CloudLayer";
import type { PaintedGround } from "./painted/PaintedGround";
import type { PaintedPrograms } from "./painted/paintedLook";
import type { ProgramWarmer } from "./painted/shaderWarmup";
import { BuildingAvatars } from "./buildingAvatars";
import { cellLift, liftCorners, setFlatGround } from "./ground";
import { GroundArt } from "./groundArt";
import { LiveMap } from "./live/LiveMap";
import { CellRings } from "./live/CellRings";
import { CONSTRUCTION_BADGE_URL, IDLE_HELPER_URL, MapPicture } from "./mapPicture";
import { AllianceRoster, MapShields, type MapAlliance } from "./mapAlliances";
import { friendMarkOf, friendMarksKey } from "@/game/friends/friendMarks";
import { friendsStore } from "@/game/friends/friendsStore";
import { RangeOverlay } from "./RangeOverlay";
import type { Sight } from "./Sight";
import { TerrainRaster } from "./TerrainRaster";
import { TribeAvatars } from "./tribeAvatars";
import { MR2_PAINTED, MR2_PAINTED_ART, MR2_PAINTED_CODE, MR2_PAINTED_FAILED, markOnce, timeSpan } from "./openMarks";
import { classicLook } from "@/game/classicLook";
import { onQualityChange, ownQuality, quality, setMapQualityCap, type Quality } from "@/game/quality";
import { FOG_COLOUR, setFogUnderCloud } from "./cellVisuals";
import { isFogCell, type FogCell, type MapCell, type PlayerCell } from "@/api/types";
import type { ZoneRecord, ZoneStore } from "./ZoneStore";
import { LapCopies } from "./lapCopies";
import { lapOffset, lapsIn } from "./wrap";
import { zoneAcross, type CellRange } from "./zones";
import { setRegionRenderer } from "./regionUpload";
import type { GroundData } from "./painted/GroundData";
import type * as PaintedLookNamespace from "./painted/paintedLook";
import {
  HIDDEN,
  markPreparedThisPage,
  pendingShows,
  PrepareTracker,
  preparedThisPage,
  prepareShows,
  StallGuard,
  type PrepareState,
} from "./prepareProgress";
import { prewarmStatus } from "./mr2Prewarm";
import { MOVING_MS, notePrepareFinished, notePrepareStalled } from "./prepareRescue";
import { lastLinkErrors } from "./painted/shaderWarmup";
import { reportGraphicsProblem } from "@/game/graphicsLog";
import { reportCaughtErrorNow, reportCaughtInfoNow } from "@/game/bugReport/errorReporter";

type PaintedLookModule = typeof PaintedLookNamespace;

/**
 * Chunks built in one frame.
 *
 * A pan crosses a chunk boundary about twice a second, bringing three or four
 * chunks with it, so two a frame keeps up with any plausible drag. Pulling back
 * to the far tier asks for sixty at once; those arrive over the next half
 * second, and until they do the raster shows through underneath rather than a
 * hole.
 */
const MAX_BUILDS_PER_FRAME = 2;

/** Eviction is housekeeping; nothing about the answer is urgent. */
const SWEEP_INTERVAL_MS = 2_000;

/** How long the painted look's art gets to draw before more programs compile; and the longest wait for it. */
const ART_DRAWN_MS = 500;
const ART_WAIT_MS = 15_000;

/** The portraits and town halls arrived once this page (`MapRenderer.loadMarkerPictures`). */
let markerPicturesArrived = false;

/**
 * Draws the map.
 *
 * Two levels of detail, chosen by zoom: a single stretched texture for the
 * whole world (TerrainRaster) and, above the hex threshold, chunks of sprites
 * over the top of it.
 *
 * A chunk is one server zone, ten cells square, built once from the shared
 * texture atlas. Panning therefore does no geometry work at all: the visible
 * set of chunks changes, their parent's transform moves, and that is the whole
 * frame. A zone arriving marks its own chunk dirty and nothing else. Changing
 * zoom within the chunked tiers toggles layer visibility and, across a tier
 * boundary, swaps the outline texture — it never rebuilds.
 */
export class MapRenderer {
  /**
   * A render group, so moving the camera is one matrix update rather than a
   * walk over every sprite in every chunk.
   */
  readonly root = new Container({ isRenderGroup: true });

  private readonly raster = new TerrainRaster();
  /**
   * Every chunk's ground tiles, painted in Flash's order (`ground.ts`
   * `paintOrder`), so a cell's cliff goes under the faces in front of it
   * whichever chunk those belong to.
   */
  private readonly ground = new Container({ sortableChildren: true });
  private readonly world = new Container();
  /** Every chunk's badges, markers and plates, over every chunk's ground. */
  private readonly worldTop = new Container();
  private readonly highlight = new Graphics();
  /** The live map's growing rings on cells that just changed (beta 9), over the selection outline. */
  readonly rings = new CellRings((col, row) => this.liftAt(col, row));
  /** The outlines and the rings on every lap in view (`wrap.ts`). */
  private readonly outlineLaps = [this.highlight, this.rings.graphics].map(
    (layer) => new LapCopies((index) => (index === 0 ? layer : new Graphics(layer.context))),
  );
  /**
   * The upright marker layer for the tilted map (`markerPins.ts`): while the
   * tilt is on, `world` and `worldTop` leave `root` (so they are not drawn
   * into the warped picture) and live here, in screen pixels, over it. The
   * scene puts this on the stage above the tilted picture. Empty when flat.
   * Its own render group, so markers coming on and off screen as the map
   * pans rebuild only this layer's draw list, not the whole stage's.
   */
  readonly markers = new Container({ isRenderGroup: true });
  /** How the markers stand on the tilted screen, or null on the flat map. */
  private projector: Projector | null = null;
  private projectorKey = "";
  /** The player's attack range (#177), over the cells and under the highlight. */
  private readonly range = new RangeOverlay();

  private readonly pool = new TextPool();
  /**
   * The tribe portraits, shared by every chunk.
   *
   * Owned here rather than by the atlas because it is fetched over the
   * network: the atlas is baked synchronously from a live renderer, this
   * arrives whenever it arrives, and the map has to look right in between.
   */
  private readonly avatars = new TribeAvatars();
  /** The Town Hall and outpost pictures a player cell wears (#334), fetched the same way. */
  private readonly buildings = new BuildingAvatars();
  /** Flash's ground tiles, fetched the same way; flat hexes until they land. */
  private readonly groundArt = new GroundArt();
  private readonly constructionBadge = new MapPicture(CONSTRUCTION_BADGE_URL);
  private readonly idleHelper = new MapPicture(IDLE_HELPER_URL, true);
  /** The alliances owning cells on the map (beta 7): a cell's `aid` to its name and shield. */
  private readonly alliances = new AllianceRoster();
  /** Their shields' pictures, fetched as plates need them; the plates redraw as each lands. */
  private readonly shields = new MapShields(() => this.rebuildAll());
  private readonly allianceOf = (id: number): MapAlliance | undefined => this.alliances.get(id);
  /** `friendMarksKey()` when the chunks were last told who is a friend; they rebuild only when it changes. */
  private friendsKey = "";
  private stopFriends: (() => void) | null = null;
  /** The living map (water, clouds, birds): its own layers, told when chunks come and go. */
  private readonly live = new LiveMap(this.ground, () => this.rebuildAll());
  private readonly chunks = new Map<number, MapChunk>();
  private readonly residency = new ChunkResidency({
    ttlMs: CHUNK_TTL_MS,
    maxResident: MAX_RESIDENT_CHUNKS,
  });
  /** Chunks whose zone has been refetched since they were built. */
  private readonly dirty = new Set<number>();

  private atlas: MapAtlas | null = null;
  /** Map Room 2's painted look (`painted/`, MR2_PAINTED_MAP), in place of the tiles; null when off. */
  private painted: PaintedGround | null = null;
  /** The glowing borders round players' land (plan step 8); with the painted look only. */
  private borders: BorderLayer | null = null;
  /** The painted fog (plan step 9): cloud over every cell outside the player's sight; with the painted look only. */
  private clouds: CloudLayer | null = null;
  /**
   * Whether the last `draw` changed the picture in a way Pixi's change lists miss: a painted
   * animation stepped (a shader uniform) or new pixels went into a texture (the far raster, the
   * ground's data). A tilted view must then redraw its picture (`TiltView.invalidate`), and the
   * stage must be drawn (`MapRoom2Scene`'s render gate).
   */
  paintedStepped = false;
  private webGL2 = false;
  /** The live renderer (attach), which the painted look's sprite placement pass draws with. */
  private renderer: Renderer | null = null;
  /** The map's WebGL2 context, where the painted look's shaders are compiled ahead (`shaderWarmup.ts`). */
  private gl: WebGL2RenderingContext | null = null;
  /**
   * The flat map's painted ground drawn at a lower resolution (`setGroundResolution`): the pass that
   * does it, and the ground and resolution it was put on; null at the screen's own.
   */
  private groundFilter: AlphaFilter | null = null;
  private groundLowered: { mesh: Container; resolution: number } | null = null;
  /** Whether the painted look is asked for (`setPaintedMap`); it shows once its code and shaders are ready. */
  private paintedWanted = false;
  /**
   * The painted look's code (fetched on first use, `painted/paintedLook.ts`) and which of its
   * shaders compiled; null until both are known.
   */
  private paintedKit: { look: PaintedLookModule; programs: PaintedPrograms } | null = null;
  /** Fetching the code and compiling the shaders, while it runs. */
  private paintedPreparing: Promise<void> | null = null;
  /** The painted look cannot show on this open (no WebGL2, its code or its ground shader failed). */
  private paintedBroken = false;
  /** Its first ground programs failed to compile (not its code failing to arrive): the graphics, not the line (patch 9.3). */
  private paintedShaderFailed = false;
  /**
   * The "Preparing map" bar's tracker (`prepareProgress.ts`), from when the look's code arrives;
   * `level` is the Quality its programs were last listed for, `since` when it began.
   */
  private preparing: { tracker: PrepareTracker; look: PaintedLookModule; warmer: ProgramWarmer; level: Quality } | null = null;
  /**
   * The loading screen is done for this open (the full look came in, nothing was left to compile, or
   * it stalled): it does not come back, and a Quality change later waits with the Low look instead.
   */
  private prepareFinished = false;
  /** What the loading screen was last told when it finished (100%, or where it stalled). */
  private prepareEnd: PrepareState = HIDDEN;
  /** When the map first asked for the loading screen's state (its open). */
  private prepareFrom: number | null = null;
  /** Fades the loading screen if its progress stands still too long (`STALL_MS`). */
  private readonly prepareStall = new StallGuard();
  /** The loading card showed on this open (its mark is kept, `prepareRescue.ts`), and the last state it was given. */
  private prepareShown = false;
  private prepareLast: PrepareState = HIDDEN;
  /**
   * Runs the stall guard once a second while the card is up, as well as with the frames: where the
   * look's compile stops the page drawing (bug report 72), the guard and its report still come.
   */
  private prepareTimer: ReturnType<typeof setInterval> | null = null;
  /**
   * Told when the loading screen is done for this open (patch 9.3), however it ended: the stall
   * guard's timer and a lost context end it between frames, or with no frames at all, and the card
   * must still go (the scene's frame loop was the only one that told it before).
   */
  onPrepareEnd: ((state: PrepareState) => void) | null = null;
  /** Stops listening to the canvas's `webglcontextlost`. */
  private stopContextWatch: (() => void) | null = null;
  /** What the last `webglcontextlost` event said (`statusMessage`), for the stall's report; "" for nothing. */
  private lostStatus = "";
  /** Classic on High: which cells are fog, for `clouds`; the painted look keeps its own in `painted`. */
  private classicFog: GroundData | null = null;
  private classicFogPreparing = false;
  private stopQuality: (() => void) | null = null;
  private destroyed = false;

  private lastRange: CellRange | null = null;
  private lastTier: LodTier | null = null;
  private lastView: ChunkView | null = null;
  private lastZoom = 0;
  private visibleIds: number[] = [];
  /** Set when a frame ran out of build budget, so the next frame continues. */
  private backlog = false;
  private lastSweepMs = 0;
  private buildMs = 0;

  private hovered: OffsetCell | null = null;
  private selected: OffsetCell | null = null;
  /** Move mode's outlines (beta 9 #7): the yard the move started from, and the yards ticked. */
  private marks: readonly MapMark[] = [];

  /** The viewer's own alliance id (#334), or null; drives the "your alliance" plate colour. */
  private myAlliance: number | null = null;
  /** The active kit filter (#334). */
  private filter: MapFilter = NO_FILTER;

  /**
   * A friend's cell (beta 7): the shared friends list once loaded, fresher after
   * a pin or a removal than the cell's own `fr` / `fp`, else those flags. No
   * request per base.
   */
  private readonly friendMark = (cell: PlayerCell): CellFriend =>
    friendMarkOf(cell.uid, { friend: cell.fr === 1, pinned: cell.fp === 1 }) ?? "none";

  constructor(
    private readonly store: ZoneStore,
    /** The fog of war sight (#331): a long-lived 1:1 dependency, like `store`. */
    private readonly sight: Sight,
  ) {
    this.ground.interactiveChildren = false;
    this.world.interactiveChildren = false;
    this.worldTop.interactiveChildren = false;
    this.markers.interactiveChildren = false;
    this.markers.eventMode = "none";
    this.range.liftOf = this.liftAt;
    // The raster stays under the chunks at every tier, so a chunk that has not
    // been built yet shows the world at one texel per cell instead of nothing.
    this.root.addChild(
      this.raster.laps.container,
      this.ground,
      this.world,
      this.range.container,
      this.worldTop,
      this.live.overlay,
      this.outlineLaps[0]!.container,
      // Over the selection's outline (neon r1: under it the ring vanished), and last, so the tilt's
      // marker swap (`setMarkerProjector`) still puts every layer back in its order.
      this.outlineLaps[1]!.container,
    );
    this.friendsKey = friendMarksKey();
    this.stopFriends = friendsStore.subscribe(() => {
      const key = friendMarksKey();
      if (key === this.friendsKey) return;
      this.friendsKey = key;
      // The painted borders colour friends too: worked out again from the zones already here.
      this.borders?.setFriendMark(this.friendMark, this.store.loadedZoneRefs());
      this.rebuildAll();
    });
  }

  /**
   * Stands the markers upright on the tilted screen (`project` from
   * `markerPins.uprightProjector`, `key` naming the camera and tilt it was
   * made for), or puts them back into the flat map for null. Cheap to call
   * every frame: chunks re-place only when the key or their markers changed.
   */
  setMarkerProjector(project: Projector | null, key: string): void {
    const tilted = project !== null;
    const wasTilted = this.projector !== null;
    // The flat map stays exactly as it always was: nothing to do.
    if (!tilted && !wasTilted) return;
    if (tilted !== wasTilted) {
      if (tilted) {
        this.markers.addChild(this.world, this.worldTop);
      } else {
        // Back in the flat map's order: over the ground (and the borders), and the badges over the range.
        this.root.addChildAt(this.world, this.root.getChildIndex(this.range.container));
        this.root.addChildAt(this.worldTop, this.root.getChildIndex(this.range.container) + 1);
      }
    }
    this.projector = project;
    this.projectorKey = key;
    this.placeMarkers();
  }

  /**
   * The markers map pin clustering leaves out (`cluster/`): the cells a plaque or crest stands for,
   * and the camps when zoomed out. Shared by every chunk.
   */
  readonly markerFilter = new MarkerFilter();
  private quietBorders: readonly number[] = [];
  private groupBorders = false;
  /** A border uniform changed: the painted picture must draw again. */
  private bordersRestyled = false;
  private cellsChanged = 0;

  /** Goes up whenever what the cells show may have changed (a zone, the alliance, the kit filter, friends). */
  get cellsVersion(): number {
    return this.cellsChanged;
  }

  /** Who is looking, for working out each cell's relation as the chunks do. */
  get viewerContext(): MapViewerContext {
    return {
      myAlliance: this.myAlliance,
      filter: this.filter,
      sight: this.sight,
      friendMark: this.friendMark,
      allianceOf: this.allianceOf,
    };
  }

  /** Markers really drawn on screen (not left out, not hidden by a layer), for the speed readout. */
  get drawnMarkerCount(): number {
    let count = 0;
    for (const id of this.visibleIds) {
      const chunk = this.chunks.get(id);
      if (chunk?.container.visible) count += chunk.pins.drawnCount;
    }
    return count;
  }

  /**
   * The cells under a map pin clustering plaque draw no relation border (painted map and tile map
   * alike), so the empty outlines of merged outposts do not crowd the zoomed-out map.
   */
  /**
   * Alliance and neutral borders as one outline round each group of joined tiles (map pin
   * clustering zoomed out): the painted borders' group sides, the tile map's chunk outlines.
   */
  setGroupBorders(on: boolean): void {
    this.groupBorders = on;
    this.markerFilter.setGroupBorders(on);
    if (this.borders?.setGroupOutlines(on)) this.bordersRestyled = true;
  }

  setQuietBorders(keys: readonly number[]): void {
    this.quietBorders = keys;
    this.markerFilter.setQuiet(keys);
    this.borders?.setQuiet(keys);
  }

  /** Applies the marker filter to the chunks on screen; does nothing while it is unchanged. */
  private filterMarkers(): void {
    for (const id of this.visibleIds) this.chunks.get(id)?.applyFilter(this.markerFilter);
  }

  /** How many markers the chunks on screen carry, for the speed readout. */
  get markerCount(): number {
    let count = 0;
    for (const id of this.visibleIds) count += this.chunks.get(id)?.pins.size ?? 0;
    return count;
  }

  /** Places the markers of every chunk on screen for the current projector. */
  private placeMarkers(): void {
    if (!this.projector) {
      // Chunks that stood on the tilted screen go back, once; the rest are untouched.
      for (const chunk of this.chunks.values()) if (chunk.pins.tilted) chunk.stand(null, "");
      return;
    }
    for (const id of this.visibleIds) {
      const chunk = this.chunks.get(id);
      chunk?.applyFilter(this.markerFilter);
      chunk?.stand(this.projector, this.projectorKey);
    }
  }

  /** How long the last chunk build took, in milliseconds. */
  get lastBuildMs(): number {
    return this.buildMs;
  }

  /**
   * Fetches the tribe portraits and the players' critters and puts them on
   * the map.
   *
   * Until the portraits land the camps wear their tent glyphs, and the players'
   * markers their plain ring, which is also where they stay if the art cannot
   * be fetched. Chunks built in the meantime hold no picture sprites, so they
   * are marked dirty and rebuilt as each set lands; that is at most a
   * screenful, and only ever on the first visit to the map.
   */
  async loadPictures(): Promise<void> {
    await Promise.all([this.loadGroundPictures(), this.loadMarkerPictures()]);
  }

  /** The ground's own pictures and the small badges: wanted from the first frame. */
  async loadGroundPictures(): Promise<void> {
    await Promise.all([
      this.groundArt.load().then((ok) => ok && this.rebuildAll()),
      this.constructionBadge.load().then((ok) => ok && this.rebuildAll()),
      classicLook() ? this.idleHelper.load().then((ok) => ok && this.rebuildAll()) : null,
    ]);
  }

  /**
   * The players' and tribes' portraits and the town halls: the scene starts them once the map's
   * first zones are in on a first open (MR2 open speed, 7 Nov 2026), so they do not crowd the
   * `getarea` answers on a slow line. Idempotent.
   */
  async loadMarkerPictures(): Promise<void> {
    const rebuildIf = (ok: boolean): boolean => {
      if (ok) this.rebuildAll();
      return ok;
    };
    const [avatars, buildings] = await Promise.all([this.avatars.load().then(rebuildIf), this.buildings.load().then(rebuildIf)]);
    if (avatars && buildings) markerPicturesArrived = true;
  }

  /** Whether the marker pictures arrived on an earlier open this page, so they come from memory. */
  static get markerPicturesKnown(): boolean {
    return markerPicturesArrived;
  }

  private rebuildAll(): void {
    this.cellsChanged++;
    for (const id of this.chunks.keys()) this.dirty.add(id);
  }

  /** Sets the viewer's own alliance id (#334) and rebuilds every chunk if it changed. */
  setMyAlliance(id: number | null): void {
    if (id === this.myAlliance) return;
    this.myAlliance = id;
    this.borders?.setMyAlliance(id, this.store.loadedZoneRefs());
    this.rebuildAll();
  }

  /** Takes in a `/getarea` answer's alliance roster (beta 7); redraws when a shield or name changed. */
  setAllianceRoster(roster: readonly MapAlliance[]): void {
    if (this.alliances.merge(roster)) this.rebuildAll();
  }

  /** The viewer's own alliance id, or null (the last `/getarea` answer's `myalliance`). */
  get myAllianceId(): number | null {
    return this.myAlliance;
  }

  /** The alliance a cell's `aid` names, for its popup; undefined when the map has not heard of it. */
  allianceNamed(id: number | null | undefined): MapAlliance | undefined {
    return id == null ? undefined : this.alliances.get(id);
  }

  /** Sets the active map filter (`mapFilter.ts`) and rebuilds every chunk if it changed. */
  setFilter(filter: MapFilter): void {
    if (sameFilter(filter, this.filter)) return;
    this.filter = filter;
    // Modern draws the idle helper only while the filter looks for idle workers: fetched then.
    if (filter.idleOnly && !this.idleHelper.texture) void this.idleHelper.load().then((ok) => ok && this.rebuildAll());
    this.rebuildAll();
  }


  /**
   * Bakes the texture atlas. Nothing is drawn above the raster tier until this
   * has run, because it needs a live renderer to rasterise the shapes. Runs
   * after the map has set the world's hex shape.
   */
  attach(renderer: Renderer): void {
    // The world's hex shape is known by now (`setHexShape`); the layers built
    // before it line up with the grid again.
    this.raster.fitGrid();
    this.range.fitGrid();
    this.atlas?.destroy();
    this.atlas = new MapAtlas(renderer);
    this.renderer = renderer;
    setRegionRenderer(renderer);
    this.webGL2 = (renderer as { context?: { webGLVersion?: number } }).context?.webGLVersion === 2;
    this.gl = this.webGL2 ? ((renderer as { gl?: WebGL2RenderingContext }).gl ?? null) : null;
    this.watchContext((renderer as { canvas?: unknown }).canvas as Partial<EventTarget> | undefined);
    this.live.attach(renderer);
    this.stopQuality ??= onQualityChange((level) => {
      this.syncClassicFog(level);
      this.syncPaintedFog(level);
    });
    this.syncClassicFog();
    this.dropAllChunks();
    this.lastRange = null;
  }

  /**
   * Feeds a freshly loaded zone into the raster and invalidates its chunk. `previous` is the
   * record it replaced, if the zone was already loaded. The world-size layers note which of their
   * texels changed and upload only those (`regionUpload.ts`); the clouds measure the fog again
   * only where a cell turned to or from fog (`GroundData.fogChanges`).
   */
  applyZone(zone: ZoneRecord, previous?: ZoneRecord): void {
    if (this.destroyed) return;
    this.cellsChanged++;
    this.raster.applyZone(zone);
    this.painted?.applyZone(zone);
    this.classicFog?.applyZone(zone);
    this.borders?.applyZone(zone);
    if (this.chunks.has(zone.id)) this.dirty.add(zone.id);
    this.live.zoneArrived(zone.id);
    // The rivers' picture (tens of ms to rebuild) only when this zone can change a river: one
    // runs in it, or along its edge.
    if (this.painted && this.touchesRivers(zone, previous)) this.painted.invalidateRivers(coverAround(zone, 2));
    // The range and the highlight stand on the cells, which now have their heights.
    this.range.invalidate();
    this.drawHighlight();
  }

  /**
   * The store forgot these zones (the sight changed, `ZoneStore.applySight`): their cells go back
   * to fog in every layer ("no memory", `fog-of-war.md` §6), except a cell a zone still held also
   * covers (zones share their edge row and column), which keeps that zone's copy, as the chunks
   * read it from the store. Their chunks and the ones round them are rebuilt, so the fog edge
   * follows. Only the cells forgotten are touched and uploaded.
   */
  forgetZones(zones: readonly ZoneRecord[]): void {
    if (this.destroyed || zones.length === 0) return;
    this.cellsChanged++;
    for (const zone of zones) {
      const data: ZoneRecord["data"] = {};
      for (const [xKey, column] of Object.entries(zone.data)) {
        const out: Record<string, MapCell> = {};
        for (const yKey of Object.keys(column)) out[yKey] = this.store.getCell(Number(xKey), Number(yKey)) ?? FOG_CELL;
        data[xKey] = out;
      }
      const forgotten: ZoneRecord = { ...zone, data };
      this.raster.applyZone(forgotten);
      this.painted?.applyZone(forgotten);
      this.classicFog?.applyZone(forgotten);
      this.borders?.applyZone(forgotten);
      this.live.zoneArrived(zone.id);
      for (let dx = -1; dx <= 1; dx++) {
        for (let dy = -1; dy <= 1; dy++) {
          const id = zoneAcross(zone.originX + dx * AREA_ZONE_SIZE, zone.originY + dy * AREA_ZONE_SIZE).id;
          if (this.chunks.has(id)) this.dirty.add(id);
        }
      }
      if (this.painted && this.touchesRivers(forgotten, zone)) this.painted.invalidateRivers(coverAround(zone, 2));
    }
    this.range.invalidate();
    this.drawHighlight();
  }

  /**
   * A zone was refetched and nothing the map draws changed (`ZoneStore.onZoneRefreshed`). Only a
   * truce reads the clock (`MapChunk.build`), so a chunk holding one is rebuilt as before, on the
   * minute's refresh.
   */
  refreshZone(zone: ZoneRecord): void {
    if (this.destroyed || !this.chunks.has(zone.id)) return;
    if (hasTruce(zone)) this.dirty.add(zone.id);
  }

  /**
   * Whether a zone's arrival can change the rivers' picture (`riverPaths.ts`): a river path runs
   * along the sides of cells marked `rv` and reads only the three cells round each of its
   * corners. So a zone matters only when one of its cells, before or now, or one of the cells just
   * round its edge carries a river.
   */
  private touchesRivers(zone: ZoneRecord, previous: ZoneRecord | undefined): boolean {
    if (zoneHasRiver(zone) || (previous !== undefined && zoneHasRiver(previous))) return true;
    const area = coverAround(zone, 1);
    for (let col = area.minCol; col <= area.maxCol; col++) {
      for (let row = area.minRow; row <= area.maxRow; row++) {
        const inside = col > area.minCol && col < area.maxCol && row > area.minRow && row < area.maxRow;
        if (!inside && this.riverCells.rvAt(col, row) !== 0) return true;
      }
    }
    return false;
  }

  /** How far a cell is drawn from its spot on the grid (`ground.ts`), for picking and outlines. */
  readonly liftAt = (col: number, row: number): number => cellLift(this.store.getCell(col, row));

  /** What the rivers (look plan step 7, painted by the painted ground) read of the loaded cells. */
  private readonly riverCells = {
    rvAt: (col: number, row: number): number => {
      const cell = this.store.getCell(col, row);
      return cell && !isFogCell(cell) && "rv" in cell ? (cell.rv ?? 0) : 0;
    },
    isWater: (col: number, row: number): boolean => {
      const cell = this.store.getCell(col, row);
      return cell !== undefined && !isFogCell(cell) && cell.i <= WATER_MAX_HEIGHT;
    },
    isKnown: (col: number, row: number): boolean => {
      const cell = this.store.getCell(col, row);
      return cell !== undefined && !isFogCell(cell);
    },
    liftOf: this.liftAt,
  };

  setHovered(cell: OffsetCell | null): void {
    if (same(this.hovered, cell)) return;
    this.hovered = cell;
    this.drawHighlight();
  }

  /** Draws the range of these flingers, or hides it for null (#177). */
  setRange(sources: readonly RangeSource[] | null): void {
    this.range.show(sources);
  }

  /** Outlines the move tray's yards (beta 9 #7): gold for the yard it started from, orange for each ticked. */
  setMarks(marks: readonly MapMark[] | null): void {
    this.marks = marks ?? [];
    this.drawHighlight();
  }

  setSelected(cell: OffsetCell | null): void {
    if (same(this.selected, cell)) return;
    this.selected = cell;
    this.drawHighlight();
  }

  /**
   * Brings the chunk set in line with the viewport: `range` in view cells, which past the world's
   * edge go on below 0 or over 799 (`wrap.ts`). Returns true when it did
   * work, which the scene uses for its frame-time readout. The animations step at their full rate
   * whether or not the map moves (owner, 25 Nov: gulls and cloud shadows stay smooth on a still map).
   */
  draw(range: CellRange, zoom: number): boolean {
    this.coverLaps(range);
    // New pixels in a texture Pixi's change lists do not see (the far raster, the ground's data).
    const texelsWritten = this.raster.flush();
    const groundWritten = this.painted?.flush() ?? false;
    const fogChanged = this.clouds?.flush() ?? false;
    const bordersChanged = (this.borders?.flush() ?? false) || this.bordersRestyled;
    this.bordersRestyled = false;
    const nowPaint = performance.now();
    const waterStepped = this.painted?.animate(nowPaint, range) ?? false;
    // The player's Quality's ground program once compiled, and the sprite pieces round the view.
    // A cell's width in drawn pixels, as the shader's fades see it (zoom is CSS pixels per world
    // point; the renderer's resolution is the most the tilted picture draws at, so never too few).
    const groundReady =
      this.painted && this.renderer
        ? this.painted.prepare(this.renderer, range, this.painted.shape.cellWidth * zoom * this.renderer.resolution)
        : false;
    const pulseStepped = this.borders?.animate(nowPaint, range) ?? false;
    const cloudsStepped = this.clouds?.animate(nowPaint, range) ?? false;
    this.paintedStepped =
      waterStepped ||
      groundReady ||
      pulseStepped ||
      bordersChanged ||
      cloudsStepped ||
      fogChanged ||
      texelsWritten ||
      groundWritten;
    this.range.flush();
    const atlas = this.atlas;
    if (!atlas) return false;

    if (zoom !== this.lastZoom) {
      this.lastZoom = zoom;
      // Highlight strokes are one screen pixel, so they and the range's line
      // are the things that still depend on the zoom rather than on the tier.
      this.drawHighlight();
      this.range.setZoom(zoom);
    }

    // Classic's water sheet (and the tile look's) is redrawn into a texture: a change the lists miss.
    if (this.live.update(range, zoom, nowPaint)) this.paintedStepped = true;
    if (this.rings.animate(nowPaint, zoom)) this.paintedStepped = true;
    const tier = tierForZoom(zoom);
    const view = viewFor(tier, zoom, atlas);
    const nowMs = Date.now();

    // Rivers belong to the painted map (MR2_PAINTED_MAP): with it off the map
    // is exactly today's tiles. Never in Classic (Flash's map, which never
    // gets the painted look anyway), and not on the far raster tier yet.
    const riversShown = this.painted !== null && tier !== LodTier.RASTER && !classicLook();
    const riversWork = this.painted?.updateRivers(range, riversShown, this.riverCells) ?? false;
    if (riversWork) this.paintedStepped = true;

    if (tier === LodTier.RASTER) {
      const changed = this.lastTier !== tier;
      this.ground.visible = false;
      this.world.visible = false;
      this.worldTop.visible = false;
      this.lastTier = tier;
      this.lastRange = null;
      this.visibleIds = [];
      this.sweep(nowMs);
      return changed;
    }

    // The painted look draws its own ground and hex lines: the tiles stay hidden.
    this.ground.visible = this.painted === null;
    this.world.visible = true;
    this.worldTop.visible = true;
    if (
      !this.backlog &&
      this.dirty.size === 0 &&
      tier === this.lastTier &&
      sameView(view, this.lastView) &&
      sameRange(range, this.lastRange)
    ) {
      this.residency.keep(this.visibleIds, nowMs);
      this.filterMarkers();
      this.sweep(nowMs);
      return riversWork;
    }

    this.lastTier = tier;
    this.lastView = view;
    this.lastRange = { ...range };
    this.reconcile(range, view, atlas, nowMs);
    this.filterMarkers();
    this.sweep(nowMs);
    return true;
  }

  /** The map-wide layers cover the view, on whichever side of the world's edge it lies (`wrap.ts`). */
  private coverLaps(range: CellRange): void {
    const laps = lapsIn(range);
    this.raster.laps.show(laps);
    this.range.showLaps(laps);
    for (const layer of this.outlineLaps) layer.show(laps);
    this.painted?.cover(range);
    this.borders?.cover(range);
    this.clouds?.cover(range);
  }

  /**
   * Turns Map Room 2's painted look on or off (`painted/paintedSwitch.ts` decides). On, the painted
   * ground replaces the tiles, the raster and the hex outline sprites, and cells stop rising to
   * their height. It stays off where the shader cannot run (no WebGL2, or it does not compile).
   *
   * The first time, the look's code is fetched and its shaders compiled in the background
   * (`painted/shaderWarmup.ts`): the big ground shader can take the browser 10-40 s to compile the
   * first time, and doing that on the spot froze the page (the owner's Map Room "crash", 4 Nov
   * 2026). Today's tiles show meanwhile and the painted look takes over when it is ready.
   * Returns whether it is on now.
   */
  setPaintedMap(on: boolean): boolean {
    this.paintedWanted = on;
    if (on && this.painted === null) {
      const kit = this.paintedKit;
      if (!kit) {
        if (this.webGL2 && this.gl && this.renderer) this.paintedPreparing ??= this.preparePainted(this.renderer, this.gl);
        else this.notePaintedFailed();
        return false;
      }
      if (!kit.programs.ground) {
        this.notePaintedFailed();
        return false;
      }
      this.buildPainted(kit.look, kit.programs);
    } else if (!on && this.painted !== null) {
      this.clouds?.destroy();
      this.clouds = null;
      this.painted.destroy();
      this.painted = null;
      this.borders?.destroy();
      this.borders = null;
    } else {
      return this.painted !== null;
    }
    const painted = this.painted !== null;
    setFlatGround(painted);
    this.live.setPaintedWater(painted);
    this.raster.laps.container.visible = !painted;
    if (this.lastTier !== null && this.lastTier !== LodTier.RASTER) this.ground.visible = !painted;
    this.range.invalidate();
    this.drawHighlight();
    this.rebuildAll();
    if (painted) markOnce(MR2_PAINTED);
    return painted;
  }

  /**
   * Draws the painted ground at `resolution` (pixels per CSS pixel), or at the screen's own for null
   * (patch 12.1, `tilt.ts` flatGroundResolution: a flat map at Low). The ground's shader is the
   * map's heaviest work per pixel, so a quarter of the pixels makes Low really lighter, as the
   * tilted picture's half resolution does. Cheap to call every frame; true when the picture changed.
   */
  setGroundResolution(resolution: number | null): boolean {
    const mesh = this.painted?.mesh ?? null;
    const wanted = mesh && resolution !== null && resolution > 0 ? { mesh, resolution } : null;
    const now = this.groundLowered;
    if (now?.mesh === wanted?.mesh && now?.resolution === wanted?.resolution) return false;
    if (now && !now.mesh.destroyed) now.mesh.filters = [];
    this.groundLowered = null;
    if (wanted) {
      this.groundFilter ??= new AlphaFilter({ alpha: 1 });
      this.groundFilter.resolution = wanted.resolution;
      wanted.mesh.filters = [this.groundFilter];
      this.groundLowered = wanted;
    }
    return true;
  }

  /** Whether the painted look is asked for on this open (on, or still on its way). */
  get paintedAsked(): boolean {
    return this.paintedWanted;
  }

  /** Whether the painted look is still being fetched or compiled. */
  get paintedPending(): boolean {
    return this.paintedPreparing !== null;
  }

  private notePaintedFailed(): void {
    this.paintedBroken = true;
    markOnce(MR2_PAINTED_FAILED);
  }

  /**
   * The "Preparing map" loading screen's state now (owner chose design A, 8 Nov 2026): over the map
   * from the open while the painted look's code is on its way (unless it is surely ready), then while
   * its programs compile, and gone for good once the ground draws the player's own Quality. Never in
   * Classic, never on an open whose programs were all ready, and never longer than `STALL_MS`
   * without progress (`prepareProgress.ts` has the rules).
   */
  prepareState(now: number = performance.now()): PrepareState {
    if (this.prepareFinished || this.destroyed) return this.prepareFinished ? this.prepareEnd : HIDDEN;
    const state = this.currentPrepareState(now);
    if (this.prepareFinished) return state;
    // The full look can never come on this open (patch 9.3): its own ground failed to compile, or
    // the first ground programs did. A lost context fails them all at once. No 30 s wait for that.
    if (this.prepareShown && this.lookCannotCome()) return this.stallPrepare("programs failed", this.prepareLast.percent, now, true);
    if (this.prepareStall.check(state, now)) return this.stallPrepare("stood still", state.percent, now);
    if (state.show && !this.prepareShown) {
      // Nothing is kept here (patch 10.3): a card that appears is not a failure, so a closed tab,
      // a reload or the phone killing the page costs this device nothing (`prepareRescue.ts`).
      this.prepareShown = true;
      this.prepareTimer = setInterval(() => this.tickPrepare(), 1000);
    }
    this.prepareLast = state;
    return state;
  }

  /**
   * The card had to be ended: the mark that holds the next open lower goes first (the page may not
   * live much longer), then the report, sent at once, then the card.
   *
   * This is the only place a mark is written (patch 10.3), and the only place the device's new
   * state is reported: once, here, when it is first held back, instead of a line on every page
   * load afterwards. The player's own Quality is named, not the map's cap.
   */
  private stallPrepare(how: string, percent: number, now: number, graphicsFailed = false): PrepareState {
    const atLow = this.mapAtLow();
    const latched = notePrepareStalled(undefined, atLow);
    this.reportPrepareStall(how, percent, now);
    // Falling back to Low or plain tiles is the game coping, not a fault: sent as info (owner, 17 Dec 2026).
    if (latched.low) reportGraphicsProblem("map-low", "Map Room 2", `player's Quality ${ownQuality()}`, reportCaughtInfoNow);
    if (latched.plain) reportGraphicsProblem("map-plain", "Map Room 2", `player's Quality ${ownQuality()}`, reportCaughtInfoNow);
    const end = this.finishPrepare({ show: false, percent });
    // The graphics failed (not just slow): the rest of this open steps down at once too, so a context
    // that comes back is not handed the same programs again (Chrome turns WebGL off for a site whose
    // pages keep losing it). The scene clears the map's cap when the map closes. After the card has
    // ended, and never in its way: on a dead context any of this may throw.
    if (graphicsFailed) {
      try {
        if (atLow) this.setPaintedMap(false);
        else setMapQualityCap("low");
      } catch (caught) {
        console.warn("The map could not step down after its graphics failed.", caught);
      }
    }
    return end;
  }

  /** Whether the full look can no longer come on this open: its programs failed, not just slow. */
  private lookCannotCome(): boolean {
    if (this.paintedShaderFailed) return true;
    const prep = this.preparing;
    return prep !== null && prep.tracker.failed(`ground-${prep.level}`);
  }

  /** Whether the map is drawn at Low now (the player's own Low, or held there): the next step down is the plain tiles. */
  private mapAtLow(): boolean {
    return quality() === "low";
  }

  private finishPrepare(end: PrepareState): PrepareState {
    this.prepareFinished = true;
    this.prepareEnd = end;
    this.stopPrepareTimer();
    try {
      this.onPrepareEnd?.(end);
    } catch {
      // The card's own trouble must not stop the map.
    }
    return end;
  }

  /**
   * The map's WebGL context lost while the loading card is up (patch 9.3, bug report 72 follow-up):
   * every program still compiling fails, and the card used to sit at 100% for the stall guard's
   * 30 s, then leave a blank map. Now it ends at once, as a stall: the next open holds Low (or the
   * plain tiles, when this one was at Low already) and the report goes straight away. A hidden page
   * is the exception: a phone drops a background tab's graphics to save memory, which says nothing
   * about this device and the look, so the card ends without a mark.
   */
  private watchContext(canvas: Partial<EventTarget> | undefined): void {
    this.stopContextWatch?.();
    this.stopContextWatch = null;
    if (typeof canvas?.addEventListener !== "function") return;
    const onLost = (event: unknown): void => {
      // What the driver said about the loss (patch 10.3): on Android it is the one line that tells
      // "out of memory" from a driver reset. Browsers that do not set it leave it empty.
      const said = (event as { statusMessage?: unknown } | null)?.statusMessage;
      this.lostStatus = typeof said === "string" ? said : "";
      this.contextLost();
    };
    canvas.addEventListener("webglcontextlost", onLost);
    this.stopContextWatch = () => canvas.removeEventListener?.("webglcontextlost", onLost);
  }

  /** {@link watchContext}'s answer to a lost context. */
  contextLost(now: number = performance.now()): void {
    if (this.destroyed || this.prepareFinished || !this.prepareShown) return;
    const percent = this.prepareLast.percent;
    if (typeof document !== "undefined" && document.visibilityState === "hidden") {
      this.finishPrepare({ show: false, percent });
      return;
    }
    this.stallPrepare("graphics lost", percent, now, true);
  }

  /** The timer's look at the card: only while the page is visible; a hidden page starts the still clock again. */
  private tickPrepare(): void {
    if (typeof document !== "undefined" && document.visibilityState !== "visible") {
      this.prepareStall.restart();
      return;
    }
    this.prepareState();
  }

  private stopPrepareTimer(): void {
    if (this.prepareTimer !== null) clearInterval(this.prepareTimer);
    this.prepareTimer = null;
  }

  /**
   * One line to the owner's dashboard when the card stands still (`graphicsLog.ts`): where it stood,
   * for how long, which programs it still waited for, and whether they compile one at a time.
   *
   * Since patch 10.3 it also carries what the graphics itself said (the diagnosis of the 337 live
   * reports could not tell memory pressure from a driver compile bug without them): the WebGL error
   * code standing, the driver's own words from the last failed program link
   * (`gl.getProgramInfoLog`), and a lost context's `statusMessage`.
   */
  private reportPrepareStall(how: string, percent: number, now: number): void {
    const prep = this.preparing;
    const waiting = prep?.tracker.waiting() ?? ["the look's code"];
    const failed = prep?.tracker.failedKeys() ?? [];
    const compile = prep ? (prep.warmer.serial ? "one at a time" : "in the background") : "code not in";
    const list = (keys: string[]): string => `${keys.slice(0, 2).join(", ")}${keys.length > 2 ? ` +${keys.length - 2}` : ""}`;
    reportGraphicsProblem(
      "map-stalled",
      `${percent}% ${how}, waits ${waiting.length > 0 ? list(waiting) : "nothing"}`,
      `${Math.round(this.prepareStall.stillFor(now) / 1000)} s still, ${Math.round((now - (this.prepareFrom ?? now)) / 1000)} s open, ` +
        `compile ${compile}${failed.length > 0 ? `, failed ${list(failed)}` : ""}, map at ${quality()}${this.graphicsWords()}`,
      // At once, as a request that outlives the page: the player is likely to reload now (patch 9.3).
      reportCaughtErrorNow,
    );
  }

  /** WebGL error codes by name, for {@link graphicsWords}. */
  private static readonly GL_ERRORS: Record<number, string> = {
    0: "none",
    0x0500: "INVALID_ENUM",
    0x0501: "INVALID_VALUE",
    0x0502: "INVALID_OPERATION",
    0x0505: "OUT_OF_MEMORY",
    0x0506: "INVALID_FRAMEBUFFER_OPERATION",
    0x9242: "CONTEXT_LOST_WEBGL",
  };

  /**
   * What the graphics said, for a stall's report: `gl OUT_OF_MEMORY`, the driver's words from the
   * last program that failed to link, and a lost context's `statusMessage`. Empty where there is
   * nothing to say. Never throws: on a dead context any of these can.
   */
  private graphicsWords(): string {
    const parts: string[] = [];
    try {
      const code = this.gl && !this.gl.isContextLost() ? this.gl.getError() : null;
      if (code !== null && code !== 0) parts.push(`gl ${MapRenderer.GL_ERRORS[code] ?? `0x${code.toString(16)}`}`);
    } catch {
      // A dead context answers nothing.
    }
    const link = lastLinkErrors()[0];
    if (link) parts.push(`link "${link}"`);
    if (this.lostStatus) parts.push(`lost "${this.lostStatus}"`);
    return parts.length > 0 ? `, ${parts.join(", ")}` : "";
  }

  /**
   * The map closes with a card still up. A card that was still moving is an ordinary leave and
   * costs this device nothing; one that stood still is worth a line to the dashboard. Neither
   * marks the device any more (patch 10.3): leaving is not failing, and the stall guard's own
   * timer, which runs without frames, writes the mark when the card really does hang.
   */
  private endPrepareOnClose(): void {
    this.stopPrepareTimer();
    if (!this.prepareShown || this.prepareFinished) return;
    const now = performance.now();
    if (this.prepareStall.stillFor(now) >= MOVING_MS) this.reportPrepareStall("left by the player", this.prepareLast.percent, now);
  }

  private currentPrepareState(now: number): PrepareState {
    const classic = classicLook();
    const prep = this.preparing;
    if (!prep) {
      const cover = pendingShows({
        classic,
        paintedWanted: this.paintedWanted,
        failed: this.paintedBroken,
        webGL2: this.webGL2,
        preparedBefore: preparedThisPage(),
        warmedUp: prewarmStatus() === "done",
        waitedMs: now - (this.prepareFrom ??= now),
      });
      return cover ? { show: true, percent: 0 } : HIDDEN;
    }
    const level = quality();
    if (level !== prep.level) {
      prep.level = level;
      prep.tracker.update(prep.look.fullLookPrograms(prep.warmer, level));
    }
    const fullLook = this.painted?.drawsLevel(level) ?? false;
    if (fullLook || !prep.tracker.hadWork) {
      // Its programs stay compiled in the renderer: a later open on this page needs no screen.
      markPreparedThisPage();
      notePrepareFinished();
      return this.finishPrepare({ show: false, percent: 100 });
    }
    const show = prepareShows({
      classic,
      paintedWanted: this.paintedWanted,
      failed: this.paintedBroken,
      fullLook,
      hadWork: prep.tracker.hadWork,
    });
    return { show, percent: prep.tracker.percent(now) };
  }

  /** Fetches the painted look's code, compiles its shaders, then shows it if it is still wanted. */
  private async preparePainted(renderer: Renderer, gl: WebGL2RenderingContext): Promise<void> {
    let kit: { look: PaintedLookModule; programs: PaintedPrograms };
    try {
      const look = await timeSpan("painted-code", () => import("./painted/paintedLook"));
      markOnce(MR2_PAINTED_CODE);
      if (!this.destroyed) this.startPrepareBar(look, renderer, gl);
      kit = {
        look,
        programs: this.destroyed
          ? { ground: false, clouds: false, warmer: null }
          : await timeSpan("painted-first-programs", () => look.preparePrograms(renderer, gl)),
      };
    } catch (caught) {
      this.notePaintedFailed();
      // The code did not arrive (offline, a new release): the tiles stay; the next map open tries again.
      console.warn("The painted map could not be prepared; the map keeps its tiles.", caught);
      this.paintedPreparing = null;
      return;
    }
    this.paintedPreparing = null;
    if (this.destroyed) return;
    this.paintedKit = kit;
    if (!kit.programs.ground) {
      this.paintedShaderFailed = true;
      this.notePaintedFailed();
      console.warn("The painted map's shader did not compile here; the map keeps its tiles.");
    }
    if (this.paintedWanted) this.setPaintedMap(true);
  }

  /**
   * Starts the "Preparing map" bar's tracker before the first programs are asked for, so it sees
   * which were still to compile when the map opened (none, after Chrome's yard warm-up).
   */
  private startPrepareBar(look: PaintedLookModule, renderer: Renderer, gl: WebGL2RenderingContext): void {
    const level = quality();
    const warmer = look.warmerFor(renderer, gl);
    const tracker = new PrepareTracker(warmer);
    tracker.update(look.fullLookPrograms(warmer, level));
    this.preparing = { tracker, look, warmer, level };
  }

  /** Modern's clouds over the undiscovered map: on High only; Medium and Low keep it dark, like Classic (owner, 5 Nov 2026). */
  private syncPaintedFog(level: Quality): void {
    const { painted, paintedKit: kit } = this;
    if (!painted || !kit?.programs.clouds) return;
    if (level !== "high") {
      this.clouds?.destroy();
      this.clouds = null;
      painted.setFogColour(FOG_COLOUR);
    } else if (this.clouds === null) {
      void this.addPaintedFog(kit.look, painted);
    }
  }

  /** The painted fog over the ground and the borders, under the attack range and the cells' markers. */
  private addPaintedFog(look: PaintedLookModule, painted: PaintedGround): Promise<boolean> {
    const above = this.world.parent === this.root ? this.world : this.range.container;
    const clouds = new look.CloudLayer(painted.groundData);
    this.clouds = clouds;
    this.root.addChildAt(clouds.mesh, this.root.getChildIndex(above));
    painted.setFogColour(look.FOG_UNDER_CLOUD);
    return clouds.load();
  }

  /** Classic's clouds over the undiscovered map: on High only, the level its other clouds show on. */
  private syncClassicFog(level: Quality = quality()): void {
    if (!classicLook()) return;
    if (level === "high") {
      if (this.classicFog === null && !this.classicFogPreparing) void this.buildClassicFog();
    } else if (this.classicFog !== null) {
      this.clouds?.destroy();
      this.clouds = null;
      this.classicFog = null;
      this.showFogUnderCloud(false);
    }
  }

  /** Repaints the fog cells, near and far, for clouds coming or going over them. */
  private showFogUnderCloud(on: boolean): void {
    setFogUnderCloud(on);
    this.raster.reset();
    for (const zone of this.store.loadedZoneRefs()) this.raster.applyZone(zone);
    this.rebuildAll();
  }

  private async buildClassicFog(): Promise<void> {
    if (!this.webGL2 || !this.gl || !this.renderer) return;
    this.classicFogPreparing = true;
    try {
      const fog = await import("./painted/classicFog");
      const ready = await fog.prepareFog(this.renderer, this.gl);
      if (!ready || this.destroyed || quality() !== "high") return;
      const data = new fog.GroundData();
      for (const zone of this.store.loadedZoneRefs()) data.applyZone(zone);
      this.classicFog = data;
      this.clouds = new fog.CloudLayer(data);
      // Over the tiles, under the cells' markers and the attack range, as in the painted look.
      this.root.addChildAt(this.clouds.mesh, this.root.getChildIndex(this.world));
      void this.clouds.load();
      this.showFogUnderCloud(true);
    } catch (caught) {
      // The code did not arrive (offline, a new release): fog stays dark cells.
      console.warn("Classic's clouds could not be prepared; the undiscovered map stays dark.", caught);
    } finally {
      this.classicFogPreparing = false;
    }
  }

  private buildPainted(look: PaintedLookModule, programs: PaintedPrograms): void {
    const painted = new look.PaintedGround(undefined, programs.warmer);
    this.painted = painted;
    this.root.addChildAt(painted.mesh, this.root.getChildIndex(this.raster.laps.container) + 1);
    for (const zone of this.store.loadedZoneRefs()) painted.applyZone(zone);
    const loads: Promise<unknown>[] = [painted.load()];
    this.borders = new look.BorderLayer();
    this.borders.setMyAlliance(this.myAlliance, []);
    this.borders.setFriendMark(this.friendMark);
    // Over the ground (and rivers), under the cells' markers; with the markers standing upright
    // (tilt) they live outside the root, and the borders go under the attack range instead.
    const above = this.world.parent === this.root ? this.world : this.range.container;
    this.root.addChildAt(this.borders.mesh, this.root.getChildIndex(above));
    for (const zone of this.store.loadedZoneRefs()) this.borders.applyZone(zone);
    this.borders.setQuiet(this.quietBorders);
    this.borders.setGroupOutlines(this.groupBorders);
    // A border running into the fog goes under the cloud.
    if (programs.clouds && quality() === "high") loads.push(this.addPaintedFog(look, painted));
    // The rest of the programs once the art is in and has drawn (a few frames), or after a while
    // if it never comes: where programs compile one at a time (Firefox), a texture set up while
    // one compiles waits for it (`paintedLook.ts` warmRest).
    void Promise.allSettled(loads).then(() => markOnce(MR2_PAINTED_ART));
    const settle = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));
    const loaded = Promise.race([Promise.allSettled(loads).then(() => settle(ART_DRAWN_MS)), settle(ART_WAIT_MS)]);
    if (programs.warmer) look.warmRest(programs.warmer, loaded);
  }

  destroy(): void {
    this.endPrepareOnClose();
    this.stopContextWatch?.();
    this.stopContextWatch = null;
    this.onPrepareEnd = null;
    this.destroyed = true;
    setRegionRenderer(null);
    this.stopQuality?.();
    this.stopQuality = null;
    this.classicFog = null;
    setFogUnderCloud(false);
    this.clouds?.destroy();
    this.clouds = null;
    this.painted?.destroy();
    this.painted = null;
    this.groundLowered = null;
    this.groundFilter?.destroy();
    this.groundFilter = null;
    this.borders?.destroy();
    this.borders = null;
    setFlatGround(false);
    this.dropAllChunks();
    this.live.destroy();
    this.pool.destroy();
    this.avatars.destroy();
    this.buildings.destroy();
    this.groundArt.destroy();
    this.constructionBadge.destroy();
    this.idleHelper.destroy();
    this.shields.destroy();
    this.alliances.clear();
    this.stopFriends?.();
    this.stopFriends = null;
    this.atlas?.destroy();
    this.atlas = null;
    this.raster.destroy();
    this.root.destroy({ children: true });
    this.markers.destroy({ children: true });
  }

  /** Builds what is missing, hides what is not on screen, shows the rest. */
  private reconcile(range: CellRange, view: ChunkView, atlas: MapAtlas, nowMs: number): void {
    const refs = chunksForRange(range);
    const visible = new Set<number>();
    for (const ref of refs) visible.add(ref.id);

    for (const [id, chunk] of this.chunks) {
      if (visible.has(id)) continue;
      chunk.visible = false;
      this.live.show(id, false);
      // Text is the scarce resource, so an off-screen chunk gives its share
      // back as soon as the on-screen ones might want it.
      if (this.pool.inUse > MAX_TEXT_OBJECTS) chunk.releaseText();
    }

    const wanted = view.badges ? TextLevel.BADGES : TextLevel.NONE;

    let budget = MAX_BUILDS_PER_FRAME;
    this.backlog = false;
    const nowSeconds = nowMs / 1000;

    for (const ref of refs) {
      let chunk = this.chunks.get(ref.id);
      const stale = this.dirty.has(ref.id);

      if (!chunk || stale) {
        if (budget <= 0) {
          this.backlog = true;
          continue;
        }
        budget -= 1;
        if (!chunk) {
          chunk = new MapChunk(
            ref,
            atlas,
            this.avatars,
            this.buildings,
            this.pool,
            this.ground,
            this.groundArt,
            this.constructionBadge,
            this.idleHelper,
            this.shields,
          );
          this.chunks.set(ref.id, chunk);
          this.world.addChild(chunk.container);
          this.worldTop.addChild(chunk.top);
        }
        const started = performance.now();
        const context: MapViewerContext = {
          myAlliance: this.myAlliance,
          filter: this.filter,
          sight: this.sight,
          friendMark: this.friendMark,
          allianceOf: this.allianceOf,
        };
        chunk.build(this.store, nowSeconds, context);
        this.live.chunkBuilt(ref, { store: this.store, viewer: context, nowSeconds, groundReady: this.groundArt.ready });
        this.buildMs = performance.now() - started;
        this.dirty.delete(ref.id);
      }

      if (wanted > chunk.textLevel && this.pool.inUse < MAX_TEXT_OBJECTS) {
        chunk.ensureText(wanted);
      }
      chunk.applyView(view);
      const lap = lapOffset(ref.lap);
      chunk.setLap(lap);
      this.live.moveTo(ref.id, lap);
      chunk.visible = true;
      this.live.show(ref.id, true);
    }

    this.visibleIds = [...visible];
    this.residency.keep(this.visibleIds, nowMs);
    // Chunks just built or shown stand up with the rest.
    if (this.projector) this.placeMarkers();
  }

  private sweep(nowMs: number): void {
    if (nowMs - this.lastSweepMs < SWEEP_INTERVAL_MS) return;
    this.lastSweepMs = nowMs;
    for (const id of this.residency.evict(nowMs)) {
      this.chunks.get(id)?.destroy();
      this.chunks.delete(id);
      this.live.drop(id);
      this.dirty.delete(id);
    }
  }

  private dropAllChunks(): void {
    for (const chunk of this.chunks.values()) chunk.destroy();
    this.chunks.clear();
    this.live.dropAll();
    this.dirty.clear();
    this.visibleIds = [];
    for (const id of this.residency.ids()) this.residency.forget(id);
  }

  /**
   * The one thing still drawn as vectors, because there is at most one of each
   * and both strokes are a fixed number of *screen* pixels.
   *
   * Each cell gets its own corner array: `Graphics.poly` keeps the array it is
   * handed rather than copying it, so a shared buffer would move the selection
   * outline onto the hovered cell.
   */
  private drawHighlight(): void {
    this.highlight.clear();
    const zoom = this.lastZoom || 1;

    for (const mark of this.marks) {
      const corners = this.liftedCorners(mark.cell);
      const colour = MARK_COLOURS[mark.kind];
      this.highlight.poly(corners);
      this.highlight.fill({ color: colour, alpha: mark.kind === "anchor" ? 0.16 : 0.2 });
      // A dark rim under the bright one, so it reads on sand, grass and water alike.
      this.highlight.poly(corners);
      this.highlight.stroke({ width: 7 / zoom, color: 0x1a0c02, alpha: 0.55 });
      this.highlight.poly(corners);
      this.highlight.stroke({ width: 3.5 / zoom, color: colour });
    }

    if (this.selected) {
      const corners = this.liftedCorners(this.selected);
      this.highlight.poly(corners);
      this.highlight.fill({ color: SELECT_COLOUR, alpha: 0.12 });
      this.highlight.poly(corners);
      this.highlight.stroke({ width: 3 / zoom, color: SELECT_COLOUR });
    }

    if (this.hovered && !same(this.hovered, this.selected)) {
      const corners = this.liftedCorners(this.hovered);
      this.highlight.poly(corners);
      this.highlight.fill({ color: HOVER_COLOUR, alpha: 0.2 });
      this.highlight.poly(corners);
      this.highlight.stroke({ width: 2 / zoom, color: HOVER_COLOUR });
    }
  }

  /** A cell's outline where its face is drawn, raised or sunk to its height. */
  private liftedCorners(cell: OffsetCell): number[] {
    return liftCorners(mapRoomGrid.writeCellCorners(cell.col, cell.row, []), this.liftAt(cell.col, cell.row));
  }
}

/** One of move mode's outlined cells. */
export interface MapMark {
  readonly cell: OffsetCell;
  readonly kind: "anchor" | "on";
}

/** Gold for the yard the move started from, the tray's orange for a ticked yard. */
const MARK_COLOURS: Readonly<Record<MapMark["kind"], number>> = { anchor: 0xf0b938, on: 0xff6d1f };

const same = (a: OffsetCell | null, b: OffsetCell | null): boolean =>
  a === b || (a !== null && b !== null && a.col === b.col && a.row === b.row);

const sameRange = (a: CellRange, b: CellRange | null): boolean =>
  b !== null &&
  a.minCol === b.minCol &&
  a.maxCol === b.maxCol &&
  a.minRow === b.minRow &&
  a.maxRow === b.maxRow;

/** The cells a zone's answer covers (`x..x+10`, `y..y+10`), widened by `margin` cells. */
const coverAround = (zone: { originX: number; originY: number }, margin: number): CellRange => ({
  minCol: zone.originX - margin,
  maxCol: zone.originX + AREA_ZONE_SIZE + margin,
  minRow: zone.originY - margin,
  maxRow: zone.originY + AREA_ZONE_SIZE + margin,
});

/** Whether any cell of a zone's answer carries a river (`rv`). */
const zoneHasRiver = (zone: ZoneRecord): boolean => {
  for (const column of Object.values(zone.data)) {
    for (const cell of Object.values(column)) {
      if (!isFogCell(cell) && "rv" in cell && (cell.rv ?? 0) !== 0) return true;
    }
  }
  return false;
};

/** Whether any cell of a zone's answer has a truce on it (`t`), which a chunk judges by the clock. */
const hasTruce = (zone: ZoneRecord): boolean => {
  for (const column of Object.values(zone.data)) {
    for (const cell of Object.values(column)) {
      if (!isFogCell(cell) && "t" in cell && typeof cell.t === "number" && cell.t > 0) return true;
    }
  }
  return false;
};

/** What a forgotten cell reads as in the layers: fog, as the server answers outside sight. */
const FOG_CELL: FogCell = { fog: 1 };
