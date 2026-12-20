import { Container, Graphics, Sprite, Text, type Texture } from "pixi.js";
import type { Point } from "@/game/yard/YardGrid";
import {
  BIG_FLASH_TICKS,
  BIG_LABEL_DRIFT,
  BIG_LABEL_TICKS,
  bigLabelPlan,
  bigLabelPose,
  bigLabelReach,
  bigLabelSide,
  bigLabelSize,
  bigLabelSpread,
  bigLabelWidth,
} from "./juice";
import {
  KORATH_BREATH_HIT_TICKS,
  KORATH_ID,
  KORATH_POWER_FIREBALL,
  KRAMPUS_ID,
  championLookId,
  KRAMPUS_SHARD_HIT_TICKS,
  hasFireball,
} from "@/game/combat/rules/champions";
import { MAX_CHAMPION_ABILITIES } from "@/game/combat/rules/championAbilities";
import { JET_LANDS_TICKS, JET_LASTS_TICKS } from "./breath/breathJet";
import { directionColumn } from "./monsterSprites";
import { StatusIconTextures, type StatusIcon } from "./statusIcons";

/**
 * The moments a creep makes during a battle that are not the creep itself
 * (issues #63 and #68): a ranged monster's projectile, the flash on the
 * building it lands on, the smoke when a building crosses into damaged or
 * destroyed, and the damage numbers over a monster that is hit.
 *
 * `AttackBattleLayer` owns the creep sprites and calls in here from its event
 * handler; this owns nothing that is in the depth-sorted yard. Everything is
 * drawn in the scene's overlay above the buildings and runs on the battle
 * tick, so 2x speed doubles all of it. The layer keeps the two things a creep
 * body does itself — the melee lunge and the red hurt tint — because they move
 * and tint the body sprite; the arithmetic for both lives here so it can be
 * tested without a renderer.
 *
 * ## What Flash did
 *
 * Fomor spawns a `FIREBALL` from its body, eight tenths of the way to the
 * target, every swing (`champions/Fomor.as:145-157`); Teratorn, Vorg, Zafreeti,
 * Rezghul and Sabnox override `rangedAttack` the same way with the magma
 * projectile (`creeps/Teratorn.as:17-22`). Gorgo, Drull, Korath and Krallen
 * have a reach of 35 to 90 yard units but stomp rather than shoot, so a
 * projectile is drawn for a ranged swing only when the monster is not one of
 * them. A building puffs smoke when it turns damaged and again, larger and
 * with a stream, when it is destroyed (`BFOUNDATION.as:1070-1092`,
 * `Smoke.as:83-101`). Flash's `MonsterBase.damaged` is an empty stub
 * (`MonsterBase.as:405`), so the damage numbers here are new: the owner asked
 * for them (#68).
 *
 * ## Whose shot looks like what
 *
 * Flash drew every one of those shots with one clip, `FIREBALL_CLIP`: frame 1
 * for damage, frame 2 for a heal (`FIREBALLS.as:84-89`), frame 3 for Fomor's
 * (`Fomor.as:155`), and the Teratorn's magma with an orange glow on top
 * (`FIREBALL.as:64-68`). A ranked D.A.V.E. fired two `rocket` sprites instead
 * (`creeps/DAVE.as:16-23`, `SPRITES.as:83`), each from a point jittered ten px
 * about its body. The owner asked for D.A.V.E., Fomor, Zafreeti and Vorg to
 * look their own, the two healers alike but not the same, so each has a
 * {@link ProjectileStyle}; everyone else keeps the fireball. Drawing only:
 * every shot still flies {@link PROJECTILE_TICKS} and carries what it did.
 */

/* ── Tick constants ─────────────────────────────────────────────────────── */

/** Ticks a melee lunge takes, out and back: 100 ms at 1x. */
export const LUNGE_TICKS = 8;
/** World px a lunging body moves toward its target at the peak. */
export const LUNGE_PX = 4;

/** Ticks a projectile is in the air: 200 ms at 1x. */
export const PROJECTILE_TICKS = 16;
/** Ticks the burst where it landed is shown. */
export const BURST_TICKS = 6;
/**
 * Ticks a style's landing is shown: a heal's plus a little longer, so it is
 * seen, and a rocket's pop and smoke. Drawing only; the shot has landed.
 */
export const HEAL_BURST_TICKS = 14;
export const ROCKET_BURST_TICKS = 8;
export const burstTicks = (style: ProjectileStyle): number =>
  HEALER_STYLES.has(style)
    ? HEAL_BURST_TICKS
    : style === "rocket"
      ? ROCKET_BURST_TICKS
      : style === "gobbard"
        ? GOBBARD_BURST_TICKS
        : BURST_TICKS;

/**
 * Gobbard's mortar (beta 12): its magma blob is in the air
 * {@link GOBBARD_FLIGHT_TICKS} (twice a shot's), on an arc
 * {@link gobbardArc} high, and splats for {@link GOBBARD_BURST_TICKS} over
 * {@link GOBBARD_SPLAT_PX} where it lands (about the engine's splash,
 * `GOBBARD_SPLASH_RADIUS` screen px, drawn a little inside it). Drawing only:
 * the engine dealt the blob and the splash on the swing.
 */
export const GOBBARD_FLIGHT_TICKS = 32;
export const GOBBARD_BURST_TICKS = 14;
export const GOBBARD_SPLAT_PX = 34;
/** The blob's arc: half the throw's length, never under 40 px, so a short lob still climbs. */
export const gobbardArc = (from: Point, to: Point): number =>
  Math.max(40, Math.hypot(to.x - from.x, to.y - from.y) * 0.5);
/** The blob's spin: one of its eight frames, a frame every two ticks. */
export const gobbardBlobFrame = (age: number, frames = 8): number =>
  ((Math.floor(Math.max(0, age) / 2) % frames) + frames) % frames;
/** World px the arc rises at its middle. */
export const ARC_HEIGHT = 12;

/**
 * A ranked Teratorn's fireball jumping on to the next building (#352) flies
 * as Flash's did: the same `FIREBALL` carries on at its 6 px a loop
 * (`creeps/Teratorn.as:19`, `FIREBALL.as:127-137`, ticked every loop at
 * `GLOBAL.as:1291`), so a jump of 60 px is in the air for 10 ticks.
 */
export const JUMP_PX_PER_TICK = 6;
/** The fewest ticks a jump is in the air, so a short one is still seen. */
const JUMP_MIN_TICKS = 4;

/** Ticks a struck building is drawn flashed. */
export const FLASH_TICKS = 3;
/** Ticks before the same building may flash again, so a mob does not strobe it. */
export const FLASH_COOLDOWN_TICKS = 12;

/** Ticks a hurt creep's body is tinted red. */
export const HURT_TICKS = 6;

/**
 * Damage numbers, as `ATTACK.damage` (`ATTACK.as:773-800`) and
 * `ParticleDamageItem.as:24-45, :71-80` drew them: bold red over a dark
 * outline, rising 25 px over half a second with a cubic ease-in-out, then
 * gone; healing green with a plus. At most three per target within 400 ms —
 * the second shifted right ten px a digit, the third left — and twenty alive
 * at once (`ParticleText.as:14-31`).
 */
/** Ticks a number lives: 0.5 s at 1x. */
export const LABEL_TICKS = 40;
/** World px a number rises over its life. */
export const LABEL_RISE = 25;
/** Ticks over which a number fades at the end, so it does not pop off. */
const LABEL_FADE_TICKS = 8;
/** Numbers alive at once; a new one past this is not shown. */
export const LABEL_MAX = 20;
/** Numbers one target may show within `LABEL_WINDOW_TICKS`. */
export const LABEL_PER_TARGET = 3;
/** The window those are counted in: 400 ms at 1x. */
export const LABEL_WINDOW_TICKS = 32;
/** World px the second and third number of a target shift, per digit. */
export const LABEL_DIGIT_SHIFT = 10;
/** World px above a building's footprint middle its numbers start. */
export const BUILDING_NUMBER_LIFT = 24;

/** Ticks a smoke puff lives. */
export const SMOKE_TICKS = 40;
/** Puffs in a poof: a building turning damaged, and one being destroyed. */
const POOF_PUFFS = { damaged: 4, destroyed: 8 } as const;
/** World px a destroyed building's puffs are still being added for. */
const STREAM_TICKS = 60;
const STREAM_EVERY = 10;

/** Colours. */
const FIREBALL_CORE = 0xfff0a0;
const FIREBALL_BODY = 0xff8c1a;
const FIREBALL_TAIL = 0xd94a12;
const SMOKE_COLOUR = 0x5a5a5a;
/** Health the viewer's own side lost: red, as Flash showed every number. */
export const LABEL_COLOUR = 0xff0000;
/** Health the other side lost: white (owner, beta 8, option B). */
export const LABEL_FOE_COLOUR = 0xffffff;
export const LABEL_HEAL_COLOUR = 0x39d353;
const LABEL_STROKE = 0x1a0a0a;
/** The dark edge round a red or green number, and the heavier one a white number keeps on sand and snow. */
export const LABEL_STROKE_WIDTH = 3;
export const LABEL_FOE_STROKE_WIDTH = 4;
/** "(+X)": extra damage, a Crabatron's crit (owner, beta 6). */
export const LABEL_BONUS_COLOUR = 0xff9a1f;
/** "(-X)": damage taken off, an Octo-ooze's weakening or Fomor's armour (owner, beta 6). */
export const LABEL_REDUCED_COLOUR = 0xa8dcff;
/** A word over a creep (a champion ability's name): pale gold, read on lava and grass. */
export const LABEL_WORD_COLOUR = 0xffe7a3;
/** No modifier, but a number kept apart: never summed into another, nor another into it ("0", a dodge). */
const UNMERGED: NumberMods = {};
/** The modifier's size beside its number. */
const LABEL_EXTRA_SHARE = 0.8;
/** A crit's number pops this much larger, then settles over {@link CRIT_POP_TICKS}. */
export const CRIT_POP = 0.45;
export const CRIT_POP_TICKS = 12;
/** The thorn mark in front of an Ichi's reflected damage: its height against the number's size. */
const THORN_MARK_SHARE = 1.1;
/** The Modern look's numbers, and the plain bold the Classic look's take (owner, beta 6). */
const MODERN_FONT = "Titan One, sans-serif";
const CLASSIC_FONT = "Verdana, Arial, sans-serif";
const THORN_MARK: StatusIcon = { id: "thorns", label: "Thorns" };

