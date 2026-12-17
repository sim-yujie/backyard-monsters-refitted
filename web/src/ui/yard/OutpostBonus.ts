import type { AmountChange } from "@/ui/amountChange";
import { gameIcon, iconAmount, type GameIconName } from "@/ui/gameIcon";
import { resourceAmount, RESOURCE_KEYS, type ResourceKey } from "@/ui/resourceIcon";
import { LandFeature, landFeatureEffect, type LandFeatureId } from "@/game/combat/rules";
import { landFeatureIconUrl, LAND_FEATURE_NAMES } from "@/game/maproom/landArt";
import { heightBonus } from "@/game/maproom/heightBonus";
import { neighbourBonusView } from "@/game/maproom/neighbourBonus";
import type { Yard } from "@/game/yard/yardModel";
import { onCentreWindowOpen } from "@/ui/centreWindow";
import "@/ui/styles/outpost-bonus.css";

/**
 * The outpost view's bonus (owner, 9 Dec 2026: "some indicator of how much
 * bonus resource production etc"; 14 Dec, bug #99 round 2: an icon, not a
 * text header, "precious screen real estate for mobile"): a round flag
 * button in the row under the top bar on the left (`OutpostBonus` below)
 * that opens one row per thing the outpost's map cell gives it, as painted
 * icons and numbers, the map pop-up's own (`landFeatureRow.ts`,
 * `groundBonus.ts`, `neighbourBonusChip.ts`):
 *
 *   (?) (hourglass) (flag)
 *   [rocks]  Rocks       [heart] +10%  [damage] +10%  [pebbles] +25%
 *   [hill]   Height                    [tower] +38%   [income] −28%
 *   [shield] Neighbours                               +11%
 *
 * Only on the player's own outpost: the main yard and the Inferno have none
 * of these. A phone drops the rows' words (icons and numbers). A tap on a
 * row opens that row's explanation under the rows, each number with its
 * icon and its words (Codex stand-in's critique: the icons alone are hard to
 * decode); a tap elsewhere, a second tap or Escape shuts it.
 */

type PartKey = "land" | "height" | "neighbours";

/** What the chips show for a yard: null on anything but the player's own outpost. */
export interface OutpostBonusModel {
  readonly land: LandFeatureId;
  /** The cell's height, 0 when the load sent none. */
  readonly height: number;
  /** Friendly neighbours; null with the neighbour bonus off (the load sent no count). */
  readonly neighbours: number | null;
}

export const outpostBonusModel = (
  yard: Pick<Yard, "kind" | "foreign" | "landFeature" | "cellHeight" | "cellNeighbours">,
): OutpostBonusModel | null =>
  yard.kind === "outpost" && !yard.foreign
    ? { land: yard.landFeature, height: yard.cellHeight, neighbours: yard.cellNeighbours }
    : null;

/** One number a chip shows, with what its explanation calls it. */
export interface BonusStat {
  readonly icon: GameIconName | { readonly resource: ResourceKey };
  /** The explanation's words: "Building health", "Pebbles income". */
  readonly words: string;
  /** Whole percent, signed. */
  readonly pct: number;
}

/** One chip: its word, its numbers and its explanation. */
export interface OutpostBonusPart {
  readonly key: PartKey;
  /** The word beside the picture: "Rocks", "Height", "Neighbours". */
  readonly label: string;
  /** The explanation's title. */
  readonly title: string;
  /** The numbers, in the chip's order. */
  readonly stats: readonly BonusStat[];
  /**
   * Numbers the explanation lists that the chip shows as one: the
   * neighbours' single "+11%" is both building health and tower damage.
   */
  readonly explained: readonly BonusStat[];
  /** The explanation's line under its numbers; empty for none. */
  readonly note: string;
}

const RESOURCE_WORDS = ["Twigs", "Pebbles", "Putty", "Goo"] as const;

