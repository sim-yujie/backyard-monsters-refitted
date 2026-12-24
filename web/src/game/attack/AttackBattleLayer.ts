import type {
  TilingSprite} from "pixi.js";
import { creepSkin } from "./monsterSkins";
import { FrostAreaFx, auraEllipse } from "./frostAuraFx";
import { FrostBakeFx, type FrostBakeHost, KRAMPUS_ABILITY_SET, KRAMPUS_AURA_SET } from "./frostBake/frostBakeFx";
import { BreathJetFx } from "./breath/breathJet";
import { breath3dPick } from "./breath/breath3dPicker";
import { Breath3dFx, type Breath3dHost } from "./breath/breath3dKit";
import { TAKE_C } from "./breath/breath3dC";
import { breathFrame, holdsBreathPose } from "./breath/breathPose";
import { IceShardFx } from "./iceShard/iceShardFx";
import { KrampusSpikesFx } from "./krampusSpikes/spikesFx";
import { FomorBoltFx, boltSize, paintedFomorBolt } from "./fomorBolt/fomorBoltFx";
import {
  KORATH_ID,
  OWNED_KRAMPUS_ID,
  KRAMPUS_ICE_SHARDS_LEVEL,
  isKrampus,
  QUAKE_STRIKE_FRAME,
  championPower,
  krampusAuraRadius,
} from "@/game/combat/rules/champions";
import {
  ColorMatrixFilter,
  Container,
  Graphics,
  Rectangle,
  Sprite,
  Texture,
  type Renderer,
  type TextureSource,
} from "pixi.js";
import {
  BOMBS,
  SPLIT_COPY_SCALE,
  TICKS_PER_SECOND,
  VISUAL_MEMORY_TICKS,
  battleDefence,
  isSpurtzCannon,
  parseDefenderForces,
  towerShellFlies,
  trapStats,
  type Battle,
  type BattleVisualEvent,
  type BombStats,
  type CatapultAim,
  type CreepSnapshot,
  type FrostArea,
} from "@/game/combat/rules";
import { playEffect, preloadEffects } from "@/game/sound/sound";
import { damageStep } from "@/game/yard/YardBuildings";
import { depthKey, type Point, type Rect } from "@/game/yard/YardGrid";
import type { Yard, YardBuilding } from "@/game/yard/yardModel";
import { combatKind, type AttackSession } from "./AttackSession";
import { departuresOf, type AttackerDeath, type AttackerDepartures } from "./attackerDepartures";
import { loadSheet, raidSheetQueue, SheetDropped, type SheetLoader, type SheetQueue } from "./sheetQueue";
import {
  AttackSounds,
  attackSoundsFor,
  freshBurrowSound,
  settleBurrow,
  type BurrowSound,
  type PlaySound,
} from "./attackSounds";
import { BombFx, type BombArt } from "./bombFx";
import { JamFx } from "./jamFx";
import { bombCandidatesOf, bombHits, type BombCandidate } from "./bombTargets";
import { BAR_OFFSET, BAR_WIDTH, BuildingBars } from "./buildingBars";
import {
  BUILDING_NUMBER_LIFT,
  CreepFx,
  BREATH_JET_LOOK,
  FLYER_SHOT_LOOKS,
  HURT_TICKS,
  PROJECTILE_TICKS,
  drawsProjectile,
  flyerShotOf,
  flashShotStart,
  headPoint,
  throwShape,
  jumpTicks,
  lossOf,
  lungeOffset,
  facingMouthPoint,
  mouthPoint,
  projectileStyle,
  GOBBARD_FLIGHT_TICKS,
  gobbardArc,
  type FlyerShotCue,
  type FlyerShotKind,
  type NumberMods,
  type Side,
} from "./creepFx";
import { GOBBARD_BLOB_SHEET, GOBBARD_MOUTH, GOBBARD_SPRITE_ID as GOBBARD_ID } from "./gobbardSprites";
import { DRULL_ID, FOMOR_ID, UNTARGETABLE_TYPES } from "@/game/combat/rules/champions";
import { buildingClass, type BuildingClass } from "@/game/combat/rules/yard";
import { DAVE_ID } from "@/game/combat/rules/specialMoves";
import { BlastFx, type PunchyStrength } from "./blastFx";
import { RingFx } from "./ringFx";
import { AbilityBits } from "./abilityBits";
import { LabFx, labFxTake } from "./labFx/labFx";
import type { LabFxCreep, LabFxTakeId } from "./labFx/kit";
import {
  type Anchors,
  type BodyPulse,
  type HeldAt,
  CHEST_POUND_SET,
  PLANNED_ABILITIES,
  PlanPlayer,
  bodyPulseOf,
  casterAnchors,
  chestPoundAtlas,
  pulseScale,
} from "./chestPoundFx";
import {
  ABILITY_LOOKS,
  AbilityPainter,
  BubbleFx,
  StoneFx,
  TauntFx,
  TrailFx,
  abilityStateTint,
  type BubbleAt,
  type CreepPlace,
  type StoneAt,
  type TauntAt,
} from "./abilityFx";
import {
  BANDITO_PUNCHY,
  QUAKE_PUNCHY,
  SURFACE_BLAST_RADIUS,
  SURFACE_PUNCHY,
  splashLook,
} from "./punchyMoments";
import { dirtFor, surfaceHop } from "./burrowFx";
import { jumpLift } from "./jumpFx";
import { RaiseFx, riseDrop, saturationMatrix, zombieSaturation, type ZombieAt } from "./raiseFx";
import { classicLook } from "@/game/classicLook";
import { deviceTextureLimit, sheetResolution } from "@/game/quality";
import { GiantPokeyTextures } from "@/game/gift/giantPokey";
import { errorWords, pictureName, reportGraphicsProblem } from "@/game/graphicsLog";
import { copyCell, gpuTextureLimit, reportCutFailed } from "@/game/textureLimit";
import { MONSTER_SPRITES, type MonsterAnimation, type MonsterSheet } from "./monsterSpriteData";
import { ShotLedger, swingsFirst, type Released, type WoundLike } from "./shotLedger";
import { ImmunePops } from "./immunePop";
import { bombRing } from "./AttackInput";
import { CatapultWarning, RootsFx, SwampMist, type CatapultMark } from "./brukkargFx";
import { yardLookQuality } from "@/game/smooth/yardLook";
import { StatusIconRow, TowerStatusIcons, statusesOf } from "./statusIcons";
import { aimLift, BODY_HEIGHT, TowerFx, towersOf } from "./towerFx";
import { LootFx } from "./lootFx";
import { SiegeFx, type SiegeArt } from "./siegeFx";
import { TrapReveal } from "./trapReveal";
import { WALK_OFF_PAUSE_TICKS, WALK_OFF_TICKS, planWalkOff, walkOffAt, type WalkOff } from "./walkOff";
import {
  anchorOffset,
  attackRow,
  championFlightTop,
  flyerAltitude,
  frameRect,
  frameRow,
  hoverOffset,
  shadowOffset,
  sheetColumn,
  sheetStandInUrl,
  sheetUrl,
  spriteFor,
  type SwingTiming,
} from "./monsterSprites";
import {
  BIG_MAX_SHAKE,
  CHAMPION_STRIKE_FRAMES,
  FELLED_AFTER_TICKS,
  FELLED_TICKS,
  HIT_STOP_CHAMPION_MS,
  HIT_STOP_DESTROY_MS,
  SLOW_MO_EASE_SECONDS,
  SLOW_MO_SECONDS,
  STRUCK_HOLD_TICKS,
  WINDUP_PULL_PX,
  bigLungeOffset,
  expectedSwingGap,
  effectsQuality,
  felledAlpha,
  felledOffset,
  juiceLevel,
  nextSwingGap,
  reduceEffects,
  screenShakeOn,
  slowMoSeconds,
  squashScale,
  struckFlash,
  struckOffset,
  struckSquash,
  windUpFrame,
  type EffectsQuality,
  type JuiceLevel,
} from "./juice";
import { prefersReducedMotion } from "@/ui/reducedMotion";

/** Kept here too: the yard life layer and older callers import it from the battle layer. */
export { gpuTextureLimit };

/**
 * Everything that moves during a battle (`docs/design/attack-flow.md` §F5, §6
 * WP5): the creeps and the champion drawn from the original sprite sheets, a
 * health bar over each, the shared death splat, the towers' shots, and the
 * enemy buildings darkening and falling to ruin as their health goes.
 *
 * The layer never simulates anything. Once a frame it reads the engine's
 * {@link CreepSnapshot} list and its recent shots and deaths
 * (`engine.ts` `creeps()`, `recentEvents()`) and moves sprites to match; the
 * yard itself stays `YardRenderer`'s, which this asks for two things — the
 * depth-sorted building container to put creeps into, and a per-building
 * damage fraction to draw.
 *
 * ## Depth
 *
 * Buildings sort by `depthKey` of their footprint's centre, times eight
 * (`YardBuildings.resortByDepth`). Creep bodies go into the same container with
 * a key from their own ground point, so a creep behind a building draws behind
 * it and one in front draws over it. The key is nudged `CREEP_MIDDLE` px down
 * the screen first, as Flash's is. A creep at a building's top corner, where
 * the pathing grid puts a melee attacker coming from the north, is half a
 * footprint behind its centre and so draws behind it (#270).
 * A flyer's key adds its altitude, as Flash's depth does (`MonsterBase.as:726`),
 * so a body hovering over a wall block sorts in front of it; its shadow lies in
 * the yard's shadow layer under every building (`MAP.DEPTH_SHADOW`). Both only
 * apply to creeps the engine flags as flying (issues #58, #78).
 * Health bars, shots and splats live in the scene's own overlay above every
 * building — a bar is a readout, not a thing in the yard.
 *
 * ## Motion
 *
 * Classic creeps have one pose per heading, so they glide as Flash drew them,
 * with a two-pixel hop while walking so a marching line does not read as a
 * slide. Flyers hover with the sine bob from `CreepBase.as:262-264` (a flying
 * champion at its own fixed height, `ChampionBase.as:1317-1322`) and cast
 * the shadow sheet. Champions and the later creeps play their walk and attack
 * rows at eight ticks a frame (`SPRITES.as:235`). Every clock here is the
 * battle tick, so 2x speed doubles all of it and nothing runs on wall time.
 * Under `prefers-reduced-motion` there is no hop, no bob and no gibs; a death
 * is still a fading splat.
 *
 * ## Bullets land before they hurt
 *
 * The engine takes a tower's damage off on the tick it fires; Flash took it
 * off when the bullet arrived (#77). A {@link ShotLedger} holds each bullet's
 * wounds until `TowerFx` says it landed, and the health bar, the red number,
 * the hurt tint and — for a wound that killed — the splat all wait for it. A
 * creep the engine has already removed stays on screen where it was last
 * seen, as a ghost, until then. A ranged creep's shot at a building holds the
 * building's damage the same way until the fireball lands.
 *
 * ## Bombs rain down
 *
 * A resource bomb is one event to the engine, applied whole on the tick it is
 * fired. On screen it is a rain of particles over a few seconds, as Flash drew
 * it ({@link BombFx}, #87): the layer asks which buildings the bomb hit — the
 * engine's own reach test, through `bombTargets` — holds back what each lost,
 * and lets a share of it go with every particle that lands, so the bars, the
 * darkening, the smoke and the numbers follow the rain. So does the HUD's
 * damage readout ({@link shownDamage}, #148). When a bomb ends the attack the
 * battle clock stops, but the rain does not: it carries on falling on the
 * wall clock, and {@link settling} holds the end panel back until it is down.
 *
 * ## Textures
 *
 * Each sheet is fetched once through `Assets` and cells are cut as
 * sub-textures over the one upload, cached per `(sheet, column, row)`. A sheet
 * wider or taller than the GPU's texture limit — `korath_5/6` on a 4096 device
 * (`docs/art/monster-sprites.md` §3.7) — is never uploaded whole: its cells are
 * copied one at a time through a canvas into small textures of their own.
 */

/* ── Pure layout ────────────────────────────────────────────────────────── */

/**
 * World px a creep's depth key is nudged down the screen: Flash's `_middle`
 * for a creep (`CreepBase.as:62`), added to its y for the depth
 * (`MonsterBase.as:720-726`). It used to be 20 px *up*, standing in for half a
 * footprint while buildings were keyed by their top corner (#270).
 */
export const CREEP_MIDDLE = 5;

/**
 * Where a creep's `zIndex` sits inside a building's block of eight keys:
 * above the building (`+0`) and its animation layers (`+1`..`+3`).
 */
const CREEP_Z_OFFSET = 4;

/** Ticks a death splat takes to fade: 400 ms at 1x. */
export const SPLAT_TICKS = 32;

/**
 * The longest a raid's playback draws nothing while it catches up a gap (a
 * frozen tab, `AttackBattleLayer.raidCatchingUp`), in wall-clock ms; after it
 * the picture follows the catch-up as it goes.
 */
export const RAID_QUIET_MAX_MS = 3_000;

/**
 * The fastest the sound player's gaps follow the battle: 4x (replays, watched
 * raids) sounds as if at 2x, as there is no voice limiter (owner, 15 Dec 2026).
 */
export const MAX_SOUND_PACE = 2;

/** The still second at the head of a bomb's rain (`planBombRain`'s shortest delay), left out of Brukkarg's shots. */
const RAIN_LEAD_TICKS = TICKS_PER_SECOND;

/** The walking hop of a single-pose creep, in px, and its period in ticks. */
const HOP_HEIGHT = 2;
const HOP_PERIOD_TICKS = 12;

/**
 * Ticks a creep keeps its walk cycle after its last step, so a tick on which
 * the engine did not move it — arriving at a waypoint, a frame at 144 Hz that
 * saw no tick at all — does not drop it to its standing pose for one frame.
 */
export const STILL_LATCH_TICKS = 3;

/** The tint a creep's body shows for `HURT_TICKS` after it is hit. */
export const HURT_TINT = 0xff7070;
/** The hot gold-white a creep's body flashes when a heavy round strikes it, in added light. */
export const STRUCK_TINT = 0xffe2a8;

/** The sheet a ranked D.A.V.E.'s rockets are cut from (`SPRITES.as:83`). */
const ROCKET_SHEET: MonsterSheet = MONSTER_SPRITES["rocket"]!;

/** Health bar sizes: creeps and the champion. */
const BAR = { width: 18, height: 3, gap: 5 } as const;
const CHAMPION_BAR = { width: 40, height: 5, gap: 8 } as const;
/** A raid's giant (`RaidEvent.giant`, beta 13): a bar to go with its size. */
const GIANT_BAR = { width: 96, height: 9, gap: 10 } as const;

/** The share of a giant's cell that is empty above it (Pokey's Modern sheet: 37 of 84 px). */
const GIANT_HEADROOM = 0.42;

/** The health bar over a creep. */
const barOf = (creep: Pick<CreepSnapshot, "champion" | "giantSize"> | null | undefined) =>
  creep?.giantSize !== undefined ? GIANT_BAR : creep?.champion ? CHAMPION_BAR : BAR;

/** How big a creep is drawn, times its sheet: a raid's giant, a Slimeattikus's Lab "Split" copy, or as it is. */
const drawnSize = (creep: Pick<CreepSnapshot, "splitCopy" | "giantSize">): number =>
  creep.giantSize ?? (creep.splitCopy ? SPLIT_COPY_SCALE : 1);

/** How wide the dust of a trap's prop falling apart rolls, world px. */
const CRUMBLE_RADIUS = 110;

/** How hard, and for how many ticks, a giant's burst shakes the yard ("Screen shake" on). */
const GIANT_BURST_JOLT = { amp: 7, life: 36 } as const;

/** The GPU texture limit assumed until the renderer says otherwise. */
export const DEFAULT_MAX_TEXTURE_SIZE = 4096;


/** How a creep should be drawn this frame, with no Pixi in it. */
export interface CreepLayout {
  readonly sheet: MonsterSheet;
  readonly column: number;
  readonly row: number;
  readonly animation: MonsterAnimation;
  /** Texture cache key: `sheet:column:row`. */
  readonly key: string;
  /** World px of the cell's top-left. */
  readonly x: number;
  readonly y: number;
  readonly zIndex: number;
  /** World px of the ground point. */
  readonly groundX: number;
  readonly groundY: number;
  /** World px of the shadow cell's top-left, for a flyer; null otherwise. */
  readonly shadow: Point | null;
}

/** What the layer knows about a creep beyond its snapshot. */
export interface CreepPose {
  /** Screen-space heading, radians, y down; 0 faces right. */
  readonly heading: number;
  /** Whether the creep moved since the last frame. */
  readonly moving: boolean;
  /** Ticks since the creep appeared: the animation clock. */
  readonly age: number;
  /** Ticks since this creep's last hit landed; absent before its first. */
  readonly swingAge?: number;
  /** When its next blow is expected, for the juiced wind-up; absent draws it as before. */
  readonly swing?: SwingTiming;
  /**
   * Ticks since Korath began his quake: the stomp's clock, which Flash starts
   * at 0 with the quake (`Korath.as:183-185`), so the slam lands with the
   * quake. Absent when he is not quaking.
   */
  readonly quakeAge?: number;
  /**
   * An attack frame (0-based) to hold instead of playing the swing: Korath breathing fire at a flyer, arms down
   * (`breath/breathPose.ts`). Absent plays the attack cycle as before.
   */
  readonly attackFrame?: number;
}

export interface LayoutOptions {
  readonly reducedMotion: boolean;
  /** The Classic look: no walking hop, which Flash never had. */
  readonly classic?: boolean;
}

/**
 * Isometric yard units to world px, without the floor `toIso` applies.
 *
 * Buildings are placed at floored positions because the save round-trips
 * through `GRID.as`; a creep is drawn wherever the engine has it, so its
 * motion is smooth rather than stepping a pixel at a time.
 */
/** DEV only: `?sightRings=1` in the address draws the towers' sight rings. */
const sightRingsAsked = (): boolean => {
  try {
    return new URLSearchParams(window.location.search).get("sightRings") === "1";
  } catch {
    return false;
  }
};

export const groundWorld = (ix: number, iy: number, origin: Point): Point => ({
  x: ix - iy + origin.x,
  y: (ix + iy) / 2 + origin.y,
});

/**
 * The colour a champion's ability leaves on a creep's body (issue #222), in
 * place of Flash's glow filters: Korath's flame orange, Fomor's enrage the
 * pink of `Enrage`'s `GlowFilter(16724735)`, Krallen's loot aura the green of
 * `LootingMultiplier`'s `GlowFilter(5635873)`. White when none touches it.
 * Drawing only; nothing here reaches the battle.
 */
export const abilityTint = (creep: CreepSnapshot | null): number => {
  if (!creep) return 0xffffff;
  // Gorgo's stone, Acid Spit's green, a stun's daze (Monster Madness abilities).
  const state = abilityStateTint(creep);
  if (state !== null) return state;
  // Frozen solid by a Frostmaw Frost Spire: near white, so it reads apart from a chill.
  if (creep.iced) return 0xd8f4ff;
  if (creep.burning) return 0xffb070;
  if (creep.enraged || creep.puttied) return 0xff9cff;
  if (creep.lootBoosted) return 0xa8ff80;
  // Krampus's frost aura, a frostball or a frost Fang's bite (beta 10): an icy blue.
  if (creep.chilled || creep.frostbitten) return 0x9fd8ff;
  return 0xffffff;
};

/** Screen-space heading from one point to another, or null when they coincide. */
export const headingBetween = (from: Point, to: Point): number | null => {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  if (dx === 0 && dy === 0) return null;
  return Math.atan2(dy, dx);
};

/**
 * How far a standing fighter's foe may drift round it, in radians, before it
 * turns to follow: 15°, two-thirds of one column of a 16-heading sheet. Inside
 * it the heading holds, so a foe weaving on a column's edge does not flick the
 * sprite between two columns every tick.
 */
export const FACE_FOE_DEAD_ZONE = (15 * Math.PI) / 180;

/**
 * World px under which a foe is too close to take a heading from: two ground
 * points almost on top of each other (a flyer right over its target, two
 * Pokeys in a scrum) swing the angle wildly for a pixel's move.
 */
export const FACE_FOE_MIN_PX = 6;

/**
 * The heading a creep standing still and swinging at another creep shows
 * (owner, 1 Dec 2026: fighters hit a foe while facing away). The engine says
 * nothing about facing; this only turns the drawing. It looks at the foe's
 * ground point, a flyer's included (where its shadow is), and keeps `current`
 * while the foe is within {@link FACE_FOE_DEAD_ZONE} of it or nearer than
 * {@link FACE_FOE_MIN_PX}.
 */
export const facingFoe = (current: number, from: Point, foe: Point): number => {
  if (Math.hypot(foe.x - from.x, foe.y - from.y) < FACE_FOE_MIN_PX) return current;
  const toward = Math.atan2(foe.y - from.y, foe.x - from.x);
  const off = Math.abs(((toward - current + 3 * Math.PI) % (2 * Math.PI)) - Math.PI);
  return off > FACE_FOE_DEAD_ZONE ? toward : current;
};

/**
 * Which row cycle a creep shows: Korath's stomp while he quakes
 * (`Korath.getNextSprite`, `Korath.as:146-149`), else attacking, walking, or
 * standing.
 *
 * A flyer never stands: it is in the air, and the only flyer sheets with a
 * standing row are Fomor's (`fly_3` to `fly_6`), whose row 0 has the wings
 * folded, for the ground. Flash shows that row only to a champion standing in
 * its pen and plays the walking cycle, the wing beat, in every other state
 * (`ChampionBase.getNextSprite`, `ChampionBase.as:1537-1549`), so a Fomor
 * waiting in the air keeps flapping (#206).
 */
export const animationFor = (creep: CreepSnapshot, moving: boolean): MonsterAnimation => {
  if (creep.quaking) return "stomp";
  if (creep.state === "attacking") return "attack";
  return moving || creep.flying ? "walk" : "idle";
};

/** True when a sheet has no walk cycle to play: one pose per heading. */
const singlePose = (sheet: MonsterSheet): boolean => (sheet.animations.walk?.count ?? 1) <= 1;

/** The depth-sort key for a creep at a world ground point. */
export const creepZIndex = (groundX: number, groundY: number, id: number): number =>
  depthKey(groundX, groundY + CREEP_MIDDLE, id) * 8 + CREEP_Z_OFFSET;

/**
 * Where and how to draw a creep this frame.
 *
 * `origin` is the yard's `bounds.originX/Y`, what turns isometric px into
 * world px. The result is arithmetic on the sprite table and can be tested
 * without a renderer.
 */
export const layoutCreep = (
  creep: CreepSnapshot,
  sheet: MonsterSheet,
  pose: CreepPose,
  origin: Point,
  options: LayoutOptions,
): CreepLayout => {
  const ground = groundWorld(creep.ix, creep.iy, origin);
  const column = sheetColumn(sheet, pose.heading);
  const animation = animationFor(creep, pose.moving);
  const held = animation === "attack" && pose.attackFrame !== undefined ? sheet.animations.attack : undefined;
  const row = held
    ? held.first + Math.min(Math.max(0, Math.floor(pose.attackFrame ?? 0)), held.count - 1)
    : animation === "attack"
      ? attackRow(sheet, pose.swingAge, pose.age, pose.swing)
      : frameRow(sheet, animation, animation === "stomp" ? (pose.quakeAge ?? pose.age) : pose.age);
  const anchor = anchorOffset(sheet);

  let y = ground.y + anchor.y;
  let altitude = 0;
  if (creep.flying && creep.champion) {
    altitude = flyerAltitude(creep.monsterId);
    // A flying champion's cell goes to Flash's fixed height with its bob,
    // whatever its level's offset (#206).
    y = ground.y + championFlightTop(options.reducedMotion ? 0 : pose.age);
  } else if (creep.flying) {
    altitude = flyerAltitude(creep.monsterId);
    y += options.reducedMotion ? -altitude : hoverOffset(pose.age, altitude);
  } else if (creep.hop !== undefined && !options.reducedMotion) {
    // Malphus over a wall: its body sorts by the height it is drawn at, like a
    // flyer's, so it shows over the wall rather than behind it.
    altitude = jumpLift(creep.hop);
    y -= altitude;
  } else if (pose.moving && !options.reducedMotion && !options.classic && singlePose(sheet)) {
    y -= Math.abs(Math.sin((pose.age / HOP_PERIOD_TICKS) * Math.PI)) * HOP_HEIGHT;
  }

  const shadowAt = creep.flying ? shadowOffset(sheet) : null;

  return {
    sheet,
    column,
    row,
    animation,
    key: `${sheet.key}:${column}:${row}`,
    x: ground.x + anchor.x,
    y,
    // A flyer sorts as if it stood its altitude further down the screen
    // (`MonsterBase.as:726` adds `_altitude` to the depth), so its body is not
    // hidden behind a building whose centre is just below its ground point.
    zIndex: creepZIndex(ground.x, ground.y + altitude, creep.id),
    groundX: ground.x,
    groundY: ground.y,
    shadow: shadowAt ? { x: ground.x + shadowAt.x, y: ground.y + shadowAt.y } : null,
  };
};

/* ── Sheet textures ─────────────────────────────────────────────────────── */

// The loader lives beside the raid queue (`sheetQueue.ts`); kept importable from here.
export { loadSheet, type SheetLoader };

/**
 * The cells of the monster sheets as textures, cut once and shared.
 *
 * Mirrors `YardTextures`: `frame` never blocks and never throws; it starts the
 * fetch on the first ask, returns null until the sheet is in, and remembers a
 * failure so a missing file is asked for once. Cells of a sheet within the
 * texture limit are `Texture`s framed over the one source. A painted sheet
 * bigger than the limit is fetched as a smaller copy that fits (`sheetUrl`),
 * so it is never downloaded and decoded whole. As a last resort, cells of a
 * sheet still over the limit are copied through a canvas into their own small
 * source, so the oversized image is never bound to the GPU: WebGL refuses a
 * picture wider or taller than the limit, and Pixi would draw nothing for it.
 * The limit is the picture's real size, so a `@4x` repaint counts four times
 * the table's cells.
 */
