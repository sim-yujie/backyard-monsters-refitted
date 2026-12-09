import type { AmountChange } from "@/ui/amountChange";
import { gameIcon, iconAmount, type GameIconName } from "@/ui/gameIcon";
import { resourceAmount, RESOURCE_KEYS } from "@/ui/resourceIcon";
import { LandFeature, landFeatureEffect, type LandFeatureId } from "@/game/combat/rules";
import { landFeatureIconUrl, LAND_FEATURE_NAMES } from "@/game/maproom/landArt";
import { heightBonus } from "@/game/maproom/heightBonus";
import { neighbourBonusView } from "@/game/maproom/neighbourBonus";
import type { Yard } from "@/game/yard/yardModel";
import "@/ui/styles/outpost-bonus.css";

/**
 * The outpost view's bonus chips (owner, 9 Dec 2026: "some indicator of how
 * much bonus resource production etc"): under the top bar on the right, one
 * dark chip per thing the outpost's map cell gives it, as painted icons and
 * numbers, the map pop-up's own (`landFeatureRow.ts`, `groundBonus.ts`,
 * `neighbourBonusChip.ts`):
 *
 *   [rocks] Rocks  [heart] +10%  [damage] +10%  [pebbles] +25%
 *   [hill]  Height [tower] +38%  [income] −28%
 *   [shield] Neighbours +13%
 *
 * Only on the player's own outpost: the main yard and the Inferno have none
 * of these. A phone drops the words (icons and numbers). A tap on a chip
 * opens a short list that says what each one does, for a touch screen with
 * no hover; a tap elsewhere or Escape shuts it.
 */

/** One chip's facts, and the line its explanation row says. */
export interface OutpostBonusPart {
  readonly key: "land" | "height" | "neighbours";
  /** The word beside the picture: "Rocks", "Height", "Neighbours". */
  readonly label: string;
  /** The explanation row's title. */
  readonly title: string;
  /** The explanation row's sentence. */
  readonly detail: string;
}

/** What the chips show for a yard: null on anything but the player's own outpost. */
export interface OutpostBonusModel {
  readonly land: LandFeatureId;
  /** The cell's height, 0 when the load sent none. */
  readonly height: number;
  /** Friendly neighbours, 0 with none or the switch off. */
  readonly neighbours: number;
}

export const outpostBonusModel = (yard: Pick<Yard, "kind" | "foreign" | "landFeature" | "cellHeight" | "cellNeighbours">): OutpostBonusModel | null =>
  yard.kind === "outpost" && !yard.foreign
    ? { land: yard.landFeature, height: yard.cellHeight, neighbours: yard.cellNeighbours }
    : null;

const RESOURCE_WORDS = ["Twigs", "Pebbles", "Putty", "Goo"] as const;

const signedPct = (pct: number): string => `${pct > 0 ? "+" : "−"}${Math.abs(pct)}%`;

/** What a land feature does, as one sentence: "Buildings +10% health, towers +10% damage, Pebbles income +25%." */
export const landDetail = (land: LandFeatureId): string => {
  if (land === LandFeature.OPEN) return "Open ground gives no land bonus.";
  const effect = landFeatureEffect(land);
  const parts: string[] = [];
  if (effect.hp !== 0) parts.push(`buildings ${signedPct(effect.hp)} health`);
  if (effect.damage !== 0) parts.push(`towers ${signedPct(effect.damage)} damage`);
  if (effect.range !== 0) parts.push(`towers ${signedPct(effect.range)} range`);
  effect.income.forEach((pct, index) => {
    if (pct !== 0) parts.push(`${RESOURCE_WORDS[index]} income ${signedPct(pct)}`);
  });
  const sentence = parts.join(", ");
  return `${sentence.charAt(0).toUpperCase()}${sentence.slice(1)}.`;
};

/** What the height does: "Towers reach 38% farther, income 28% lower." */
export const heightDetail = (height: number): string => {
  const { towerPct, incomePct } = heightBonus(height);
  const reach =
    towerPct === 0 ? "Tower reach unchanged" : `Towers reach ${Math.abs(towerPct)}% ${towerPct > 0 ? "farther" : "less far"}`;
  const income =
    incomePct === 0 ? "income unchanged" : `income ${Math.abs(incomePct)}% ${incomePct > 0 ? "higher" : "lower"}`;
  return `${reach}, ${income}. Higher ground reaches farther and earns less.`;
};

/** The chips a model shows, in order: land, height, neighbours. */
export const outpostBonusParts = (model: OutpostBonusModel): OutpostBonusPart[] => {
  const parts: OutpostBonusPart[] = [
    {
      key: "land",
      label: LAND_FEATURE_NAMES[model.land],
      title: LAND_FEATURE_NAMES[model.land],
      detail: landDetail(model.land),
    },
  ];
  if (model.height > 0) {
    const { metres } = heightBonus(model.height);
    parts.push({
      key: "height",
      label: "Height",
      title: `Height ${metres < 0 ? "−" : "+"}${Math.abs(metres)} m`,
      detail: heightDetail(model.height),
    });
  }
  const view = neighbourBonusView(model.neighbours > 0 ? model.neighbours : undefined);
  if (view) {
    parts.push({
      key: "neighbours",
      label: "Neighbours",
      title: `${view.count} friendly ${view.count === 1 ? "neighbour" : "neighbours"}`,
      detail: `Your own yards next to this one: buildings +${view.percent}% health, towers +${view.percent}% damage.`,
    });
  }
  return parts;
};

const changeOf = (percent: number): AmountChange | undefined =>
  percent > 0 ? "gain" : percent < 0 ? "loss" : undefined;

