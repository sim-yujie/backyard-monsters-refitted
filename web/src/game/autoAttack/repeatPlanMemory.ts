import type { AutoAttackPlanResponse } from "@/api/autoAttack";

/**
 * The Repeat attack button's memory (patch 10.1, owner's fix C): the last
 * plan check answer the map was given, kept for this session only (never
 * written to the browser's storage), so a camp's window can show its plan and
 * its Repeat attack button at once while the server is asked again in the
 * background (`AutoAttackControl`).
 *
 * What it shows is never what runs: a tap before the fresh answer is in waits
 * for it, and runs only when that answer is the same plan and can still run.
 *
 * - Per camp: the whole answer, refusal and moves included.
 * - Per tribe and level: the last answer that could run as it was (a plan, no
 *   refusal, no moves), for another camp of the same kind. Only that one: a
 *   refusal (out of range, what is short, moves) belongs to the camp it was
 *   given for.
 *
 * Forgotten when a plan may have changed: a hand attack starts (it may
 * record a new plan), or a Repeat attack lands for that tribe and level (its
 * army and the pool are spent).
 */

/** The parts of a camp the memory is keyed on. */
export interface RememberedCamp {
  readonly baseid: string;
  readonly tribe: string;
  readonly level: number;
}

/** A remembered answer, and whether it was given for this very camp. */
export interface RecalledPlan {
  readonly answer: AutoAttackPlanResponse;
  /** False: it was another camp's of the same tribe and level, its camp facts swapped for this one's. */
  readonly sameCamp: boolean;
}

/** Tribe and level, as both the map cell and the plan name them. */
const kindOf = (tribe: string, level: number): string => `${tribe.trim().toLowerCase()}:${level}`;

/** An answer that runs at once from the window: a plan, nothing refusing it, nothing to move. */
const runsAsItIs = (answer: AutoAttackPlanResponse): boolean =>
  answer.plan !== null &&
  answer.missing.length === 0 &&
  !answer.outOfRange &&
  !answer.underAttack &&
  !answer.noRoom &&
  (answer.moves?.length ?? 0) === 0;

export class RepeatPlanMemory {
  private readonly byCamp = new Map<string, { kind: string; answer: AutoAttackPlanResponse }>();
  private readonly byKind = new Map<string, AutoAttackPlanResponse>();

  /** Keeps the server's answer for a camp. */
  remember(camp: RememberedCamp, answer: AutoAttackPlanResponse): void {
    const kind = kindOf(camp.tribe, camp.level);
    this.byCamp.set(camp.baseid, { kind, answer });
    if (answer.plan && runsAsItIs(answer)) this.byKind.set(kind, answer);
    // The plan is gone, or now refused: no other camp of the kind should show it as ready.
    else this.byKind.delete(kind);
  }

  /**
   * What to show for a camp before the server answers: its own last answer,
   * else another camp's of the same tribe and level that ran as it was, with
   * this camp's id and damage. Null when nothing is remembered.
   *
   * @param camp - The camp.
   * @param damage - The camp's damage as the map shows it, for another camp's answer.
   */
  recall(camp: RememberedCamp, damage: number): RecalledPlan | null {
    const own = this.byCamp.get(camp.baseid);
    if (own && own.kind === kindOf(camp.tribe, camp.level)) return { answer: own.answer, sameCamp: true };
    const other = this.byKind.get(kindOf(camp.tribe, camp.level));
    if (!other) return null;
    // Whether this camp is scratched below 1% is the server's to say: no "Damaged" chip until it does.
    const { fresh: _otherCamps, ...rest } = other;
    return { answer: { ...rest, baseid: camp.baseid, damage }, sameCamp: false };
  }

  /** A Repeat attack landed for a tribe and level: its army and the pool moved on. */
  forgetKind(tribe: string, level: number): void {
    const kind = kindOf(tribe, level);
    this.byKind.delete(kind);
    for (const [baseid, entry] of this.byCamp) if (entry.kind === kind) this.byCamp.delete(baseid);
  }

  /** A hand attack started: any plan may be replaced. */
  forgetAll(): void {
    this.byCamp.clear();
    this.byKind.clear();
  }
}

/** The session's memory, shared by every camp window. */
export const repeatPlanMemory = new RepeatPlanMemory();
