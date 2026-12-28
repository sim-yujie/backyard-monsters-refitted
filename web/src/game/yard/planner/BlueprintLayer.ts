import { BitmapFontManager, BitmapText, Container, Graphics, Sprite, type Texture } from "pixi.js";
import type { Point, Rect } from "../YardGrid";
import { yardSize } from "../YardGrid";
import {
  ArtState,
  resolveArt,
  type ResolvedAnim,
  type ResolvedArt,
  type ResolvedImage,
} from "../buildingArt";
import type { YardTextures } from "../YardTextures";
import { isFrostYard, type Yard, type YardBuilding } from "../yardModel";
import {
  BLUEPRINT_WORLD,
  blueprintToWorld,
  centredRect,
  MIN_NAMED_WIDTH,
  OBSTACLE_COLOURS,
  rectContains,
  rectCorners,
  stackBoxes,
  tileCategory,
  tileColours,
  tileLabel,
  tileRect,
  tileShowsIcon,
} from "./blueprint";
import type { Corners } from "./marquee";
import { DECORATION_HEIGHT, DECORATION_WIDTH, isDecoration, plotSizeOf } from "./placement";
import { dashedRect } from "./PlannerOverlay";
import { beyondPlotBands, blueprintPlotRect, refTiles, type RefTile } from "./blueprintRef";

/** What the reference layer draws: a shared blueprint's buildings and its plot size (`blueprintRef.ts`). */
export interface ReferenceBlueprint {
  readonly nodes: readonly { readonly t: number; readonly x: number; readonly y: number }[];
  readonly expansion: number;
}

/**
 * The blueprint view's scene graph: flat ground, a grid, the plot and its next
 * expansion, one tile per building and one blob per mushroom.
 *
 * A tile is its footprint in category colour with the building's own picture
 * shrunk onto it and a level pill in the corner. "Picture" is the whole stack
 * the isometric view draws — a Railgun's base *and* its gun — fitted as one
 * group so the parts stay in register. The images come from the yard's texture
 * cache, so opening the planner on a yard that is already drawn costs no
 * fetches; until they arrive — or for good, on a type the art table does not
 * know — the tile wears the shortened name instead.
 *
 * Built lazily the first time the view is shown, because most visits to the
 * yard never open the planner and a 575-tile scene is not free. After that it
 * is never rebuilt for a move: a tile is a container, and moving a building is
 * setting its position. The selection chrome is not drawn here — the planner
 * overlay draws it from `cornersOf`, the same way it does for the isometric
 * diamonds — so the two views share every outline.
 *
 * Colours after `PlannerDesignView.as` (grass 0x669633, plot 25% white with a
 * white edge, next expansion dashed) and `BuildingItem` (category tints). A
 * Frostmaw yard of the Frozen Wasteland lies on snow, as its 3D view does
 * (owner, 9 Dec 2026: "snow ground"): a shaded snow blue the white plot edge
 * and guide lines still show on.
 */

const GRASS = 0x669633;
/** The shade over a bigger blueprint's part past the player's plot. */
const BEYOND_SHADE = 0x10141a;
const BEYOND_ALPHA = 0.45;
/** A ghost tile's edge: white, as a drawing, where the player's own tiles have a dark edge. */
const GHOST_EDGE = 0xf4fbff;
const SNOW = 0x9fb6c9;
const PLOT_EDGE = 0xffffff;
const GRID_LINE = 0xffffff;
/** Yard units between the faint guide lines. */
const GRID_SPACING = 100;

const FONT = "BlueprintLabel";
const FONT_PX = 24;
let fontInstalled = false;

/** Installs the one bitmap font every tile label shares; see LabelLayer. */
const installFont = (): void => {
  if (fontInstalled) return;
  fontInstalled = true;
  BitmapFontManager.install({
    name: FONT,
    style: {
      // Titan One (#223) has one weight, already bold; no fontWeight, or the
      // browser fakes a heavier cut when it rasterises this atlas.
      fontFamily: "Titan One, sans-serif",
      fontSize: FONT_PX,
      fill: 0xffffff,
      stroke: { color: 0x101418, width: 4, join: "round" },
    },
    resolution: 2,
    chars: PRINTABLE_ASCII + "…",
  });
};

/** Every printable ASCII character, plus the ellipsis `tileLabel` uses. */
const PRINTABLE_ASCII = Array.from({ length: 95 }, (_, i) => String.fromCharCode(32 + i)).join(
  "",
);

