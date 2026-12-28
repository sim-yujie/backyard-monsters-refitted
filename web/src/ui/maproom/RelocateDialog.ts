import type { RelocateResponse } from "@/api/maproom";
import type { OffsetCell } from "@/game/HexGrid";
import { ApiError } from "@/api/http";
import { shinyLocked } from "@/game/shinyLock";
import { RELOCATE_TEXT, cooldownText, countsList, freeMoveText, shortOf, type MonsterCount } from "@/game/maproom/moveYards";
import {
  OWN_MOVE_PRICE,
  movePriceText,
  storageBelowText,
  storageTooSmall,
  type MovePayment,
  type MovePrice,
} from "@/game/maproom/rules/movePrice";
import { monsterPortrait, showPortrait } from "@/game/portraits";
import { monsterName } from "@/ui/attack/ArmyPanel";
import { formatAmount, formatShort } from "@/ui/format";
import { Popup } from "@/ui/Popup";
import { RESOURCE_KEYS, RESOURCE_NAMES, resourceAmount } from "@/ui/resourceIcon";

/**
 * "Move Main Yard Here" (outposts WP7, #186): Flash's `PopupRelocateMe` on
 * one of the player's own outposts, with its warning, its price and, as the
 * owner decided, the list of this outpost's monsters, which are lost with it.
 *
 * The price is 30,000,000 of each resource, or 1,500 Shiny
 * (`game/maproom/rules/movePrice.ts`), one button each. Each resource shows
 * the price and what the player holds, a short one in red; when their storage
 * cannot hold the price, the note under its button says so. The Shiny button's
 * note says what they hold, or that their Shiny is locked. Paying is followed
 * by a confirm that names the price again, since the move cannot be undone.
 *
 * A player with a free move (patch 13.1) sees "Free move" and its end date
 * where the price is, and can use it whatever they hold.
 *
 * The server decides: it may answer with the day's cooldown instead
 * (`movebase_warning`), refuse with a new price when it went up meanwhile
 * (nothing charged; the dialog then shows that one), or refuse for another
 * reason, shown in Flash's `msg_err_relocate` wording.
 */

export interface RelocateDialogOptions {
  /** The outpost's monsters, lost with it. */
  readonly lost: Readonly<Record<string, number>>;
  /** The outpost's cell, which becomes the main yard's. */
  readonly cell: OffsetCell;
  /** What the player holds now; null when it is not known. */
  readonly held: () => Readonly<Record<string, number | undefined>> | null;
  /** The Shiny the player holds now; null when it is not known. */
  readonly shiny: () => number | null;
  /** The most of each resource the player can store; 0 when it is not known. */
  readonly storage: () => number;
  /** When the player's free move ends, unix seconds; null or left out when they have none. */
  readonly freeUntil?: number | null;
  /** Moves the main yard here at the price shown, paid that way (0: the free move); rejects with the server's refusal. */
  readonly move: (payment: MovePayment, price: number) => Promise<RelocateResponse>;
  /** The main yard is here now. The dialog has closed itself by then. */
  readonly onMoved: (coords: readonly [number, number] | null) => void;
  /** Unix seconds now, for the cooldown and the free move. */
  readonly now?: () => number;
}

type Step = "choose" | "confirm" | "busy";

export class RelocateDialog {
  readonly popup: Popup;

  private readonly options: RelocateDialogOptions;
  private readonly lead: HTMLElement;
  private readonly priceLine: HTMLElement;
  private readonly cost: HTMLElement;
  private readonly choice: HTMLElement;
  private readonly confirm: HTMLElement;
  private readonly confirmText: HTMLElement;
  private readonly confirmButton: HTMLButtonElement;
  private readonly backButton: HTMLButtonElement;
  private readonly payButton: HTMLButtonElement;
  private readonly shortNote: HTMLElement;
  private readonly shinyOption: HTMLElement;
  private readonly shinyButton: HTMLButtonElement;
  private readonly shinyNote: HTMLElement;
  private readonly status: HTMLElement;
  private readonly freeNote: HTMLElement;
  private price: MovePrice = OWN_MOVE_PRICE;
  private payment: MovePayment = "resources";
  /** When the free move ends, while there is one to use. */
  private freeUntil: number | null;
  private step: Step = "choose";
  /** Set once the server has said the day's cooldown runs: no button moves until then. */
  private coolingDown = false;

