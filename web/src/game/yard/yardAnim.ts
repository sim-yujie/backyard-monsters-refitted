/**
 * How fast each building type's animation layers run, and where they start.
 *
 * ## The clock
 *
 * The Flash client's stage runs at 40 frames a second (the old Flash build settings,
 * `"default-frame-rate": 40`). Every animated building listens for
 * `ENTER_FRAME` and does its work in `TickFast`
 * (`client/scripts/BFOUNDATION.as:1146-1148`), so one tick is 1/40 s. `TickFast`
 * on the base class is empty (`:1486-1487`); what actually advances a frame is
 * each subclass's override, and they do not agree on a rate. So there is no
 * single number: there is a rate per class, and this is that table.
 *
 * All the rates below are the ones that apply in a yard being *looked at* —
 * `GLOBAL.mode` is BUILD, VIEW or help and `CREEPS._creepCount` is 0, which is
 * exactly this client's read-only yard. The other branch of each `if` is the
 * slower during-a-raid rate, which does not arise here.
 *
 * ## The rates
 *
 * | ticks | at 40 fps | who |
 * | ----- | --------- | --- |
 * | 1     | 40 fps    | Outpost Defender (`OutpostDefender.as:34-40`) |
 * | 2     | 20 fps    | every decoration (`BDECORATION.as:35-41`), the hatchery (`BUILDING13.as:33-41`), the taunt totem (`BUILDING52.as:35-40`) |
 * | 3     | 13.3 fps  | the resource producers (`BUILDING1.as:28-38`), the Monster Locker (`BUILDING8.as:30-41`), the Monster Academy (`BUILDING26.as:35-44`), the Monster Lab (`MONSTERLAB.as:208-217`) |
 *
 * ## Only while working (#255)
 *
 * Five of the looping classes do not loop for ever: each `TickFast` also asks
 * whether the building has anything to do, and holds its strip when it has
 * not. A harvester runs while `_producing`, which `StartProduction` clears the
 * moment its buffer is full (`BUILDING1.as:30`, `BRESOURCE.as:372-380`); the
 * Monster Locker while a monster is unlocking (`BUILDING8.as:32`); the
 * hatchery while it has a monster in production at stage 1, dropping back to
 * cell 0 when it stops (`BUILDING13.as:34-47`); the Academy while it is
 * training (`BUILDING26.as:37`) and the Lab while it is researching
 * (`MONSTERLAB.as:210`). That is `work` below; whether a given building is
 * working, and until when, is `buildingWork.ts`'s business.
 *
 * ## The ones that do not run
 *
 * Every tower is in the table with no rate, and that is not an omission. A
 * tower's strip is not a loop, it is a turret facing: `_animTick` is set from
 * the angle to the target and `AnimFrame` only blits that cell without
 * advancing (`BUILDING21.as:27-32`, `BTOWER.as:450-480`, dividing the bearing
 * by 11.25 or 12 degrees a cell). With nothing attacking, a tower holds one
 * cell for ever — which is the whole reason a sniper tower in this client was
 * showing a base with no gun on it, rather than a gun that would not move.
 *
 * Several others are event-driven in the same way and idle on a fixed cell: the
 * silo's cell is its fill level (`BUILDING6.as:49-58`), the juicer's runs only
 * while it is blending (`BUILDING9.as:75-92`), the Monster Baiter's only while
 * it is baiting (`BUILDING19.as:42-62`). The siege buildings' runs only while a
 * weapon is unlocking (`SiegeBuilding.as:104-109`), a `work` of their own.
 *
 * A type this table does not name has no animation layers at all, and asking
 * about it costs a map lookup that misses.
 */

/** The Flash stage's frame rate, which is the yard's tick. */
export const YARD_TICK_HZ = 40;

