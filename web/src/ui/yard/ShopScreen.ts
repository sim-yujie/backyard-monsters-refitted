import { tutTarget, TutTarget } from "@/game/guide/targets";
import { guideBus, GuideScreen } from "@/game/guide/guideBus";
import { repairActions, RepairKey, type RepairActions } from "@/api/yardRepair";
import type { YardRefusal } from "@/api/yard";
import {
  COMING_LATER,
  SHOP_SECTION_TITLES,
  ShopSection,
  shopModel,
  type RepairAllOffer,
  type ShopEffect,
  type ShopOffer,
  type WallOffer,
} from "@/game/yard/shop";
import type { YardKind } from "@/game/yard/buildingCostData";
import { PACK_LABELS, packGroups, type PackGroup, type PackOffer } from "@/game/yard/resourcePacks";
import { actionKey, YardChangeReason, type YardChange, type YardUiBinding } from "@/game/yard/YardStore";
import { formatAmount, formatCompact, formatCountdown } from "@/ui/format";
import { iconAmount } from "@/ui/gameIcon";
import { centreWindow, type CentreWindow } from "@/ui/centreWindow";
import { Panel } from "@/ui/Panel";
import { resourceAmount, resourceIcon, resourceName, type ResourceRealm } from "@/ui/resourceIcon";
import { wallTierPictureUrl } from "@/game/yard/buildButtonArt";
import { ShinyButton } from "./ShinyButton";
import { whyWrap } from "./whyBubble";
import "@/ui/styles/shop.css";

/**
 * The Shop screen (`docs/design/yard-buildings.md` §8.2, decision D15): the
 * General Store as a Shiny shop, opened from the General Store's panel and
 * from the HUD's Shiny counter.
 *
 * One list under headings, each item a card: its name, what it does, how many
 * steps are bought ("2 of 4") or how long a running one has left, and a
 * {@link ShinyButton} with the next price (tap, then tap again). An item that
 * cannot be bought now says why under the button. While something is damaged
 * a Repairs card offers Repair everything now (`FIX`, the `repair/instant`
 * route). Under Building, a Walls section sells the four wall upgrades,
 * priced from the yard's Blocks. Docked like the Monsters screen and, like it, not a modal and open
 * after every purchase. On the Inferno yard it is the Inferno's store (WP 1.17
 * items, `shop.ts` `INFERNO_SHOP_ITEMS`): its two walls, its overdrives and
 * its protection, bought for the Inferno yard with the one Shiny purse.
 *
 * What the rows say comes from `game/yard/shop.ts`; the server prices and
 * refuses every purchase itself.
 */

export interface ShopScreenOptions {
  /** The own yard. The screen exists only there. */
  readonly binding: YardUiBinding;
  /** After the player closes it. */
  readonly onClose?: () => void;
  /** The repair routes; the store's own unless a test swaps them. */
  readonly repair?: RepairActions;
}

type Tone = "good" | "bad";

/** One card's long-lived parts: its button survives every redraw, armed or not. */
interface Card {
  readonly element: HTMLElement;
  readonly meta: HTMLElement;
  /** Why the button is greyed, for a screen reader; a tap on the button shows it (`whyWrap`). */
  readonly gate: HTMLElement;
  readonly button: ShinyButton;
  /** The button's wrapper, hidden with it. */
  readonly wrap: HTMLElement;
}

/** One resource's card under Resources; its offers' buttons live in `packButtons`. */
interface PackCard {
  readonly element: HTMLElement;
  readonly meta: HTMLElement;
  readonly gate: HTMLElement;
}

/** One section's long-lived parts: the note is in the section only while it has text. */
interface Section {
  readonly element: HTMLElement;
  readonly heading: HTMLElement;
  readonly note: HTMLElement;
  readonly grid: HTMLElement;
}

const FIX_KEY = "FIX";

/** Sets `element`'s text only when it changed, so an unchanged line is not redrawn. */
const setText = (element: HTMLElement, text: string): void => {
  if (element.textContent !== text) element.textContent = text;
};

/**
 * Makes `parent`'s children exactly `wanted`, in order, moving or adding only
 * the ones out of place and removing the rest. When nothing changed it touches
 * nothing: a node taken out of the page loses focus (an armed Buy button
 * disarms on blur) and Chrome's scroll anchoring loses its place, which made
 * the list jump every second (Discord, 18 Nov).
 */
