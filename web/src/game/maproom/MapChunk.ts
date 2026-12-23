import { Container, Graphics, NineSliceSprite, Sprite, Texture } from "pixi.js";
import { isFogCell } from "@/api/types";
import { CELL_HEIGHT, CELL_WIDTH, WATER_MAX_HEIGHT } from "@/config";
import { hexShape, mapRoomGrid, type Point } from "@/game/HexGrid";
import { chunkCells, type ChunkRef } from "./chunks";
import {
  CellMarker,
  DAMAGE_COLOUR,
  DIMMED_ALPHA,
  GRID_LINE_COLOUR,
  KIT_TINT,
  MARKER_FILL_COLOUR,
  OWN_PLATE_TEXT_COLOUR,
  RELATION_OTHER_COLOUR,
  OutpostKit,
  appearanceOf,
  campHealthColour,
  hexWidthAt,
  type CellAppearance,
  type MapViewerContext,
} from "./cellVisuals";
import { LabelLayer, type LabelRequest, type TextPool } from "./LabelLayer";
import {
  DOME_ABOVE_FOOT,
  DOME_HEIGHT,
  DOME_WIDTH,
  ENVELOPE_HEIGHT,
  ENVELOPE_WIDTH,
  ICON_UNIT,
  MARKER_UNIT,
  SLIM_PLATE_HALF_HEIGHT,
  TICK_HEIGHT,
  TICK_WIDTH,
  WORKER_SIZE,
  type MapAtlas,
} from "./mapAtlas";
import { BuildingKind, type BuildingAvatars } from "./buildingAvatars";
import type { TribeAvatars } from "./tribeAvatars";
import type { ZoneStore } from "./ZoneStore";
import { cellLift, isFlatGround, moveGround, paintOrder } from "./ground";
import { tagStyle, type TagStyle } from "./painted/markerStyle";
import { winterMap } from "./painted/winterLook";
import { GROUND_ANCHOR_X, groundAnchorY, type GroundArt } from "./groundArt";
import type { MapPicture } from "./mapPicture";
import type { MapShields } from "./mapAlliances";
import { MarkerPins, type Foot, type MarkerFilter, type Projector } from "./markerPins";
import { cellKey } from "./cluster/clusterRules";
import { NEIGHBOUR_EDGES } from "./attackRange";
import { borderRelationOf, groupSidesOf } from "./painted/borders";
import { BORDER_RIM_COLOUR, PINNED_CENTRE_COLOUR, RELATION_LOOK, TILE_RIM_ALPHA } from "./relationLook";

/**
 * One 10 x 10 block of the map, built once as sprites.
 *
 * A chunk is the unit of rebuild. It is built when it first comes on screen and
 * torn down when it has been off screen long enough; in between, panning and
 * zooming only move its parent's transform and toggle the visibility of its
 * layers. Nothing in here recomputes geometry.
 *
 * Text is the exception to "built once": the badge and plate text costs far
 * more than a sprite, and at the far tiers there are far more chunks on
 * screen, so it is added the first time a chunk is actually shown at a tier
 * that wants it (`ensureText`).
 *
 * What it draws is the approved "one calm look" (#176, R-MR2-Map-A) for camps:
 * each its tribe's picture with the level on a round badge ringed in the
 * tribe's colour, and no name. A player cell is Flash-faithful instead (#334,
 * owner decision 2026-10-07): the Town Hall or outpost picture standing on the
 * hex, a gold level star, and a rounded name plate coloured and iconed by how
 * the cell relates to the viewer (gold+house for the viewer's own, green+
 * shield for an alliance-mate, plain blue for everyone else - red+crossed
 * swords for a player who has attacked the viewer, see `cellVisuals.ts`).
 * An outpost's tower also carries its Starter Kit's tint, and every sprite a
 * cell draws dims together when the kit filter excludes it.
 *
 * The ground is Flash's (`ground.ts`): each cell a textured hex column stood
 * at its height, and everything on the cell raised or sunk with it. Its
 * sprites go into the renderer's one sorted `ground` layer rather than this
 * chunk's container, because a cell's cliff must go under the faces of the
 * cells in front of it, and at a chunk's edge those belong to the next chunk.
 */

/** The tile map's group outlines (map pin clustering zoomed out), world pixels. */
const GROUP_RIM_WIDTH = 7;
const GROUP_LINE_WIDTH = 3.5;
/** Scratch for `writeCellCorners`. */
const CORNERS: number[] = new Array<number>(12);

/** Detail a chunk has been asked to carry. */
export const TextLevel = {
  NONE: 0,
  BADGES: 1,
} as const;
export type TextLevel = (typeof TextLevel)[keyof typeof TextLevel];

/** Which layers a chunk should show, decided once per frame by the renderer. */
export interface ChunkView {
  /** Outline texture for the current tier, or null to hide the outlines. */
  outline: Texture | null;
  /** Camp glyphs and the crosses over razed camps. */
  details: boolean;
  /** Draw camps as tribe portraits rather than tents. */
  avatars: boolean;
  /** Camps' level badges and players' name plates. */
  badges: boolean;
}

/**
 * Tents at the far tiers are lifted and shrunk from their vector sizes, as
 * they always were, so a razed camp's cross sits on its tent.
 */
const GLYPH_SCALE = 0.75;
const GLYPH_Y = -CELL_HEIGHT * 0.17;

