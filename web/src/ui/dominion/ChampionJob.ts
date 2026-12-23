import type { ArmyView, PracticeView } from "@/api/dominionTypes";
import { ApiError } from "@/api/http";
import { ABILITIES_PER_CHAMPION, CRYSTAL_CHAMPION_TYPES } from "@/game/events/crystals";
import { championPortrait, showPortrait } from "@/game/portraits";
import { MAX_FOOD_BONUS, championEntry, type ChampionEntry } from "@/game/yard/championCatalogue";
import { CHAMPION_CHAMBER_TYPE, CHAMPION_CAGE_TYPE, ChampionStatus, statsAt } from "@/game/yard/championModel";
import { el } from "@/ui/dom";
import { CrystalAbilities, crystalIcon } from "@/ui/monsters/CrystalAbilities";
import { MonstersTabId, type MonstersTab } from "@/ui/monsters/monstersTab";
import { Popup } from "@/ui/Popup";
import type { AboutView } from "@/ui/yard/aboutSwitch";
import { aboutBlock, cagePicture, frost, healthLabel, statsBlock } from "@/ui/yard/ChampionPanel";
import { chamberActionButton, chamberArrow, chamberFrame, chamberKeyStats } from "@/ui/yard/ChamberPanel";
import { HealthBar } from "@/ui/yard/healthBar";
import "@/ui/styles/housing.css";
import type { EventJobContext } from "./EventJob";

interface EventChampion {
  readonly entry: ChampionEntry;
  readonly level: number;
  readonly hp: number;
  readonly maxHp: number;
  readonly active: boolean;
}

const readChampion = ({ t, l, hp, maxHp, active }: ArmyView["champions"][number]): EventChampion[] => {
  const entry = championEntry(t);
  return entry ? [{ entry, level: l, hp, maxHp, active }] : [];
};

const hpBar = (champion: EventChampion): HTMLElement => {
  const bar = new HealthBar({
    now: Math.floor(champion.hp),
    max: champion.maxHp,
    tone: champion.hp >= champion.maxHp ? "whole" : champion.active ? "repairing" : "damaged",
  }, healthLabel({ name: champion.entry.name }));
  bar.element.classList.add("champion__health-bar");
  return bar.element;
};

const eventStats = (champion: EventChampion) => ({
  ...champion,
  stats: statsAt(champion.entry, champion.level, MAX_FOOD_BONUS),
  foodBonus: MAX_FOOD_BONUS,
  nextBonus: null,
  nextStats: null,
});

const rulesLine = (state: PracticeView): string => {
  if (state.now >= state.endsAt) return "This season has ended.";
  if (state.preparing) return "Switch freely until Day 1.";
  return state.switchesLeft > 0 ? "One champion switch available today." : "Your next switch is available tomorrow.";
};

const eventAbilityRewards = {
  championAbilities: { value: Object.fromEntries(CRYSTAL_CHAMPION_TYPES.map(t => [t, ABILITIES_PER_CHAMPION])) },
};

type View = "cage" | "chamber" | "abilities";

class ChampionJob implements MonstersTab {
  readonly element = el("div", "champion-tab");
  private readonly bar = el("div", "champion-tab__bar");
  private readonly scroll = el("div", "champion-tab__scroll");
  private readonly status = el("p", "champion__status champion__status--bad");
  private readonly views = el("div", "champion-tab__views");
  private readonly abilities: CrystalAbilities;
  private readonly story = new Map<number, AboutView>();
  private readonly rules = el("p", "chamber__head");
  private readonly row = el("ul", "chamber__cards chamber__row");
  private readonly rail = el("div", "chamber__rail");
  private readonly previous = chamberArrow("prev", "Earlier champions", () => this.moveRow(-1));
  private readonly next = chamberArrow("next", "More champions", () => this.moveRow(1));
  private readonly resize: ResizeObserver | undefined;
  private detail: { readonly popup: Popup; readonly type: number } | null = null;
  private view: View;
  private busy = false;
  private destroyed = false;