/** Mushroom footprint, `client/scripts/BUILDING7.as:9-10`. */
const MUSHROOM_SIZE = 30;

/** Tiles narrower than this get no level either. Walls. */
const MIN_LEVELLED_WIDTH = 40;

/**
 * Zoom below which the tile labels are hidden.
 *
 * The label is 9 px and the name is 11 px, and text under about 6 screen pixels
 * is a smear rather than a word: 6 / 11 is 0.55. The icons stay on past this,
 * because a silhouette survives being shrunk in a way that lettering does not.
 */
const LABEL_MIN_ZOOM = 0.55;

/**
 * Zoom below which the icons go too, leaving plain colour blocks.
 *
 * A 70 unit tile is 20 screen pixels here, which is about where a building
 * stops being a shape and starts being a speck. Hiding them is also what keeps
 * a whole-yard pan cheap: at this zoom every one of the 575 tiles is on screen
 * at once, and a hidden sprite is skipped before it reaches the batcher.
 */
const ICON_MIN_ZOOM = 0.28;

/** The level pill: inset from the tile's corner, and padding around its text. */
const PILL_INSET = 2;
const PILL_PAD_X = 3;
const PILL_PAD_Y = 1;
const PILL_FILL = 0x101418;
const PILL_ALPHA = 0.72;

/**
 * One layer of a building's art: a still picture, or cell 0 of an animation
 * strip.
 *
 * The two are fetched differently — `YardTextures.get` against
 * `YardTextures.strip` — but are drawn the same way, so the tile keeps them in
 * one list in stacking order and asks `textureOf` for whichever applies.
 */
type ArtPart =
  | { readonly kind: "image"; readonly image: ResolvedImage }
  | { readonly kind: "anim"; readonly anim: ResolvedAnim };

/**
 * The layers of a building at rest, bottom to top: its top picture and then
 * each animation strip's first cell.
 *
 * This is the stack `YardBuildings` builds, minus the shadow — the top sprite
 * with the strips added straight after it, which is what puts a Railgun's gun
 * over its base. A building whose still top is only cell 0 of its first strip
 * (types 22, 53, 105 and 129) contributes that strip once rather than twice,
 * exactly as the isometric view hides the top the moment the strip is playing.
 */
const partsOf = (art: ResolvedArt): ArtPart[] => {
  const parts: ArtPart[] = art.topIsAnim ? [] : [{ kind: "image", image: art.top }];
  for (const anim of art.anims) parts.push({ kind: "anim", anim });
  return parts;
};

interface Tile {
  readonly building: YardBuilding;
  readonly root: Container;
  /** The shortened name: the stand-in shown until an icon arrives, if ever. */
  nameText: BitmapText | null;
  /** The level pill, background and text together; null when unlevelled. */
  readonly badge: Container | null;
  /** The pill's background, sized to the level text. */
  readonly pill: Graphics | null;
  /** The level text alone; null when absent. */
  readonly levelText: BitmapText | null;
  /** The pictures this tile wants, bottom to top; empty when it wants none. */
  readonly art: readonly ArtPart[];
  /** The building's one whole picture, for when a strip among them is absent. */
  readonly still: ResolvedImage | null;
  /** Those pictures, drawn together, once they have all settled. */
  icon: Container | null;
  /** Where the tile is drawn right now, in yard units. */
  x: number;
  y: number;
  /** The {@link BlueprintLayer.settle} round it was last raised in, or -1. */
  raised: number;
}

export class BlueprintLayer {
  readonly root = new Container();

  private readonly ground = new Graphics();
  private readonly obstacles = new Graphics();
  /**
   * The planner's decals in this view: range discs and the centre mark.
   *
   * Between the ground and the tiles, so a disc tints the grass and never the
   * buildings, the same place the isometric view puts it. Over the tiles, 23
   * overlapping discs washed the towers in the middle of a base out of sight.
   * Only the tiles are ever rebuilt, so whatever the planner hangs here stays.
   */
  readonly decals = new Container();
  private readonly tiles = new Container();
  /**
   * A shared blueprint as a see-through layer (beta 12, owner 18 Dec 2026):
   * under the player's own tiles, so a ghost still in sight is a building
   * not yet moved onto it. `ghosts` fades with the slider; `beyond` (the
   * shade over the part of a bigger blueprint past the player's plot) does
   * not, so "this part will not fit" reads at every fade.
   */
  private readonly reference = new Container();
  private readonly ghosts = new Container();
  private readonly ghostShapes = new Graphics();
  private readonly ghostLabels = new Container();
  private readonly beyond = new Graphics();
  private referenceBlueprint: ReferenceBlueprint | null = null;
  private referenceShown = true;
  private readonly byId = new Map<number, Tile>();
  /** Draw order, so `pick` can walk it backwards. */
  private order: Tile[] = [];
  /**
   * Counts the planner's commits ({@link settle}). A tile that moves is
   * raised over the others once per round, not on every pointer move of the
   * same drag, which for a 400-wall run would be 400 re-stacks a move.
   */
  private round = 0;