/**
 * Tribe portrait: how tall the creature is drawn, and the line it stands on.
 *
 * The height is of the *creature*, not of its PNG: tribeAvatars.ts crops the
 * transparent margin off each image as it loads, so all four read the same
 * size. A little smaller than it was, and centred in the hex now that no name
 * line needs the lower half.
 */
const AVATAR_HEIGHT = CELL_HEIGHT * 0.55;
const AVATAR_BASE_Y = CELL_HEIGHT * 0.24;

/** Where a razed camp's cross sits over its portrait. */
const PORTRAIT_CROSS_Y = AVATAR_BASE_Y - AVATAR_HEIGHT / 2;

/** A razed camp: faded and drained of colour, under the usual cross. */
const AVATAR_DESTROYED_ALPHA = 0.45;
const AVATAR_DESTROYED_TINT = 0x8b909c;

/** A camp's level badge: on the lower right of its picture. */
const BADGE_RADIUS = CELL_HEIGHT * 0.19;
const BADGE_X = CELL_WIDTH * 0.12;
const BADGE_Y = CELL_HEIGHT * 0.15;
const BADGE_TEXT_SIZE = CELL_HEIGHT * 0.21;

/**
 * A damaged camp's health bar (owner, 4 Nov 2026): a dark track with a
 * coloured fill for the strength it has left, floating just over the camp's
 * picture. Sized for the tile map; the painted map's larger tags scale it too.
 */
const HEALTH_BAR_WIDTH = CELL_WIDTH * 0.3;
const HEALTH_BAR_HEIGHT = 6;
const HEALTH_BAR_BORDER = 1.5;
const HEALTH_TRACK_ALPHA = 0.85;
/** The bar's lower edge: a little above the portrait's head (and so above the far tiers' tent). */
const HEALTH_BAR_TOP = AVATAR_BASE_Y - AVATAR_HEIGHT - 2;

/**
 * A player's hex wears its Town Hall or outpost picture (#334), foot-anchored
 * like a camp's portrait (`AVATAR_HEIGHT`/`AVATAR_BASE_Y` above), but taller:
 * it is now the whole hex's identity, not a small critter. Needs tuning
 * against the reference screenshot once it is on screen.
 */
const BUILDING_HEIGHT = CELL_HEIGHT * 0.85;

/**
 * Flash's protection extras (#338) are all sized from one scale: our building's
 * height over Flash's outpost picture height (61 px). Flash's dome is then
 * 80 x 64 of those (a wide, low half-dome, 1.3x as wide and 1.05x as tall as
 * the tower), its truce tick 21 x 17 and its idle worker 28 x 28. Sizing from
 * the height only keeps the shape right although our tower is slimmer than
 * Flash's.
 */
const FLASH_TOWER_HEIGHT = 61;
/** The idle worker stands at the dome's right edge, this fraction of the dome height above the foot. */
const WORKER_Y_FRACTION = 0.3;
/** Modern's construction badge, in Flash units like the helper it replaces (longest side). */
const BADGE_SIZE = 38;

/** The gold level star every player cell wears (#334), tucked at the tower's upper left. */
const STAR_RADIUS = CELL_HEIGHT * 0.19;
const STAR_TEXT_SIZE = CELL_HEIGHT * 0.2;
const STAR_COLOUR = 0xf2c230;
/** Christmas: the dark disc behind a player's level star, as a share of the star's radius (`winterLook.ts`). */
const WINTER_STAR_BACKING = 0.92;

/** Opacity of other players' labels. */
const PLATE_ALPHA = 0.92;

/**
 * Alpha on the hairline between cells: lighter than it was, so the grid
 * recedes behind the camps (#176).
 */
const GRID_ALPHA = 0.2;

/**
 * Flash-style slim name label (owner pick, 2026-10-08): a thin rectangle under
 * the tower, a small star at the tower's upper left, and the tower seated low
 * in its hex.
 */
const FOOT_Y = CELL_HEIGHT * 0.27;
const LABEL_Y = CELL_HEIGHT * 0.36;
const LABEL_TEXT_SIZE = 8;
const LABEL_PADDING = 3;
const STAR_SCALE = 0.58;
/** Dark text on the white label other players get. */
const LABEL_DARK_TEXT = 0x1b2733;
const GOLD_PLATE = 0xd4af37;

export class MapChunk {
  /** The ground and the camps' pictures. */
  readonly container = new Container();
  /**
   * What stands over the ground: badges, players' markers and their plates.
   *
   * A separate container the renderer keeps above every chunk's ground, because
   * a plate or a badge reaches past its own cell and would otherwise be hidden
   * under the next chunk's hexes.
   */
  readonly top = new Container();

  /** Camp tents. Swapped out wholesale for `portraits` at the close tiers. */
  private readonly tents = new Container();
  /** Camp portraits, present only when the art had arrived by build time. */
  private readonly portraits = new Container();
  private readonly details = new Container();
  /** The discs and rings behind camps' level numbers. */
  private readonly badgeDiscs = new Container();
  /** Damaged camps' health bars, shown wherever camps are. */
  private readonly healthBars = new Container();
  /** Players' markers, shown at every chunked tier. */
  private readonly bases = new Container();
  /** The rounded bars behind players' names, sized when their text is laid out. */
  private readonly plates = new Container();
  private readonly labels: LabelLayer;
  /**
   * Every marker above with its cell's foot, so the renderer can stand them
   * upright on the tilted map (`markerPins.ts`) and put them back for the flat
   * one. Each cell's markers share one foot: a camp's portrait's, a player's
   * tower's.
   */
  readonly pins = new MarkerPins();