/** A crit's extra size at `age` ticks: {@link CRIT_POP} at first, back to none by {@link CRIT_POP_TICKS}. */
export const critPop = (age: number): number =>
  age >= CRIT_POP_TICKS ? 1 : 1 + CRIT_POP * (1 - Math.max(0, age) / CRIT_POP_TICKS);

/**
 * What else a number says (owner, beta 6): "(+X)" in orange for extra damage
 * (a crit), "(-X)" in pale blue for damage taken off, and a small thorn in
 * front of an Ichi's reflected damage. A crit's number pops larger for a moment.
 */
export interface NumberMods {
  /** Damage a crit added, shown as "(+X)". */
  readonly bonus?: number;
  /** Damage a weakening or armour took off, shown as "(-X)". */
  readonly reduced?: number;
  /** Reflected by an Ichi's thorns. */
  readonly thorns?: boolean;
}

/** Whether `mods` adds anything to a number. */
export const hasMods = (mods: NumberMods | undefined): mods is NumberMods =>
  mods !== undefined &&
  ((mods.bonus ?? 0) >= 0.5 || (mods.reduced ?? 0) >= 0.5 || mods.thorns === true);

/** The modifier's text and colour, or null: a bonus over a cut when both are on. */
export const modText = (mods: NumberMods | undefined): { text: string; colour: number } | null => {
  if (!mods) return null;
  const bonus = Math.round(mods.bonus ?? 0);
  if (bonus > 0) return { text: `(+${bonus})`, colour: LABEL_BONUS_COLOUR };
  const reduced = Math.round(mods.reduced ?? 0);
  if (reduced > 0) return { text: `(-${reduced})`, colour: LABEL_REDUCED_COLOUR };
  return null;
};

/**
 * The champions that stomp: a long reach in the stats, no projectile in Flash.
 * Krampus (G6) punches too. Korath's Breath of Fire and Krampus's Ice Shards
 * at a flyer are shots, drawn on their own ({@link flyerShotOf}).
 */
const STOMPING_CHAMPIONS: ReadonlySet<string> = new Set(["G1", "G2", "G4", "G5", "G6"]);

/**
 * How a shot is drawn. `fireball` is everyone's but these four: D.A.V.E.'s
 * rockets, Fomor's magenta bolt, and the two healers' green shots.
 */
/** `none`: lands as a shot does (numbers, flash) but draws nothing in flight (the krampus-fx bake-off draws it). */
export type ProjectileStyle =
  | "fireball"
  | "rocket"
  | "fomor"
  | "zafreeti"
  | "vorg"
  | "frostball"
  | "gobbard"
  | "none";

const STYLE_BY_MONSTER: Readonly<Record<string, ProjectileStyle>> = {
  C12: "rocket", // D.A.V.E.
  G3: "fomor",
  C15: "zafreeti",
  C16: "vorg",
  // Krampus's Ice Shards (beta 10): ice, not Korath's fire.
  G6: "frostball",
  // Gobbard's lobbed magma blob (beta 12): a high mortar arc, a splat where it lands.
  IC9: "gobbard",
};

/**
 * The style a monster's ranged swing is drawn in. A frost monster's fireball
 * is a frostball (beta 10, `frost.ts`: a frost Teratorn's chills towers).
 */
export const projectileStyle = (monsterId: string, frost = false): ProjectileStyle => {
  const style = STYLE_BY_MONSTER[championLookId(monsterId)] ?? "fireball";
  return frost && style === "fireball" ? "frostball" : style;
};

/** The frostball's ice: a pale blue haze, an icy body, a white core and sparkles. */
const FROST_GLOW = 0x7fd4ff;
const FROST_BODY = 0xb8ecff;
const FROST_CORE = 0xffffff;
const FROST_TAIL = 0x9fe4ff;

/**
 * The healers' styles: Zafreeti and Vorg, the only monsters that heal
 * (`targetGroup` 5, `CreepBase.as:195-196`). They share a soft green glow and
 * a plus that sparkles where the heal lands; each has its own tint and trail.
 */
export const HEALER_STYLES: ReadonlySet<ProjectileStyle> = new Set(["zafreeti", "vorg"]);

/** Fomor's bolt, in its own magenta. */
const FOMOR_GLOW = 0xd23cff;
const FOMOR_BODY = 0xff5ad2;
const FOMOR_CORE = 0xffe2f7;
const FOMOR_TAIL = 0xa03ce6;

/** The healers: Zafreeti's sea-green, from the blue orb in its shell; Vorg's lime, from its body. */
const HEAL_TINTS: Readonly<Record<"zafreeti" | "vorg", { glow: number; body: number; core: number }>> = {
  zafreeti: { glow: 0x5cf0d2, body: 0x2fd9b4, core: 0xeafff9 },
  vorg: { glow: 0xc8f25a, body: 0x9ee03a, core: 0xfbffe6 },
};
const HEAL_PLUS = 0xffffff;

/** D.A.V.E.'s rockets: the trail of smoke, the flame, and the drawn body before the sheet is in. */
const ROCKET_SMOKE = 0xc8c8c8;
const ROCKET_FLAME = 0xffb428;
const ROCKET_BODY = 0xd0d0d0;
const ROCKET_NOSE = 0xe04848;
/** Columns of the `rocket` sheet: 11.25 degrees apiece, clockwise from east (`SPRITES.as:355-359`). */
export const ROCKET_DIRECTIONS = 32;
/** World px each of the pair sits off the line to the target, either side. */
export const ROCKET_SPREAD = 7;

/* ── Pure arithmetic ────────────────────────────────────────────────────── */

/**
 * How far along a lunge a body is, in px toward its target: a half sine that
 * peaks at `LUNGE_PX` halfway through and is 0 outside `[0, LUNGE_TICKS]`.
 */
export const lungeOffset = (age: number): number => {
  if (age < 0 || age >= LUNGE_TICKS) return 0;
  return Math.sin((age / LUNGE_TICKS) * Math.PI) * LUNGE_PX;
};

/** Ticks a fireball's jump from one building to the next is in the air. */
export const jumpTicks = (from: Point, to: Point): number =>
  Math.max(JUMP_MIN_TICKS, Math.ceil(Math.hypot(to.x - from.x, to.y - from.y) / JUMP_PX_PER_TICK));

/**
 * Where a projectile is `age` ticks into a `flight`-tick flight: a line with a
 * small arc, or a straight line for an `arc` of 0 (a rocket).
 */
export const flightPoint = (
  from: Point,
  to: Point,
  age: number,
  flight = PROJECTILE_TICKS,
  arc = ARC_HEIGHT,
): Point => {
  const t = Math.max(0, Math.min(1, age / flight));
  return {
    x: from.x + (to.x - from.x) * t,
    y: from.y + (to.y - from.y) * t - Math.sin(t * Math.PI) * arc,
  };
};

/**
 * Where the two rockets of a D.A.V.E. volley start and end: either side of the
 * line, `ROCKET_SPREAD` off it, one a little ahead of the other so a volley is
 * not a mirror image. Flash jittered each start at random by up to ten px
 * (`creeps/DAVE.as:18-22`); these are fixed, so a replay draws the same pair.
 */
export const rocketPair = (from: Point, to: Point): Array<{ from: Point; to: Point }> => {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const length = Math.hypot(dx, dy) || 1;
  const across = { x: -dy / length, y: dx / length };
  const along = { x: dx / length, y: dy / length };
  return [1, -1].map((side) => ({
    from: {
      x: from.x + across.x * ROCKET_SPREAD * side + along.x * (side > 0 ? 3 : -3),
      y: from.y + across.y * ROCKET_SPREAD * side + along.y * (side > 0 ? 3 : -3),
    },
    // They close on the target and burst a few px apart, so both pops are seen.
    to: { x: to.x + across.x * 3 * side, y: to.y + across.y * 3 * side },
  }));
};

/** Cubic ease-in-out, as Flash's `Cubic.easeInOut` tween. */
const easeInOutCubic = (t: number): number =>
  t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;

/**
 * A number's rise and alpha at `age`: 25 px up with a cubic ease-in-out over
 * its life (`ParticleDamageItem.as:71-80`), fully opaque until the last few
 * ticks, when it fades rather than popping off.
 */
export const labelPose = (age: number): { rise: number; alpha: number } => {
  const t = Math.max(0, Math.min(1, age / LABEL_TICKS));
  const left = LABEL_TICKS - age;
  return {
    rise: easeInOutCubic(t) * LABEL_RISE,
    alpha: left >= LABEL_FADE_TICKS ? 1 : Math.max(0, left / LABEL_FADE_TICKS),
  };
};

/** Where a target's `index`-th number within the window sits sideways: 0, right, left. */
export const labelShift = (index: number, digits: number): number => {
  if (index === 1) return LABEL_DIGIT_SHIFT * digits;
  if (index === 2) return -LABEL_DIGIT_SHIFT * digits;
  return 0;
};