  /** Tiles whose picture has been asked for but has not arrived yet. */
  private awaiting: Tile[] = [];
  /** Drops the texture-cache subscription when the layer goes away. */
  private readonly unwatch: () => void;
  /** Set while a sweep of `awaiting` is already queued for this tick. */
  private sweeping = false;

  private yard: Yard | null = null;
  private built = false;
  /** Whether the labels are showing; `setZoom` is the only thing that sets it. */
  private labelsVisible = true;
  /** Whether the icons are showing. Hidden further out than the labels. */
  private iconsVisible = true;
  /**
   * Where the renderer has put buildings, and which it has hidden, by id.
   *
   * Held rather than applied and forgotten, because the tiles are rebuilt
   * whenever the yard is, and built on the first switch to this view, and the planner can store,
   * clear or move half the yard before that. Without these the first build
   * drew the save as it was, so a cleared yard showed every building both in
   * the drawer and on the plot.
   */
  private readonly moved = new Map<number, { x: number; y: number }>();
  private readonly hiddenIds = new Set<number>();

  /**
   * @param textures The yard's texture cache, shared rather than duplicated:
   * the blueprint draws the same pictures the isometric view does, and by the
   * time the planner is open most of them are already in it.
   */
  constructor(private readonly textures: YardTextures) {
    this.root.visible = false;
    this.root.eventMode = "none";
    this.decals.eventMode = "none";
    this.reference.eventMode = "none";
    this.reference.visible = false;
    this.ghosts.addChild(this.ghostShapes, this.ghostLabels);
    this.reference.addChild(this.ghosts, this.beyond);
    this.root.addChild(this.ground, this.obstacles, this.decals, this.reference, this.tiles);
    this.unwatch = textures.watch(() => {
      this.scheduleSweep();
    });
  }

  /** Remembers the yard; the scene is built on the first `setActive(true)`. */
  show(yard: Yard): void {
    this.yard = yard;
    this.built = false;
    // A new yard starts drawn as saved, as the isometric sprites do.
    this.moved.clear();
    this.hiddenIds.clear();
    this.clearTiles();
  }

  setActive(active: boolean): void {
    if (active && !this.built) this.build();
    this.root.visible = active;
  }

  /**
   * Tells the layer the camera's zoom, which decides how much of a tile is
   * worth drawing: name and level pill, then the icon, then nothing but colour.
   *
   * Only a crossing costs anything: both flags are compared first, so the loop
   * over the tiles runs twice in a zoom from the plot to a single building
   * rather than once per wheel notch.
   */
  setZoom(zoom: number): void {
    const labels = zoom >= LABEL_MIN_ZOOM;
    const icons = zoom >= ICON_MIN_ZOOM;
    if (labels === this.labelsVisible && icons === this.iconsVisible) return;
    this.labelsVisible = labels;
    this.iconsVisible = icons;
    this.ghostLabels.visible = labels;
    for (const tile of this.byId.values()) {
      if (tile.nameText) tile.nameText.visible = labels;
      if (tile.badge) tile.badge.visible = labels;
      if (tile.icon) tile.icon.visible = icons;
    }
  }

  /** The world extent the camera roams: the decoration area plus margin. */
  worldSize(): { width: number; height: number } {
    return { width: BLUEPRINT_WORLD.width, height: BLUEPRINT_WORLD.height };
  }

  /** What "zoom to fit" frames: the plot, with a little air around it. */
  fitRect(): Rect {
    const [width, height] = plotSizeOf(this.yard ?? { expansionLevel: 0 });
    return centredRect(width / 2 + 40, height / 2 + 40);
  }