export const syncChildren = (parent: Element, wanted: readonly Element[]): void => {
  wanted.forEach((child, index) => {
    const current = parent.children[index];
    if (current !== child) parent.insertBefore(child, current ?? null);
  });
  while (parent.children.length > wanted.length) parent.lastElementChild!.remove();
};

/** "r1", "r1I": a pack card's key, one per resource and realm. */
const packCardKey = (group: PackGroup): string => `${group.resource}${group.inferno ? "I" : ""}`;

const realmOf = (group: PackGroup): ResourceRealm => (group.inferno ? "inferno" : "surface");

/** What a pack card says under its heading: held / storage. */
export const packMeta = (group: PackGroup): string => `${formatAmount(group.held)} / ${formatAmount(group.cap)}`;

/** {@link packMeta} short, for the storage bar: "552K / 60.4M". */
export const packMetaShort = (group: PackGroup): string => `${formatCompact(group.held)} / ${formatCompact(group.cap)}`;

/** The one line under a pack card when none of its offers can be bought, else null. */
export const packGate = (group: PackGroup): string | null => {
  if (group.offers.some((offer) => offer.blocked === null)) return null;
  return group.offers.find((offer) => offer.amount > 0)?.blocked ?? group.offers[0]?.blocked ?? null;
};

/** "7 days", "12 hours", "1 hour". */
export const durationText = (seconds: number): string => {
  if (seconds % 86_400 === 0) {
    const days = seconds / 86_400;
    return days === 1 ? "24 hours" : `${days} days`;
  }
  const hours = Math.round(seconds / 3_600);
  return hours === 1 ? "1 hour" : `${hours} hours`;
};

/** "24h", "7d", "1h": how long a boost lasts, beside the clock. */
export const durationShort = (seconds: number): string =>
  seconds % 86_400 === 0 && seconds > 86_400 ? `${seconds / 86_400}d` : `${Math.round(seconds / 3_600)}h`;

/**
 * The line under a card's blurb: steps bought, time left, or how long it
 * lasts. Empty for a boost that is not running: its clock chip says how long.
 */
export const offerMeta = (offer: ShopOffer, now: number): string => {
  const { item, owned, state } = offer;
  if (state.kind === "running") return `Running: ${formatCountdown(state.endsAt - now)} left`;
  if (state.kind === "soldOut") return `All ${item.prices.length} bought`;
  // A battle boost that runs: buying it again starts its full time afresh.
  if (state.endsAt !== undefined) {
    return `Running: ${formatCountdown(state.endsAt - now)} left. Buying again restarts it`;
  }
  if (owned !== null) return `${owned} of ${item.prices.length} bought`;
  if (item.stacks) return `Adds ${durationText(item.seconds)}`;
  if (item.effects) return "";
  return `Lasts ${durationText(item.seconds)}`;
};

/** The line under the Battle boosts heading: where they work, and that they do not add up. */
export const boostsNote = (kind: YardKind): string =>
  kind === "outpost"
    ? "Tower Overdrive: when this outpost is attacked. Buying again restarts it; time left is not added."
    : kind === "inferno"
      ? "Tower Overdrive: when your Inferno yard is attacked. Buying again restarts it; time left is not added."
      : "Monster boosts: in your attacks and at home. Buying again restarts it; time left is not added.";

/** The line under the Walls heading: how the price adds up. */
export const WALLS_NOTE =
  "Each Block costs 3 Shiny to reach stone, then 6 more for metal, 10 more for gold and 15 more for black diamond. Blocks still being built or upgraded are finished.";

/** {@link WALLS_NOTE} on the Inferno yard, which sells two. */
export const INFERNO_WALLS_NOTE =
  "Each Block costs 3 Shiny to reach granite, then 6 more for forged steel. Blocks still being built or upgraded are finished.";

/**
 * The number under a wall upgrade's picture, "3 Blocks"; nothing once it is
 * done (owner, desk 18 Dec 2026: "Shop wall options too wordy. Just disable
 * if no longer valid."): the greyed Buy says why on a tap ({@link wallWhy}).
 */
