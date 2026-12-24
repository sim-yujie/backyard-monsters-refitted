import { COSTS } from "../../../game-data/buildingCosts.js";
import { footprintOf, isDecoration } from "../../../game-data/buildingFootprints.js";
import { COPY_ROOT_TOWERS, ROOT_TOWER_TYPE, rootTowerLevelFor, towerStats } from "../../../game-rules/combat/index.js";
import type { SaveData } from "../../../types/EntityData.js";
import type { JsonObject } from "../../../types/JsonObject.js";
import { entryOf, maxHealthOf, readChampions } from "../../yard/champion.js";
import { currentExpansion, yardSize } from "../../yardplanner/layoutGeometry.js";

/**
 * Brukkarg War's fifth yard: the player's own yard, scrambled as it is copied
 * (owner, 23 Dec 2026, beta 13). Pure: it reads the save and never changes it;
 * the copy lives in `bym.event_yard_copy` alone (`yardStore.ts`), so nothing
 * here can reach the player's own yard, a Root Tower least of all.
 */

/**
 * The copy yard's loot (beta 12, brukkarg-play's proposal, owner to approve):
 * never the player's own resources, which would mint them. The next step on
 * the four Brukkarg yards' ladder (4/4/3/2M, 6/6/5/4M, 8/8/7/6M, 12/12/10/8M,
 * `game-data/tribes/events/brukkarg.ts`); the old placeholder was 4/4/3/2M.
 */
export const COPY_YARD_LOOT = { r1: 15_000_000, r2: 15_000_000, r3: 12_000_000, r4: 10_000_000 } as const;

/**
 * What stands where another building stood (owner): Tesla and Laser, Aerial
 * Defense and Railgun, Cannon and Sniper trade places; the harvesters turn
 * one round, goo → putty → pebble → twig → goo. All 70 x 70, so every swap fits.
 */
export const SCRAMBLED: Readonly<Record<number, number>> = {
  25: 23,
  23: 25,
  115: 118,
  118: 115,
  20: 21,
  21: 20,
  4: 3,
  3: 2,
  2: 1,
  1: 4,
};

/** The defensive towers, each a level up in the copy where it has one to go to. */
export const LEVELLED: ReadonlySet<number> = new Set([20, 21, 22, 23, 25, 115, 118, 129, 132, 136, 137, 151]);
/** Those that shoot: what the Root Towers are put among. */
const SHOOTERS: ReadonlySet<number> = new Set([...LEVELLED].filter((type) => type !== 22));

const TOWN_HALL = 14;
const WALL = 17;
const STONE_WALL = 18;
/** What the events themselves stand on a yard: the Trojan Horse and the Christmas present. Not the player's, so in no copy. */
const EVENT_GUESTS: ReadonlySet<number> = new Set([27, 171]);
const TRAPS: ReadonlySet<number> = new Set([24, 117]);

/**
 * What a building of the copy leaves behind: its countdowns and their lengths
 * (build, upgrade, Fortify), its health and repair, and what a harvester holds
 * (the copy's loot is {@link COPY_YARD_LOOT} alone, never the player's stores).
 */
const LEFT_BEHIND = ["cB", "cU", "cF", "cL", "cP", "hp", "rE", "rCP", "st"] as const;

interface Building extends JsonObject {
  t: number;
  X: number;
  Y: number;
}

const topLevel = (type: number): number => COSTS[type]?.costs.length ?? 1;

/** How many levels up a copy's buildings go. */
interface LevelsUp {
  readonly towers: number;
  readonly townHall: number;
}

/** One building of the copy: whole, idle and scrambled; the Town Hall and the towers `up` levels, to their last. */
const scrambled = (stored: JsonObject, up: LevelsUp): JsonObject => {
  const out = { ...stored };
  for (const field of LEFT_BEHIND) delete out[field];
  const was = Number(stored.t);
  const type = SCRAMBLED[was] ?? was;
  out.t = type;
  // A stored building without `l` is level 1; one still being built has none
  // either (or 0), so its step up is the build itself.
  const building = Number(stored.cB) > 0;
  const level = Math.max(0, Math.trunc(Number(stored.l ?? (building ? 0 : 1))) || 0);
  if (LEVELLED.has(type) || type === TOWN_HALL) {
    // Never down: a level past the table (an old yard's) stays as it is.
    out.l = Math.max(1, level, Math.min(topLevel(type), level + (type === TOWN_HALL ? up.townHall : up.towers)));
  } else if (stored.l !== undefined || building) out.l = Math.max(1, level);
  return out;
};

/** A summed table over the plot's 10-unit cells, for "is this square free" in one step. */
class Ground {
  private readonly cells: Int32Array;
  private readonly sums: Int32Array;

  constructor(
    private readonly cols: number,
    private readonly rows: number
  ) {
    this.cells = new Int32Array(cols * rows);
    this.sums = new Int32Array((cols + 1) * (rows + 1));
  }