/** Whether a swing is drawn as a projectile: from range, and not a stomper. */
export const drawsProjectile = (monsterId: string, ranged: boolean): boolean =>
  ranged && !STOMPING_CHAMPIONS.has(championLookId(monsterId));

/* ── Champion shots at flyers ───────────────────────────────────────────── */

/**
 * The two champion blows at a flyer that are shots, not blows: Korath's
 * Breath of Fire (power 2 from level 4, `Korath.as:72-75`, `:110-115`) and
 * Krampus's Ice Shards (from level 4, B10-11). Flash's Korath spawns his
 * magma `FIREBALL` at a flyer and lands no blow (`Korath.as:110-115`). The
 * engine deals Korath's {@link KORATH_BREATH_HIT_TICKS} after the swing and
 * Krampus's {@link KRAMPUS_SHARD_HIT_TICKS} after it (`landFlyerShots`); the drawing
 * throws them from the champion's head, plays no lunge, and shows the
 * flyer's loss when the shot lands, as a building's (#77). At anything on
 * the ground both stamp and punch ({@link drawsProjectile}). Drawing only.
 */
export type FlyerShotKind = "breathOfFire" | "iceShards";

/**
 * Which shot a champion's blow at a creep is, or null for a blow. `power` is
 * Korath's power level when the drawing knows it; left out, his level
 * decides, as the engine lets him reach a flyer only with his fireball
 * (`championReach`). The raid Krampus's shards come with his level alone; a
 * player's own Krampus's with his crystal count, his power level, which,
 * left out, is taken as all three (he reaches a flyer only with his shards).
 */
export const flyerShotOf = (
  monsterId: string,
  level: number,
  quarryFlying: boolean,
  power?: number,
): FlyerShotKind | null => {
  if (!quarryFlying) return null;
  if (monsterId === KORATH_ID) {
    return hasFireball(KORATH_ID, level, power ?? KORATH_POWER_FIREBALL) ? "breathOfFire" : null;
  }
  if (championLookId(monsterId) === KRAMPUS_ID) {
    return hasFireball(monsterId, level, power ?? MAX_CHAMPION_ABILITIES) ? "iceShards" : null;
  }
  return null;
};

/**
 * How a flyer shot is drawn: THE hook its painted art plugs into (owner,
 * 1 Dec 2026: a painted Breath of Fire, a short jet of flame from Korath's
 * mouth to the flyer on each swing, will replace the placeholder ball).
 *
 * - `travel`: something flies from the head to the flyer and lands at `lands`.
 * - `jet`: a jet stretches from the mouth to the flyer, reaching it at
 *   `lands` and drawn for `lasts` ticks in all.
 *
 * `lands` is all the rest of the layer reads: the flyer's number, tint and
 * health bar wait until then. A painted look sets its own `form`, `lands`
 * and `lasts` here and draws itself in `AttackBattleLayer.paintFlyerShot`,
 * which gets a {@link FlyerShotCue}; `placeholder` is what CreepFx draws while
 * there is no painted art (or it is not loaded).
 */
export interface FlyerShotLook {
  readonly form: "travel" | "jet";
  /** Ticks from the swing to the hit landing on the flyer. */
  readonly lands: number;
  /** Ticks a jet is drawn in all; a `travel` shot's burst follows its landing. */
  readonly lasts?: number;
  /** The plain shot CreepFx draws in its place. */
  readonly placeholder: ProjectileStyle;
}

/**
 * Ticks a flyer shot is in the air: 300 ms at 1x, half as long again as a
 * monster's shot ({@link PROJECTILE_TICKS}), so a short throw is seen to fly.
 */
export const FLYER_SHOT_TICKS = 24;

export const FLYER_SHOT_LOOKS: Readonly<Record<FlyerShotKind, FlyerShotLook>> = {
  // Until the painted jet: Flash's magma FIREBALL (`FIREBALLS.TYPE_MAGMA`), the Teratorn's fireball here.
  // It lands as the engine's hit does (owner, 5 Dec 2026: the breath's damage lands 275 ms after he breathes).
  breathOfFire: { form: "travel", lands: KORATH_BREATH_HIT_TICKS, placeholder: "fireball" },
  // Today's shard, neon's baked one (`FrostBakeFx.shard`, its flight stretched to this), the plain frostball until its
  // atlas is in: drawn only if the painted volley's art (`iceShard/iceShardFx.ts`, `iceShardLook`) fails to load.
  // It lands as the engine's hit does (owner, 2 Dec 2026: the shard's damage lands 0.5 s after the shot).
  iceShards: { form: "travel", lands: KRAMPUS_SHARD_HIT_TICKS, placeholder: "frostball" },
};

/**
 * Korath's painted Breath of Fire (`breath/breathJet.ts`, the Cinder-Wedge): a jet that reaches the flyer
 * 275 ms after the swing, as the engine's hit lands (owner, 5 Dec 2026), and is gone by ~0.9 s. If its art
 * fails to load, the `breathOfFire` look above (the placeholder ball) is used.
 */
export const BREATH_JET_LOOK: FlyerShotLook = {
  form: "jet",
  lands: JET_LANDS_TICKS,
  lasts: JET_LASTS_TICKS,
  placeholder: "fireball",
};

/** World px from head to flyer at which a flyer shot is thrown at full size. */
export const FULL_THROW_GAP = 120;
/** World px from head to flyer at and under which it is thrown smallest. */
export const SHORT_THROW_GAP = 30;
/** At the shortest gaps it is drawn at this share of its size. */
export const SHORT_THROW_SCALE = 0.5;

/**
 * How a flyer shot is thrown across `gap` world px from the champion's head
 * to the flyer: always straight, from his head to the flyer, no arc (owner,
 * 1 Dec 2026: "direct rather than in an arc shape"). At today's reach (65)
 * the flyer hovers over him and the gap is 20 to 30 px (measured, 1 Dec
 * 2026), less than neon's 48 to 56 px ice spear, so the shot is drawn
 * smaller there and is seen to leave and land; the longer the gap, the
 * closer to full size.
 */
export const throwShape = (gap: number): { readonly scale: number; readonly arc: number } => {
  const t = Math.max(0, Math.min(1, (gap - SHORT_THROW_GAP) / (FULL_THROW_GAP - SHORT_THROW_GAP)));
  return { scale: SHORT_THROW_SCALE + (1 - SHORT_THROW_SCALE) * t, arc: 0 };
};

/** One flyer shot, as the hook gets it. */
export interface FlyerShotCue {
  readonly kind: FlyerShotKind;
  /** The swing's tick. */
  readonly tick: number;
  readonly casterId: number;
  readonly targetId: number;
  /** The champion's level, 4 to 6: a painted look may grow with it. */
  readonly level: number;
  /** World px: the champion's head ({@link headPoint}), where a jet starts; the placeholder ball starts a fifth of the way on. */
  readonly from: Point;
  /** World px: the flyer in the air, where it is drawn. */
  readonly to: Point;
  readonly look: FlyerShotLook;
}

/**
 * Where a walking champion's head is in its cell, as shares of the height
 * from the cell's top to its feet: how far down, and how far it leans
 * toward the target. Measured on the Level 6 sheets at 208% (1 Dec 2026):
 * Korath's cell has a lot of room over him, his face is low at its front.
 */
export const HEAD_SPOTS: Readonly<Record<string, { readonly drop: number; readonly lead: number }>> = {
  G4: { drop: 0.63, lead: 0.18 },
  G6: { drop: 0.42, lead: 0.29 },
};
/** Any other walker's head: high on the body. */
export const HEAD_SPOT = { drop: 0.3, lead: 0.35 } as const;

/**
 * Flash's fireball starts a fifth of the way from Korath's head to the flyer:
 * `Point.interpolate(head, target, 0.8)` is eight tenths head
 * (`Korath.as:111`).
 */
export const FLASH_SHOT_LEAD = 0.2;

/**
 * A walking champion's head, where a shot at a flyer leaves him, leaning
 * toward the target ({@link HEAD_SPOTS}). `feet` is his ground point and
 * `top` the world y of the top of his cell. A painted jet starts here.
 */
export const headPoint = (feet: Point, top: number, target: Point, monsterId = ""): Point => {
  const spot = HEAD_SPOTS[championLookId(monsterId)] ?? HEAD_SPOT;
  const tall = Math.max(1, feet.y - top);
  const dx = target.x - feet.x;
  const side = dx === 0 ? 0 : Math.sign(dx) * Math.min(Math.abs(dx), tall * spot.lead);
  return { x: feet.x + side, y: top + tall * spot.drop };
};

/** Where Flash's fireball appears: a fifth of the way from the head to the target ({@link FLASH_SHOT_LEAD}). */
export const flashShotStart = (head: Point, target: Point): Point => ({
  x: head.x + (target.x - head.x) * FLASH_SHOT_LEAD,
  y: head.y + (target.y - head.y) * FLASH_SHOT_LEAD,
});

/**
 * Where a big flyer's shot leaves its body: the mouth, low on the cell and
 * toward the target. The old start (ground point lifted by a fixed height)
 * ignored the cell, so a tall flyer such as Fomor fired from the top of its
 * head. `cell` is the drawn cell's top-left and size in world px; the mouth
 * sits `MOUTH_REACH` of the cell's width out along the way to the target
 * and `MOUTH_DROP` of its height down from the top, nudged by the aim.
 */
export const MOUTH_REACH = 0.3;
export const MOUTH_DROP = 0.62;
export const MOUTH_AIM = 0.12;