export const wallMeta = (offer: WallOffer): string => {
  const { blocks, state } = offer;
  if (state.kind !== "buy") return "";
  return `${formatAmount(blocks)} ${blocks === 1 ? "Block" : "Blocks"}`;
};

/** Why a wall upgrade's Buy is greyed once there is nothing left to raise. */
export const wallWhy = (offer: WallOffer): string | null =>
  offer.state.kind === "none"
    ? "No Blocks yet."
    : offer.state.kind === "reached"
      ? `All ${offer.tier.material} or better.`
      : null;

/** The line under the Protection heading: how long the yard (the Inferno's, on `kind` "inferno") is still protected. */
export const protectionText = (
  until: number | null,
  now: number,
  kind: YardKind = "main",
): string => {
  const yard = kind === "inferno" ? "Your Inferno yard" : "Your yard";
  return until === null
    ? `${yard} is not protected. Protection you buy starts now.`
    : `${yard} is protected for ${formatCountdown(until - now)}. Protection you buy is added on top.`;
};

const refusalText = (refusal: YardRefusal): string =>
  refusal.reason === "network"
    ? "Could not reach the server. Try again."
    : refusal.message || "That did not work.";

export class ShopScreen {
  readonly element: HTMLElement;

  private readonly binding: YardUiBinding;
  private readonly onClose: (() => void) | undefined;
  private readonly repair: RepairActions;
  private readonly panel: Panel;
  private readonly balance: HTMLElement;
  private readonly status: HTMLElement;
  private readonly list: HTMLElement;
  private readonly cards = new Map<string, Card>();
  /** Resources: one card per resource, and one button per offer keyed by its item (`BR21`). */
  private readonly packCards = new Map<string, PackCard>();
  private readonly packButtons = new Map<string, ShinyButton>();
  /** Each section's heading, note and grid, made once and updated in place. */
  private readonly sections = new Map<string, Section>();
  /** Each card's list item in its section's grid, made once with the card. */
  private readonly items = new WeakMap<HTMLElement, HTMLLIElement>();
  /** The "Coming later" cards never change, so they are drawn once. */
  private laterCards: HTMLElement[] | null = null;
  private balanceText = "";
  private readonly unsubscribe: () => void;

  private opened = false;
  private destroyed = false;
  /** Opened for Repair Now (the damaged buildings window): the Repairs card leads the list until it closes. */
  private repairsFirst = false;

  /** Its place in the middle of the screen, one window at a time (`ui/centreWindow.ts`). */
  private readonly centre: CentreWindow;

  constructor(options: ShopScreenOptions) {
    this.binding = options.binding;
    this.onClose = options.onClose;
    this.repair = options.repair ?? repairActions(options.binding.store);

    // Not Panel's own close, which removes the element for good: the screen
    // opens and closes many times over one yard.
    // `kit`: the junkyard kit's patchwork and plates (kit.css; owner, desk
    // hatch-layout1, 18 Dec 2026: the Hatchery's layout rolled out).
    this.panel = new Panel({ title: "Shop", className: "shop-screen kit", closable: false });
    this.element = this.panel.element;
    this.centre = centreWindow(this.element, () => this.close());
    this.element.hidden = true;
    this.element.setAttribute("role", "region");
    this.element.addEventListener("keydown", (event) => {
      if (event.key === "Escape" && !event.defaultPrevented) {
        event.stopPropagation();
        this.close();
      }
    });

    this.balance = document.createElement("span");
    this.balance.className = "shop-screen__balance";
    const close = document.createElement("button");
    close.type = "button";
    close.className = "btn btn--ghost btn--icon shop-screen__close";
    close.setAttribute("aria-label", "Close Shop");
    close.textContent = "×";
    close.addEventListener("click", () => this.close());
    this.panel.titlebar.append(this.balance, close);

    this.status = document.createElement("p");
    this.status.className = "shop-status";
    this.status.setAttribute("role", "status");
    this.status.hidden = true;

    this.list = document.createElement("div");
    this.list.className = "shop-list";

    this.panel.setContent(this.status, this.list);
    this.unsubscribe = this.binding.store.subscribe((change) => this.onChange(change));
  }

  get isOpen(): boolean {
    return this.opened;
  }

  mount(container: HTMLElement): this {
    container.append(this.element);
    return this;
  }

