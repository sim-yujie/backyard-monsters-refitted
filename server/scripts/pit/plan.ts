import type { Player } from "./player.js";

/**
 * The Cinder Pit's difficulty plan (owner, 31 Dec 2026): forty floors for each
 * Under Hall from 4 to 10. The hall is a guide, never a lock. A floor need not
 * fall in one attack, and it only gets harder inside its forty. What a floor is
 * built with is in `table.ts`; this says how hard it should be.
 *
 * Every band has two players. `player` owns the monster that suits it best and
 * sets how hard a floor is. `plain` lacks that monster and may need many more
 * attacks, but no floor may stop them.
 */
export interface Band {
  readonly from: number;
  readonly to: number;
  /** The Under Hall of the players it is for. */
  readonly hall: number;
  readonly player: Player;
  readonly plain: Player;
  /** Monster levels are read off real players' yards up to Under Hall 6; above it nobody plays yet. */
  readonly guess?: true;
}

const band = (from: number, hall: number, room: number, levels: Player["levels"], guess?: true): Band => {
  // Balthazar, the first flyer, is the monster most players of a hall do not have.
  const { IC5: _flyer, ...ground } = levels;
  return {
    from, to: from + 39, hall, ...(guess && { guess }),
    player: { name: `UH${hall}`, room, levels },
    plain: { name: `UH${hall} without Balthazar`, room, levels: ground },
  };
};

const all = (level: number): Player["levels"] => ({ IC1: level, IC2: level, IC3: level, IC4: level, IC5: level, IC6: level, IC7: level, IC8: level });

/** The rooms are what all Compounds of a hall hold together, 200 / 300 / 520 / 640 / 900 / 1,200 by level. */
export const BANDS: readonly Band[] = [
  band(1, 4, 1280, { IC1: 2, IC2: 2, IC3: 2, IC4: 2, IC5: 2 }),
  band(41, 5, 1800, { IC1: 3, IC2: 3, IC3: 2, IC4: 2, IC5: 2, IC6: 2, IC7: 1 }),
  band(81, 6, 2400, { IC1: 5, IC2: 5, IC3: 3, IC4: 3, IC5: 4, IC6: 3, IC7: 3, IC8: 2 }),
  band(121, 7, 3600, { ...all(5), IC8: 4 }, true),
  band(161, 8, 3600, all(6), true),
  band(201, 9, 4800, all(6), true),
  band(241, 10, 4800, all(6), true),
];

/** Who has just opened the pit (its raid comes at Under Hall 3): floors 1 to 5 are made for them. */
export const NEWCOMER: Player = { name: "UH3", room: 520, levels: { IC1: 1, IC2: 1, IC3: 1, IC4: 1 } };

export const bandFor = (floor: number): Band => BANDS.find((one) => floor <= one.to) ?? BANDS.at(-1)!;

/** How much of whose army a floor takes, in attacks (`effortOf`). */
export interface Wanted {
  readonly player: Player;
  readonly effort: number;
  /** The same for the band's plain player: at most this. */
  readonly plain: number;
}

/** Floors 1 to 5 for the newcomer, 6 to 20 for Under Hall 4: as hard as the owner found good on 30 Dec 2026. */
const FIRST = [0.6, 0.85, 0.95, 1.8, 2.7, 0.6, 0.75, 0.95, 1.25, 1.6, 1.85, 2.05, 2.3, 2.55, 2.8, 3, 3.25, 3.45, 3.65, 3.9] as const;

export const wantedFor = (floor: number): Wanted => {
  const { from, player } = bandFor(floor);
  const at = floor - from;
  if (floor <= 20) return { player: floor <= 5 ? NEWCOMER : player, effort: FIRST[at]!, plain: Math.min(10, 3.5 + Math.max(0, floor - 6) * 0.7) };
  // Floors 21 to 40 climb evenly from 4 to 6 attacks (owner, 31 Dec 2026), from 10 to 12 without Balthazar.
  if (from === 1) return { player, effort: 4 + (2 * (floor - 21)) / 19, plain: 10 + (2 * (floor - 20)) / 20 };
  // A draft: each later forty starts at two attacks for its own, stronger player and ends at six too.
  return { player, effort: 2 + (4 * at) / 39, plain: 5 + (7 * at) / 39 };
};
