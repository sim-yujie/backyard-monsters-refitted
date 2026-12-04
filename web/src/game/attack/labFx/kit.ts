import type { Battle, BattleVisualEvent, CreepSnapshot } from "@/game/combat/rules";
import type { Point } from "@/game/yard/YardGrid";
import { artUrl } from "../../../artUrl";
import type { AbilityAtlas, AbilityBitSpec } from "../abilityBits";

/**
 * The shared kit every Lab ability's painted effect is built from (owner,
 * 30 Nov 2026: all 23 Lab abilities get painted-kit effects; style take B
 * "Vicious Kinetic", tuned, 1 Dec; the rules for painting and moving them in
 * `docs/labfx-style-b.md`).
 *
 * Each ability is one file in `abilities/<id>.ts` (the id is its monster's,
 * C4 for Fink) with its own sheet per take,
 * `server/public/assets/fx/labfx/<take>/<id>[.<look>].webp`, made with
 * {@link defineLabFx} and listed once in `abilities/index.ts`. The player in
 * `labFx.ts` loads an ability's sheet only once its monster, ranked, is in
 * the fight, hands it every battle event, and keeps one piece budget and one
 * hit-flash cap for all of them. Drawing only: nothing here reaches the
 * battle.
 */

/* ── Takes ───────────────────────────────────────────────────────────────── */

/**
 * The takes `?labfx=` picks. `b` is the owner's pick, every ability's home
 * and every player's look from beta 10 (`LAB_FX_DEFAULT`, `?labfx=off` for
 * today's look); `a` and `c` are the pilot's other two (Fink and Bandito
 * only), frozen in `abilities/pilotTakes.ts`.
 */
export type LabFxTakeId = "a" | "b" | "c";
export const LAB_FX_TAKES: readonly LabFxTakeId[] = ["a", "b", "c"];

/* ── Sheets ──────────────────────────────────────────────────────────────── */

/** An ability's painted sheet for one take: cells of 192 px, `columns` across. */
export interface LabFxSheet {
  readonly cells: readonly string[];
  readonly columns: number;
  /**
   * How far each cell's painting reaches from the cell's middle, as a share
   * of half the cell (the farthest painted pixel, the larger of the two
   * looks), as `tools/labfx/build_sheet.py` prints it. A turning piece
   * reaches this far whichever way it faces.
   */
  readonly reach: Readonly<Record<string, number>>;
  /** One painting serves both looks (all light pieces): `<id>.webp`; else `<id>.modern.webp` and `<id>.classic.webp`. */
  readonly oneLook?: boolean;
  /** A sheet elsewhere in the folder (the pilot's combined sheets for takes A and C), by look. */
  readonly file?: (classic: boolean) => string;
}

/** The sheet's file in `server/public/assets/fx/labfx/`: `<take>/<id>[.<look>].webp`. */
export const labFxSheetFile = (take: LabFxTakeId, id: string, sheet: LabFxSheet, classic: boolean): string =>
  sheet.file ? sheet.file(classic) : `${take}/${id}${sheet.oneLook ? "" : classic ? ".classic" : ".modern"}.webp`;

export const labFxAtlas = (take: LabFxTakeId, id: string, sheet: LabFxSheet): AbilityAtlas => ({
  url: (classic) => artUrl(`/assets/fx/labfx/${labFxSheetFile(take, id, sheet, classic)}`),
  cells: sheet.cells,
  columns: sheet.columns,
});

/** A cell's farthest painted pixel from its middle, as a share of half the cell (1.41 at a corner when unmeasured). */
export const reachOf = (sheet: LabFxSheet, cell: string): number => sheet.reach[cell] ?? Math.SQRT2;

/* ── Colours ─────────────────────────────────────────────────────────────── */

/** A colour ramp's name in a palette. `solid` is a painting drawn as it is. */
export type LabFxTint = "main" | "core" | "accent" | "ink" | "solid";