export class MonsterSheetTextures {
  private readonly sources = new Map<string, Texture>();
  private readonly pending = new Set<string>();
  private readonly failed = new Set<string>();
  private readonly cells = new Map<string, Texture>();
  /**
   * The stand-ins (`sheetStandInUrl`): each sheet's small 1x copy, by sheet
   * key, fetched beside the copy the Quality setting asks for and drawn only
   * until that one is in. Asked for only by {@link frame}'s and
   * {@link preload}'s `standIn`, so a caller that does not want them (the
   * yard's wandering monsters) never downloads them.
   */
  private readonly standIns = new Map<string, Texture>();
  /** Sheet keys whose stand-in was asked for (in, coming, or failed): each is fetched once. */
  private readonly standInAsked = new Set<string>();
  private readonly standInCells = new Map<string, Texture>();
  /** Cells that own their source (canvas copies) and must be destroyed fully. */
  private readonly owned = new Set<Texture>();
  /** The limit given or set; null to go by the device's, once a layer has read it. */
  private limit: number | null;

  constructor(
    private readonly load: SheetLoader = loadSheet,
    maxTextureSize?: number,
  ) {
    this.limit = maxTextureSize ?? null;
  }

  /** The GPU's texture limit, once the renderer has said what it is. */
  setMaxTextureSize(size: number): void {
    if (Number.isFinite(size) && size > 0) this.limit = size;
  }

  get maxTextureSize(): number {
    return this.limit ?? deviceTextureLimit() ?? DEFAULT_MAX_TEXTURE_SIZE;
  }

  /**
   * Whether a sheet needs cutting through a canvas rather than framing: the
   * loaded picture's size in pixels, or before it is in, the table's size
   * times the resolution its URL names.
   */
  oversized(sheet: MonsterSheet, source?: Pick<TextureSource, "pixelWidth" | "pixelHeight">): boolean {
    const scale = source ? 1 : sheetResolution(sheetUrl(sheet));
    const width = source?.pixelWidth ?? sheet.width * scale;
    const height = source?.pixelHeight ?? sheet.height * scale;
    return width > this.maxTextureSize || height > this.maxTextureSize;
  }

  /**
   * Starts fetching a sheet, so its first cell is ready sooner; with
   * `standIn`, its small copy first (`sheetStandInUrl`), which arrives well
   * ahead of a `@4x` painting on a slow line.
   */
  preload(sheet: MonsterSheet, standIn = false): void {
    if (standIn) this.standInSource(sheet);
    this.source(sheet);
  }

  /**
   * The texture for cell `(column, row)`, or null until the sheet is in. With
   * `standIn`, the same cell of the sheet's small copy while the full one is
   * still coming (or did not come), so the caller should swap textures when
   * the cell it is handed changes, not only when the cell's place does.
   */
  frame(sheet: MonsterSheet, column: number, row: number, standIn = false): Texture | null {
    const key = `${sheet.key}:${column}:${row}`;
    const cached = this.cells.get(key);
    if (cached) return cached;

    if (standIn) this.standInSource(sheet);
    const source = this.source(sheet);
    if (source) {
      const cell = this.cut(sheet, source, column, row);
      if (cell) this.cells.set(key, cell);
      return cell;
    }
    if (!standIn) return null;
    const small = this.standIns.get(sheet.key);
    if (!small) return null;
    const standInCell = this.standInCells.get(key);
    if (standInCell) return standInCell;
    const cell = this.cut(sheet, small, column, row);
    if (cell) this.standInCells.set(key, cell);
    return cell;
  }

  /** Cell `(column, row)` of a loaded copy of `sheet`; any copy frames the same in 1x units. */
  private cut(sheet: MonsterSheet, source: Texture, column: number, row: number): Texture | null {
    const rect = frameRect(sheet, column, row);
    if (this.oversized(sheet, source.source)) {
      const cell = copyCell(source.source, rect);
      if (cell) this.owned.add(cell);
      else reportCutFailed(source.source, this.maxTextureSize);
      return cell;
    }
    return new Texture({
      source: source.source,
      frame: new Rectangle(rect.x, rect.y, rect.width, rect.height),
    });
  }

  /** True once this sheet is known not to be coming. */
  isMissing(sheet: MonsterSheet): boolean {
    return this.failed.has(sheet.key);
  }

  destroy(): void {
    for (const cell of this.cells.values()) cell.destroy(this.owned.has(cell));
    for (const cell of this.standInCells.values()) cell.destroy(this.owned.has(cell));
    this.cells.clear();
    this.standInCells.clear();
    this.owned.clear();
    this.sources.clear();
    this.standIns.clear();
    this.standInAsked.clear();
    this.pending.clear();
    this.failed.clear();
  }

  /**
   * Starts the stand-in's fetch once. It is only wanted while the full sheet
   * is not in, so none is asked for once that one is; one that fails is
   * dropped quietly (the full sheet, or a marker, is drawn as before).
   */
  private standInSource(sheet: MonsterSheet): void {
    if (this.standInAsked.has(sheet.key) || this.sources.has(sheet.key)) return;
    this.standInAsked.add(sheet.key);
    const url = sheetStandInUrl(sheet);
    if (!url) return;
    let fetching: Promise<Texture>;
    try {
      fetching = this.load(url, { standIn: true });
    } catch {
      // A loader that throws rather than rejects (a test's) has no stand-in to give.
      return;
    }
    fetching
      .then((texture) => {
        // Not kept once the full sheet beat it: it would never be drawn.
        if (!this.sources.has(sheet.key)) this.standIns.set(sheet.key, texture);
      })
      .catch(() => {});
  }

  private source(sheet: MonsterSheet): Texture | null {
    const ready = this.sources.get(sheet.key);
    if (ready) return ready;
    if (this.failed.has(sheet.key) || this.pending.has(sheet.key)) return null;
    this.pending.add(sheet.key);
    this.load(sheetUrl(sheet))
      .then((texture) => {
        this.sources.set(sheet.key, texture);
        // The full sheet is in: its stand-in is not drawn again. Its cells are
        // left to `destroy`, as a sprite may show one until the next frame.
        this.standIns.delete(sheet.key);
      })
      .then(
        () => this.pending.delete(sheet.key),
        (caught: unknown) => {
          // Dropped from the raid queue as the fight ended: not a fault, and
          // left pending, so these textures never ask for it again (the stand-in
          // or a marker is drawn). A later fight has textures of its own.
          if (caught instanceof SheetDropped) return;
          this.pending.delete(sheet.key);
          console.warn(`Monster sheet ${sheet.file} did not load; drawing a marker.`, caught);
          reportGraphicsProblem("sheet-failed", pictureName(sheetUrl(sheet)), errorWords(caught));
          this.failed.add(sheet.key);
        },
      );
    return null;
  }
}

/* ── The layer ──────────────────────────────────────────────────────────── */

/** What the layer needs from the yard renderer; `YardRenderer` provides it. */
export interface BattleYardHost {
  /** The depth-sorted building container creep bodies go into. */
  depthSortedLayer(): Container;
  /**
   * The container the buildings' own shadows are drawn in, beneath every
   * building. A flyer's shadow goes there too, as Flash puts it at
   * `MAP.DEPTH_SHADOW` (`CreepBase.as:140`). A host without one gets the
   * shadow in the depth container, just under the flyer's body.
   */
  groundShadowLayer?(): Container;
  /** The middle of a building's footprint in world px, or null. */
  centreOf(id: number): Point | null;
  /** Draws a building as battered as `fraction` of its health says. */
  setBuildingDamage(id: number, fraction: number): void;
  /** Hides a building from the viewer, or shows it again: a trap until it fires. */
  setConcealed(id: number, concealed: boolean): void;
  /** Puts one of a building's animation layers on a cell: a tower's facing. */
  setAnimFrame(id: number, layer: number, frame: number): void;
  /** Shows or hides one of a building's animation layers: a turret's firing film; a host without one shows none. */
  showAnim?(id: number, layer: number, on: boolean): void;
  /** Draws a tower frozen solid (icy tint) or puts it back (beta 10); a host without one shows none. */
  frostBuilding?(id: number, on: boolean): void;
  /** Where a building's picture stands, for the Goo Jam's goo (beta 13); a host without one shows none. */
  pictureSpot?(id: number): { readonly box: Rect; readonly depth: number } | null;
  /** Switches a building's hit flash on or off (#63); a host without one shows no flash. */
  flashBuilding?(id: number, on: boolean): void;
  /** The camera's zoom, so damage numbers keep their size on screen (#68); 1 when absent. */
  readonly zoom?: number;
  /** Shifts one of a building's animation layers by world px: a gun's recoil; 0, 0 puts it back. */
  nudgeAnim?(id: number, layer: number, dx: number, dy: number): void;
}

export interface AttackBattleLayerOptions {
  readonly session: AttackSession;
  readonly yard: Yard;
  readonly host: BattleYardHost;
  /** The scene's world-space overlay above the buildings (`mounts.battleLayer`). */
  readonly overlay: Container;
  readonly reducedMotion?: boolean;
  /** How big the effects are drawn; the player's setting when left out (feat/attack-juice-demo). */
  readonly juice?: JuiceLevel;
  /**
   * The Classic look (`game/classicLook.ts`); the player's choice when left
   * out. It draws the battle as Flash did, whatever `juice` says.
   */
  readonly classic?: boolean;
  /**
   * Whose side the player watching is on (owner, beta 8): the damage numbers
   * are red for that side's losses and white for the other side's. The
   * attacker's when left out; `viewerSideOf` in `plugins/battle.ts` says
   * which for each scene.
   */
  readonly viewer?: Side;
  /** The "Screen shake" switch; the player's setting when left out (beta.5). */
  readonly screenShake?: boolean;
  /** "Effects: full / low" for the towers' shots; the player's setting or the screen size when left out. */
  readonly effectsQuality?: EffectsQuality;
  readonly textures?: MonsterSheetTextures;
  /** The queue a raid's sheets wait in; the shared `raidSheetQueue` when left out. Unused unless raiding. */
  readonly sheetQueue?: SheetQueue;
  /** The bomb sheets; a test hands in its own (#87). */
  readonly bombArt?: BombArt;
  /** The siege weapons' sheets; a test hands in its own (Inferno WP 6.8). */
  readonly siegeArt?: SiegeArt;
  /** The towers' shot sheet; a test hands in its own. */
  readonly shotSheet?: (url: string) => Promise<Texture>;
  /** The champion abilities' painted sheet (`abilityBits.ts`); a test hands in its own. */
  readonly abilitySheet?: (url: string) => Promise<Texture>;
  /**
   * The Lab abilities' painted effects (`labFx/labFx.ts`): a take, or null
   * for today's look; when left out, the address's `?labfx=` (take B without it).
   */
  readonly labFx?: LabFxTakeId | null;
  /** Their sheets; a test hands in its own. */
  readonly labFxSheet?: (url: string) => Promise<Texture>;
  /**
   * Fomor's painted bolt, the Void eclipse orb (`fomorBolt/fomorBoltFx.ts`, owner's pick 2 Dec 2026), or false for
   * today's orb; the painted one unless the address says `?fomorbolt=old` (filming the before and after).
   */
  readonly fomorBolt?: boolean;
  /** Its sheet; a test hands in its own. */
  readonly fomorBoltSheet?: (url: string) => Promise<Texture>;
  /** The bomb rain's randomness; `Math.random` unless a test fixes it. */
  readonly random?: () => number;
  /** Wall-clock milliseconds, for the rain after the end; `performance.now` unless a test fixes it. */
  readonly now?: () => number;
  /** Where the attack's sounds go (`attackSounds.ts`); the game's effects player unless a test listens. */
  readonly playSound?: PlaySound;
}

interface CreepView {
  id: number;
  monsterId: string;
  sheet: MonsterSheet | null;
  body: Sprite;
  shadow: Sprite | null;
  barBack: Sprite;
  barFront: Sprite;
  /** The badges over a creep under an effect: venom, flame, enrage, putty, loot. */
  status: StatusIconRow;
  /** The ground point at the last tick that was looked at, for the heading. */
  lastX: number;
  lastY: number;
  /** The tick `lastX/lastY` were read on; a frame with no new tick changes nothing. */
  lastTick: number;
  heading: number;
  /** Whether the walk cycle is playing; latched `STILL_LATCH_TICKS` past the last step. */
  moving: boolean;
  /** The first tick the creep was seen standing still, or -1 while it walks. */
  stillSince: number;
  /** The building the creep was last seen attacking, for the facing. */
  facedBuilding: number;
  bornTick: number;
  cellKey: string;
  /** The tick of the last melee hit and the unit vector it lunged along (#63). */
  lungeTick: number;
  /** Tick of its last hit, melee or ranged: the attack animation's clock. */
  swingTick: number;
  /** Ticks expected from its last hit to the next, for the juiced wind-up. */
  swingGap: number;
  /** The tick Korath was first seen quaking, the stomp's clock; -Infinity while he is not. */
  quakeTick: number;
  /** The tick of Korath's last Breath of Fire, the breath pose's clock (`breath/breathPose.ts`); -Infinity before. */
  breathTick: number;
  lungeX: number;
  lungeY: number;
  /** The tick the creep was last hurt, for the red tint (#68). */
  hurtTick: number;
  /** The tick a heavy round (the new look's Sniper) last struck it, and the unit vector it flew along. */
  struckTick: number;
  struckX: number;
  struckY: number;
  /** Its body again in added light, for the strike's flash; made at its first strike. */
  glint: Sprite | null;
  /** The tick a heavy round killed it: it stays up, frozen, thrown back and fading ({@link fell}). */
  felledTick: number;
  /** Health at the last tick looked at: a rise is healing, shown green (#68). */
  lastHp: number;
  /** World y of the top of the body as last drawn, for the numbers over it. */
  top: number;
  /** The engine's last word on the creep: what a ghost is drawn from (#77). */
  snapshot: CreepSnapshot | null;
  /** The body's tint when it is not hurt: white, or a marker's colour. */
  baseTint: number;
  /** A Wormzer underground at the last tick looked at: nothing drawn but dirt. */
  burrowed: boolean;
  /** The tick it last came up, for the hop; and of its last clod of dirt. */
  surfaceTick: number;
  dirtTick: number;
  /** Its dig/arise sound, which waits for the state to hold (`settleBurrow`). */
  burrowSound: BurrowSound;
  /** The tick its health last rose (Drull's Bloodthirst draws its blood off it). */
  healTick: number;
  /** Gorgo's stone surface over his body while Stone Skin lasts, masked to his shape. */
  stoneCoat: { readonly root: Container; readonly tiles: TilingSprite; readonly mask: Sprite } | null;
}

/** A creep as the Lab effects see it (`labFx/kit.ts`). */
const labCreep = (view: CreepView): LabFxCreep => ({
  id: view.id,
  monsterId: view.monsterId,
  rank: view.snapshot?.rank ?? 0,
  friendly: view.snapshot?.friendly ?? false,
  swingGap: view.swingGap,
  at: { x: view.lastX, y: view.lastY },
  snapshot: view.snapshot,
});

type DeathEvent = Extract<BattleVisualEvent, { kind: "death" }>;

/** A creep the engine let go of alive, walking off the field on screen. */
interface Leaver {
  readonly view: CreepView;
  readonly plan: WalkOff;
}

/** A trap going off: a ring that grows and fades over a scorch that stays. */
interface Burst {
  readonly tick: number;
  readonly at: Point;
  readonly ring: Graphics;
}

interface Splat {
  readonly tick: number;
  readonly at: Point;
  readonly radius: number;
  readonly disc: Graphics;
  readonly gibs: Gib[];
  /** Ticks it lasts, when not {@link SPLAT_TICKS}; and whether its disc stays its size as it fades. */
  readonly life?: number;
  readonly still?: boolean;
  /** A pooled ring from {@link RingFx}: given back, not destroyed. */
  readonly ring?: boolean;
}

interface Gib {
  readonly sprite: Sprite;
  x: number;
  y: number;
  vx: number;
  vy: number;
}

/** A creep with no sheet, or whose sheet has not arrived: a marker this big. */
const MARKER_SIZE = 8;

/** A flyer's shadow, at rest. */
const SHADOW_ALPHA = 0.8;

const SPLAT_COLOUR = 0x5da832;
/** `G4QuakeGraphic`'s line colour, 15893760 (`champions/Korath.as:233`). */
const QUAKE_COLOUR = 0xf28500;
/** The Quake Tower's `QuakeGraphic` line colour (`INFERNOQUAKETOWER.as`). */
const TOWER_QUAKE_COLOUR = 0x6666cc;
/** The special moves' bursts (issue #352): a splash, a Bolt's hop. */
const SPLASH_COLOUR = 0xe8d44d;
/** The building classes no splash reaches (`engine.ts` `splashable`): scenery, traps, the enemy's. */
const UNSPLASHED_CLASSES: ReadonlySet<BuildingClass> = new Set<BuildingClass>(["decoration", "immovable", "enemy", "trap"]);
const BLINK_COLOUR = 0x9fd4ff;
/** A Rezghul raise's `Dig` and `GIBLETS` lie 20 px below the risen monster's feet (`RezghulResurrectAttack.as:79, 86`). */
const RISE_DIG_BELOW = 20;
/** Blink.as:78: a hopping Bolt is drawn at this alpha. A cloaked Brain is drawn the same. */
const UNSEEN_ALPHA = 0.3;
const GIB_COLOURS = [0x5da832, 0x3f7a1e, 0x8ad14a] as const;
/** A tunnelling Wormzer's dirt: the mound it throws up and the clods. */
const DIRT_COLOUR = 0x6b4a2b;
const DIRT_CLOD_COLOURS = [0x7a5532, 0x5a3d22, 0x94693f] as const;
/**
 * The dirt is drawn a little bigger and longer-lived than Flash's (owner,
 * 2026-10-19): Flash's three 10 px clods were easy to miss zoomed out. A dig
 * throws a wider mound and more clods; each trail stop is five clods on a
 * dark patch that lingers for most of a second, so the tunnel reads as a line.
 */
const DIG_RADIUS = 18;
const DIG_CLODS = 12;
const DIG_TICKS = 48;
const TRAIL_RADIUS = 8;
const TRAIL_CLODS = 5;
const TRAIL_TICKS = 72;
const BAR_BACK_COLOUR = 0x6b1616;
const BAR_FRONT_COLOUR = 0x5ee06a;
const BAR_CHAMPION_COLOUR = 0xffd24a;
/** The defender's side (issue #195): a bunker's monsters and the caged champion. */
const BAR_DEFENDER_COLOUR = 0x4f9dff;
const BAR_DEFENDER_CHAMPION_COLOUR = 0x9fd4ff;

/**
 * The colour a creep's health bar, and its marker before its sheet arrives,
 * are drawn in: green for the attacker's monsters and gold for its champion,
 * blue for the defender's side (issue #195), paler for the defender's
 * champion, so the player can tell who is fighting whom.
 */
export const creepColour = (creep: Pick<CreepSnapshot, "champion" | "friendly">): number => {
  if (creep.friendly) return creep.champion ? BAR_DEFENDER_CHAMPION_COLOUR : BAR_DEFENDER_COLOUR;
  return creep.champion ? BAR_CHAMPION_COLOUR : BAR_FRONT_COLOUR;
};

/** Ticks between the numbers a bomb's rain floats over a building: a quarter-second at 1x. */
const BOMB_NUMBER_TICKS = 20;

/** Ticks a trap's blast ring takes to fade. */
export const BURST_TICKS = 14;
/** The Heavy Trap's type: its explosion is the bigger one, with a small shake. */
const HEAVY_TRAP = 117;
const SCORCH_COLOUR = 0x1c1410;

/** Whether the viewer asked for less motion (kept, not asked every frame: ui/reducedMotion.ts). */
export { prefersReducedMotion };

export class AttackBattleLayer {
  private readonly session: AttackSession;
  private readonly yard: Yard;
  private readonly host: BattleYardHost;
  private readonly overlay: Container;
  private readonly origin: Point;
  private readonly reducedMotion: boolean;
  readonly textures: MonsterSheetTextures;
  /** The raid queue this layer's sheets wait in; null when not raiding. */
  private readonly sheetQueue: SheetQueue | null;

  /** Creep bodies, inside the renderer's sorted container. */
  private readonly depth: Container;
  /** Flyer shadows: the yard's shadow layer, or `depth` when the host has none. */
  private readonly shadows: Container;
  /** In the overlay, in this order. */
  private readonly effects = new Container();
  /** Frost Eye-ras' frost areas on the ground (beta 10). */
  private frostAreas: FrostAreaFx | null = null;
  /** DEV only (`?sightRings=1`): each tower's reach and its sight, to film Krampus's invisible aura. */
  private sightRings: Graphics | null = null;
  /** Drawn explosions, Eye-ra's fiery one (feat/eyera-explosion); inside `effects`. */
  private readonly blastAir = new Container();
  private readonly blastFx: BlastFx;
  /** Rezghul's raise: its orbs and their soft glow, and the clods and goo of its rises (`raiseFx.ts`). */
  private readonly raiseFx: RaiseFx;
  /** The tick each raised creep rose (`rise`), for its climb out of the ground and its greying. */
  private readonly risen = new Map<number, number>();
  /** Each zombie's grey (`Zombiefy`'s saturation tween), by creep id. */
  private readonly zombieFilters = new Map<number, ColorMatrixFilter>();
  private readonly fire = new Graphics();
  /** The Spurtz Cannon's shells, off their sheet, just over `fire` (issue #313). */
  private readonly shells = new Container();
  /** The towers' painted shots (beta.5): their glow lines added on, their sparks over them. */
  private readonly shotGlow = new Graphics();
  private readonly shotSparks = new Container();
  private readonly bars = new Container();

  private readonly views = new Map<number, CreepView>();
  /**
   * This frame's engine snapshots by id, filled before any is placed. A creep placed early in the list reads
   * another's state here, not off its view: a creep new this frame (a champion just out of its cage) has no
   * view yet when one before it in the list is placed.
   */
  private readonly frameCreeps = new Map<number, CreepSnapshot>();
  private readonly pool: CreepView[] = [];
  /** Creeps walking off the field: out of `views`, not yet back in `pool`. */
  private readonly leavers = new Map<number, Leaver>();
  /** Creeps a heavy round killed, still up for a moment: out of `views`, not yet back in `pool`. */
  private readonly felled = new Map<number, CreepView>();
  /** Every creep that has walked off or is walking, so the frozen field never redraws it. */
  private readonly departed = new Set<number>();
  /** Creeps the engine reported dead: they splat rather than walk off. */
  private readonly died = new Set<number>();
  /** The shown tick the last walk-off ends on, plus the pause before the end panel. */
  private walkOffUntil = Number.NEGATIVE_INFINITY;
  /** Whether the attackers left standing at the end have been sent walking. */
  private endWalked = false;
  private readonly splats: Splat[] = [];
  /** Each raid's giant seen this battle and its drawn size, for its burst, which comes when its view may be gone. */
  private readonly giants = new Map<number, number>();
  /** A giant's own pictures, made with the first giant. */
  private giantTextures: GiantPokeyTextures | null = null;
  private readonly gibPool: Sprite[] = [];
  private readonly ringFx = new RingFx(this.effects);
  private readonly damageApplied = new Map<number, number>();
  private readonly maxHpById = new Map<number, number>();

  /* Buildings: the towers' guns and shots, the bars, the traps (#64, #66, #67). */
  private readonly towerFx: TowerFx;
  private readonly buildingBars: BuildingBars;
  /** The towers' stickers over their bars: "weakened" by an Octo-ooze (owner, beta 6). */
  private readonly towerStatus: TowerStatusIcons;
  /** Fomor's Bubbles round the creeps that have one (Monster Madness abilities). */
  private readonly bubbleFx = new BubbleFx();
  private readonly stoneFx = new StoneFx();
  private readonly tauntFx = new TauntFx();
  private readonly trailFx = new TrailFx();
  /** A champion's "immune" pops (the champion pentagon; placeholder look, `immunePop.ts`). */
  private readonly immunePops: ImmunePops;
  /** The abilities' painted pieces (owner, desk card mm-abilities2): over the creeps, and the ground's under them. */
  private readonly abilityAir = new Container();
  private readonly abilityBits: AbilityBits;
  private readonly painter: AbilityPainter;
  /** Codex's Chest Pound (`chestPoundFx.ts`): its own sheet and its plan's player. */
  private readonly planBits: AbilityBits;
  private readonly planPlayer: PlanPlayer;
  /** Gorgo's squash from the plan's `body`, by creep. */
  private readonly bodyPulses = new Map<number, BodyPulse>();
  /** The towers Chest Pound holds, by tower, for the plan's `on_each` and `held`. */
  private readonly planHolds = new Map<number, { since: number; by: number; ended: number; seen: boolean }>();
  /** Chest Pound's reach (the circle's drawn width) by Gorgo, for the plan's "reach" sizes. */
  private readonly planReach = new Map<number, number>();
  /** Plan shakes that start a moment after the pound. */
  private readonly pendingShakes: { tick: number; amp: number; life: number }[] = [];
  /** Who was in Stone Skin or a Bubble last frame, to crumble or pop it when it ends. */
  private readonly wasStone = new Set<number>();
  private readonly wasBubbled = new Set<number>();
  /** Gorgo's Stone Skin greys his body: a colour-matrix filter per creep, while it lasts. */
  private readonly stoneFilters = new Map<number, ColorMatrixFilter>();
  /** The tick of each champion's last ability word and how many went off on it. */
  private readonly abilityWords = new Map<number, { tick: number; count: number }>();
  /** A tower's top middle in world px, for a Chest Pound's line; null for one not drawn. */
  private readonly towerTop: (id: number) => Point | null;
  private readonly traps = new TrapReveal();
  private readonly bursts: Burst[] = [];
  private readonly scorches: Graphics[] = [];
  /** Tower wounds and deaths waiting for their bullet to land (#77). */
  private readonly ledger = new ShotLedger<DeathEvent>();
  /**
   * Flyer shots in the air (Korath's Breath of Fire, Krampus's Ice Shards):
   * the ledger key each holds the flyer's wound under, and the tick it lands.
   */
  private readonly flyerShots: { key: number; lands: number }[] = [];
  /** Keys for flyer shots: below zero, clear of the towers' (`TowerFx`, from 1). */
  private nextFlyerShotKey = -1;
  /** Each champion's power level once read ({@link championPowerOf}), by side and id. */
  private readonly championPowers = new Map<string, number>();
  /** Building health a ranged creep's projectile has taken but not yet landed. */
  private readonly heldBuildingHp = new Map<number, number>();
  /** Each Teratorn's latest fireball jump (#352), so the next jump leaves when it lands. */
  private readonly lastJump = new Map<
    number,
    { tick: number; toBuildingId: number; landsAt: number }
  >();