  constructor(options: RelocateDialogOptions) {
    this.options = options;
    const freeUntil = options.freeUntil ?? null;
    this.freeUntil = freeUntil !== null && freeUntil > this.now() ? freeUntil : null;
    this.popup = new Popup({ title: RELOCATE_TEXT.title, className: "takeover-dialog relocate-dialog kit win-maproom" });

    this.lead = text("p", "takeover-dialog__lead", `Move your main yard to ${this.place}.`);
    const warning = text("p", "relocate-dialog__warning", RELOCATE_TEXT.warning);
    warning.setAttribute("role", "note");

    const lost = countsList(options.lost);
    const lostBlock = document.createElement("div");
    lostBlock.className = "relocate-dialog__lost";
    lostBlock.append(
      text("p", "relocate-dialog__lost-title", lost.length > 0 ? RELOCATE_TEXT.lost : RELOCATE_TEXT.noneLost),
    );
    if (lost.length > 0) lostBlock.append(lostList(lost));

    this.cost = document.createElement("ul");
    this.cost.className = "takeover-dialog__cost";
    this.cost.setAttribute("aria-label", "Price, of each resource");
    this.priceLine = text("p", "relocate-dialog__price", "");
    this.freeNote = document.createElement("div");
    this.freeNote.className = "relocate-dialog__free";

    this.payButton = button("", "btn btn--primary relocate-dialog__pay");
    this.payButton.addEventListener("click", () => this.askConfirm("resources"));
    this.shortNote = text("p", "takeover-dialog__note takeover-dialog__short", "");
    this.shinyButton = button("", "btn btn--primary relocate-dialog__pay");
    this.shinyButton.addEventListener("click", () => this.askConfirm("shiny"));
    this.shinyNote = text("p", "takeover-dialog__note", "");
    this.shinyOption = option(this.shinyButton, this.shinyNote);
    this.choice = document.createElement("div");
    this.choice.className = "takeover-dialog__choice relocate-dialog__choice";
    this.choice.append(option(this.payButton, this.shortNote), this.shinyOption);

    this.confirmText = text("p", "takeover-dialog__confirm-text", "");
    this.backButton = button("Back", "btn btn--ghost takeover-dialog__back");
    this.backButton.addEventListener("click", () => this.setStep("choose"));
    this.confirmButton = button(RELOCATE_TEXT.button, "btn btn--primary takeover-dialog__go");
    this.confirmButton.addEventListener("click", () => void this.go());
    const actions = document.createElement("div");
    actions.className = "takeover-dialog__actions";
    actions.append(this.backButton, this.confirmButton);
    this.confirm = document.createElement("div");
    this.confirm.className = "takeover-dialog__confirm";
    this.confirm.append(this.confirmText, actions);

    this.status = text("p", "takeover-dialog__status", "");
    this.status.setAttribute("role", "status");
    this.status.setAttribute("aria-live", "polite");
    this.status.hidden = true;

    this.popup.setContent(this.lead, warning, lostBlock, this.freeNote, this.priceLine, this.cost, this.choice, this.confirm, this.status);
    this.setStep("choose");
  }

  mount(container: HTMLElement): this {
    this.popup.mount(container);
    return this;
  }

  close(): void {
    this.popup.close();
  }

  /** The step shown, for the tests. */
  get currentStep(): Step {
    return this.step;
  }

  /** "(240, 208)". */
  private get place(): string {
    const { col, row } = this.options.cell;
    return `(${col}, ${row})`;
  }