const landStats = (land: LandFeatureId): BonusStat[] => {
  const effect = landFeatureEffect(land);
  const stats: BonusStat[] = [];
  if (effect.hp !== 0) stats.push({ icon: "health", words: "Building health", pct: effect.hp });
  if (effect.damage !== 0) stats.push({ icon: "damage", words: "Tower damage", pct: effect.damage });
  if (effect.range !== 0) stats.push({ icon: "range", words: "Tower range", pct: effect.range });
  effect.income.forEach((pct, index) => {
    if (pct !== 0) stats.push({ icon: { resource: RESOURCE_KEYS[index]! }, words: `${RESOURCE_WORDS[index]} income`, pct });
  });
  return stats;
};

const metresOf = (height: number): string => {
  const { metres } = heightBonus(height);
  return `${metres < 0 ? "−" : "+"}${Math.abs(metres)} m`;
};

/** The chips a model shows, in order: land, height, neighbours. */
export const outpostBonusParts = (model: OutpostBonusModel): OutpostBonusPart[] => {
  const land = landStats(model.land);
  const parts: OutpostBonusPart[] = [
    {
      key: "land",
      label: LAND_FEATURE_NAMES[model.land],
      title: LAND_FEATURE_NAMES[model.land],
      stats: land,
      explained: land,
      note: model.land === LandFeature.OPEN ? "Open ground gives no land bonus." : "",
    },
  ];
  if (model.height > 0) {
    const bonus = heightBonus(model.height);
    const stats: BonusStat[] = [
      { icon: "range", words: "Tower range", pct: bonus.towerPct },
      { icon: "income", words: "Resource income", pct: bonus.incomePct },
    ];
    parts.push({
      key: "height",
      label: "Height",
      title: `Height ${metresOf(model.height)}`,
      stats,
      explained: stats,
      note: "Higher ground: towers reach farther, income is lower.",
    });
  }
  if (model.neighbours !== null) {
    const view = neighbourBonusView(model.neighbours > 0 ? model.neighbours : undefined);
    const pct = view?.percent ?? 0;
    const count = view?.count ?? 0;
    parts.push({
      key: "neighbours",
      label: "Neighbours",
      title: "Neighbours",
      stats: [{ icon: "neighbours", words: "Building health and tower damage", pct }],
      explained: [
        { icon: "health", words: "Building health", pct },
        { icon: "damage", words: "Tower damage", pct },
      ],
      note:
        count === 0
          ? "None of your own yards is next to this one. Each one that is adds to both."
          : `${count} of your own ${count === 1 ? "yard is" : "yards are"} next to this one.`,
    });
  }
  return parts;
};

const changeOf = (percent: number): AmountChange | undefined =>
  percent > 0 ? "gain" : percent < 0 ? "loss" : undefined;

/** A number with its icon: green for a gain, red for a loss, plain for none. */
const statAmount = (stat: BonusStat, withIcon = true): HTMLElement => {
  const change = changeOf(stat.pct);
  const options = { tooltip: false, className: "outpost-bonus__stat", ...(change ? { change } : {}) };
  if (!withIcon) {
    // The neighbours' shield is the chip's own picture: the number stands alone.
    const amount = document.createElement("span");
    amount.className = `icon-amount outpost-bonus__stat${change ? ` icon-amount--${change}` : ""}`;
    const value = document.createElement("span");
    value.className = "icon-amount__value";
    value.textContent = `${stat.pct > 0 ? "+" : stat.pct < 0 ? "−" : ""}${Math.abs(stat.pct)}%`;
    amount.append(value);
    return amount;
  }
  return typeof stat.icon === "string"
    ? iconAmount(stat.icon, `${Math.abs(stat.pct)}%`, { size: 24, decorative: true, ...options })
    : resourceAmount(stat.icon.resource, `${Math.abs(stat.pct)}%`, options);
};

/** A chip's own picture: the land's painted icon, the hill, the neighbours' shield; none for open ground. */
const pictureOf = (key: PartKey, model: OutpostBonusModel): HTMLElement | null => {
  if (key === "height") return gameIcon("height", { size: 24, decorative: true, className: "outpost-bonus__picture" });
  if (key === "neighbours") return gameIcon("neighbours", { size: 24, decorative: true, className: "outpost-bonus__picture" });
  if (model.land === LandFeature.OPEN) return null;
  const picture = document.createElement("img");
  picture.className = "outpost-bonus__picture outpost-bonus__land";
  picture.src = landFeatureIconUrl(model.land);
  picture.alt = "";
  picture.width = 28;
  picture.height = 28;
  picture.decoding = "async";
  picture.addEventListener("error", () => picture.remove());
  return picture;
};