  /* Resource bombs (#87): the rain, and the health its particles still carry. */
  private readonly bombFx: BombFx;
  /** The goo stuck on what a Goo Jam holds (beta 13). */
  private readonly jamFx: JamFx;
  /** The Decoy, the Vacuum's hose and the Jars (Inferno WP 6.8), in the bombs' air layer. */
  private readonly siegeFx: SiegeFx;
  /** Flash's attack sounds, chosen from what is drawn (`attackSounds.ts`). */
  private readonly sounds: AttackSounds;
  /** Falling particles, above the buildings and the bars, under the shots; made on the first bomb. */
  private air: Container | null = null;
  /** Landed debris, on the ground under the buildings; made on the first bomb. */
  private debris: Container | null = null;
  /** Building health bombs have taken that no particle has brought down yet. */
  private readonly heldBombHp = new Map<number, number>();
  /** Per bomb, keyed by its place in the fling log: particles to land, health owed per building. */
  private readonly rains = new Map<number, { left: number; owed: Map<number, number> }>();
  /** Health landed particles took off each building since the last number. */
  private readonly bombNumbers = new Map<number, number>();
  private lastBombNumber = 0;
  private bombCandidates: BombCandidate[] | null = null;
  /** Fling-log events already looked at for bombs. */
  private eventsSeen = 0;
  /** The engine's health and ruins at the last pass, before any bomb since. */
  private lastHealth: Readonly<Record<string, number>> = {};
  private lastDestroyed: readonly number[] = [];

  /** Projectiles, smoke and damage numbers (#63, #68); its root sits last in the overlay. */
  private readonly fx: CreepFx;
  /** Krampus's Ice Shards and Blizzard Stomp, neon's design ({@link FrostBakeFx}). */
  private frostBake: FrostBakeFx | null = null;
  /** Korath's painted Breath of Fire, the Cinder-Wedge jet (`breath/breathJet.ts`). */
  private breathJet: BreathJetFx | null = null;
  /**
   * Korath's Breath of Fire in the Modern look: neon's Blender 3D Take C, the Inferno Plume (owner, 5 Dec 2026,
   * desk korath-c-players); the Classic look keeps the painted jet. In a dev build `?breath3d=today|a|b|c|d`
   * picks another take, or the jet.
   */
  private breath3d: Breath3dFx | null = null;
  private breath3dDisposed = false;
  /** The Lab abilities' painted effects (take B unless `?labfx=` says otherwise); null (`?labfx=off`) draws the rings. */
  private readonly labFx: LabFx | null;
  private readonly yardBuildings: readonly YardBuilding[];
  /**
   * Krampus's painted Ice Shards in the Classic look, the Glacier Volley (`iceShard/iceShardFx.ts`); in the Modern
   * look it stands in while the spikes below are not in. Today's shard until its atlas is in.
   */
  private iceShard: IceShardFx | null = null;
  /** Krampus's Ice Shards in the Modern look, the "juicy ice spikes" (`krampusSpikes/`, owner 2 Dec 2026). */
  private krampusSpikes: KrampusSpikesFx | null = null;
  /** Fomor's painted bolt (`fomorBolt/fomorBoltFx.ts`); null, or its sheet not in yet, draws today's orb. */
  private fomorBolt: FomorBoltFx | null = null;
  /** Krampus's Frost aura, the mist (owner's pick, 28 Nov 2026; {@link FrostBakeFx}). */
  private frostAura: FrostBakeFx | null = null;
  /** Loot orbs and loot numbers (`ParticleLoot`, `ParticleText`). */
  private readonly lootFx: LootFx;
  /** The damage step each building was last seen at, for the smoke on a crossing. */
  private readonly smokeStep = new Map<number, number>();
  private smokePrimed = false;

  private lastEventTick = 0;
  /**
   * When a raid's playback began catching up a gap undrawn (a frozen tab,
   * {@link raidCatchingUp}), wall-clock ms; null when it is not.
   */
  private raidQuietSince: number | null = null;
  /** The tick and wall-clock time the layer first saw the attack over, for the rain after it (#148). */
  private endedAt: { tick: number; ms: number } | null = null;
  private readonly now: () => number;
  private damageDirty = true;
  /** Brukkarg's catapult shots whose rain has begun ({@link noticeShots}). */
  private shotsSeen = 0;
  private readonly rootsFx: RootsFx;
  /** Made at the first shot: only a wave of Brukkarg War has any. */
  private catapultFx: CatapultWarning | null = null;
  private readonly mist: SwampMist | null = null;
  private limitRead = false;
  /** The session's script whose monsters' sheets were last asked for ({@link preloadScript}). */
  private scriptSeen = 0;
  private readonly unsubscribe: () => void;
  private destroyed = false;
  /** Put to rest by {@link settle}: no creeps, no guns, only what plays out. */
  private settled = false;

  /* The bigger effects trial (feat/attack-juice-demo); drawing only. */
  private readonly juice: JuiceLevel;
  /** "Effects: low" (or a small screen): the Modern trap explosion throws half the bits. */
  private readonly effectsLow: boolean;
  /** The Classic look: Flash's battle, without the new effects (`game/classicLook.ts`). */
  private readonly classic: boolean;
  /** Wall-clock ms the picture holds still until, for a hit-stop; the battle runs on. */
  private holdUntil = Number.NEGATIVE_INFINITY;
  /** Whether the attack-ending blow plays its last moments in slow motion. */
  private slowEnd = false;
  /** The last shown tick a building fell on, to tell the attack-ending blow. */
  private lastFellTick = Number.NEGATIVE_INFINITY;

  constructor(options: AttackBattleLayerOptions) {
    this.session = options.session;
    this.yard = options.yard;
    this.host = options.host;
    this.overlay = options.overlay;
    this.origin = { x: options.yard.bounds.originX, y: options.yard.bounds.originY };
    this.reducedMotion = options.reducedMotion ?? prefersReducedMotion();
    // A raid's sheets wait in the raid queue (`sheetQueue.ts`): stand-ins
    // first, then two paintings at a time, so the fight's own requests are
    // never stuck behind them.
    this.sheetQueue = this.session.raiding ? (options.sheetQueue ?? raidSheetQueue) : null;
    this.textures = options.textures ?? new MonsterSheetTextures(this.sheetQueue?.loader ?? loadSheet);
    this.now = options.now ?? (() => performance.now());
    this.classic = options.classic ?? classicLook();
    this.juice = this.classic ? "off" : (options.juice ?? juiceLevel());
    this.effectsLow = (options.effectsQuality ?? effectsQuality()) === "low";
    this.abilityAir.eventMode = "none";
    this.abilityBits = new AbilityBits(
      { air: this.abilityAir, ground: () => this.debrisLayer() },
      this.classic,
      this.effectsLow || this.juice === "reduced",
      ...(options.abilitySheet ? [options.abilitySheet] : []),
    );
    this.painter = new AbilityPainter(this.abilityBits, this.classic);
    this.planBits = new AbilityBits(
      { air: this.abilityAir, ground: () => this.debrisLayer() },
      this.classic,
      this.effectsLow || this.juice === "reduced",
      options.abilitySheet,
      chestPoundAtlas(),
    );
    this.planPlayer = new PlanPlayer(CHEST_POUND_SET, this.planBits, this.classic);
    this.yardBuildings = options.yard.buildings;
    // Take B for every player (beta 10), or the address's `?labfx=`. The
    // battle screen's own tests pin today's look unless they ask for a take,
    // as `juiceLevel` pins theirs.
    const labTake = options.labFx !== undefined ? options.labFx : import.meta.env.MODE === "test" ? null : labFxTake();
    this.labFx = labTake
      ? new LabFx(labTake, {
          classic: this.classic,
          // Fewer pieces on low effects or "Reduce effects", in either look:
          // Classic draws no juice (`juice` is off there), but these are new to it too.
          low: this.effectsLow || this.juice === "reduced" || reduceEffects(),
          // The soft hit flash is juice: the Modern look with full effects only.
          flashes: this.juice === "full",
          air: this.abilityAir,
          ground: () => this.debrisLayer(),
          top: () => this.fx.overSmoke(),
          host: {
            creepAt: (id) => {
              const view = this.views.get(id);
              return view ? { x: view.lastX, y: view.lastY } : null;
            },
            creep: (id) => {
              const view = this.views.get(id);
              return view ? labCreep(view) : null;
            },
            creeps: () => [...this.views.values()].map(labCreep),
            ground: (ix, iy) => groundWorld(ix, iy, this.origin),
            buildingsNear: (at, reach, skip) => this.buildingsNear(at, reach, skip),
            building: (id) => this.labBuilding(id),
            flashBuilding: (id, tick) => this.fx.flash(id, tick),
            battle: () => this.session.battle(),
            zoom: () => this.host.zoom ?? 1,
          },
          ...(options.labFxSheet ? { load: options.labFxSheet } : {}),
          now: this.now,
        })
      : null;
    // The sheets of the ranked monsters in the army now, so they are in by the
    // first swing (a ranked monster left at home fetches nothing); a
    // defender's when it first shows (`syncCreeps`).
    if (this.labFx) {
      const army = this.session.remaining();
      for (const [monsterId, rank] of Object.entries(this.session.ranks)) {
        if ((army[monsterId] ?? 0) > 0) this.labFx.prepare(monsterId, rank ?? 0);
      }
    }
    // Fetched at once (one small sheet): a Gorgo can pound soon after he lands.
    this.planBits.preload();

    for (const building of options.yard.buildings) {
      if (building.maxHp !== null && building.maxHp > 0) {
        this.maxHpById.set(building.id, building.maxHp);
      }
    }

    this.depth = this.host.depthSortedLayer();
    this.shadows = this.host.groundShadowLayer?.() ?? this.depth;
    for (const layer of [this.effects, this.blastAir, this.fire, this.shells, this.shotGlow, this.shotSparks, this.bars]) {
      layer.eventMode = "none";
    }
    this.shotGlow.blendMode = "add";
    // Our own children only: the drop ring and anything else already in the
    // overlay stays where it is.
    this.overlay.addChild(this.effects, this.fire, this.shells, this.shotGlow, this.shotSparks, this.bars);
    // The "Screen shake" switch stills every shake, the blasts' and the towers'.
    const shakeOn = !this.classic && (options.screenShake ?? screenShakeOn());
    this.blastFx = new BlastFx(
      {
        air: this.blastAir,
        ground: () => this.debrisLayer(),
        ...(shakeOn ? { shake: (dx: number, dy: number) => this.shakeYard(dx, dy) } : {}),
      },
      this.reducedMotion,
      this.juice === "full" ? BIG_MAX_SHAKE : undefined,
      this.juice === "reduced" && !this.reducedMotion,
    );
    this.raiseFx = new RaiseFx({
      air: () => this.airLayer(),
      ground: () => this.debrisLayer(),
      classic: this.classic,
      reducedMotion: this.reducedMotion,
    });
    this.bombFx = new BombFx(
      {
        air: () => this.airLayer(),
        ground: () => this.debrisLayer(),
        landed: (key) => this.onBombParticle(key),
      },
      {
        reducedMotion: this.reducedMotion,
        ...(options.bombArt ? { art: options.bombArt } : {}),
        ...(options.random ? { random: options.random } : {}),
      },
    );
    this.rootsFx = new RootsFx(
      {
        among: () => this.depth,
        placeOf: (id) => {
          const view = this.views.get(id);
          if (!view) return null;
          return { x: view.lastX, y: view.lastY, half: view.body.width * 0.34, depth: view.body.zIndex };
        },
        strike: (id, cell) => {
          // Layer 0 is its idle sway, layer 1 the throw (`TierAnim.strike`).
          this.host.showAnim?.(id, 0, cell === null);
          this.host.showAnim?.(id, 1, cell !== null);
          this.host.setAnimFrame(id, cell === null ? 0 : 1, cell ?? 0);
        },
      },
      this.reducedMotion || this.effectsLow || yardLookQuality() === "low",
    );
    if (options.yard.brukkarg?.mist) {
      this.mist = new SwampMist(options.yard.bounds, this.reducedMotion || this.effectsLow || yardLookQuality() === "low");
      this.debrisLayer().addChildAt(this.mist.root, 0);
    }
    this.jamFx = new JamFx(
      {
        among: () => this.depth,
        ground: () => this.debrisLayer(),
        pictureOf: (id) => this.host.pictureSpot?.(id) ?? null,
      },
      { classic: this.classic, reducedMotion: this.reducedMotion },
    );
    const buildingOf = new Map(options.yard.buildings.map((building) => [building.id, building]));
    this.siegeFx = new SiegeFx(
      {
        air: () => this.airLayer(),
        world: (x, y) => groundWorld(x, y, this.origin),
        building: (id) => buildingOf.get(id) ?? null,
      },
      {
        reducedMotion: this.reducedMotion,
        ...(options.siegeArt ? { art: options.siegeArt } : {}),
      },
    );
    this.fx = new CreepFx(
      {
        creepAnchor: (id) => this.creepAnchor(id),
        flashBuilding: (id, on) => this.host.flashBuilding?.(id, on),
        zoom: () => this.host.zoom ?? 1,
        viewer: options.viewer ?? "attacker",
        landed: (id, amount) => this.onFireballLanded(id, amount),
        rocketCell: (column) => this.textures.frame(ROCKET_SHEET, column, 0),
        blobCell: (frame) => this.textures.frame(GOBBARD_BLOB_SHEET, frame, 0),
      },
      this.reducedMotion,
      this.juice !== "off",
      // Both looks show the numbers; Classic in a plain font (owner, beta 6).
      true,
      this.classic,
    );
    this.overlay.addChild(this.fx.root);
    if (options.fomorBolt ?? paintedFomorBolt()) {
      this.fomorBolt = new FomorBoltFx({
        classic: this.classic,
        low: this.effectsLow || this.juice === "reduced",
        ...(options.fomorBoltSheet ? { load: options.fomorBoltSheet } : {}),
      });
      // Where today's orb is drawn: over the buildings, bars and tower shots, under the smoke and numbers.
      this.overlay.addChildAt(this.fomorBolt.root, this.overlay.getChildIndex(this.fx.root));
    }
    this.immunePops = new ImmunePops(
      (id) => {
        const view = this.views.get(id);
        return view ? { x: view.barBack.x, y: view.barBack.y + view.barBack.height / 2 } : null;
      },
      this.classic,
      this.effectsLow || this.juice === "reduced",
      options.abilitySheet,
    );
    // Over the bars, under the numbers and ability words: a neighbour's number
    // rising through a pop beside a bar stays readable.
    this.overlay.addChildAt(this.immunePops.root, this.overlay.getChildIndex(this.fx.root));
    const frostHost: FrostBakeHost = {
      air: () => this.airLayer(),
      ground: () => this.debrisLayer(),
      krampus: () => this.bakeKrampus(),
      creep: (id) => {
        const view = this.views.get(id);
        return view ? { feet: { x: view.lastX, y: view.lastY }, top: view.top, lift: aimLift(view.snapshot ?? undefined) } : null;
      },
      tower: (id) => {
        const base = this.host.centreOf(id);
        const building = options.yard.buildings.find((each) => each.id === id);
        if (!base || !building) return null;
        return { base, top: { x: base.x, y: Math.min(building.worldY + BAR_OFFSET.y - 6, base.y - 50) } };
      },
      blinded: () => this.session.battle()?.blindedTowers?.() ?? [],
      towerPoints: () => (this.session.battle()?.towerSights?.() ?? []).map((one) => ({ id: one.id, x: one.x, y: one.y })),
      jolt: (tick, strength, life) => this.blastFx.jolt(tick, strength, life),
      auraRadius: (level) => krampusAuraRadius(level),
      classic: this.classic,
      // "Reduce effects" draws fewer bits, as the towers' effects do.
      low: this.effectsLow || this.juice === "reduced",
    };
    this.frostBake = new FrostBakeFx(KRAMPUS_ABILITY_SET, frostHost);
    this.breathJet = new BreathJetFx({
      air: () => this.airLayer(),
      caster: (id) => {
        const view = this.views.get(id);
        if (!view?.snapshot) return null;
        // The drawn cell (`sheet:column:row`) says which way he faces and which attack frame shows.
        const parts = view.cellKey.split(":");
        const column = Number(parts[1] ?? 0);
        const row = Number(parts[2] ?? -1);
        const attack = view.sheet?.animations.attack;
        const frame = attack && row >= attack.first && row < attack.first + attack.count ? row - attack.first : -1;
        return { feet: { x: view.lastX, y: view.lastY }, column, frame, level: view.snapshot.level, body: view.body };
      },
      target: (id) => {
        const view = this.views.get(id);
        return view ? { x: view.lastX, y: view.lastY - aimLift(view.snapshot ?? undefined) } : null;
      },
      classic: this.classic,
      low: this.effectsLow || this.juice === "reduced",
    });
    if (!this.classic) {
      // Modern: Take C for players; a dev build's picker may ask for another take, or the jet ("today").
      const take = breath3dPick();
      const host: Breath3dHost = {
      air: () => this.airLayer(),
      ground: () => this.debrisLayer(),
      depth: () => this.depth,
      caster: (id) => {
        const view = this.views.get(id);
        if (!view?.snapshot) return null;
        const parts = view.cellKey.split(":");
        const column = Number(parts[1] ?? 0);
        const row = Number(parts[2] ?? -1);
        const attack = view.sheet?.animations.attack;
        const frame = attack && row >= attack.first && row < attack.first + attack.count ? row - attack.first : -1;
        return { feet: { x: view.lastX, y: view.lastY }, column, frame, level: view.snapshot.level, body: view.body };
      },
      target: (id) => {
        const view = this.views.get(id);
        return view ? { x: view.lastX, y: view.lastY - aimLift(view.snapshot ?? undefined) } : null;
      },
      targetGround: (id) => {
        const view = this.views.get(id);
        return view ? { x: view.lastX, y: view.lastY } : null;
      },
      zFlyer: (id) => this.views.get(id)?.body.zIndex ?? null,
      classic: this.classic,
      low: this.effectsLow || this.juice === "reduced",
    };
      if (take === "c") {
        this.breath3d = new Breath3dFx(TAKE_C, host);
      } else if (import.meta.env.DEV && take !== "today") {
        // Takes A, B and D are dev-only: this import never reaches a production build.
        void import("./breath/breath3d").then(({ BREATH3D_TAKE_DEFS }) => {
          if (this.breath3dDisposed) return;
          this.breath3d = new Breath3dFx(BREATH3D_TAKE_DEFS[take], host);
          this.breath3d.preload();
        });
      }
    }
    this.iceShard = new IceShardFx({
      air: () => this.airLayer(),
      target: (id) => {
        const view = this.views.get(id);
        return view ? { x: view.lastX, y: view.lastY - aimLift(view.snapshot ?? undefined) } : null;
      },
      wanted: () => this.bakeKrampus().some((one) => one.level >= KRAMPUS_ICE_SHARDS_LEVEL),
      classic: this.classic,
      low: this.effectsLow || this.juice === "reduced",
    });
    this.frostAura = new FrostBakeFx(KRAMPUS_AURA_SET, frostHost);
    this.krampusSpikes = new KrampusSpikesFx({
      air: () => this.airLayer(),
      ground: () => this.debrisLayer(),
      depth: () => this.depth,
      feet: (id) => {
        const view = this.views.get(id);
        return view ? { x: view.lastX, y: view.lastY } : null;
      },
      target: (id) => {
        const view = this.views.get(id);
        return view ? { x: view.lastX, y: view.lastY - aimLift(view.snapshot ?? undefined) } : null;
      },
      zAt: (x, y) => creepZIndex(x, y, 0),
      zFlyer: (id) => this.views.get(id)?.body.zIndex ?? null,
      wanted: () => this.bakeKrampus().some((one) => one.level >= KRAMPUS_ICE_SHARDS_LEVEL),
      classic: this.classic,
      low: this.effectsLow || this.juice === "reduced",
    });

    // The building side (issues #64, #66, #67). The towers draw into the same
    // `fire` graphics the tracers used; the building bars go under the splats,
    // where the Flash overlay put them, below the projectiles.
    this.towerFx = new TowerFx(
      this.fire,
      towersOf(options.yard),
      {
        setAnimFrame: (id, layer, frame) => this.host.setAnimFrame(id, layer, frame),
        landed: (key, tick) => this.showReleased(this.ledger.land(key), tick),
        struck: (id, tick, dirX, dirY) => this.onStruck(id, tick, dirX, dirY),
        shellLayer: () => this.shells,
        nudge: (id, layer, dx, dy) => this.host.nudgeAnim?.(id, layer, dx, dy),
        showAnim: (id, layer, on) => this.host.showAnim?.(id, layer, on),
      },
      this.origin,
      {
        // `?juice=0` keeps the old look; "Reduce effects" or "Effects: low" draw fewer bits.
        look:
          this.juice === "off"
            ? "classic"
            : this.juice === "reduced" || (options.effectsQuality ?? effectsQuality()) === "low"
              ? "low"
              : "full",
        sparks: this.shotSparks,
        glow: this.shotGlow,
        shake: (tick, amp, life) => this.blastFx.jolt(tick, amp, life),
        ...(options.shotSheet ? { load: options.shotSheet } : {}),
      },
    );
    const originOf = new Map<number, Point>();
    for (const building of options.yard.buildings) {
      originOf.set(building.id, { x: building.worldX, y: building.worldY });
    }
    this.buildingBars = new BuildingBars(
      // No bar over a building the viewer cannot see: `centreOf` is null for
      // a concealed trap, whatever its saved health.
      (id) => (this.host.centreOf(id) ? (originOf.get(id) ?? null) : null),
      (id) => this.maxHpById.get(id),
    );
    this.effects.addChild(this.buildingBars.root);
    this.towerStatus = new TowerStatusIcons((id) => {
      const origin = this.host.centreOf(id) ? originOf.get(id) : undefined;
      return origin
        ? { x: origin.x + BAR_OFFSET.x + BAR_WIDTH / 2, y: origin.y + BAR_OFFSET.y }
        : null;
    });
    this.towerTop = (id) => {
      const origin = this.host.centreOf(id) ? originOf.get(id) : undefined;
      return origin ? { x: origin.x + BAR_OFFSET.x + BAR_WIDTH / 2, y: origin.y + BAR_OFFSET.y + 18 } : null;
    };
    this.effects.addChild(this.towerStatus.root);
    this.effects.addChild(this.trailFx.root);
    this.effects.addChild(this.tauntFx.root);
    this.effects.addChild(this.bubbleFx.root);
    this.effects.addChild(this.stoneFx.root);
    this.effects.addChild(this.abilityAir);
    // The blast over the bars; the splats it leaves come after, over it.
    this.effects.addChild(this.blastAir);

    // Once a frame, inside the render the scene already drives, after the
    // scene's own `session.advance`. The renderer comes with the call.
    this.effects.onRender = (renderer) => this.onRender(renderer);

    this.unsubscribe = this.session.subscribe(() => {
      this.damageDirty = true;
    });

    this.preloadRoster();

    // Flash's attack sounds, in both looks; fetched now, not with the game.
    const inferno = !this.session.raiding && combatKind(this.session.target) === "inferno";
    const play = options.playSound ?? playEffect;
    const siegeAlong = !inferno && this.session.target.roster.siege !== null;
    if (!options.playSound) preloadEffects(attackSoundsFor(inferno, siegeAlong));
    this.sounds = new AttackSounds({
      // Nothing sounds once the battle is put to rest: a skip to the end is silent.
      // At the battle's speed: 2x sounds like the 1x battle played faster.
      // Capped at 2x (`MAX_SOUND_PACE`): no voice limiter, so 4x would pile up.
      play: (effect, volume) => {
        if (!this.settled) play(effect, volume, Math.min(this.session.speed, MAX_SOUND_PACE));
      },
      inferno,
      building: (id) => buildingOf.get(id),
      creepOf: (id) => {
        const view = this.views.get(id);
        return view ? { monsterId: view.monsterId, friendly: view.snapshot?.friendly ?? false } : undefined;
      },
      jarred: (id) =>
        this.session.battle()?.siege().jars.some((jar) => jar.buildingId === id && jar.health !== null) ?? false,
      ...(options.random ? { random: options.random } : {}),
    });
    this.lootFx = new LootFx(
      {
        air: () => this.airLayer(),
        labels: () => this.overlay,
        building: (id) => buildingOf.get(id) ?? null,
        zoom: () => this.host.zoom ?? 1,
      },
      {
        // Flash's `param1 += 4` keys on the yard, not on who attacks it.
        inferno: combatKind(this.session.target) === "inferno",
        raided: this.session.raiding,
        classicFont: this.classic,
        reducedMotion: this.reducedMotion,
      },
    );
  }