  constructor(private readonly ctx: EventJobContext) {
    this.view = ctx.building.type === CHAMPION_CHAMBER_TYPE ? "chamber" : "cage";
    this.views.setAttribute("role", "group");
    this.views.setAttribute("aria-label", "Champion view");
    this.status.setAttribute("role", "status");
    this.status.hidden = true;
    this.rules.setAttribute("aria-live", "polite");
    this.bar.append(this.views, this.rules, this.status);
    this.element.append(this.bar, this.scroll);
    this.abilities = new CrystalAbilities({
      readOnly: true,
      read: () => ({
        rewards: eventAbilityRewards,
        champion: this.ctx.state().army.champions.map(({ t, l, active }) => ({
          t, l, status: active ? ChampionStatus.ACTIVE : ChampionStatus.FROZEN,
        })),
      }),
    });
    this.row.setAttribute("aria-label", "Champions");
    this.row.addEventListener("scroll", () => this.syncArrows(), { passive: true });
    this.rail.append(this.previous, this.row, this.next);
    if (typeof ResizeObserver === "function") {
      this.resize = new ResizeObserver(() => this.syncArrows());
      this.resize.observe(this.rail);
    }
  }

  show(): void { this.draw(); }
  update(): void { this.draw(); }
  // Event refreshes supply health and the switch allowance from the server.
  tick(): void {}

  hide(): void { this.detail?.popup.close(); }

  destroy(): void {
    this.destroyed = true;
    this.hide();
    this.resize?.disconnect();
    this.element.remove();
  }

  private moveRow(direction: number): void {
    const width = this.row.firstElementChild?.getBoundingClientRect().width ?? 0;
    const gap = parseFloat(getComputedStyle(this.row).columnGap) || 0;
    this.row.scrollBy?.({ left: direction * (width + gap), behavior: "smooth" });
  }

  private syncArrows(): void {
    const overflow = this.row.scrollWidth > this.row.clientWidth + 2;
    this.rail.classList.toggle("chamber__rail--overflow", overflow);
    this.previous.hidden = this.next.hidden = !overflow;
    this.previous.disabled = this.row.scrollLeft <= 1;
    this.next.disabled = this.row.scrollLeft >= this.row.scrollWidth - this.row.clientWidth - 1;
  }

  private get champions(): EventChampion[] {
    return this.ctx.state().army.champions.flatMap(readChampion);
  }

  private switchView(view: View): void {
    this.view = view;
    this.draw();
    this.scroll.scrollTop = 0;
    this.views.querySelector<HTMLElement>('[aria-pressed="true"]')?.focus();
  }

  private draw(): void {
    if (this.destroyed) return;
    const focus = document.activeElement instanceof HTMLButtonElement ? document.activeElement : null;
    const restore = focus && this.element.contains(focus) ? focus.getAttribute("aria-label") : null;
    const champions = this.champions;
    this.views.hidden = this.ctx.building.type === CHAMPION_CHAMBER_TYPE;
    if (!this.views.hidden && this.views.children.length === 0) {
      const choices: ReadonlyArray<readonly [View, string]> = this.hasChamber
        ? [["cage", "Cage"], ["abilities", "Abilities"]]
        : [["cage", "Cage"], ["chamber", "Champions"], ["abilities", "Abilities"]];
      for (const [view, label] of choices) {
        const button = el("button", `champion-tab__view champion-tab__view--${view}`, label);
        button.type = "button";
        button.dataset["view"] = view;
        if (view === "abilities") button.append(crystalIcon("champion-tab__view-crystal"));
        button.addEventListener("click", () => this.switchView(view));
        this.views.append(button);
      }
    }
    for (const button of this.views.querySelectorAll("button")) {
      button.setAttribute("aria-pressed", String(button.dataset["view"] === this.view));
    }
    this.rules.hidden = this.view !== "chamber";
    this.scroll.classList.toggle("champion-tab__cage-view", this.view === "cage");
    this.scroll.classList.toggle("champion-tab__chamber-view", this.view === "chamber");
    this.scroll.classList.toggle("champion-tab__abilities", this.view === "abilities");
    if (this.view === "abilities") {
      this.abilities.render();
      this.scroll.replaceChildren(this.abilities.element);
    } else if (this.view === "cage") {
      this.scroll.replaceChildren(this.cage(champions));
    } else {
      this.drawChamber(champions);
      this.drawDetail(champions);
    }
    if (restore && !focus?.isConnected) {
      [...this.element.querySelectorAll("button")].find(button =>
        button.getAttribute("aria-label") === restore && !button.disabled)?.focus({ preventScroll: true });
    }
  }