/** Colour ramps over a piece's life, one per look. */
export interface LabFxPalette {
  readonly main: readonly number[];
  readonly core: readonly number[];
  readonly accent: readonly number[];
  /** The dark under-paint a light painting is laid on, so it reads on bright ground (`main` when absent). */
  readonly ink?: readonly number[];
  /** The soft tint a struck monster or building flashes (Modern only). */
  readonly hit: number;
}

/** What every piece says about how it is painted and laid on. */
export interface LabFxPaint {
  readonly cell: string;
  /** Only in this look (both when absent). */
  readonly look?: "modern" | "classic";
  /** "normal": a light painting laid on as a tinted solid, not added light (it never blows out to white). */
  readonly blend?: "normal";
  /** Its strength, times the rank's (1 when absent). */
  readonly alpha?: number;
  /** Painted in light (white on black): tinted. Otherwise a solid painting, drawn as is. */
  readonly light: boolean;
  readonly tint: LabFxTint;
  /** The Lab rank it first shows at; 1 for always. */
  readonly from: 1 | 2 | 3;
  /** Kept on low effects. */
  readonly low: boolean;
}

/** The colours a piece runs through over its life. */
export const coloursOf = (piece: { light: boolean; tint: LabFxTint }, palette: LabFxPalette): readonly number[] => {
  if (!piece.light || piece.tint === "solid") return [0xffffff];
  if (piece.tint === "ink") return palette.ink ?? palette.main;
  return palette[piece.tint];
};

/** The piece shows in this look: one marked for a look shows in that look only. */
export const inLook = (piece: { look?: "modern" | "classic" }, classic: boolean): boolean =>
  piece.look === undefined || piece.look === (classic ? "classic" : "modern");

/** A light painting is added light unless laid on as a tinted solid. */
export const addsLight = (piece: { light: boolean; blend?: "normal" }): boolean => piece.light && piece.blend !== "normal";

/** Added light is toned down in the Classic look (neon, pilot round 1). Take B lays nothing on as light in Classic. */
export const CLASSIC_LIGHT = 0.75;

/** Bigger and brighter with rank: Lab level 1, 2, 3. */
export const RANK_SIZE = [1, 1.08, 1.18] as const;
export const RANK_ALPHA = [0.85, 0.95, 1] as const;
export const rankIndex = (rank: number): 0 | 1 | 2 => (rank >= 3 ? 2 : rank === 2 ? 1 : 0);

/* ── Units ───────────────────────────────────────────────────────────────── */

/** Battle ticks a second. */
export const TPS = 80;
/** Ms at 1x to battle ticks, at least one. */
export const ticks = (ms: number): number => Math.max(1, Math.round((ms * TPS) / 1000));
export const radians = (degrees: number): number => (degrees * Math.PI) / 180;
/** The yard's ground is drawn squashed 2:1: a circle on it is an ellipse half as tall. */
export const GROUND_SQUASH = 0.5;

/** A steady 0..1 from a seed and a key, so a replay throws the same pieces. */
export const noise = (seed: number, key: number): number => {
  const value = Math.sin(seed * 12.9898 + key * 78.233) * 43758.5453;
  return value - Math.floor(value);
};

/** `to`, but no further from `from` than `reach`. */
export const withinReach = (from: Point, to: Point, reach: number): Point => {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const far = Math.hypot(dx, dy);
  if (far <= reach || far === 0) return to;
  return { x: from.x + (dx / far) * reach, y: from.y + (dy / far) * reach };
};

/* ── The hit flash and its caps ──────────────────────────────────────────── */

/** One unit flashes at most three times a second (WCAG 2.3.1's three flashes). */
export const FLASH_UNIT_GAP_MS = 334;
/** Across the whole screen, at most this many flashes start ... */
export const FLASH_WINDOW_MAX = 4;
/** ... in any window this long, so a clump of forty never lights up as one. */
export const FLASH_WINDOW_MS = 250;
/** A flash's length, ticks (125 ms at 1x), and its soft peak over the body. */
export const LAB_FLASH_TICKS = 10;
export const LAB_FLASH_PEAK = 0.5;

