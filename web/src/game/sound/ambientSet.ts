import { artUrl } from "@/artUrl";

/**
 * The living yard's sounds (owner, 5 Dec 2026: "set = ASMR only"): close-up,
 * crisp, soft, binaural field recordings, all CC0, in
 * `server/public/assets/sounds/ambient/shared-asmr/` (sources and licences in
 * its README.txt; built by `tools/ambient-sounds/build_asmr.py`, which also
 * keeps the unshipped Natural set rebuildable with `build.py`).
 *
 * - **Beds**: long seamless loops (80-120 s), each normalised to the loudness it
 *   sits at in the mix, played as random stretches (`ambientSound.ts`).
 * - **Calls**: one sprite per kind (several calls in one file, 0.6 s silence
 *   between); `calls` is each call's [start, length] in seconds, copied from the
 *   folder's `sprites.json` (`ambientSet.test.ts` checks they match).
 *
 * Every address goes through `artUrl()` (the CDN). Nothing is fetched until a
 * sound is wanted, and never in a production build with the living yard switched off (`ship.ts`).
 */

export type BedName =
  | "rain"
  | "drizzle"
  | "windy"
  | "snowstorm"
  | "snow"
  | "breeze"
  | "night-summer"
  | "night-mild"
  | "night-winter";
export const BED_NAMES: readonly BedName[] = ["rain", "drizzle", "windy", "snowstorm", "snow", "breeze", "night-summer", "night-mild", "night-winter"];

export type CallKind = "birds" | "owl" | "frog" | "insects";
export const CALL_KINDS: readonly CallKind[] = ["birds", "owl", "frog", "insects"];

/** One looping bed: Vorbis for most browsers, mp3 for Safari. */
export interface AmbientLoop {
  readonly ogg: string;
  readonly mp3: string;
  /** 0-1: the bed's own level under the player's slider. */
  readonly volume: number;
}

/** One sprite of short calls. */
export interface AmbientSprite {
  readonly ogg: string;
  readonly mp3: string;
  /** Stereo calls keep their own (binaural) image; mono calls are panned by the player. */
  readonly stereo: boolean;
  /** Each call's [start, length], seconds. */
  readonly calls: readonly (readonly [number, number])[];
}

export interface AmbientSoundSet {
  readonly beds: Readonly<Record<BedName, AmbientLoop>>;
  readonly calls: Readonly<Record<CallKind, AmbientSprite>>;
}

/**
 * One trim for every bed: the files carry the balance between them (rain
 * -24 LUFS ... winter night -42 LUFS); this sits the whole set under the yard
 * music and the game's effects.
 */
export const BED_TRIM = 0.6;

const bed = (name: BedName): AmbientLoop => ({
  ogg: artUrl(`/assets/sounds/ambient/shared-asmr/${name}.ogg`),
  mp3: artUrl(`/assets/sounds/ambient/shared-asmr/${name}.mp3`),
  volume: BED_TRIM,
});

const sprite = (name: CallKind, stereo: boolean, calls: [number, number][]): AmbientSprite => ({
  ogg: artUrl(`/assets/sounds/ambient/shared-asmr/${name}.ogg`),
  mp3: artUrl(`/assets/sounds/ambient/shared-asmr/${name}.mp3`),
  stereo,
  calls,
});

export const AMBIENT_SET: AmbientSoundSet = {
  beds: Object.fromEntries(BED_NAMES.map((name) => [name, bed(name)])) as Record<BedName, AmbientLoop>,
  calls: {
    birds: sprite("birds", true, [
      [0.6, 2.0], [3.2, 3.1], [6.9, 2.8], [10.3, 1.7], [12.6, 1.9], [15.1, 2.5],
      [18.2, 1.9], [20.7, 2.1], [23.4, 1.9], [25.9, 2.7], [29.2, 1.6], [31.4, 2.2],
      [34.2, 2.2], [37.0, 2.6], [40.2, 2.0], [42.8, 2.4],
    ]),
    owl: sprite("owl", false, [[0.6, 4.39], [5.59, 3.15], [9.34, 2.0], [11.94, 1.8], [14.34, 2.6], [17.54, 2.3]]),
    frog: sprite("frog", false, [[0.6, 2.1], [3.3, 1.7], [5.6, 1.4], [7.6, 6.0], [14.2, 2.5], [17.3, 3.3], [21.2, 4.4], [26.2, 2.4], [29.2, 2.7]]),
    insects: sprite("insects", false, [[0.6, 3.8], [5.0, 5.2], [10.8, 4.0], [15.4, 10.0], [26.0, 9.0], [35.6, 7.0]]),
  },
};