const stat = (name: GameIconName, pct: number): HTMLElement => {
  const change = changeOf(pct);
  return iconAmount(name, `${Math.abs(pct)}%`, {
    size: 24,
    tooltip: false,
    decorative: true,
    className: "outpost-bonus__stat",
    ...(change ? { change } : {}),
  });
};

/** A chip's pictures and numbers, after its picture and word. */
const statsOf = (key: OutpostBonusPart["key"], model: OutpostBonusModel): HTMLElement[] => {
  if (key === "height") {
    const bonus = heightBonus(model.height);
    return [stat("range", bonus.towerPct), stat("income", bonus.incomePct)];
  }
  if (key === "neighbours") {
    // The shield is the chip's own picture: the number stands alone, green.
    const view = neighbourBonusView(model.neighbours);
    if (!view) return [];
    const amount = document.createElement("span");
    amount.className = "icon-amount icon-amount--gain outpost-bonus__stat";
    const value = document.createElement("span");
    value.className = "icon-amount__value";
    value.textContent = `+${view.percent}%`;
    amount.append(value);
    return [amount];
  }
  if (model.land === LandFeature.OPEN) {
    const none = document.createElement("span");
    none.className = "outpost-bonus__none";
    none.textContent = "no bonus";
    return [none];
  }
  const effect = landFeatureEffect(model.land);
  const out: HTMLElement[] = [];
  if (effect.hp !== 0) out.push(stat("health", effect.hp));
  if (effect.damage !== 0) out.push(stat("damage", effect.damage));
  if (effect.range !== 0) out.push(stat("range", effect.range));
  effect.income.forEach((pct, index) => {
    if (pct === 0) return;
    const change = changeOf(pct);
    out.push(
      resourceAmount(RESOURCE_KEYS[index]!, `${Math.abs(pct)}%`, {
        className: "outpost-bonus__stat",
        tooltip: false,
        ...(change ? { change } : {}),
      }),
    );
  });
  return out;
};

/** A chip's own picture: the land's painted icon, the hill, the neighbours' shield. */
const pictureOf = (key: OutpostBonusPart["key"], model: OutpostBonusModel): HTMLElement | null => {
  if (key === "height") return gameIcon("height", { size: 24, decorative: true, className: "outpost-bonus__picture" });
  if (key === "neighbours") return gameIcon("neighbours", { size: 24, decorative: true, className: "outpost-bonus__picture" });
  // Open ground has no picture: its chip says its name on every screen.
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

let nextId = 0;

export class OutpostBonus {
  readonly element: HTMLElement;

  private readonly chips = new Map<OutpostBonusPart["key"], HTMLButtonElement>();
  private readonly list: HTMLElement;
  private readonly rows: HTMLElement;
  private openFor: OutpostBonusPart["key"] | null = null;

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
    this.element = document.createElement("div");
    this.element.className = "outpost-bonus";
    this.element.setAttribute("role", "group");
    this.element.setAttribute("aria-label", "This outpost's bonuses");

    this.list = document.createElement("div");
    this.list.className = "outpost-bonus__list";
    this.list.id = listId;
    this.list.setAttribute("role", "group");
    this.list.setAttribute("aria-label", "What this outpost's bonuses do");
    this.list.hidden = true;
    this.rows = document.createElement("ul");
    this.rows.className = "outpost-bonus__rows";
    const note = document.createElement("p");
    note.className = "outpost-bonus__note";
    note.textContent = "From this outpost's place on the map. They count when it is attacked and when it earns.";
    this.list.append(this.rows, note);

    const parts = outpostBonusParts(model);
    for (const part of parts) {
      const chip = document.createElement("button");
      chip.type = "button";
      chip.className = `outpost-bonus__chip outpost-bonus__chip--${part.key}`;
      if (part.key === "land" && model.land === LandFeature.OPEN) chip.classList.add("outpost-bonus__chip--open");
      chip.dataset["part"] = part.key;
      chip.setAttribute("aria-expanded", "false");
      chip.setAttribute("aria-controls", listId);
      chip.setAttribute("aria-label", `${part.title}: ${part.detail}`);
      chip.title = `${part.title}: ${part.detail}`;
      const label = document.createElement("span");
      label.className = "outpost-bonus__label";
      label.textContent = part.label;
      const picture = pictureOf(part.key, model);
      chip.append(...(picture ? [picture] : []), label, ...statsOf(part.key, model));
      chip.addEventListener("click", () => this.toggle(part.key));
      this.chips.set(part.key, chip);
      this.element.append(chip);

      const row = document.createElement("li");
      row.className = "outpost-bonus__row";
      row.dataset["part"] = part.key;
      const words = document.createElement("span");
      words.className = "outpost-bonus__words";
      const title = document.createElement("span");
      title.className = "outpost-bonus__title";
      title.textContent = part.title;
      const detail = document.createElement("small");
      detail.className = "outpost-bonus__detail";
      detail.textContent = part.detail;
      words.append(title, detail);
      const rowPicture = pictureOf(part.key, model);
      if (rowPicture) row.append(rowPicture);
      row.append(words);
      this.rows.append(row);
    }
    this.element.append(this.list);
  }

  /** Which chip's list is open, or null. */
  get open(): OutpostBonusPart["key"] | null {
    return this.openFor;
  }

  toggle(key: OutpostBonusPart["key"]): void {
    if (this.openFor === key) {
      this.close();
      return;
    }
    const wasOpen = this.openFor !== null;
    this.openFor = key;
    for (const [part, chip] of this.chips) chip.setAttribute("aria-expanded", String(part === key));
    for (const row of this.rows.children) {
      (row as HTMLElement).classList.toggle("outpost-bonus__row--picked", (row as HTMLElement).dataset["part"] === key);
    }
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