  take(x0: number, y0: number, x1: number, y1: number): void {
    for (let y = Math.max(0, y0); y < Math.min(this.rows, y1); y += 1) {
      for (let x = Math.max(0, x0); x < Math.min(this.cols, x1); x += 1) this.cells[y * this.cols + x] = 1;
    }
  }

  sum(): this {
    const wide = this.cols + 1;
    for (let y = 0; y < this.rows; y += 1) {
      for (let x = 0; x < this.cols; x += 1) {
        this.sums[(y + 1) * wide + x + 1] =
          this.cells[y * this.cols + x]! + this.sums[y * wide + x + 1]! + this.sums[(y + 1) * wide + x]! - this.sums[y * wide + x]!;
      }
    }
    return this;
  }

  taken(x: number, y: number, side: number): number {
    const wide = this.cols + 1;
    return (
      this.sums[(y + side) * wide + x + side]! - this.sums[y * wide + x + side]! - this.sums[(y + side) * wide + x]! + this.sums[y * wide + x]!
    );
  }
}

const CELL = 10;
const SIDE = footprintOf(ROOT_TOWER_TYPE).w;

const isBuilding = (value: unknown): value is Building =>
  Boolean(value) && typeof value === "object" && Number.isFinite(Number((value as Building).t));

/**
 * The spot for one Root Tower on ground `blocks` leaves free, or null: the
 * one with the most shooting towers in its reach that no Root Tower covers
 * yet, then the nearest to the middle of the towers (or of the Town Hall), then
 * the first by row and column. The same yard always gives the same spot.
 * `apart`: how far it keeps from the Root Towers already standing.
 */
const rootSpot = (
  yard: Readonly<Record<string, unknown>>,
  expansion: number,
  reach: number,
  covered: ReadonlySet<Building>,
  blocks: (type: number) => boolean,
  apart: number
): { X: number; Y: number } | null => {
  const [width, height] = yardSize(expansion);
  const cols = Math.floor(width / CELL);
  const rows = Math.floor(height / CELL);
  const left = -width / 2;
  const top = -height / 2;
  const all = Object.values(yard).filter(isBuilding);
  const ground = new Ground(cols, rows);
  for (const one of all) {
    if (!blocks(Number(one.t))) continue;
    const { w, h } = footprintOf(Number(one.t));
    const x = Number(one.X) - left;
    const y = Number(one.Y) - top;
    const gap = Number(one.t) === ROOT_TOWER_TYPE ? apart : 0;
    ground.take(Math.floor((x - gap) / CELL), Math.floor((y - gap) / CELL), Math.ceil((x + w + gap) / CELL), Math.ceil((y + h + gap) / CELL));
  }
  ground.sum();

  const middleOf = (one: Building): { x: number; y: number } => {
    const { w, h } = footprintOf(Number(one.t));
    return { x: Number(one.X) + w / 2, y: Number(one.Y) + h / 2 };
  };
  const towers = all.filter((one) => SHOOTERS.has(Number(one.t)));
  const open = towers.filter((one) => !covered.has(one)).map(middleOf);
  const near = (towers.length > 0 ? towers : all.filter((one) => Number(one.t) === TOWN_HALL)).map(middleOf);
  const middle = {
    x: near.reduce((sum, at) => sum + at.x, 0) / (near.length || 1),
    y: near.reduce((sum, at) => sum + at.y, 0) / (near.length || 1),
  };

  const side = SIDE / CELL;
  let best: { X: number; Y: number; count: number; away: number } | null = null;
  for (let row = 0; row + side <= rows; row += 1) {
    for (let col = 0; col + side <= cols; col += 1) {
      if (ground.taken(col, row, side) > 0) continue;
      const X = left + col * CELL;
      const Y = top + row * CELL;
      const x = X + SIDE / 2;
      const y = Y + SIDE / 2;
      const count = open.filter((at) => (at.x - x) ** 2 + (at.y - y) ** 2 <= reach * reach).length;
      const away = (middle.x - x) ** 2 + (middle.y - y) ** 2;
      if (!best || count > best.count || (count === best.count && away < best.away)) best = { X, Y, count, away };
    }
  }
  return best && { X: best.X, Y: best.Y };
};

/** The ground left between two Root Towers: their own width. */
const APART = SIDE;

/**
 * Puts the Root Towers among the towers. On free ground first; in a yard with
 * none left, over decorations and traps, then over walls, which the copy then
 * goes without. A yard with no room even so gets fewer. Each keeps
 * {@link APART} from the others while the ground allows it: walls never fall
 * for the sake of the gap.
 */
