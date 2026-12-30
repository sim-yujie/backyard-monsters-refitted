import type { Player } from "./player.js";

/**
 * Moloch's Pit's difficulty plan (owner, 30 Dec 2026): twenty floors for each
 * Under Hall, from 4 up. The hall is a guide, never a lock. A floor need not
 * fall in one attack, and it only gets harder inside its twenty.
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
    from, to: from + 19, hall, ...(guess && { guess }),
    player: { name: `UH${hall}`, room, levels },
    plain: { name: `UH${hall} without Balthazar`, room, levels: ground },
  };
};

/** A UH4 player's Compounds hold 1,280 in all. The Compound's size is still being decided: change the rooms here. */
export const BANDS: readonly Band[] = [
  band(1, 4, 1280, { IC1: 2, IC2: 2, IC3: 2, IC4: 2, IC5: 2 }),
  band(21, 5, 1790, { IC1: 3, IC2: 3, IC3: 2, IC4: 2, IC5: 2, IC6: 2, IC7: 1 }),
  band(41, 6, 2720, { IC1: 5, IC2: 5, IC3: 3, IC4: 3, IC5: 4, IC6: 3, IC7: 3, IC8: 2 }),
  band(61, 7, 3620, { IC1: 5, IC2: 5, IC3: 5, IC4: 5, IC5: 5, IC6: 5, IC7: 5, IC8: 4 }, true),
  band(81, 8, 3620, { IC1: 6, IC2: 6, IC3: 6, IC4: 6, IC5: 6, IC6: 6, IC7: 6, IC8: 6 }, true),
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

/** Floors 1 to 5 for the newcomer, 6 to 20 for Under Hall 4. */
const FIRST = [0.6, 0.85, 0.95, 1.8, 2.7, 0.6, 0.75, 0.95, 1.25, 1.6, 1.85, 2.05, 2.3, 2.55, 2.8, 3, 3.25, 3.45, 3.65, 3.9] as const;

export const wantedFor = (floor: number): Wanted => {
  const { from, player } = bandFor(floor);
  const at = floor - from;
  if (from === 1) return { player: floor <= 5 ? NEWCOMER : player, effort: FIRST[at]!, plain: Math.min(10, 3.5 + Math.max(0, floor - 6) * 0.7) };
  // A new band starts where the one before ends: about two attacks for a player one hall up.
  return { player, effort: 2 + (1.9 * at) / 19, plain: 5 + (5 * at) / 19 };
};
