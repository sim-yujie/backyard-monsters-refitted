import { allowanceOf, type RepeatAllowance } from "./cap.js";
import { repeatFeeFor } from "./fee.js";
import {
  planMoves,
  movesKey,
  type Counts,
  type MovePlan,
  type PlanYard,
  type SizeOf,
  type YardMove,
} from "./moves.js";
import {
  biggestOf,
  championHealth,
  ownedOf,
  supplyShortfall,
  type CombatFacts,
  type OwnedChampion,
  type PlanFling,
  type PlanNeeds,
  type PlanShortfall,
} from "./needs.js";

/**
 * Whether a camp's Repeat attack can run, and why not. The server answers a
 * Repeat's press and the plan check with these pieces; the map puts the same
 * pieces together itself ({@link repeatVerdict}) from what it holds already,
 * so opening a camp's window asks nothing.
 */

/** Where a yard sits, so the prompt can name it without a lookup. */
export interface YardLabel {
  readonly main: boolean;
  readonly x: number;
  readonly y: number;
}

/** A shielded outpost in reach, as the warnings name it. */
export interface ShieldedYard {
  readonly baseid: string;
  readonly x: number;
  readonly y: number;
  /** When its shield ends, server seconds. */
  readonly ends: number;
}

/** No room in range for the monsters that would have to move in. */
export interface NoRoom {
  /** Housing space the monsters that must move in take. */
  readonly need: number;
  /** Free housing in each yard in range that could take them. */
  readonly free: readonly { readonly baseid: string; readonly free: number }[];
}

/** The plan's biggest fling against the room the player has now. */
export interface PlanOverRoom {
  /** The biggest fling of the plan, in bucket units, champion included. */
  readonly biggest: number;
  /** What one fling may carry now. */
  readonly room: number;
}

/** A plan as the panels describe it. */
export interface PlanSummary {
  readonly tribe: string;
  readonly level: number;
  /** The camp the plan was played on, and when. */
  readonly recordedOn: { readonly baseid: string; readonly x: number; readonly y: number };
  readonly recordedAt: number;
  readonly monsters: Readonly<Record<string, number>>;
  /**
   * Each champion flung, at the level and power level it would fight at now, with
   * its health now and at full; no health for one the player no longer has.
   */
  readonly champions: readonly {
    readonly t: number;
    readonly l: number;
    readonly pl?: number;
    readonly hp?: number;
    readonly max?: number;
  }[];
  readonly bombs: readonly string[];
  /** The attack used siege weapons, which are not repeated. */
  readonly siege: boolean;
}

/** A saved plan as the map keeps it: what it needs, never how it is played. */
export interface SavedPlan extends PlanNeeds {
  readonly tribe: string;
  readonly level: number;
  readonly recordedOn: PlanSummary["recordedOn"];
  /** Unix seconds. */
  readonly recordedAt: number;
  /** The flings that may be its biggest (`biggestFlings`). */
  readonly flings: readonly PlanFling[];
}

/** {@link PlanSummary} of a plan with the player's champions as they are now. */
export const summaryOfPlan = (
  plan: Omit<SavedPlan, "flings">,
  champions: readonly (OwnedChampion | null | undefined)[] | null | undefined,
  combat: Pick<CombatFacts, "maxHealth">,
): PlanSummary => ({
  tribe: plan.tribe,
  level: plan.level,
  recordedOn: plan.recordedOn,
  recordedAt: plan.recordedAt,
  monsters: plan.monsters,
  champions: plan.champions.map((t) => {
    const owned = ownedOf(champions, t);
    const pl = Number(owned?.pl);
    return {
      t,
      l: owned?.l ?? 0,
      ...(Number.isInteger(pl) && pl > 0 && { pl }),
      ...championHealth(owned, combat),
    };
  }),
  bombs: plan.bombs,
  siege: plan.siege,
});

/** The army stands ready, or can be gathered. */
export const workable = (move: MovePlan): boolean => move.kind === "ready" || move.kind === "moves";

/** What is missing: the monsters no yard can send, then champions, the fee and bombs. */
export const missingOf = (
  move: MovePlan,
  others: readonly PlanShortfall[],
): PlanShortfall[] => [
  ...(move.kind === "short"
    ? move.short.map(({ id, need, have }) => ({ kind: "monster" as const, id, need, have }))
    : []),
  ...others,
];