  /** The plot outline in world pixels, clockwise from the top-left. */
  plotCorners(): Corners {
    const [width, height] = plotSizeOf(this.yard ?? { expansionLevel: 0 });
    return rectCorners(centredRect(width / 2, height / 2));
  }

  /**
   * Shows a shared blueprint as the see-through reference layer, or takes it
   * away with null. Drawn for this yard's footprints and plot.
   */
  setReference(blueprint: ReferenceBlueprint | null): void {
    this.referenceBlueprint = blueprint;
    if (this.built) this.drawReference();
    this.reference.visible = this.referenceShown && blueprint !== null;
  }

  /** The layer's switch and fade: `alpha` 0 to 1 for the ghost tiles. */
  setReferenceLook(look: { readonly visible: boolean; readonly alpha: number }): void {
    this.referenceShown = look.visible;
    this.ghosts.alpha = Math.min(1, Math.max(0, look.alpha));
    this.reference.visible = look.visible && this.referenceBlueprint !== null;
  }

  /** Draws a building's tile at a yard position. */
  place(id: number, x: number, y: number): void {
    this.moved.set(id, { x, y });
    const tile = this.byId.get(id);
    if (!tile || (tile.x === x && tile.y === y)) return;
    tile.x = x;
    tile.y = y;
    const world = blueprintToWorld(x, y);
    tile.root.position.set(world.x, world.y);
    this.raise(tile);
  }

  /**
   * A drag or a carry is over (the planner re-stacks the yard on a commit):
   * the next move raises its tiles afresh.
   */
  settle(): void {
    this.round++;
  }

  /**
   * Draws a moving tile over the others (owner, 19 Nov 2026): on top of the
   * building it is dragged across, as the yard draws the building in hand,
   * rather than under whichever tile happened to be added after it. Tiles do
   * not overlap at rest, so the order only shows while something is moving.
   */
  private raise(tile: Tile): void {
    if (tile.raised === this.round) return;
    tile.raised = this.round;
    this.tiles.addChild(tile.root);
    const at = this.order.indexOf(tile);
    if (at >= 0) this.order.splice(at, 1);
    this.order.push(tile);
  }

  /** Puts every tile back where the save had its building, and shows them all. */
  reset(): void {
    this.hiddenIds.clear();
    for (const tile of this.byId.values()) {
      tile.root.visible = true;
      this.place(tile.building.id, tile.building.x, tile.building.y);
    }
    this.moved.clear();
  }

  /**
   * Shows or hides one tile, for the planner's drawer.
   *
   * A stored building is not on the plot, so the blueprint — which is a
   * drawing of the plot and nothing else — simply does not draw it.
   */
  setHidden(id: number, hidden: boolean): void {
    if (hidden) this.hiddenIds.add(id);
    else this.hiddenIds.delete(id);
    const tile = this.byId.get(id);
    if (tile) tile.root.visible = !hidden;
  }

  /** The topmost building whose tile is under a world point, or null. */
  pick(worldX: number, worldY: number): YardBuilding | null {
    for (let i = this.order.length - 1; i >= 0; i--) {
      const tile = this.order[i];
      if (!tile || !tile.root.visible) continue;
      if (rectContains(this.rectOf(tile), worldX, worldY)) return tile.building;
    }
    return null;
  }

  /** A building's tile corners where it is drawn now, or null. */
  cornersOf(id: number): Corners | null {
    const tile = this.byId.get(id);
    return tile ? rectCorners(this.rectOf(tile)) : null;
  }

  /** The middle of a building's tile where it is drawn now, or null. */
  centreOf(id: number): Point | null {
    const tile = this.byId.get(id);
    if (!tile) return null;
    const rect = this.rectOf(tile);
    return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
  }

  destroy(): void {
    this.unwatch();
    this.clearTiles();
    this.root.destroy({ children: true });
  }

  /* ── Building the scene ─────────────────────────────────────────────── */

  private rectOf(tile: Tile): Rect {
    return tileRect(tile.building.type, tile.x, tile.y, this.yard?.kind);
  }

  private build(): void {
    const yard = this.yard;
    if (!yard) return;
    this.built = true;
    installFont();
    this.drawGround(yard);
    this.drawObstacles(yard);
    this.clearTiles();
    for (const building of yard.buildings) this.addTile(building);
    this.drawReference();
    // Catch up with whatever the renderer said before there were tiles.
    for (const [id, at] of this.moved) this.place(id, at.x, at.y);
    for (const id of this.hiddenIds) this.setHidden(id, true);
  }