  /**
   * Moves everything to match the battle right now. Called by the render
   * hook; public so a test, or a scene without a renderer, can drive it.
   */
  update(): void {
    if (this.destroyed) return;
    this.preloadScript();
    const battle = this.session.battle();
    if (!battle) return;
    // Skip to end (issue #362) draws nothing until the battle is over, and
    // then only the yard as it was left: none of what happened on the way.
    if (this.session.skipping) return;
    if (this.session.skipped && !this.settled) this.restAfterSkip(battle);
    if (this.session.raiding && !this.settled && this.raidCatchingUp(battle)) return;
    // A hit-stop holds the picture still; the battle runs on, and the next
    // frame after it catches up with everything it did meanwhile.
    if (this.now() < this.holdUntil) return;
    const tick = battle.tick;
    // The effects' clock: the battle's, and after the end the wall's.
    const shown = this.shownTick(tick);
    // The abilities' held pieces (a bubble, a target mark) are laid again each frame.
    this.abilityBits.begin();
    this.planBits.begin();

    if (!this.settled) {
      // Creeps the engine still has first, then this frame's events, and only
      // then the ones it dropped: a creep a held bullet killed must still have
      // its view when its death is read, to stay on screen until the bullet lands.
      const live = battle.creeps();
      const seen = this.syncCreeps(live, tick);
      // A stand-in battle (tests) may not draw frost areas.
      this.syncFrostAreas(battle.frostAreas?.() ?? [], tick);
      if (import.meta.env.DEV && sightRingsAsked()) this.drawSightRings(battle.towerSights?.() ?? []);
      // A champion's shot at a flyer opens its hold before the wound it dealt ({@link swingsFirst}).
      const events = swingsFirst(battle.recentEvents(this.lastEventTick), (hit) => this.flyerShotFor(hit) !== null);
      for (const event of events) {
        this.sounds.onEvent(event);
        this.lootFx.onEvent(event);
        this.onEvent(event);
      }
      this.lastEventTick = tick;
      this.settleGone(seen, tick, departuresOf(battle));

      this.towerFx.update(tick, (id) => this.views.get(id)?.snapshot ?? undefined, live);
      // On the shown clock: a killing shot that ended the attack still lands (the battle's clock stops).
      this.landFlyerShots(shown, tick);
      this.showReleased(this.ledger.expire(tick), tick);
      this.paintCreeps(tick);
      this.raiseFx.update(tick, (at, reach) => this.creepNear(at, reach), this.zombies());
      this.fell(tick);
      if (this.session.ended && !this.endWalked) this.walkOffAtEnd(shown);
      this.walkOff(shown);
    }
    // Once put to rest, what is left — splats, trap rings — fades out on the wall clock.
    this.drawSplats(this.settled ? shown : tick);
    this.drawBursts(this.settled ? shown : tick);
    // The shown clock, so a blast at the very end plays out and its shake
    // settles rather than standing still with the battle.
    this.blastFx.update(shown);
    this.fx.update(shown);
    this.fomorBolt?.update(shown);
    this.immunePops.update(shown);
    this.bombFx.update(shown);
    const siege = battle.siege();
    if (!this.settled) this.sounds.onSiege(siege, tick);
    this.siegeFx.update(siege, shown);
    this.lootFx.update(shown);
    this.showBombNumbers(shown);
    const marks = battle.abilityMarks?.();
    // Krampus's aura is a faint mist round him (frostAura below; owner, 28 Nov 2026:
    // "similar to Fomor's 'mist'"), with no mark on the towers it blinds;
    // a tower his blow froze wears the ice cube and an icy tint till it thaws.
    const frozen = battle.frozenTowers?.() ?? [];
    this.towerStatus.sync({
      weakened: battle.weakenedTowers(),
      slowed: battle.chilledTowers?.() ?? [],
      frozen,
      stunned: marks?.stunned ?? [],
      marked: marks?.marked ?? [],
    });
    this.syncFrozenTowers(frozen);
    this.rootsFx.update(this.settled || this.session.ended ? [] : battle.creeps(), shown);
    this.mist?.update(this.now() / 1000);
    this.drawCatapult(battle, shown);
    this.jamFx.update(marks?.jammed ?? [], shown, (id) => !this.lastDestroyed.includes(id));
    if (this.frostBake) {
      for (const view of this.views.values()) {
        if (isKrampus(view.monsterId) && view.quakeTick !== Number.NEGATIVE_INFINITY) {
          this.frostBake.stompStart(tick, view.id, view.quakeTick + QUAKE_STRIKE_FRAME);
        }
      }
      this.frostBake.update(shown);
    }
    this.breathJet?.update(shown);
    this.breath3d?.update(shown);
    this.iceShard?.update(shown);
    this.krampusSpikes?.update(shown);
    this.frostAura?.update(shown);
    this.drawTaunts(marks?.taunted ?? [], shown);
    this.drawTowerMarks(marks?.stunned ?? [], marks?.marked ?? [], shown);
    this.trailFx.update(shown);
    this.abilityBits.update(shown);
    this.planBits.update(shown);
    this.labFx?.update(shown);
    for (let index = this.pendingShakes.length - 1; index >= 0; index -= 1) {
      const shake = this.pendingShakes[index]!;
      if (shake.tick > shown) continue;
      this.blastFx.jolt(shake.tick, shake.amp, shake.life);
      this.pendingShakes.splice(index, 1);
    }

    if (this.shotsDue(battle, shown).length > 0) this.damageDirty = true;
    if (this.damageDirty) {
      this.damageDirty = false;
      const state = battle.state();
      // Before the health is shown, so a new bomb's damage is held from its first frame.
      this.noticeBombs(state.health, shown);
      this.noticeShots(battle, state.health, shown);
      this.lastHealth = state.health;
      this.lastDestroyed = state.destroyedIds;
      this.revealTraps(state.firedTraps, tick);
      const health = this.shownHealth(state.health);
      this.syncDamage(health);
      this.syncSmoke(health, shown);
      this.buildingBars.sync(health);
    }
  }

  /**
   * The tick the effects are drawn at. While the attack runs it is the
   * battle's own; once it has ended the battle clock stands still, and the
   * effects — a bomb's rain above all — go on at the speed the attack ran at
   * on the wall clock, so a winning bomb is seen to land (#148).
   */
  private shownTick(tick: number): number {
    // Every frame asks, so it reads the phase and speed alone rather than
    // building the session's whole summary.
    if (!this.session.ended) {
      this.endedAt = null;
      return tick;
    }
    const now = this.now();
    if (!this.endedAt) {
      this.endedAt = { tick, ms: now };
      // The blow that ended it, if a building fell to it: its last moments in
      // slow motion (feat/attack-juice-demo).
      this.slowEnd =
        this.juice === "full" &&
        !this.reducedMotion &&
        this.session.endedBy === "destroyed" &&
        tick - this.lastFellTick <= 8;
    }
    const wall = Math.max(0, now - this.endedAt.ms) / 1000;
    const since = this.slowEnd ? slowMoSeconds(wall) : wall;
    return this.endedAt.tick + Math.floor(since * TICKS_PER_SECOND * this.session.speed);
  }

  /**
   * Puts an ended battle to rest (#308). The engine stops on the tick the
   * battle ended, so its last frame — a champion mid-step, a laser mid-sweep,
   * a bullet in the air — would stand on screen behind the Baiter's report as
   * if the game had hung. Every creep goes, every gun stands down, shots in
   * the air go, and each building shows the engine's own health; splats,
   * smoke and numbers already made play out on the wall clock. Only the
   * Baiter's report asks for this (through `AttackPresentation.settle`): a
   * real attack's end screen is unchanged.
   */
  settle(): void {
    if (this.destroyed || this.settled) return;
    this.settled = true;
    for (const view of this.views.values()) this.release(view);
    this.views.clear();
    for (const leaver of this.leavers.values()) this.release(leaver.view);
    this.leavers.clear();
    for (const view of this.felled.values()) this.release(view);
    this.felled.clear();
    this.ledger.clear();
    this.flyerShots.length = 0;
    this.breathJet?.clear();
    this.breath3d?.clear();
    this.iceShard?.clear();
    this.krampusSpikes?.clear();
    this.fomorBolt?.clear();
    this.heldBuildingHp.clear();
    this.lastJump.clear();
    this.towerFx.standDown();
    this.fx.dropProjectiles();
    this.damageDirty = true;
  }

  /**
   * The end of a playback that skipped to it (issue #362): every event on the
   * way is taken as seen, so no bomb rains and no shot plays after the fact,
   * and the battle is put to rest ({@link settle}), with each building at the
   * engine's own health. Nobody walks off: the yard is shown as it was left.
   */
  /**
   * A raid's playback back from a hidden tab (owner, 30 Nov 2026): the
   * battle ran on without a frame (`battleWallClock.ts`), so the layer last
   * drew it seconds or minutes ago, and the engine has let go of all but the
   * last {@link VISUAL_MEMORY_TICKS} of what happened meanwhile. Replayed,
   * that tail would come as one burst of shots, numbers and sounds, and the
   * raiders that died unseen would get up and walk off (`settleGone` takes a
   * creep gone with no death read for one that left alive).
   *
   * So while the session is still running a gap it was handed at once (a
   * frozen tab, `AttackSession.catchingUp`) the layer draws nothing, for at
   * most {@link RAID_QUIET_MAX_MS}; and whenever more than that many ticks
   * went undrawn it picks the battle up as it stands ({@link pickUpRaid}),
   * or, if the raid ended meanwhile, shows it at rest as a skip to its end
   * does. A frame-by-frame raid never comes near either.
   *
   * Returns whether this frame draws nothing.
   */
  private raidCatchingUp(battle: Battle): boolean {
    if (this.session.catchingUp) {
      this.raidQuietSince ??= this.now();
      if (this.now() - this.raidQuietSince < RAID_QUIET_MAX_MS) return true;
    } else {
      this.raidQuietSince = null;
    }
    if (battle.tick - this.lastEventTick <= VISUAL_MEMORY_TICKS) return false;
    if (this.session.ended) {
      // No puff, blast or trap going off for what nobody saw.
      this.quietTraps(battle);
      this.smokePrimed = false;
      this.restAfterSkip(battle);
    } else {
      this.pickUpRaid(battle);
    }
    return false;
  }

  /**
   * Picks a raid's battle up where it now stands, with nothing of the way
   * there played: the raiders the engine no longer has go without a splat or
   * a walk, the rest are drawn where they are now, shots in the air and held
   * damage go, every event so far counts as seen, and the buildings take
   * their health as it is now without a puff or a sound for a fall nobody saw.
   */
  private pickUpRaid(battle: Battle): void {
    const live = new Map(battle.creeps().map((creep) => [creep.id, creep] as const));
    for (const [id, view] of this.views) {
      const creep = live.get(id);
      // Health it got back unseen is no heal to show.
      if (creep) {
        view.lastHp = creep.hp;
        continue;
      }
      this.views.delete(id);
      this.release(view);
    }
    for (const leaver of this.leavers.values()) this.release(leaver.view);
    this.leavers.clear();
    for (const view of this.felled.values()) this.release(view);
    this.felled.clear();
    this.died.clear();
    this.ledger.clear();
    this.flyerShots.length = 0;
    this.breathJet?.clear();
    this.breath3d?.clear();
    this.iceShard?.clear();
    this.krampusSpikes?.clear();
    this.fomorBolt?.clear();
    this.heldBuildingHp.clear();
    this.lastJump.clear();
    this.fx.dropProjectiles();
    this.eventsSeen = this.session.flingLog().events.length;
    this.shotsSeen += this.shotsDue(battle, battle.tick).length;
    this.lastEventTick = battle.tick;
    this.quietTraps(battle);
    this.smokePrimed = false;
    this.damageDirty = true;
  }

  /** The traps that went off unseen, shown gone off without a blast or a sound ({@link revealTraps}). */
  private quietTraps(battle: Battle): void {
    this.revealTraps(battle.state().firedTraps, battle.tick, true);
  }

  private restAfterSkip(battle: Battle): void {
    this.eventsSeen = this.session.flingLog().events.length;
    this.shotsSeen += this.shotsDue(battle, battle.tick).length;
    this.lastEventTick = battle.tick;
    this.heldBombHp.clear();
    this.rains.clear();
    this.endWalked = true;
    this.settle();
  }

  /** Whether {@link settle} has put the battle to rest. */
  get isSettled(): boolean {
    return this.settled;
  }

  /**
   * Whether a bomb is still coming down, or has been fired and not yet drawn:
   * the end panel waits while this is true (#148).
   */
  get settling(): boolean {
    // A playback that skipped to its end has nothing left to play out (#362).
    if (this.destroyed || this.session.skipped) return false;
    if (this.bombFx.airborne > 0) return true;
    const events = this.session.flingLog().events;
    for (let index = this.eventsSeen; index < events.length; index += 1) {
      if (events[index]?.kind === "bomb") return true;
    }
    return this.finishing || this.walkingOff();
  }

  /**
   * Whether the blow that ended the attack is still playing in slow motion
   * (feat/attack-juice-demo). Just after the end it answers yes until the
   * first frames have seen whether a building fell to it; the Baiter's report
   * and the end panel wait for it.
   */
  get finishing(): boolean {
    if (this.destroyed || this.juice !== "full" || this.reducedMotion || !this.session.ended) return false;
    if (!this.endedAt) return true;
    const wall = (this.now() - this.endedAt.ms) / 1000;
    return this.slowEnd ? wall < SLOW_MO_SECONDS + SLOW_MO_EASE_SECONDS : wall < 0.2;
  }

  /**
   * Whether the monsters of an ended attack are still walking off, or in the
   * short pause after them: the end panel waits for it. The wait is one
   * walk-off long however many walk, since they all set off together; a
   * Retreat the player chose does not wait at all, the walk plays behind the
   * panel. Asked before the frame that sends them walking, it answers for
   * the attackers still standing.
   */
  private walkingOff(): boolean {
    const reason = this.session.endedBy;
    if (this.settled || reason === null || reason === "retreat" || reason === "left") return false;
    const battle = this.session.battle();
    if (!battle) return false;
    if (!this.endWalked) {
      for (const view of this.views.values()) if (this.walksOffAtEnd(view)) return true;
    }
    return this.shownTick(battle.tick) < this.walkOffUntil;
  }

  /** How many creeps are walking off right now. */
  get walkingOffCount(): number {
    return this.leavers.size;
  }

  /**
   * The damage percentage the screen shows for the battle as it stands: the
   * engine's health with what the bombs' particles and the creeps' fireballs
   * have not brought down yet put back (#148). Never above the engine's.
   */
  shownDamage(): number {
    const battle = this.session.battle();
    if (this.destroyed || !battle) return 0;
    const state = battle.state();
    // A skipped playback shows the engine's figure: nothing on the way was drawn.
    if (this.session.skipping || this.session.skipped) {
      return this.session.damageFor(state.health, state.firedTraps);
    }
    // A bomb fired since the last frame is held back now, not a frame late:
    // the scene reads this the moment the session says the bomb went in.
    if (this.eventsSeen < this.session.flingLog().events.length) {
      this.noticeBombs(state.health, this.shownTick(battle.tick));
      this.lastHealth = state.health;
      this.lastDestroyed = state.destroyedIds;
    }
    return this.session.damageFor(this.shownHealth(state.health), state.firedTraps);
  }

  /** How many creeps have a sprite right now, walkers included. */
  get creepCount(): number {
    return this.views.size + this.leavers.size + this.felled.size;
  }

  /** The projectiles, smoke and damage numbers, for a test or the dev hook to read. */
  get creepEffects(): CreepFx {
    return this.fx;
  }

  /** The champions' immune pops, for a test or the dev hook to read. */
  get immuneEffects(): ImmunePops {
    return this.immunePops;
  }

  /** The towers' guns and bullets, for a test or the dev hook to read. */
  get towerEffects(): TowerFx {
    return this.towerFx;
  }

  /** The health bar a creep shows right now, 0 to 1, or null with no sprite. */
  shownHealthOf(id: number): number | null {
    const view = this.views.get(id);
    return view ? this.shownFraction(view) : null;
  }

  /**
   * How a creep's body and bar are drawn right now, for a test or the dev
   * hook, a creep a heavy round killed included; null with no sprite. `glint`
   * is the strike's flash over the body, 0 when there is none.
   */
  bodyOf(id: number): {
    readonly alpha: number;
    readonly barAlpha: number;
    readonly y: number;
    readonly glint: number;
    readonly felled: boolean;
    /** A zombie's saturation, 1 to 0 as it greys; 1 for any other creep. */
    readonly saturation: number;
  } | null {
    const view = this.views.get(id) ?? this.felled.get(id);
    if (!view) return null;
    const grey = this.zombieFilters.get(id);
    return {
      alpha: view.body.alpha,
      barAlpha: view.barBack.alpha,
      y: view.body.y,
      glint: view.glint?.visible ? view.glint.alpha : 0,
      felled: this.felled.has(id),
      // The red row's red weight less the grey's share of red is the saturation.
      saturation: grey ? (grey.matrix[0] ?? 1) - (grey.matrix[5] ?? 0) : 1,
    };
  }

  /** Rezghul's orbs and the clods of its rises, for tests. */
  get raiseEffects(): RaiseFx {
    return this.raiseFx;
  }

  /** Splats, dirt and gibs still fading on the ground, for tests. */
  get splatCount(): number {
    return this.splats.length;
  }

  /** Tower shots whose wounds still wait for their bullets (#77). */
  get heldShots(): number {
    return this.ledger.heldShots;
  }

  /** The bomb rain, for a test or the dev hook to read (#87). */
  get bombEffects(): BombFx {
    return this.bombFx;
  }

  /** Building health bombs have taken that the screen does not show yet. */
  heldBombDamage(id: number): number {
    return this.heldBombHp.get(id) ?? 0;
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    this.unsubscribe();
    this.effects.onRender = null;
    // A tower Krampus froze thaws with the fight, so the yard never keeps it icy blue (B10-29).
    for (const id of this.frozenShown) this.host.frostBuilding?.(id, false);
    this.frozenShown.clear();

    for (const view of [...this.views.values(), ...this.pool]) this.dispose(view);
    for (const leaver of this.leavers.values()) this.dispose(leaver.view);
    for (const view of this.felled.values()) this.dispose(view);
    this.views.clear();
    this.leavers.clear();
    this.felled.clear();
    this.pool.length = 0;

    for (const splat of this.splats) {
      splat.disc.destroy();
      for (const gib of splat.gibs) gib.sprite.destroy();
    }
    this.splats.length = 0;
    this.ringFx.destroy();
    this.frostAreas?.destroy();
    this.sightRings?.destroy();
    this.sightRings = null;
    this.frostAreas = null;
    for (const sprite of this.gibPool) sprite.destroy();
    this.gibPool.length = 0;

    this.towerFx.destroy();
    this.buildingBars.destroy();
    this.towerStatus.destroy();
    this.bubbleFx.destroy();
    this.stoneFx.destroy();
    this.tauntFx.destroy();
    this.trailFx.destroy();
    this.abilityBits.destroy();
    this.planBits.destroy();
    this.labFx?.destroy();
    for (const filter of this.stoneFilters.values()) filter.destroy();
    this.stoneFilters.clear();
    for (const burst of this.bursts) burst.ring.destroy();
    this.bursts.length = 0;
    for (const scorch of this.scorches) scorch.destroy();
    this.scorches.length = 0;
    this.blastFx.destroy();
    this.frostBake?.destroy();
    this.breath3dDisposed = true;
    this.breathJet?.destroy();
    this.breath3d?.destroy();
    this.breath3d = null;
    this.iceShard?.destroy();
    this.krampusSpikes?.destroy();
    this.fomorBolt?.destroy();
    this.frostAura?.destroy();
    this.raiseFx.destroy();
    for (const filter of this.zombieFilters.values()) filter.destroy();
    this.zombieFilters.clear();
    this.risen.clear();
    this.ledger.clear();
    this.flyerShots.length = 0;
    this.breathJet?.clear();
    this.iceShard?.clear();
    this.krampusSpikes?.clear();
    this.fomorBolt?.clear();
    this.heldBuildingHp.clear();
    this.lastJump.clear();
    this.fx.destroy();
    this.immunePops.destroy();
    this.overlay.removeChild(this.immunePops.root);
    this.immunePops.root.destroy({ children: true });
    this.bombFx.destroy();
    this.jamFx.destroy();
    this.rootsFx.destroy();
    this.catapultFx?.destroy();
    this.mist?.destroy();
    this.siegeFx.destroy();
    this.lootFx.destroy();
    this.heldBombHp.clear();
    this.rains.clear();
    this.bombNumbers.clear();
    for (const layer of [this.air, this.debris]) {
      layer?.parent?.removeChild(layer);
      layer?.destroy({ children: true });
    }

    // Only what this added: the overlay and the sorted container are the
    // scene's and the renderer's, and keep their other children.
    for (const layer of [this.effects, this.fire, this.shells, this.shotGlow, this.shotSparks, this.bars]) {
      this.overlay.removeChild(layer);
      layer.destroy({ children: true });
    }
    this.textures.destroy();
    this.giantTextures?.destroy();
    // The fight is gone: what its sheets still had waiting is not fetched.
    this.sheetQueue?.dropWaiting();
  }

  /* ── Frame ──────────────────────────────────────────────────────────── */

  private onRender(renderer: Renderer): void {
    if (!this.limitRead) {
      this.limitRead = true;
      const limit = gpuTextureLimit(renderer);
      if (limit !== null) this.textures.setMaxTextureSize(limit);
    }
    this.update();
  }

  /**
   * Starts the sheets of every monster a played-back script will bring on,
   * once per script: a raid's (and the Trojan Horse's) raiders are in no
   * roster, so `preloadRoster` cannot know them. Their small stand-in copies
   * too: a raid's first wave lands at once, and on a slow line the full
   * paintings take far longer than the stand-ins (the raid warning has
   * usually fetched both already, `raidSheets.ts`).
   */
  private preloadScript(): void {
    const stamp = this.session.scriptStamp;
    if (stamp === this.scriptSeen) return;
    this.scriptSeen = stamp;
    for (const id of this.session.scriptedMonsters()) {
      // A script brings on the attacking side (a raid's waves, a replay's flings).
      const sheet = spriteFor(id, this.session.levels[id] ?? 1, creepSkin(this.session.skins, id, false));
      if (sheet) this.textures.preload(sheet, true);
      if (id === DAVE_ID) this.textures.preload(ROCKET_SHEET);
      if (id === GOBBARD_ID) this.textures.preload(GOBBARD_BLOB_SHEET);
    }
  }

  /** Starts the sheets the attacker could send, so the first drop is not blank. */
  private preloadRoster(): void {
    const roster = this.session.target.roster;
    for (const id of Object.keys(roster.monsters)) {
      const sheet = spriteFor(id, this.session.levels[id] ?? 1);
      if (sheet) this.textures.preload(sheet);
    }
    // A ranked D.A.V.E. fires rockets; a bunker's D.A.V.E. is caught below.
    if (DAVE_ID in roster.monsters) this.textures.preload(ROCKET_SHEET);
    if (GOBBARD_ID in roster.monsters) this.textures.preload(GOBBARD_BLOB_SHEET);
    for (const champion of roster.champions) {
      const sheet = spriteFor(`G${champion.t}`, champion.l);
      if (sheet) this.textures.preload(sheet);
      // Korath's Breath of Fire jet, so his first breath is painted; Krampus's ice spikes, so his first shard is.
      if (`G${champion.t}` === KORATH_ID) {
        this.preloadBreath();
      }
      if (isKrampus(`G${champion.t}`) && champion.l >= KRAMPUS_ICE_SHARDS_LEVEL) this.krampusSpikes?.preload();
    }
    // And the defence's, so a bunker's monsters and the caged champions come
    // out drawn rather than as markers while their sheets arrive (#195, #310).
    const defence = parseDefenderForces(this.session.attackLoad()?.defenderforces);
    // The Spurtz a Spurtz Cannon hatches (issue #313), at the level the
    // battle gives it.
    if (this.yard.buildings.some((building) => isSpurtzCannon(building.type))) {
      const sheet = spriteFor("IC1", battleDefence(defence).defenderLevels?.IC1 ?? 1);
      if (sheet) this.textures.preload(sheet);
    }
    if (!defence) return;
    for (const garrison of Object.values(defence.bunkers)) {
      for (const id of Object.keys(garrison)) {
        const sheet = spriteFor(id, defence.defenderLevels[id] ?? 1, creepSkin(this.session.skins, id, true));
        if (sheet) this.textures.preload(sheet);
        if (id === DAVE_ID) this.textures.preload(ROCKET_SHEET);
      }
    }
    for (const caged of defence.defenderChampions) {
      const sheet = spriteFor(`G${caged.t}`, caged.l);
      if (sheet) this.textures.preload(sheet);
      if (`G${caged.t}` === KORATH_ID) {
        this.preloadBreath();
      }
      if (isKrampus(`G${caged.t}`) && caged.l >= KRAMPUS_ICE_SHARDS_LEVEL) this.krampusSpikes?.preload();
    }
  }

  /* ── Creeps ─────────────────────────────────────────────────────────── */

  /** DEV only: a white ring at each tower's reach, and a cyan one at its sight when Krampus's aura cuts it. */
  private drawSightRings(sights: readonly { x: number; y: number; range: number; sight: number }[]): void {
    if (!this.sightRings) {
      this.sightRings = new Graphics();
      this.sightRings.eventMode = "none";
      (this.host.groundShadowLayer?.() ?? this.effects).addChild(this.sightRings);
    }
    const rings = this.sightRings.clear();
    for (const one of sights) {
      const at = groundWorld(one.x, one.y, this.origin);
      const reach = auraEllipse(one.range);
      rings.ellipse(at.x, at.y, reach.rx, reach.ry).stroke({ width: 2, color: 0xffffff, alpha: 0.55 });
      if (one.sight < one.range) {
        const seen = auraEllipse(one.sight);
        rings.ellipse(at.x, at.y, seen.rx, seen.ry).stroke({ width: 3, color: 0x7fe8ff, alpha: 0.95 });
      }
    }
  }