/** What the yards say about a plan, as the answers carry it. */
export interface MovesPart {
  /**
   * Monsters to move into the yards in range first (Smart Repeat attack):
   * empty when those yards already hold the army, or when it is refused.
   */
  readonly moves: readonly YardMove[];
  /** The moves' key, sent back with "Move and attack"; null without moves. */
  readonly movesKey: string | null;
  /** The army could be gathered but the yards in range cannot house it; null otherwise. */
  readonly noRoom: NoRoom | null;
  /** Where each yard `moves` and `noRoom` name sits. */
  readonly yards: Readonly<Record<string, YardLabel>>;
  /**
   * The shielded outposts in reach the army needs (desk card pvp-war1):
   * refused, Repeat attack never ends a shield. Empty otherwise.
   */
  readonly shielded: readonly ShieldedYard[];
}

/** Nothing said about the yards: no plan, or the camp is out of range. */
export const NO_MOVES: MovesPart = {
  moves: [],
  movesKey: null,
  noRoom: null,
  yards: {},
  shielded: [],
};

/** The moves, their key, and the housing verdict. */
export const movesPartOf = (
  move: MovePlan,
  missing: readonly PlanShortfall[],
  shielded: readonly ShieldedYard[],
  yards: Readonly<Record<string, YardLabel>>,
): MovesPart => {
  // Nothing moves for an attack refused anyway (a champion not ready, say, or shields it
  // would spend).
  const refused = missing.length > 0 || shielded.length > 0;
  const moves = move.kind === "moves" && !refused ? move.moves : [];
  return {
    moves,
    movesKey: moves.length > 0 ? movesKey(moves) : null,
    noRoom: move.kind === "housing" && !refused ? { need: move.need, free: move.free } : null,
    yards: refused ? {} : yards,
    shielded,
  };
};

/** Null when the biggest fling fits the best Flinger of the yards flinging. */
export const overRoomOf = (
  flings: readonly PlanFling[],
  room: number | undefined,
  levels: Readonly<Record<string, number>>,
  champions: readonly (OwnedChampion | null | undefined)[] | null | undefined,
  combat: Pick<CombatFacts, "monsterRoom" | "championRoom">,
): PlanOverRoom | null => {
  if (room === undefined) return null;
  const biggest = biggestOf(flings, levels, champions, combat);
  return biggest > room ? { biggest, room } : null;
};

/** The camp a Repeat attack is for, as it is now. */
export interface CampFacts {
  readonly baseid: string;
  readonly level: number;
  /** Someone is attacking it right now. */
  readonly underAttack: boolean;
  /** Its damage now, whole; 0 once it has regenerated. */
  readonly damage: number;
  /**
   * No building of it is damaged, so a hand attack with monsters on it would
   * save a Repeat plan (patch 8.3). A camp scratched below 1% reads `damage` 0
   * but is not fresh; one that has regenerated is.
   */
  readonly fresh: boolean;
}

/** The plan a camp would repeat and whether the player can run it now. */
export interface PlanAnswer extends MovesPart {
  readonly baseid: string;
  /** The plan the camp would repeat, or null when the player has none for it. */
  readonly plan: PlanSummary | null;
  /** What the attacker lacks for it: empty when they have everything. */
  readonly missing: readonly PlanShortfall[];
  /** The camp is out of the reach of every Flinger the player has. */
  readonly outOfRange: boolean;
  readonly underAttack: boolean;
  readonly damage: number;
  readonly fresh: boolean;
  /** Repeat attack's putty fee for this camp, burned before it starts. */
  readonly fee: number;
  /**
   * The plan's biggest fling is more than the Flinger in range holds now
   * (patch 10.1): refused, play the camp once by hand. Null when it fits or
   * the camp is out of range.
   */
  readonly overRoom: PlanOverRoom | null;
  /** The player's Repeat attacks left; at 0 a Repeat is refused `capReached`. */
  readonly repeats: RepeatAllowance;
}

/** What was worked out for a saved plan. */
export interface PlanFound {
  readonly summary: PlanSummary;
  readonly outOfRange: boolean;
  readonly missing: readonly PlanShortfall[];
  readonly part: MovesPart;
  readonly overRoom: PlanOverRoom | null;
}

/** The answer both sides give; `found` null without a saved plan. */
export const answerOf = (
  camp: CampFacts,
  fee: number,
  repeats: RepeatAllowance,
  found: PlanFound | null,
): PlanAnswer => {
  const { baseid, underAttack, damage, fresh } = camp;
  const inRange = found && !found.outOfRange;
  return {
    baseid,
    plan: found?.summary ?? null,
    missing: found?.missing ?? [],
    // Out of range nothing can move in, so only what no yard has is named.
    ...(inRange ? found.part : NO_MOVES),
    outOfRange: found?.outOfRange ?? false,
    underAttack,
    damage,
    fresh,
    fee,
    overRoom: inRange ? found.overRoom : null,
    repeats,
  };
};

