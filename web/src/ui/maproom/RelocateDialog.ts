import type { RelocateResponse } from "@/api/maproom";
import type { OffsetCell } from "@/game/HexGrid";
import { ApiError } from "@/api/http";
import { RELOCATE_TEXT, cooldownText, countsList, shortOf, type MonsterCount } from "@/game/maproom/moveYards";
import {
  OWN_MOVE_BASE,
  movePriceReason,
  movePriceText,
  ownMovePrice,
  storageBelowText,
  storageTooSmall,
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
 * The price is 30,000,000 of each resource plus 1% for every outpost the
 * player owns, in resources only (Beta 13, `game/maproom/rules/movePrice.ts`).
 * Each resource shows the price and what the player holds, a short one in
 * red; when their storage cannot hold the price, the note says so. Paying is followed by a confirm that names the price again, since the
 * move cannot be undone.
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
  /** How many outposts the player owns, this one included. */
  readonly outposts: number;
  /** What the player holds now; null when it is not known. */
  readonly held: () => Readonly<Record<string, number | undefined>> | null;
  /** The most of each resource the player can store; 0 when it is not known. */
  readonly storage: () => number;
  /** Moves the main yard here at the price shown, of each resource; rejects with the server's refusal. */
  readonly move: (price: number) => Promise<RelocateResponse>;
  /** The main yard is here now. The dialog has closed itself by then. */
  readonly onMoved: (coords: readonly [number, number] | null) => void;
  /** Local unix seconds, for the cooldown. */
  readonly now?: () => number;
}

type Step = "choose" | "confirm" | "busy";

export class RelocateDialog {
  readonly popup: Popup;

  private readonly options: RelocateDialogOptions;
  private readonly lead: HTMLElement;
  private readonly reason: HTMLElement;
  private readonly cost: HTMLElement;
  private readonly choice: HTMLElement;
  private readonly confirm: HTMLElement;
  private readonly confirmText: HTMLElement;
  private readonly confirmButton: HTMLButtonElement;
  private readonly backButton: HTMLButtonElement;
  private readonly payButton: HTMLButtonElement;
  private readonly shortNote: HTMLElement;
  private readonly status: HTMLElement;
  private price: number;
  private step: Step = "choose";
  /** Set once the server has said the day's cooldown runs: no button moves until then. */
  private coolingDown = false;

  constructor(options: RelocateDialogOptions) {
    this.options = options;
    this.price = ownMovePrice(options.outposts);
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
    this.reason = text("p", "relocate-dialog__reason", "");

    this.payButton = button("", "btn btn--primary relocate-dialog__pay");
    this.payButton.addEventListener("click", () => this.askConfirm());
    this.shortNote = text("p", "takeover-dialog__note takeover-dialog__short", "");
    this.choice = document.createElement("div");
    this.choice.className = "relocate-dialog__choice";
    this.choice.append(this.shortNote, this.payButton);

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

    this.popup.setContent(this.lead, warning, lostBlock, this.reason, this.cost, this.choice, this.confirm, this.status);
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

  /** The price against what the player holds now, and whether they can pay it. */
  private drawPrice(): void {
    const held = this.options.held();
    const short = held ? shortOf(held, this.price) : [];
    this.reason.textContent = `Price: ${movePriceReason(OWN_MOVE_BASE, this.price)}.`;
    this.cost.replaceChildren(
      ...RESOURCE_KEYS.map((key) => {
        const item = document.createElement("li");
        item.classList.toggle("relocate-dialog__tile--short", short.includes(key));
        item.append(resourceAmount(key, this.price));
        if (held) item.append(text("span", "relocate-dialog__held", `Have ${formatAmount(Number(held[key] ?? 0))}`));
        return item;
      }),
    );
    const storage = this.options.storage();
    if (!held) this.shortNote.textContent = RELOCATE_TEXT.noPool;
    else if (storageTooSmall(held, this.price, storage)) this.shortNote.textContent = storageBelowText("The move", this.price, storage);
    else this.shortNote.textContent = `Not enough ${namesOf(short.map((key) => RESOURCE_NAMES[key]))}.`;
    this.shortNote.hidden = held !== null && short.length === 0;
    this.payButton.textContent = `Pay ${formatShort(this.price)} of each`;
    this.payButton.disabled = this.coolingDown || !this.shortNote.hidden;
  }

  private askConfirm(): void {
    const lost = countsList(this.options.lost).reduce((sum, row) => sum + row.count, 0);
    this.confirmText.textContent =
      `Move your main yard to ${this.place} for ${movePriceText(this.price)}? This outpost and its buildings are destroyed` +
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
      answer = await this.options.move(this.price);
    } catch (caught) {
      this.price = newPriceOf(caught) ?? this.price;
      this.showStatus(failureText(caught), true);
      this.setStep("choose");
      return;
    }
    if (typeof answer.cantMoveTill === "number") {
      const now = typeof answer.currenttime === "number" ? answer.currenttime : this.now();
      this.coolingDown = true;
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
    this.reason.hidden = step !== "choose";
    this.cost.hidden = step !== "choose";
    this.confirmButton.disabled = step === "busy";
    this.backButton.disabled = step === "busy";
    if (step === "choose") this.drawPrice();
    if (step === "confirm") this.backButton.focus();
    else if (step === "choose" && !this.payButton.disabled) this.payButton.focus();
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

const button = (label: string, className: string): HTMLButtonElement => {
  const element = document.createElement("button");
  element.type = "button";
  element.className = className;
  element.textContent = label;
  return element;
};