  /** Both prices against what the player holds now, and which they can pay. */
  private drawPrice(): void {
    if (this.freeUntil !== null) {
      this.freeNote.replaceChildren(
        text("p", "relocate-dialog__free-title", RELOCATE_TEXT.free),
        text("p", "relocate-dialog__free-until", freeMoveText(this.freeUntil)),
      );
      this.shortNote.hidden = true;
      this.shinyOption.hidden = true;
      this.payButton.textContent = RELOCATE_TEXT.useFree;
      this.payButton.disabled = false;
      return;
    }
    const held = this.options.held();
    const { resources: price, shiny: shinyPrice } = this.price;
    const short = held ? shortOf(held, price) : [];
    this.priceLine.textContent = `Price: ${formatShort(price)} of each resource, or ${movePriceText(shinyPrice, "shiny")}.`;
    this.cost.replaceChildren(
      ...RESOURCE_KEYS.map((key) => {
        const item = document.createElement("li");
        item.classList.toggle("relocate-dialog__tile--short", short.includes(key));
        item.append(resourceAmount(key, price));
        if (held) item.append(text("span", "relocate-dialog__held", `Have ${formatAmount(Number(held[key] ?? 0))}`));
        return item;
      }),
    );
    const storage = this.options.storage();
    if (!held) this.shortNote.textContent = RELOCATE_TEXT.noPool;
    else if (storageTooSmall(held, price, storage)) this.shortNote.textContent = storageBelowText("The move", price, storage);
    else this.shortNote.textContent = `Not enough ${namesOf(short.map((key) => RESOURCE_NAMES[key]))}.`;
    this.shortNote.hidden = held !== null && short.length === 0;
    this.payButton.textContent = `Pay ${formatShort(price)} of each`;
    this.payButton.disabled = this.coolingDown || !this.shortNote.hidden;

    // While the lock is on the balance reads 0, so the lock is said and not the 0.
    const locked = shinyLocked();
    const shiny = this.options.shiny();
    const shinyShort = shiny !== null && shiny < shinyPrice;
    this.shinyOption.hidden = false;
    this.shinyButton.textContent = `Pay ${movePriceText(shinyPrice, "shiny")}`;
    this.shinyButton.disabled = this.coolingDown || locked || shinyShort;
    this.shinyNote.textContent = locked
      ? RELOCATE_TEXT.shinyLocked
      : shiny === null
        ? ""
        : `${shinyShort ? "Not enough Shiny. " : ""}You have ${formatAmount(shiny)}.`;
    this.shinyNote.classList.toggle("takeover-dialog__short", !locked && shinyShort);
  }

  private askConfirm(payment: MovePayment): void {
    this.payment = payment;
    const lost = countsList(this.options.lost).reduce((sum, row) => sum + row.count, 0);
    this.confirmText.textContent =
      `Move your main yard to ${this.place} ${this.freeUntil === null ? `for ${movePriceText(this.price[payment], payment)}` : "with your free move"}? This outpost and its buildings are destroyed` +
      (lost > 0 ? `, and its ${lost} monsters are lost.` : ".");
    this.status.hidden = true;
    this.setStep("confirm");
  }

  private async go(): Promise<void> {
    if (this.step !== "confirm") return;
    this.setStep("busy");
    this.showStatus(RELOCATE_TEXT.busy, false);
    let answer: RelocateResponse;
    try {
      answer = await this.options.move(this.payment, this.freeUntil === null ? this.price[this.payment] : 0);
    } catch (caught) {
      const price = newPriceOf(caught);
      if (price !== undefined) {
        // A free move that ran out or was used meanwhile is refused with the normal price.
        this.price = { ...this.price, [this.payment]: price };
        this.freeUntil = null;
      }
      this.showStatus(failureText(caught), true);
      this.setStep("choose");
      return;
    }
    if (typeof answer.cantMoveTill === "number") {
      const now = typeof answer.currenttime === "number" ? answer.currenttime : this.now();
      this.coolingDown = true;
      if (this.freeUntil !== null) {
        // The server has no free move left for them: used in another window.
        this.freeUntil = null;
      }
      this.showStatus(cooldownText(answer.cantMoveTill, now), true);
      this.setStep("choose");
      return;
    }
    this.close();
    const coords = answer.coords;
    this.options.onMoved(Array.isArray(coords) && coords.length === 2 ? [coords[0], coords[1]] : null);
  }