  /** The towers drawn frozen now, so a thaw puts exactly those back. */
  private readonly frozenShown = new Set<number>();

  /** Tints each tower Krampus froze icy blue, and puts back each that thawed or fell. */
  private syncFrozenTowers(frozen: readonly number[]): void {
    if (frozen.length === 0 && this.frozenShown.size === 0) return;
    const now = new Set(frozen);
    for (const id of this.frozenShown) {
      if (now.has(id)) continue;
      this.frozenShown.delete(id);
      this.host.frostBuilding?.(id, false);
    }
    for (const id of now) {
      if (this.frozenShown.has(id)) continue;
      this.frozenShown.add(id);
      this.host.frostBuilding?.(id, true);
    }
  }

  /** Frost Eye-ras' frost areas on the ground, made the first time one bursts. */
  private syncFrostAreas(areas: readonly FrostArea[], tick: number): void {
    if (!this.frostAreas) {
      if (areas.length === 0) return;
      this.frostAreas = new FrostAreaFx((ix, iy) => groundWorld(ix, iy, this.origin));
      (this.host.groundShadowLayer?.() ?? this.effects).addChild(this.frostAreas.root);
    }
    this.frostAreas.update(areas, tick);
  }

  /** Places every creep the engine has; returns their ids. */
  private syncCreeps(creeps: readonly CreepSnapshot[], tick: number): Set<number> {
    const seen = new Set<number>();
    this.frameCreeps.clear();
    for (const creep of creeps) this.frameCreeps.set(creep.id, creep);
    for (const creep of creeps) {
      // An ended battle still lists the attackers it froze; theirs walk off.
      if (this.departed.has(creep.id)) continue;
      seen.add(creep.id);
      let view = this.views.get(creep.id);
      if (!view) {
        view = this.acquire(creep, tick);
        this.views.set(creep.id, view);
        this.labFx?.prepare(creep.monsterId, creep.rank ?? 0);
        if (creep.monsterId === FOMOR_ID) this.fomorBolt?.prepare();
      }
      this.place(view, creep, tick);
    }
    return seen;
  }

  /**
   * The views of creeps the engine no longer has: kept standing where they
   * were last seen while a bullet is still on its way to them (#77). An
   * attacker that left alive (nothing left to attack, or its champion
   * called back) walks off; the rest are let go. One that died between two
   * frames, its death gone from the events, is told apart by the battle's
   * kept departures (bug #110, `attackerDepartures.ts`).
   */
  private settleGone(seen: ReadonlySet<number>, tick: number, departures: AttackerDepartures | null): void {
    if (seen.size === this.views.size) return;
    for (const [id, view] of this.views) {
      if (seen.has(id)) continue;
      if (view.snapshot && this.ledger.holds(id)) {
        this.place(view, view.snapshot, tick);
        continue;
      }
      this.views.delete(id);
      const creep = view.snapshot;
      if (creep && !creep.friendly && creep.hp > 0 && !this.died.has(id)) {
        // Bug #110: one that died while no frame was drawn (its death already
        // out of the events' memory) is shown dying, not walked off.
        const death = departures?.deathOf(id);
        if (death) {
          this.showUnseenDeath(death, tick);
          this.letGo(view, tick);
          continue;
        }
        this.startWalkOff(view, creep, this.shownTick(tick));
        continue;
      }
      this.died.delete(id);
      this.letGo(view, tick);
    }
  }

  /* ── Walking off ────────────────────────────────────────────────────── */

  /** Whether a creep still standing when the attack ends walks off: any living attacker. */
  private walksOffAtEnd(view: CreepView): boolean {
    const creep = view.snapshot;
    return creep !== null && !creep.friendly && creep.hp > 0 && !this.ledger.holdsDeath(view.id);
  }

  /**
   * Sends the attackers the ended battle froze walking off, rather than
   * leaving them standing under the end panel. Nothing walks for a player
   * leaving the screen, which tears the layer down anyway.
   */
  private walkOffAtEnd(shown: number): void {
    this.endWalked = true;
    if (this.session.endedBy === "left") return;
    for (const [id, view] of this.views) {
      if (!this.walksOffAtEnd(view) || !view.snapshot) continue;
      this.views.delete(id);
      this.startWalkOff(view, view.snapshot, shown);
    }
  }

  private startWalkOff(view: CreepView, creep: CreepSnapshot, shown: number): void {
    const bounds = this.yard.bounds;
    const plan = planWalkOff(
      creep.ix,
      creep.iy,
      creep.flying,
      shown,
      bounds.yardWidth / 2,
      bounds.yardHeight / 2,
    );
    this.departed.add(view.id);
    // Walking off, it is only walking: the stone surface (painted per frame for live views) goes.
    if (view.stoneCoat) view.stoneCoat.root.visible = false;
    this.leavers.set(view.id, { view, plan });
    this.walkOffUntil = Math.max(this.walkOffUntil, shown + WALK_OFF_TICKS + WALK_OFF_PAUSE_TICKS);
    // Whatever it was doing, it is only walking now: no hurt tint, no badges.
    view.body.tint = view.baseTint;
    view.status.hide();
  }

  /** Moves and fades every walker; one that is done goes back to the pool. */
  private walkOff(shown: number): void {
    for (const [id, { view, plan }] of this.leavers) {
      const frame = walkOffAt(plan, shown, this.reducedMotion);
      if (frame.done || !view.snapshot) {
        this.leavers.delete(id);
        this.release(view);
        continue;
      }
      const walking: CreepSnapshot = {
        ...view.snapshot,
        ix: frame.ix,
        iy: frame.iy,
        state: "walking",
        targetBuilding: -1,
        targetCreep: -1,
        burrowed: false,
      };
      this.place(view, walking, shown);
      if (frame.climb > 0) {
        view.body.y = Math.round(view.body.y - frame.climb);
        view.barBack.y = Math.round(view.barBack.y - frame.climb);
        view.barFront.y = view.barBack.y;
      }
      view.body.alpha = frame.alpha;
      view.barBack.alpha = frame.alpha;
      view.barFront.alpha = frame.alpha;
      if (view.shadow) view.shadow.alpha = SHADOW_ALPHA * frame.alpha;
    }
  }

  /** A creep's health bar, 0 to 1: the engine's health plus what is still held. */
  private shownFraction(view: CreepView): number {
    const creep = view.snapshot;
    if (!creep || creep.maxHp <= 0) return 0;
    const engineHp = this.ledger.holdsDeath(view.id) ? 0 : creep.hp;
    const shown = Math.min(creep.maxHp, engineHp + this.ledger.heldAmount(view.id));
    return Math.max(0, Math.min(1, shown / creep.maxHp));
  }

  /** Bars and hurt tints, once this frame's bullets have landed. */
  private paintCreeps(tick: number): void {
    const bubbles: BubbleAt[] = [];
    const stones: StoneAt[] = [];
    const painted = this.painter.ready;
    for (const view of this.views.values()) {
      const shield = view.snapshot?.shield ?? 0;
      const alive = !this.died.has(view.id);
      const stone = view.snapshot?.stone === true && alive;
      if (painted) {
        this.paintAbilityStates(view, tick, shield > 0 && alive, stone);
        // Low effects draw no stone surface: the cracks over the grey stand in for it.
        if (stone && this.abilityBits.lowEffects) stones.push({ id: view.id, x: view.lastX, y: view.lastY, top: view.top });
      } else {
        if (shield > 0 && alive) bubbles.push({ x: view.lastX, y: view.lastY, top: view.top, shield });
        if (stone) stones.push({ id: view.id, x: view.lastX, y: view.lastY, top: view.top });
      }
      this.paintStone(view, stone);
      const bar = barOf(view.snapshot);
      view.barFront.width = Math.max(0, bar.width * this.shownFraction(view));
      view.body.tint =
        tick - view.hurtTick < HURT_TICKS
          ? HURT_TINT
          : view.baseTint === 0xffffff
            ? abilityTint(view.snapshot)
            : view.baseTint;
      this.paintMoves(view, tick);
      this.paintGlint(view, tick);
      this.paintZombie(view, tick);
    }
    this.bubbleFx.draw(bubbles);
    this.stoneFx.draw(stones);
  }

  /**
   * The states the abilities leave on a creep, painted (owner, desk card
   * mm-abilities2): Gorgo's stone surface and its crumbling, a Bubble and its
   * pop, a stunned creep's stars, an acid-marked one's drips.
   */
  private paintAbilityStates(view: CreepView, tick: number, bubbled: boolean, stone: boolean): void {
    const id = view.id;
    const snapshot = view.snapshot;
    const marked = snapshot?.stunned || snapshot?.marked;
    if (!bubbled && !stone && !marked && !this.wasStone.has(id) && !this.wasBubbled.has(id)) {
      if (view.stoneCoat) view.stoneCoat.root.visible = false;
      return;
    }
    const place = this.placeOf(id);
    this.paintStoneCoat(view, stone && place !== null);
    if (stone) this.wasStone.add(id);
    else if (this.wasStone.delete(id) && place) this.painter.stoneCrumble(tick, place, tick * 13 + id);
    if (!place) return;
    if (bubbled) {
      this.wasBubbled.add(id);
      this.painter.bubbleOn(tick, place, id);
    } else if (this.wasBubbled.delete(id)) {
      this.painter.bubblePop(tick, place);
    }
    if (snapshot?.stunned) this.painter.dizzy(tick, { x: place.x, y: place.top - 4 }, id);
    if (snapshot?.marked) this.painter.acidOn(tick, { x: place.mid.x, y: place.mid.y - 6 }, id);
  }

  /**
   * Gorgo's stone surface while Stone Skin lasts: the painted stone repeated
   * over his body, cut to his shape by his own picture as a mask, over the
   * grey. Low effects keep just the grey.
   */
  private paintStoneCoat(view: CreepView, on: boolean): void {
    if (!on || this.abilityBits.lowEffects || !view.sheet) {
      if (view.stoneCoat) view.stoneCoat.root.visible = false;
      return;
    }
    let coat = view.stoneCoat;
    if (!coat) {
      const tiles = this.abilityBits.stoneTiles();
      if (!tiles) return;
      const mask = new Sprite(view.body.texture);
      mask.eventMode = "none";
      const root = new Container();
      root.eventMode = "none";
      root.addChild(mask, tiles);
      tiles.mask = mask;
      tiles.alpha = this.classic ? 0.55 : 0.65;
      this.depth.addChild(root);
      coat = { root, tiles, mask };
      view.stoneCoat = coat;
    }
    const body = view.body;
    coat.mask.texture = body.texture;
    coat.mask.anchor.copyFrom(body.anchor);
    coat.mask.position.copyFrom(body.position);
    coat.mask.scale.copyFrom(body.scale);
    const width = body.texture.width * Math.abs(body.scale.x);
    const height = body.texture.height * Math.abs(body.scale.y);
    coat.tiles.position.set(Math.min(body.x, body.x + body.texture.width * body.scale.x), body.y);
    coat.tiles.width = width;
    coat.tiles.height = height;
    // The stone stays put on him as he moves: its repeat follows his body.
    coat.tiles.tileScale.set(0.32);
    coat.root.zIndex = body.zIndex + 0.4;
    coat.root.alpha = body.alpha;
    coat.root.visible = body.visible;
  }

  /**
   * Gorgo's Stone Skin (lead's vet, 27 Nov 2026): his body goes grey while it
   * lasts, a colour-matrix filter as a zombie's, and back to colour after.
   */
  private paintStone(view: CreepView, stone: boolean): void {
    const filter = this.stoneFilters.get(view.id);
    if (stone && !filter && !this.zombieFilters.has(view.id)) {
      const grey = new ColorMatrixFilter();
      grey.matrix = saturationMatrix(0.08);
      this.stoneFilters.set(view.id, grey);
      view.body.filters = [grey];
    } else if (!stone && filter) {
      view.body.filters = null;
      filter.destroy();
      this.stoneFilters.delete(view.id);
    }
  }

  /**
   * Chest Pound's holds: Codex's mark over each held tower once its sheet is
   * in; until then (or if it never loads), today's painted beads, or a line
   * from each tower to its Gorgo.
   */
  private drawTaunts(taunted: readonly { readonly tower: number; readonly by: number }[], tick: number): void {
    if (this.planPlayer.ready) {
      this.drawPlanHolds(taunted, tick);
      this.tauntFx.draw([], tick);
      return;
    }
    const lines: TauntAt[] = [];
    const painted = this.painter.ready;
    for (const { tower, by } of taunted) {
      const from = this.towerTop(tower);
      const gorgo = this.views.get(by);
      if (!from || !gorgo || this.died.has(by)) continue;
      const to = { x: gorgo.lastX, y: (gorgo.lastY + gorgo.top) / 2 };
      if (painted) this.painter.taunt(tick, { x: from.x, y: from.y - 10 }, to, tower);
      else lines.push({ from, to });
    }
    this.tauntFx.draw(lines, tick);
  }

  /** Codex's Chest Pound holds: `on_each` as a tower is caught, `held` while it is. */
  private drawPlanHolds(taunted: readonly { readonly tower: number; readonly by: number }[], tick: number): void {
    const player = this.planPlayer;
    const plan = player.plan("chestPound");
    for (const hold of this.planHolds.values()) hold.seen = false;
    for (const { tower, by } of taunted) {
      // A fallen Gorgo holds nothing: his marks fade as a hold that ended (B10-16).
      if (this.died.has(by)) continue;
      const known = this.planHolds.get(tower);
      if (known && known.ended < 0) {
        known.seen = true;
        continue;
      }
      this.planHolds.set(tower, { since: tick, by, ended: -1, seen: true });
      const anchors = this.towerAnchors(tower, by);
      if (anchors && plan) player.play(tick, plan.on_each, anchors, this.planReach.get(by) ?? 500, tick * 13 + tower);
    }
    const holds: HeldAt[] = [];
    for (const [tower, hold] of this.planHolds) {
      if (!hold.seen && hold.ended < 0) hold.ended = tick;
      const ended = hold.ended < 0 ? -1 : tick - hold.ended;
      if (ended > 40) {
        this.planHolds.delete(tower);
        continue;
      }
      const anchors = this.towerAnchors(tower, hold.by);
      if (anchors) holds.push({ key: tower, since: hold.since, ended, anchors });
    }
    if (plan) player.held(tick, plan.held, holds, 500);
  }

  /** A held tower's anchors for the plan: its middle and top, and its Gorgo. */
  private towerAnchors(tower: number, by: number): Anchors | null {
    const top = this.towerTop(tower);
    const middle = this.host.centreOf(tower);
    if (!top || !middle) return null;
    const gorgo = () => this.placeOf(by);
    const place = gorgo();
    const caster = place ? casterAnchors(place, gorgo) : {};
    return {
      ...caster,
      tower: { at: { x: middle.x, y: middle.y - 20 }, follow: null },
      tower_top: { at: { x: top.x, y: top.y - 10 }, follow: null },
    };
  }

  /** Chest Pound went off: Codex's pieces, shake and squash (the word stays). */
  private playPlan(event: Extract<BattleVisualEvent, { kind: "ability" }>, ground: Point): void {
    const player = this.planPlayer;
    const plan = player.plan(event.ability);
    if (!plan) return;
    const id = event.creepId;
    const follow = () => this.placeOf(id);
    const place = follow() ?? { ...ground, top: ground.y - BODY_HEIGHT, mid: { x: ground.x, y: ground.y - BODY_HEIGHT / 2 } };
    // "reach" in a plan: the circle's diameter, as a piece's visible width (`PlanPlayer.fitted`).
    const reach = event.radius > 0 ? event.radius * 2 : 500;
    this.planReach.set(id, reach);
    player.play(event.tick, plan.pieces, casterAnchors(place, follow), reach, event.tick * 31 + id);
    if (plan.shake && !this.classic) {
      const start = Math.round(((plan.shake.start_ms ?? 0) * 80) / 1000);
      const life = Math.max(1, Math.round(((plan.shake.duration_ms ?? 200) * 80) / 1000));
      const amp = Math.min(6, plan.shake.strength_px ?? 3);
      if (start <= 0) this.blastFx.jolt(event.tick, amp, life);
      else this.pendingShakes.push({ tick: event.tick + start, amp, life });
    }
    const pulse = bodyPulseOf(event.tick, plan.body);
    if (pulse) this.bodyPulses.set(id, pulse);
  }

  /** The plan's squash on a creep's body at `tick`, or none. */
  private pulseOn(id: number, tick: number): { x: number; y: number } {
    const pulse = this.bodyPulses.get(id);
    if (!pulse || this.reducedMotion) return { x: 1, y: 1 };
    const scale = pulseScale(pulse, tick);
    if (!scale) {
      this.bodyPulses.delete(id);
      return { x: 1, y: 1 };
    }
    return scale;
  }

  /**
   * A Rezghul's zombie greys over its first second (`Zombiefy.as:34`): a
   * colour-matrix filter on its body, as Flash's on its graphic. One raised
   * while the battle was skipped, or before this layer saw it rise, is grey
   * at once.
   */
  private paintZombie(view: CreepView, tick: number): void {
    if (view.snapshot?.zombie !== true) return;
    let filter = this.zombieFilters.get(view.id);
    if (!filter) {
      filter = new ColorMatrixFilter();
      this.zombieFilters.set(view.id, filter);
      view.body.filters = [filter];
    }
    const rose = this.risen.get(view.id);
    filter.matrix = saturationMatrix(rose === undefined ? 0 : zombieSaturation(tick - rose));
  }

  /** Where the zombies stand, for their sparks. */
  private *zombies(): Generator<ZombieAt> {
    for (const view of this.views.values()) {
      if (view.snapshot?.zombie !== true || view.burrowed) continue;
      yield { id: view.id, ground: { x: view.lastX, y: view.lastY } };
    }
  }

  /**
   * The feet of the closest creep of either side within `reach` of `at`, for
   * a Rezghul orb's spark (`Targeting.getClosestEnemy` with `k_TARGETS_ALL`).
   */
  private creepNear(at: Point, reach: number): Point | null {
    let best: Point | null = null;
    let bestDistance = reach;
    for (const view of this.views.values()) {
      if (!view.snapshot || this.died.has(view.id)) continue;
      const distance = Math.hypot(view.lastX - at.x, view.lastY - at.y);
      if (distance > bestDistance) continue;
      bestDistance = distance;
      best = { x: view.lastX, y: view.lastY };
    }
    return best;
  }

  /**
   * The special moves' looks (issue #352): a hopping Bolt flickers at the
   * alpha Flash gave it (Blink.as:78), a cloaked Brain is see-through, and a
   * creep under an effect carries its icons over the bar ({@link StatusIconRow}),
   * the venom's growing with its stacks.
   */
  private paintMoves(view: CreepView, tick: number): void {
    const creep = view.snapshot;
    const unseen = creep?.invisible === true || creep?.blinking === true;
    const flicker = creep?.blinking === true && !this.reducedMotion && Math.floor(tick / 4) % 2 === 1;
    view.body.alpha = unseen ? (flicker ? UNSEEN_ALPHA * 0.5 : UNSEEN_ALPHA) : 1;
    // Underground, Flash drew the whole graphic, bar and all, at alpha 0 (`MonsterBase.as:660-662`).
    if (view.burrowed) view.body.alpha = 0;
    view.barBack.alpha = view.burrowed ? 0 : 1;
    view.barFront.alpha = view.barBack.alpha;
    view.status.show(
      statusesOf(creep),
      view.barBack.x + view.barBack.width / 2,
      view.barBack.y,
      view.barBack.alpha * view.body.alpha,
    );
  }

  private acquire(creep: CreepSnapshot, tick: number): CreepView {
    const ground = groundWorld(creep.ix, creep.iy, this.origin);
    const view = this.pool.pop() ?? this.makeView();
    view.id = creep.id;
    view.monsterId = creep.monsterId;
    view.sheet = spriteFor(creep.monsterId, creep.level, creepSkin(this.session.skins, creep.monsterId, creep.friendly, creep.frost)) ?? null;
    // Any other Korath (a replay's, a script's): his jet's atlas from when he first shows.
    if (creep.monsterId === KORATH_ID) this.preloadBreath();
    view.lastX = ground.x;
    view.lastY = ground.y;
    view.lastTick = tick;
    // Face the yard's middle until the first step says otherwise.
    view.heading =
      headingBetween(ground, {
        x: this.yard.bounds.width / 2,
        y: this.yard.bounds.height / 2,
      }) ?? 0;
    view.moving = false;
    view.stillSince = tick;
    view.facedBuilding = -1;
    view.bornTick = tick;
    view.cellKey = "";
    view.lungeTick = Number.NEGATIVE_INFINITY;
    view.swingTick = Number.NEGATIVE_INFINITY;
    view.swingGap = expectedSwingGap(creep.monsterId, creep.level, creep.champion);
    view.quakeTick = Number.NEGATIVE_INFINITY;
    view.breathTick = Number.NEGATIVE_INFINITY;
    view.lungeX = 0;
    view.lungeY = 0;
    view.hurtTick = Number.NEGATIVE_INFINITY;
    view.struckTick = Number.NEGATIVE_INFINITY;
    view.struckX = 0;
    view.struckY = 0;
    view.felledTick = Number.NEGATIVE_INFINITY;
    view.lastHp = creep.hp;
    view.top = ground.y;
    view.snapshot = creep;
    view.baseTint = 0xffffff;
    view.burrowed = false;
    view.surfaceTick = Number.NEGATIVE_INFINITY;
    view.dirtTick = tick;
    view.burrowSound = freshBurrowSound();
    view.body.visible = true;
    view.barBack.visible = true;
    view.barFront.visible = true;
    const bar = barOf(creep);
    view.barBack.width = bar.width;
    view.barBack.height = bar.height;
    view.barFront.height = bar.height;
    view.barFront.tint = creepColour(creep);
    // A Wormzer digs in as it lands, on its first frame (`MonsterBase.as:658-670`).
    this.tunnel(view, creep, ground, tick);
    return view;
  }

  private makeView(): CreepView {
    const body = new Sprite(Texture.WHITE);
    body.eventMode = "none";
    this.depth.addChild(body);
    const barBack = new Sprite(Texture.WHITE);
    barBack.tint = BAR_BACK_COLOUR;
    const barFront = new Sprite(Texture.WHITE);
    barFront.tint = BAR_FRONT_COLOUR;
    const status = new StatusIconRow();
    this.bars.addChild(barBack, barFront, status.container);
    return {
      id: -1,
      monsterId: "",
      sheet: null,
      body,
      shadow: null,
      barBack,
      barFront,
      status,
      lastX: 0,
      lastY: 0,
      lastTick: -1,
      heading: 0,
      moving: false,
      stillSince: -1,
      facedBuilding: -1,
      bornTick: 0,
      cellKey: "",
      lungeTick: Number.NEGATIVE_INFINITY,
      swingTick: Number.NEGATIVE_INFINITY,
      swingGap: 60,
      quakeTick: Number.NEGATIVE_INFINITY,
      breathTick: Number.NEGATIVE_INFINITY,
      lungeX: 0,
      lungeY: 0,
      hurtTick: Number.NEGATIVE_INFINITY,
      struckTick: Number.NEGATIVE_INFINITY,
      struckX: 0,
      struckY: 0,
      glint: null,
      felledTick: Number.NEGATIVE_INFINITY,
      lastHp: 0,
      top: 0,
      snapshot: null,
      baseTint: 0xffffff,
      burrowed: false,
      surfaceTick: Number.NEGATIVE_INFINITY,
      dirtTick: 0,
      healTick: Number.NEGATIVE_INFINITY,
      stoneCoat: null,
      burrowSound: freshBurrowSound(),
    };
  }

  private release(view: CreepView): void {
    view.body.visible = false;
    const zombie = this.zombieFilters.get(view.id);
    if (zombie) {
      // The view goes back to the pool: the next creep to use it starts in colour.
      view.body.filters = null;
      zombie.destroy();
      this.zombieFilters.delete(view.id);
    }
    this.risen.delete(view.id);
    const stone = this.stoneFilters.get(view.id);
    if (stone) {
      view.body.filters = null;
      stone.destroy();
      this.stoneFilters.delete(view.id);
    }
    if (view.stoneCoat) view.stoneCoat.root.visible = false;
    this.wasStone.delete(view.id);
    this.wasBubbled.delete(view.id);
    view.healTick = Number.NEGATIVE_INFINITY;
    view.barBack.visible = false;
    view.barFront.visible = false;
    view.status.hide();
    if (view.glint) view.glint.visible = false;
    // A walker leaves faded; the next creep to use the view starts whole.
    view.barBack.alpha = 1;
    view.barFront.alpha = 1;
    if (view.shadow) {
      view.shadow.visible = false;
      view.shadow.alpha = SHADOW_ALPHA;
    }
    view.id = -1;
    view.snapshot = null;
    this.pool.push(view);
  }

  private dispose(view: CreepView): void {
    this.depth.removeChild(view.body);
    view.body.destroy();
    if (view.stoneCoat) {
      this.depth.removeChild(view.stoneCoat.root);
      view.stoneCoat.root.destroy({ children: true });
      view.stoneCoat = null;
    }
    if (view.glint) {
      this.depth.removeChild(view.glint);
      view.glint.destroy();
    }
    if (view.shadow) {
      this.shadows.removeChild(view.shadow);
      view.shadow.destroy();
    }
    view.barBack.destroy();
    view.barFront.destroy();
    view.status.destroy();
  }