  private get hasChamber(): boolean {
    return this.ctx.yard().buildings.some(building => building.type === CHAMPION_CHAMBER_TYPE);
  }

  private cage(champions: readonly EventChampion[]): HTMLElement {
    const part = el("section", "housing-section champion-tab__section champion-tab__cage");
    const body = el("div", "champion champion__body");
    part.append(el("h3", "housing-section__title", "Champion Cage"), body);
    for (const champion of champions.filter(champion => champion.active)) {
      const isKrallen = champion.entry.kind === "special";
      const card = el("div", `champion__header champion__header--hero${isKrallen ? " champion__part--special" : ""}`);
      const who = el("div", "champion__who");
      who.append(
        el("h4", "champion__name", champion.entry.name),
        el("p", "champion__level", `Level ${champion.level} of ${champion.entry.levels}`),
      );
      if (isKrallen || champion.hp < champion.maxHp) {
        const note = isKrallen && champion.hp < champion.maxHp ? "Always active · Healing" : isKrallen ? "Always active" : "Healing";
        who.append(el("p", "champion__note", note));
      }
      who.append(hpBar(champion));
      const renderAbout = (): HTMLElement => aboutBlock(eventStats(champion), this.story.get(champion.entry.t) ?? "stats", pick => {
        this.story.set(champion.entry.t, pick);
        const fresh = renderAbout();
        about.replaceWith(fresh);
        about = fresh;
        fresh.querySelector<HTMLElement>('[aria-selected="true"]')?.focus({ preventScroll: true });
      });
      let about = renderAbout();
      card.append(cagePicture(champion.entry, champion.level), who, about);
      body.append(card);
    }

    const strip = el("div", "champion__chamber-strip");
    const faces = el("div", "champion__chamber-faces");
    for (const champion of champions.filter(champion => !champion.active)) {
      const face = el("img", "champion__chamber-face");
      face.alt = champion.entry.name;
      showPortrait(face, championPortrait(champion.entry.id, champion.level, "icon"));
      faces.append(face);
    }
    const button = el("button", "btn btn--primary champion__chamber-open", "Choose champion");
    button.type = "button";
    button.addEventListener("click", () => {
      if (this.hasChamber) this.ctx.open(MonstersTabId.FREEZE);
      else this.switchView("chamber");
    });
    strip.append(frost(), faces, button);
    body.append(strip, el("p", "champion__note", rulesLine(this.ctx.state())));
    return part;
  }

  private drawChamber(champions: readonly EventChampion[]): void {
    const top = this.scroll.scrollTop;
    const left = this.row.scrollLeft;
    const part = el("section", "housing-section champion-tab__section champion-tab__chamber");
    const body = el("div", "champion chamber");
    this.rules.textContent = rulesLine(this.ctx.state());
    part.append(el("h3", "housing-section__title", "Champion Chamber"), body);
    const ordered = [...champions].sort((a, b) => Number(b.active) - Number(a.active));
    this.row.replaceChildren(...ordered.map(champion => this.chamberCard(champion)));
    this.row.dataset["count"] = String(ordered.length);
    body.append(this.rail);
    this.scroll.replaceChildren(part);
    this.scroll.scrollTop = top;
    this.row.scrollLeft = left;
    this.syncArrows();
  }

