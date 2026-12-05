import type { Quality } from "@/game/quality";
import type { GroundId } from "../groundChoice";
import type { YardKind } from "../buildingCostData";
import type { Daylight } from "./dayClock";
import type { WeatherMix } from "./weather";

/**
 * Where and how much the living yard shows (owner, 5 Dec 2026).
 *
 * - **Where**: the Modern look, on the player's own MAIN yard only. Not the
 *   Classic look, the Inferno yard, an outpost, a visit, an attack or a map.
 * - **How much**, as the yard's Christmas snow already does: High full, Medium
 *   half, Low only the colour grade and the night lights (no falling rain,
 *   snow or cloud, nothing moving on the ground). Reduced motion (the device's
 *   setting) and "Reduce effects" count as Low.
 */

export interface AmbientPlace {
  /** The Classic look is on. */
  readonly classic: boolean;
  readonly kind: YardKind;
  /** The player's own yard (not a visit, an attack or a replay). */
  readonly own: boolean;
}

/** Whether the yard lives at all here. */
export const ambientAllowed = ({ classic, kind, own }: AmbientPlace): boolean => !classic && own && kind === "main";

/** `full` on High, `half` on Medium, `still` (grade and lights only) on Low or with less motion asked for. */
export type AmbientDetail = "full" | "half" | "still";

export const ambientDetail = (level: Quality, reducedMotion: boolean, reduceEffects: boolean): AmbientDetail =>
  level === "low" || reducedMotion || reduceEffects ? "still" : level === "medium" ? "half" : "full";

/** A take's High count at a detail. */
export const countAt = (high: number, detail: AmbientDetail): number =>
  detail === "full" ? Math.max(0, Math.round(high)) : detail === "half" ? Math.max(0, Math.round(high / 2)) : 0;

/** Grounds with grass on them: tufts and flowers grow only there. */
const GRASSY: ReadonlySet<GroundId> = new Set(["original", "meadow", "autumn", "swamp"]);

export const grassyGround = (ground: GroundId): boolean => GRASSY.has(ground);

/** What is out now, each 0-1 (eased by the caller). */
export interface Life {
  readonly tufts: number;
  readonly butterflies: number;
  readonly fireflies: number;
  readonly birds: number;
  readonly leaves: number;
  readonly puddles: boolean;
  readonly ripple: number;
}

const clamp01 = (value: number): number => Math.min(1, Math.max(0, value));

/**
 * What lives on the yard in this light and weather. On a snowed-over ground
 * (Christmas, a frost raid, the Snow ground) there are no tufts, butterflies,
 * fireflies, leaves or puddles; tufts grow only on a grassy ground. `cover`
 * is how far a Snowstorm has whitened the ground (`stepSnowCover`): what
 * lives on the grass fades with it, and is gone once it is white.
 */
export const lifeFor = (light: Daylight, mix: WeatherMix, snowy: boolean, grassy: boolean, cover = 0): Life => {
  const wet = Math.max(mix.rain, mix.snow);
  const fine = clamp01(1 - wet * 2);
  const ground = !snowy && cover < 1;
  const bare = 1 - clamp01(cover);
  return {
    tufts: ground && grassy ? bare : 0,
    butterflies: ground && grassy ? clamp01(1 - light.night * 2.5) * fine * clamp01(1.4 - mix.wind) * bare : 0,
    fireflies: ground ? clamp01((light.night - 0.45) * 2.5) * fine * bare : 0,
    birds: clamp01(1 - light.night * 2) * clamp01(1 - wet * 1.5) * clamp01(1 - mix.gust * 0.5),
    leaves: ground ? clamp01((mix.wind - 0.5) * 3) * clamp01(1 - mix.snow * 2) : 0,
    puddles: ground,
    ripple: ground && grassy ? mix.wind * (1 - light.night * 0.6) * (1 + mix.gust * 0.8) * bare : 0,
  };
};