  /** This chunk's tiles, water and hairlines, which live in the shared ground layer. */
  private readonly groundSprites: Sprite[] = [];
  private readonly outlineSprites: Sprite[] = [];
  /** Each player cell's relation border sprites and its cell, so a plaque can quiet them (clustering). */
  private readonly borderSprites: Sprite[] = [];
  private readonly borderCells: number[] = [];
  /** Per border sprite: an alliance or neutral cell's (drawn as group outlines when zoomed out). */
  private readonly borderGroupable: boolean[] = [];
  /** Alliance and neutral group outlines for the zoomed-out map (tile map; map pin clustering). */
  private groupOutlines: Graphics | null = null;
  private filter: MarkerFilter | null = null;
  private filterVersion = -1;
  private shown = false;
  private outlinesShown = false;
  private readonly requests: LabelRequest[] = [];
  private outlineTexture: Texture | null = null;
  private text: TextLevel = TextLevel.NONE;
  /**
   * Whether this chunk was built with the portrait art available.
   *
   * Not `avatars.ready`: a chunk built before the art loaded has no portrait
   * sprites to show, and asking the shared set would hide its tents in favour
   * of an empty layer. The renderer rebuilds every chunk once the art lands.
   */
  private hasPortraits = false;

  constructor(
    readonly ref: ChunkRef,
    private readonly atlas: MapAtlas,
    private readonly avatars: TribeAvatars,
    private readonly buildings: BuildingAvatars,
    pool: TextPool,
    /** The renderer's layer every chunk's ground is painted into, sorted by `zIndex`. */
    private readonly ground: Container,
    private readonly groundArt: GroundArt,
    private readonly constructionBadge: MapPicture,
    private readonly idleHelper: MapPicture,
    /** The alliance shields drawn on name plates (beta 7); none until each picture lands. */
    private readonly shields: MapShields | null = null,
  ) {
    this.labels = new LabelLayer(pool);
    this.container.interactiveChildren = false;
    this.top.interactiveChildren = false;
    this.container.addChild(
      this.tents,
      this.portraits,
      // Crosses go over whichever of the two is showing.
      this.details,
    );
    this.top.addChild(this.healthBars, this.badgeDiscs, this.bases, this.plates, this.labels.badges);
  }

  /** Shows or hides the whole chunk, ground and top alike. */
  set visible(visible: boolean) {
    this.container.visible = visible;
    this.top.visible = visible;
    if (visible === this.shown) return;
    this.shown = visible;
    this.showGround();
  }

  /** Where the chunk is seen: its lap's distance from lap 0 (`wrap.ts`), map pixels. */
  private lapX = 0;
  private lapY = 0;

  /**
   * Moves the built chunk to the lap it is seen on, so crossing the world's edge never builds one
   * twice. On the tilted screen the markers follow at the next {@link stand}.
   */
  setLap(at: Point): void {
    const dx = at.x - this.lapX;
    const dy = at.y - this.lapY;
    if (dx === 0 && dy === 0) return;
    this.lapX = at.x;
    this.lapY = at.y;
    for (const sprite of this.groundSprites) moveGround(sprite, dx, dy);
    this.pins.setLap(at.x, at.y);
    if (!this.pins.tilted) this.placeLayers();
  }

  /** Stands the markers upright on the tilted screen, or back on the flat map (`MarkerPins.place`). */
  stand(project: Projector | null, key: string): void {
    this.pins.place(project, key);
    this.placeLayers();
  }

  /** On the flat map the layers carry the lap; upright markers stand in screen pixels, lap included. */
  private placeLayers(): void {
    const { tilted } = this.pins;
    for (const layer of [this.container, this.top]) layer.position.set(tilted ? 0 : this.lapX, tilted ? 0 : this.lapY);
  }

  /** How much text this chunk is carrying, for the renderer's budget. */
  get textLevel(): TextLevel {
    return this.text;
  }