  /**
   * Opens it. With "repairs" the list scrolls to the Repairs card and its
   * button has the focus (Repair Now in the damaged buildings window, as
   * Flash's `STORE.ShowB(3, 1, ["FIX"])` opened the store on `FIX`); with
   * nothing damaged there is no such card and it opens at the top.
   */
  open(section?: "repairs"): void {
    if (this.destroyed) return;
    const wasOpen = this.opened;
    this.opened = true;
    this.repairsFirst = section === "repairs";
    this.element.hidden = false;
    this.centre.opened();
    this.render();
    const card = section ? this.list.querySelector<HTMLElement>(`[data-section="${section}"]`) : null;
    if (card) {
      card.scrollIntoView?.({ block: "start" });
      card.querySelector<HTMLElement>("button:not([disabled])")?.focus({ preventScroll: true });
    } else if (!wasOpen) this.element.querySelector<HTMLElement>(".shop-screen__close")?.focus();
    if (!wasOpen) guideBus.emit("screen", { id: GuideScreen.SHOP, root: this.element, header: this.panel.titlebar });
  }

  close(): void {
    if (!this.opened) return;
    this.opened = false;
    this.repairsFirst = false;
    this.element.hidden = true;
    this.centre.closed();
    this.setStatus(null);
    for (const card of this.cards.values()) card.button.setBusy(false);
    for (const button of this.packButtons.values()) button.setBusy(false);
    this.onClose?.();
  }

  /** Once a second, from the scene: the running items count down. */
  tick(): void {
    if (this.opened) this.render();
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    this.unsubscribe();
    for (const card of this.cards.values()) card.button.destroy();
    this.cards.clear();
    for (const button of this.packButtons.values()) button.destroy();
    this.packButtons.clear();
    this.packCards.clear();
    this.element.remove();
  }

  /* ── Drawing ────────────────────────────────────────────────────────── */

  private onChange(change: YardChange): void {
    if (!this.opened) return;
    if (change.reason === YardChangeReason.PENDING) {
      this.syncPending();
      return;
    }
    this.render();
  }

  private render(): void {
    const store = this.binding.store;
    const model = shopModel(store);
    const now = store.now();

    const balance = formatAmount(store.credits);
    if (balance !== this.balanceText) {
      this.balanceText = balance;
      this.balance.replaceChildren(resourceAmount("shiny", balance));
      this.balance.title = `Shiny: ${balance}`;
    }

    // The same sections, grids and cards every time, updated in place
    // (`section`, `syncChildren`): the once-a-second tick moves no node.
    const sections: HTMLElement[] = [];
    for (const section of Object.values(ShopSection)) {
      const offers = model.offers.filter((offer) => offer.item.section === section);
      if (offers.length === 0) continue;
      sections.push(
        this.section(
          section,
          SHOP_SECTION_TITLES[section],
          offers.map((offer) => this.offerCard(offer, now)),
          section === ShopSection.PROTECTION
            ? protectionText(model.protectedUntil, now, store.kind)
            : section === ShopSection.BOOSTS
              ? boostsNote(store.kind)
              : null,
        ),
      );
      if (section === ShopSection.BUILDING) {
        const note = store.kind === "inferno" ? INFERNO_WALLS_NOTE : WALLS_NOTE;
        sections.push(this.section("walls", "Walls", model.walls.map((offer) => this.wallCard(offer)), note));
        sections.push(...this.resourcesSection());
      }
    }
    // An outpost's list may have no Building section; Resources still shows.
    if (!sections.some((one) => one.dataset["section"] === "resources")) {
      sections.splice(Math.min(1, sections.length), 0, ...this.resourcesSection());
    }
    if (model.repair) {
      const repairs = this.section("repairs", "Repairs", [this.repairCard(model.repair)]);
      // Opened for Repair Now: first, so the player lands on it (sol r3).
      if (this.repairsFirst) sections.unshift(repairs);
      else sections.push(repairs);
    }
    // Flash's Inferno store never listed the Shiny decorations.
    if (store.kind !== "inferno" && COMING_LATER.length > 0) {
      this.laterCards ??= COMING_LATER.map((one) =>
        this.laterCard(one.items[0] ?? one.name, one.name, one.blurb),
      );
      const note = "Not sold yet: this game does not do what they did.";
      sections.push(this.section("later", "Coming later", this.laterCards, note));
    }
    syncChildren(this.list, sections);
    this.syncPending();
  }

