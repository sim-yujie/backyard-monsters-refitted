import { movesKey, planMoves, type MovePlan, type PlanYard, type YardMove } from "../base/autoAttack/movePlan.js";
import type { YardLabel } from "../base/autoAttack/repeatMoves.js";
import type { ShieldedYard } from "../maproom/v2/shieldedYards.js";
import { isShieldUp } from "../maproom/v2/spendOrder.js";
import type { Counts } from "../yard/attackRoster.js";
import { housedIn, housingOf, moveBatch, ownYards, setHoused, yardsReaching } from "./armies.js";
import { coord, yardUnderAttack, type Site, type World } from "./world.js";
import { housingUse } from "./yardArmy.js";

/**
 * Smart moving, as in Map Room 2: which monsters to bring into the yards whose
 * Flinger reaches a camp before a saved army can attack it. A yard's `baseid`
 * is its cell.
 */

const sizeOf = (id: string): number => housingUse({ [id]: 1 });
const labelOf = (site: Site): YardLabel => ({ main: site.kind === "main", ...coord(site.id) });

export interface Gathering {
  readonly move: MovePlan;
  /** Where each yard named in `move` sits. */
  readonly yards: Record<string, YardLabel>;
  /** The yards the attack flings from. */
  readonly from: readonly Site[];
  /** Protected outposts in reach stay out of the attack. */
  readonly keepShields: boolean;
  /** Protected outposts the army cannot do without. Empty when it cannot be gathered at all. */
  readonly shielded: readonly ShieldedYard[];
}

const workable = (move: MovePlan): boolean => move.kind === "ready" || move.kind === "moves";

function labelsOf(w: World, move: MovePlan): Record<string, YardLabel> {
  const named = move.kind === "moves" ? move.moves.flatMap(({ from, to }) => [from, to])
    : move.kind === "housing" ? move.free.map(({ baseid }) => baseid) : [];
  return Object.fromEntries(named.map((id) => [id, labelOf(w.sites[Number(id)]!)]));
}

/** Gather an army for an attack on a cell, from yards without protection first (`shieldAwarePlan` in Map Room 2). */
export function gather(w: World, slot: number, cell: number, needs: Readonly<Counts>): Gathering {
  const inReach = yardsReaching(w, slot)(cell).filter((site) => !yardUnderAttack(w, site.id));
  const plan = (from: readonly Site[]) => {
    const reaching = new Set(from.map(({ id }) => id));
    const move = planMoves(needs, ownYards(w, slot).map((site): PlanYard => ({
      baseid: String(site.id), main: site.kind === "main", reaches: reaching.has(site.id),
      housed: housedIn(w, site), capacity: housingOf(site), busy: !!yardUnderAttack(w, site.id),
    })), sizeOf);
    return { move, from, yards: labelsOf(w, move) };
  };
  const shielded = inReach.filter((site) => site.kind === "outpost" && isShieldUp(site.shield, w.now));
  if (!shielded.length) return { ...plan(inReach), keepShields: false, shielded: [] };
  const kept = plan(inReach.filter((site) => !shielded.includes(site)));
  if (workable(kept.move)) return { ...kept, keepShields: true, shielded: [] };
  const all = plan(inReach);
  return {
    ...all, keepShields: false,
    shielded: workable(all.move) ? shielded.map(({ id, shield }) => ({ baseid: String(id), ...coord(id), ends: shield })) : [],
  };
}

/** The moves to make, with the key the player's yes carries back. */
export const movesOf = (move: MovePlan): { moves: readonly YardMove[]; movesKey: string | null } =>
  move.kind === "moves" ? { moves: move.moves, movesKey: movesKey(move.moves) } : { moves: [], movesKey: null };

/** Make the moves, then start the attack. If it is refused, every monster goes back. */
export async function afterMoves<T>(
  w: World, slot: number, moves: readonly YardMove[], attack: () => T | Promise<T>,
): Promise<T> {
  if (!moves.length) return attack();
  const before = [...new Set(moves.flatMap(({ from, to }) => [from, to]))]
    .map((cell) => w.sites[Number(cell)]!).map((site) => ({ site, housed: { ...housedIn(w, site) } }));
  moveBatch(w, slot, moves.map(({ from, to, monsters }) => ({ from: Number(from), to: Number(to), moved: monsters })));
  try {
    return await attack();
  } catch (error) {
    for (const { site, housed } of before) setHoused(w, site, housed);
    throw error;
  }
}