  private drawGround(yard: Yard): void {
    const g = this.ground;
    g.clear();

    const area = centredRect(DECORATION_WIDTH / 2, DECORATION_HEIGHT / 2);
    g.rect(area.x, area.y, area.width, area.height).fill({ color: isFrostYard(yard) ? SNOW : GRASS });

    // Guide lines every GRID_SPACING units, measured from the plot centre so a
    // line always runs through the origin.
    for (let x = area.x; x <= area.x + area.width; x += GRID_SPACING) {
      g.moveTo(x, area.y).lineTo(x, area.y + area.height);
    }
    for (let y = area.y; y <= area.y + area.height; y += GRID_SPACING) {
      g.moveTo(area.x, y).lineTo(area.x + area.width, y);
    }
    g.stroke({ width: 1, color: GRID_LINE, alpha: 0.08 });

    // The next expansion, if there is one, as a dashed outline behind the plot.
    // A wild yard (the tribe yard editor's) has its grown plot and no next one.
    const [width, height] = plotSizeOf(yard);
    const [nextWidth, nextHeight] = yardSize(yard.expansionLevel + 1);
    if (!yard.wild && nextWidth > width) {
      const next = centredRect(nextWidth / 2, nextHeight / 2);
      g.rect(next.x, next.y, next.width, next.height).fill({ color: 0xffffff, alpha: 0.08 });
      dashedRect(g, next, { color: 0xeeeeee, alpha: 0.7, width: 2 });
    }

    const plot = centredRect(width / 2, height / 2);
    g.rect(plot.x, plot.y, plot.width, plot.height)
      .fill({ color: 0xffffff, alpha: 0.25 })
      .stroke({ width: 2, color: PLOT_EDGE, alpha: 1 });
  }

  private drawReference(): void {
    const g = this.ghostShapes;
    g.clear();
    this.beyond.clear();
    for (const child of this.ghostLabels.removeChildren()) child.destroy();
    const blueprint = this.referenceBlueprint;
    const yard = this.yard;
    if (!blueprint || !yard) return;
    const tiles = refTiles(blueprint, yard.kind);
    for (const tile of tiles) {
      g.rect(tile.rect.x + 1, tile.rect.y + 1, tile.rect.width - 2, tile.rect.height - 2)
        .fill({ color: tile.fill })
        .stroke({ width: 2, color: GHOST_EDGE, alignment: 1 });
    }
    for (const tile of tiles) this.addGhostLabel(tile);
    this.ghostLabels.visible = this.labelsVisible;

    // A blueprint for a bigger plot: shade what lies past the player's plot
    // and outline the plot it was made for.
    const bands = beyondPlotBands(blueprint.expansion, yard.expansionLevel);
    if (bands.length > 0) {
      for (const band of bands) this.beyond.rect(band.x, band.y, band.width, band.height);
      this.beyond.fill({ color: BEYOND_SHADE, alpha: BEYOND_ALPHA });
      dashedRect(this.beyond, blueprintPlotRect(blueprint.expansion), { color: 0xffd27a, alpha: 0.9, width: 3 });
    }
  }

  private addGhostLabel(tile: RefTile): void {
    if (!tile.label) return;
    const text = new BitmapText({ text: tile.label, style: { fontFamily: FONT, fontSize: 11 } });
    text.anchor.set(0.5, 0.5);
    text.position.set(tile.rect.x + tile.rect.width / 2, tile.rect.y + tile.rect.height / 2);
    this.ghostLabels.addChild(text);
  }

  private drawObstacles(yard: Yard): void {
    const g = this.obstacles;
    g.clear();
    let any = false;
    for (const mushroom of yard.mushrooms) {
      const origin = blueprintToWorld(mushroom.x, mushroom.y);
      g.roundRect(origin.x, origin.y, MUSHROOM_SIZE, MUSHROOM_SIZE, 8);
      any = true;
    }
    if (any) {
      g.fill({ color: OBSTACLE_COLOURS.fill }).stroke({
        width: 2,
        color: OBSTACLE_COLOURS.edge,
      });
    }
  }