  /** Flash's Resources tab (`STORE.as:198-330`, issue #393): three offers per resource, or nothing. */
  private resourcesSection(): HTMLElement[] {
    const groups = packGroups(this.binding.store);
    return groups.length > 0 ? [this.section("resources", "Resources", groups.map((group) => this.packCard(group)))] : [];
  }

  /**
   * Section `id` with its heading, note (when there is one) and `cards`, in
   * that order. Made once and reused: a redraw only changes text that changed
   * and moves a node only when the cards or their order changed.
   */
  private section(
    id: string,
    title: string,
    cards: readonly HTMLElement[],
    note: string | null = null,
  ): HTMLElement {
    let section = this.sections.get(id);
    if (!section) {
      const element = document.createElement("section");
      element.className = "shop-section";
      element.dataset["section"] = id;
      // `shop-protection`, … for Bob's tips (issue #227).
      tutTarget(element, `shop-${id}`);
      const heading = document.createElement("h3");
      heading.className = "shop-section__title";
      heading.id = `shop-section-${id}`;
      element.setAttribute("aria-labelledby", heading.id);
      const line = document.createElement("p");
      line.className = "shop-section__note";
      const grid = document.createElement("ul");
      grid.className = "shop-grid";
      section = { element, heading, note: line, grid };
      this.sections.set(id, section);
    }
    setText(section.heading, title);
    if (note) setText(section.note, note);
    // One line per window at most, and only one the player acts on (rule 9,
    // notes/decisions/window-layout.md): how long the yard is protected. The
    // walls' pricing and the boosts' small print stay for a screen reader.
    section.note.classList.toggle("u-visually-hidden", id !== "protection");
    const { heading, grid } = section;
    syncChildren(section.element, note ? [heading, section.note, grid] : [heading, grid]);
    syncChildren(grid, cards.map((card) => this.item(card)));
    return section.element;
  }

  /** The list item that holds `card` in its grid, made with the card's first draw. */
  private item(card: HTMLElement): HTMLLIElement {
    let item = this.items.get(card);
    if (!item) {
      item = document.createElement("li");
      item.append(card);
      this.items.set(card, item);
    }
    return item;
  }

  /** A held-back item: its name and what it will do, no price, no button. */
  private laterCard(key: string, name: string, blurb: string): HTMLElement {
    const element = document.createElement("article");
    element.className = "shop-card shop-card--later";
    element.dataset["item"] = key;
    element.dataset["state"] = "later";
    const title = document.createElement("h4");
    title.className = "shop-card__name";
    title.textContent = name;
    const text = document.createElement("p");
    text.className = "shop-card__blurb";
    text.textContent = blurb;
    const meta = document.createElement("p");
    meta.className = "shop-card__meta";
    // The section's heading already says "Coming later" (never repeat a fact).
    element.append(title, text);
    return element;
  }

  private offerCard(offer: ShopOffer, now: number): HTMLElement {
    const { item, state } = offer;
    const card = this.card(item.item, item.name, item.blurb, "Buy", () => void this.buy(item.item, item.name), true);
    // Once: its chips never change.
    if (item.effects && card.element.dataset["effects"] === undefined) {
      this.drawEffects(card, item.blurb, item.effects, item.seconds);
    }
    setText(card.meta, offerMeta(offer, now));
    // "Lasts 7 days" under a blurb that already says "the next 7 days": said once.
    const repeats = card.meta.textContent === `Lasts ${durationText(item.seconds)}` && item.blurb.includes(durationText(item.seconds));
    card.meta.hidden = card.meta.textContent === "" || repeats;
    card.element.dataset["state"] = state.kind;
    // A running battle boost glows (`shop-card--boosted`) while it stays on sale.
    card.element.classList.toggle("shop-card--boosted", state.kind === "buy" && state.endsAt !== undefined);
    if (item.item === "BEW") tutTarget(card.element, TutTarget.SHOP_WORKERS);

    if (state.kind === "buy") {
      card.button.element.hidden = false;
      card.button.setPrice(state.price);
      card.button.setBlocked(state.blocked);
      setText(card.gate, state.blocked ?? "");
      card.gate.hidden = state.blocked === null;
    } else {
      card.button.element.hidden = true;
      card.button.setBlocked(state.kind === "running" ? "Already running." : "Sold out.");
      card.gate.hidden = true;
    }
    card.wrap.hidden = card.button.element.hidden;
    return card.element;
  }