export const mouthPoint = (
  cell: { readonly x: number; readonly y: number; readonly width: number; readonly height: number },
  target: Point,
): Point => {
  const cx = cell.x + cell.width / 2;
  const cy = cell.y + cell.height * MOUTH_DROP;
  const dx = target.x - cx;
  const dy = target.y - cy;
  const length = Math.hypot(dx, dy);
  if (length === 0) return { x: cx, y: cy };
  return {
    x: cx + (dx / length) * cell.width * MOUTH_REACH,
    y: cy + (dy / length) * cell.height * MOUTH_AIM,
  };
};

/**
 * Fomor's drawn mouth for his painted bolt: like {@link mouthPoint}, but reached along the way his drawing faces
 * (`facing`, radians, the heading his sheet column shows) instead of toward the target. He spits steeply down
 * while drawn side-on, so the target's way put the shot under his chin, and the launch flash on his jaw
 * (owner, desk 2 Dec 2026). The reach and drop were set on the open jaws at 200% (marker films, 2 Dec 2026).
 * Drawing only: the shot still lands where and when it did.
 */
export const FACING_MOUTH_REACH = 0.36;
export const FACING_MOUTH_DROP = 0.69;
/** Classic's Flash Fomor has a longer, lower snout than the Modern repaint. */
export const FACING_MOUTH_REACH_CLASSIC = 0.45;
export const FACING_MOUTH_DROP_CLASSIC = 0.77;

export const facingMouthPoint = (
  cell: { readonly x: number; readonly y: number; readonly width: number; readonly height: number },
  facing: number,
  classic = false,
): Point => ({
  x: cell.x + cell.width / 2 + Math.cos(facing) * cell.width * (classic ? FACING_MOUTH_REACH_CLASSIC : FACING_MOUTH_REACH),
  y:
    cell.y +
    cell.height * (classic ? FACING_MOUTH_DROP_CLASSIC : FACING_MOUTH_DROP) +
    Math.sin(facing) * cell.height * MOUTH_AIM,
});

/* ── The effects ────────────────────────────────────────────────────────── */

/** What the effects ask the layer for each frame. */
export interface CreepFxHost {
  /** A creep's ground point and the world y of the top of its body, or null once gone. */
  creepAnchor(id: number): { readonly ground: Point; readonly top: number } | null;
  /** Switches a building's hit flash on or off. */
  flashBuilding(id: number, on: boolean): void;
  /** The camera's zoom, so a number keeps its size on screen. */
  zoom(): number;
  /** Whose side the player watching is on, for the numbers' colours; the attacker's when left out. */
  readonly viewer?: Side;
  /**
   * A projectile carrying `amount` of a building's health has landed (#77):
   * the host shows the building's loss from now, not from the swing.
   */
  landed?(buildingId: number, amount: number): void;
  /**
   * The `rocket` sheet's cell for a heading column, or null until the sheet
   * is in; a rocket is drawn by hand until then, and without a host for it.
   */
  rocketCell?(column: number): Texture | null;
  /**
   * Gobbard's blob sheet's spin frame `frame` (`gobbardSprites.ts`), or null
   * until it is in; the blob is drawn by hand until then.
   */
  blobCell?(frame: number): Texture | null;
}

/** The two sides of a battle: the attacking army, and the yard with its bunkers' monsters and caged champion. */
export type Side = "attacker" | "defender";

/**
 * What a number says: health one side lost, or health gained (green, with a
 * plus). A loss is red when it is the viewer's own side's and white when it
 * is the other side's ({@link numberColour}; owner, beta 8).
 */
export type NumberKind = "attackerLoss" | "defenderLoss" | "heal";

/** The kind of number a loss to `side` is. */
export const lossOf = (side: Side): NumberKind => (side === "defender" ? "defenderLoss" : "attackerLoss");

/**
 * A number's colour seen by `viewer` (owner, beta 8, "by side"): red when the
 * viewer's own side loses health, white when the other side does, green for
 * a heal. The attacker sees its monsters' hits on the yard and its defenders
 * in white and its own wounds in red; a player watching their own yard
 * raided sees the reverse.
 */
export const numberColour = (kind: NumberKind, viewer: Side): number => {
  if (kind === "heal") return LABEL_HEAL_COLOUR;
  const own = kind === (viewer === "defender" ? "defenderLoss" : "attackerLoss");
  return own ? LABEL_COLOUR : LABEL_FOE_COLOUR;
};

interface Projectile {
  readonly tick: number;
  readonly from: Point;
  readonly to: Point;
  /** The building to flash when it lands, or -1. */
  readonly buildingId: number;
  readonly big: boolean;
  /** Health the swing took off, shown over the building when it lands. */
  readonly amount: number;
  /** The number's crit or weakening, shown with it. */
  readonly mods?: NumberMods;
  /** Ticks it is in the air. */
  readonly flight: number;
  readonly style: ProjectileStyle;
  /** World px it rises at its middle; {@link ARC_HEIGHT} when left out (0 for a flyer shot, thrown straight). */
  readonly arc?: number;
  landed: boolean;
}

interface Puff {
  readonly tick: number;
  readonly graphic: Graphics;
  readonly x: number;
  readonly y: number;
  readonly drift: number;
  readonly radius: number;
}

interface Stream {
  readonly at: Point;
  readonly until: number;
  next: number;
}

interface Label {
  readonly text: Text;
  /** The "(+X)" or "(-X)" beside it; hidden for a plain number. */
  readonly extra: Text;
  /** The thorn in front of an Ichi's reflected damage; hidden otherwise. */
  readonly mark: Sprite;
  /** A crit: it pops larger as it appears. */
  crit: boolean;
  /** Has a modifier or a mark, so no later hit is added into it. */
  modded: boolean;
  /** The target it counts against: `creep:5`, `building:12`. */
  key: string;
  /** The creep it follows, or -1 for a number fixed where it was made. */
  follow: number;
  bornTick: number;
  amount: number;
  /** Sideways shift for the second and third number of a target. */
  shiftX: number;
  /** World px a juiced number drifts sideways over its life. */
  drift: number;
  /** A juiced number's size at rest, before the camera's zoom. */
  size: number;
  /** A juiced number's place by its target: 0 the middle, 1 right, -1 left. */
  side: number;
  /** The tick a later hit was last added into a juiced number, or null. */
  mergedTick: number | null;
  /** Where it was last anchored, for after the creep is gone. */
  x: number;
  y: number;
}

export class CreepFx {
  /** Everything here, in the overlay: projectiles, then smoke, then numbers. */
  readonly root = new Container();
  private readonly fire = new Graphics();
  /** D.A.V.E.'s rockets, from the `rocket` sheet, over their smoke in `fire`. */
  private readonly rockets = new Container();
  private readonly smoke = new Container();
  private readonly labels = new Container();
  /** Effects that must read over the smoke but stay under the numbers (Project X's acid ring); made when first asked. */
  private overSmokeLayer: Container | null = null;

  private readonly projectiles: Projectile[] = [];
  private readonly rocketSprites: Sprite[] = [];
  private readonly blobSprites: Sprite[] = [];
  private readonly puffs: Puff[] = [];
  private readonly puffPool: Graphics[] = [];
  private readonly streams: Stream[] = [];
  private readonly flashUntil = new Map<number, number>();
  private readonly flashStarted = new Map<number, number>();
  private readonly active: Label[] = [];
  private readonly labelPool: Label[] = [];
  /** Live numbers per target, oldest first, for the per-target cap and shifts. */
  private readonly labelsByKey = new Map<string, Label[]>();
  private tick = 0;
  private poofs = 0;

  /** `juiced` draws the bigger flash and bouncier numbers (feat/attack-juice-demo). */
  constructor(
    private readonly host: CreepFxHost,
    private readonly reducedMotion = false,
    private readonly juiced = false,
    /** Whether hits show their numbers (#68); both looks show them since beta 6 (owner). */
    private readonly numbers = true,
    /** The Classic look's plain bold numbers rather than Titan One (owner, beta 6). */
    private readonly classicFont = false,
    private readonly marks: StatusIconTextures = new StatusIconTextures(),
  ) {
    for (const layer of [this.root, this.fire, this.rockets, this.smoke, this.labels]) {
      layer.eventMode = "none";
    }
    this.root.addChild(this.fire, this.rockets, this.smoke, this.labels);
  }

  /** A layer over the projectiles and smoke, under the damage numbers. */
  overSmoke(): Container {
    if (!this.overSmokeLayer) {
      this.overSmokeLayer = new Container();
      this.overSmokeLayer.eventMode = "none";
      this.root.addChildAt(this.overSmokeLayer, this.root.getChildIndex(this.labels));
    }
    return this.overSmokeLayer;
  }

  /* ── Adding ─────────────────────────────────────────────────────────── */

  /**
   * A projectile from a monster's body to a target. On arrival it flashes
   * `buildingId` and shows `amount` over it, so the number lands with the shot.
   * `tick` may be ahead of now: a fireball's jump leaves when the one before
   * it lands, and nothing is drawn until then. A `rocket` is a pair, as
   * D.A.V.E. fired two (`creeps/DAVE.as:18-19`); the first carries the
   * number, so the building still shows one loss when they land together.
   */
  projectile(
    tick: number,
    from: Point,
    to: Point,
    buildingId: number,
    big: boolean,
    amount = 0,
    flight = PROJECTILE_TICKS,
    style: ProjectileStyle = "fireball",
    mods?: NumberMods,
    arc?: number,
  ): void {
    if (style !== "rocket") {
      this.projectiles.push({
        tick,
        from,
        to,
        buildingId,
        big,
        amount,
        flight,
        style,
        landed: false,
        ...(hasMods(mods) ? { mods } : {}),
        ...(arc !== undefined ? { arc } : {}),
      });
      return;
    }
    rocketPair(from, to).forEach((pair, index) => {
      this.projectiles.push({
        tick,
        from: pair.from,
        to: pair.to,
        buildingId,
        big,
        amount: index === 0 ? amount : 0,
        ...(index === 0 && hasMods(mods) ? { mods } : {}),
        flight,
        style,
        landed: false,
      });
    });
  }