  private frame(champion: EventChampion, extra = ""): HTMLElement {
    const frame = chamberFrame(champion.entry, champion.level, champion.active ? "caged" : "frozen", extra);
    if (champion.entry.kind === "special") frame.querySelector(".chamber-card__second")?.remove();
    if (champion.active) frame.querySelector(".chamber-card__where")!.textContent = "Active";
    return frame;
  }

  private chamberCard(champion: EventChampion): HTMLElement {
    const item = el("li", `chamber-card chamber-card--${champion.active ? "caged" : "frozen"}`);
    item.dataset["champion"] = champion.entry.id;
    if (champion.entry.kind === "special") item.classList.add("chamber-card--special");
    const button = el("button", "chamber-card__open");
    button.type = "button";
    button.setAttribute("aria-label", `${champion.entry.name}, level ${champion.level}, ${champion.active ? "active" : "in chamber"}. Details`);
    button.append(this.frame(champion), el("strong", "chamber-card__name", champion.entry.name), chamberKeyStats(champion.entry.id, eventStats(champion).stats));
    button.addEventListener("click", () => this.showDetail(champion));
    item.append(button);
    if (!champion.active && champion.entry.kind !== "special") item.append(this.selectButton(champion));
    return item;
  }

  private blockReason(champion: EventChampion): string | null {
    const { now, endsAt, preparing, switchesLeft } = this.ctx.state();
    if (this.busy || this.ctx.pending()) return "Saving champion choice.";
    if (champion.active || champion.entry.kind === "special") return `${champion.entry.name} is already active.`;
    if (now >= endsAt || (!preparing && switchesLeft < 1)) return rulesLine(this.ctx.state());
    return null;
  }

  private selectButton(champion: EventChampion): HTMLButtonElement {
    const blocked = this.blockReason(champion);
    const button = chamberActionButton("thaw", CHAMPION_CAGE_TYPE, this.ctx.yard().kind, "Select",
      null, blocked ?? `Switch to ${champion.entry.name}`, blocked !== null, () => void this.select(champion));
    button.disabled = blocked !== null;
    button.setAttribute("aria-label", `Select ${champion.entry.name}`);
    return button;
  }

  private showDetail(champion: EventChampion): void {
    this.detail?.popup.close();
    const popup = new Popup({
      title: champion.entry.name,
      className: "chamber-detail kit win-chamber",
      onClose: () => this.detail = null,
    });
    this.detail = { popup, type: champion.entry.t };
    this.drawDetail(this.champions);
    popup.mount(this.element.closest(".building-window")?.parentElement ?? document.body);
  }

  private drawDetail(champions: readonly EventChampion[]): void {
    const detail = this.detail;
    if (!detail) return;
    const champion = champions.find(champion => champion.entry.t === detail.type);
    if (!champion) {
      detail.popup.close();
      return;
    }
    const words = el("div", "chamber-detail__words");
    words.append(el("p", "chamber-detail__level", `Level ${champion.level} of ${champion.entry.levels}`),
      hpBar(champion), statsBlock(eventStats(champion)));
    const box = el("div", "chamber-detail__box");
    box.append(this.frame(champion, "chamber-detail__frame"), words);
    if (!champion.active && champion.entry.kind !== "special") {
      const acts = el("div", "champion__acts chamber-detail__acts");
      acts.append(this.selectButton(champion));
      detail.popup.setContent(box, acts);
    } else detail.popup.setContent(box);
  }

  private async select(champion: EventChampion): Promise<void> {
    const latest = this.champions.find(({ entry }) => entry.t === champion.entry.t);
    if (!latest || this.blockReason(latest)) return;
    this.busy = true;
    this.status.hidden = true;
    this.draw();
    try {
      await this.ctx.command({ kind: "champion", type: champion.entry.t });
    } catch (error) {
      this.status.textContent = error instanceof ApiError ? error.message : "Could not switch champions. Try again.";
      this.status.hidden = false;
    } finally {
      this.busy = false;
      this.draw();
    }
  }
}

export const championJob = (ctx: EventJobContext): MonstersTab => new ChampionJob(ctx);
