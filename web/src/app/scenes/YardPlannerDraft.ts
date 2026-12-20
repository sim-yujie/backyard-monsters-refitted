import {
  browserStorage,
  DraftKeeper,
  draftAsLayout,
  draftOf,
  draftTime,
  positionsKey,
  readDraft,
  sweepDrafts,
  type DraftSnapshot,
  type PlannerDraft,
} from "@/game/yard/planner/draft";
import { planLoad, type LoadResult } from "@/game/yard/planner/layout";
import { Plan } from "@/game/yard/planner/plan";
import type { PlannerSession } from "@/game/yard/planner/PlannerSession";
import type { Yard } from "@/game/yard/yardModel";
import type { Panel } from "@/ui/Panel";
import { draftPanel } from "@/ui/yard/PlannerDialogs";

/**
 * The planner's automatic draft, from the scene's side (owner, desk
 * plannersave1, 20 Dec 2026; the storage itself is `draft.ts`).
 *
 * Every change is kept on this device about two seconds after the player
 * stops, and again when the page is hidden or closed and when the planner
 * closes (a disconnect, a reload, another yard). Opening the planner on that
 * yard again asks "You have an unsaved plan from 14:32. Restore it?".
 *
 * What counts as unsaved is what `PlannerState.dirty` says, which is what
 * the planner's own "discard the changes you have not saved?" goes by: a
 * slot save makes the plan clean, so it drops the draft, and so does undoing
 * back to where the planner opened. A plan that puts every building where the
 * yard has it is not kept either, however it got there. An Apply drops it
 * and writes nothing more.
 *
 * Nothing here writes to the yard. A restore only changes the plan, as a
 * slot's Load does, and the player still has to press Apply.
 *
 * ## A yard that changed since the draft
 *
 * A restore is a load, with the slots' "Clear first" rule (`planLoad`, owner
 * 6 Dec 2026): every building the draft names that the yard still has goes
 * back to its spot and the drawer gets back what the draft kept there; one
 * the yard no longer has (sold, a trap that went off) is skipped; one built
 * since stays where it is, unless it stands on a spot the draft gives another
 * building, when it goes in the drawer; a spot taken or off the plot leaves
 * that building where it stood, or in the drawer when that is taken too. Two
 * buildings never share a spot, and the banner says what did not go back.
 */

/** The restored plan's name, as the banner quotes it. */
export const DRAFT_NAME = "Your unsaved plan";

export interface YardPlannerDraftOptions {
  /** `draftKey(userId, yardId)`. */
  readonly key: string;
  readonly session: Pick<PlannerSession, "state" | "plan" | "restore">;
  /** The yard as the server last told the planner it is (`YardPlanner.rebase` replaces it). */
  readonly yard: () => Yard;
  /** Where the question is shown: centred over the yard. */
  readonly dock: HTMLElement;
  /** After a restore: the planner reports what did not go back, as for a Load. */
  readonly onRestored: (result: LoadResult, draft: PlannerDraft) => void;
  readonly storage?: () => Storage | null;
  readonly now?: () => number;
  readonly delayMs?: number;
}

export class YardPlannerDraft {
  private readonly options: YardPlannerDraftOptions;
  private readonly keeper: DraftKeeper;
  private readonly storage: () => Storage | null;
  private readonly now: () => number;
  private prompt: Panel | null = null;
  /** The yard the baseline below was read from, and where it has every building. */
  private baseYard: Yard | null = null;
  private baseline = "";

  constructor(options: YardPlannerDraftOptions) {
    this.options = options;
    this.storage = options.storage ?? browserStorage;
    this.now = options.now ?? Date.now;
    this.keeper = new DraftKeeper({
      key: options.key,
      storage: this.storage,
      snapshot: () => this.snapshot(),
      ...(options.delayMs !== undefined ? { delayMs: options.delayMs } : {}),
    });
  }

  /**
   * Opens: drops drafts past seven days, then asks about this yard's, unless
   * restoring it would move nothing (the yard already looks like it).
   * Call before the planner's first refresh, which would otherwise clear it.
   */
  start(): void {
    const storage = this.storage();
    const now = this.now();
    sweepDrafts(storage, now);
    const draft = readDraft(storage, this.options.key, now);
    if (!draft) return;
    if (!this.wouldChange(draft)) {
      this.keeper.discard();
      return;
    }
    this.keeper.pause();
    this.prompt = draftPanel({
      when: draftTime(draft.at, now),
      onRestore: () => this.restore(draft),
      onDiscard: () => this.discard(),
    }).mount(this.options.dock);
  }

  /** True while "Restore it?" waits for an answer. */
  get asking(): boolean {
    return this.prompt !== null;
  }

  /** The plan changed, or its state did: keep it once the player is still. */
  changed(): void {
    // Clean (a slot save, an undo to the start) is cleared at once: nothing to wait for.
    if (!this.options.session.state().dirty) this.keeper.clear();
    else this.keeper.changed();
  }

  /** Keeps the plan now: the page is being hidden or closed. */
  flush(): void {
    this.keeper.flush();
  }

  /** An Apply went through, or the player left with "discard": the draft goes, and nothing more is kept. */
  drop(): void {
    this.closePrompt();
    this.keeper.discard();
    this.keeper.stop();
  }

  /** The planner closes: keeps the plan as it stands (a disconnect, another yard). */
  destroy(): void {
    this.keeper.flush();
    this.keeper.stop();
    this.closePrompt();
  }

  /** Restore: the draft goes back into the plan as one undo; it stays kept until saved or applied. */
  private restore(draft: PlannerDraft): void {
    const result = this.options.session.restore(draftAsLayout(draft, DRAFT_NAME), draft.slot, draft.slotName);
    this.closePrompt();
    // The restored plan is kept over the draft it came from (never removed first, so
    // storage that has filled up since still holds the old one).
    this.keeper.resume();
    this.keeper.flush();
    this.options.onRestored(result, draft);
  }

  /** Discard: the draft goes; whatever the player did meanwhile is kept from now on. */
  private discard(): void {
    this.closePrompt();
    this.keeper.discard();
    this.keeper.resume();
    this.keeper.flush();
  }

  private closePrompt(): void {
    this.prompt?.close();
    this.prompt = null;
  }

  /** Whether loading the draft would move, store or place anything. */
  private wouldChange(draft: PlannerDraft): boolean {
    const result = planLoad(this.options.session.plan, draftAsLayout(draft, DRAFT_NAME));
    return result.entries.length + result.lifts.length + result.places.length > 0;
  }

  private snapshot(): DraftSnapshot {
    const { session } = this.options;
    const state = session.state();
    // A layout preview is a look, not an edit: the draft keeps the plan under it.
    if (state.previewing) return "skip";
    if (!state.dirty) return "clear";
    const draft = draftOf(session.plan, state.slot, state.slotName, this.now());
    return positionsKey(draft) === this.yardPositions() ? "clear" : draft;
  }

  /** Where the yard has every building, read again only when the yard is replaced. */
  private yardPositions(): string {
    const yard = this.options.yard();
    if (yard !== this.baseYard) {
      this.baseYard = yard;
      this.baseline = positionsKey(draftOf(Plan.fromYard(yard), null, "", 0));
    }
    return this.baseline;
  }
}