  /** Flashes a building for `FLASH_TICKS`, unless it flashed a moment ago. */
  flash(buildingId: number, tick: number): void {
    if (buildingId < 0) return;
    const started = this.flashStarted.get(buildingId);
    if (started !== undefined && tick - started < FLASH_COOLDOWN_TICKS) return;
    this.flashStarted.set(buildingId, tick);
    if (!this.flashUntil.has(buildingId)) this.host.flashBuilding(buildingId, true);
    this.flashUntil.set(buildingId, tick + (this.juiced ? BIG_FLASH_TICKS : FLASH_TICKS));
  }

  /**
   * Smoke at a building's middle: a small poof for turning damaged, a large
   * one and a stream of further puffs for being destroyed.
   */
  poof(tick: number, at: Point, destroyed: boolean): void {
    this.poofs += 1;
    const count = destroyed ? POOF_PUFFS.destroyed : POOF_PUFFS.damaged;
    const spread = destroyed ? 18 : 10;
    for (let index = 0; index < count; index += 1) {
      const angle = ((index + 0.5) / count) * Math.PI * 2 + tick * 0.31;
      this.addPuff(
        tick,
        at.x + Math.cos(angle) * spread,
        at.y + Math.sin(angle) * spread * 0.5,
        destroyed ? 9 : 6,
      );
    }
    if (destroyed && !this.reducedMotion) {
      this.streams.push({ at, until: tick + STREAM_TICKS, next: tick + STREAM_EVERY });
    }
  }

  /**
   * A number over a target: health a creep or building lost, or health a
   * creep gained. `key` names the target for the per-target cap; `follow` is
   * the creep the number rides on, or -1 to stay where it was made. A fourth
   * number for one target inside the window, or a twenty-first anywhere, is
   * not shown, as Flash dropped them.
   */
  number(
    tick: number,
    key: string,
    follow: number,
    amount: number,
    at: Point,
    kind: NumberKind,
    mods?: NumberMods,
  ): void {
    if (!this.numbers) return;
    const shown = Math.max(1, Math.round(Math.abs(amount)));
    this.show(tick, key, follow, shown, at, kind, hasMods(mods) ? mods : undefined);
  }

  /**
   * A plain "0" over a creep, in the damage numbers' own style and colour: a
   * hit a ranked Malphus dodged (Lab "Dodge"; owner, 1 Dec 2026: only the 0,
   * no word, in every look). It is never summed into another number, nor
   * another into it.
   */
  zero(tick: number, key: string, follow: number, at: Point, kind: NumberKind): void {
    if (!this.numbers) return;
    this.show(tick, key, follow, 0, at, kind, UNMERGED);
  }

  private show(
    tick: number,
    key: string,
    follow: number,
    shown: number,
    at: Point,
    kind: NumberKind,
    modded: NumberMods | undefined,
  ): void {
    if (this.juiced) {
      this.bigNumber(tick, key, follow, shown, at, kind, modded);
      return;
    }
    const siblings = (this.labelsByKey.get(key) ?? []).filter(
      (label) => tick - label.bornTick < LABEL_WINDOW_TICKS,
    );
    if (siblings.length >= LABEL_PER_TARGET) return;
    const label = this.acquireLabel();
    if (!label) return;
    label.shiftX = labelShift(siblings.length, String(shown).length);
    label.drift = 0;
    label.size = 13;
    label.side = 0;
    this.showLabel(label, tick, key, follow, shown, at, kind, modded);
    this.labelsByKey.set(key, [...siblings, label]);
  }

  /**
   * A word over a creep in place of a number (a champion ability's name). It
   * counts towards the target's number cap like a number and is never summed
   * into one.
   */
  word(tick: number, key: string, follow: number, word: string, at: Point): void {
    if (!this.numbers) return;
    const siblings = (this.labelsByKey.get(key) ?? []).filter(
      (label) => tick - label.bornTick < LABEL_WINDOW_TICKS,
    );
    if (siblings.length >= LABEL_PER_TARGET) return;
    const label = this.acquireLabel();
    if (!label) return;
    label.shiftX = labelShift(siblings.length, word.length);
    label.drift = 0;
    label.size = 13;
    label.side = 0;
    this.showLabel(label, tick, key, follow, 0, at, "heal");
    label.amount = 0;
    label.modded = true;
    label.text.text = word;
    label.text.style.fill = LABEL_WORD_COLOUR;
    this.labelsByKey.set(key, [...siblings, label]);
  }

  /**
   * A juiced number: bigger for a harder hit, and on a busy target added
   * into the newest one or put in a place of its own, never on top of
   * another ({@link bigLabelPlan}).
   */
  private bigNumber(
    tick: number,
    key: string,
    follow: number,
    shown: number,
    at: Point,
    kind: NumberKind,
    mods?: NumberMods,
  ): void {
    const alive = (this.labelsByKey.get(key) ?? []).filter((label) => tick - label.bornTick <= BIG_LABEL_TICKS);
    const heal = kind === "heal";
    // A modified hit is never added into another number, nor a plain one into it.
    const newest = mods
      ? undefined
      : [...alive].reverse().find((label) => (label.amount > 0) === heal && !label.modded);
    const plan = bigLabelPlan(newest ? tick - newest.bornTick : null, alive.length);
    if (plan === "drop") return;
    if (plan === "merge" && newest) {
      // The sum counts up; its type stays the size its first hit set.
      newest.amount += heal ? shown : -shown;
      const total = Math.abs(newest.amount);
      newest.mergedTick = tick;
      newest.text.text = heal ? `+${total}` : String(total);
      this.spreadOut(alive, tick);
      return;
    }
    const label = this.acquireLabel();
    if (!label) return;
    label.size = bigLabelSize(shown);
    label.side = bigLabelSide(alive.map((other) => other.side));
    label.drift = label.side * BIG_LABEL_DRIFT;
    this.showLabel(label, tick, key, follow, shown, at, kind, mods);
    const all = [...alive, label];
    this.spreadOut(all, tick);
    label.text.position.set(Math.round(at.x + label.shiftX), Math.round(at.y));
    this.placeParts(label);
    this.labelsByKey.set(key, all);
  }

  /**
   * Sets each side number of one target clear of the middle one (or, with
   * the middle empty, of the widest other), as wide as each is now and as big
   * as each may still swell: a sum that gains a digit pushes itself out.
   */
  private spreadOut(labels: readonly Label[], tick: number): void {
    const width = (label: Label): number => bigLabelWidth(String(Math.abs(label.amount)).length, label.size);
    const reach = (label: Label): number => bigLabelReach(tick - label.bornTick);
    const middle = labels.find((label) => label.side === 0);
    for (const label of labels) {
      if (label.side === 0) {
        label.shiftX = 0;
        continue;
      }
      const others = labels.filter((other) => other !== label);
      const next = middle ?? others.reduce<Label | null>((widest, other) => (!widest || width(other) > width(widest) ? other : widest), null);
      label.shiftX = next
        ? bigLabelSpread(label.side, width(label), width(next), reach(label), reach(next))
        : 0;
    }
  }

  private showLabel(
    label: Label,
    tick: number,
    key: string,
    follow: number,
    shown: number,
    at: Point,
    kind: NumberKind,
    mods?: NumberMods,
  ): void {
    label.key = key;
    label.follow = follow;
    label.bornTick = tick;
    label.mergedTick = null;
    label.amount = kind === "heal" ? shown : -shown;
    label.text.style.fontSize = label.size;
    label.x = at.x;
    label.y = at.y;
    label.text.text = kind === "heal" ? `+${shown}` : String(shown);
    const colour = numberColour(kind, this.host.viewer ?? "attacker");
    label.text.style.fill = colour;
    label.text.style.stroke = {
      color: LABEL_STROKE,
      width: colour === LABEL_FOE_COLOUR ? LABEL_FOE_STROKE_WIDTH : LABEL_STROKE_WIDTH,
    };
    label.text.visible = true;
    label.text.alpha = 1;
    label.text.position.set(Math.round(at.x + label.shiftX), Math.round(at.y));
    label.crit = (mods?.bonus ?? 0) >= 0.5;
    label.modded = mods !== undefined;
    const extra = modText(mods);
    label.extra.visible = extra !== null;
    if (extra) {
      label.extra.text = extra.text;
      label.extra.style.fill = extra.colour;
      label.extra.style.fontSize = Math.round(label.size * LABEL_EXTRA_SHARE);
    }
    const mark = mods?.thorns === true ? this.marks.get(THORN_MARK) : null;
    label.mark.visible = mark !== null;
    if (mark) label.mark.texture = mark;
    this.placeParts(label);
    this.active.push(label);
  }

  /**
   * Puts a number's modifier just right of it and its thorn just left, at its
   * scale and fade. The number itself stays centred where it always was.
   */
  private placeParts(label: Label): void {
    // A plain number has nothing beside it, and its width is not measured.
    if (!label.extra.visible && !label.mark.visible) return;
    const text = label.text;
    const scale = Math.abs(text.scale.y);
    // From the digits, not a measure of the text: the same width the juiced spread reckons with.
    const half = (bigLabelWidth(String(Math.abs(label.amount)).length, label.size) * scale) / 2;
    if (label.extra.visible) {
      label.extra.scale.set(scale);
      label.extra.alpha = text.alpha;
      label.extra.position.set(Math.round(text.x + half + 2 * scale), Math.round(text.y));
    }
    if (label.mark.visible) {
      const fit = (label.size * THORN_MARK_SHARE * scale) / Math.max(1, label.mark.texture.height);
      label.mark.scale.set(fit);
      label.mark.alpha = text.alpha;
      label.mark.position.set(Math.round(text.x - half - scale), Math.round(text.y));
    }
  }