  private place(view: CreepView, creep: CreepSnapshot, tick: number): void {
    view.snapshot = creep;
    const ground = groundWorld(creep.ix, creep.iy, this.origin);
    // Heading and motion are read once per battle tick. A frame that saw no
    // tick — every other frame at 144 Hz, since the battle runs 80 ticks a
    // second — would otherwise see a zero step and drop a walking champion to
    // its standing pose for that frame: the flicker of issue #65.
    if (tick !== view.lastTick) {
      const stepped = headingBetween({ x: view.lastX, y: view.lastY }, ground);
      if (stepped !== null) {
        view.heading = stepped;
        view.facedBuilding = -1;
        view.stillSince = -1;
        view.moving = true;
      } else {
        if (view.stillSince < 0) view.stillSince = tick;
        view.moving = tick - view.stillSince < STILL_LATCH_TICKS;
        const foe =
          creep.state === "attacking" && creep.targetCreep >= 0 ? this.views.get(creep.targetCreep) : undefined;
        if (foe) {
          // Standing and swinging at a monster: keep turning to it as it moves,
          // caged champions and bunker defenders included, which never take a
          // step toward it and kept the heading they had (owner, 1 Dec 2026).
          view.heading = facingFoe(view.heading, ground, { x: foe.lastX, y: foe.lastY });
          // Back on a building later, turn to it even if it is the one faced before.
          view.facedBuilding = -1;
        } else if (creep.state === "attacking" && creep.targetBuilding !== view.facedBuilding) {
          // Standing and swinging: turn to face what it is hitting.
          const centre = this.host.centreOf(creep.targetBuilding);
          const facing = centre ? headingBetween(ground, centre) : null;
          if (facing !== null) view.heading = facing;
          view.facedBuilding = creep.targetBuilding;
        }
      }
      // Health that rose since the last tick is healing — a Zafreeti's — and
      // shows green; losses come through the engine's "hurt" event instead,
      // which knows the exact amount of each wound.
      if (creep.hp > view.lastHp + 0.5) {
        const gained = creep.hp - view.lastHp;
        const over = { x: ground.x, y: view.top - 6 };
        this.fx.number(tick, `creep:${creep.id}`, creep.id, gained, over, "heal");
        view.healTick = tick;
      }
      view.lastHp = creep.hp;
      this.tunnel(view, creep, ground, tick);
      view.lastX = ground.x;
      view.lastY = ground.y;
      view.lastTick = tick;
    }

    const sheet = view.sheet;
    const swing = this.swingTiming(view);
    if (!creep.quaking) view.quakeTick = Number.NEGATIVE_INFINITY;
    else if (view.quakeTick === Number.NEGATIVE_INFINITY) view.quakeTick = tick;
    const pose: CreepPose = {
      heading: view.heading,
      moving: view.moving,
      age: tick - view.bornTick,
      swingAge: tick - view.swingTick,
      ...(swing ? { swing } : {}),
      ...(creep.quaking ? { quakeAge: tick - view.quakeTick } : {}),
      // Korath breathing at a flyer keeps his arms down (owner, 1 Dec 2026): no punch frames.
      // The flyer's state from this frame's list: one that left its cage this very frame has no view yet, and
      // reading its view there drew one punch frame, arms raised, on his first breath (jet-final, 1 Dec 2026).
      ...(holdsBreathPose(
        creep,
        this.creepNow(creep.targetCreep),
        tick - view.breathTick,
        this.breath3d?.ready ? this.breath3d.beatTicks : undefined,
      )
        ? {
            attackFrame: breathFrame(
              this.classic ? "classic" : "modern",
              tick - view.breathTick,
              this.breath3d?.ready ? this.breath3d.beatTicks : undefined,
            ),
          }
        : {}),
    };
    const body = view.body;

    // A melee hit nudges the body toward what it struck and back (#63). The
    // wound's tint (#68) and the health bar wait for `paintCreeps`, after
    // this frame's bullets have landed (#77). Juiced, it snaps further, and
    // the body leans back as it winds up and squashes and stretches; not
    // while Korath stamps out his quake, which has its own frames.
    const sinceHit = tick - view.swingTick;
    const swinging = creep.state === "attacking" && !creep.quaking;
    const windUp =
      swing && sheet && swinging && !view.moving
        ? this.windUpOf(sheet, sinceHit, swing)
        : null;
    const squash =
      swing && !this.reducedMotion && swinging && !creep.flying
        ? squashScale(sinceHit, windUp, swing.strike ?? 2)
        : { x: 1, y: 1 };
    const lunge = this.reducedMotion
      ? 0
      : swing
        ? bigLungeOffset(tick - view.lungeTick) -
          (windUp !== null ? WINDUP_PULL_PX * ((windUp + 1) / Math.max(1, swing.strike ?? 2)) : 0)
        : lungeOffset(tick - view.lungeTick);
    // A Wormzer that has just come up hops out of its hole (`MonsterBase.jump`);
    // a monster a Rezghul raised climbs out of the ground (`riseDrop`), a hop down.
    const rose = this.risen.get(creep.id);
    const hop = this.reducedMotion
      ? 0
      : surfaceHop(tick - view.surfaceTick) - (rose === undefined ? 0 : riseDrop(tick - rose));
    // A heavy round knocks it back along the round's flight, flattens it and
    // holds it on one frame for a moment ({@link onStruck}).
    // One it killed is thrown further and stays on that frame ({@link fell}).
    const struck = tick - view.struckTick;
    const felled = view.felledTick !== Number.NEGATIVE_INFINITY;
    const knock = this.reducedMotion
      ? 0
      : felled
        ? felledOffset(tick - view.felledTick)
        : struckOffset(struck);
    const flat = this.reducedMotion ? { x: 1, y: 1 } : struckSquash(struck);
    const held =
      view.cellKey !== "" &&
      (felled || (!this.reducedMotion && struck >= 0 && struck < STRUCK_HOLD_TICKS));

    let top: number;
    if (sheet) {
      const layout = layoutCreep(creep, sheet, pose, this.origin, {
        reducedMotion: this.reducedMotion,
        classic: this.classic,
      });
      const cell =
        (creep.giantSize !== undefined ? this.giantFrame(creep, layout) : null) ??
        this.textures.frame(sheet, layout.column, layout.row, true);
      if (cell) {
        if ((view.cellKey !== layout.key || body.texture !== cell) && !held) {
          view.cellKey = layout.key;
          body.texture = cell;
        }
        // A Slimeattikus's Lab "Split" copy is drawn smaller, a raid's giant huge, about its feet.
        const shrink = drawnSize(creep);
        if (creep.giantSize !== undefined) this.giants.set(creep.id, creep.giantSize);
        const pulse = this.bodyPulses.size > 0 ? this.pulseOn(creep.id, tick) : { x: 1, y: 1 };
        const baked = this.frostBake?.bodyAt(view.id, tick);
        const scaleX = squash.x * flat.x * shrink * pulse.x * (baked?.x ?? 1);
        const scaleY = squash.y * flat.y * shrink * pulse.y * (baked?.y ?? 1);
        body.scale.set(scaleX, scaleY);
        view.baseTint = 0xffffff;
        // Whole pixels, as Flash drew them (`MonsterBase.as:613-616`): a cell
        // sampled at a fraction of a pixel shimmers as it moves. A squash
        // scales about the feet, so they stay on the ground.
        body.position.set(
          Math.round(layout.groundX + (layout.x - layout.groundX) * scaleX + lunge * view.lungeX + knock * view.struckX),
          Math.round(layout.groundY + (layout.y - layout.groundY) * scaleY + lunge * view.lungeY + knock * view.struckY - hop),
        );
        top = layout.groundY + (layout.y - layout.groundY) * shrink - hop;
        // The Modern sheet's cells are empty above the body, which only shows this large: the bar goes on the body.
        if (creep.giantSize !== undefined && !this.classic) top += (layout.groundY - layout.y) * shrink * GIANT_HEADROOM;
      } else {
        view.baseTint = this.placeMarker(body, ground, creep);
        top = body.y;
        view.cellKey = "";
      }
      body.zIndex = layout.zIndex;
      this.placeShadow(view, layout);
    } else {
      view.baseTint = this.placeMarker(body, ground, creep);
      top = body.y;
      body.zIndex = creepZIndex(ground.x, ground.y, creep.id);
    }
    view.top = top;

    const bar = barOf(creep);
    const barX = Math.round(ground.x - bar.width / 2);
    const barY = Math.round(top - bar.gap);
    view.barBack.position.set(barX, barY);
    view.barFront.position.set(barX, barY);
  }

  /** The giant Pokey's own sharper cell, once it is in; null draws the ordinary one. */
  private giantFrame(creep: Pick<CreepSnapshot, "monsterId">, layout: CreepLayout): Texture | null {
    if (creep.monsterId !== "C1") return null;
    this.giantTextures ??= new GiantPokeyTextures(this.sheetQueue?.loader ?? loadSheet);
    return this.giantTextures.frame(this.classic, layout.column, layout.row);
  }

  /** Creep `id` as this frame's engine list has it, else as its view last saw it; null for none (-1). */
  private creepNow(id: number): CreepSnapshot | null {
    if (id < 0) return null;
    return this.frameCreeps.get(id) ?? this.views.get(id)?.snapshot ?? null;
  }

  /**
   * When the creep's next blow is expected, for the juiced wind-up and
   * squash; null draws it as before (juice off, or a sheet with no strike).
   */
  private swingTiming(view: CreepView): SwingTiming | null {
    if (this.juice === "off" || !view.sheet) return null;
    const strike = (view.sheet as { strikeFrame?: number }).strikeFrame ?? CHAMPION_STRIKE_FRAMES[view.sheet.family];
    if (strike === undefined) return null;
    return { period: view.swingGap, strike };
  }

  private windUpOf(sheet: MonsterSheet, sinceHit: number, swing: SwingTiming): number | null {
    const cycle = sheet.animations.attack;
    if (!cycle || swing.strike === undefined) return null;
    const strike = Math.min(Math.max(0, swing.strike), cycle.count - 1);
    // Still in the strike and its follow-through: not winding up.
    if (Math.floor(Math.max(0, sinceHit) / cycle.ticksPerFrame) + strike < cycle.count) return null;
    return windUpFrame(sinceHit, swing.period, strike, cycle.count, cycle.ticksPerFrame);
  }

  /** A creep with no sheet yet: a small square at its feet, tinted by kind. Returns the tint. */
  private placeMarker(
    body: Sprite,
    ground: Point,
    creep: Pick<CreepSnapshot, "champion" | "friendly">,
  ): number {
    const size = creep.champion ? MARKER_SIZE * 2 : MARKER_SIZE;
    if (body.texture !== Texture.WHITE) body.texture = Texture.WHITE;
    body.scale.set(size / Texture.WHITE.width);
    const tint = creep.champion || creep.friendly ? creepColour(creep) : SPLAT_COLOUR;
    body.tint = tint;
    body.position.set(ground.x - size / 2, ground.y - size);
    return tint;
  }

  private placeShadow(view: CreepView, layout: CreepLayout): void {
    if (!layout.shadow || !layout.sheet.shadow) {
      if (view.shadow) view.shadow.visible = false;
      return;
    }
    const shadowSheet = MONSTER_SPRITES[layout.sheet.shadow];
    if (!shadowSheet) return;
    const cell = this.textures.frame(shadowSheet, 0, 0);
    if (!cell) return;
    let shadow = view.shadow;
    if (!shadow) {
      shadow = new Sprite(cell);
      shadow.eventMode = "none";
      shadow.alpha = SHADOW_ALPHA;
      this.shadows.addChild(shadow);
      view.shadow = shadow;
    } else if (shadow.texture !== cell) {
      shadow.texture = cell;
    }
    shadow.visible = true;
    shadow.position.set(Math.round(layout.shadow.x), Math.round(layout.shadow.y));
    // On the ground under every building (`MAP.DEPTH_SHADOW`); only a host
    // with no shadow layer sorts it, just under the body.
    shadow.zIndex = this.shadows === this.depth ? layout.zIndex - 1 : 0;
  }

  /* ── Creep hits and wounds (#63, #68) ───────────────────────────────── */

  /** Every Krampus standing, for the krampus-fx bake-off ({@link FrostBakeFx}). */
  private bakeKrampus(): { id: number; level: number; feet: Point; top: number; heading: number }[] {
    const out: { id: number; level: number; feet: Point; top: number; heading: number }[] = [];
    for (const view of this.views.values()) {
      if (!isKrampus(view.monsterId) || view.felledTick !== Number.NEGATIVE_INFINITY || !view.snapshot) continue;
      if (view.snapshot.hp <= 0) continue;
      out.push({ id: view.id, level: view.snapshot.level, feet: { x: view.lastX, y: view.lastY }, top: view.top, heading: view.heading });
    }
    return out;
  }

  /** Where a creep is drawn right now, for the numbers over it; null once gone. */
  private creepAnchor(id: number): { ground: Point; top: number } | null {
    const view = this.views.get(id);
    if (!view) return null;
    return { ground: { x: view.lastX, y: view.lastY }, top: view.top };
  }

  /**
   * A swing that connected. A ranged monster's is a projectile from its body
   * to the target, flashing the building when it lands; anyone else's is a
   * lunge toward the target and the flash at once.
   */
  private onHit(event: Extract<BattleVisualEvent, { kind: "hit" }>): void {
    const view = this.views.get(event.creepId);
    const ground = groundWorld(event.ix, event.iy, this.origin);
    const monsterId = view?.monsterId ?? "";
    if (view) {
      // The gap since its last blow is the best guess at the next (juiced wind-up).
      const fallback = view.snapshot
        ? expectedSwingGap(view.snapshot.monsterId, view.snapshot.level, view.snapshot.champion)
        : view.swingGap;
      view.swingGap = nextSwingGap(event.tick - view.swingTick, fallback);
      view.swingTick = event.tick;
    }
    let target: Point | null = null;
    // Korath and Krampus stamp and punch; only their shots at a flyer fly ({@link flyerShotOf}).
    const flyerShot = this.flyerShotFor(event);
    const projectile = drawsProjectile(monsterId, event.ranged);
    if (event.buildingId >= 0) {
      // A shot or a blow lands on the footprint's middle, under the picture, as
      // Flash's FIREBALL did (`FIREBALL.as:107`). The footprint point nearest
      // the shooter (`targetIx`/`targetIy`, where the engine measures reach) is
      // open ground beside or in front of most buildings (live bug, 25 Nov 2026).
      target = this.host.centreOf(event.buildingId);
    } else if (event.creepTargetId >= 0) {
      const other = this.views.get(event.creepTargetId);
      const at = other ? { x: other.lastX, y: other.lastY } : groundWorld(event.targetIx, event.targetIy, this.origin);
      // A flying quarry is hit in the air, where it is drawn, as towers aim (`aimLift`).
      target = { x: at.x, y: at.y - aimLift(other?.snapshot) };
    }
    if (!target) target = groundWorld(event.targetIx, event.targetIy, this.origin);
    // Drull's Bloodthirst: the blow healed him, so blood flies off what he bit into him.
    if (
      view &&
      monsterId === DRULL_ID &&
      view.snapshot?.champion &&
      view.healTick >= event.tick &&
      view.healTick - event.tick <= 4 &&
      this.painter.ready
    ) {
      const id = event.creepId;
      this.painter.bloodthirst(event.tick, target, () => this.placeOf(id), event.tick * 31 + id);
    }

    if (flyerShot && view) {
      this.flyerShot(event, flyerShot, view, target);
      return;
    }
    if (projectile) {
      const altitude = event.flying ? flyerAltitude(monsterId) : 0;
      // Fomor, a tall flying champion, fires from its drawn mouth, not from a point above its ground spot.
      const from =
        view?.sheet && event.flying && view.sheet.family === FOMOR_ID
          ? mouthPoint(
              { x: view.body.x, y: view.body.y, width: view.sheet.frameWidth, height: view.sheet.frameHeight },
              target,
            )
          : { x: ground.x, y: ground.y - BODY_HEIGHT - altitude };
      const champion = view?.sheet ? view.sheet.family !== view.sheet.key : false;
      let style = projectileStyle(monsterId, view?.snapshot?.frost === true);
      if (style === "gobbard") {
        // Gobbard's mortar (beta 12): the blob leaves its open mouth, a little
        // ahead of it and above its feet, and climbs a high arc.
        const heading = view?.heading ?? Math.atan2(target.y - ground.y, target.x - ground.x);
        const mouth = {
          x: ground.x + Math.cos(heading) * GOBBARD_MOUTH.ahead,
          y: ground.y + Math.sin(heading) * GOBBARD_MOUTH.ahead * 0.5 - GOBBARD_MOUTH.lift,
        };
        if (event.buildingId >= 0 && event.amount > 0) {
          this.heldBuildingHp.set(
            event.buildingId,
            (this.heldBuildingHp.get(event.buildingId) ?? 0) + event.amount,
          );
        }
        this.fx.projectile(
          event.tick,
          mouth,
          target,
          event.buildingId,
          false,
          event.amount,
          GOBBARD_FLIGHT_TICKS,
          style,
          modsOf(event),
          gobbardArc(mouth, target),
        );
        return;
      }
      // The number over the building lands with the shot, and so does the
      // damage to the building's art, bar and smoke (#77).
      if (event.buildingId >= 0 && event.amount > 0) {
        this.heldBuildingHp.set(
          event.buildingId,
          (this.heldBuildingHp.get(event.buildingId) ?? 0) + event.amount,
        );
      }
      // Fomor's painted bolt draws itself; CreepFx still lands the shot (number, flash, damage) on the same tick.
      if (style === "fomor" && this.fomorBolt?.ready) {
        // The painted bolt leaves his drawn mouth: reached along the way his sheet column faces, so the launch
        // flash sits in front of his mouth, not on his jaw (today's orb keeps `from`).
        const mouth =
          view?.sheet && event.flying && view.sheet.family === FOMOR_ID
            ? facingMouthPoint(
                { x: view.body.x, y: view.body.y, width: view.sheet.frameWidth, height: view.sheet.frameHeight },
                (((sheetColumn(view.sheet, view.heading) + 0.5) * 360) / Math.max(1, view.sheet.directions) +
                  view.sheet.directionOffset) *
                  (Math.PI / 180),
                this.classic,
              )
            : from;
        // Smaller on his smaller levels, in step with his drawing (L6 the full size).
        const size = view?.sheet?.family === FOMOR_ID ? boltSize(view.sheet) : 1;
        this.fomorBolt.shoot(event.tick, mouth, target, PROJECTILE_TICKS, size);
        style = "none";
      }
      this.fx.projectile(
        event.tick,
        from,
        target,
        event.buildingId,
        champion,
        event.amount,
        PROJECTILE_TICKS,
        style,
        modsOf(event),
      );
      return;
    }
    if (view) {
      const dx = target.x - ground.x;
      const dy = target.y - ground.y;
      const length = Math.hypot(dx, dy);
      view.lungeTick = event.tick;
      view.lungeX = length > 0 ? dx / length : 0;
      view.lungeY = length > 0 ? dy / length : 0;
    }
    this.fx.flash(event.buildingId, event.tick);
    if (this.juice !== "off" && event.buildingId >= 0) {
      // A spark where the blow lands, between the monster and the building's middle.
      const champion = view?.snapshot?.champion === true;
      const contact = { x: target.x + (ground.x - target.x) * 0.45, y: target.y + (ground.y - target.y) * 0.45 - 10 };
      this.blastFx.impact(event.tick, contact, champion ? 34 : 20);
      if (champion) this.hitStop(HIT_STOP_CHAMPION_MS);
    }
    // Flash numbered buildings too (`BFOUNDATION.as:534`); a building is the yard's, so its
    // loss is white to the attacker and red to its owner (owner, beta 8).
    if (event.buildingId >= 0 && event.amount > 0) {
      const over = { x: target.x, y: target.y - BUILDING_NUMBER_LIFT };
      const key = `building:${event.buildingId}`;
      this.fx.number(event.tick, key, -1, event.amount, over, "defenderLoss", modsOf(event));
    }
  }

  /* ── Champion shots at flyers ─────────────────────────────────────────── */

  /** Which shot a swing is: Korath's Breath of Fire or Krampus's Ice Shards at a flyer, or null for a blow. */
  private flyerShotFor(event: Extract<BattleVisualEvent, { kind: "hit" }>): FlyerShotKind | null {
    if (event.creepTargetId < 0) return null;
    const caster = this.views.get(event.creepId)?.snapshot;
    if (!caster?.champion) return null;
    const flying = this.views.get(event.creepTargetId)?.snapshot?.flying === true;
    if (!flying) return null;
    const power =
      caster.monsterId === KORATH_ID || caster.monsterId === OWNED_KRAMPUS_ID ? this.championPowerOf(caster) : undefined;
    return flyerShotOf(caster.monsterId, caster.level, flying, power);
  }

  /**
   * A champion's power level as the engine reads it: the caged one's from
   * the defence, an attacker's from its last fling; undefined when neither
   * names it (then its level decides, {@link flyerShotOf}).
   */
  private championPowerOf(champion: CreepSnapshot): number | undefined {
    const key = `${champion.friendly ? "d" : "a"}${champion.monsterId}`;
    const known = this.championPowers.get(key);
    if (known !== undefined) return known;
    const t = Number(champion.monsterId.slice(1));
    let power: number | undefined;
    if (champion.friendly) {
      const caged = parseDefenderForces(this.session.attackLoad()?.defenderforces)?.defenderChampions.find(
        (one) => one.t === t,
      );
      if (caged) power = championPower(champion.monsterId, caged.pl);
    } else {
      const events = this.session.flingLog().events;
      for (let index = events.length - 1; index >= 0 && power === undefined; index -= 1) {
        const event = events[index];
        const flung = event && "champion" in event ? event.champion : undefined;
        if (flung?.t === t) power = championPower(champion.monsterId, flung.pl);
      }
    }
    // A battle's champions keep their power: asked once, on their first shot.
    if (power !== undefined) this.championPowers.set(key, power);
    return power;
  }

  /**
   * A champion's shot at a flyer (Flash: Korath's magma `FIREBALL`,
   * `Korath.as:110-115`; Krampus's Ice Shards, B10-11): no lunge, a shot from
   * his head, and the flyer's wound held until it lands, as a bullet's (#77).
   * Both are dealt by the engine itself later: Krampus's shard
   * `KRAMPUS_SHARD_HIT_TICKS` after the swing (owner, 2 Dec 2026), Korath's
   * breath `KORATH_BREATH_HIT_TICKS` after it (owner, 5 Dec 2026). The swing
   * carries no amount, so nothing is held and the wound shows as it comes; a
   * look's `lands` is that tick, so the art meets the flyer with it. (A swing
   * that did carry an amount, {@link swingsFirst} put ahead of its wound, and
   * the ledger would hold it till `lands`.)
   */
  private flyerShot(
    event: Extract<BattleVisualEvent, { kind: "hit" }>,
    kind: FlyerShotKind,
    view: CreepView,
    target: Point,
  ): void {
    // Korath's 3D plume (Modern) or painted jet (Classic), or Krampus's painted volley, unless its art failed
    // to load (then the placeholder's timing).
    const look =
      kind === "breathOfFire" && this.breath3d?.ready
        ? { ...BREATH_JET_LOOK, lands: this.breath3d.hitTicks }
        : kind === "breathOfFire" && this.breathJet && !this.breathJet.failed
          ? BREATH_JET_LOOK
          : kind === "iceShards" && this.iceShard && !this.iceShard.failed
            ? this.iceShard.shotLook(view.snapshot?.level ?? 0)
            : FLYER_SHOT_LOOKS[kind];
    // Korath turns to face the flyer he breathes at (drawing only: the engine has no facing). He stands to swing,
    // so `place` keeps this heading until he walks again.
    if (view.monsterId === KORATH_ID) {
      if (kind === "breathOfFire") view.breathTick = event.tick;
      const other = this.views.get(event.creepTargetId);
      const facing = other ? headingBetween({ x: view.lastX, y: view.lastY }, { x: other.lastX, y: other.lastY }) : null;
      if (facing !== null) view.heading = facing;
    }
    if (event.amount > 0) {
      const key = this.nextFlyerShotKey;
      this.nextFlyerShotKey -= 1;
      this.ledger.shot({
        key,
        tick: event.tick,
        creepId: event.creepTargetId,
        splash: 0,
        ix: event.targetIx,
        iy: event.targetIy,
      });
      this.flyerShots.push({ key, lands: event.tick + look.lands });
    }
    this.paintFlyerShot({
      kind,
      tick: event.tick,
      casterId: event.creepId,
      targetId: event.creepTargetId,
      level: view.snapshot?.level ?? 0,
      from: headPoint({ x: view.lastX, y: view.lastY }, view.top, target, view.monsterId),
      to: target,
      look,
    });
  }

  /**
   * Whether Korath's breath is the painted jet here: the Classic look, a dev pick of "today", or a Modern 3D
   * plume whose art failed to load.
   */
  private usesBreathJet(): boolean {
    return !this.breath3d || this.breath3d.failed;
  }

  /** Starts loading Korath's breath art early, so his first breath is drawn: the plume's or the jet's. */
  private preloadBreath(): void {
    if (this.breath3d && !this.breath3d.failed) this.breath3d.preload();
    else this.breathJet?.preload();
  }