  /**
   * Builds every sprite in the chunk from the store.
   *
   * `nowSeconds` only decides whether a truce has expired. A chunk therefore
   * freezes that judgement until it is rebuilt, which the zone refresh clock
   * (ZONE_STALE_SECONDS) guarantees happens within the minute.
   */
  build(store: ZoneStore, nowSeconds: number, context: MapViewerContext): void {
    this.clear();
    this.hasPortraits = this.avatars.ready;

    const cells = chunkCells(this.ref);
    for (let col = cells.minCol; col <= cells.maxCol; col++) {
      for (let row = cells.minRow; row <= cells.maxRow; row++) {
        const cell = store.getCell(col, row);
        const appearance = appearanceOf(cell, nowSeconds, context, { x: col, y: row });
        const spot = mapRoomGrid.cellToPixel(col, row);
        const order = paintOrder(col, row);
        // Where the cell is drawn: its spot on the grid, raised or sunk to its height.
        const centre = { x: spot.x, y: spot.y + cellLift(cell) };

        const height = cell && !isFogCell(cell) ? cell.i : null;
        const tile = height === null ? null : this.groundArt.tileFor(height);
        if (tile && height !== null) {
          const sprite = new Sprite(tile);
          sprite.anchor.set(GROUND_ANCHOR_X, groundAnchorY());
          sprite.position.set(centre.x, centre.y);
          this.addGround(sprite, order);
          if (height <= WATER_MAX_HEIGHT) {
            // The water sheet, at the height the land starts (`groundArt.ts`).
            const water = this.groundArt.waterSurface;
            const surface = place(new Sprite(this.atlas.hex), spot.x, spot.y, water.colour);
            surface.alpha = water.alpha;
            this.addGround(surface, order + 0.5);
          }
        } else {
          // Fog, a cell still loading, or the tiles not here yet: a flat hex of its colour.
          this.addGround(place(new Sprite(this.atlas.hex), centre.x, centre.y, appearance.terrain), order);
        }

        const outline = place(
          new Sprite(this.atlas.outlineFine),
          centre.x,
          centre.y,
          GRID_LINE_COLOUR,
        );
        outline.alpha = GRID_ALPHA;
        this.outlineSprites.push(outline);
        this.addGround(outline, order + 0.25);

        // A player's cell wears its relation border (owner, 8 Nov 2026) on a dark rim. Only seen
        // on the tile map: the painted look hides this ground and draws its own (`BorderLayer`).
        if (appearance.relation !== null) {
          const look = RELATION_LOOK[appearance.relation];
          const alpha = appearance.dimmed ? DIMMED_ALPHA : 1;
          const key = cellKey(col, row);
          const groupable = appearance.relation === "alliance" || appearance.relation === "other";
          if (groupable) this.addGroupSides(store, context, col, row, centre, look.colour);
          const rim = place(new Sprite(this.atlas.relationRims[look.style]), centre.x, centre.y, BORDER_RIM_COLOUR);
          rim.alpha = TILE_RIM_ALPHA * alpha;
          this.addGround(rim, order + 0.3);
          this.addBorder(rim, key, groupable);
          const border = place(new Sprite(this.atlas.relationBorders[look.style]), centre.x, centre.y, look.colour);
          border.alpha = alpha;
          this.addGround(border, order + 0.35);
          this.addBorder(border, key, groupable);
          if (look.style === "triple") {
            const centre2 = place(new Sprite(this.atlas.pinnedCentre), centre.x, centre.y, PINNED_CENTRE_COLOUR);
            centre2.alpha = alpha;
            this.addGround(centre2, order + 0.36);
            this.addBorder(centre2, key, groupable);
          }
        }

        // Each cell's markers know their cell, so map pin clustering can leave them out.
        const key = cellKey(col, row);
        if (appearance.marker === CellMarker.YARD || appearance.marker === CellMarker.OUTPOST) {
          this.addPlayer(appearance, centre.x, centre.y, key);
        } else {
          this.addCamp(appearance, centre.x, centre.y, key);
        }
      }
    }

    this.outlineTexture = this.atlas.outlineFine;
    this.showGround();
  }

  private addGround(sprite: Sprite, order: number): void {
    sprite.zIndex = order;
    if (this.lapX !== 0 || this.lapY !== 0) moveGround(sprite, this.lapX, this.lapY);
    this.groundSprites.push(sprite);
    this.ground.addChild(sprite);
  }

  private addBorder(sprite: Sprite, cell: number, groupable: boolean): void {
    this.borderSprites.push(sprite);
    this.borderCells.push(cell);
    this.borderGroupable.push(groupable);
  }

  /**
   * An alliance or neutral cell's group sides (`groupSidesOf`): the sides towards a cell of another
   * relation, none for a lone cell, drawn into the chunk's outline picture (zoomed out only).
   */
  private addGroupSides(
    store: ZoneStore,
    context: MapViewerContext,
    col: number,
    row: number,
    centre: { x: number; y: number },
    colour: number,
  ): void {
    const viewer = { myAlliance: context.myAlliance, friendMark: context.friendMark };
    const sides = groupSidesOf(col, row, mapRoomGrid.shape, (c, r) => borderRelationOf(store.getCell(c, r), viewer));
    if (sides === 0) return;
    if (!this.groupOutlines) {
      // Over the ground, under the camps and players (the tile map is flat in Classic; on a tilted
      // tile map the chunk's layers stand upright, so the outlines are not shown there).
      this.groupOutlines = new Graphics();
      this.container.addChildAt(this.groupOutlines, 0);
    }
    const corners = mapRoomGrid.writeCellCorners(col, row, CORNERS);
    const lift = centre.y - mapRoomGrid.cellToPixel(col, row).y;
    const g = this.groupOutlines;
    for (const width of [GROUP_RIM_WIDTH, GROUP_LINE_WIDTH]) {
      for (let k = 0; k < 6; k++) {
        if ((sides & (1 << k)) === 0) continue;
        const [a, b] = NEIGHBOUR_EDGES[k]!;
        g.moveTo(corners[a * 2]!, corners[a * 2 + 1]! + lift).lineTo(corners[b * 2]!, corners[b * 2 + 1]! + lift);
      }
      g.stroke({ width, color: width === GROUP_RIM_WIDTH ? BORDER_RIM_COLOUR : colour, cap: "round", join: "round" });
    }
  }

  /** The ground layer is shared, so this chunk's part of it is shown sprite by sprite. */
  private showGround(): void {
    for (const sprite of this.groundSprites) sprite.visible = this.shown;
    for (const sprite of this.outlineSprites) sprite.visible = this.shown && this.outlinesShown;
    this.showBorders();
  }

