import { KORATH_ID } from "@/game/combat/rules/champions";
import type { CreepSnapshot } from "@/game/combat/rules";
import { JET_LASTS_TICKS, type BreathLook } from "./breathJet";

/**
 * Korath's pose while he breathes fire at a flyer (owner, 1 Dec 2026: "Korath shouldn't raise his hands during
 * the fire breath"). His attack cycle is a punch: frames 2-5 rear him up with his arms raised (in the Modern 3D
 * sheets the leap lifts him off the ground). At a flyer he plays frames from the cycle that keep his arms down
 * instead: his rest stance between breaths, and a low, head-forward frame while the jet is out (neon's pick, 1 Dec
 * 2026: "a punchy, weighty brace and heave forward beat right as the flame ignites"). Ground punches and his
 * Ground Slam keep their frames. Attack-cycle frames only: `korathMouth.json` measures the mouth on exactly those.
 */
export interface BreathPose {
  /** The attack frame he stands on while he faces a flyer between breaths. */
  readonly rest: number;
  /** The attack frame he holds while a breath is out ({@link BREATH_BEAT_TICKS} from the swing). */
  readonly beat: number;
  /** Frames played after the beat, {@link BREATH_RECOVER_TICKS} each, on the way back to `rest`. */
  readonly recover: readonly number[];
}

/** The attack frames that raise his arms, in every look and level (the 3D leap is 2-5; Flash's wind-up 2-4/5). */
export const ARMS_UP_FRAMES: readonly number[] = [2, 3, 4, 5];

/**
 * Battle ticks the breath frame holds after the swing: the jet's whole life (`BREATH_JET_LOOK.lasts`, 73 since the
 * slower breath of 5 Dec 2026) and a little: 77 of the 130 between breaths.
 */
export const BREATH_BEAT_TICKS = JET_LASTS_TICKS + 4;
/** Battle ticks each recovery frame shows: the sheets' own frame time. */
export const BREATH_RECOVER_TICKS = 8;

/**
 * Per look. Modern (3D): stance 0, crouched head-thrust 6, easing back through 7 and 8. Classic (Flash): stance 0,
 * the hunched head-low 9 with the mace tucked under his chest (6-8 thrust the mace ahead of his jaw), straight back.
 */
export const BREATH_POSES: Readonly<Record<BreathLook, BreathPose>> = {
  modern: { rest: 0, beat: 6, recover: [7, 8] },
  classic: { rest: 0, beat: 9, recover: [] },
};

/**
 * The attack frame Korath shows `sinceBreath` battle ticks after his last breath (-Infinity before the first),
 * while he swings at a flyer.
 */
export const breathFrame = (look: BreathLook, sinceBreath: number, beatTicks: number = BREATH_BEAT_TICKS): number => {
  const pose = BREATH_POSES[look];
  if (!(sinceBreath >= 0)) return pose.rest;
  if (sinceBreath < beatTicks) return pose.beat;
  const step = Math.floor((sinceBreath - beatTicks) / BREATH_RECOVER_TICKS);
  return pose.recover[step] ?? pose.rest;
};

/**
 * Whether `creep` is Korath breathing fire at a flyer: swinging, not stamping a quake, at `quarry` (the creep he is
 * on, `targetCreep`), which flies. The engine lets him target a flyer only when he has the breath (`engine.ts`
 * reach, `hasFireball`), so every such swing is one.
 */
export const breathesAt = (
  creep: Pick<CreepSnapshot, "monsterId" | "state" | "quaking" | "targetCreep">,
  quarry: Pick<CreepSnapshot, "flying"> | null | undefined,
): boolean =>
  creep.monsterId === KORATH_ID &&
  creep.state === "attacking" &&
  !creep.quaking &&
  creep.targetCreep >= 0 &&
  quarry?.flying === true;

/**
 * Whether Korath holds his breath pose this frame: while he breathes at a flyer ({@link breathesAt}), and, swinging
 * and not quaking, for the rest of a breath already out (`sinceBreath` ticks after it, under
 * {@link BREATH_BEAT_TICKS}) even if the flyer has died or he has turned on a building or a walker meanwhile, so no
 * punch frame shows with the jet still out. A punch right after a breath so starts up to 36 ticks late.
 */
export const holdsBreathPose = (
  creep: Pick<CreepSnapshot, "monsterId" | "state" | "quaking" | "targetCreep">,
  quarry: Pick<CreepSnapshot, "flying"> | null | undefined,
  sinceBreath: number,
  beatTicks: number = BREATH_BEAT_TICKS,
): boolean =>
  breathesAt(creep, quarry) ||
  (creep.monsterId === KORATH_ID &&
    creep.state === "attacking" &&
    !creep.quaking &&
    sinceBreath >= 0 &&
    sinceBreath < beatTicks);