  private wallCard(offer: WallOffer): HTMLElement {
    const { tier, state } = offer;
    const blurb = `Every lower Block becomes ${tier.material}, healed to full.`;
    const card = this.card(tier.item, tier.name, blurb, "Buy", () => void this.buy(tier.item, tier.name), true);
    // Once: the Block's own picture in place of the sentence, which stays
    // for a screen reader and on hover (owner, desk 18 Dec 2026: too wordy).
    if (card.element.dataset["wall"] === undefined) this.drawWall(card, blurb, offer);
    setText(card.meta, wallMeta(offer));
    card.meta.hidden = card.meta.textContent === "";
    card.element.dataset["state"] = state.kind;
    // Never hidden: a tier there is nothing left to raise to is simply
    // greyed, and a tap on it says why ("All stone or better.").
    card.button.element.hidden = false;
    card.wrap.hidden = false;
    card.button.element.classList.toggle("shop-card__buy--done", state.kind !== "buy");
    if (state.kind === "buy") {
      card.button.setPrice(state.price);
      card.button.setBlocked(state.blocked);
      setText(card.gate, state.blocked ?? "");
      card.gate.hidden = state.blocked === null;
    } else {
      const why = wallWhy(offer);
      card.button.setBlocked(why);
      setText(card.gate, why ?? "");
      card.gate.hidden = why === null;
    }
    return card.element;
  }

  /** A wall card's picture: the Block in the tier's material, beside the name. */
  private drawWall(card: Card, blurb: string, offer: WallOffer): void {
    const text = card.element.querySelector<HTMLElement>(".shop-card__blurb");
    if (!text) return;
    card.element.dataset["wall"] = String(offer.tier.tier);
    card.element.classList.add("shop-card--wall");
    const picture = document.createElement("img");
    picture.className = "shop-card__wall";
    picture.src = wallTierPictureUrl(offer.tier.tier, offer.tier.item.endsWith("I"));
    picture.alt = "";
    picture.decoding = "async";
    picture.title = blurb;
    const spoken = document.createElement("span");
    spoken.className = "u-visually-hidden";
    spoken.textContent = blurb;
    text.replaceChildren(spoken);
    // The picture leads the card, the name and the count beside it.
    card.element.prepend(picture);
  }

  /**
   * A boost's effect in place of its sentence (the text cut, 28 Oct): each
   * effect's painted icon and number, then the clock and how long it lasts,
   * "[claw] +25%  [clock] 24h". The sentence stays as the hover and for a
   * screen reader, which hears it once instead of the chips.
   */
  private drawEffects(card: Card, blurb: string, effects: readonly ShopEffect[], seconds: number): void {
    const text = card.element.querySelector<HTMLElement>(".shop-card__blurb");
    if (!text) return;
    card.element.dataset["effects"] = "";
    const spoken = document.createElement("span");
    spoken.className = "u-visually-hidden";
    spoken.textContent = blurb;
    const chips = document.createElement("span");
    chips.className = "shop-card__effects";
    chips.setAttribute("aria-hidden", "true");
    chips.append(
      ...effects.map((effect) => iconAmount(effect.icon, effect.amount, { label: effect.label, chip: true, size: 24 })),
      iconAmount("time", durationShort(seconds), { label: `Lasts ${durationText(seconds)}`, chip: true, size: 24 }),
    );
    text.title = blurb;
    text.replaceChildren(spoken, chips);
  }

  /**
   * After a spend: the button was disabled while its request ran, which drops
   * focus to the page. It goes back to the button, or to the close button
   * when the item has none now (running, sold out, nothing left to repair),
   * so Escape and the keyboard still reach the Shop.
   */
  private restoreFocus(key: string): void {
    if (!this.opened) return;
    const button = (this.cards.get(key)?.button ?? this.packButtons.get(key))?.element;
    // The player has already moved on. The list keeps its nodes now, so a
    // browser may still count the hidden or disabled button itself as focused.
    const active = document.activeElement;
    if (active && active !== document.body && active !== button) return;
    const target =
      button && button.isConnected && !button.hidden && !button.disabled
        ? button
        : this.element.querySelector<HTMLElement>(".shop-screen__close");
    target?.focus();
  }