  /**
   * Relation borders: not under a map pin clustering plaque (`MarkerFilter.quiet`), and when zoomed
   * out with group outlines on, an alliance or neutral cell's own border gives way to its group's.
   */
  private showBorders(): void {
    const quiet = this.filter?.quiet;
    const group = this.filter?.groupBorders ?? false;
    for (let i = 0; i < this.borderSprites.length; i++) {
      const left = (quiet !== undefined && quiet[this.borderCells[i]!] === 1) || (group && this.borderGroupable[i]!);
      this.borderSprites[i]!.visible = this.shown && !left;
    }
    if (this.groupOutlines) this.groupOutlines.visible = this.shown && group && !this.pins.tilted;
  }

  /** Applies the clustering's filter to the markers and the border sprites; cheap while unchanged. */
  applyFilter(filter: MarkerFilter): void {
    this.pins.applyFilter(filter);
    if (filter === this.filter && filter.version === this.filterVersion) return;
    this.filter = filter;
    this.filterVersion = filter.version;
    if (this.borderSprites.length > 0) this.showBorders();
  }

  /** Adds the text this chunk is missing. A no-op once it is already there. */
  ensureText(level: TextLevel): void {
    if (level <= this.text) return;
    this.text = level;
    this.clearPlates();
    this.labels.layOut(this.requests);
  }

  /** Hands this chunk's text back to the pool, keeping its sprites. */
  releaseText(): void {
    if (this.text === TextLevel.NONE) return;
    this.labels.release();
    this.clearPlates();
    this.text = TextLevel.NONE;
  }

  /** Shows and hides layers for the current tier. No geometry work. */
  applyView(view: ChunkView): void {
    if (view.outline && view.outline !== this.outlineTexture) {
      this.outlineTexture = view.outline;
      for (const sprite of this.outlineSprites) sprite.texture = view.outline;
    }
    if (this.outlinesShown !== (view.outline !== null)) {
      this.outlinesShown = view.outline !== null;
      this.showGround();
    }

    // Exactly one of the two camp layers is ever on screen.
    const portraits = view.avatars && this.hasPortraits;
    this.tents.visible = view.details && !portraits;
    this.portraits.visible = view.details && portraits;
    this.details.visible = view.details;
    this.healthBars.visible = view.details;
    this.badgeDiscs.visible = view.badges;
    this.plates.visible = view.badges;
    this.labels.badges.visible = view.badges;
  }

  destroy(): void {
    this.clear();
    this.container.destroy({ children: true });
    this.top.destroy({ children: true });
  }

  private clear(): void {
    this.labels.release();
    this.text = TextLevel.NONE;
    this.requests.length = 0;
    for (const sprite of this.groundSprites) sprite.destroy();
    this.groundSprites.length = 0;
    this.outlineSprites.length = 0;
    this.borderSprites.length = 0;
    this.borderCells.length = 0;
    this.borderGroupable.length = 0;
    this.groupOutlines?.destroy();
    this.groupOutlines = null;
    this.hasPortraits = false;
    this.pins.clear("body");
    this.clearPlates();
    for (const layer of [
      this.tents,
      this.portraits,
      this.details,
      this.badgeDiscs,
      this.healthBars,
      this.bases,
    ]) {
      layer.removeChildren().forEach(destroyChild);
    }
  }

  /** Drops the plates; the text goes back to the pool with them, so both leave the pins. */
  private clearPlates(): void {
    this.pins.clear("text");
    this.plates.removeChildren().forEach(destroyChild);
  }

  /**
   * A wild monster camp: its tent, its portrait, and its level on a badge.
   * Dims along with the rest of the map under the kit filter (#334).
   */
  private addCamp(appearance: CellAppearance, x: number, y: number, cell: number): void {
    const destroyed = appearance.marker === CellMarker.CAMP_DESTROYED;
    if (appearance.marker !== CellMarker.CAMP && !destroyed) return;
    const alpha = appearance.dimmed ? DIMMED_ALPHA : 1;
    // Where the camp stands: the portrait's foot. Its tent, cross and badge go with it.
    const foot: Foot = { x, y: y + AVATAR_BASE_Y, cell, camp: true };

    const tent = place(
      new Sprite(destroyed ? this.atlas.tentDestroyed : this.atlas.tent),
      x,
      y + GLYPH_Y,
      appearance.markerColour,
    );
    tent.scale.set(GLYPH_SCALE);
    tent.alpha = alpha;
    this.tents.addChild(tent);
    this.pins.add(foot, tent);

    const portrait = this.addPortrait(appearance, foot, destroyed, alpha);

    if (destroyed) {
      // The cross sits on the picture the close tiers show, or on the tent.
      const cross = place(
        new Sprite(this.atlas.cross),
        x,
        y + (portrait ? PORTRAIT_CROSS_Y : GLYPH_Y),
        DAMAGE_COLOUR,
      );
      cross.scale.set(GLYPH_SCALE);
      cross.alpha = alpha;
      this.details.addChild(cross);
      this.pins.add(foot, cross);
    }

    if (appearance.campHealth !== null) this.addHealthBar(appearance.campHealth, foot, x, y, alpha);

    if (appearance.badge === "") return;
    const bx = x + BADGE_X;
    const by = y + BADGE_Y;
    const badgeDisc = disc(this.atlas.disc, bx, by, BADGE_RADIUS, MARKER_FILL_COLOUR);
    const badgeRing = disc(this.atlas.ring, bx, by, BADGE_RADIUS, appearance.markerColour);
    badgeDisc.alpha = alpha;
    badgeRing.alpha = alpha;
    this.badgeDiscs.addChild(badgeDisc, badgeRing);
    this.pins.add(foot, badgeDisc);
    this.pins.add(foot, badgeRing);
    this.requests.push({
      text: appearance.badge,
      x: bx,
      y: by,
      size: BADGE_TEXT_SIZE,
      maxWidth: BADGE_RADIUS * 1.6,
      alpha,
      placed: (text) => this.pins.add(foot, text, "text"),
    });
  }