export interface AnimPolicy {
  /**
   * Ticks between frames, or null when the layer holds one cell.
   *
   * A rate of 3 means one frame every third tick: 40 / 3 = 13.3 frames a
   * second.
   */
  readonly ticksPerFrame: number | null;
  /**
   * Whether each building starts on its own cell rather than cell 0.
   *
   * `_animRandomStart` defaults to true (`BFOUNDATION.as:158`) and picks
   * `int(Math.random() * (frames - 2))` (`:1135-1137`), which is what stops a
   * row of identical towers from pointing the same way. A handful of classes
   * turn it off, and `BFOUNDATION.as:1141-1143` forces cell 0 for four types
   * regardless.
   */
  readonly randomStart: boolean;
  /**
   * Whether the strip holds still while a countdown is running on the building.
   *
   * The producers, the silo, the hatchery, the Academy and the Monster Lab
   * all guard their `AnimFrame` with `_countdownBuild.Get() + ... == 0`
   * (`BUILDING1.as:30`, `BUILDING6.as:51`, `BUILDING13.as:34`,
   * `BUILDING26.as:37`, `MONSTERLAB.as:210`), so a building mid-build or
   * mid-upgrade shows its animation layer but does not run it. Decorations and
   * the taunt totem have no such guard and keep going.
   */
  readonly pauseWhileBusy: boolean;
  /**
   * The job the strip runs for, or null when it runs regardless (#255).
   *
   * A building with a `work` loops only while `buildingWork.ts` says it is
   * doing that job, and otherwise holds its cell — or, for the hatchery,
   * cell 0 (`restOnIdle`).
   */
  readonly work: WorkKind | null;
  /** Whether the strip drops back to cell 0 when the work stops (`BUILDING13.as:44-47`). */
  readonly restOnIdle: boolean;
}

/** What a working building's strip runs for; see `buildingWork.ts`. */
export const WorkKind = {
  /** A harvester filling its buffer. */
  HARVEST: "harvest",
  /** The Monster Locker unlocking a monster. */
  UNLOCK: "unlock",
  /** The hatchery growing a monster. */
  HATCH: "hatch",
  /** The Monster Academy training a monster. */
  TRAIN: "train",
  /** The Monster Lab researching a power-up. */
  RESEARCH: "research",
  /** A Hatchery Control Centre while any hatchery in its yard is growing a monster. */
  CONTROL: "control",
  /** A Siege Works researching a weapon, a Siege Factory building one (`unlockingWeapons`). */
  SIEGE: "siege",
} as const;
export type WorkKind = (typeof WorkKind)[keyof typeof WorkKind];

const STATIC: AnimPolicy = {
  ticksPerFrame: null,
  randomStart: true,
  pauseWhileBusy: false,
  work: null,
  restOnIdle: false,
};
const STATIC_FIXED: AnimPolicy = { ...STATIC, randomStart: false };

const every = (ticksPerFrame: number, randomStart = true): AnimPolicy => ({
  ...STATIC,
  ticksPerFrame,
  randomStart,
});

/** The same rate, but held while the building is mid-build or mid-upgrade. */
const whenIdle = (policy: AnimPolicy): AnimPolicy => ({ ...policy, pauseWhileBusy: true });

/** The same rate, but only while the building is doing `work`. */
const whileWorking = (work: WorkKind, policy: AnimPolicy): AnimPolicy => ({ ...policy, work });

/** Types 28 to 50 plus 53, 54, 71 and 105 are all plain `BDECORATION`. */
const DECORATIONS = [...Array.from({ length: 23 }, (_, i) => 28 + i), 53, 71, 105];