const make = (tag: string, className: string, text?: string): HTMLElement => {
  const element = document.createElement(tag);
  element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
};

/** The sentence a chip says to a screen reader and on hover. */
export const partSentence = (part: OutpostBonusPart): string => {
  const numbers = part.explained.map(
    (stat) => `${stat.words} ${stat.pct > 0 ? "+" : stat.pct < 0 ? "−" : ""}${Math.abs(stat.pct)}%`,
  );
  return `${[part.title, ...numbers].join(", ")}.${part.note ? ` ${part.note}` : ""}`;
};

/** The small "i" at a row's end: a tap explains it. */
const infoMark = (): SVGSVGElement => {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("class", "outpost-bonus__info");
  svg.setAttribute("viewBox", "0 0 16 16");
  svg.setAttribute("aria-hidden", "true");
  const ring = document.createElementNS("http://www.w3.org/2000/svg", "circle");
  ring.setAttribute("cx", "8");
  ring.setAttribute("cy", "8");
  ring.setAttribute("r", "6.6");
  ring.setAttribute("fill", "none");
  ring.setAttribute("stroke", "currentColor");
  ring.setAttribute("stroke-width", "1.6");
  const dot = document.createElementNS("http://www.w3.org/2000/svg", "circle");
  dot.setAttribute("cx", "8");
  dot.setAttribute("cy", "4.9");
  dot.setAttribute("r", "1.1");
  dot.setAttribute("fill", "currentColor");
  const stem = document.createElementNS("http://www.w3.org/2000/svg", "path");
  stem.setAttribute("d", "M8 7.4v4.2");
  stem.setAttribute("stroke", "currentColor");
  stem.setAttribute("stroke-width", "1.8");
  stem.setAttribute("stroke-linecap", "round");
  svg.append(ring, dot, stem);
  return svg;
};

export interface OutpostBonusOptions {
  /** The flag on the button: the Classic look's own. */
  readonly classic?: boolean;
}

/** What the button says to a screen reader and on hover (no words on the screen). */
export const OUTPOST_BONUS_TITLE = "Outpost bonus";

let nextId = 0;

/** The yard's right dock, where a building's side panel opens (YardScene). */
const SIDE_DOCK = ":scope > .map-dock--right";

/**
 * A round flag button in the row under the top bar on the left, after Bob's
 * "?" and the reset clock's hourglass, their twin in size and look (owner,
 * 14 Dec 2026, bug #99 round 2: "can we not use text? Maybe an icon? Its
 * occupying precious screen real estate for mobile"). A small badge on it
 * is the outpost's land (the goo spring, the rocks); none on open ground.
 * A tap opens the bonus rows under the row, where the reset clock's and the
 * status strip's lists hang; a tap on a row opens its explanation under
 * the rows. A tap elsewhere, Escape, or a building's side panel opening
 * shuts it: the building panels dock on the right (or rise from the
 * bottom on a phone), so the two never meet.
 */
export class OutpostBonus {
  readonly element: HTMLElement;

  private readonly button: HTMLButtonElement;
  private readonly panel: HTMLElement;
  private readonly lines = new Map<PartKey, HTMLButtonElement>();
  private readonly cards = new Map<PartKey, HTMLElement>();
  private readonly list: HTMLElement;
  private openFor: PartKey | null = null;
  private shown = false;
  /** Sees a building's side panel open in the right dock (and the dock itself made). */
  private readonly dockWatch: MutationObserver | null =
    typeof MutationObserver === "function"
      ? new MutationObserver((records) => {
          const opened = records.some((record) => record.target === this.watchedDock && record.addedNodes.length > 0);
          if (opened) this.hide();
          this.watchDock();
        })
      : null;
  private watchedLayer: HTMLElement | null = null;
  private watchedDock: HTMLElement | null = null;
  /** Stops hearing middle windows open (a building's window since 17 Dec 2026), while the rows are open. */
  private stopCentreWatch: (() => void) | null = null;

