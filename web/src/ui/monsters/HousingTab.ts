import { expansionEndsAt, housingExpansionOf } from "@/game/monsters/housing";
import { monsterRealmOf, monsterWords } from "@/game/monsters/realm";
import { actionKey, YardChangeReason, type YardChange } from "@/game/yard/YardStore";
import { formatAmount, formatCountdown } from "@/ui/format";
import { iconAmount } from "@/ui/gameIcon";
import { resourceAmount } from "@/ui/resourceIcon";
import "@/ui/styles/housing.css";
import { ShinyButton } from "@/ui/yard/ShinyButton";
import { HousingView } from "./HousingView";
import { fillSection, housingSection, statusLine } from "./housingParts";
import { MonstersTabId, type MonstersFocus, type MonstersTab, type MonstersTabContext } from "./monstersTab";
import { refusalText } from "@/ui/dom";

/**
 * The Housing tab (`docs/design/yard-buildings.md` §4.5), a Housing's window's
 * job (owner, 15 Dec 2026).
 *
 * Top to bottom: what lives in Housing as the Housing panel drew it
 * (`HousingView`, #170): the space over one block per Housing and the army
 * as pictures with counts; then Housing
 * Expansion (`EXH`), a {@link ShinyButton} while none runs, its time left
 * while one does. The Monster Juicer and the Monster Bunkers have windows of
 * their own (`JuiceTab.ts`, `BunkerTab.ts`).
 *
 * Every figure comes from `game/monsters/housing.ts`, so the tab and the
 * Hatch tab's housing line always agree. The purchase goes through the
 * store's `buy("EXH")`. No Ascend (D19).
 *
 * On the Inferno yard it is the Compound (Flash's "Monster Compound"): the
 * Housing Bunkers and the Compound Expansion, `EXHI` (Inferno WP 2.4).
 */
export class HousingTab implements MonstersTab {
  readonly element: HTMLElement;

  private readonly context: MonstersTabContext;
  private readonly status = statusLine();
  private readonly view: HousingView;
  private readonly expansion: HTMLElement;

  /** The running expansion's end as last drawn, so its expiry redraws the tab. */
  private drawnExpansion: number | null = null;
  private expansionClock: HTMLElement | null = null;
  /** Long-lived, so an armed button survives the redraws. */
  private buyButton: ShinyButton | null = null;

  constructor(context: MonstersTabContext) {
    this.context = context;

    this.element = document.createElement("div");
    this.element.className = "housing";

    const scroll = document.createElement("div");
    scroll.className = "housing__scroll";
    this.view = new HousingView({
      binding: context.binding,
      onHatch: () => context.showTab(MonstersTabId.HATCH),
    });
    const words = monsterWords(monsterRealmOf(context.binding.store.kind));
    this.expansion = housingSection("housing-expansion", words.expansion);
    this.expansion.classList.add("kit-plate");
    scroll.append(this.view.element, this.expansion);

    this.element.append(this.status.element, scroll);
  }

  private get store() {
    return this.context.binding.store;
  }

  /** The expansion this yard sells: `EXH`, or `EXHI` in the Inferno. */
  private get offer() {
    return housingExpansionOf(this.store.save);
  }

  show(focus: MonstersFocus): void {
    this.view.setFocus(focus.buildingId ?? null);
    this.render();
  }

  update(change: YardChange): void {
    if (change.reason === YardChangeReason.PENDING) {
      this.syncPending();
      return;
    }
    this.render();
  }

  tick(): void {
    const now = this.store.now();
    const ends = expansionEndsAt(this.store.save, now);
    if (ends !== this.drawnExpansion) {
      // Running out changes every building's figure.
      this.render();
      return;
    }
    if (ends !== null && this.expansionClock) this.expansionClock.textContent = formatCountdown(ends - now);
    this.view.tick();
    this.syncPending();
  }

  destroy(): void {
    this.view.destroy();
    this.buyButton?.destroy();
    this.buyButton = null;
    this.element.remove();
  }

  /* ── Drawing ────────────────────────────────────────────────────────── */

  private render(): void {
    const save = this.store.save;
    const now = this.store.now();
    this.view.render();
    this.renderExpansion(expansionEndsAt(save, now), now);
    this.syncPending();
  }

  /**
   * The expansion as a plate (window layout, rule 9: icons and numbers): its
   * name, "+25%" and "24h", and Expand with its Shiny price; while one runs,
   * "+25%" and the time left, no button.
   */
  private renderExpansion(ends: number | null, now: number): void {
    this.drawnExpansion = ends;
    this.expansionClock = null;
    const row = document.createElement("div");
    row.className = "housing-expansion__row";
    const more = iconAmount("housing", "+25%", { size: 24, label: "Every building houses 25% more", className: "housing-expansion__chip" });
    this.expansion.classList.toggle("housing-expansion--on", ends !== null);

    if (ends !== null) {
      this.buyButton?.destroy();
      this.buyButton = null;
      const clock = iconAmount("time", formatCountdown(ends - now), { size: 24, label: "Time left", className: "housing-expansion__chip housing-expansion__clock" });
      this.expansionClock = clock.querySelector<HTMLElement>(".icon-amount__value") ?? clock;
      row.append(more, clock);
      fillSection(this.expansion, [row]);
      return;
    }

    const time = iconAmount("time", "24h", { size: 24, label: "For 24 hours", className: "housing-expansion__chip" });
    if (!this.buyButton) {
      this.buyButton = new ShinyButton({
        label: "Expand",
        spell: formatAmount,
        onSpend: () => void this.runBuy(),
        className: "housing-expansion__buy",
      });
    }
    this.buyButton.setPrice(this.offer.price);
    this.buyButton.setBlocked(this.store.credits < this.offer.price ? "Not enough Shiny." : null);
    row.append(more, time, this.buyButton.element);
    fillSection(this.expansion, [row]);
  }

  private syncPending(): void {
    this.buyButton?.setBusy(this.store.isRunning(actionKey("buy", this.offer.item)));
  }

  /* ── Actions ────────────────────────────────────────────────────────── */

  private async runBuy(): Promise<void> {
    const result = await this.store.buy(this.offer.item);
    if (result.ok) {
      this.status.set({
        tone: "good",
        content: [
          `${monsterWords(monsterRealmOf(this.store.kind)).expansion} on for 24 hours: `,
          resourceAmount("shiny", result.report.credits),
          " spent.",
        ],
      });
    } else {
      this.status.set({ tone: "bad", content: [refusalText(result.refusal)] });
    }
    this.render();
  }
}