  /**
   * A damaged camp's health bar over its picture: the dark track, then the
   * fill from its left edge for the `health` percent the camp has left. Both
   * are pinned to the camp's foot, so they stand upright on the tilted map
   * with the portrait.
   */
  private addHealthBar(health: number, foot: Foot, x: number, y: number, alpha: number): void {
    const scale = tagStyle(isFlatGround(), hexShape()).scale;
    const width = HEALTH_BAR_WIDTH * scale;
    const height = HEALTH_BAR_HEIGHT * scale;
    const border = HEALTH_BAR_BORDER * scale;
    // Just clear of the portrait's head, however tall the painted map makes the bar.
    const by = y + HEALTH_BAR_TOP - border - height / 2;

    const track = new Sprite(Texture.WHITE);
    track.anchor.set(0.5, 0.5);
    track.position.set(x, by);
    track.width = width + border * 2;
    track.height = height + border * 2;
    track.tint = MARKER_FILL_COLOUR;
    track.alpha = HEALTH_TRACK_ALPHA * alpha;

    const fill = new Sprite(Texture.WHITE);
    fill.anchor.set(0, 0.5);
    fill.position.set(x - width / 2, by);
    fill.width = (width * health) / 100;
    fill.height = height;
    fill.tint = campHealthColour(health);
    fill.alpha = alpha;

    this.healthBars.addChild(track, fill);
    this.pins.add(foot, track);
    this.pins.add(foot, fill);
  }

  /**
   * The tent's understudy at the close tiers.
   *
   * Anchored at the foot rather than the centre, so the creatures stand on one
   * baseline whatever their proportions. The four crops are not the same shape,
   * and centring them would leave the tall ones sitting lower than the wide.
   */
  private addPortrait(
    appearance: CellAppearance,
    foot: Foot,
    destroyed: boolean,
    alpha: number,
  ): boolean {
    const texture = this.avatars.textureFor(appearance.tribe);
    if (!texture) return false;

    const sprite = new Sprite(texture);
    sprite.anchor.set(0.5, 1);
    sprite.setSize((AVATAR_HEIGHT * texture.width) / texture.height, AVATAR_HEIGHT);
    sprite.position.set(foot.x, foot.y);
    sprite.tint = destroyed ? AVATAR_DESTROYED_TINT : 0xffffff;
    sprite.alpha = (destroyed ? AVATAR_DESTROYED_ALPHA : 1) * alpha;
    this.portraits.addChild(sprite);
    this.pins.add(foot, sprite);
    return true;
  }

