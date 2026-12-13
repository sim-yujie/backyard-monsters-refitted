import { classicLook } from "@/game/classicLook";
import { deviceMemoryGb, LOW_MEMORY_GB, quality, qualityChoice, type Quality } from "@/game/quality";
import { smoothMapLow } from "@/game/smooth/smoothMarks";
import { lowMapHere } from "./prepareRescue";

/**
 * Map Room 2's own Quality cap on this device (the yard keeps the player's Quality), decided as the
 * map opens:
 *
 * - **rescue** (patch 9.2, bug report 72): its loading card never finished here at the player's
 *   level (`prepareRescue.ts`), so it opens at Low.
 * - **small device** (patch 9.3, owner's option 2): a device that says it has 4 GB of memory or
 *   less and compiles shaders one at a time (no `KHR_parallel_shader_compile`), where the player
 *   never chose a Quality. The live tablets whose map got stuck were such devices on Medium, the
 *   default there. Firefox and Safari do not report memory, so they are never taken for one.
 *
 * - **smooth** (patch 11.6): the smoothness guard saw the map pan under ~20 fps here
 *   (`game/smooth/smoothGuard.ts`), kept for a week, new betas or not.
 *
 * The first two never in Classic (no painted look); none where the map is at Low anyway.
 */

export interface MapLevelFacts {
  /** The Quality in use without the map's cap (the player's choice, or the device's default). */
  readonly own: Quality;
  /** Whether the player picked a Quality (Settings). */
  readonly chosen: boolean;
  readonly classic: boolean;
  /** `navigator.deviceMemory` in GB, or null where the browser does not say. */
  readonly memoryGb: number | null;
  /** Whether the browser compiles shaders in the background (`KHR_parallel_shader_compile`). */
  readonly parallelCompile: boolean;
  /** The rescue holds the map at Low here (`lowMapHere`). */
  readonly heldLow: boolean;
  /** The smoothness guard holds the map at Low here (patch 11.6, `smoothMapLow`); in Classic too. */
  readonly smoothLow?: boolean;
}

export type MapCapReason = "rescue" | "small-device" | "smooth";

/** A device that starts the map at Low (option 2): little memory, one compile at a time, no Quality chosen. */
export const smallMapDevice = (facts: Pick<MapLevelFacts, "chosen" | "memoryGb" | "parallelCompile">): boolean =>
  !facts.chosen && facts.memoryGb !== null && facts.memoryGb <= LOW_MEMORY_GB && !facts.parallelCompile;

/** Why the map opens at Low on this open, or null when it opens at the player's own level. */
export const mapLowReason = (facts: MapLevelFacts): MapCapReason | null => {
  if (facts.own === "low") return null;
  // The guard's step was taken on this device's own frame rate, in whichever look it was drawn.
  if (facts.smoothLow) return "smooth";
  if (facts.classic) return null;
  if (facts.heldLow) return "rescue";
  return smallMapDevice(facts) ? "small-device" : null;
};

/** Whether this WebGL context compiles shaders in the background; false without one. */
export const parallelCompileOf = (gl: WebGLRenderingContext | WebGL2RenderingContext | null | undefined): boolean => {
  try {
    return Boolean(gl?.getExtension("KHR_parallel_shader_compile"));
  } catch {
    return false;
  }
};

/**
 * Why the map opens at Low on this device now, from what it says about itself and its graphics
 * context (`gl`, the game's one renderer's). Read with the map's own cap off: the scene clears it
 * first; the yard never has one.
 */
export const mapLowReasonHere = (gl: WebGLRenderingContext | WebGL2RenderingContext | null | undefined): MapCapReason | null =>
  mapLowReason({
    own: quality(),
    chosen: qualityChoice() !== null,
    classic: classicLook(),
    memoryGb: deviceMemoryGb(),
    parallelCompile: parallelCompileOf(gl),
    heldLow: lowMapHere(),
    smoothLow: smoothMapLow(),
  });