  private addTile(building: YardBuilding): void {
    const [width, height] = building.footprint;
    const decoration = isDecoration(building.type);
    const category = tileCategory(building.type, decoration);
    const colours = tileColours(building.type, decoration);

    const root = new Container();
    const world = blueprintToWorld(building.x, building.y);
    root.position.set(world.x, world.y);

    const shape = new Graphics();
    shape
      .rect(1, 1, width - 2, height - 2)
      .fill({ color: colours.fill })
      .stroke({ width: 2, color: colours.edge, alignment: 1 });
    // A used trap is crossed out: it stands there but does nothing.
    if (building.used) {
      shape
        .moveTo(5, 5)
        .lineTo(width - 5, height - 5)
        .moveTo(width - 5, 5)
        .lineTo(5, height - 5)
        .stroke({ width: 2, color: colours.edge });
    }
    root.addChild(shape);

    // Walls and traps stay flat colour; everything wide enough asks the shared
    // cache for its pictures, which usually answers at once because the
    // isometric yard has already fetched them.
    const resolved = tileShowsIcon(category, width, height)
      ? // A Frostmaw yard's own Town Hall and Silo (`Yard.artKind`), as the 3D view draws them.
        resolveArt(building.type, building.level, ArtState.DEFAULT, this.yard?.artKind ?? this.yard?.kind)
      : null;
    const art = resolved ? partsOf(resolved) : [];

    const label = tileLabel(building.name, building.level, width);

    // A stack is drawn all at once or not at all: a base without its gun, then
    // the gun popping in a moment later, reads as the tile changing shape.
    const still = resolved?.still ?? null;
    const gathered = this.gather(art, still);
    const draws = !gathered.waiting && gathered.ready.length > 0;

    // The name is the icon's understudy: built only while there is no picture
    // on the tile, and thrown away the moment one turns up.
    let nameText: BitmapText | null = null;
    if (label.name && !draws) {
      nameText = new BitmapText({
        text: label.name,
        style: { fontFamily: FONT, fontSize: 11 },
      });
      nameText.anchor.set(0.5, 0.5);
      nameText.position.set(width / 2, height / 2);
      nameText.visible = this.labelsVisible;
      root.addChild(nameText);
    }

    // The level lives in a pill in the bottom-right corner, where it sits over
    // the edge of the picture rather than across its middle.
    let badge: Container | null = null;
    let pill: Graphics | null = null;
    let levelText: BitmapText | null = null;
    let levelBase = "";
    if (label.level && width >= MIN_LEVELLED_WIDTH) {
      // "Lv 3" needs room the narrow tiles have not got, so they carry the
      // bare number, exactly as they did when the level was centred.
      levelBase = width >= MIN_NAMED_WIDTH ? `Lv ${label.level}` : label.level;
      levelText = new BitmapText({
        text: levelBase,
        style: { fontFamily: FONT, fontSize: 9 },
      });
      levelText.anchor.set(1, 1);
      levelText.position.set(width - PILL_INSET - PILL_PAD_X, height - PILL_INSET - PILL_PAD_Y);
      pill = new Graphics();
      badge = new Container();
      badge.visible = this.labelsVisible;
      badge.addChild(pill, levelText);
      root.addChild(badge);
    }

    this.tiles.addChild(root);
    const tile: Tile = {
      building,
      root,
      nameText,
      badge,
      pill,
      levelText,
      art,
      still,
      icon: null,
      x: building.x,
      y: building.y,
      raised: -1,
    };
    this.byId.set(building.id, tile);
    this.order.push(tile);
    this.drawPill(tile);

    if (draws) this.attachIcon(tile, gathered.ready);
    else if (gathered.waiting) this.awaiting.push(tile);
  }

  /* ── Icons ──────────────────────────────────────────────────────────── */

  /** The texture for one layer, or null until it arrives. Starts the fetch. */
  private textureOf(part: ArtPart): Texture | null {
    if (part.kind === "image") return this.textures.get(part.image);
    return this.textures.strip(part.anim)?.[0] ?? null;
  }

  /** True once this layer is known not to be coming. */
  private isPartMissing(part: ArtPart): boolean {
    return part.kind === "image"
      ? this.textures.isMissing(part.image)
      : this.textures.isStripMissing(part.anim);
  }

  /** Where a layer's bitmap sits relative to the building's isometric origin. */
  private static offsetOf(part: ArtPart): { x: number; y: number } {
    return part.kind === "image" ? part.image : part.anim;
  }

