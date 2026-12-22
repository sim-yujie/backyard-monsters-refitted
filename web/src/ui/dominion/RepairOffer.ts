import type { PracticeView } from "@/api/dominionTypes";
import { FIRST_LOOK_MS, RETRY_MS } from "@/game/yard/plugins/damageWindow";
import { unrepairedCount } from "@/game/yard/repair";
import { openDamageWindow, type DamageWindow } from "@/ui/yard/DamageWindow";
import { eventYardLoad } from "./eventYardLoad";

export interface RepairOfferOptions {
  readonly state: () => PracticeView;
  /** Another window, the planner or a building in hand has the screen. */
  readonly busy: () => boolean;
  readonly container: HTMLElement;
  /** Start the repairs of the yard on the screen. */
  readonly start: () => void;
}

/** Buildings of the player's own yard that are damaged and not repairing, while repairs can be ordered. */
export const waitingRepairs = (view: PracticeView): number =>
  view.yard?.mine && !view.preparing && view.now < view.endsAt ? unrepairedCount(eventYardLoad(view, view.yard), view.now) : 0;

/**
 * The normal game's "Call the repairman!" window for an event yard. It opens on
 * a visit to a damaged yard, and again if an attack damages the yard meanwhile.
 * Defenders start their own repairs here, so its answer orders them.
 */
export class RepairOffer {
  private timer: number | undefined;
  private view: DamageWindow | null = null;
  /** The damage already offered on this visit. */
  private offered = 0;

  constructor(private readonly options: RepairOfferOptions) {}

  /** The yard has a new snapshot. */
  update(): void {
    const count = waitingRepairs(this.options.state());
    if (this.view) {
      if (count) this.view.setCount(count);
      else this.shut();
    }
    // Repairs started or finished: the next attack is offered afresh.
    if (count < this.offered) this.offered = count;
    if (count > this.offered && !this.view) this.timer ??= window.setTimeout(this.look, FIRST_LOOK_MS);
  }

  destroy(): void {
    window.clearTimeout(this.timer);
    this.shut();
  }

  private look = (): void => {
    this.timer = undefined;
    const count = waitingRepairs(this.options.state());
    if (count <= this.offered) return;
    if (this.options.busy()) {
      this.timer = window.setTimeout(this.look, RETRY_MS);
      return;
    }
    this.offered = count;
    this.view = openDamageWindow({
      container: this.options.container,
      count,
      onStart: () => {
        this.view = null;
        this.options.start();
      },
    });
  };

  private shut(): void {
    this.view?.close();
    this.view = null;
  }
}
