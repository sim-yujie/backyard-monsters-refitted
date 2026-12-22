import type { MonsterEntry } from "@/game/monsters/monsterCatalogue";
import { monsterPortrait, showPortrait } from "@/game/portraits";
import { el } from "@/ui/dom";

/**
 * A monster's picture: the painted card for the card, the painted icon for a
 * row, or the game server's art where there is no painting (`game/portraits.ts`).
 * Decorative: the name is always beside it.
 */
export const monsterPicture = (
  monster: MonsterEntry,
  size: "portrait" | "small",
  className: string,
): HTMLImageElement => {
  const image = document.createElement("img");
  image.className = `monster-picture ${className}`;
  showPortrait(image, monsterPortrait(monster.id, size === "portrait" ? "card" : "icon"));
  image.alt = "";
  image.loading = "lazy";
  image.decoding = "async";
  return image;
};

/**
 * The game's blurb as nodes: its only markup is `<br>` and `<b>…</b>`
 * (`monsterCatalogue.ts`), drawn as a line break and bold. Everything else is
 * text, never parsed as HTML.
 */
export const describe = (markup: string): Node[] => {
  const nodes: Node[] = [];
  let bold: HTMLElement | null = null;
  for (const part of markup.split(/(<br\s*\/?>|<b>|<\/b>)/i)) {
    const tag = part.toLowerCase();
    if (tag.startsWith("<br")) nodes.push(document.createElement("br"));
    else if (tag === "<b>") bold = document.createElement("strong");
    else if (tag === "</b>") {
      if (bold) nodes.push(bold);
      bold = null;
    } else if (part) {
      if (bold) bold.append(part);
      else nodes.push(document.createTextNode(part));
    }
  }
  if (bold) nodes.push(bold);
  return nodes;
};

interface MonsterSelection {
  readonly monster: MonsterEntry;
  readonly selected: boolean;
  readonly select: () => void;
  readonly state: HTMLElement;
}

function selectionControl(options: MonsterSelection, className: string): HTMLButtonElement {
  const button = el("button", className);
  button.type = "button";
  button.dataset["monster"] = options.monster.id;
  button.dataset["focusKey"] = `row-${options.monster.id}`;
  button.setAttribute("aria-pressed", String(options.selected));
  button.addEventListener("click", options.select);
  return button;
}

/** One card in the Locker's monster grid. The caller supplies its unlock status and any badge. */
export function lockerCard(options: MonsterSelection & {
  readonly kind: "available" | "locked" | "pit" | "unlocked" | "unlocking";
  readonly marks?: readonly Node[];
}): HTMLButtonElement {
  const { monster, kind, marks = [], state } = options;
  const grey = kind === "locked" || kind === "pit";
  const button = selectionControl(options, `hatch-monster locker-card locker-card--${kind}${grey ? " hatch-monster--locked" : ""}`);
  const name = el("span", "hatch-monster__name", monster.name);
  // Long names use the Hatchery's smaller type in the same card.
  if (monster.name.length > 10) name.classList.add("hatch-monster__name--long");
  if (monster.name.length > 8) name.classList.add("hatch-monster__name--mid");
  button.append(monsterPicture(monster, "small", "hatch-monster__picture"), ...marks, name, " ", state);
  return button;
}

/** The shared Academy and Lab row. The Lab adds the rank's effect and any unmet prerequisite. */
export function researchRow(options: MonsterSelection & {
  readonly kind: "training" | "ready" | "max" | "locked";
  readonly progress: string;
  readonly effect?: string;
  readonly gate?: string | undefined;
}): HTMLButtonElement {
  const { monster, kind, progress, effect, gate, state } = options;
  const row = selectionControl(options, `locker-row train-row train-row--${kind}${effect ? " lab-row" : ""}${kind === "locked" ? " locker-row--locked" : ""}`);
  const name = el("span", "locker-row__name", monster.name);
  name.append(" ", el("span", "train-row__level", progress));
  row.append(monsterPicture(monster, "small", "locker-row__picture"), name, " ", state);
  if (effect) row.append(" ", el("span", "lab-row__effect", effect));
  if (gate) row.append(" ", el("span", "lab-row__gate", gate));
  return row;
}

/** The portrait and name at the top of a Locker, Academy or Lab detail card. */
export function researchDetailHead(monster: MonsterEntry): { head: HTMLElement; heading: HTMLElement } {
  const head = el("div", "locker-detail__head");
  const heading = el("div", "locker-detail__heading");
  heading.append(el("h3", "locker-detail__name", monster.name));
  head.append(monsterPicture(monster, "portrait", "locker-detail__portrait"), heading);
  return { head, heading };
}

/** The title in an Academy or Lab research slot, with its building's level. */
export function slotTitle(title: string, level: number | null): HTMLElement {
  const heading = el("h3", "train-slot__title", title);
  if (level !== null && level > 0) heading.append(el("span", "train-slot__level", ` · level ${level}`));
  return heading;
}