  /**
   * One resource's card: its icon and name, held / storage, and the three
   * offers (+10%, +50%, Fill) as Shiny buttons, each with the amount it
   * brings under its label. Made once per resource and reused.
   */
  private packCard(group: PackGroup): HTMLElement {
    const key = packCardKey(group);
    const realm = realmOf(group);
    let card = this.packCards.get(key);
    if (!card) {
      const element = document.createElement("article");
      element.className = "shop-card shop-card--pack";
      element.dataset["pack"] = key;
      const title = document.createElement("h4");
      title.className = "shop-card__name shop-card__name--pack";
      title.append(resourceIcon(group.resource, { decorative: true, realm }), resourceName(group.resource, realm));
      const meta = document.createElement("p");
      meta.className = "shop-card__meta";
      const packs = document.createElement("div");
      packs.className = "shop-card__packs";
      for (const offer of group.offers) packs.append(whyWrap(this.packButton(group, offer).element, "shop-card__pack-wrap"));
      // Why every offer is greyed ("No room."), for a screen reader: a tap on
      // a greyed offer says it in a bubble (rule 7, window-layout.md).
      const gate = document.createElement("p");
      gate.className = "shop-card__gate u-visually-hidden";
      gate.hidden = true;
      element.append(title, meta, packs, gate);
      card = { element, meta, gate };
      this.packCards.set(key, card);
    }
    // Short numbers on the bar, so a phone's card fits them; the hover says them in full.
    setText(card.meta, packMetaShort(group));
    // Held / storage as numbers on a bar (shop.css), as the health bar.
    const full = group.cap > 0 ? Math.min(100, Math.max(0, (group.held / group.cap) * 100)) : 0;
    card.meta.style.setProperty("--fill", `${full.toFixed(1)}%`);
    card.meta.title = `${resourceName(group.resource, realm)}: ${formatAmount(group.held)} of ${formatAmount(group.cap)}`;
    for (const offer of group.offers) {
      const button = this.packButton(group, offer);
      button.setPrice(offer.price);
      button.setNote(offer.amount > 0 ? [`+${formatCompact(offer.amount)}`] : null);
      button.setBlocked(offer.blocked);
    }
    const reason = packGate(group);
    setText(card.gate, reason ?? "");
    card.gate.hidden = reason === null;
    card.element.dataset["state"] = reason === null ? "buy" : "blocked";
    return card.element;
  }

  private packButton(group: PackGroup, offer: PackOffer): ShinyButton {
    const existing = this.packButtons.get(offer.item);
    if (existing) return existing;
    const name = resourceName(group.resource, realmOf(group));
    const button = new ShinyButton({
      label: PACK_LABELS[offer.size],
      what: name,
      spell: formatAmount,
      onSpend: () => void this.buyPack(offer.item),
      className: "shop-card__pack",
    });
    button.element.dataset["item"] = offer.item;
    this.packButtons.set(offer.item, button);
    return button;
  }

  private repairCard(offer: RepairAllOffer): HTMLElement {
    // Repairs already running heal by themselves within the hour: this only
    // finishes them sooner (sol r2, after the damaged buildings window's Repair Now).
    const count = `${offer.count} damaged ${offer.count === 1 ? "building" : "buildings"}${
      offer.repairing > 0 ? `, ${offer.repairing} already repairing` : ""
    }`;
    const card = this.card(
      FIX_KEY,
      "Repair everything now",
      "Every damaged building back to full health at once.",
      "Repair now",
      () => void this.repairNow(),
    );
    setText(card.meta, count);
    // The title and the button already say what it does (never repeat a fact).
    card.element.querySelector<HTMLElement>(".shop-card__blurb")!.hidden = true;
    card.element.dataset["state"] = "buy";
    card.button.element.hidden = false;
    card.button.setPrice(offer.price);
    card.button.setBlocked(offer.blocked);
    setText(card.gate, offer.blocked ?? "");
    card.gate.hidden = offer.blocked === null;
    return card.element;
  }