/**
 * Building night lights (owner, desk yard-lights-which, 5 Dec 2026: "ALL"):
 * none. No building lights up at night, whatever the take says (windows,
 * lamps, harvester glows, the Town Hall, towers, the light pools on the
 * ground): night is the darker yard and the fireflies. The takes keep their
 * `lights` part, so turning this back on needs no new art.
 */
export const BUILDING_NIGHT_LIGHTS = false as boolean;

/** How lit the night lights are: from early dusk, and a little on a dark rainy day. */
export const lightsLevel = (light: Daylight, mix: WeatherMix): number => {
  const evening = clamp01((light.night - 0.15) / 0.55);
  return Math.max(evening * evening * (3 - 2 * evening), mix.rain * 0.3, mix.cloud * 0.1);
};

/** Mixes two 0xRRGGBB colours, `t` of the way from `a` to `b`. */
export const mixColour = (a: number, b: number, t: number): number => {
  const k = clamp01(t);
  const channel = (shift: number): number => {
    const from = (a >> shift) & 0xff;
    const to = (b >> shift) & 0xff;
    return Math.round(from + (to - from) * k) << shift;
  };
  return channel(16) | channel(8) | channel(0);
};

/** Multiplies two 0xRRGGBB colours (as a multiply blend does). */
export const multiplyColour = (a: number, b: number): number => {
  const channel = (shift: number): number => Math.round((((a >> shift) & 0xff) * ((b >> shift) & 0xff)) / 255) << shift;
  return channel(16) | channel(8) | channel(0);
};

/** The take's grade colours this take needs. */
export interface Grade {
  readonly night: number;
  readonly dusk: number;
  readonly duskStrength: number;
  readonly cloudy: number;
  readonly rain: number;
}

/** Sunny's warm cast (multiplied): the light a little golden. */
export const SUN_WARMTH = 0xfff1da;
/** The Snowstorm's cold cast over the take's rain grey (multiplied). */
export const STORM_CHILL = 0xc4d4f0;

/**
 * The multiply colour over the yard: white by clear day; the dusk warmth
 * round the sun's times; the night colour by night; cloud and rain dim the
 * day (less so at night, already dark); a Snowstorm dims it further, cold;
 * Sunny warms it (its brightness is an added wash, `YardAmbient`).
 */
export const gradeColour = (grade: Grade, light: Daylight, mix: WeatherMix): number => {
  const wet = mixColour(mixColour(0xffffff, grade.cloudy, mix.cloud), grade.rain, mix.rain);
  const weather = mixColour(wet, multiplyColour(grade.rain, STORM_CHILL), mix.storm * 0.85);
  const sky = mixColour(0xffffff, grade.dusk, light.warmth * grade.duskStrength * (1 - mix.cloud * 0.6));
  const sun = mixColour(0xffffff, SUN_WARMTH, mix.sun * (1 - light.night));
  const night = mixColour(0xffffff, grade.night, light.night);
  return multiplyColour(multiplyColour(multiplyColour(night, sky), sun), mixColour(weather, 0xffffff, light.night * 0.5));
};

/** How strong Sunny's added light is (0-1 of its full wash): only by day. */
export const sunLevel = (light: Daylight, mix: WeatherMix): number => mix.sun * clamp01(1 - light.night * 1.6) * (1 - mix.cloud);

/**
 * How white the ground is in a Snowstorm (owner, 5 Dec 2026: "can we have
 * the ground turn white during snowstorm?"): it whitens over
 * {@link SNOW_COVER_SECONDS} once the storm starts, stays white, and melts
 * back over the same once the weather changes. `cover` is 0-1, linear in
 * time; {@link coverAlpha} eases it for the eye.
 */
export const SNOW_COVER_SECONDS = 60;

export const stepSnowCover = (cover: number, storming: boolean, step: number): number =>
  clamp01(cover + (storming ? 1 : -1) * (Math.max(0, step) / SNOW_COVER_SECONDS));

/** The snow ground's opacity for a cover. */
export const coverAlpha = (cover: number): number => {
  const t = clamp01(cover);
  return t * t * (3 - 2 * t);
};
