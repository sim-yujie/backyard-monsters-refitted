import { tutTarget, TutTarget } from "@/game/guide/targets";
import {
  STARTER_KIT_KEY,
  starterKitActions,
  type KitPayment,
  type StarterKitActions,
  type StarterKitReport,
} from "@/api/yardStarterKit";
import type { YardActionResult, YardUiBinding } from "@/game/yard/YardStore";
import { getEvents } from "@/api/events";
import { typeName } from "@/game/yard/planner/summary";
import {
  kitOffer,
  kitReplacesBuildings,
  kitsAtPrice,
  kitSummary,
  type KitOffer,
  type StarterKitSummary,
} from "@/game/yard/starterKits";
import { currentAllianceBonuses } from "@/game/alliance/allianceBonuses";
import { showKitPicture } from "@/game/yard/kitPictures";
import { buildPicture } from "@/game/yard/buildButtonArt";
import { gameIcon } from "@/ui/gameIcon";
import { infoKey } from "@/ui/infoKey";
import { formatAmount, formatCompact } from "@/ui/format";
import { Popup } from "@/ui/Popup";
import { PHONE_KITS_QUERY } from "@/ui/yard/kitRail";
import { costAmounts, resourceAmount, RESOURCE_NAMES } from "@/ui/resourceIcon";
import "@/ui/styles/starter-kits.css";

/** The alliance's price change on a kit's card: its shield and "-10%" (cheaper) or "+5%" (dearer). */
const allianceKitTag = (percent: number): HTMLElement => {
  const tag = document.createElement("span");
  const cheaper = percent < 0;
  tag.className = `starter-card__alliance-tag starter-card__alliance-tag--${cheaper ? "cheaper" : "dearer"}`;
  const amount = Number(Math.abs(percent).toFixed(1));
  const text = `${cheaper ? "\u2212" : "+"}${amount}%`;
  tag.title = `Your alliance: Starter Kits cost ${amount}% ${cheaper ? "less" : "more"} in resources.`;
  tag.append(gameIcon("alliance", { size: 16, decorative: true }), text);
  return tag;
};

/**
 * The outpost Starter Kit picker (outposts WP9, issue #188): Flash's
 * `popup_prefab` (`client/scripts/popup_prefab.as`) in the revamp's style.
 *
 * Three cards, Regular, Mega and Ultra, each with a picture of its layout in
 * the player's look (`kitPictures.ts`; Flash's `ui/prefab-2..4.v5.jpg`, `:23`,
 * if that is missing), what it builds, its price in twigs,
 * pebbles and putty, **Use Resources** and **Use N Shiny** (`:26-32`).
 *
 * A press never spends at once: it opens one confirmation under the cards,
 * which says what will happen and is the only place money moves.
 * - A yard holding more than its core is warned first that the kit replaces
 *   every building (`kit_warning`, `:99-112`, `:133-145`).
 * - With resources and a short pool, it offers the Shiny top-up in Flash's
 *   words (`Select`, `:173-176`), or says there is not enough Shiny.
 * - With resources otherwise, the buildings build up over time without the
 *   worker (`newmap_sk_hlp`); with Shiny they are finished at once.
 *
 * The request goes through the store's queue (`starterKitActions`), whose
 * answer redraws the yard; the picker closes on success and reports through
 * `onBought`.
 *
 * "Frontier Pass": while the player's free Regular kit for today is ready (the
 * Events answer's `mr2Welcome.kit`), the Regular card says Free and offers one
 * Free button; the server charges nothing and builds it as the resource path
 * does (prefabs, no worker).
 *
 * On a phone, upright or on its side (owner, 4 Dec 2026: "Can outpost kits be
 * side scrolling on mobile?"; neon's direction A): the cards are a row that
 * swipes sideways, one card at a time with the next one peeking in, under a
 * fixed Regular / Mega / Ultra switcher that shows which card is in view and
 * jumps to one; a press opens the confirmation in the cards' place, with the
 * kit's picture and name on it, and Back returns to that card. A computer and
 * an iPad keep the three cards side by side.
 */