/**
 * Which hit flashes may start, on the wall clock so 2x speed is held to the
 * same caps: each unit no sooner than {@link FLASH_UNIT_GAP_MS} after its
 * last, and no more than {@link FLASH_WINDOW_MAX} starts across the screen
 * in any {@link FLASH_WINDOW_MS}.
 */
export class FlashGate {
  private readonly last = new Map<string, number>();
  private readonly starts: number[] = [];

  constructor(private readonly now: () => number) {}

  allow(key: string): boolean {
    const now = this.now();
    const last = this.last.get(key);
    if (last !== undefined && now - last < FLASH_UNIT_GAP_MS) return false;
    while (this.starts.length > 0 && now - this.starts[0]! >= FLASH_WINDOW_MS) this.starts.shift();
    if (this.starts.length >= FLASH_WINDOW_MAX) return false;
    this.starts.push(now);
    this.last.set(key, now);
    if (this.last.size > 512) {
      for (const [one, at] of this.last) if (now - at >= FLASH_UNIT_GAP_MS) this.last.delete(one);
    }
    return true;
  }
}

/** The soft flash `age` ticks after it began, 0 to {@link LAB_FLASH_PEAK}. */
export const labFlash = (age: number): number =>
  age < 0 || age >= LAB_FLASH_TICKS ? 0 : LAB_FLASH_PEAK * (1 - age / LAB_FLASH_TICKS);

/* ── What the battle screen tells an ability ─────────────────────────────── */

/** A monster on the field, as an effect sees it. */
export interface LabFxCreep {
  readonly id: number;
  readonly monsterId: string;
  /** Its Lab rank, 0 to 3. */
  readonly rank: number;
  /** A bunker's defender. */
  readonly friendly: boolean;
  /** Ticks between its swings, as the screen expects them. */
  readonly swingGap: number;
  /** Its feet, world px. */
  readonly at: Point;
  /** The engine's last word on it (statuses: `poisonStacks`, `swarming`, `weakened`, `burning`...), or null before it lands. */
  readonly snapshot: CreepSnapshot | null;
}

/** A building near a point, as an effect sees it. */
export interface LabFxBuilding {
  readonly id: number;
  /** Its middle, world px. */
  readonly at: Point;
  readonly wall: boolean;
}

/** What the battle screen tells the effects. */
export interface LabFxHost {
  /** A creep's feet, world px, or null once it is gone. */
  creepAt(id: number): Point | null;
  /** A creep as an effect sees it, or null once it is gone. */
  creep(id: number): LabFxCreep | null;
  /** Every creep on screen (for lasting statuses, read each frame). */
  creeps(): Iterable<LabFxCreep>;
  /** A yard point (engine units) on screen, world px. */
  ground(ix: number, iy: number): Point;
  /** The standing buildings a splash can reach near `at`, nearest first, within `reach` (their middles, world px); never `skip`. */
  buildingsNear(at: Point, reach: number, skip: number): readonly LabFxBuilding[];
  /** A building by id (a `hit`'s `buildingId`, a weakened tower's): its middle, a wall or not, still standing; null for none. */
  building(id: number): (LabFxBuilding & { readonly standing: boolean }) | null;
  /** Flashes a building (the hit flash the yard already has). */
  flashBuilding(id: number, tick: number): void;
  /** The engine, read only (`weakenedTowers()` and the like); null before the fight. */
  battle(): Battle | null;
  /**
   * The camera's zoom now (1 at 100%, 2 at 200%), for a piece that must keep
   * a floor on its size on screen: `Math.max(size, floorPx / zoom)`. 1 when absent.
   */
  zoom?(): number;
}

/** A creep a splash hurt, by its own `hurt` event. */
export interface LabFxHurt {
  readonly creepId: number;
  readonly ix: number;
  readonly iy: number;
}

export type LabFxSplash = Extract<BattleVisualEvent, { kind: "splash" }>;

