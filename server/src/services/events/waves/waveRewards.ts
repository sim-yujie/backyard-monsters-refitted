import type { WavePrize } from "./waveTypes.js";

/**
 * ═══════════════════════════════════════════════════════════════════════
 * WAVE EVENT PRIZES: the one place to change them.
 *
 * Owner, 27 Nov 2026: every wave beaten pays Glimmers (event coins, the
 * Decorations tab's currency), more at the totem waves; the totem itself
 * comes at wave 1 and goes up at waves 10, 20 and 30, gold at bonus wave 1
 * and Black Diamond at bonus wave 2 (Flash's `isMajorWave`,
 * `BTOTEM.EarnedTotemLevel`).
 *
 * PLACEHOLDER Glimmer numbers, waiting for the owner's approval:
 *   ordinary wave 5, totem wave (1, 10, 20, 30) 20, bonus wave 1 40, bonus
 *   wave 2 60: 26 x 5 + 4 x 20 + 40 + 60 = 310 for all 32 waves of one
 *   event (a 14-day big event pays 400, `eventRewards.ts`).
 * ═══════════════════════════════════════════════════════════════════════
 */
export const WAVE_GLIMMERS = {
  ordinary: 5,
  totemWave: 20,
  bonus1: 40,
  bonus2: 60,
} as const;

/** The totem's level after each totem wave (1-based wave number), Flash's `EarnedTotemLevel`. */
export const TOTEM_LEVEL_AFTER_WAVE: Readonly<Record<number, number>> = { 1: 1, 10: 2, 20: 3, 30: 4, 31: 5, 32: 6 };

/** The totem's level for a player who has beaten `beaten` waves (0: none yet). */
export const totemLevelFor = (beaten: number): number => {
  let level = 0;
  for (const [wave, at] of Object.entries(TOTEM_LEVEL_AFTER_WAVE)) if (beaten >= Number(wave)) level = Math.max(level, at);
  return level;
};

/** The Glimmers a wave event pays, as {@link WAVE_GLIMMERS}. */
export type WaveGlimmers = { readonly [K in keyof typeof WAVE_GLIMMERS]: number };

/**
 * Flash's 32-wave prize list: Glimmers on every wave, the totem on the totem
 * waves. `glimmers` are the run's own (the stored schedule's numbers,
 * `services/events/eventSchedule/`), the code's when not given.
 */
export const flashWavePrizes = (glimmers: WaveGlimmers = WAVE_GLIMMERS): WavePrize[] =>
  Array.from({ length: 32 }, (_, index) => {
    const wave = index + 1;
    const totemLevel = TOTEM_LEVEL_AFTER_WAVE[wave];
    const paid =
      wave === 31 ? glimmers.bonus1 : wave === 32 ? glimmers.bonus2 : totemLevel ? glimmers.totemWave : glimmers.ordinary;
    return totemLevel ? { glimmers: paid, totemLevel } : { glimmers: paid };
  });

/**
 * Brukkarg War's waves (`data/brukwarWaves.ts`): 5 Glimmers each (beta 12,
 * brukkarg-play's proposal, owner to approve on the desk). Flash paid nothing
 * per wave there; 5 is Wild Monster Invasion's ordinary wave, so 25 waves pay
 * 125 and, with the yards' 15 + 20 + 25 + 30, a full run pays 215 before the
 * clear prize: about what Wild Monster Invasion pays up to its clear, wave 30
 * (26 x 5 + 4 x 20 = 210).
 */
export const BRUKWAR_WAVE_GLIMMERS = 5;

/** One prize per Brukkarg War wave: {@link BRUKWAR_WAVE_GLIMMERS} each, no totem. */
export const brukwarWavePrizes = (waves: number, glimmers: number = BRUKWAR_WAVE_GLIMMERS): WavePrize[] =>
  Array.from({ length: waves }, () => ({ glimmers }));