  /**
   * A player's yard or outpost (#334, Flash-faithful redraw): the Town Hall or
   * outpost picture standing on the hex (tinted by the outpost's Starter Kit),
   * a gold level star top-left, and a name plate below it, coloured and iconed
   * by how the cell relates to the viewer. The player's own outpost wears an
   * amber dot while an invitation to move onto it waits (#205). The kit
   * filter dims every sprite this draws together when the cell does not match
   * it.
   *
   * A cell under damage protection wears Flash's glass dome over its building
   * (#338), an active truce a small green tick, and the player's own outpost
   * with a free worker the little blue worker (Classic) or, while it builds,
   * the construction badge (Modern). All of them are drawn in `bases`
   * so they sit over the building but under the star and the plate (both in
   * later layers), and dim with the rest of the cell under the kit filter.
   */
  private addPlayer(appearance: CellAppearance, x: number, y: number, cell: number): void {
    const alpha = appearance.dimmed ? DIMMED_ALPHA : 1;
    const outpost = appearance.marker === CellMarker.OUTPOST;
    const footX = x;
    const footY = y + FOOT_Y;
    const foot: Foot = { x: footX, y: footY, cell };
    const flashScale = BUILDING_HEIGHT / FLASH_TOWER_HEIGHT;

    const texture = this.buildings.textureFor(
      outpost ? BuildingKind.OUTPOST : BuildingKind.YARD,
      appearance.hallLevel,
    );
    if (texture) {
      const sprite = new Sprite(texture);
      sprite.anchor.set(0.5, 1);
      sprite.setSize((BUILDING_HEIGHT * texture.width) / texture.height, BUILDING_HEIGHT);
      sprite.position.set(footX, footY);
      if (appearance.kit !== null && appearance.kit !== OutpostKit.NONE) {
        sprite.tint = KIT_TINT[appearance.kit];
      }
      sprite.alpha = alpha;
      this.bases.addChild(sprite);
      this.pins.add(foot, sprite);

      if (appearance.protected) {
        const dome = new Sprite(this.atlas.protectionDome);
        // The baked tile has 2 units of padding on every side; the foot is DOME_ABOVE_FOOT + 2 below its top.
        dome.anchor.set(0.5, (DOME_ABOVE_FOOT + 2) / (DOME_HEIGHT + 4));
        // Sized from the tower's full drawn bounds so the glass encloses it, spire and all.
        const { scaleX, scaleY } = domeScale(sprite.width, sprite.height);
        dome.setSize((DOME_WIDTH + 4) * scaleX, (DOME_HEIGHT + 4) * scaleY);
        dome.position.set(footX, footY);
        dome.alpha = alpha;
        this.bases.addChild(dome);
        this.pins.add(foot, dome);
      }

      if (appearance.truce) {
        const tick = new Sprite(this.atlas.truceTick);
        tick.anchor.set(0.5);
        tick.setSize((TICK_WIDTH + 2) * flashScale, (TICK_HEIGHT + 2) * flashScale);
        tick.position.set(footX + sprite.width * 0.5, footY - sprite.height * 0.8);
        tick.alpha = alpha;
        this.bases.addChild(tick);
        this.pins.add(foot, tick);
      }

      const helperTexture = appearance.idleWorker ? this.idleHelper.texture : null;
      if (helperTexture) {
        const worker = new Sprite(helperTexture);
        worker.anchor.set(0.5);
        // Half again as big while the filter looks for idle workers, so they read across the map.
        const workerSize = WORKER_SIZE * flashScale * (appearance.idleHighlight ? 1.5 : 1);
        worker.setSize(workerSize, workerSize);
        worker.position.set(footX + (DOME_WIDTH / 2) * flashScale, footY - DOME_ABOVE_FOOT * flashScale * WORKER_Y_FRACTION);
        worker.alpha = alpha;
        this.bases.addChild(worker);
        this.pins.add(foot, worker);
      }

      const badgeTexture = appearance.underConstruction ? this.constructionBadge.texture : null;
      if (badgeTexture) {
        // Where Flash's worker stood, a little larger: the painted sign has a white rim.
        const badge = new Sprite(badgeTexture);
        badge.anchor.set(0.5);
        const scale = (BADGE_SIZE * flashScale) / Math.max(badgeTexture.width, badgeTexture.height);
        badge.setSize(badgeTexture.width * scale, badgeTexture.height * scale);
        badge.position.set(footX + (DOME_WIDTH / 2) * flashScale, footY - DOME_ABOVE_FOOT * flashScale * WORKER_Y_FRACTION);
        badge.alpha = alpha;
        this.bases.addChild(badge);
        this.pins.add(foot, badge);
      }
    }

    if (appearance.invitePending) {
      // Flash's open envelope, at the tower's upper left (the tick sits upper right, the worker lower right).
      const envelope = new Sprite(this.atlas.inviteEnvelope);
      envelope.anchor.set(0.5);
      envelope.setSize((ENVELOPE_WIDTH + 2) * flashScale, (ENVELOPE_HEIGHT + 2) * flashScale);
      envelope.position.set(footX - BUILDING_HEIGHT * 0.34, footY - BUILDING_HEIGHT * 0.66);
      envelope.rotation = 0.2; // Flash tilts it a little clockwise
      envelope.alpha = alpha;
      this.bases.addChild(envelope);
      this.pins.add(foot, envelope);
    }

    // The tag and star grow and turn to mock-up B's parchment on the painted map (plan step 8).
    const style = tagStyle(isFlatGround(), hexShape());
    // The gold level star every player cell wears (#334).
    const starRadius = STAR_RADIUS * STAR_SCALE * style.starScale;
    const starX = footX - BUILDING_HEIGHT * 0.3;
    const starY = footY - BUILDING_HEIGHT * 0.82;
    if (winterMap()) {
      // On the Christmas snow the gold star and its white number lose their edge (neon, 28 Nov 2026):
      // a dark disc behind it, as the camps' level badges have.
      const backing = disc(this.atlas.disc, starX, starY + starRadius * 0.06, starRadius * WINTER_STAR_BACKING, MARKER_FILL_COLOUR);
      backing.alpha = alpha * 0.92;
      this.badgeDiscs.addChild(backing);
      this.pins.add(foot, backing);
    }
    const star = icon(this.atlas.star, starX, starY, starRadius, STAR_COLOUR);
    star.alpha = alpha;
    this.badgeDiscs.addChild(star);
    this.pins.add(foot, star);
    this.requests.push({
      text: appearance.star,
      x: starX,
      y: starY,
      size: STAR_TEXT_SIZE * STAR_SCALE * style.starScale,
      maxWidth: starRadius * 1.6,
      alpha,
      placed: (text) => this.pins.add(foot, text, "text"),
    });

    if (appearance.plate === "") return;
    const halfHeight = SLIM_PLATE_HALF_HEIGHT * style.scale;
    // A larger tag hangs a little lower, its top where today's tag's top is.
    const py = y + LABEL_Y + (halfHeight - SLIM_PLATE_HALF_HEIGHT);
    const height = halfHeight * 2;
    // Capped to the hex's width at the label's lower edge, so it never spills into a neighbour.
    const maxTotalWidth = hexWidthAt(py - y + halfHeight * 0.5);
    const whiteLabel = appearance.plateColour === RELATION_OTHER_COLOUR;
    const gold = appearance.plateColour === GOLD_PLATE;
    this.requests.push({
      text: appearance.plate,
      x,
      y: py,
      size: LABEL_TEXT_SIZE * style.scale,
      minSize: LABEL_TEXT_SIZE * 0.7 * style.scale,
      maxWidth: Math.max(maxTotalWidth - LABEL_PADDING * style.scale * 2, height),
      alpha,
      // The painted tag's bold dark words (the plain face), like mock-up B's.
      light: style.text === null,
      dark: style.text ?? (whiteLabel ? LABEL_DARK_TEXT : gold ? OWN_PLATE_TEXT_COLOUR : 0xffffff),
      placed: (text) => this.pins.add(foot, text, "text"),
      measured: (width) => this.addLabel(foot, x, py, width, maxTotalWidth, appearance, alpha, style),
    });
  }