const POLICIES = new Map<number, AnimPolicy>([
  // Resource producers, all `BRESOURCE` subclasses with the same `TickFast`,
  // running only while `_producing`. Type 4 turns off the random start
  // (`BUILDING4.as:28`).
  [1, whileWorking(WorkKind.HARVEST, whenIdle(every(3)))],
  [2, whileWorking(WorkKind.HARVEST, whenIdle(every(3)))],
  [3, whileWorking(WorkKind.HARVEST, whenIdle(every(3)))],
  [4, whileWorking(WorkKind.HARVEST, whenIdle(every(3, false)))],
  // Monster Locker: only while `CREATURELOCKER._unlocking` (`BUILDING8.as:32`).
  [8, whileWorking(WorkKind.UNLOCK, whenIdle(every(3)))],
  // Storage silo: the cell is how full it is, not a frame (`BUILDING6.as:51-56`),
  // and it is not even re-read while the build countdown runs (`:51`).
  [6, whenIdle(STATIC)],
  // Juicer: runs only while blending, and starts on cell 0
  // (`BUILDING9.as:206`, and `BFOUNDATION.as:1141` names type 9 explicitly).
  [9, STATIC_FIXED],
  // General Store: Flash's and the main yard's 3D stand still (no strip). The Inferno's 3D store (look E,
  // `INFERNO_BUILDING_3D_ART`) has a 32-cell loop of its lava's glow, 10 a second, all the time, each store from a
  // cell of its own.
  [12, every(4)],
  // Hatchery: only with a monster in production, back to cell 0 when not
  // (`BUILDING13.as:34-47`).
  [13, { ...whileWorking(WorkKind.HATCH, whenIdle(every(2, false))), restOnIdle: true }],
  // Hatchery Control Center: Flash's stands still and so does the main yard's 3D. The Inferno's Incubator Control
  // Centre (3D look C) loops at the producers' rate, idle and working alike, its working loop while any of the
  // yard's Incubators is hatching (`loopAnimLayers`).
  [16, whileWorking(WorkKind.CONTROL, whenIdle(every(3, false)))],
  // Monster Baiter: `BFOUNDATION.as:1141` names type 19.
  [19, STATIC_FIXED],
  // Under Hall (Town Hall in the main yard): only the Inferno's own levels 4 to 6 have a strip (its lava, sparks and
  // smoke, `INFERNO_PAINTED_BUILDING_ART`), a 48-cell loop at 20 a second from cell 0; nothing else of type 14 has one.
  [14, every(2, false)],
  // Towers. The cell is a facing, set only when something is being shot at.
  [21, STATIC],
  // Monster Bunker: its strip is its shutters, down (cell 0) at rest; its `TickFast` brings them down
  // straight away when nothing calls them up (`BUILDING22.as:446-452`), so a random cell never shows.
  [22, STATIC_FIXED],
  [23, STATIC],
  [25, STATIC_FIXED],
  [115, STATIC],
  [118, STATIC],
  [129, STATIC_FIXED],
  [130, STATIC],
  [132, STATIC],
  [136, STATIC_FIXED],
  [137, STATIC_FIXED],
  [151, STATIC_FIXED], // GOLD_SPURTZ_TYPE: the plain one's turret strips, recoloured
  // Monster Academy: only while `_upgrading`, a training (`BUILDING26.as:37`).
  [26, whileWorking(WorkKind.TRAIN, whenIdle(every(3)))],
  // Enemy bank: only spews when raided (`BUILDING27.as:60-80`).
  [27, STATIC],
  [52, every(2)],
  // `BFOUNDATION.as:1141` names type 54.
  [54, every(2, false)],
  // Monster Lab: only while `_upgrading`, a research (`MONSTERLAB.as:210`). The Inferno's 3D Lab (look E,
  // `INFERNO_BUILDING_3D_ART`) runs its 24-cell loop the same way, but from cell 0 and back to it when idle (`home`).
  [116, whileWorking(WorkKind.RESEARCH, whenIdle(every(3)))],
  // Siege Factory and Siege Works: only while a weapon is unlocking (`SiegeBuilding.TickFast` while
  // `upgradingWeapon`), from cell 0, and back to cell 0 when it ends (`SiegeLab.as:111`, `SiegeFactory.as:142`).
  // Flash steps a cell every tick (40 a second); this runs at 20 a second, the nearest to the 25 the owner approved
  // the 3D loops at (Review Desk card b8-siege-3d-r4). The Classic look's Flash strips run the same way.
  [133, { ...whileWorking(WorkKind.SIEGE, every(2, false)), restOnIdle: true }],
  [134, { ...whileWorking(WorkKind.SIEGE, every(2, false)), restOnIdle: true }],
  [140, every(1, false)],
  // Observatory (this project's own, alliances): stands still (owner 10 Nov: "Just make it still").
  [150, STATIC_FIXED],
  // The Frostmaw towers (`frostmaw.ts`): the Spire's, Beacon's and Hush's crystals glow all the time, a 32-cell
  // loop at 3 ticks a cell (2.4 s round, `art3d/frost-towers/game/README.md`); the Lance and the Mortar turn (their
  // cell a facing) and fire their film in a battle only (`towerFx.ts`).
  [160, every(3)],
  [161, every(3)],
  [162, STATIC],
  [163, STATIC],
  [164, every(3)],
  // Brukkarg's Strangler Vine sways (`rootTowerArt.ts`), and throws in a battle only (`RootsFx`).
  [170, every(4)],
  // This project's new moving decorations (24 Nov 2026), played as Flash's flags and Tiki Torch are: the Cambodian
  // Flag's cloth, the Fire Pit's flames and the Garden Windmill's wheel.
  [207, every(2)],
  [208, every(2)],
  [213, every(2)],
  ...DECORATIONS.map((type): [number, AnimPolicy] => [type, every(2)]),
]);