export interface StarterKitPickerOptions {
  /** The own outpost. */
  readonly binding: YardUiBinding;
  /** After a kit was bought, with the server's report. */
  readonly onBought?: (report: StarterKitReport, kit: StarterKitSummary) => void;
  /** After the picker closes, bought or not. */
  readonly onClose?: () => void;
  /** Stand-in calls, under test. */
  readonly actions?: StarterKitActions;
  /** Whether the "Frontier Pass" free Regular kit is ready; the Events answer by default. */
  readonly freeKit?: () => Promise<boolean>;
}

/** The kit "Frontier Pass" gives free (Regular). */
export const FREE_KIT_ID = 1;

/** The Regular card's small label while it is free. */
export const FREE_KIT_LABEL = "Frontier Pass";

const freeKitFromEvents = (): Promise<boolean> =>
  Promise.resolve()
    .then(() => getEvents())
    .then((body) => body.mr2Welcome?.kit === true)
    .catch(() => false);

/** Flash's help line for the kits (`newmap_sk_hlp`). */
export const KITS_HELP =
  "Don't wait to level up: get a jump on the competition with an Outpost Starter Kit! Starter Kits still take time to build, but they don't need a worker.";

/** The one line shown for {@link KITS_HELP}; the whole help waits behind its "?" (window roll-out batch 8). */
export const KITS_HINT = "No worker needed";

/** `kit_warning`, in the revamp's words. */
export const KIT_WARNING =
  "A Starter Kit replaces every building on this outpost except its core. Buildings you have here now are removed without a refund.";

/** "Regular Kit" -> "Regular": the phone switcher's word for a kit. */
export const shortKitName = (name: string): string => name.replace(/\s+Kit$/i, "") || name;

/** "4× Sniper Tower L6": one line of a card's list, same types merged. */
/**
 * The notice after a kit is bought, or null. A kit bought with Shiny stands
 * ready at once, and its buildings show it (owner, 13 Nov 2026); one paid with
 * resources says its buildings are still going up.
 */
export const kitBoughtText = (
  report: Pick<StarterKitReport, "pay" | "placed">,
  kit: Pick<StarterKitSummary, "name">,
): string | null =>
  report.pay === "shiny"
    ? null
    : `${kit.name} placed: ${report.placed} buildings are building up, without your worker.`;

/** One kind of building in a kit: its type, how many, the level ("L5", "L2-3"), and the line in words. */
export interface KitContentItem {
  readonly type: number;
  readonly count: number;
  readonly level: string;
  /** "3× Sniper Tower L5". */
  readonly line: string;
}

export const contentItems = (kit: Pick<StarterKitSummary, "contents">): KitContentItem[] => {
  const byType = new Map<number, { count: number; levels: number[] }>();
  for (const [type, level, count] of kit.contents) {
    const entry = byType.get(type) ?? { count: 0, levels: [] };
    entry.count += count;
    if (!entry.levels.includes(level)) entry.levels.push(level);
    byType.set(type, entry);
  }
  return [...byType.entries()].map(([type, { count, levels }]) => {
    const low = Math.min(...levels);
    const high = Math.max(...levels);
    const level = low === high ? `L${low}` : `L${low}-${high}`;
    return { type, count, level, line: `${count}× ${typeName(type)} ${level}` };
  });
};

export const contentLines = (kit: Pick<StarterKitSummary, "contents">): string[] => contentItems(kit).map((item) => item.line);

/**
 * What is in the kit as pictures (owner, desk win-b8-1, 18 Dec 2026: "too
 * wordy ... replaced with icons? Players also dont care about building count,
 * only whats in it"): each building's picture with how many and the level; its
 * line in words for a hover and a screen reader. Monster Dominion's kit window
 * shows the same (owner, 22 Dec 2026).
 */