  /** The thin rectangle behind a name: white for others, the relation colour otherwise. */
  private addLabel(
    foot: Foot,
    x: number,
    y: number,
    textWidth: number,
    maxTotalWidth: number,
    appearance: CellAppearance,
    alpha: number,
    style: TagStyle,
  ): void {
    const halfHeight = SLIM_PLATE_HALF_HEIGHT * style.scale;
    const height = halfHeight * 2;
    const total = Math.min(Math.max(textWidth + LABEL_PADDING * style.scale * 2, height * 1.5), maxTotalWidth);
    const plate = new NineSliceSprite({
      texture: this.atlas.plateRect,
      leftWidth: SLIM_PLATE_HALF_HEIGHT,
      rightWidth: SLIM_PLATE_HALF_HEIGHT,
      topHeight: SLIM_PLATE_HALF_HEIGHT,
      bottomHeight: SLIM_PLATE_HALF_HEIGHT,
    });
    plate.width = total;
    plate.height = height;
    plate.position.set(x - total / 2, y - halfHeight);
    plate.tint = style.plate ?? (appearance.plateColour === RELATION_OTHER_COLOUR ? 0xffffff : appearance.plateColour);
    plate.alpha = (style.plateAlpha ?? (appearance.own ? 1 : PLATE_ALPHA)) * alpha;
    this.plates.addChild(plate);
    this.pins.add(foot, plate, "text");

    // The owner's alliance shield hanging off the plate's left end (beta 7, design v5 §12),
    // a little taller than the plate so it reads as a badge, not a letter.
    const shieldTexture = appearance.shield > 0 ? (this.shields?.texture(appearance.shield) ?? null) : null;
    if (shieldTexture) {
      const shield = new Sprite(shieldTexture);
      shield.anchor.set(0.5);
      const size = height * SHIELD_PLATE_SCALE;
      const scale = size / Math.max(shieldTexture.width, shieldTexture.height);
      shield.setSize(shieldTexture.width * scale, shieldTexture.height * scale);
      // Just left of the words: it overlaps only the plate's own padding.
      shield.position.set(x - total / 2 - shield.width / 2 + LABEL_PADDING * style.scale, y);
      shield.alpha = alpha;
      this.plates.addChild(shield);
      this.pins.add(foot, shield, "text");
    }
  }
}

/** An alliance shield's height over its name plate's. */
export const SHIELD_PLATE_SCALE = 1.7;

/**
 * How big the protection dome's baked picture is drawn so the glass encloses
 * the whole tower (spire included) with a margin: tall enough for the full
 * drawn height, wide enough that the tower's upper body sits inside the
 * ellipse the picture draws (see `drawDome`).
 */
const domeScale = (towerWidth: number, towerHeight: number): { scaleX: number; scaleY: number } => {
  const floorCentre = 16; // units above the foot
  const domeRy = 35;
  const scaleY = (towerHeight * 1.1) / DOME_ABOVE_FOOT;
  // Probes down the tower: [half-width fraction of its width, height fraction].
  const probes: [number, number][] = [
    [0.5, 0.55],
    [0.4, 0.8],
    [0.2, 1],
  ];
  let scaleX = scaleY;
  for (const [widthFraction, heightFraction] of probes) {
    const dy = (towerHeight * heightFraction) / scaleY - floorCentre;
    const inside = 0.85 - (dy / domeRy) ** 2;
    if (inside <= 0.05) continue;
    scaleX = Math.max(scaleX, (towerWidth * widthFraction) / ((DOME_WIDTH / 2) * Math.sqrt(inside)));
  }
  return { scaleX, scaleY };
};

const place = (sprite: Sprite, x: number, y: number, tint: number): Sprite => {
  sprite.anchor.set(0.5, 0.5);
  sprite.position.set(x, y);
  sprite.tint = tint;
  return sprite;
};

/** A disc or ring from the atlas, at a radius. */
const disc = (texture: Texture, x: number, y: number, radius: number, tint: number): Sprite => {
  const sprite = place(new Sprite(texture), x, y, tint);
  sprite.scale.set(radius / MARKER_UNIT);
  return sprite;
};

/** The star or a relation icon from the atlas (#334), baked at `ICON_UNIT` rather than `MARKER_UNIT`. */
const icon = (texture: Texture, x: number, y: number, radius: number, tint: number): Sprite => {
  const sprite = place(new Sprite(texture), x, y, tint);
  sprite.scale.set(radius / ICON_UNIT);
  return sprite;
};

/** Sprites share the atlas, so a child is destroyed without its texture. */
const destroyChild = (child: Container): void => child.destroy();