/** One of the player's yards, as the map holds it. */
export interface KnownYard extends YardLabel {
  readonly baseid: string;
  /** Its own Flinger reaches the camp. */
  readonly reaches: boolean;
  readonly flinger: number | undefined;
  readonly housed: Readonly<Counts>;
  /** When its damage protection ends, server seconds; 0 for none, and for the main yard. */
  readonly shieldEnds: number;
  /** Under attack: nothing may move in or out. */
  readonly busy: boolean;
}

/** All {@link repeatVerdict} reads. */
export interface VerdictFacts {
  readonly camp: CampFacts;
  /** The saved plan for the camp's tribe and level, or null. */
  readonly plan: SavedPlan | null;
  /** When the player's Repeat attacks started, unix seconds. */
  readonly starts: readonly number[];
  /** Every yard of the player's, the main yard first. */
  readonly yards: readonly KnownYard[];
  readonly champions: readonly (OwnedChampion | null | undefined)[] | null | undefined;
  /** The levels the player's monsters fight at. */
  readonly levels: Readonly<Record<string, number>>;
  readonly catapultLevel: number;
  readonly resources: Readonly<Record<string, number>> | null | undefined;
  /** Server seconds. */
  readonly now: number;
}

/** Housing is the server's to weigh: no yard here has room, so a move in reads `housing`. */
const ONE_EACH: SizeOf = () => 1;

const moveOver = (
  needs: Readonly<Counts>,
  yards: readonly KnownYard[],
  reaches: (yard: KnownYard) => boolean,
): MovePlan =>
  planMoves(
    needs,
    yards.map(
      (yard): PlanYard => ({
        baseid: yard.baseid,
        main: yard.main,
        reaches: reaches(yard),
        housed: yard.housed,
        capacity: 0,
        busy: yard.busy,
      }),
    ),
    ONE_EACH,
  );

const bestFlinger = (yards: readonly KnownYard[]): number | undefined => {
  let best: number | undefined;
  for (const { flinger } of yards) {
    if (flinger !== undefined) best = Math.max(best ?? 0, flinger);
  }
  return best;
};

/**
 * The server's own answer for a camp (`autoAttackPlanFor`), from what the map
 * holds. Null when only the server can say: monsters must move in from yards
 * out of range first, which takes every yard's housing.
 *
 * Shields as the server weighs them (`shieldAwarePlan`): first without the
 * shielded outposts in reach, and only when that army is short with them.
 */
export const repeatVerdict = (facts: VerdictFacts, combat: CombatFacts): PlanAnswer | null => {
  const { camp, plan, yards, now } = facts;
  const fee = repeatFeeFor(camp.level);
  if (fee === null) return null;
  const repeats = allowanceOf(facts.starts, now);
  if (!plan) return answerOf(camp, fee, repeats, null);

  const isShielded = (yard: KnownYard) => yard.shieldEnds > now;
  const inReach = yards.filter((yard) => yard.reaches);
  const open = inReach.filter((yard) => !isShielded(yard));
  let flinging = open;
  let shielded: ShieldedYard[] = [];
  let move = moveOver(plan.monsters, yards, (yard) => open.includes(yard));
  if (open.length < inReach.length && move.kind === "short") {
    flinging = inReach;
    move = moveOver(plan.monsters, yards, (yard) => yard.reaches);
    if (move.kind === "ready") {
      shielded = inReach
        .filter(isShielded)
        .map(({ baseid, x, y, shieldEnds }) => ({ baseid, x, y, ends: shieldEnds }));
    }
  }
  const { champions, catapultLevel, resources, levels } = facts;
  const supply = { champions, catapultLevel, resources, fee };
  const others = supplyShortfall(plan, supply, combat);
  // Something else refuses it, or no yard is in range: nothing moves either way.
  const moot = inReach.length === 0 || (others.length > 0 && open.length === inReach.length);
  if (!moot && (move.kind === "moves" || move.kind === "housing")) return null;
  const missing = missingOf(move, others);
  const flinger = bestFlinger(flinging);
  const room = flinger === undefined ? undefined : combat.flingRoomAt(flinger);
  return answerOf(camp, fee, repeats, {
    summary: summaryOfPlan(plan, champions, combat),
    outOfRange: inReach.length === 0,
    missing,
    part: movesPartOf(move, missing, shielded, {}),
    overRoom: overRoomOf(plan.flings, room, levels, champions, combat),
  });
};