  /* ── Frame ──────────────────────────────────────────────────────────── */

  update(tick: number): void {
    this.tick = tick;
    this.drawProjectiles(tick);
    this.expireFlashes(tick);
    this.drawSmoke(tick);
    this.drawLabels(tick);
  }

  /** Lets every projectile still in the air go without landing: the battle is over (#308). */
  dropProjectiles(): void {
    this.projectiles.length = 0;
    this.fire.clear();
    for (const sprite of this.rocketSprites) sprite.visible = false;
    for (const sprite of this.blobSprites) sprite.visible = false;
  }

  destroy(): void {
    this.root.parent?.removeChild(this.root);
    for (const id of this.flashUntil.keys()) this.host.flashBuilding(id, false);
    this.flashUntil.clear();
    this.flashStarted.clear();
    this.projectiles.length = 0;
    this.rocketSprites.length = 0;
    this.blobSprites.length = 0;
    this.puffs.length = 0;
    this.puffPool.length = 0;
    this.streams.length = 0;
    this.active.length = 0;
    this.labelPool.length = 0;
    this.labelsByKey.clear();
    this.root.destroy({ children: true });
  }

  /* ── Counts, for tests and the dev hook ─────────────────────────────── */

  get projectileCount(): number {
    return this.projectiles.length;
  }

  /** The shots in the air, waiting to be thrown, or bursting, for tests. */
  get shots(): ReadonlyArray<
    Readonly<Pick<Projectile, "tick" | "from" | "to" | "buildingId" | "amount" | "flight" | "style">>
  > {
    return this.projectiles;
  }

  get labelCount(): number {
    return this.active.length;
  }

  get pooledLabelCount(): number {
    return this.labelPool.length;
  }

  get puffCount(): number {
    return this.puffs.length;
  }

  /** Poofs made over the battle so far. */
  get poofsMade(): number {
    return this.poofs;
  }

  /** Buildings drawn flashed right now. */
  get flashing(): readonly number[] {
    return [...this.flashUntil.keys()];
  }

  /**
   * The numbers a target is showing, oldest first: negative for damage,
   * positive for healing, with where each is drawn.
   */
  labelsFor(key: string): Array<{ amount: number; x: number; y: number }> {
    return (this.labelsByKey.get(key) ?? [])
      .filter((label) => tickAge(this.tick, label.bornTick) <= (this.juiced ? BIG_LABEL_TICKS : LABEL_TICKS))
      .map((label) => ({ amount: label.amount, x: label.text.x, y: label.text.y }));
  }

  /**
   * What each number of a target says beside it, oldest first, for tests: the
   * number, its modifier and colour, whether it has the thorn, its scale, and
   * the number's own colour and edge.
   */
  partsFor(key: string): Array<{
    text: string;
    extra: string | null;
    extraColour: number | null;
    thorns: boolean;
    scale: number;
    font: string;
    colour: number;
    strokeWidth: number;
  }> {
    return (this.labelsByKey.get(key) ?? []).map((label) => ({
      text: label.text.text,
      extra: label.extra.visible ? label.extra.text : null,
      extraColour: label.extra.visible ? Number(label.extra.style.fill) : null,
      thorns: label.mark.visible,
      scale: label.text.scale.y,
      font: String(label.text.style.fontFamily),
      colour: Number(label.text.style.fill),
      strokeWidth: label.text.style.stroke ? Number((label.text.style.stroke as { width?: number }).width) : 0,
    }));
  }

  /* ── Projectiles ────────────────────────────────────────────────────── */

  private drawProjectiles(tick: number): void {
    const fire = this.fire;
    fire.clear();
    let rockets = 0;
    let blobs = 0;
    let keep = 0;
    for (const shot of this.projectiles) {
      const age = tick - shot.tick;
      // A frame that skips past the burst still lands the shot, so the damage it holds is let go.
      if (age >= shot.flight && !shot.landed) {
        shot.landed = true;
        this.flash(shot.buildingId, tick);
        if (shot.buildingId >= 0 && shot.amount > 0) {
          this.host.landed?.(shot.buildingId, shot.amount);
          const over = { x: shot.to.x, y: shot.to.y - BUILDING_NUMBER_LIFT };
          const key = `building:${shot.buildingId}`;
          // Only an attacker's shot lands on a building: the yard's loss.
          this.number(tick, key, -1, shot.amount, over, "defenderLoss", shot.mods);
        }
      }
      if (age > shot.flight + burstTicks(shot.style)) continue;
      this.projectiles[keep] = shot;
      keep += 1;
      // Not yet thrown: a jump waiting for the fireball before it to land.
      if (age < 0) continue;
      switch (shot.style) {
        case "rocket":
          if (this.drawRocket(shot, age, rockets)) rockets += 1;
          break;
        case "fomor":
          this.drawFomorBolt(shot, age);
          break;
        case "frostball":
          this.drawFrostball(shot, age);
          break;
        case "gobbard":
          if (this.drawBlob(shot, age, blobs)) blobs += 1;
          break;
        case "none":
          break;
        case "zafreeti":
        case "vorg":
          this.drawHeal(shot, age, shot.style);
          break;
        default:
          this.drawFireball(shot, age);
      }
    }
    this.projectiles.length = keep;
    for (let index = rockets; index < this.rocketSprites.length; index += 1) {
      this.rocketSprites[index]!.visible = false;
    }
    for (let index = blobs; index < this.blobSprites.length; index += 1) {
      this.blobSprites[index]!.visible = false;
    }
  }

  /**
   * Gobbard's magma blob (beta 12): its painted spin frames
   * (`gobbard-blob*.png`, the Classic look's own) on a high mortar arc, a
   * faint ember trail behind it, and where it lands a splat of magma that
   * spreads, droplets thrown out round it, then cools away. Returns whether
   * it used the `slot`-th blob sprite.
   */
  private drawBlob(shot: Projectile, age: number, slot: number): boolean {
    const fire = this.fire;
    const arc = shot.arc ?? ARC_HEIGHT;
    if (age >= shot.flight) {
      const burst = Math.min(1, (age - shot.flight) / GOBBARD_BURST_TICKS);
      const fade = 1 - burst;
      const spread = GOBBARD_SPLAT_PX * (0.35 + 0.65 * Math.sqrt(burst));
      // The splat lies on the ground: an ellipse half as tall as wide.
      fire
        .ellipse(shot.to.x, shot.to.y, spread, spread * 0.5)
        .fill({ color: FIREBALL_TAIL, alpha: 0.45 * fade });
      fire
        .ellipse(shot.to.x, shot.to.y, spread * 0.6, spread * 0.3)
        .fill({ color: FIREBALL_BODY, alpha: 0.75 * fade });
      fire
        .ellipse(shot.to.x, shot.to.y, spread * 0.25, spread * 0.13)
        .fill({ color: FIREBALL_CORE, alpha: 0.9 * fade });
      if (!this.reducedMotion) {
        // Droplets thrown out and falling back, fixed angles so a replay draws the same.
        for (let drop = 0; drop < 6; drop += 1) {
          const angle = (drop / 6) * Math.PI * 2 + 0.4;
          const out = spread * 0.9;
          const x = shot.to.x + Math.cos(angle) * out;
          const y = shot.to.y + Math.sin(angle) * out * 0.5 - Math.sin(burst * Math.PI) * 10;
          fire.circle(x, y, 2.2 * fade + 0.6).fill({ color: FIREBALL_BODY, alpha: 0.9 * fade });
        }
      }
      return false;
    }
    const at = flightPoint(shot.from, shot.to, age, shot.flight, arc);
    if (!this.reducedMotion) {
      for (let back = 1; back <= 4; back += 1) {
        const trail = flightPoint(shot.from, shot.to, age - back * 1.6, shot.flight, arc);
        fire
          .circle(trail.x, trail.y, 3.6 - back * 0.6)
          .fill({ color: FIREBALL_TAIL, alpha: 0.5 - back * 0.1 });
      }
    }
    const cell = this.host.blobCell?.(gobbardBlobFrame(age)) ?? null;
    if (!cell) {
      // Drawn by hand while the sheet is not in: a glowing magma ball.
      fire.circle(at.x, at.y, 6).fill({ color: FIREBALL_TAIL, alpha: 0.9 });
      fire.circle(at.x, at.y, 4).fill({ color: FIREBALL_BODY, alpha: 1 });
      fire.circle(at.x - 1, at.y - 1, 1.8).fill({ color: FIREBALL_CORE, alpha: 1 });
      return false;
    }
    const sprite = this.blobSprite(slot);
    sprite.texture = cell;
    sprite.visible = true;
    sprite.position.set(Math.round(at.x), Math.round(at.y));
    return true;
  }

  private blobSprite(slot: number): Sprite {
    const pooled = this.blobSprites[slot];
    if (pooled) return pooled;
    const sprite = new Sprite();
    sprite.anchor.set(0.5);
    sprite.eventMode = "none";
    this.rockets.addChild(sprite);
    this.blobSprites.push(sprite);
    return sprite;
  }