export const kitContentsList = (kit: Pick<StarterKitSummary, "name" | "contents">): HTMLUListElement => {
  const list = document.createElement("ul");
  list.className = "starter-card__contents";
  list.setAttribute("aria-label", `In the ${kit.name}`);
  for (const content of contentItems(kit)) {
    const item = document.createElement("li");
    item.className = "starter-card__item";
    item.title = content.line;
    item.setAttribute("aria-label", content.line);
    const art = document.createElement("img");
    art.className = "starter-card__item-art";
    art.src = buildPicture(content.type, "outpost").url;
    art.alt = "";
    art.decoding = "async";
    art.loading = "lazy";
    const many = document.createElement("span");
    many.className = "starter-card__item-count";
    many.setAttribute("aria-hidden", "true");
    many.textContent = `×${formatAmount(content.count)}`;
    const level = document.createElement("span");
    level.className = "starter-card__item-level";
    level.setAttribute("aria-hidden", "true");
    level.textContent = content.level;
    item.append(art, many, level);
    list.append(item);
  }
  return list;
};

/** "1,000,000 Twigs and 500,000 Putty": what a short pool misses, in words. */
export const shortfallText = (shortfall: KitOffer["shortfall"]): string => {
  const parts = (["r1", "r2", "r3"] as const)
    .filter((key) => shortfall[key] > 0)
    .map((key) => `${formatAmount(shortfall[key])} ${RESOURCE_NAMES[key]}`);
  return parts.length <= 1 ? (parts[0] ?? "") : `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}`;
};

interface Pending {
  readonly kit: StarterKitSummary;
  readonly pay: KitPayment;
  /** The free Regular kit. */
  readonly free: boolean;
}

export class StarterKitPicker {
  private readonly binding: YardUiBinding;
  private readonly options: StarterKitPickerOptions;
  private readonly actions: StarterKitActions;
  private readonly popup: Popup;
  private readonly cards: HTMLElement;
  private readonly confirm: HTMLElement;
  private readonly status: HTMLElement;
  private readonly unsubscribe: () => void;
  private pending: Pending | null = null;
  private sending = false;
  private closed = false;
  /** The free Regular kit is ready (known once the Events answer is in). */
  private freeKit = false;
  /** Each kit's card, kept across redraws so the row keeps its place while it swipes. */
  private readonly cardElements = new Map<number, HTMLElement>();
  /** Each kit's picture, made once (no reload and flicker on every redraw). */
  private readonly pictures = new Map<number, HTMLImageElement>();
  /** The phone's Regular / Mega / Ultra switcher over the body. */
  private readonly switcher: HTMLElement;
  private readonly switchButtons = new Map<number, HTMLButtonElement>();
  /** The kit whose card is in the middle of the row (the switcher's lit one). */
  private inView: number | null = null;
  private scrollFrame = 0;

  constructor(options: StarterKitPickerOptions) {
    this.options = options;
    this.binding = options.binding;
    this.actions = options.actions ?? starterKitActions(options.binding.store);

    this.popup = new Popup({
      title: "Outpost Starter Kits",
      // `kit win-starter`: the junkyard kit (kit.css, kit-popups.css; window
      // roll-out batch 8). The cards are `starter-card`, not `kit-card`: that
      // is the kit's own monster card (kit.css), whose painted picture used
      // to cover these cards.
      className: "kit-picker kit win-starter",
      onClose: () => this.onClosed(),
    });

    const help = document.createElement("p");
    help.className = "kit-picker__help";
    // One short line, Flash's help on a tap (owner, 18 Dec 2026: "too wordy").
    const helpWords = document.createElement("span");
    helpWords.textContent = KITS_HINT;
    const helpFull = document.createElement("span");
    helpFull.className = "u-visually-hidden";
    helpFull.textContent = KITS_HELP;
    help.append(gameIcon("time", { size: 16, decorative: true }), helpWords, infoKey(() => KITS_HELP, "Starter Kits"), helpFull);

    this.cards = document.createElement("div");
    this.cards.className = "kit-picker__cards";
    tutTarget(this.cards, TutTarget.STARTER_KITS);
    this.cards.setAttribute("role", "list");

    this.confirm = document.createElement("section");
    this.confirm.className = "kit-picker__confirm";
    this.confirm.setAttribute("aria-live", "polite");
    this.confirm.hidden = true;

    this.status = document.createElement("p");
    this.status.className = "kit-picker__status";
    this.status.setAttribute("role", "status");

    this.switcher = document.createElement("div");
    this.switcher.className = "tabs tab-row kit-picker__switcher";
    this.switcher.setAttribute("role", "group");
    this.switcher.setAttribute("aria-label", "Kits");
    for (const kit of kitsAtPrice()) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "tabs__tab kit-picker__switch";
      button.dataset["kit"] = String(kit.id);
      const label = document.createElement("span");
      label.className = "kit-picker__switch-label";
      label.textContent = shortKitName(kit.name);
      button.append(label);
      button.setAttribute("aria-label", kit.name);
      button.addEventListener("click", () => this.showKit(kit.id));
      this.switchButtons.set(kit.id, button);
      this.switcher.append(button);
    }
    this.cards.addEventListener("scroll", () => this.onRowScroll(), { passive: true });