/** What a drawn move showed, for tests and the dev hook (`layer.labEffects.drawn`). */
export interface LabFxDrawn {
  /** The ability's id. */
  readonly move: string;
  readonly rank: number;
  readonly hits: number;
  /** Fink: strikes thrown; 0 for the others. */
  readonly strikes: number;
  /** Fink: strikes on a monster or building really found; the rest placed inside the reach. */
  readonly placed: number;
  /** Monsters it caught by their own hurts. */
  readonly creeps: number;
  readonly pieces: number;
  /** The battle tick it drew at, and where (world px): for framing films on the moment. */
  readonly tick?: number;
  readonly at?: Point;
}

/** What one ability's effect is handed for one fight. */
export interface LabFxContext {
  readonly take: LabFxTakeId;
  readonly classic: boolean;
  /** Fewer pieces: effects on low, or "Reduce effects". */
  readonly low: boolean;
  /** The soft hit flash: Modern with full effects only. */
  readonly flashes: boolean;
  readonly host: LabFxHost;
  readonly sheet: LabFxSheet;
  /** Throws an upright piece over the creeps (or on the ground, `ground: true`); false at the shared budget. */
  emit(tick: number, spec: AbilityBitSpec): boolean;
  /**
   * Throws a piece laid in the ground's plane: `at` (and what it follows) in
   * unsquashed ground px, drawn squashed 2:1, so a turning piece lies flat.
   */
  emitFlat(tick: number, spec: AbilityBitSpec): boolean;
  /** The creeps this splash hurt (the engine sends their hurts just before it), and the building its striker was on. */
  splashHurts(event: LabFxSplash): { readonly hurts: readonly LabFxHurt[]; readonly building: number };
  /** A soft flash on a creep, within the caps; nothing unless `flashes`. */
  flashCreep(id: number, tick: number, colour: number): void;
  flashBuilding(id: number, tick: number): void;
  record(entry: LabFxDrawn): void;
}

/** One ability's effect in one fight. */
export interface LabFxPlayer {
  /**
   * Every battle event, in order. True when it drew this event: for a
   * `splash` or a `blink` the screen then skips today's rings (the rings
   * #352 invented); for every other kind the screen draws as it did (the
   * numbers, the fireball, the stickers are not the effect's to drop).
   */
  event?(event: BattleVisualEvent): boolean;
  /** Each frame, after the events, for lasting statuses (read `host.creeps()`). */
  update?(tick: number): void;
  clear?(): void;
}

/** What every kit has: its sheet, and (for the shared style checks) its painted pieces. */
export interface LabFxKit {
  readonly sheet: LabFxSheet;
  readonly pieces?: readonly LabFxPaint[];
}

/** One Lab ability's painted effect: its kits per take and how it plays. */
export interface LabFxAbility<Kit extends LabFxKit> {
  /** The Lab ability's id, which is its monster's: `C4`. */
  readonly id: string;
  readonly monster: string;
  readonly name: string;
  /** Its kit for each take it has one in; none yet: today's look stays. */
  readonly kits: Partial<Record<LabFxTakeId, Kit>>;
  readonly play?: (kit: Kit, context: LabFxContext) => LabFxPlayer;
}

/** An ability as the player sees it, its kit's type hidden. */
export interface LabFxEntry {
  readonly id: string;
  readonly monster: string;
  readonly name: string;
  /** The take's kit (its sheet, its pieces), or null when it has no effect in that take. */
  kit(take: LabFxTakeId): LabFxKit | null;
  play(take: LabFxTakeId, context: LabFxContext): LabFxPlayer | null;
}

/** Wraps one ability for the table in `abilities/index.ts`. */
export const defineLabFx = <Kit extends LabFxKit>(ability: LabFxAbility<Kit>): LabFxEntry => ({
  id: ability.id,
  monster: ability.monster,
  name: ability.name,
  kit: (take) => (ability.play ? (ability.kits[take] ?? null) : null),
  play: (take, context) => {
    const kit = ability.kits[take];
    return kit && ability.play ? ability.play(kit, context) : null;
  },
});

/** An ability with no effect yet: today's look stays. */
export const notYet = (id: string, monster: string, name: string): LabFxEntry =>
  defineLabFx({ id, monster, name, kits: {} });
