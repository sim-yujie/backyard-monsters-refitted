/**
 * Moloch's raids on the player's Inferno yard (beta 11, owner grilling of
 * 4 Dec 2026, `docs/design/wild-raids.md` §13): the ladder that sizes them.
 *
 * There is no threat on the Inferno: a raid's size comes from the player's
 * Inferno level alone (`infernoYardLevel`, the top bar's Inferno level, beta
 * 10). The row used is the last one whose `level` is at or below it, so
 * level 0 and 1 both take the first row and anything past the last row takes
 * the last.
 *
 * ┌──────────────────────────────────────────────────────────────────────┐
 * │ PLACEHOLDER NUMBERS. The owner sets the real steps on a desk card;   │
 * │ change a row here and nothing else.                                  │
 * └──────────────────────────────────────────────────────────────────────┘
 *
 * Columns:
 * - `level`: the lowest Inferno level the row is for.
 * - `army`: Moloch's monsters, by id and count (IC1 Spurtz .. IC8; their
 *   names show in the alert). Held to `RAID_MAX_RAIDERS` (400) in all.
 * - `tier`: the raiders' level, 1 to 6, in their stat tables (the surface
 *   raiders take the player's Academy level instead).
 * - `sides`: how many sides they come in from (1 to 4).
 * - `drops`: timed drop groups per side (1 = all at once).
 * - `gap`: seconds between the drop groups.
 * - `korath`: a wild Korath's level leading the raid, 0 for none.
 * - `power`: Korath's power level (0 to 3), which unlocks his abilities.
 * - `leave`: seconds after the last drop the raiders still standing go home
 *   (0 = they stay to the end), as the surface threat steps. Kept on every
 *   row: a small raid on a yard with few towers otherwise runs ~11 minutes.
 */

/** One step of the ladder. */
export interface InfernoRaidStep {
  readonly level: number;
  readonly army: Readonly<Record<string, number>>;
  readonly tier: number;
  readonly sides: 1 | 2 | 3 | 4;
  readonly drops: number;
  readonly gap: number;
  readonly korath: number;
  readonly power: number;
  readonly leave: number;
}

const row = (
  level: number,
  army: Readonly<Record<string, number>>,
  tier: number,
  sides: InfernoRaidStep["sides"],
  drops: number,
  gap: number,
  korath: number,
  power: number,
  leave: number
): InfernoRaidStep => ({ level, army, tier, sides, drops, gap, korath, power, leave });

/** PLACEHOLDER: the owner's desk card sets these. */
export const INFERNO_RAID_STEPS: readonly InfernoRaidStep[] = [
  //  Inferno lvl  army                                                    tier sides drops gap korath pow leave
  row(1, { IC1: 8, IC2: 4 }, 1, 1, 1, 0, 0, 0, 180),
  row(5, { IC1: 14, IC2: 8, IC3: 3 }, 1, 1, 2, 10, 0, 0, 180),
  row(10, { IC1: 24, IC2: 14, IC3: 8, IC5: 3 }, 2, 2, 2, 10, 0, 0, 180),
  row(15, { IC1: 30, IC2: 18, IC3: 10, IC5: 5, IC4: 3 }, 2, 2, 2, 10, 0, 0, 180),
  row(20, { IC2: 30, IC3: 16, IC5: 9, IC4: 5, IC7: 8 }, 3, 3, 2, 12, 0, 0, 180),
  row(25, { IC2: 32, IC3: 18, IC5: 10, IC6: 12, IC7: 8 }, 3, 3, 2, 12, 0, 0, 180),
  row(30, { IC2: 36, IC3: 22, IC5: 12, IC6: 16, IC7: 10 }, 4, 3, 2, 12, 1, 0, 180),
  row(35, { IC2: 42, IC3: 10, IC5: 14, IC6: 20, IC7: 14, IC8: 6 }, 4, 4, 2, 15, 2, 1, 180),
  row(40, { IC2: 46, IC5: 16, IC6: 24, IC7: 16, IC8: 10 }, 5, 4, 3, 15, 3, 1, 180),
  row(45, { IC2: 52, IC5: 18, IC6: 28, IC7: 18, IC8: 14 }, 5, 4, 4, 15, 4, 2, 180),
  row(50, { IC2: 60, IC5: 20, IC6: 32, IC7: 22, IC8: 18 }, 6, 4, 5, 15, 6, 3, 180),
];

/**
 * Seconds after Korath lands that he leaves the yard if still standing, as
 * the surface's wild champion (`RAID_CHAMPION_LEAVE_SECONDS`).
 */
export const INFERNO_RAID_KORATH_LEAVE_SECONDS = 120;