  private readonly onDocumentDown = (event: Event): void => {
    if (event.target instanceof Node && this.element.contains(event.target)) return;
    this.hide();
  };

  private readonly onKey = (event: KeyboardEvent): void => {
    if (event.key !== "Escape") return;
    this.hide();
    this.button.focus();
  };

  constructor(model: OutpostBonusModel, options: OutpostBonusOptions = {}) {
    const id = ++nextId;
    const panelId = `outpost-bonus-panel-${id}`;
    const listId = `outpost-bonus-list-${id}`;

    this.element = make("div", "outpost-bonus");

    this.button = document.createElement("button");
    this.button.type = "button";
    this.button.className = "outpost-bonus__button";
    this.button.setAttribute("aria-controls", panelId);
    this.button.setAttribute("aria-expanded", "false");
    this.button.setAttribute("aria-label", OUTPOST_BONUS_TITLE);
    this.button.title = OUTPOST_BONUS_TITLE;
    const dome = make("span", "outpost-bonus__dome");
    dome.append(
      gameIcon(options.classic ? "outpostclassic" : "outpost", {
        size: 32,
        decorative: true,
        className: "outpost-bonus__flag",
      }),
    );
    const badge = pictureOf("land", model);
    if (badge) {
      badge.classList.replace("outpost-bonus__picture", "outpost-bonus__badge");
      dome.append(badge);
    }
    this.button.append(dome);
    this.button.addEventListener("click", () => (this.shown ? this.hide() : this.show()));

    this.panel = make("div", "outpost-bonus__panel");
    this.panel.id = panelId;
    this.panel.setAttribute("role", "group");
    this.panel.setAttribute("aria-label", "This outpost's bonuses");
    this.panel.hidden = true;

    const body = make("div", "outpost-bonus__body");

    this.list = make("div", "outpost-bonus__list");
    this.list.id = listId;
    this.list.setAttribute("role", "region");
    this.list.setAttribute("aria-live", "polite");
    this.list.hidden = true;
    // A tap on the explanation shuts it.
    this.list.addEventListener("click", () => this.close());

    for (const part of outpostBonusParts(model)) {
      const line = document.createElement("button");
      line.type = "button";
      line.className = `outpost-bonus__line outpost-bonus__line--${part.key}`;
      if (part.key === "land" && model.land === LandFeature.OPEN) line.classList.add("outpost-bonus__line--open");
      line.dataset["part"] = part.key;
      line.setAttribute("aria-expanded", "false");
      line.setAttribute("aria-controls", listId);
      const sentence = partSentence(part);
      line.setAttribute("aria-label", sentence);
      line.title = sentence;
      const picture = pictureOf(part.key, model);
      const head = make("span", "outpost-bonus__head");
      // Open ground says it in one phrase: "Open ground · no bonus".
      const word = part.stats.length === 0 ? `${part.label} · no bonus` : part.label;
      head.append(...(picture ? [picture] : []), make("span", "outpost-bonus__label", word));
      const numbers = make("span", "outpost-bonus__numbers");
      if (part.key === "neighbours") {
        // One number for two things: the heart and the claw beside it, as the explanation lists them.
        const pair = make("span", "outpost-bonus__pair");
        pair.append(
          gameIcon("health", { size: 24, decorative: true }),
          gameIcon("damage", { size: 24, decorative: true }),
        );
        numbers.append(pair, ...part.stats.map((stat) => statAmount(stat, false)));
      } else {
        numbers.append(...part.stats.map((stat) => statAmount(stat)));
      }
      // A row opens its explanation: a small "i" says so, on a touch screen too.
      line.append(head, numbers, infoMark());
      line.addEventListener("click", () => this.toggle(part.key));
      this.lines.set(part.key, line);
      body.append(line);

      // The explanation: the title, each number with its icon and words, a line.
      const card = make("div", "outpost-bonus__card");
      card.dataset["part"] = part.key;
      card.hidden = true;
      const title = make("p", "outpost-bonus__title");
      const titlePicture = pictureOf(part.key, model);
      if (titlePicture) title.append(titlePicture);
      title.append(make("span", "outpost-bonus__title-words", part.title));
      const shut = document.createElement("button");
      shut.type = "button";
      shut.className = "outpost-bonus__close";
      shut.setAttribute("aria-label", `Close: ${part.title}`);
      shut.textContent = "×";
      title.append(shut);
      card.append(title);
      if (part.explained.length > 0) {
        const rows = make("ul", "outpost-bonus__rows");
        for (const stat of part.explained) {
          const row = make("li", "outpost-bonus__row");
          const amount = statAmount(stat);
          const value = amount.querySelector(".icon-amount__value, .res-amount__value");
          const icon = amount.firstElementChild;
          row.append(...(icon && icon !== value ? [icon] : []), make("span", "outpost-bonus__words", stat.words));
          if (value) {
            value.classList.add("outpost-bonus__value");
            const tone = changeOf(stat.pct);
            if (tone) value.classList.add(`outpost-bonus__value--${tone}`);
            row.append(value);
          }
          rows.append(row);
        }
        card.append(rows);
      }
      if (part.note) card.append(make("p", "outpost-bonus__note", part.note));
      this.cards.set(part.key, card);
      this.list.append(card);
    }

    this.panel.append(body, this.list);
    this.element.append(this.button, this.panel);
  }