const withRootTowers = (yard: Record<string, unknown>, expansion: number, count: number): Record<string, unknown> => {
  const out = { ...yard };
  const hall = Object.values(out).filter(isBuilding).find((one) => Number(one.t) === TOWN_HALL);
  const level = rootTowerLevelFor(Number(hall?.l) || 1);
  const reach = towerStats(ROOT_TOWER_TYPE, level)?.range ?? 0;
  const light = (type: number): boolean => isDecoration(type) || TRAPS.has(type);
  const wall = (type: number): boolean => type === WALL || type === STONE_WALL;
  const free = (): boolean => true;
  const overLight = (type: number): boolean => !light(type);
  const overWalls = (type: number): boolean => !light(type) && !wall(type);
  const grounds: (readonly [blocks: (type: number) => boolean, apart: number])[] = [
    [free, APART],
    [overLight, APART],
    [free, 0],
    [overLight, 0],
    [overWalls, APART],
    [overWalls, 0],
  ];
  let id = Object.entries(out).reduce(
    (top, [key, one]) => Math.max(top, Number(key) || 0, Number((one as JsonObject | null)?.id) || 0),
    0
  );
  const covered = new Set<Building>();
  for (let placed = 0; placed < count; placed += 1) {
    // Every tower has its Root Tower: the next ones start a second round, not a heap in the middle.
    if (Object.values(out).filter(isBuilding).every((one) => !SHOOTERS.has(Number(one.t)) || covered.has(one))) covered.clear();
    let spot: { X: number; Y: number } | null = null;
    for (const [blocks, apart] of grounds) {
      spot = rootSpot(out, expansion, reach, covered, blocks, apart);
      if (spot) break;
    }
    if (!spot) break;
    const { X, Y } = spot;
    for (const [key, one] of Object.entries(out)) {
      if (!isBuilding(one)) continue;
      const { w, h } = footprintOf(Number(one.t));
      const [x, y] = [Number(one.X), Number(one.Y)];
      if (x < X + SIDE && X < x + w && y < Y + SIDE && Y < y + h) delete out[key];
      else if (SHOOTERS.has(Number(one.t)) && (x + w / 2 - X - SIDE / 2) ** 2 + (y + h / 2 - Y - SIDE / 2) ** 2 <= reach * reach) {
        covered.add(one);
      }
    }
    id += 1;
    out[String(id)] = { X, Y, t: ROOT_TOWER_TYPE, l: level, id };
  }
  return out;
};

/**
 * The champions of a copy, each at full health: a copy is whole, and one hurt
 * or beaten in the last wave (or sent out to be) would otherwise stay so in
 * the copy for good (24 Dec 2026).
 */
const whole = (stored: unknown): JsonObject[] =>
  readChampions(structuredClone(stored)).map((one) => {
    const entry = entryOf(one);
    return (entry ? { ...one, hp: maxHealthOf(one, entry) } : one) as JsonObject;
  });

/**
 * The player's own yard copied as the event's last yard, made once per run
 * (Flash `copybase`): its buildings at full health with nothing under way,
 * its bunkers' monsters, its academy and its champions, at its level, then
 * scrambled ({@link SCRAMBLED}), its Town Hall and towers a level up, and Root
 * Towers among them ({@link COPY_ROOT_TOWERS}). Its loot is {@link COPY_YARD_LOOT}, not the
 * player's own. Its Teslas and Lasers fight as Brukkarg's by the yard's id
 * (`brukkargPowersOf`).
 */
export const copyOfOwnYard = (template: SaveData, save: Record<string, unknown> | null | undefined): JsonObject =>
  scrambledCopy(template, save, { towers: 1, townHall: 1 }, COPY_YARD_LOOT);

/** The yard in `save` copied over `template` as Brukkarg War's copies are, `up` levels stronger, holding `loot`. */
export const scrambledCopy = (
  template: SaveData,
  save: Record<string, unknown> | null | undefined,
  up: LevelsUp,
  loot: Readonly<Record<"r1" | "r2" | "r3" | "r4", number>>
): JsonObject => {
  const buildings: Record<string, unknown> = {};
  for (const [id, one] of Object.entries(structuredClone((save?.buildingdata ?? {}) as JsonObject))) {
    if (isBuilding(one) && EVENT_GUESTS.has(Number(one.t))) continue;
    buildings[id] = isBuilding(one) ? scrambled(one, up) : one;
  }
  return {
    ...(structuredClone(template) as JsonObject),
    level: Number(save?.level) || 1,
    buildingdata: withRootTowers(buildings, currentExpansion(save?.storedata as JsonObject | undefined), COPY_ROOT_TOWERS[String(template.baseid)] ?? 0) as JsonObject,
    academy: structuredClone((save?.academy ?? {}) as JsonObject),
    champion: whole(save?.champion) as unknown as JsonObject,
    resources: { ...loot, r1max: loot.r1, r2max: loot.r2, r3max: loot.r3, r4max: loot.r4 },
  } as JsonObject;
};