  /** Everyone else's: an orange ball with a hot core and three tail beads, a flare where it lands. */
  private drawFireball(shot: Projectile, age: number): void {
    const fire = this.fire;
    const radius = shot.big ? 6 : 4.5;
    if (age < shot.flight) {
      const at = flightPoint(shot.from, shot.to, age, shot.flight, shot.arc ?? ARC_HEIGHT);
      if (!this.reducedMotion) {
        // Three tail beads along the path just flown, fading back.
        for (let back = 1; back <= 3; back += 1) {
          const trail = flightPoint(shot.from, shot.to, age - back * 1.5, shot.flight, shot.arc ?? ARC_HEIGHT);
          fire
            .circle(trail.x, trail.y, radius * (1 - back * 0.22))
            .fill({ color: FIREBALL_TAIL, alpha: 0.5 - back * 0.13 });
        }
      }
      fire.circle(at.x, at.y, radius).fill({ color: FIREBALL_BODY, alpha: 0.95 });
      fire.circle(at.x, at.y, radius * 0.5).fill({ color: FIREBALL_CORE, alpha: 1 });
    } else {
      const burst = (age - shot.flight) / BURST_TICKS;
      fire
        .circle(shot.to.x, shot.to.y, radius + burst * radius * 2)
        .fill({ color: FIREBALL_BODY, alpha: 0.8 * (1 - burst) });
    }
  }

  /**
   * One of D.A.V.E.'s rockets: Flash's `rocket` cell turned to its heading,
   * flying straight (`FIREBALL.as:120-133` steers it, no arc), a flicker of
   * flame behind it and a trail of grey smoke that swells as it thins; it
   * pops in an orange flash and a puff of smoke. Returns whether it used the
   * `slot`-th rocket sprite.
   */
  private drawRocket(shot: Projectile, age: number, slot: number): boolean {
    const fire = this.fire;
    if (age >= shot.flight) {
      const burst = (age - shot.flight) / burstTicks("rocket");
      fire
        .circle(shot.to.x, shot.to.y, 3 + burst * 9)
        .fill({ color: ROCKET_SMOKE, alpha: 0.55 * (1 - burst) });
      fire
        .circle(shot.to.x, shot.to.y, 2 + burst * 5)
        .fill({ color: ROCKET_FLAME, alpha: 0.9 * (1 - burst) });
      return false;
    }
    const at = flightPoint(shot.from, shot.to, age, shot.flight, 0);
    const heading = Math.atan2(shot.to.y - shot.from.y, shot.to.x - shot.from.x);
    const back = { x: -Math.cos(heading), y: -Math.sin(heading) };
    if (!this.reducedMotion) {
      // Smoke left behind: older puffs further back, bigger and fainter.
      for (let puff = 1; puff <= 4; puff += 1) {
        const trail = flightPoint(shot.from, shot.to, age - puff * 1.6, shot.flight, 0);
        fire
          .circle(trail.x + back.x * 5, trail.y + back.y * 5, 1.6 + puff * 0.9)
          .fill({ color: ROCKET_SMOKE, alpha: 0.5 - puff * 0.1 });
      }
    }
    // The flame at the tail, flickering tick to tick.
    const flicker = this.reducedMotion ? 2 : age % 2 === 0 ? 2.4 : 1.6;
    fire
      .circle(at.x + back.x * 6, at.y + back.y * 6, flicker)
      .fill({ color: ROCKET_FLAME, alpha: 0.95 });

    // The nearest column, not Flash's truncated one, so a rocket points where it flies.
    const column = directionColumn(heading + Math.PI / ROCKET_DIRECTIONS, ROCKET_DIRECTIONS);
    const cell = this.host.rocketCell?.(column) ?? null;
    if (!cell) {
      // Drawn by hand while the sheet is not in: a grey body and a red nose.
      fire
        .moveTo(at.x + back.x * 5, at.y + back.y * 5)
        .lineTo(at.x - back.x * 3, at.y - back.y * 3)
        .stroke({ color: ROCKET_BODY, width: 2.5 });
      fire.circle(at.x - back.x * 3, at.y - back.y * 3, 1.8).fill({ color: ROCKET_NOSE });
      return false;
    }
    const sprite = this.rocketSprite(slot);
    sprite.texture = cell;
    sprite.visible = true;
    sprite.position.set(Math.round(at.x), Math.round(at.y));
    return true;
  }

  private rocketSprite(slot: number): Sprite {
    const pooled = this.rocketSprites[slot];
    if (pooled) return pooled;
    const sprite = new Sprite();
    sprite.anchor.set(0.5);
    sprite.eventMode = "none";
    this.rockets.addChild(sprite);
    this.rocketSprites.push(sprite);
    return sprite;
  }

  /**
   * A frost Teratorn's frostball (beta 10): an icy orb in a pale blue haze
   * with a white core, trailing ice sparkles, and a six-point frost star that
   * opens where it lands (it chills the towers round it, `frost.ts`).
   */
  private drawFrostball(shot: Projectile, age: number): void {
    const fire = this.fire;
    const radius = shot.big ? 6 : 5;
    if (age >= shot.flight) {
      const burst = (age - shot.flight) / burstTicks("frostball");
      const fade = 1 - burst;
      const reach = radius * (1.4 + burst * 3);
      for (let arm = 0; arm < 6; arm += 1) {
        const angle = (arm / 6) * Math.PI * 2 + Math.PI / 12;
        const x = Math.cos(angle) * reach;
        const y = Math.sin(angle) * reach * 0.6;
        fire
          .moveTo(shot.to.x, shot.to.y)
          .lineTo(shot.to.x + x, shot.to.y + y)
          .stroke({ color: FROST_BODY, width: 2.2 * fade + 0.4, alpha: 0.95 * fade });
      }
      fire
        .ellipse(shot.to.x, shot.to.y, reach, reach * 0.6)
        .stroke({ color: FROST_GLOW, width: 2, alpha: 0.7 * fade });
      fire.circle(shot.to.x, shot.to.y, radius * fade).fill({ color: FROST_CORE, alpha: fade });
      return;
    }
    const at = flightPoint(shot.from, shot.to, age, shot.flight, shot.arc ?? ARC_HEIGHT);
    if (!this.reducedMotion) {
      for (let back = 1; back <= 4; back += 1) {
        const trail = flightPoint(shot.from, shot.to, age - back * 1.3, shot.flight, shot.arc ?? ARC_HEIGHT);
        fire
          .circle(trail.x, trail.y, radius * (0.6 - back * 0.1))
          .fill({ color: FROST_TAIL, alpha: 0.8 - back * 0.16 });
      }
    }
    fire.circle(at.x, at.y, radius * 1.9).fill({ color: FROST_GLOW, alpha: 0.3 });
    fire.circle(at.x, at.y, radius).fill({ color: FROST_BODY, alpha: 0.95 });
    fire.circle(at.x, at.y, radius * 0.45).fill({ color: FROST_CORE, alpha: 1 });
  }

  /**
   * Fomor's bolt (Flash gave it a frame of its own, `Fomor.as:155`): a magenta
   * orb in a violet haze with a pale core, trailing sparks that weave either
   * side of its path, and a ring that opens where it lands.
   */
  private drawFomorBolt(shot: Projectile, age: number): void {
    const fire = this.fire;
    const radius = shot.big ? 5.5 : 4.5;
    if (age >= shot.flight) {
      const burst = (age - shot.flight) / burstTicks("fomor");
      fire
        .circle(shot.to.x, shot.to.y, radius * (1 + burst * 2.4))
        .stroke({ color: FOMOR_BODY, width: 2.5 * (1 - burst) + 0.5, alpha: 0.9 * (1 - burst) });
      fire
        .circle(shot.to.x, shot.to.y, radius * (1 - burst))
        .fill({ color: FOMOR_CORE, alpha: 1 - burst });
      return;
    }
    const at = flightPoint(shot.from, shot.to, age, shot.flight, shot.arc ?? ARC_HEIGHT);
    if (!this.reducedMotion) {
      const dx = shot.to.x - shot.from.x;
      const dy = shot.to.y - shot.from.y;
      const length = Math.hypot(dx, dy) || 1;
      const across = { x: -dy / length, y: dx / length };
      for (let back = 1; back <= 4; back += 1) {
        const trail = flightPoint(shot.from, shot.to, age - back * 1.2, shot.flight, shot.arc ?? ARC_HEIGHT);
        // Sparks weave side to side behind the bolt.
        const weave = Math.sin((age - back * 1.2) * 1.4) * 3.5;
        fire
          .circle(trail.x + across.x * weave, trail.y + across.y * weave, radius * (0.62 - back * 0.1))
          .fill({ color: FOMOR_TAIL, alpha: 0.75 - back * 0.15 });
      }
    }
    fire.circle(at.x, at.y, radius * 1.8).fill({ color: FOMOR_GLOW, alpha: 0.3 });
    fire.circle(at.x, at.y, radius).fill({ color: FOMOR_BODY, alpha: 0.95 });
    fire.circle(at.x, at.y, radius * 0.45).fill({ color: FOMOR_CORE, alpha: 1 });
  }