  /**
   * The layers of a stack that have arrived, and whether any are still coming.
   *
   * Nine strips in the props table name a file the game server does not have,
   * so "settled" is arrived *or* known missing: a Railgun whose gun is on disk
   * and a building whose third layer is not both end up drawn, the second one
   * with the layers it has. A stack with a strip missing is drawn from the
   * building's whole still picture instead, where it has one (report 134).
   */
  private gather(art: readonly ArtPart[], still: ResolvedImage | null): {
    ready: { part: ArtPart; texture: Texture }[];
    waiting: boolean;
  } {
    const ready: { part: ArtPart; texture: Texture }[] = [];
    let waiting = false;
    for (const part of art) {
      const texture = this.textureOf(part);
      if (texture) ready.push({ part, texture });
      else if (!this.isPartMissing(part)) waiting = true;
    }
    if (still && art.some((part) => part.kind === "anim" && this.textures.isStripAbsent(part.anim))) {
      const texture = this.textures.get(still);
      if (texture) return { ready: [{ part: { kind: "image", image: still }, texture }], waiting: false };
      if (!this.textures.isMissing(still)) waiting = true;
    }
    return { ready, waiting };
  }

  /**
   * Draws a tile's picture — every layer of it — fitted inside its footprint.
   *
   * The layers keep their offsets relative to each other and are scaled
   * together, so the stack lands on the tile as the same drawing the isometric
   * view shows, only smaller. They go into one container directly above the
   * coloured rectangle and below the pill, so the category is still readable
   * around the edges and the level is never hidden behind a tower.
   */
  private attachIcon(tile: Tile, ready: readonly { part: ArtPart; texture: Texture }[]): void {
    const [width, height] = tile.building.footprint;
    const boxes = stackBoxes(
      width,
      height,
      ready.map(({ part, texture }) => {
        const offset = BlueprintLayer.offsetOf(part);
        return { x: offset.x, y: offset.y, width: texture.width, height: texture.height };
      }),
    );
    if (!boxes) return;

    const icon = new Container();
    ready.forEach(({ texture }, index) => {
      const box = boxes[index];
      if (!box) return;
      const sprite = new Sprite(texture);
      sprite.position.set(box.x, box.y);
      sprite.width = box.width;
      sprite.height = box.height;
      icon.addChild(sprite);
    });
    icon.visible = this.iconsVisible;
    // Index 1: above the tile's own rectangle, under the name and the pill.
    tile.root.addChildAt(icon, 1);
    tile.icon = icon;

    tile.nameText?.destroy();
    tile.nameText = null;
  }

  /**
   * Queues one pass over the tiles still waiting for a picture.
   *
   * A yard's art arrives in bursts — a dozen textures resolving in the same
   * tick is normal — so the sweep is deferred to the end of it and the list is
   * walked once rather than a dozen times.
   */
  private scheduleSweep(): void {
    if (this.sweeping || this.awaiting.length === 0) return;
    this.sweeping = true;
    queueMicrotask(() => {
      this.sweeping = false;
      this.sweepAwaiting();
    });
  }

  /** Gives a picture to every waiting tile whose whole stack has turned up. */
  private sweepAwaiting(): void {
    if (this.awaiting.length === 0) return;
    const still: Tile[] = [];
    for (const tile of this.awaiting) {
      if (tile.icon) continue;
      const gathered = this.gather(tile.art, tile.still);
      if (gathered.waiting) {
        still.push(tile);
        continue;
      }
      // Nothing more is coming: draw whatever arrived, or leave the tile with
      // its name and stop asking about it.
      if (gathered.ready.length > 0) this.attachIcon(tile, gathered.ready);
    }
    this.awaiting = still;
  }

  /* ── Labels ─────────────────────────────────────────────────────────── */

  /** Sizes the pill to whatever the level text now says. */
  private drawPill(tile: Tile): void {
    const pill = tile.pill;
    const text = tile.levelText;
    if (!pill || !text) return;
    const [tileWidth, tileHeight] = tile.building.footprint;
    const width = text.width + PILL_PAD_X * 2;
    const height = text.height + PILL_PAD_Y * 2;
    pill
      .clear()
      .roundRect(
        tileWidth - PILL_INSET - width,
        tileHeight - PILL_INSET - height,
        width,
        height,
        Math.min(4, height / 2),
      )
      .fill({ color: PILL_FILL, alpha: PILL_ALPHA });
  }

  private clearTiles(): void {
    for (const child of this.tiles.removeChildren()) child.destroy({ children: true });
    this.byId.clear();
    this.order = [];
    this.awaiting = [];
  }
}