  /**
   * THE hook a flyer shot's art plugs into (owner, 1 Dec 2026): a painted
   * Breath of Fire jet goes here, beside Krampus's shard. A painted look sets
   * its `form`, `lands` and `lasts` in `FLYER_SHOT_LOOKS` (`creepFx.ts`) and
   * draws the cue from `cue.from` to `cue.to` at `cue.tick`, at `cue.level`;
   * the flyer's number already waits for `cue.look.lands`. Until then, or
   * while its art is not in, CreepFx draws `cue.look.placeholder`.
   */
  private paintFlyerShot(cue: FlyerShotCue): void {
    if (cue.kind === "breathOfFire" && this.breath3d?.ready) {
      // The Modern look's 3D plume (Take C), rooted at his mouth (`breath/breath3dC.ts`).
      this.breath3d.breathe(cue.tick, cue.casterId, cue.targetId, cue.level, cue.to);
      return;
    }
    // While the plume's sheet is still on its way the placeholder ball is drawn: the jet is fetched only in the
    // Classic look, or when the plume's art failed to load.
    if (cue.kind === "breathOfFire" && this.usesBreathJet() && this.breathJet?.ready) {
      // The painted jet, rooted at his mouth and following his drawn frame (`breath/breathJet.ts`).
      this.breathJet.breathe(cue.tick, cue.casterId, cue.targetId, cue.level, cue.to);
      return;
    }
    if (
      cue.kind === "iceShards" &&
      this.krampusSpikes?.shoot(cue.tick, cue.casterId, cue.from, cue.targetId, cue.level, cue.to)
    ) {
      // The Modern look's ice spikes (`krampusSpikes/`), landing as the volley does; the chill crystals as ever.
      if (this.frostBake?.ready) {
        this.frostBake.shard(cue.tick, cue.casterId, cue.from, cue.targetId, cue.to, {
          flight: cue.look.lands,
          shape: throwShape,
          head: cue.from,
          marksOnly: true,
        });
      }
      return;
    }
    if (cue.kind === "iceShards" && this.iceShard?.ready) {
      // The painted volley draws the shot; neon's chill crystals still land on the flyer with it.
      this.iceShard.shoot(cue.tick, cue.from, cue.targetId, cue.level, cue.to);
      if (this.frostBake?.ready) {
        this.frostBake.shard(cue.tick, cue.casterId, cue.from, cue.targetId, cue.to, {
          flight: cue.look.lands,
          shape: throwShape,
          head: cue.from,
          marksOnly: true,
        });
      }
      return;
    }
    if (cue.kind === "iceShards" && this.frostBake?.ready) {
      // neon's Ice Shards once its atlas is in, landing `lands` after the swing, as the hold does,
      // thrown from his drawn head and shaped by the gap from it.
      this.frostBake.shard(cue.tick, cue.casterId, cue.from, cue.targetId, cue.to, {
        flight: cue.look.lands,
        shape: throwShape,
        head: cue.from,
      });
      return;
    }
    // Straight from his head to the flyer, no arc (owner, 1 Dec 2026).
    const shape = throwShape(Math.hypot(cue.to.x - cue.from.x, cue.to.y - cue.from.y));
    // Flash's ball appears a fifth of the way from his head (`Korath.as:111`).
    this.fx.projectile(
      cue.tick,
      flashShotStart(cue.from, cue.to),
      cue.to,
      -1,
      true,
      0,
      cue.look.lands,
      cue.look.placeholder,
      undefined,
      shape.arc,
    );
  }

  /**
   * Lets go of the wounds held by flyer shots that have landed by `shown`,
   * the tick the shots are drawn at. Once the attack has ended the battle's
   * clock stands still and only the shown one goes on, so a shot that
   * killed the last attacker still lands; what it lets go of is stamped
   * with the battle's `tick`, as the creeps are drawn on it.
   */
  private landFlyerShots(shown: number, tick: number): void {
    if (this.flyerShots.length === 0) return;
    let keep = 0;
    for (const shot of this.flyerShots) {
      if (shot.lands <= shown) this.showReleased(this.ledger.land(shot.key), tick);
      else this.flyerShots[keep++] = shot;
    }
    this.flyerShots.length = keep;
  }

  /** An Ichi's thorns struck a tower: the number over it, with the thorn mark (owner, beta 6). */
  private onThorns(event: Extract<BattleVisualEvent, { kind: "thorns" }>): void {
    if (event.amount <= 0) return;
    const centre = this.host.centreOf(event.buildingId);
    if (!centre) return;
    const over = { x: centre.x, y: centre.y - BUILDING_NUMBER_LIFT };
    const key = `building:${event.buildingId}`;
    this.fx.number(event.tick, key, -1, event.amount, over, "defenderLoss", { thorns: true });
  }

  /**
   * A ranked Malphus dodged a hit (Lab "Dodge", beta 9): a plain "0" over it,
   * as its damage number would be (owner, 1 Dec 2026: no word, every look).
   */
  private onDodge(event: Extract<BattleVisualEvent, { kind: "dodge" }>): void {
    const view = this.views.get(event.creepId);
    const ground = view ? { x: view.lastX, y: view.lastY } : groundWorld(event.ix, event.iy, this.origin);
    const at = { x: ground.x, y: (view?.top ?? ground.y - BODY_HEIGHT) - 6 };
    const defends = view?.snapshot?.friendly ?? false;
    this.fx.zero(event.tick, `creep:${event.creepId}`, event.creepId, at, lossOf(defends ? "defender" : "attacker"));
  }

  /** A champion shrugged an effect off (the champion pentagon): the slashed pop beside its health bar. */
  private onImmune(event: Extract<BattleVisualEvent, { kind: "immune" }>): void {
    const ground = groundWorld(event.ix, event.iy, this.origin);
    // Where its bar would be, should the champion not be drawn.
    const bar = {
      x: ground.x - CHAMPION_BAR.width / 2,
      y: ground.y - BODY_HEIGHT - CHAMPION_BAR.gap + CHAMPION_BAR.height / 2,
    };
    this.immunePops.pop(event.tick, event.creepId, event.what, bar);
  }

  /**
   * A creep lost health, shown on `tick`: tint it and float the number over
   * it. `tick` is the wound's own for one shown as it comes, and the landing's
   * for one a bullet held (#77), by when the creep has moved on from the
   * wound's `ix/iy` — so a creep still on screen is anchored where it is drawn.
   */
  private showWound(wound: WoundLike, tick: number): void {
    const view = this.views.get(wound.creepId);
    // `place` has already read this tick's health, so `lastHp` needs nothing here.
    if (view) view.hurtTick = tick;
    const ground = view
      ? { x: view.lastX, y: view.lastY }
      : groundWorld(wound.ix, wound.iy, this.origin);
    const at = { x: ground.x, y: (view?.top ?? ground.y - BODY_HEIGHT) - 6 };
    const key = `creep:${wound.creepId}`;
    // The engine says whose the creep is; a held wound keeps it, even once the creep has gone.
    const defends = wound.friendly ?? view?.snapshot?.friendly ?? false;
    this.fx.number(tick, key, wound.creepId, wound.amount, at, lossOf(defends ? "defender" : "attacker"), modsOf(wound));
  }

  /**
   * A heavy round struck a creep (the new look's Sniper Tower): its body
   * flashes hot, is knocked back along the round's flight and flattened, and
   * holds on one frame for a moment, a hit-stop on the creep alone. Drawing only.
   */
  private onStruck(creepId: number, tick: number, dirX: number, dirY: number): void {
    const view = this.views.get(creepId);
    if (!view) return;
    view.struckTick = tick;
    view.struckX = dirX;
    view.struckY = dirY;
  }

  /**
   * A dead creep's view back to the pool; one a heavy round struck in its last
   * few ticks falls first ({@link fell}).
   */
  private letGo(view: CreepView, tick: number): void {
    if (tick - view.struckTick <= FELLED_AFTER_TICKS && view.snapshot) {
      view.felledTick = view.struckTick;
      if (view.stoneCoat) view.stoneCoat.root.visible = false;
      this.felled.set(view.id, view);
      return;
    }
    this.release(view);
  }

  /**
   * A creep a heavy round killed: frozen on its last frame, flashing, thrown
   * back along the round's flight and fading over its splat, then let go.
   * Drawing only; the engine let go of it already.
   */
  private fell(tick: number): void {
    for (const [id, view] of this.felled) {
      const age = tick - view.felledTick;
      if (age >= FELLED_TICKS || !view.snapshot) {
        this.felled.delete(id);
        this.release(view);
        continue;
      }
      this.place(view, view.snapshot, tick);
      view.barBack.visible = false;
      view.barFront.visible = false;
      view.status.hide();
      const alpha = felledAlpha(age);
      view.body.alpha = alpha;
      if (view.shadow) view.shadow.alpha = SHADOW_ALPHA * alpha;
      this.paintGlint(view, tick);
    }
  }

  /** The strike's flash: the body drawn again over itself in added light, fading. */
  private paintGlint(view: CreepView, tick: number): void {
    const struck = struckFlash(tick - view.struckTick);
    const baked = this.frostBake?.bodyAt(view.id, tick);
    // A Lab splash's soft flash (`?labfx=`), its own clock, not the strike's knock-back.
    const lab = this.labFx?.bodyFlash(view.id, tick) ?? null;
    const flash = Math.max(struck, baked?.flash ?? 0, lab?.flash ?? 0);
    if (flash <= 0 || !view.body.visible || view.burrowed) {
      if (view.glint) view.glint.visible = false;
      return;
    }
    let glint = view.glint;
    if (!glint) {
      glint = new Sprite(view.body.texture);
      glint.eventMode = "none";
      glint.blendMode = "add";
      glint.tint = STRUCK_TINT;
      this.depth.addChild(glint);
      view.glint = glint;
    }
    const body = view.body;
    glint.texture = body.texture;
    glint.anchor.copyFrom(body.anchor);
    glint.position.copyFrom(body.position);
    glint.scale.copyFrom(body.scale);
    glint.zIndex = body.zIndex + 0.5;
    glint.tint =
      lab && lab.flash >= flash && lab.flash > struck
        ? lab.colour
        : baked && baked.flash > struck
          ? baked.colour
          : STRUCK_TINT;
    glint.alpha = flash * body.alpha;
    glint.visible = true;
  }

  /** What landed bullets let go of: their wounds, then the deaths those held. */
  private showReleased(released: Released<DeathEvent>, tick: number): void {
    for (const wound of released.wounds) this.showWound(wound, tick);
    for (const death of released.deaths) {
      const view = this.views.get(death.creepId);
      const at = view
        ? { x: view.lastX, y: view.lastY }
        : groundWorld(death.ix, death.iy, this.origin);
      this.splatOf(tick, at, death);
      this.sounds.onDeath(death);
      // The engine let go of this creep a flight ago; its ghost goes with the splat.
      if (view && !this.ledger.holds(death.creepId)) {
        this.views.delete(death.creepId);
        this.letGo(view, tick);
      }
    }
  }

  /**
   * A ranked Teratorn's fireball jumped on to the next building (#352). The
   * engine deals every jump on the swing's tick; Flash's one `FIREBALL` flew
   * on from each building it hit to the next (`FIREBALL.as:173-179`). So the
   * jump is drawn as the same fireball leaving when the shot before it lands
   * (the swing's fireball for the first) and flying at Flash's speed, and the
   * building shows the damage when it arrives. Drawing only.
   */
  private onBounce(event: Extract<BattleVisualEvent, { kind: "bounce" }>): void {
    const from =
      this.host.centreOf(event.fromBuildingId) ??
      groundWorld(event.fromIx, event.fromIy, this.origin);
    const to =
      this.host.centreOf(event.toBuildingId) ?? groundWorld(event.toIx, event.toIy, this.origin);
    const last = this.lastJump.get(event.creepId);
    const leaves =
      last && last.tick === event.tick && last.toBuildingId === event.fromBuildingId
        ? last.landsAt
        : event.tick + PROJECTILE_TICKS;
    const flight = jumpTicks(from, to);
    this.lastJump.set(event.creepId, {
      tick: event.tick,
      toBuildingId: event.toBuildingId,
      landsAt: leaves + flight,
    });
    if (event.amount > 0) {
      this.heldBuildingHp.set(
        event.toBuildingId,
        (this.heldBuildingHp.get(event.toBuildingId) ?? 0) + event.amount,
      );
    }
    this.fx.projectile(leaves, from, to, event.toBuildingId, false, event.amount, flight);
  }

  /** A ranged creep's fireball reached its building: show the damage it carried. */
  private onFireballLanded(buildingId: number, amount: number): void {
    const held = (this.heldBuildingHp.get(buildingId) ?? 0) - amount;
    if (held > 1e-6) this.heldBuildingHp.set(buildingId, held);
    else this.heldBuildingHp.delete(buildingId);
    this.damageDirty = true;
  }

  /**
   * The engine's building health with what fireballs still in the air have
   * taken added back, so a building darkens, smokes and loses its bar when the
   * fireball lands rather than when it was thrown.
   */
  private shownHealth(
    health: Readonly<Record<string, number>>,
  ): Readonly<Record<string, number>> {
    if (this.heldBuildingHp.size === 0 && this.heldBombHp.size === 0) return health;
    const shown: Record<string, number> = { ...health };
    for (const holding of [this.heldBuildingHp, this.heldBombHp]) {
      for (const [id, held] of holding) {
        const hp = shown[String(id)];
        if (hp === undefined) continue;
        const maxHp = this.maxHpById.get(id) ?? Number.POSITIVE_INFINITY;
        // The engine lets a building's health run below zero; the amount held is
        // what it actually lost, counted from what it had. Its health comes whole
        // (truncated), so a held half point is rounded up: a fireball's jump of
        // 37.5 must not leave the building a hair under full before it lands.
        shown[String(id)] = Math.min(maxHp, Math.ceil(Math.max(0, hp) + held));
      }
    }
    return shown;
  }

  /* ── Bombs (#87) ────────────────────────────────────────────────────── */

  /** Where particles fall: just above the effects, under the shots. */
  private airLayer(): Container {
    if (!this.air) {
      this.air = new Container();
      this.air.eventMode = "none";
      this.overlay.addChildAt(this.air, this.overlay.getChildIndex(this.effects) + 1);
    }
    return this.air;
  }

  /**
   * Where debris lies: with the buildings' shadows, under every building, as
   * Flash's `MAP._BUILDINGBASES` did; a host without that layer gets it at
   * the bottom of the sorted container.
   */
  private debrisLayer(): Container {
    if (!this.debris) {
      this.debris = new Container();
      this.debris.eventMode = "none";
      const ground = this.host.groundShadowLayer?.();
      if (ground) {
        ground.addChild(this.debris);
      } else {
        this.debris.zIndex = Number.MIN_SAFE_INTEGER;
        this.depth.addChild(this.debris);
      }
    }
    return this.debris;
  }

  /**
   * Starts the rain for every bomb fired since the last pass and holds back
   * what it took off each building it hit. The engine has already applied
   * it; what a building lost is the bomb's share after fortification, capped
   * at the health it had at the last pass.
   */
  private noticeBombs(health: Readonly<Record<string, number>>, tick: number): void {
    const events = this.session.flingLog().events;
    for (; this.eventsSeen < events.length; this.eventsSeen += 1) {
      const event = events[this.eventsSeen];
      if (event?.kind !== "bomb") continue;
      const bomb = BOMBS.find((one) => one.id === event.id);
      if (!bomb) continue;
      this.rainBomb(this.eventsSeen, bomb, event, event.t, health, tick);
    }
  }

  /** One bomb's rain, `key` its own: what it took is held back until its particles land. */
  private rainBomb(
    key: number,
    bomb: BombStats,
    spot: Point,
    firedAt: number,
    health: Readonly<Record<string, number>>,
    tick: number,
  ): void {
    this.bombCandidates ??= bombCandidatesOf(this.session.attackLoad());
    const owed = new Map<number, number>();
    for (const hit of bombHits(bomb, spot, this.bombCandidates, this.lastDestroyed)) {
      const id = String(hit.id);
      const before = this.lastHealth[id] ?? hit.maxHp;
      // A building the last pass saw standing that fell before the bomb
      // landed took nothing from it: its health did not move.
      if (health[id] === undefined || health[id] === before) continue;
      const taken = Math.min(hit.damage, Math.max(0, before));
      if (taken <= 0) continue;
      owed.set(hit.id, taken);
      this.heldBombHp.set(hit.id, (this.heldBombHp.get(hit.id) ?? 0) + taken);
    }
    this.rains.set(key, { left: Math.trunc(bomb.particles), owed });
    const at = groundWorld(spot.x, spot.y, this.origin);
    this.bombFx.drop(key, bomb, at, Math.min(firedAt, tick), this.host.zoom ?? 1);
    if (bomb.jam !== undefined) this.jamFx.prepare();
    this.sounds.onBomb(bomb.resource);
  }

  /* ── Brukkarg's catapult (`rules/brukkarg.ts`) ──────────────────────── */

  /** His shots fired by `tick` whose rain has not begun. A stand-in battle (tests) may have none. */
  private shotsDue(battle: Battle, tick: number): readonly CatapultAim[] {
    const shots = battle.catapultShots?.() ?? [];
    return shots.slice(this.shotsSeen).filter((shot) => shot.firesAt <= tick);
  }

  /**
   * Starts the rain of each shot fired since the last pass, as {@link noticeBombs} does a player's bomb, but
   * without the second a player's waits: the circle has warned for three.
   */
  private noticeShots(battle: Battle, health: Readonly<Record<string, number>>, tick: number): void {
    for (const shot of this.shotsDue(battle, tick)) {
      this.shotsSeen += 1;
      const bomb = BOMBS.find((one) => one.id === shot.id);
      // Keys below zero: the player's own bombs count up from it.
      if (bomb) this.rainBomb(-this.shotsSeen, bomb, shot, shot.firesAt - RAIN_LEAD_TICKS, health, tick);
    }
  }

  /** The red circle of each shot on its way, of the blast's own size. */
  private drawCatapult(battle: Battle, tick: number): void {
    const shots = battle.catapultShots?.() ?? [];
    if (shots.length === 0) return;
    if (!this.catapultFx) {
      this.catapultFx = new CatapultWarning(this.reducedMotion);
      this.debrisLayer().addChild(this.catapultFx.ground);
      this.overlay.addChildAt(this.catapultFx.rim, this.overlay.getChildIndex(this.effects));
    }
    const marks: CatapultMark[] = [];
    for (const shot of shots) {
      const bomb = BOMBS.find((one) => one.id === shot.id);
      if (bomb) marks.push({ shot, at: groundWorld(shot.x, shot.y, this.origin), ...bombRing(bomb) });
    }
    this.catapultFx.draw(marks, tick);
  }

  /**
   * One particle of a bomb landed: every building the bomb hit takes its
   * share, as `ResourceBomb.Damage` dealt it; the last particle brings down
   * whatever is left.
   */
  private onBombParticle(key: number): void {
    const rain = this.rains.get(key);
    if (!rain) return;
    for (const [id, owed] of rain.owed) {
      const share = rain.left <= 1 ? owed : owed / rain.left;
      rain.owed.set(id, owed - share);
      const held = (this.heldBombHp.get(id) ?? 0) - share;
      if (held > 1e-6) this.heldBombHp.set(id, held);
      else this.heldBombHp.delete(id);
      this.bombNumbers.set(id, (this.bombNumbers.get(id) ?? 0) + share);
    }
    rain.left -= 1;
    if (rain.left <= 0) this.rains.delete(key);
    this.damageDirty = true;
  }

  /**
   * Floats what the rain has taken off each building, gathered over a
   * quarter-second rather than one number per particle; the per-target cap
   * drops the rest, as it dropped Flash's.
   */
  private showBombNumbers(tick: number): void {
    if (this.bombNumbers.size === 0 || tick - this.lastBombNumber < BOMB_NUMBER_TICKS) return;
    this.lastBombNumber = tick;
    for (const [id, amount] of this.bombNumbers) {
      if (amount < 1) continue;
      this.bombNumbers.delete(id);
      const centre = this.host.centreOf(id);
      if (!centre) continue;
      const over = { x: centre.x, y: centre.y - BUILDING_NUMBER_LIFT };
      this.fx.number(tick, `building:${id}`, -1, amount, over, "defenderLoss");
    }
  }

  /**
   * Smoke where a building has just crossed into damaged (below half) or
   * destroyed, as `BFOUNDATION.as:1070-1092` puffed it. The first pass only
   * records where every building already stands, so a yard opened with ruins
   * in it does not smoke on the first frame.
   */
  private syncSmoke(health: Readonly<Record<string, number>>, tick: number): void {
    for (const [key, hp] of Object.entries(health)) {
      const id = Number(key);
      const maxHp = this.maxHpById.get(id);
      const step = damageStep(maxHp === undefined ? (hp <= 0 ? 0 : 1) : hp / maxHp);
      const before = this.smokeStep.get(id) ?? 0;
      if (step === before) continue;
      this.smokeStep.set(id, step);
      if (step >= 4) this.towerFx.fall(id);
      if (!this.smokePrimed) continue;
      const crossedDestroyed = step >= 4 && before < 4;
      const crossedDamaged = step >= 2 && before < 2;
      if (!crossedDestroyed && !crossedDamaged) continue;
      this.sounds.onBuilding(id, crossedDestroyed ? "destroyed" : "damaged");
      const centre = this.host.centreOf(id);
      if (centre) this.fx.poof(tick, centre, crossedDestroyed);
      if (centre && crossedDestroyed && this.juice !== "off") this.demolish(id, centre, tick);
    }
    this.smokePrimed = true;
  }

  /**
   * A building just fell (feat/attack-juice-demo): a blast sized to it, with
   * debris and a shake, and a hit-stop for anything bigger than a wall. The
   * blow that ends the attack plays its last moments in slow motion.
   */
  private demolish(id: number, centre: Point, tick: number): void {
    const building = this.yard.buildings.find((each) => each.id === id);
    const width = building ? building.box.width : 60;
    const small = width < 50;
    const radius = Math.max(28, Math.min(120, width * 0.75));
    this.blastFx.demolish(tick, centre, radius, small);
    this.lastFellTick = tick;
    if (this.juice !== "full" || this.reducedMotion) return;
    if (!small) this.hitStop(HIT_STOP_DESTROY_MS);
    if (this.session.ended && this.endedAt && tick - this.endedAt.tick <= 8) this.slowEnd = true;
  }

  /**
   * The Trojan Horse or the Christmas present falling apart once its fight is
   * over (`trapEnding.ts`): the sound of a building falling and a puff of
   * dust, in both looks (Flash had no such scene). Drawing only.
   */
  crumble(id: number): void {
    const battle = this.session.battle();
    const centre = this.host.centreOf(id);
    if (this.destroyed || !battle || !centre) return;
    const tick = this.shownTick(battle.tick);
    this.sounds.onBuilding(id, "destroyed");
    this.blastFx.crumble(tick, centre, CRUMBLE_RADIUS, this.session.speed);
  }

  /**
   * Holds the picture still for `ms` of wall clock at 1x, the battle running
   * on; at 2x for half that, so a faster battle is not held still for more
   * of its time (2x is the 1x battle, only sooner).
   */
  private hitStop(ms: number): void {
    if (this.juice !== "full" || this.reducedMotion) return;
    this.holdUntil = Math.max(this.holdUntil, this.now() + ms / this.session.speed);
  }

  /* ── Shots and deaths ───────────────────────────────────────────────── */

  private onEvent(event: BattleVisualEvent): void {
    // The Lab effects (`?labfx=`) see every event; one they drew in place of
    // today's look skips only its rings (a splash's, a blink's) below.
    const labDrawn = this.labFx?.event(event) ?? false;
    if (event.kind === "hit") {
      this.ledger.interrupt();
      this.onHit(event);
      return;
    }
    if (event.kind === "hurt") {
      if (!this.ledger.hurt(event)) this.showWound(event, event.tick);
      return;
    }
    if (event.kind === "thorns") {
      this.onThorns(event);
      return;
    }
    if (event.kind === "dodge") {
      this.onDodge(event);
      return;
    }
    if (event.kind === "immune") {
      this.onImmune(event);
      return;
    }
    if (event.kind === "shot") {
      const key = this.towerFx.onShot(event, this.views.get(event.creepId)?.snapshot ?? undefined);
      // A shell's wounds come from the engine on the tick it lands (fidelity
      // note 1), so there is nothing to hold; holding would only claim another
      // shell's landing on this tick and show it a flight late.
      const type = this.yard.buildings.find((each) => each.id === event.towerId)?.type;
      this.ledger.shot(
        key === null || (type !== undefined && towerShellFlies(type))
          ? null
          : {
              key,
              tick: event.tick,
              creepId: event.creepId,
              splash: this.towerFx.splashOf(event.towerId),
              ix: event.ix,
              iy: event.iy,
            },
      );
      return;
    }
    if (event.kind === "ability") {
      this.onAbility(event);
      return;
    }
    if (event.kind === "quake") {
      const at = groundWorld(event.ix, event.iy, this.origin);
      const stomper = this.views.get(event.creepId);
      if (this.frostBake && !this.frostBake.failed && stomper && isKrampus(stomper.monsterId)) {
        // Krampus's Blizzard Stomp (neon's) in place of Korath's rings (the rings should its atlas have failed).
        // A defending Krampus (the Ice Throne's) chills no tower, so none is iced (the engine's `quake`).
        const towers = stomper.snapshot?.friendly !== true;
        this.frostBake.slam(event.tick, event.creepId, event.ix, event.iy, event.radius, towers);
        return;
      }
      this.spawnQuake(event.tick, at, event.radius);
      return;
    }
    if (event.kind === "charge") {
      this.towerFx.onCharge(event.towerId, event.tick);
      return;
    }
    // The Frostmaw Spire's freeze, the Beacon's heal and the Hush's stopped heals (`frostmawFx.ts`).
    if (event.kind === "frostPulse") {
      this.towerFx.onFrostPulse(event.towerId, event.tick, event.what, event.radius);
      return;
    }
    if (event.kind === "hushed") {
      this.towerFx.onHushed(event.ix, event.iy, event.tick);
      return;
    }
    if (event.kind === "towerCell") {
      this.towerFx.onTowerCell(event.towerId, event.cell);
      return;
    }
    if (event.kind === "towerQuake") {
      // The Quake Tower's `QuakeGraphic`: rings out to its reach, in its blue.
      const at = this.towerFx.onTowerQuake(event.towerId, event.tick);
      if (at) this.spawnRing(event.tick, at, event.radius, TOWER_QUAKE_COLOUR);
      return;
    }
    if (event.kind === "coilRest") {
      this.towerFx.onCoilRest(event.towerId, event.tick, event.rearmBy);
      return;
    }
    // A monster out moves nothing: the shutters follow the door (`bunkerDoor`).
    if (event.kind === "release") return;
    if (event.kind === "bunkerDoor") {
      this.towerFx.onDoor(event.buildingId, event.tick, event.open);
      return;
    }
    if (event.kind === "splash") {
      // Eye-ra's blast is a fireball (feat/eyera-explosion); a Bandito's
      // rings come with a flash (feat/punchy-trial); the rest keep the rings.
      // A Lab ability's painted effect (`?labfx=`) in place of the rings and
      // the flash, once its sheet is in.
      if (labDrawn) return;
      // Gobbard's splash is drawn where its blob lands, when it lands (`creepFx.ts` "gobbard").
      if (event.moveId === GOBBARD_ID) return;
      const at = groundWorld(event.ix, event.iy, this.origin);
      const look = splashLook(event.moveId, this.classic);
      if (look === "fiery") {
        this.blastFx.fiery(event.tick, at, event.radius);
        return;
      }
      this.spawnRing(event.tick, at, event.radius, SPLASH_COLOUR);
      if (look === "rings-flash") this.punchy(event.tick, at, event.radius, BANDITO_PUNCHY);
      return;
    }
    if (event.kind === "blink") {
      if (labDrawn) return;
      this.spawnRing(event.tick, groundWorld(event.ix, event.iy, this.origin), 16, BLINK_COLOUR);
      return;
    }
    if (event.kind === "bounce") {
      this.onBounce(event);
      return;
    }
    if (event.kind === "raiseOrb") {
      this.raiseFx.throwOrb(
        event.tick,
        event.landTick,
        event.creepId,
        groundWorld(event.fromIx, event.fromIy, this.origin),
        groundWorld(event.toIx, event.toIy, this.origin),
      );
      return;
    }
    if (event.kind === "rise") {
      this.onRise(event);
      return;
    }
    if (event.kind !== "death") return;
    this.died.add(event.creepId);
    // A death a held bullet dealt waits for it to land; the rest splat now.
    if (this.ledger.death(event)) return;
    const at = groundWorld(event.ix, event.iy, this.origin);
    this.splatOf(event.tick, at, event);
    this.sounds.onDeath(event);
  }