    this.popup.setHead(this.switcher);
    this.popup.setContent(help, this.cards, this.confirm, this.status);
    this.unsubscribe = this.binding.store.subscribe(() => this.render());
    this.render();
    void (options.freeKit ?? freeKitFromEvents)().then((ready) => {
      if (!ready || this.closed) return;
      this.freeKit = true;
      this.render();
    });
  }

  /** Whether the Regular card shows Free, for the tests. */
  get showsFreeKit(): boolean {
    return this.freeKit;
  }

  get isOpen(): boolean {
    return !this.closed;
  }

  mount(modal: HTMLElement): this {
    this.popup.mount(modal);
    return this;
  }

  close(): void {
    this.popup.close();
  }

  /** Opens the confirmation for a kit and a payment, as a card's button does. */
  choose(kitId: number, pay: KitPayment): void {
    const kit = kitsAtPrice().find((one) => one.id === kitId);
    if (!kit || this.sending) return;
    this.pending = { kit, pay, free: this.isFree(kit) };
    this.inView = kit.id;
    this.status.textContent = "";
    this.render();
    // On a phone the confirmation takes the cards' place: start it at the top.
    if (this.onPhone()) this.popup.body.scrollTop = 0;
    // The button that spends, or, when it cannot (not enough Shiny), the
    // heading, so the focus still lands on the confirmation.
    const target =
      this.confirm.querySelector<HTMLElement>(".kit-picker__go:not([disabled])") ??
      this.confirm.querySelector<HTMLElement>(".kit-picker__confirm-title");
    // On a phone without scrolling the body: the confirmation opens at its top.
    target?.focus(this.onPhone() ? { preventScroll: true } : undefined);
  }

  /** The kit whose card is in view in the phone's row, for the tests. */
  get kitInView(): number | null {
    return this.inView;
  }

  /**
   * Brings a kit's card into the row's middle, as the switcher does. A
   * confirmation that is open closes first (Back), so the cards are there.
   */
  showKit(kitId: number, smooth = true): void {
    if (this.sending) return;
    if (this.pending) {
      this.pending = null;
      this.render();
    }
    this.inView = kitId;
    this.markSwitcher();
    const card = this.cardElements.get(kitId);
    if (!card || !this.onPhone()) return;
    // The card from its top: its name and picture, not where a taller card was scrolled to.
    this.popup.body.scrollTop = 0;
    const row = this.cards.getBoundingClientRect();
    const box = card.getBoundingClientRect();
    const left = this.cards.scrollLeft + box.left - row.left - (row.width - box.width) / 2;
    const reduced = typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (typeof this.cards.scrollTo === "function") {
      this.cards.scrollTo({ left: Math.max(0, left), behavior: smooth && !reduced ? "smooth" : "auto" });
    } else {
      this.cards.scrollLeft = Math.max(0, left);
    }
  }

  private onPhone(): boolean {
    return typeof matchMedia === "function" && matchMedia(PHONE_KITS_QUERY).matches;
  }

  /** The row moved: light the kit whose card is nearest its middle (once a frame). */
  private onRowScroll(): void {
    if (this.scrollFrame || typeof requestAnimationFrame !== "function") return;
    this.scrollFrame = requestAnimationFrame(() => {
      this.scrollFrame = 0;
      if (this.closed || this.pending) return;
      const row = this.cards.getBoundingClientRect();
      const middle = row.left + row.width / 2;
      let nearest: number | null = null;
      let distance = Infinity;
      for (const [id, card] of this.cardElements) {
        const box = card.getBoundingClientRect();
        const away = Math.abs(box.left + box.width / 2 - middle);
        if (away < distance) {
          distance = away;
          nearest = id;
        }
      }
      if (nearest !== null && nearest !== this.inView) {
        this.inView = nearest;
        this.markSwitcher();
      }
    });
  }

  /** The switcher lights the kit in view (or the one being confirmed); Regular wears Free while free. */
  private markSwitcher(): void {
    const lit = this.pending?.kit.id ?? this.inView ?? kitsAtPrice()[0]?.id ?? null;
    for (const [id, button] of this.switchButtons) {
      const on = id === lit;
      button.classList.toggle("tabs__tab--active", on);
      if (on) button.setAttribute("aria-current", "true");
      else button.removeAttribute("aria-current");
      // Free: a lit dot on the plate's corner (over it, so the word keeps the
      // middle), and the name says so to a screen reader.
      const free = this.freeKit && id === FREE_KIT_ID;
      let tag = button.querySelector<HTMLElement>(".kit-picker__switch-free");
      if (free && !tag) {
        tag = document.createElement("span");
        tag.className = "kit-picker__switch-free";
        tag.setAttribute("aria-hidden", "true");
        button.append(tag);
      } else if (!free) {
        tag?.remove();
      }
      const name = kitsAtPrice().find((kit) => kit.id === id)?.name ?? "";
      button.setAttribute("aria-label", free ? `${name}, free` : name);
    }
  }

  private onClosed(): void {
    if (this.closed) return;
    this.closed = true;
    if (this.scrollFrame && typeof cancelAnimationFrame === "function") cancelAnimationFrame(this.scrollFrame);
    this.unsubscribe();
    this.options.onClose?.();
  }

  private isFree(kit: StarterKitSummary): boolean {
    return this.freeKit && kit.id === FREE_KIT_ID;
  }

  private offer(kit: StarterKitSummary): KitOffer {
    const store = this.binding.store;
    return kitOffer(kit, { resources: store.resources, credits: store.credits });
  }

  private render(): void {
    if (this.closed) return;
    // Each kit keeps its card element: its insides are redrawn, so a row
    // being swiped keeps its place and its pictures (neon, p102).
    const cards = kitsAtPrice().map((kit) => {
      const fresh = this.card(kit);
      const kept = this.cardElements.get(kit.id);
      if (!kept) {
        this.cardElements.set(kit.id, fresh);
        return fresh;
      }
      kept.className = fresh.className;
      kept.replaceChildren(...fresh.childNodes);
      return kept;
    });
    const order = [...this.cards.children];
    if (order.length !== cards.length || cards.some((card, index) => order[index] !== card)) {
      this.cards.replaceChildren(...cards);
    }
    this.popup.element.classList.toggle("kit-picker--confirming", this.pending !== null);
    this.markSwitcher();
    this.renderConfirm();
  }

  private card(kit: StarterKitSummary): HTMLElement {
    const offer = this.offer(kit);
    const busy = this.sending || this.binding.store.isRunning(STARTER_KIT_KEY);
    const card = document.createElement("article");
    card.className = "starter-card";
    card.setAttribute("role", "listitem");
    card.dataset["kit"] = String(kit.id);
    if (this.pending?.kit.id === kit.id) card.classList.add("starter-card--chosen");

    let picture = this.pictures.get(kit.id);
    if (!picture) {
      picture = document.createElement("img");
      picture.className = "starter-card__picture";
      showKitPicture(picture, kit);
      picture.alt = `${kit.name}: the outpost it builds`;
      picture.decoding = "async";
      this.pictures.set(kit.id, picture);
    }

    const name = document.createElement("h3");
    name.className = "starter-card__name";
    name.textContent = kit.name;

    const list = kitContentsList(kit);

    const price = document.createElement("div");
    price.className = "starter-card__price";
    const amounts = costAmounts(kit.resources, formatCompact);
    const free = this.isFree(kit);
    if (free) {
      card.classList.add("starter-card--free");
      const tag = document.createElement("span");
      tag.className = "starter-card__free-tag";
      tag.textContent = "Free";
      const label = document.createElement("span");
      label.className = "starter-card__free-label";
      label.textContent = FREE_KIT_LABEL;
      const usual = document.createElement("s");
      usual.className = "starter-card__usual";
      if (amounts) usual.append(amounts);
      price.append(tag, label, usual);
    } else if (amounts) {
      price.append(amounts);
      // The alliance's Starter Kit price (beta 7): its shield and the change, the usual price struck through.
      const percent = currentAllianceBonuses().kitCost;
      const usualKit = kitSummary(kit.id);
      const usualAmounts = percent && usualKit ? costAmounts(usualKit.resources, formatCompact) : null;
      if (percent && usualAmounts) {
        card.classList.add("starter-card--alliance");
        price.prepend(allianceKitTag(percent));
        const usual = document.createElement("s");
        usual.className = "starter-card__usual";
        usual.append(usualAmounts);
        price.append(usual);
      }
    }

    const useResources = document.createElement("button");
    useResources.type = "button";
    useResources.className = "btn starter-card__resources";
    useResources.textContent = "Use Resources";
    useResources.title =
      offer.short > 0
        ? `You are short of ${shortfallText(offer.shortfall)}: ${formatAmount(offer.topUp)} Shiny makes up the difference.`
        : "Pay with twigs, pebbles and putty. The buildings build up over time without your worker.";
    useResources.disabled = busy;
    useResources.addEventListener("click", () => this.choose(kit.id, "resources"));

    const useShiny = document.createElement("button");
    useShiny.type = "button";
    useShiny.className = "btn btn--primary starter-card__shiny";
    // The words in their own spans: a phone on its side keeps the coin and the number only (css).
    const word = (text: string): HTMLElement => {
      const span = document.createElement("span");
      span.className = "starter-card__shiny-word";
      span.textContent = text;
      return span;
    };
    useShiny.append(word("Use "), resourceAmount("shiny", formatAmount(kit.shiny)), word(" Shiny"));
    useShiny.setAttribute("aria-label", `Use ${formatAmount(kit.shiny)} Shiny`);
    useShiny.title = offer.shinyAffordable
      ? "Every building is finished at once."
      : `You need ${formatAmount(kit.shiny - this.binding.store.credits)} more Shiny.`;
    useShiny.disabled = busy;
    useShiny.addEventListener("click", () => this.choose(kit.id, "shiny"));

    const buttons = document.createElement("div");
    buttons.className = "starter-card__buttons";
    if (free) {
      const take = document.createElement("button");
      take.type = "button";
      take.className = "btn btn--primary starter-card__free";
      take.textContent = "Free";
      take.title = "Free with the Frontier Pass. The buildings build up over time without your worker.";
      take.disabled = busy;
      take.addEventListener("click", () => this.choose(kit.id, "resources"));
      buttons.append(take);
    } else {
      buttons.append(useResources, useShiny);
    }

    card.append(picture, name, list, price, buttons);
    return card;
  }

  /** The one confirmation: what happens, what it costs, and the button that spends. */
  private renderConfirm(): void {
    const pending = this.pending;
    this.confirm.hidden = pending === null;
    if (!pending) {
      this.confirm.replaceChildren();
      return;
    }
    const { kit, pay, free } = pending;
    const offer = this.offer(kit);
    const lines: HTMLElement[] = [];
    const line = (text: string | Node, className = ""): void => {
      const paragraph = document.createElement("p");
      paragraph.className = `kit-picker__line ${className}`.trim();
      paragraph.append(text);
      lines.push(paragraph);
    };

    const heading = document.createElement("h3");
    heading.className = "kit-picker__confirm-title";
    heading.tabIndex = -1;
    heading.textContent = free
      ? `${kit.name}, free`
      : `${kit.name}, paid with ${pay === "shiny" ? "Shiny" : "resources"}`;

    // The kit's picture beside the heading, so the confirmation that takes
    // the cards' place on a phone says which kit at a glance (phone only, css).
    const thumb = document.createElement("img");
    thumb.className = "kit-picker__confirm-picture";
    showKitPicture(thumb, kit);
    thumb.alt = "";
    thumb.decoding = "async";
    const top = document.createElement("div");
    top.className = "kit-picker__confirm-top";
    top.append(thumb, heading);

    if (kitReplacesBuildings(this.binding.store.yard)) line(KIT_WARNING, "kit-picker__warning");

    let label: string;
    let blocked: string | null = null;
    let topUp: number | undefined;
    if (free) {
      line(`Free: ${FREE_KIT_LABEL}.`, "kit-picker__free");
      line("The buildings build up over time, without your worker.");
      label = "Build it free";
    } else if (pay === "shiny") {
      line(`${formatAmount(kit.shiny)} Shiny. Every building is finished at once.`);
      label = `Use ${formatAmount(kit.shiny)} Shiny`;
      if (!offer.shinyAffordable) {
        blocked = `You need ${formatAmount(kit.shiny - this.binding.store.credits)} more Shiny.`;
      }
    } else if (offer.short > 0) {
      // What is missing, as resource chips (the sentence for a screen reader); the button says the Shiny.
      const short = document.createElement("span");
      short.className = "kit-picker__short";
      short.setAttribute("aria-label", `You need an extra ${shortfallText(offer.shortfall)}.`);
      const missing = costAmounts(offer.shortfall, formatCompact);
      short.append(document.createTextNode("Short "), missing ?? "");
      line(short);
      line("Your storage pays what it holds; Shiny the rest.");
      label = `Use ${formatAmount(offer.topUp)} Shiny`;
      topUp = offer.topUp;
      if (!offer.topUpAffordable) {
        blocked = `You need ${formatAmount(offer.topUp - this.binding.store.credits)} more Shiny.`;
      }
    } else {
      const cost = document.createElement("span");
      cost.className = "kit-picker__cost";
      // Short amounts, as on the cards: 13.2M, not 13,200,000 (owner, desk, p102).
      // The full stop rides the last amount (nowrap), so it never wraps alone.
      const amounts = costAmounts(kit.resources, formatCompact);
      amounts?.lastElementChild?.append(".");
      cost.append("Costs ", amounts ?? "");
      line(cost);
      line("The buildings build up over time, without your worker.");
      label = "Build the kit";
    }
    if (blocked) line(blocked, "kit-picker__blocked");

    const go = document.createElement("button");
    go.type = "button";
    go.className = "btn btn--primary kit-picker__go";
    go.textContent = this.sending ? "Building…" : label;
    go.disabled = this.sending || blocked !== null;
    go.addEventListener("click", () => void this.buy(kit, pay, topUp, free));

    const back = document.createElement("button");
    back.type = "button";
    back.className = "btn btn--ghost kit-picker__back";
    back.textContent = "Back";
    back.disabled = this.sending;
    back.addEventListener("click", () => {
      const id = this.pending?.kit.id ?? null;
      this.pending = null;
      this.render();
      if (id === null) return;
      // Back to the card it came from, in view, with the focus on it.
      this.showKit(id, false);
      this.cardElements.get(id)?.querySelector<HTMLButtonElement>("button:not([disabled])")?.focus({ preventScroll: true });
    });

    const actions = document.createElement("div");
    actions.className = "kit-picker__actions";
    actions.append(back, go);
    this.confirm.replaceChildren(top, ...lines, actions);
  }

  private async buy(kit: StarterKitSummary, pay: KitPayment, topUp: number | undefined, free = false): Promise<void> {
    if (this.sending) return;
    this.sending = true;
    this.status.textContent = `Placing the ${kit.name}…`;
    this.status.classList.remove("kit-picker__status--error");
    this.render();
    const result: YardActionResult<StarterKitReport> = free
      ? await this.actions.buy(kit.id, pay, undefined, true)
      : await this.actions.buy(kit.id, pay, topUp);
    this.sending = false;
    if (this.closed) return;
    if (!result.ok) {
      // No longer free (today's used elsewhere, all 7 used, or the 10 days ended): show the prices again.
      if (free && result.refusal.reason === "welcomeUsed") {
        this.freeKit = false;
        this.pending = null;
      }
      this.status.textContent = result.refusal.message;
      this.status.classList.add("kit-picker__status--error");
      this.render();
      return;
    }
    this.options.onBought?.(result.report, kit);
    this.close();
  }
}
