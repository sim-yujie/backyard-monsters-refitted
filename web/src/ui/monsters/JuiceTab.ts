import { juiceActions, type JuiceActions } from "@/api/yardJuice";
import { YardChangeReason, type YardChange } from "@/game/yard/YardStore";
import "@/ui/styles/housing.css";
import { HousingJuice } from "./HousingJuice";
import { housingSection, statusLine } from "./housingParts";
import type { MonstersFocus, MonstersTab, MonstersTabContext } from "./monstersTab";

/**
 * The Monster Juicer's Juice tab (owner, 15 Dec 2026: the Juicer has its own
 * window, as in Flash, and left the Housing tab): pick how many of each
 * housed monster to juice and juice them, confirmed first
 * (`HousingJuice.ts`, §7.3). In the Inferno its Juicer pays Magma.
 */
export class JuiceTab implements MonstersTab {
  readonly element: HTMLElement;

  private readonly juice: HousingJuice;

  constructor(context: MonstersTabContext, actions: JuiceActions = juiceActions(context.binding.store)) {
    this.element = document.createElement("div");
    this.element.className = "housing housing--juice";
    const status = statusLine();
    const scroll = document.createElement("div");
    scroll.className = "housing__scroll";
    const section = housingSection("housing-juicer", "Monster Juicer");
    this.juice = new HousingJuice({
      store: context.binding.store,
      onStatus: (next) => status.set(next),
      actions,
    });
    section.append(this.juice.element);
    scroll.append(section);
    this.element.append(status.element, scroll);
  }

  show(_focus: MonstersFocus): void {
    this.juice.render();
    this.juice.syncPending();
  }

  update(change: YardChange): void {
    if (change.reason !== YardChangeReason.PENDING) this.juice.render();
    this.juice.syncPending();
  }

  tick(): void {
    this.juice.syncPending();
  }

  destroy(): void {
    this.juice.destroy();
    this.element.remove();
  }
}