  /**
   * The card for `key`, made once and reused so its button keeps its armed
   * state and focus. `named` puts the card's name in the button's accessible
   * name, for a label ("Buy") every card shares.
   */
  private card(
    key: string,
    name: string,
    blurb: string,
    label: string,
    onSpend: () => void,
    named = false,
  ): Card {
    const existing = this.cards.get(key);
    if (existing) return existing;

    const element = document.createElement("article");
    element.className = "shop-card";
    element.dataset["item"] = key;
    const title = document.createElement("h4");
    title.className = "shop-card__name";
    title.textContent = name;
    const text = document.createElement("p");
    text.className = "shop-card__blurb";
    text.textContent = blurb;
    const meta = document.createElement("p");
    meta.className = "shop-card__meta";
    // Why the button is greyed, for a screen reader; a tap on the greyed
    // button says it in a bubble, so no line under it (rule 7, window-layout.md).
    const gate = document.createElement("p");
    gate.className = "shop-card__gate u-visually-hidden";
    gate.hidden = true;
    const button = new ShinyButton({
      label,
      ...(named ? { what: name } : {}),
      spell: formatAmount,
      onSpend,
      className: "shop-card__buy",
    });
    const wrap = whyWrap(button.element, "shop-card__buy-wrap");
    element.append(title, text, meta, wrap, gate);

    const card: Card = { element, meta, gate, button, wrap };
    this.cards.set(key, card);
    return card;
  }

  private syncPending(): void {
    const store = this.binding.store;
    for (const [key, card] of this.cards) {
      card.button.setBusy(store.isRunning(key === FIX_KEY ? RepairKey.NOW : actionKey("buy", key)));
    }
    for (const [item, button] of this.packButtons) button.setBusy(store.isRunning(actionKey("buy", item)));
  }

  /* ── Actions ────────────────────────────────────────────────────────── */

  private async buy(item: string, name: string): Promise<void> {
    const result = await this.binding.store.buy(item);
    if (this.destroyed) return;
    if (result.ok) {
      const blocks = result.report.blocks;
      const what =
        blocks === undefined ? `${name} bought: ` : `${name}: ${formatAmount(blocks)} ${blocks === 1 ? "Block" : "Blocks"} raised, `;
      this.setStatus("good", [what, resourceAmount("shiny", result.report.credits), " spent."]);
    } else {
      this.setStatus("bad", [refusalText(result.refusal)]);
    }
    if (this.opened) this.render();
    this.restoreFocus(item);
  }

  /**
   * Buys one offer at the price the player saw: the server refuses
   * (`priceChanged`) rather than charge more, and funds the amount it works
   * out itself.
   */
  private async buyPack(item: string): Promise<void> {
    const store = this.binding.store;
    const offer = packGroups(store)
      .flatMap((group) => group.offers)
      .find((one) => one.item === item);
    if (!offer) return;
    const result = await store.buy(item, offer.price);
    if (this.destroyed) return;
    if (result.ok) {
      const { resource, amount, inferno, credits } = result.report;
      const realm: ResourceRealm = inferno || store.kind === "inferno" ? "inferno" : "surface";
      this.setStatus("good", [
        resource && amount !== undefined ? resourceAmount(resource, amount, { realm, change: "gain" }) : "Bought",
        " for ",
        resourceAmount("shiny", credits),
      ]);
    } else {
      this.setStatus("bad", [refusalText(result.refusal)]);
    }
    if (this.opened) this.render();
    this.restoreFocus(item);
  }

  private async repairNow(): Promise<void> {
    const result = await this.repair.now();
    if (this.destroyed) return;
    if (result.ok) {
      const count = result.report.repaired.length;
      this.setStatus("good", [
        `${count} ${count === 1 ? "building" : "buildings"} repaired: `,
        resourceAmount("shiny", result.report.credits),
        " spent.",
      ]);
    } else {
      this.setStatus("bad", [refusalText(result.refusal)]);
    }
    if (this.opened) this.render();
    this.restoreFocus(FIX_KEY);
  }

  private setStatus(tone: Tone | null, content: readonly (Node | string)[] = []): void {
    this.status.hidden = tone === null;
    this.status.className = tone ? `shop-status shop-status--${tone}` : "shop-status";
    this.status.replaceChildren(...content);
  }
}