  private setStep(step: Step): void {
    this.step = step;
    this.choice.hidden = step !== "choose";
    this.confirm.hidden = step === "choose";
    // The question names the spot and the price again, so the rest steps aside for it.
    this.lead.hidden = step !== "choose";
    const free = this.freeUntil !== null;
    this.freeNote.hidden = step !== "choose" || !free;
    this.priceLine.hidden = step !== "choose" || free;
    this.cost.hidden = step !== "choose" || free;
    this.confirmButton.disabled = step === "busy";
    this.backButton.disabled = step === "busy";
    if (step === "choose") this.drawPrice();
    if (step === "confirm") this.backButton.focus();
    else if (step === "choose") [this.payButton, this.shinyButton].find((one) => !one.disabled)?.focus();
  }

  private showStatus(message: string, failed: boolean): void {
    this.status.textContent = message;
    this.status.classList.toggle("takeover-dialog__status--failed", failed);
    this.status.hidden = false;
  }

  private now(): number {
    return (this.options.now ?? (() => Date.now() / 1000))();
  }
}

/** The new price in the server's refusal, when that is why it refused. */
const newPriceOf = (caught: unknown): number | undefined => {
  const price = caught instanceof ApiError ? (caught.details?.data as { price?: unknown } | undefined)?.price : undefined;
  return typeof price === "number" ? price : undefined;
};

/** "Twigs", "Twigs and Goo", "Twigs, Putty and Goo". */
const namesOf = (names: readonly string[]): string =>
  names.length < 2 ? (names[0] ?? "") : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;

/** Flash's `msg_err_relocate` and why. */
const failureText = (caught: unknown): string => {
  if ((caught as { name?: unknown } | null)?.name === "NetworkError") {
    return `${RELOCATE_TEXT.problem}the server could not be reached.`;
  }
  const message = caught instanceof Error && caught.message ? caught.message : "something went wrong.";
  return RELOCATE_TEXT.problem + message;
};

/** The lost monsters: a small picture, the name and how many. */
const lostList = (rows: readonly MonsterCount[]): HTMLElement => {
  const list = document.createElement("ul");
  list.className = "relocate-dialog__lost-list";
  list.setAttribute("aria-label", "Monsters lost with this outpost");
  for (const { id, count } of rows) {
    const item = document.createElement("li");
    item.className = "relocate-dialog__lost-item";
    const picture = document.createElement("img");
    showPortrait(picture, monsterPortrait(id, "icon"));
    picture.alt = "";
    picture.decoding = "async";
    item.append(
      picture,
      text("span", "relocate-dialog__lost-name", monsterName(id)),
      text("span", "relocate-dialog__lost-count", `× ${formatAmount(count)}`),
    );
    list.append(item);
  }
  return list;
};

const text = (tag: "p" | "span", className: string, content: string): HTMLElement => {
  const element = document.createElement(tag);
  element.className = className;
  element.textContent = content;
  return element;
};

/** A way to pay: its button, and the note under it. */
const option = (action: HTMLButtonElement, note: HTMLElement): HTMLElement => {
  const element = document.createElement("div");
  element.className = "takeover-dialog__option";
  element.append(action, note);
  return element;
};

const button = (label: string, className: string): HTMLButtonElement => {
  const element = document.createElement("button");
  element.type = "button";
  element.className = className;
  element.textContent = label;
  return element;
};
