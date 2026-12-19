import { tutTarget, TutTarget } from "@/game/guide/targets";
import { RepairKey } from "@/api/yardRepair";
import type { RepairOffer } from "@/game/yard/repair";
import { formatCountdown } from "@/ui/format";
import { gameIcon } from "@/ui/gameIcon";
import { HealthBar } from "./healthBar";
import type { ShinyButton } from "./ShinyButton";
import { describeSeconds } from "./upgradeText";

/**
 * The building panel's repair block (`docs/design/yard-buildings.md` §5.5): a
 * damaged building's health, its **Repair** button, and **Repair all now**
 * for Shiny.
 *
 * It is the card's ONE health block while the building is hurt (owner, desk
 * win-layout1, 17 Dec 2026): the state word ("Damaged", "Repairing") and the
 * timer on top, the health bar with its numbers under them, the buttons
 * under the bar. Nothing else on the card repeats the health or the repair.
 *
 * Repair is free and holds no worker, so it is a plain button; the original
 * put it where Upgrade would be (`client/scripts/BUILDINGINFO.as:98-107`).
 * The upgrade plate below greys Upgrade while the building is damaged; a tap
 * on it says why. While the repair runs the bar fills and the timer counts.
 * Repair all now (`FIX`) heals every damaged building in the yard at once, so
 * its label says how many; with every repair at five minutes or less it costs
 * nothing and becomes a plain button, as Finish free does.
 *
 * In a running repair's last five minutes **Finish free** heals this building
 * at once, as it finishes a build or upgrade (#279; the original's Speed up on
 * a repairing building was free then, `client/scripts/STORE.as:162-171`). With
 * this the only damaged building, Repair now would do the same, so it steps
 * aside.
 *
 * The panel owns the block's life: it builds one per redraw and calls
 * {@link RepairBlock.update} once a second.
 */

export interface RepairBlockHooks {
  /** The panel's long-lived Shiny button for this key, so an armed one survives redraws. */
  shinyButton(key: string, label: string, onSpend: () => void): ShinyButton;
  /** Registers a button to disable while its request key runs. */
  pending(key: string, button: HTMLButtonElement | ShinyButton): void;
  repair(): void;
  repairNow(): void;
  /** Finish free: this building's repair, with five minutes or less left. */
  finish(): void;
}

/** "Repair all now" names how many it heals when that is more than this building. */
export const repairNowLabel = (count: number): string =>
  count > 1 ? `Repair all ${count} now` : "Repair now";

export class RepairBlock {
  readonly element: HTMLElement;

  private readonly time: HTMLElement;
  private readonly timeWords: HTMLElement;
  private readonly bar: HealthBar;
  private readonly now: ShinyButton | null;
  private readonly free: boolean;
  private readonly repairing: boolean;
  private readonly finishFree: boolean;

  /**
   * @param id - The building.
   * @param offer - Its repair offer at the moment of drawing.
   * @param used - The panel's set of Shiny keys still in use, which this adds to.
   * @param fortified - The building's fortification step, for the bar's "F4" mark.
   */
  constructor(
    id: number,
    offer: RepairOffer,
    hooks: RepairBlockHooks,
    used: Set<string>,
    fortified = 0,
    fortifyMax = 0,
    healthLabel = "Health",
  ) {
    const { damage } = offer;
    this.repairing = damage.repairing;
    this.free = offer.nowPrice === 0;
    this.finishFree = offer.finishFree;

    const block = document.createElement("section");
    block.className = "building-panel__block building-repair";
    block.setAttribute("aria-label", damage.repairing ? "Repairing" : "Damaged");
    this.element = block;

    const head = document.createElement("div");
    head.className = "building-panel__head building-repair__head";
    const title = document.createElement("h3");
    title.className = "building-panel__heading building-repair__state";
    title.textContent = damage.repairing ? "Repairing" : "Damaged";
    this.time = document.createElement("span");
    this.time.className = "building-panel__time building-repair__time";
    this.timeWords = document.createElement("span");
    this.time.append(gameIcon("time", { size: 24, decorative: true }), this.timeWords);
    head.append(title, this.time);

    this.bar = new HealthBar(
      { now: damage.now, max: damage.max, tone: damage.repairing ? "repairing" : "damaged" },
      healthLabel,
      fortified,
      fortifyMax,
    );
    this.bar.element.classList.add("building-repair__bar");
    block.append(head, this.bar.element);

    const row = document.createElement("div");
    row.className = "map-row map-row--wrap building-panel__buttons";
    if (!damage.repairing) {
      const repair = button("Repair", hooks.repair, "btn--primary");
      tutTarget(repair, TutTarget.REPAIR);
      repair.title = "Free, and needs no worker. The building heals over time.";
      hooks.pending(RepairKey.one(id), repair);
      row.append(repair);
    }
    if (offer.finishFree) {
      const finish = button("Finish free", hooks.finish, "btn--primary");
      finish.title = "Five minutes or less left: finishing this repair costs nothing.";
      hooks.pending(RepairKey.finish(id), finish);
      row.append(finish);
    }
    const label = repairNowLabel(offer.nowCount);
    if (offer.finishFree && offer.nowCount === 1) {
      // Repair now would heal just this building, which Finish free does for nothing.
      this.now = null;
    } else if (this.free) {
      this.now = null;
      const finish = button(label, hooks.repairNow);
      finish.title = "Every repair has five minutes or less left: finishing costs nothing.";
      hooks.pending(RepairKey.NOW, finish);
      row.append(finish);
    } else {
      const key = `${id}:repairNow`;
      used.add(key);
      this.now = hooks.shinyButton(key, label, hooks.repairNow);
      hooks.pending(RepairKey.NOW, this.now);
      row.append(this.now.element);
    }
    block.append(row);

    this.update(offer);
  }

  /**
   * Redraws the clock, the bar and the price from an offer read at the
   * current moment. Returns false when the block must be rebuilt instead: the
   * repair started or ended, Repair now crossed between free and paid, or
   * Finish free came on offer.
   */
  update(offer: RepairOffer): boolean {
    const { damage } = offer;
    if (
      damage.repairing !== this.repairing ||
      (offer.nowPrice === 0) !== this.free ||
      offer.finishFree !== this.finishFree
    ) {
      return false;
    }

    if (damage.repairing) {
      this.timeWords.textContent = formatCountdown(damage.secondsLeft);
      this.time.title = "Until this building is back to full health.";
    } else {
      this.timeWords.textContent = describeSeconds(damage.secondsLeft);
      this.time.title = "How long a repair takes. It is free and needs no worker.";
    }

    this.bar.update({ now: damage.now, max: damage.max, tone: damage.repairing ? "repairing" : "damaged" });

    if (this.now) {
      this.now.setPrice(offer.nowPrice);
      this.now.setBlocked(offer.nowBlocked === "credits" ? "Not enough Shiny." : null);
    }
    return true;
  }
}

const button = (label: string, onClick: () => void, variant?: string): HTMLButtonElement => {
  const element = document.createElement("button");
  element.type = "button";
  element.className = variant ? `btn ${variant}` : "btn";
  element.textContent = label;
  element.addEventListener("click", onClick);
  return element;
};