  /**
   * A death no frame drew (bug #110): the battle ran past the events' memory
   * between two frames. Its splat and cry where it fell, as a death read on
   * time, on this frame's clock so the splat is not half faded already.
   */
  private showUnseenDeath(death: AttackerDeath, tick: number): void {
    this.splatOf(tick, groundWorld(death.ix, death.iy, this.origin), death);
    this.sounds.onDeath(death);
  }

  /**
   * A burrower's dirt for this tick (`MonsterBase.renderBurrow`, see
   * `burrowFx.ts`): a `Dig` as it goes down or comes up, which also starts
   * the hop on the way up, and a trail clod every fifth Flash frame between.
   */
  private tunnel(view: CreepView, creep: CreepSnapshot, ground: Point, tick: number): void {
    const under = creep.burrowed === true;
    const sound = settleBurrow(view.burrowSound, under, tick);
    if (sound !== null) this.sounds.onBurrow(sound);
    const dirt = dirtFor(view.burrowed, under, tick, view.dirtTick);
    if (dirt === null) return;
    if (dirt === "dig" && !under) {
      view.surfaceTick = tick;
      // Up out of the ground to bite: a light punchy blast (feat/punchy-trial);
      // not when it comes up to walk, home or to a foe close by.
      if (creep.state === "attacking") this.punchy(tick, ground, SURFACE_BLAST_RADIUS, SURFACE_PUNCHY);
    }
    view.burrowed = under;
    view.dirtTick = tick;
    this.spawnDirt(tick, ground, dirt === "dig");
  }

  /**
   * A Rezghul raised `creepId` (`RezghulResurrectAttack.resurrect`, `:78-85`):
   * a `Dig` and `GIBLETS` 20 px below its feet, thrown as clods and goo
   * ({@link RaiseFx.rise}), and it climbs the 20 px out of the ground over
   * 0.8 s ({@link place}). No disc or ring: Flash has none.
   */
  private onRise(event: Extract<BattleVisualEvent, { kind: "rise" }>): void {
    this.risen.set(event.creepId, event.tick);
    // Its view was placed this frame before the event was read: down in the ground from the first frame.
    const view = this.views.get(event.creepId);
    if (view?.snapshot) this.place(view, view.snapshot, event.tick);
    const at = groundWorld(event.ix, event.iy, this.origin);
    const below = { x: at.x, y: at.y + RISE_DIG_BELOW };
    this.raiseFx.rise(event.tick, below, at);
  }

  /**
   * A death's splat: a champion's is wider than a monster's, and a raid's
   * giant bursts to its size, with a shake.
   */
  private splatOf(tick: number, at: Point, death: { readonly creepId: number; readonly champion: boolean }): void {
    const size = this.giants.get(death.creepId);
    this.spawnSplat(tick, at, (death.champion ? 22 : 12) * (size ?? 1));
    if (size !== undefined && !this.classic) this.blastFx.jolt(tick, GIANT_BURST_JOLT.amp, GIANT_BURST_JOLT.life);
  }

  /**
   * `EFFECTS.Dig` (twenty clods out to 30 px) or `EFFECTS.Burrow` (three
   * within 10 px), `EFFECTS.as:269-275`: a mound of earth that fades, with
   * clods thrown up from a dig. Deterministic, like the gibs.
   */
  private spawnDirt(tick: number, at: Point, dig: boolean): void {
    const radius = dig ? DIG_RADIUS : TRAIL_RADIUS;
    const mound = new Graphics();
    if (dig) {
      mound.ellipse(0, 0, radius, radius / 2).fill({ color: DIRT_COLOUR, alpha: 0.8 });
    } else {
      // A dark patch of turned earth, and clods round it turned a little each time.
      mound.ellipse(0, 0, radius * 0.7, radius * 0.35).fill({ color: DIRT_COLOUR, alpha: 0.55 });
      for (let index = 0; index < TRAIL_CLODS; index += 1) {
        const angle = ((index + 0.5) / TRAIL_CLODS) * Math.PI * 2 + tick * 0.61;
        const reach = radius * (0.6 + ((index * 3 + tick) % 4) * 0.13);
        const x = Math.cos(angle) * reach;
        const y = Math.sin(angle) * reach * 0.5;
        const colour = DIRT_CLOD_COLOURS[index % DIRT_CLOD_COLOURS.length] ?? DIRT_COLOUR;
        mound.ellipse(x, y, 3.5, 2.2).fill({ color: colour });
      }
    }
    mound.position.set(at.x, at.y);
    this.debrisLayer().addChild(mound);

    const gibs: Gib[] = [];
    if (dig && !this.reducedMotion) {
      const count = DIG_CLODS;
      for (let index = 0; index < count; index += 1) {
        const sprite = this.gibPool.pop() ?? this.makeGib();
        sprite.visible = true;
        sprite.alpha = 1;
        sprite.tint = DIRT_CLOD_COLOURS[index % DIRT_CLOD_COLOURS.length] ?? DIRT_COLOUR;
        const angle = ((index + 0.5) / count) * Math.PI * 2 + tick * 0.37;
        const speed = 1.2 + ((index * 7 + tick) % 5) * 0.3;
        gibs.push({
          sprite,
          x: at.x,
          y: at.y - 2,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed * 0.5 - 2,
        });
      }
    }
    this.splats.push({
      tick,
      at,
      radius,
      disc: mound,
      gibs,
      life: dig ? DIG_TICKS : TRAIL_TICKS,
      still: !dig,
    });
  }

  private spawnSplat(tick: number, at: Point, radius: number): void {
    const disc = new Graphics();
    disc.ellipse(0, 0, radius, radius / 2).fill({ color: SPLAT_COLOUR, alpha: 0.85 });
    disc.position.set(at.x, at.y);
    this.effects.addChild(disc);

    const gibs: Gib[] = [];
    if (!this.reducedMotion) {
      const count = radius > 40 ? 26 : radius > 16 ? 10 : 6;
      for (let index = 0; index < count; index += 1) {
        const sprite = this.gibPool.pop() ?? this.makeGib();
        sprite.visible = true;
        sprite.alpha = 1;
        sprite.tint = GIB_COLOURS[index % GIB_COLOURS.length] ?? SPLAT_COLOUR;
        // Deterministic spread: the battle is replayable, the gibs may as well be.
        const angle = ((index + 0.5) / count) * Math.PI * 2 + tick * 0.37;
        // A giant's burst throws its gibs further.
        const speed = (1.6 + ((index * 7 + tick) % 5) * 0.4) * (radius > 40 ? 2.2 : 1);
        gibs.push({
          sprite,
          x: at.x,
          y: at.y - 6,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed * 0.5 - 2.4,
        });
      }
    }
    this.splats.push({ tick, at, radius, disc, gibs });
  }

  /**
   * One of Gorgo's, Drull's or Fomor's abilities went off (Monster Madness,
   * `abilityFx.ts`): rings in its colour round the champion to its reach and
   * where it landed, its word over the champion, and a punchy blast for the
   * heavy ones.
   */
  private onAbility(event: Extract<BattleVisualEvent, { kind: "ability" }>): void {
    const look = ABILITY_LOOKS[event.ability];
    const view = this.views.get(event.creepId);
    const ground = view ? { x: view.lastX, y: view.lastY } : groundWorld(event.ix, event.iy, this.origin);
    const to =
      event.toIx !== undefined && event.toIy !== undefined
        ? groundWorld(event.toIx, event.toIy, this.origin)
        : null;
    const planned = PLANNED_ABILITIES.includes(event.ability) && this.planPlayer.ready;
    if (planned) {
      // Codex's Chest Pound (owner, 28 Nov 2026, after the mm-anim bake-off).
      this.playPlan(event, ground);
    } else if (this.painter.ready) {
      // The painted look (owner, desk card mm-abilities2, 28 Nov 2026).
      const id = event.creepId;
      const place = this.placeOf(id) ?? { ...ground, top: ground.y - BODY_HEIGHT, mid: { x: ground.x, y: ground.y - BODY_HEIGHT / 2 } };
      const landing = to ? this.landingOf(event, to) : null;
      this.painter.cast(event.tick, event.ability, place, () => this.placeOf(id), event.radius, landing, event.tick * 31 + id);
      if (event.ability === "healingMist") this.healedBy(event, ground);
    } else {
      if (event.radius > 0) this.spawnRing(event.tick, ground, event.radius, look.colour);
      if (to && look.landRing > 0) this.spawnRing(event.tick, to, look.landRing, look.colour);
      if (look.castRing > 0) this.spawnRing(event.tick, ground, look.castRing, look.colour);
      const middle = { x: ground.x, y: ((view?.top ?? ground.y - BODY_HEIGHT) + ground.y) / 2 };
      if (to && look.beam) this.trailFx.beam(event.tick, middle, { x: to.x, y: to.y - 14 }, look.colour);
      if (event.ability === "healingMist") this.mistOver(event, ground, look.colour);
    }
    if (look.punchy && !planned) {
      // The painted dust and shockwave stand in for the blast's own ring: its flash stays, and the shake.
      const painted = this.painter.ready;
      this.punchy(event.tick, ground, Math.max(40, event.radius * 0.6), painted ? "flash" : look.punchy);
      if (painted && look.punchy === "full" && !this.classic) this.blastFx.jolt(event.tick, 5, 24);
    }
    if (!look.word) return;
    // Two going off on one tick (Fomor's mist and spit) stack, not overlap.
    const last = this.abilityWords.get(event.creepId);
    const stacked = last && last.tick === event.tick ? last.count : 0;
    this.abilityWords.set(event.creepId, { tick: event.tick, count: stacked + 1 });
    const at = { x: ground.x, y: (view?.top ?? ground.y - BODY_HEIGHT) - 14 - stacked * 16 };
    this.fx.word(event.tick, `ability:${event.creepId}:${stacked}`, event.creepId, look.word, at);
  }

  /** Where creep `id` is drawn now (feet, top, body's middle), or null once it is gone. */
  private placeOf(id: number): CreepPlace | null {
    const view = this.views.get(id);
    if (!view || this.died.has(id) || !view.body.visible) return null;
    const body = view.body;
    const width = body.texture.width * body.scale.x;
    const height = body.texture.height * body.scale.y;
    const mid = view.sheet
      ? { x: body.x + width / 2, y: body.y + height / 2 }
      : { x: view.lastX, y: (view.top + view.lastY) / 2 };
    return { x: view.lastX, y: view.lastY, top: view.top, mid };
  }

  /**
   * Where a Bubble, an Acid Spit or a Twin Bite lands: the creep standing
   * there, followed as it moves, or the building's middle.
   */
  private landingOf(
    event: Extract<BattleVisualEvent, { kind: "ability" }>,
    to: Point,
  ): { readonly at: Point; readonly follow: (() => Point | null) | null } {
    let best: CreepView | null = null;
    let near = 30 * 30;
    // A Bubble lands on Fomor's side, a spit or a bite on the other.
    const ownSide = event.ability === "bubble";
    for (const view of this.views.values()) {
      if (view.id === event.creepId || this.died.has(view.id) || !view.body.visible) continue;
      if (!view.snapshot || (view.snapshot.friendly === event.friendly) !== ownSide) continue;
      const dx = view.lastX - to.x;
      const dy = view.lastY - to.y;
      if (dx * dx + dy * dy < near) {
        near = dx * dx + dy * dy;
        best = view;
      }
    }
    if (best) {
      const id = best.id;
      const at = this.placeOf(id)?.mid ?? to;
      return { at, follow: () => this.placeOf(id)?.mid ?? null };
    }
    // A building: the middle of the nearest one, a little up its picture.
    let centre: Point | null = null;
    let closest = 90 * 90;
    for (const building of this.yard.buildings) {
      const middle = this.host.centreOf(building.id);
      if (!middle) continue;
      const dx = middle.x - to.x;
      const dy = middle.y - to.y;
      if (dx * dx + dy * dy < closest) {
        closest = dx * dx + dy * dy;
        centre = middle;
      }
    }
    return { at: centre ? { x: centre.x, y: centre.y - 20 } : { x: to.x, y: to.y - 20 }, follow: null };
  }

  /** Healing Mist: green crosses rise off each of Fomor's side inside its ring. */
  private healedBy(event: Extract<BattleVisualEvent, { kind: "ability" }>, ground: Point): void {
    if (event.radius <= 0) return;
    for (const view of this.views.values()) {
      const snapshot = view.snapshot;
      if (!snapshot || view.id === event.creepId || this.died.has(view.id)) continue;
      if (snapshot.friendly !== event.friendly || snapshot.hp >= snapshot.maxHp) continue;
      const dx = (view.lastX - ground.x) / event.radius;
      const dy = (view.lastY - ground.y) / (event.radius / 2);
      if (dx * dx + dy * dy > 1) continue;
      const id = view.id;
      this.painter.healOn(event.tick, () => this.placeOf(id), event.tick * 17 + id);
    }
  }

  /** The towers Ground Slam stuns and the buildings Acid Spit marks: dizzy stars, dripping acid. */
  private drawTowerMarks(stunned: readonly number[], marked: readonly number[], tick: number): void {
    if (!this.painter.ready) return;
    for (const id of stunned) {
      const top = this.towerTop(id);
      if (top) this.painter.dizzy(tick, { x: top.x, y: top.y - 8 }, id);
    }
    for (const id of marked) {
      const centre = this.host.centreOf(id);
      if (centre) this.painter.acidOn(tick, { x: centre.x, y: centre.y - 24 }, id);
    }
  }

  /**
   * Healing Mist (lead's vet, 27 Nov 2026): a green haze over its ring, and a
   * small green ring at the feet of each of Fomor's side inside it.
   */
  private mistOver(event: Extract<BattleVisualEvent, { kind: "ability" }>, ground: Point, colour: number): void {
    this.trailFx.mist(event.tick, ground, event.radius, colour);
    if (event.radius <= 0) return;
    for (const view of this.views.values()) {
      const snapshot = view.snapshot;
      if (!snapshot || view.id === event.creepId || this.died.has(view.id)) continue;
      if (snapshot.friendly !== event.friendly) continue;
      const dx = (view.lastX - ground.x) / event.radius;
      const dy = (view.lastY - ground.y) / (event.radius / 2);
      if (dx * dx + dy * dy <= 1) this.spawnRing(event.tick, { x: view.lastX, y: view.lastY }, 16, colour);
    }
  }

  /**
   * Korath's quake (issue #222): three orange rings on the ground, as
   * `G4QuakeGraphic` draws them (`champions/Korath.as:221-244`), the outer one
   * the quake's reach, fading like a splat. Drawing only.
   */
  private spawnQuake(tick: number, at: Point, radius: number): void {
    this.spawnRing(tick, at, radius, QUAKE_COLOUR);
    // And the stomp itself, a punchy blast inside the reach (feat/punchy-trial).
    this.punchy(tick, at, radius * 0.9, QUAKE_PUNCHY);
  }

  /** A punchy blast (feat/punchy-trial), new with the revamp, so never in the Classic look. */
  private punchy(tick: number, at: Point, radius: number, strength: PunchyStrength): void {
    if (!this.classic) this.blastFx.punchy(tick, at, radius, strength);
  }

  /**
   * The standing buildings with health within `reach` of `at` (world px), by
   * the nearer of their anchor corner and their middle, nearest first, but
   * `skip`: where a Fink's extra strikes land on buildings (`?labfx=`), as the
   * engine sends no event per building a splash reaches.
   */
  private buildingsNear(at: Point, reach: number, skip: number): { id: number; at: Point; wall: boolean }[] {
    const found: { id: number; at: Point; wall: boolean; far: number }[] = [];
    for (const building of this.yardBuildings) {
      if (building.id === skip || !this.maxHpById.has(building.id)) continue;
      // What a splash can reach (the engine's `splashable`): never a trap, which
      // a strike would give away, nor scenery.
      if (UNSPLASHED_CLASSES.has(buildingClass(building.type)) || UNTARGETABLE_TYPES.includes(building.type)) continue;
      if (this.damageApplied.get(building.id) === 0) continue;
      const far = Math.min(
        Math.hypot(building.worldX - at.x, building.worldY - at.y),
        Math.hypot(building.centreX - at.x, building.centreY - at.y),
      );
      if (far < reach) {
        found.push({ id: building.id, at: { x: building.centreX, y: building.centreY }, wall: buildingClass(building.type) === "wall", far });
      }
    }
    return found.sort((one, other) => one.far - other.far || one.id - other.id);
  }

  /** A building as the Lab effects see it: its middle, whether a wall, whether still standing. */
  private labBuilding(id: number): { id: number; at: Point; wall: boolean; standing: boolean } | null {
    const building = this.yardBuildings.find((one) => one.id === id);
    if (!building) return null;
    return {
      id,
      at: { x: building.centreX, y: building.centreY },
      wall: buildingClass(building.type) === "wall",
      standing: this.maxHpById.has(id) && this.damageApplied.get(id) !== 0,
    };
  }

  /** Three fading rings on the ground, radius wide: a quake, or a special move's burst. */
  private spawnRing(tick: number, at: Point, radius: number, colour: number): void {
    const rings = this.ringFx.take(at, radius, colour);
    this.splats.push({ tick, at, radius, disc: rings, gibs: [], ring: true });
  }

  /**
   * Shakes the yard on screen for a punchy blast: the renderer's root, by its
   * pivot, which the camera leaves alone. `dx`, `dy` are screen px.
   */
  private shakeYard(dx: number, dy: number): void {
    const root = this.overlay.parent;
    if (!root) return;
    const zoom = this.host.zoom ?? 1;
    root.pivot.set(dx / (zoom > 0 ? zoom : 1), dy / (zoom > 0 ? zoom : 1));
  }

  /** The drawn explosions, for tests and the dev hook. */
  get blasts(): BlastFx {
    return this.blastFx;
  }

  /** The Lab effects (`?labfx=`), or null with the switch off; for tests and the dev hook. */
  get labEffects(): LabFx | null {
    return this.labFx;
  }

  /** The pooled ground rings and their shared drawings, for tests. */
  get groundRings(): RingFx {
    return this.ringFx;
  }

  /** Rings on the ground (a splash, a Bolt's hop, a quake), for tests. */
  get ringCount(): number {
    return this.bursts.length;
  }

  private makeGib(): Sprite {
    const sprite = new Sprite(Texture.WHITE);
    sprite.scale.set(3 / Texture.WHITE.width);
    sprite.eventMode = "none";
    this.effects.addChild(sprite);
    return sprite;
  }

  private drawSplats(tick: number): void {
    let keep = 0;
    for (const splat of this.splats) {
      const age = tick - splat.tick;
      const lasts = splat.life ?? SPLAT_TICKS;
      if (age > lasts) {
        if (splat.ring) this.ringFx.release(splat.disc);
        else splat.disc.destroy();
        for (const gib of splat.gibs) {
          gib.sprite.visible = false;
          this.gibPool.push(gib.sprite);
        }
        continue;
      }
      this.splats[keep] = splat;
      keep += 1;
      const life = 1 - age / lasts;
      splat.disc.alpha = life;
      if (!splat.still) splat.disc.scale.set(1 + (1 - life) * 0.4);
      for (const gib of splat.gibs) {
        // Integrated once per frame rather than per tick: at 2x the gibs
        // simply fly for half as many frames, which is what faster means.
        gib.x += gib.vx;
        gib.y += gib.vy;
        gib.vy += 0.25;
        if (gib.y > splat.at.y) {
          gib.y = splat.at.y;
          gib.vy = 0;
          gib.vx *= 0.6;
        }
        gib.sprite.position.set(gib.x, gib.y);
        gib.sprite.alpha = life;
      }
    }
    this.splats.length = keep;
  }

  /* ── Buildings ──────────────────────────────────────────────────────── */

  /**
   * Shows every trap that has just gone off (issue #66): the renderer lifts
   * its concealment, `syncDamage` then draws it as the ruin its zero health
   * says, and a scorch marks the blast, as `BTRAP.Explode` did
   * (`client/scripts/BTRAP.as:88-153`). With the Classic look a thin fading
   * ring goes with it; the Modern look draws the trap explosion instead
   * (`BlastFx.trap`, a sample for the owner, beta 6) with Flash's trap sound.
   */
  /**
   * Shows the traps the engine says fired. `quiet`: ones that went off
   * unseen (a raid picked up after a hidden tab, {@link pickUpRaid}) show
   * only gone off and scorched, with no sound, blast or ring.
   */
  private revealTraps(fired: readonly number[], tick: number, quiet = false): void {
    for (const id of this.traps.sync(fired)) {
      this.host.setConcealed(id, false);
      const building = this.yard.buildings.find((candidate) => candidate.id === id);
      if (!building) continue;
      // `EFFECTS.Scorch(_mc.x, _mc.y + 5)`: just below the origin.
      const at = { x: building.worldX, y: building.worldY + 5 };
      // Flash's trap sound, in both looks; the Modern look's Heavy Trap adds a building's fall (owner's sample).
      if (!quiet) this.sounds.onTrap(this.juice !== "off" && building.type === HEAVY_TRAP);
      const scorch = new Graphics();
      scorch.ellipse(0, 0, 26, 13).fill({ color: SCORCH_COLOUR, alpha: 0.55 });
      scorch.position.set(at.x, at.y);
      this.effects.addChild(scorch);
      this.scorches.push(scorch);
      if (quiet) continue;
      // Modern: the trap explosion (a sample for the owner, beta 6), its fireball as big as the blast; the
      // blast is a circle round the footprint's middle, on screen root two times its radius across.
      const blast = trapStats(building.type)?.size;
      if (this.juice !== "off" && blast) {
        const middle = { x: building.worldX, y: building.worldY + 10 };
        const heavy = building.type === HEAVY_TRAP;
        this.blastFx.trap(tick, middle, blast * Math.SQRT2, heavy, this.effectsLow);
        continue;
      }
      const ring = new Graphics();
      ring.position.set(at.x, at.y);
      this.effects.addChild(ring);
      this.bursts.push({ tick, at, ring });
    }
  }

  private drawBursts(tick: number): void {
    let keep = 0;
    for (const burst of this.bursts) {
      const age = tick - burst.tick;
      if (age > BURST_TICKS) {
        burst.ring.destroy();
        continue;
      }
      this.bursts[keep] = burst;
      keep += 1;
      const life = 1 - age / BURST_TICKS;
      const radius = 10 + (1 - life) * 40;
      burst.ring.clear();
      burst.ring
        .ellipse(0, 0, radius, radius / 2)
        .stroke({ width: 3, color: 0xffb347, alpha: 0.9 * life });
      if (age <= 3) {
        burst.ring.circle(0, -8, 12 - age * 3).fill({ color: 0xffffff, alpha: 0.9 });
      }
    }
    this.bursts.length = keep;
  }

  /**
   * Hands the renderer a damage fraction for every building whose health has
   * changed since the last pass. `health` is the engine's map of buildings
   * below full health, so a building absent from it is whole; one already in
   * the map when the attack opened is drawn as damaged from the first frame,
   * which is what its saved condition shows anyway.
   */
  private syncDamage(health: Readonly<Record<string, number>>): void {
    for (const [key, hp] of Object.entries(health)) {
      const id = Number(key);
      const maxHp = this.maxHpById.get(id);
      const fraction = maxHp === undefined ? (hp <= 0 ? 0 : 1) : hp / maxHp;
      if (this.damageApplied.get(id) === fraction) continue;
      this.damageApplied.set(id, fraction);
      this.host.setBuildingDamage(id, fraction);
    }
  }
}

/** A hit's or wound's modifiers for its number: a crit, a cut, thorns (owner, beta 6). */
const modsOf = (event: {
  readonly bonus?: number;
  readonly reduced?: number;
  readonly thorns?: boolean;
}): NumberMods | undefined =>
  event.bonus === undefined && event.reduced === undefined && event.thorns !== true
    ? undefined
    : {
        ...(event.bonus === undefined ? {} : { bonus: event.bonus }),
        ...(event.reduced === undefined ? {} : { reduced: event.reduced }),
        ...(event.thorns === true ? { thorns: true } : {}),
      };