  /**
   * Live bug #99 (13 Dec 2026): a building's side panel opened under the
   * bonus panel, which hid its name, its close and its first lines. The
   * bonus is a button now, away from the side panels; its rows shut as a
   * side panel opens (the observer above), so a phone's bottom sheet never
   * has them over it. This keeps the observer on the layer and its dock.
   */
  private watchDock(): void {
    const layer = this.element.isConnected ? this.element.closest<HTMLElement>(".overlay__layer") : null;
    const dock = layer?.querySelector<HTMLElement>(SIDE_DOCK) ?? null;
    if (layer !== this.watchedLayer || dock !== this.watchedDock) {
      // MutationObserver has no unobserve: start again on the layer and the dock.
      this.dockWatch?.disconnect();
      this.watchedLayer = layer;
      this.watchedDock = dock;
      if (layer) this.dockWatch?.observe(layer, { childList: true });
      if (dock) this.dockWatch?.observe(dock, { childList: true });
    }
  }

  /** Whether the bonus rows are open. */
  get expanded(): boolean {
    return this.shown;
  }

  /** Which row's explanation is open, or null. */
  get open(): PartKey | null {
    return this.openFor;
  }

  /** Opens the bonus rows under the button. */
  show(): void {
    if (this.shown) return;
    this.watchDock();
    // A building's window (every building's, centred since 17 Dec 2026) or
    // any other middle window opening shuts the rows, as the side panel did.
    this.stopCentreWatch ??= onCentreWindowOpen(() => this.hide());
    this.shown = true;
    this.panel.hidden = false;
    this.button.setAttribute("aria-expanded", "true");
    document.addEventListener("pointerdown", this.onDocumentDown, true);
    document.addEventListener("keydown", this.onKey);
  }

  /** Shuts the bonus rows (and an open explanation). */
  hide(): void {
    if (!this.shown) return;
    this.close();
    this.shown = false;
    this.stopCentreWatch?.();
    this.stopCentreWatch = null;
    this.panel.hidden = true;
    this.button.setAttribute("aria-expanded", "false");
    document.removeEventListener("pointerdown", this.onDocumentDown, true);
    document.removeEventListener("keydown", this.onKey);
  }

  toggle(key: PartKey): void {
    if (this.openFor === key) {
      this.close();
      return;
    }
    if (!this.shown) return;
    this.openFor = key;
    for (const [part, line] of this.lines) line.setAttribute("aria-expanded", String(part === key));
    for (const [part, card] of this.cards) card.hidden = part !== key;
    this.list.setAttribute("aria-label", this.cards.get(key)?.querySelector(".outpost-bonus__title")?.textContent ?? "");
    this.list.hidden = false;
  }

  close(): void {
    if (this.openFor === null) return;
    this.openFor = null;
    this.list.hidden = true;
    for (const line of this.lines.values()) line.setAttribute("aria-expanded", "false");
  }

  destroy(): void {
    this.hide();
    this.dockWatch?.disconnect();
    this.watchedLayer = null;
    this.watchedDock = null;
    this.element.remove();
  }
}