/** How a type's animation layers behave, or null when it has none. */
export const animPolicy = (type: number): AnimPolicy | null => POLICIES.get(type) ?? null;

/**
 * The cell a building starts on.
 *
 * The original draws from `Math.random()`, so two visits to the same yard do
 * not match. This uses the building's own id instead: the same spread across a
 * row of towers, but stable, which is what makes a screenshot comparable and a
 * test possible. The range matches the original's `frames - 2`
 * (`BFOUNDATION.as:1136`), which never picks the last two cells.
 */
export const startFrame = (policy: AnimPolicy, frames: number, id: number): number => {
  if (!policy.randomStart || frames < 3) return 0;
  // A 32-bit mix, so neighbouring ids do not land on neighbouring cells.
  const mixed = Math.imul(id ^ 0x9e3779b9, 0x85ebca6b) >>> 8;
  return mixed % (frames - 2);
};

/** A strip's cell geometry after it has been fitted to the file on disk. */
export interface StripCells {
  readonly width: number;
  readonly height: number;
  readonly frames: number;
  /** Cells in a row, for a strip of several rows. */
  readonly columns?: number;
}

/**
 * The cells to cut from a strip, fitted to the image that actually arrived.
 *
 * Nine of the eighty-four strips in the props table describe a file that is not
 * the file on the server, and they have to be handled rather than trusted. The
 * Loot Locker's fourth strip claims twenty-one cells of a twenty-cell file; the
 * Lightning Tower's damaged strip claims cells twice as tall as the image; the
 * Spurtz Cannon claims a cell a pixel taller than its file is; and one pumpkin
 * strip is a fifteen-by-three grid described as forty-five cells in a row.
 *
 * The Flash client never noticed because `BitmapData.copyPixels` silently
 * copies only the overlap, so an over-large rectangle draws what exists and an
 * out-of-range one draws nothing (`BFOUNDATION.as:1495-1496`). A GPU
 * sub-texture has no such grace: a frame past the edge of its source samples
 * whatever is next to it. So the same clamp is applied here, deliberately.
 *
 * The count is only ever reduced. Four strips have *more* cells on disk than
 * the table asks for, and there the table is right: the game plays the first
 * `frames` of them and the rest are leftovers.
 */
export const stripCells = (
  anim: {
    readonly width: number;
    readonly height: number;
    readonly frames: number;
    readonly columns?: number;
  },
  sourceWidth: number,
  sourceHeight: number,
): StripCells => {
  const width = Math.max(1, Math.min(anim.width, sourceWidth));
  const height = Math.max(1, Math.min(anim.height, sourceHeight));
  const fit = Math.max(1, Math.floor(sourceWidth / width));
  if (!anim.columns) return { width, height, frames: Math.max(1, Math.min(anim.frames, fit)) };
  // A strip of several rows (the 3D Laser's tilts): whole rows that fit.
  const columns = Math.min(anim.columns, fit);
  const rows = Math.max(1, Math.floor(sourceHeight / height));
  return { width, height, frames: Math.max(1, Math.min(anim.frames, columns * rows)), columns };
};
