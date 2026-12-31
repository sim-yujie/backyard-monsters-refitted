import { monsterStats } from "../../src/game-data/stats/monsterStats.js";
import { attack, rosterOf, type Attacker, type Shares, type Standing } from "./fight.js";
import type { PitYard } from "./yard.js";

/**
 * The players a pit floor is made for, with the monsters and levels real ones
 * have at each Under Hall, and how many attacks they need. Damage and lost
 * defenders carry over from attack to attack, as in the pit.
 *
 * A test player tries every army it owns from four sides and keeps the attack
 * that destroys most. It never waits, aims or saves Magma, so a careful player
 * needs fewer attacks.
 */
export interface Player {
  readonly name: string;
  /** Housing space of all Compounds, sent in one attack. */
  readonly room: number;
  /** The monsters this player owns and their levels. */
  readonly levels: Readonly<Record<string, number>>;
}

const ARMIES: readonly Shares[] = [
  { IC1: 0.6, IC2: 0.4 }, { IC2: 0.7, IC1: 0.3 }, { IC3: 0.5, IC2: 0.5 }, { IC4: 0.6, IC3: 0.4 }, { IC4: 0.6, IC2: 0.4 },
  { IC5: 1 }, { IC7: 0.6, IC4: 0.4 }, { IC6: 0.7, IC3: 0.3 }, { IC8: 0.7, IC2: 0.3 },
];
const SIDES = [0, 90, 180, 270] as const;
const MOST_ATTACKS = 15;

export interface Clearing {
  /** Attacks to 90%, or null when the player gets stuck. */
  readonly attacks: number | null;
  /** The damage after each attack, percent. */
  readonly damage: readonly number[];
  readonly armies: readonly string[];
  /** The side of the first attack, degrees in yard units. */
  readonly side: number;
  /** Magma of all monsters sent; none come home. */
  readonly magma: number;
  readonly left: Standing;
}

const magmaOf = (army: Shares, attacker: Attacker): number =>
  Object.entries(rosterOf(army, attacker)).reduce((sum, [id, n]) => {
    const costs = (monsterStats as unknown as Record<string, { props: { cResource: number[] } }>)[id]!.props.cResource;
    return sum + n * costs[Math.min(costs.length, attacker.levels[id]!) - 1]!;
  }, 0);

export const clearFloor = (yard: PitYard, player: Player, seed = 1, most = MOST_ATTACKS): Clearing => {
  const attacker: Attacker = { fling: player.room, levels: player.levels };
  const armies = ARMIES.filter((army) => Object.keys(army).every((id) => player.levels[id]));
  const damage: number[] = [];
  const names: string[] = [];
  let magma = 0;
  let side = 0;
  let was: Standing = { health: {}, monsters: yard.monsters };
  let stuck = 0;
  while (damage.length < most && stuck < 2) {
    const one = (army: Shares, side: number, split: boolean) => ({ army, side, ...attack(yard, attacker, army, side, split, was, seed * 1009 + damage.length) });
    const tries = armies.flatMap((army) => SIDES.map((side) => one(army, side, false)));
    tries.sort((a, b) => b.result.damage - a.result.damage);
    // The best two again as two drops.
    tries.push(...tries.slice(0, 2).map(({ army, side }) => one(army, side, true)));
    tries.sort((a, b) => b.result.damage - a.result.damage);
    const top = tries[0]!;
    stuck = top.result.damage - (damage.at(-1) ?? 0) < 1 ? stuck + 1 : 0;
    if (!damage.length) side = top.side;
    damage.push(top.result.damage);
    names.push(top.result.army);
    magma += magmaOf(top.army, attacker);
    was = top.left;
    if (top.result.damage >= 90) return { attacks: damage.length, damage, armies: names, side, magma, left: was };
  }
  return { attacks: null, damage, armies: names, side, magma, left: was };
};

/** Whether a floor falls in one attack; the same answer as `clearFloor`, but it stops at the first army that does it. */
const fallsAtOnce = (yard: PitYard, player: Player, seed: number): boolean => {
  const attacker: Attacker = { fling: player.room, levels: player.levels };
  const fresh: Standing = { health: {}, monsters: yard.monsters };
  const tries: { army: Shares; side: number; damage: number }[] = [];
  for (const army of ARMIES.filter((one) => Object.keys(one).every((id) => player.levels[id])))
    for (const side of SIDES) {
      const { damage } = attack(yard, attacker, army, side, false, fresh, seed * 1009).result;
      if (damage >= 90) return true;
      tries.push({ army, side, damage });
    }
  tries.sort((a, b) => b.damage - a.damage);
  return tries.slice(0, 2).some(({ army, side }) => attack(yard, attacker, army, side, true, fresh, seed * 1009).result.damage >= 90);
};

/**
 * How much of a player's army a floor takes, in attacks and without steps, so
 * floors that both take two can still be told apart: 0.5 falls to half of the
 * Compounds' room, 2.3 needs a third attack for its last third. The mean of
 * `fights`; one fight can be an attack off either way. A fight the player
 * cannot win makes it Infinity.
 *
 * `near`: the number it will be compared with. A first fight far from it
 * settles the question, and a floor that falls in one attack is just 1 when
 * `near` is above that.
 */
export const effortOf = (yard: PitYard, player: Player, near?: number, fights = 3): number => {
  const most = near === undefined ? MOST_ATTACKS : Math.min(MOST_ATTACKS, Math.ceil(near) + 3);
  const shares = near === undefined || near <= 1;
  let sum = 0;
  for (let seed = 1; seed <= fights; seed++) {
    const { attacks, damage } = clearFloor(yard, player, seed, most);
    if (attacks === null) return Infinity;
    if (attacks > 1) sum += attacks - 1 + (90 - damage.at(-2)!) / (damage.at(-1)! - damage.at(-2)!);
    else {
      let share = 1;
      while (shares && share > 0.15 && fallsAtOnce(yard, { ...player, room: Math.round(player.room * (share - 0.1)) }, seed)) share -= 0.1;
      sum += share;
    }
    if (near !== undefined && seed === 1 && Math.abs(sum - near) > Math.max(0.7, near * 0.35)) return Math.round(sum * 100) / 100;
  }
  return Math.round((sum / fights) * 100) / 100;
};