  /**
   * A healer's shot. The family look: a soft glow round a bright core, and a
   * white plus over a ring of the healer's tint where it lands, rising a
   * little as it fades. Zafreeti's is a big sea-green orb with two motes
   * circling it and a mist behind; Vorg's a small lime spark that leaves
   * twinkles along its path.
   */
  private drawHeal(shot: Projectile, age: number, style: "zafreeti" | "vorg"): void {
    const fire = this.fire;
    const tint = HEAL_TINTS[style];
    const zafreeti = style === "zafreeti";
    const radius = zafreeti ? 5.5 : 3.5;
    if (age >= shot.flight) {
      const burst = (age - shot.flight) / burstTicks(style);
      const fade = 1 - burst;
      fire
        .circle(shot.to.x, shot.to.y, radius * (1.2 + burst * 2))
        .stroke({ color: tint.body, width: 2, alpha: 0.85 * fade });
      fire
        .circle(shot.to.x, shot.to.y, radius * 2.2 * fade)
        .fill({ color: tint.glow, alpha: 0.35 * fade });
      const rise = this.reducedMotion ? 0 : burst * 8;
      const arm = (zafreeti ? 5.5 : 4) * (burst < 0.3 ? 0.6 + burst * 1.4 : 1);
      this.drawPlus(shot.to.x, shot.to.y - radius - rise, arm, tint.body, fade);
      return;
    }
    const at = flightPoint(shot.from, shot.to, age, shot.flight, shot.arc ?? ARC_HEIGHT);
    if (!this.reducedMotion) {
      if (zafreeti) {
        // A mist of fading beads behind, wider than the fireball's.
        for (let back = 1; back <= 3; back += 1) {
          const trail = flightPoint(shot.from, shot.to, age - back * 1.8, shot.flight, shot.arc ?? ARC_HEIGHT);
          fire
            .circle(trail.x, trail.y, radius * (1.1 - back * 0.2))
            .fill({ color: tint.glow, alpha: 0.32 - back * 0.08 });
        }
      } else {
        // Twinkles left behind on alternate sides of the path.
        for (let back = 1; back <= 4; back += 1) {
          const trail = flightPoint(shot.from, shot.to, age - back * 1.4, shot.flight, shot.arc ?? ARC_HEIGHT);
          const side = (back % 2 === 0 ? 1 : -1) * 2.5;
          this.drawTwinkle(trail.x + side, trail.y - side * 0.5, 2.6 - back * 0.4, tint.glow, 0.9 - back * 0.18);
        }
      }
    }
    fire.circle(at.x, at.y, radius * 2).fill({ color: tint.glow, alpha: 0.28 });
    fire.circle(at.x, at.y, radius).fill({ color: tint.body, alpha: 0.95 });
    fire.circle(at.x, at.y, radius * 0.5).fill({ color: tint.core, alpha: 1 });
    if (zafreeti && !this.reducedMotion) {
      // Two motes circling the orb, like a genie's smoke.
      for (const offset of [0, Math.PI]) {
        const angle = age * 0.9 + offset;
        fire
          .circle(at.x + Math.cos(angle) * radius * 1.7, at.y + Math.sin(angle) * radius * 0.9, 1.6)
          .fill({ color: tint.core, alpha: 0.95 });
      }
    }
  }

  /** The plus a heal leaves where it lands: white over the healer's tint. */
  private drawPlus(x: number, y: number, arm: number, colour: number, alpha: number): void {
    const fire = this.fire;
    const thick = Math.max(1.5, arm * 0.45);
    fire.rect(x - arm - 1, y - thick / 2 - 1, (arm + 1) * 2, thick + 2).fill({ color: colour, alpha });
    fire.rect(x - thick / 2 - 1, y - arm - 1, thick + 2, (arm + 1) * 2).fill({ color: colour, alpha });
    fire.rect(x - arm, y - thick / 2, arm * 2, thick).fill({ color: HEAL_PLUS, alpha });
    fire.rect(x - thick / 2, y - arm, thick, arm * 2).fill({ color: HEAL_PLUS, alpha });
  }

  /** A four-point star: Vorg's twinkles. */
  private drawTwinkle(x: number, y: number, size: number, colour: number, alpha: number): void {
    if (size <= 0 || alpha <= 0) return;
    const pinch = size * 0.3;
    this.fire
      .poly([
        x, y - size,
        x + pinch, y - pinch,
        x + size, y,
        x + pinch, y + pinch,
        x, y + size,
        x - pinch, y + pinch,
        x - size, y,
        x - pinch, y - pinch,
      ])
      .fill({ color: colour, alpha });
  }

  private expireFlashes(tick: number): void {
    for (const [id, until] of this.flashUntil) {
      if (tick < until) continue;
      this.flashUntil.delete(id);
      this.host.flashBuilding(id, false);
    }
  }

  /* ── Smoke ──────────────────────────────────────────────────────────── */

  private addPuff(tick: number, x: number, y: number, radius: number): void {
    const graphic = this.puffPool.pop() ?? this.makePuff();
    graphic.clear();
    graphic.circle(0, 0, radius).fill({ color: SMOKE_COLOUR, alpha: 1 });
    graphic.visible = true;
    graphic.alpha = 0.7;
    graphic.scale.set(1);
    graphic.position.set(x, y);
    // Deterministic: the battle is replayable, the smoke may as well be.
    const drift = ((Math.trunc(x + y + tick) % 7) - 3) * 0.15;
    this.puffs.push({ tick, graphic, x, y, drift, radius });
  }

  private makePuff(): Graphics {
    const graphic = new Graphics();
    graphic.eventMode = "none";
    this.smoke.addChild(graphic);
    return graphic;
  }

  private drawSmoke(tick: number): void {
    let keepStreams = 0;
    for (const stream of this.streams) {
      if (tick >= stream.until) continue;
      this.streams[keepStreams] = stream;
      keepStreams += 1;
      while (stream.next <= tick) {
        this.addPuff(stream.next, stream.at.x, stream.at.y, 5);
        stream.next += STREAM_EVERY;
      }
    }
    this.streams.length = keepStreams;

    let keep = 0;
    for (const puff of this.puffs) {
      const age = tick - puff.tick;
      if (age > SMOKE_TICKS) {
        puff.graphic.visible = false;
        this.puffPool.push(puff.graphic);
        continue;
      }
      this.puffs[keep] = puff;
      keep += 1;
      const life = age / SMOKE_TICKS;
      puff.graphic.alpha = 0.7 * (1 - life);
      if (this.reducedMotion) continue;
      puff.graphic.scale.set(1 + life * 0.8);
      puff.graphic.position.set(puff.x + puff.drift * age, puff.y - life * puff.radius * 3);
    }
    this.puffs.length = keep;
  }

  /* ── Damage numbers ─────────────────────────────────────────────────── */

  private acquireLabel(): Label | null {
    if (this.active.length >= LABEL_MAX) return null;
    const pooled = this.labelPool.pop();
    if (pooled) return pooled;
    const text = new Text({
      text: "",
      style: {
        // Titan One (#223) has one weight, already bold; no fontWeight here,
        // or the browser fakes a bolder cut by thickening strokes on a face
        // that cannot get any heavier.
        fontFamily: this.classicFont ? CLASSIC_FONT : MODERN_FONT,
        ...(this.classicFont ? { fontWeight: "bold" as const } : {}),
        fontSize: 13,
        fill: LABEL_COLOUR,
        stroke: { color: LABEL_STROKE, width: LABEL_STROKE_WIDTH },
      },
    });
    text.anchor.set(0.5, 1);
    text.eventMode = "none";
    const extra = new Text({
      text: "",
      style: {
        fontFamily: this.classicFont ? CLASSIC_FONT : MODERN_FONT,
        ...(this.classicFont ? { fontWeight: "bold" as const } : {}),
        fontSize: Math.round(13 * LABEL_EXTRA_SHARE),
        fill: LABEL_BONUS_COLOUR,
        stroke: { color: LABEL_STROKE, width: LABEL_STROKE_WIDTH },
      },
    });
    extra.anchor.set(0, 1);
    extra.eventMode = "none";
    extra.visible = false;
    const mark = new Sprite();
    mark.anchor.set(1, 1);
    mark.eventMode = "none";
    mark.visible = false;
    this.labels.addChild(text, extra, mark);
    return {
      text,
      extra,
      mark,
      crit: false,
      modded: false,
      key: "",
      follow: -1,
      bornTick: 0,
      amount: 0,
      shiftX: 0,
      drift: 0,
      size: 13,
      side: 0,
      mergedTick: null,
      x: 0,
      y: 0,
    };
  }

  private forget(label: Label): void {
    const list = this.labelsByKey.get(label.key);
    if (!list) return;
    const rest = list.filter((other) => other !== label);
    if (rest.length === 0) this.labelsByKey.delete(label.key);
    else this.labelsByKey.set(label.key, rest);
  }

  private drawLabels(tick: number): void {
    const zoom = this.host.zoom();
    const scale = zoom > 0 ? 1 / zoom : 1;
    let keep = 0;
    const life = this.juiced ? BIG_LABEL_TICKS : LABEL_TICKS;
    for (const label of this.active) {
      const age = tick - label.bornTick;
      if (age > life) {
        label.text.visible = false;
        label.extra.visible = false;
        label.mark.visible = false;
        this.forget(label);
        this.labelPool.push(label);
        continue;
      }
      this.active[keep] = label;
      keep += 1;
      const anchor = label.follow >= 0 ? this.host.creepAnchor(label.follow) : null;
      if (anchor) {
        label.x = anchor.ground.x;
        label.y = anchor.top - 6;
      }
      // A crit pops larger and settles; held a touch larger without motion.
      const pop = label.crit ? (this.reducedMotion ? 1 + CRIT_POP / 3 : critPop(age)) : 1;
      if (this.juiced && !this.reducedMotion) {
        const big = bigLabelPose(age, label.drift, label.mergedTick === null ? null : tick - label.mergedTick);
        label.text.scale.set(scale * big.scale * pop);
        label.text.position.set(
          Math.round(label.x + label.shiftX * scale + big.dx),
          Math.round(label.y - big.rise),
        );
        label.text.alpha = big.alpha;
        this.placeParts(label);
        continue;
      }
      const pose = labelPose(age);
      const rise = this.reducedMotion ? 0 : pose.rise;
      label.text.scale.set(scale * pop);
      label.text.position.set(
        Math.round(label.x + label.shiftX * scale),
        Math.round(label.y - rise),
      );
      label.text.alpha = pose.alpha;
      this.placeParts(label);
    }
    this.active.length = keep;
  }
}

const tickAge = (tick: number, born: number): number => tick - born;
