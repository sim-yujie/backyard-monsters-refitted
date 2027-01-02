import { getSession } from "@/api/auth";
import { getRepeatPlans, type RepeatPlansResponse } from "@/api/autoAttack";
import { allowanceOf } from "./rules/cap";
import type { SavedPlan } from "./rules/verdict";

/**
 * The player's saved Repeat attacks, kept for the session
 * (`docs/design/auto-attack.md` §9): asked for once, when the map first
 * opens, and from then on moved by what happens:
 *
 * - a hand attack that saves a plan brings that plan back in its own answer
 *   ({@link take});
 * - a Repeat attack adds its start to the count ({@link noteStart});
 * - a plan saved without this page (an attack the server finished for the
 *   player, or one played on another device) is told by the live map
 *   (`live.plans`) or found by the next own-yard load's stamp
 *   ({@link noteStamp}), and the book is asked for again;
 * - at the latest the server refuses a Repeat whose plan is not its own.
 *
 * Nothing polls, and nothing here lets a Repeat through: the server checks
 * every press itself.
 */

/** When the newest plan was recorded and the newest Repeat started, unix seconds (server `planBook.ts`). */
export type PlanStamp = readonly [recordedAt: number, startedAt: number];

const kindOf = (tribe: string, level: number): string => `${tribe.trim().toLowerCase()}:${level}`;

export interface PlanBookOptions {
  readonly userId: number | null;
  readonly fetcher?: () => Promise<RepeatPlansResponse>;
}

export class PlanBook {
  readonly userId: number | null;
  /** Raised by every change, for whoever keeps an answer worked out from it. */
  revision = 0;

  private readonly fetcher: () => Promise<RepeatPlansResponse>;
  private readonly plans = new Map<string, SavedPlan>();
  private startTimes: number[] = [];
  private stamp: PlanStamp = [0, 0];
  private state: "empty" | "ready" | "failed" = "empty";
  private loading: Promise<void> | null = null;
  /** Something moved on while an answer was on its way: that answer may be older. */
  private again = false;

  constructor(options: PlanBookOptions) {
    this.userId = options.userId;
    this.fetcher = options.fetcher ?? getRepeatPlans;
  }

  /** The book holds the player's plans. */
  get ready(): boolean {
    return this.state === "ready";
  }

  /** The book could not be had: ask the server camp by camp. */
  get failed(): boolean {
    return this.state === "failed" && !this.loading;
  }

  /** When the player's Repeat attacks started, unix seconds. */
  get starts(): readonly number[] {
    return this.startTimes;
  }

  /** The saved plan for a camp's tribe and level, or null. */
  planFor(tribe: string, level: number): SavedPlan | null {
    return this.plans.get(kindOf(tribe, level)) ?? null;
  }

  /** Asks for the book unless it is held or on its way. */
  load(): Promise<void> {
    return this.ready ? Promise.resolve() : (this.loading ?? this.ask());
  }

  /** Asks for it again, keeping what is held until the answer is in. */
  reload(): Promise<void> {
    if (!this.loading) return this.ask();
    this.again = true;
    return this.loading;
  }

  /** A plan just saved, from the answer to the attack that saved it. */
  take(plan: SavedPlan): void {
    this.plans.set(kindOf(plan.tribe, plan.level), plan);
    this.stamp = [Math.max(this.stamp[0], plan.recordedAt), this.stamp[1]];
    this.again = true;
    this.revision += 1;
  }

  /**
   * A Repeat attack of the player's started. `left`: what the server says is
   * left after it; when the count here does not come to that, another device
   * is repeating too and the book is asked for again.
   */
  noteStart(at: number, left: number): void {
    this.startTimes = [...this.startTimes, at];
    this.stamp = [this.stamp[0], Math.max(this.stamp[1], at)];
    this.again = true;
    this.revision += 1;
    if (this.ready && allowanceOf(this.startTimes, at).left !== left) void this.reload();
  }

  /** An own-yard load's word on how new the server's plans are: newer than these, and they are asked for. */
  noteStamp(stamp: PlanStamp | undefined): void {
    if (!stamp || !this.ready) return;
    if (stamp[0] > this.stamp[0] || stamp[1] > this.stamp[1]) void this.reload();
  }

  private ask(): Promise<void> {
    this.loading = this.askUntilSettled().finally(() => {
      this.loading = null;
      this.revision += 1;
    });
    return this.loading;
  }

  private async askUntilSettled(): Promise<void> {
    // Twice at most more: each round is only for something that happened during the one before.
    for (let round = 0; round < 3; round += 1) {
      this.again = false;
      let answer: RepeatPlansResponse;
      try {
        answer = await this.fetcher();
      } catch {
        // A book already held is still the best there is.
        if (!this.ready) this.state = "failed";
        return;
      }
      if (this.again && round < 2) continue;
      this.plans.clear();
      for (const plan of answer.plans) this.plans.set(kindOf(plan.tribe, plan.level), plan);
      this.startTimes = [...answer.starts];
      this.stamp = answer.stamp;
      this.state = "ready";
      return;
    }
  }
}

let book: PlanBook | null = null;

/** This account's plan book, kept for the page's life; an empty one for another account. */
export const planBook = (userId: number | null = getSession()?.userId ?? null): PlanBook => {
  if (!book || userId === null || book.userId !== userId) book = new PlanBook({ userId });
  return book;
};
