import type { AmountChange } from "@/ui/amountChange";
import { gameIcon, iconAmount, type GameIconName } from "@/ui/gameIcon";
import { resourceAmount, RESOURCE_KEYS, type ResourceKey } from "@/ui/resourceIcon";
import { LandFeature, landFeatureEffect, type LandFeatureId } from "@/game/combat/rules";
import { landFeatureIconUrl, LAND_FEATURE_NAMES } from "@/game/maproom/landArt";
import { heightBonus } from "@/game/maproom/heightBonus";
import { neighbourBonusView } from "@/game/maproom/neighbourBonus";
import type { Yard } from "@/game/yard/yardModel";
import "@/ui/styles/outpost-bonus.css";

/**
 * The outpost view's bonus chips (owner, 9 Dec 2026: "some indicator of how
 * much bonus resource production etc"; always shown, three chips): under the
 * top bar on the right, one chip per thing the outpost's map cell gives it,
 * as painted icons and numbers, the map pop-up's own (`landFeatureRow.ts`,
 * `groundBonus.ts`, `neighbourBonusChip.ts`):
 *
 *   [rocks]  Rocks       [heart] +10%  [damage] +10%  [pebbles] +25%
 *   [hill]   Height                    [tower] +38%   [income] −28%
 *   [shield] Neighbours                               +11%
 *
 * Only on the player's own outpost: the main yard and the Inferno have none
 * of these. A phone drops the words (icons and numbers). A tap on a chip
 * opens that chip's explanation beside the chips, each number with its icon
 * and its words, for a touch screen with no hover (Codex stand-in's critique,
 * round 1: the icons alone are hard to decode); a tap elsewhere, a second
 * tap or Escape shuts it.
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
  /** The explanation's line under its numbers. */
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
      note:
        model.land === LandFeature.OPEN
          ? "Open ground gives no land bonus."
          : "From the land this outpost stands on.",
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
  return [part.title, ...numbers].join(", ") + `. ${part.note}`;
};

let nextId = 0;

export class OutpostBonus {
  readonly element: HTMLElement;

  private readonly chips = new Map<PartKey, HTMLButtonElement>();
  private readonly cards = new Map<PartKey, HTMLElement>();
  private readonly list: HTMLElement;
  private openFor: PartKey | null = null;

  private readonly onDocumentDown = (event: Event): void => {
    if (event.target instanceof Node && this.element.contains(event.target)) return;
    this.close();
  };

  private readonly onKey = (event: KeyboardEvent): void => {
    if (event.key !== "Escape" || this.openFor === null) return;
    const opener = this.chips.get(this.openFor);
    this.close();
    opener?.focus();
  };

  constructor(model: OutpostBonusModel) {
    const listId = `outpost-bonus-list-${++nextId}`;
    this.element = make("div", "outpost-bonus");
    this.element.setAttribute("role", "group");
    this.element.setAttribute("aria-label", "This outpost's bonuses");

    this.list = make("div", "outpost-bonus__list");
    this.list.id = listId;
    this.list.setAttribute("role", "region");
    this.list.setAttribute("aria-live", "polite");
    this.list.hidden = true;

    for (const part of outpostBonusParts(model)) {
      const chip = document.createElement("button");
      chip.type = "button";
      chip.className = `outpost-bonus__chip outpost-bonus__chip--${part.key}`;
      if (part.key === "land" && model.land === LandFeature.OPEN) chip.classList.add("outpost-bonus__chip--open");
      chip.dataset["part"] = part.key;
      chip.setAttribute("aria-expanded", "false");
      chip.setAttribute("aria-controls", listId);
      const sentence = partSentence(part);
      chip.setAttribute("aria-label", sentence);
      chip.title = sentence;
      const picture = pictureOf(part.key, model);
      const head = make("span", "outpost-bonus__head");
      head.append(...(picture ? [picture] : []), make("span", "outpost-bonus__label", part.label));
      const numbers = make("span", "outpost-bonus__numbers");
      if (part.stats.length === 0) numbers.append(make("span", "outpost-bonus__none", "no bonus"));
      else numbers.append(...part.stats.map((stat) => statAmount(stat, part.key !== "neighbours")));
      chip.append(head, numbers);
      chip.addEventListener("click", () => this.toggle(part.key));
      this.chips.set(part.key, chip);
      this.element.append(chip);

      // The explanation: the title, each number with its icon and words, a line.
      const card = make("div", "outpost-bonus__card");
      card.dataset["part"] = part.key;
      card.hidden = true;
      const title = make("p", "outpost-bonus__title");
      const titlePicture = pictureOf(part.key, model);
      if (titlePicture) title.append(titlePicture);
      title.append(make("span", "", part.title));
      card.append(title);
      if (part.explained.length > 0) {
        const rows = make("ul", "outpost-bonus__rows");
        for (const stat of part.explained) {
          const row = make("li", "outpost-bonus__row");
          const amount = statAmount(stat);
          const value = amount.querySelector(".icon-amount__value, .res-amount__value");
          const icon = amount.firstElementChild;
          row.append(
            ...(icon && icon !== value ? [icon] : []),
            make("span", "outpost-bonus__words", stat.words),
          );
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
      card.append(make("p", "outpost-bonus__note", part.note));
      this.cards.set(part.key, card);
      this.list.append(card);
    }
    this.element.append(this.list);
  }

  /** Which chip's explanation is open, or null. */
  get open(): PartKey | null {
    return this.openFor;
  }

  toggle(key: PartKey): void {
    if (this.openFor === key) {
      this.close();
      return;
    }
    const wasOpen = this.openFor !== null;
    this.openFor = key;
    for (const [part, chip] of this.chips) chip.setAttribute("aria-expanded", String(part === key));
    for (const [part, card] of this.cards) card.hidden = part !== key;
    const chip = this.chips.get(key);
    // Beside the tapped chip (outpost-bonus.css): its top, as the stack's offset.
    this.list.style.setProperty("--outpost-bonus-at", `${chip?.offsetTop ?? 0}px`);
    this.list.setAttribute("aria-label", this.cards.get(key)?.querySelector(".outpost-bonus__title")?.textContent ?? "");
    this.list.hidden = false;
    if (!wasOpen) {
      document.addEventListener("pointerdown", this.onDocumentDown, true);
      document.addEventListener("keydown", this.onKey);
    }
  }

  close(): void {
    if (this.openFor === null) return;
    this.openFor = null;
    this.list.hidden = true;
    for (const chip of this.chips.values()) chip.setAttribute("aria-expanded", "false");
    document.removeEventListener("pointerdown", this.onDocumentDown, true);
    document.removeEventListener("keydown", this.onKey);
  }

  destroy(): void {
    this.close();
    this.element.remove();
  }
}
