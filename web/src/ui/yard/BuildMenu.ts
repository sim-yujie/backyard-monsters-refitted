import { tutTarget, TutTarget } from "@/game/guide/targets";
import { guideBus, GuideScreen } from "@/game/guide/guideBus";
import { guidePays } from "@/game/guide/steps";
import { buildPicture, buildPictureUrl, silhouetteUrl } from "@/game/yard/buildButtonArt";
import {
  BUILD_CATALOGUE,
  BuildCategory,
  buildOffer,
  buildOffers,
  decorationOffers,
  pageCount,
  pageOf,
  sortOffers,
  type BuildGate,
  type BuildNeed,
  type BuildOffer,
} from "@/game/yard/buildCatalogue";
import { topUpPrice } from "@/game/yard/resourcePacks";
import type { LineStage, SpotCheck } from "@/game/yard/BuildPlacement";
import type { LinePlan } from "@/game/yard/wallLine";
import { DECOR_KINDS, DecorKind } from "@/game/yard/decorShop";
import { townHallLevel, type YardKind } from "@/game/yard/buildingCosts";
import { NEED_MORE_PODS, NEED_MORE_SILOS } from "@/game/yard/storage";
import { typeName } from "@/game/yard/planner/summary";
import { nameFitEm } from "@/ui/yard/tileNameFit";
import { YardChangeReason, type YardChange, type YardUiBinding } from "@/game/yard/YardStore";
import { formatAmount, formatCountdown } from "@/ui/format";
import { gameIcon } from "@/ui/gameIcon";
import { centreWindow, type CentreWindow } from "@/ui/centreWindow";
import { Panel } from "@/ui/Panel";
import { costAmounts, resourceAmount, type ResourceRealm } from "@/ui/resourceIcon";
import { INFERNO_LOCKED_MESSAGE, purseFunds } from "@/game/yard/surfaceInferno";
import { BUILD_BLURBS, infernoBuildBlurbs } from "./buildBlurbs";
import { costFactChips } from "./costFactChips";
import { ShinyButton } from "./ShinyButton";
import { whyWrap } from "./whyBubble";
import { onCoinBalance } from "@/game/eventCoins";
import { coinAmount, coinWords } from "@/ui/events/coinUi";
import "@/ui/styles/build-menu.css";

/**
 * The Build window and the bar shown while a new building is carried (#157,
 * `docs/design/yard-buildings.md` §5.3).
 *
 * The window is the original's build popup (`BUILDINGSPOPUP.as`,
 * `BUILDINGBUTTON.as`, `BUILDINGOPTIONSPOPUP.as`) in the revamp's style: four
 * tabs, Resources, Buildings, Defensive and Decorations; ten tiles a page, five
 * across by two down, with Previous and Next; each tile the building's picture,
 * name and "2 of 3 built", a tick once the yard has all any Town Hall allows,
 * and a dark silhouette with "Unlocks at Town Hall 4" while it is not
 * unlocked. Tiles sort ready first, then locked, then all built
 * (`game/yard/buildCatalogue.ts` decides all of it; this file draws).
 *
 * Picking a tile opens its info beside the tiles (in place of them on a
 * phone): what it is for, what it needs (ticked when the yard has it), the
 * cost, the time and the worker, **Build**, and a small **Build instantly**
 * that spends Shiny. Build hands the type to the scene, which closes the
 * window and starts the placement (`game/yard/BuildPlacement.ts`).
 *
 * The Decorations tab has Flash's five sub-tabs under the four (Evil,
 * Plants, Good, Flags, Premium; `BUILDINGSPOPUP.as:104-105`), each with its
 * stored ones first and a small count of them on the sub-tab.
 *
 * Build instantly is a {@link ShinyButton}: tap, then tap again. It starts the
 * same placement, and the drop builds the building finished for the Shiny
 * shown.
 *
 * {@link PlacementBar} is the strip along the bottom while carrying: what is in
 * hand, what it costs, whether the spot is good, Cancel, and on a phone a big
 * **Build here** — a touch screen has no pointer to follow, so a tap moves the
 * building and this button puts it down.
 */

export interface BuildMenuOptions {
  /** The own yard. The window exists only there. */
  readonly binding: YardUiBinding;
  /**
   * Build was pressed: carry this type, finished for Shiny when `instant`;
   * with `topUp`, the Shiny price the player agreed to for the resources it
   * is short (Flash's `BRTOPUP`, issue #393).
   */
  readonly onPick: (type: number, instant: boolean, topUp?: number) => void;
  /** "Upgrade Town Hall": show the Town Hall. Left out, the link is not drawn. */
  readonly onTownHall?: () => void;
  /**
   * An event yard: everything finishes at once for its own resources, with no
   * workers and no Shiny.
   */
  readonly event?: true;
  /** After the player closes it. */
  readonly onClose?: () => void;
}

/** The layout that stacks the info over the tiles and carries with a Build here button. */
const PHONE_QUERY = "(max-width: 620px), (pointer: coarse)";

const isPhone = (): boolean =>
  typeof window !== "undefined" && window.matchMedia?.(PHONE_QUERY).matches === true;

/** The info over the tiles rather than beside them: a phone, or a screen too short for both (a phone on its side). */
const STACKED_QUERY = `${PHONE_QUERY}, (max-height: 500px)`;

const isStacked = (): boolean =>
  typeof window !== "undefined" && window.matchMedia?.(STACKED_QUERY).matches === true;

const SVG_NS = "http://www.w3.org/2000/svg";

/** A small line icon in the text's colour, hidden from assistive technology. */
const glyph = (paths: readonly string[], className: string, size = 16): SVGSVGElement => {
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("class", className);
  svg.setAttribute("width", String(size));
  svg.setAttribute("height", String(size));
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "2.4");
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  svg.setAttribute("aria-hidden", "true");
  for (const d of paths) {
    const path = document.createElementNS(SVG_NS, "path");
    path.setAttribute("d", d);
    svg.append(path);
  }
  return svg;
};

const TICK = ["M5 12.5l4.5 4.5L19 7.5"];
const LOCK = ["M7 11h10a2 2 0 0 1 2 2v6a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2v-6a2 2 0 0 1 2-2z", "M8 11V8a4 4 0 0 1 8 0v3"];
const CROSS = ["M7 7l10 10", "M17 7L7 17"];
const PREVIOUS = ["M15 6l-6 6 6 6"];
const NEXT = ["M9 6l6 6-6 6"];
const CLOCK = ["M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18z", "M12 7v5l3 2"];
const WORKER = ["M12 4a3.5 3.5 0 1 0 0 7a3.5 3.5 0 1 0 0-7z", "M5 20c0-3.5 3-6 7-6s7 2.5 7 6"];

/** The hall of a yard of `kind`: the Under Hall in the Inferno (WP 1.19). */
export const hallWord = (kind: YardKind = "main"): string => (kind === "inferno" ? "Under Hall" : "Town Hall");

/** The hall an offer counts by: a main-yard Inferno building's is the Under Hall (WP 6.1). */
const offerHall = (offer: Pick<BuildOffer, "inferno">, kind: YardKind): string =>
  offer.inferno ? "Under Hall" : hallWord(kind);

/** The realm an offer's price is drawn in: a main-yard Inferno building's is the Inferno's. */
const offerRealm = (offer: Pick<BuildOffer, "inferno">): ResourceRealm | undefined =>
  offer.inferno ? "inferno" : undefined;

/** "2 / 3" and the like: what a tile says under its name. */
export const tileLine = (offer: BuildOffer, kind: YardKind = "main"): string => {
  if (offer.price !== undefined) return coinWords(offer.price);
  if (offer.stored !== null) return `${offer.stored} in storage`;
  const hall = offerHall(offer, kind);
  switch (offer.status) {
    case "locked": {
      const gate = offer.gate;
      if (gate?.reason === "infernoLocked") return "Capture an Inferno base first";
      if (gate?.reason === "townHall") {
        return gate.have <= 0 ? `Needs a${/^[AEIOU]/.test(hall) ? "n" : ""} ${hall}` : `Unlocks at ${hall} ${gate.need}`;
      }
      const need = offer.needs.find((one) => !one.met);
      return need ? `Needs ${needText(need, kind, hall)}` : "Not yet";
    }
    case "maxed":
      return `${offer.owned} / ${offer.most}`;
    default:
      return builtLine(offer);
  }
};

/**
 * "2 / 3": built of allowed, the number only (owner, desk 18 Dec 2026: "Just
 * tell me how 1 / 6"); just "2 built" where nothing caps the count (the tribe
 * yard editor).
 */
const builtLine = (offer: Pick<BuildOffer, "owned" | "allowed">): string =>
  Number.isFinite(offer.allowed) ? `${offer.owned} / ${offer.allowed}` : `${offer.owned} built`;

/** {@link builtLine} in words, for a screen reader and the hover: "2 of 3 built". */
const builtWords = (offer: Pick<BuildOffer, "owned" | "allowed">): string =>
  Number.isFinite(offer.allowed) ? `${offer.owned} of ${offer.allowed} built` : `${offer.owned} built`;

/** "a Housing", "3 Hatcheries at level 2". */
const plural = (name: string): string => {
  if (/[^aeiou]y$/i.test(name)) return `${name.slice(0, -1)}ies`;
  if (/(s|x|ch|sh)$/i.test(name)) return `${name}es`;
  return `${name}s`;
};

/**
 * One line of the needs list, as words. On an outpost the core is the hall;
 * `hall` names it otherwise (the Under Hall for a main-yard Inferno building).
 */
export const needText = (need: BuildNeed, kind: YardKind = "main", hall: string = hallWord(kind)): string => {
  if (need.kind === "townHall") return kind === "outpost" ? "an Outpost core" : `${hall} level ${need.level}`;
  const name = typeName(need.type, kind);
  const which =
    need.count === 1 ? `${/^[aeiou]/i.test(name) ? "an" : "a"} ${name}` : `${need.count} ${plural(name)}`;
  return need.level > 1 ? `${which} at level ${need.level}` : which;
};

export class BuildMenu {
  readonly element: HTMLElement;

  private readonly binding: YardUiBinding;
  private readonly onPick: BuildMenuOptions["onPick"];
  private readonly onTownHall: (() => void) | undefined;
  private readonly onClose: (() => void) | undefined;
  private readonly event: BuildMenuOptions["event"];
  private readonly tabButtons = new Map<BuildCategory, HTMLButtonElement>();
  private readonly kindButtons = new Map<DecorKind, HTMLButtonElement>();
  /** The Decorations tab's sub-tabs. */
  private readonly kinds: HTMLElement;
  private readonly meta: HTMLElement;
  private readonly browse: HTMLElement;
  private readonly grid: HTMLElement;
  private readonly previous: HTMLButtonElement;
  private readonly next: HTMLButtonElement;
  private readonly pages: HTMLElement;
  private readonly legend: HTMLElement;
  private readonly info: HTMLElement;
  /** The box under the tabs that scrolls (build-menu.css `.build-menu__main`). */
  private readonly main: HTMLElement;
  private readonly unsubscribe: () => void;
  /** One Build instantly button per type, kept across redraws so an armed one survives them. */
  private readonly shiny = new Map<number, ShinyButton>();
  /** One Top up button per type, kept across redraws like Build instantly. */
  private readonly topUps = new Map<number, ShinyButton>();

  private active: BuildCategory = BuildCategory.RESOURCES;
  private page = 0;
  /** The Decorations sub-tab showing; Flash opened on Evil. */
  private kind: DecorKind = DecorKind.EVIL;
  /** The tile whose info is showing, or null for none. */
  private picked: number | null = null;
  private opened = false;
  private destroyed = false;

  /** Its place in the middle of the screen, one window at a time (`ui/centreWindow.ts`). */
  private readonly centre: CentreWindow;

  constructor(options: BuildMenuOptions) {
    this.binding = options.binding;
    this.onPick = options.onPick;
    this.onTownHall = options.onTownHall;
    this.onClose = options.onClose;
    this.event = options.event;

    // `kit`: the junkyard kit's patchwork, cards and plates (kit.css; owner,
    // desk hatch-layout1, 18 Dec 2026: the Hatchery's layout rolled out).
    const panel = new Panel({ title: "Build", className: "build-menu kit", closable: false });
    this.element = panel.element;
    this.centre = centreWindow(this.element, () => this.close());
    this.element.hidden = true;
    this.element.setAttribute("role", "region");
    this.element.addEventListener("keydown", (event) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      event.stopPropagation();
      // On a phone Escape backs out of the info first, as Back does.
      if (this.picked !== null && isStacked()) this.pick(null);
      else this.close();
    });

    this.meta = document.createElement("p");
    this.meta.className = "build-menu__meta";

    const close = document.createElement("button");
    close.type = "button";
    close.className = "btn btn--ghost btn--icon build-menu__close";
    close.setAttribute("aria-label", "Close Build");
    close.textContent = "×";
    close.addEventListener("click", () => this.close());
    panel.titlebar.append(this.meta, close);
    this.header = panel.titlebar;

    const strip = document.createElement("div");
    strip.className = "tabs monsters-tabs build-menu__tabs";
    strip.setAttribute("role", "tablist");
    strip.setAttribute("aria-label", "Building types");
    for (const category of this.categories()) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "tabs__tab monsters-tabs__tab";
      button.id = `build-tab-${category.id}`;
      tutTarget(button, `${TutTarget.BUILD_TAB}${category.id}`);
      button.setAttribute("role", "tab");
      button.setAttribute("aria-controls", "build-menu-main");
      button.textContent = category.label;
      button.addEventListener("click", () => this.open(category.id));
      strip.append(button);
      this.tabButtons.set(category.id, button);
    }
    strip.addEventListener("keydown", (event) => this.onStripKey(event));

    this.kinds = document.createElement("div");
    this.kinds.className = "build-menu__kinds";
    this.kinds.setAttribute("role", "tablist");
    this.kinds.setAttribute("aria-label", "Decoration kinds");
    for (const kind of DECOR_KINDS) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "build-menu__kind";
      button.id = `build-kind-${kind.id}`;
      button.dataset["focus"] = `kind-${kind.id}`;
      button.setAttribute("role", "tab");
      button.setAttribute("aria-controls", "build-menu-main");
      const label = document.createElement("span");
      label.className = "build-menu__kind-label";
      label.textContent = kind.label;
      const count = document.createElement("span");
      count.className = "build-menu__kind-count";
      count.setAttribute("aria-hidden", "true");
      // On the word's corner, so it stays beside it however wide the sub-tab is.
      label.append(count);
      button.append(label);
      button.addEventListener("click", () => this.openKind(kind.id));
      this.kinds.append(button);
      this.kindButtons.set(kind.id, button);
    }
    this.kinds.addEventListener("keydown", (event) => this.onKindKey(event));

    this.previous = this.pageButton("Previous page", PREVIOUS, -1);
    this.next = this.pageButton("Next page", NEXT, 1);
    tutTarget(this.next, TutTarget.BUILD_NEXT_PAGE);
    this.grid = document.createElement("ul");
    this.grid.className = "build-menu__grid";
    this.pages = document.createElement("p");
    this.pages.className = "build-menu__pages";
    const pager = document.createElement("div");
    pager.className = "build-menu__pager";
    pager.append(this.previous, this.grid, this.next, this.pages);

    this.legend = document.createElement("div");
    this.legend.className = "build-menu__legend";

    this.browse = document.createElement("div");
    this.browse.className = "build-menu__browse";
    this.browse.append(this.kinds, pager, this.legend);

    this.info = document.createElement("section");
    this.info.className = "build-info";

    const main = document.createElement("div");
    main.className = "build-menu__main";
    main.id = "build-menu-main";
    main.setAttribute("role", "tabpanel");
    main.append(this.browse, this.info);
    this.main = main;

    panel.setContent(strip, main);
    const stopYard = this.binding.store.subscribe((change) => this.onChange(change));
    // The purse and the prices' "short" marks follow the live Glimmers
    // balance, which can change outside a yard answer (an announcement's gift).
    const stopCoins = onCoinBalance(() => {
      if (this.opened && this.active === BuildCategory.DECORATIONS) this.render();
    });
    this.unsubscribe = () => {
      stopYard();
      stopCoins();
    };
  }

  /** The window's title row, for the tutorial's "?" (issue #227). */
  private header: HTMLElement | null = null;

  get isOpen(): boolean {
    return this.opened;
  }

  get activeTab(): BuildCategory {
    return this.active;
  }

  /** The Decorations sub-tab showing (or that the tab opens on). */
  get activeKind(): DecorKind {
    return this.kind;
  }

  /** The tile whose info is showing. */
  get pickedType(): number | null {
    return this.picked;
  }

  mount(container: HTMLElement): this {
    container.append(this.element);
    return this;
  }

  /**
   * Opens the window on a tab (or brings that tab forward when already open).
   * It reopens where it was left, as the original did (`BUILDINGS.as:11-15`).
   */
  open(category: BuildCategory = this.active): void {
    if (this.destroyed) return;
    const wasOpen = this.opened;
    this.opened = true;
    this.element.hidden = false;
    this.centre.opened();
    const switching = category !== this.active;
    if (switching) {
      this.active = category;
      this.page = 0;
      this.picked = null;
    }
    for (const [id, button] of this.tabButtons) {
      const current = id === category;
      button.setAttribute("aria-selected", String(current));
      button.tabIndex = current ? 0 : -1;
    }
    this.element.querySelector("#build-menu-main")?.setAttribute("aria-labelledby", `build-tab-${category}`);
    // Beside the tiles there is room to show the first one straight away.
    if (this.picked === null && !isStacked()) this.picked = this.sorted()[0]?.type ?? null;
    this.render();
    if (switching) this.toTop();
    if (!wasOpen) this.tabButtons.get(category)?.focus();
    if (!wasOpen) guideBus.emit("screen", { id: GuideScreen.BUILD, root: this.element, header: this.header });
  }

  close(): void {
    if (!this.opened) return;
    this.opened = false;
    this.element.hidden = true;
    this.centre.closed();
    this.disarm();
    // A phone reopens on the tiles, not on an info it was showing.
    if (isStacked()) this.picked = null;
    this.onClose?.();
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    this.unsubscribe();
    this.disarm();
    for (const button of this.shiny.values()) button.destroy();
    this.shiny.clear();
    for (const button of this.topUps.values()) button.destroy();
    this.topUps.clear();
    this.element.remove();
  }

  /** Shows a tile's info, or goes back to the tiles with null. */
  pick(type: number | null): void {
    if (type === this.picked) return;
    this.disarm();
    const back = this.picked;
    this.picked = type;
    this.render();
    if (type !== null) {
      if (isStacked()) this.info.querySelector<HTMLElement>(".build-info__back")?.focus();
    } else if (back !== null) {
      this.grid.querySelector<HTMLElement>(`.build-tile[data-type="${back}"]`)?.focus();
    }
  }

  /** Shows a Decorations sub-tab, from its first page. */
  openKind(kind: DecorKind): void {
    if (kind === this.kind) return;
    this.disarm();
    this.kind = kind;
    this.page = 0;
    this.picked = isStacked() ? null : (this.sorted()[0]?.type ?? null);
    this.render();
    this.toTop();
  }

  /** Another tab or sub-tab opens at its top, as every tab row does (owner, 6 Nov 2026). */
  private toTop(): void {
    this.main.scrollTop = 0;
  }

  /** Turns the page by `step`, staying inside the tab. */
  turn(step: number): void {
    const last = pageCount(this.sorted().length) - 1;
    const page = Math.min(Math.max(this.page + step, 0), last);
    if (page === this.page) return;
    this.page = page;
    this.render();
  }

  private onChange(change: YardChange): void {
    if (!this.opened) return;
    if (change.reason === YardChangeReason.PENDING || change.reason === YardChangeReason.AWAY) return;
    this.render();
  }

  /** An event yard has no decorations to place. */
  private categories() {
    return this.event ? BUILD_CATALOGUE.filter(({ id }) => id !== BuildCategory.DECORATIONS) : BUILD_CATALOGUE;
  }

  private onStripKey(event: KeyboardEvent): void {
    if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") return;
    event.preventDefault();
    const order = this.categories().map((category) => category.id);
    const index = order.indexOf(this.active);
    const step = event.key === "ArrowRight" ? 1 : -1;
    const next = order[(index + step + order.length) % order.length] ?? this.active;
    this.open(next);
    this.tabButtons.get(next)?.focus();
  }

  private onKindKey(event: KeyboardEvent): void {
    if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") return;
    event.preventDefault();
    event.stopPropagation();
    const order = DECOR_KINDS.map((kind) => kind.id);
    const step = event.key === "ArrowRight" ? 1 : -1;
    const next = order[(order.indexOf(this.kind) + step + order.length) % order.length] ?? this.kind;
    this.openKind(next);
    this.kindButtons.get(next)?.focus();
  }

  private pageButton(label: string, paths: readonly string[], step: number): HTMLButtonElement {
    const button = document.createElement("button");
    button.type = "button";
    button.className = `btn build-menu__turn build-menu__turn--${step < 0 ? "previous" : "next"}`;
    button.setAttribute("aria-label", label);
    button.dataset["focus"] = step < 0 ? "previous" : "next";
    button.append(glyph(paths, "build-menu__turn-icon", 20));
    button.addEventListener("click", () => this.turn(step));
    return button;
  }

  /** Lets go of any armed Build instantly, so a closed window cannot spend on a stale tap. */
  private disarm(): void {
    for (const [type, button] of this.shiny) {
      if (!button.armed) continue;
      button.destroy();
      this.shiny.delete(type);
    }
    for (const [type, button] of this.topUps) {
      if (!button.armed) continue;
      button.destroy();
      this.topUps.delete(type);
    }
  }

  private sorted(): BuildOffer[] {
    if (this.active === BuildCategory.DECORATIONS) return sortOffers(decorationOffers(this.kind, this.binding.store));
    const offers = buildOffers(this.active, this.binding.store);
    return sortOffers(offers);
  }

  /** The sub-tabs: shown on the Decorations tab while it has any, the chosen one lit, each with its stored count. */
  private drawKinds(): void {
    const decorations =
      this.active === BuildCategory.DECORATIONS ? buildOffers(BuildCategory.DECORATIONS, this.binding.store) : [];
    this.kinds.hidden = decorations.length === 0;
    if (this.kinds.hidden) return;
    for (const kind of DECOR_KINDS) {
      const button = this.kindButtons.get(kind.id)!;
      const current = kind.id === this.kind;
      button.setAttribute("aria-selected", String(current));
      button.tabIndex = current ? 0 : -1;
      const stored = decorations
        .filter((offer) => offer.price === undefined && kind.types.includes(offer.type))
        .reduce((sum, offer) => sum + (offer.stored ?? 0), 0);
      const count = button.querySelector<HTMLElement>(".build-menu__kind-count")!;
      count.textContent = stored > 0 ? formatAmount(stored) : "";
      count.hidden = stored === 0;
      if (stored > 0) button.setAttribute("aria-label", `${kind.label}, ${stored} in storage`);
      else button.removeAttribute("aria-label");
    }
  }

  private render(): void {
    // Redrawing replaces the controls; put the focus back on the same one.
    const focused =
      document.activeElement instanceof HTMLElement && this.element.contains(document.activeElement)
        ? (document.activeElement.dataset["focus"] ?? null)
        : null;

    const store = this.binding.store;
    const workers = store.workers;
    // On an outpost the core stands in for the hall and never levels up, so
    // the line names the outpost's limits instead (`buildingCosts.ts`).
    const outpost = store.kind === "outpost";
    const hall = townHallLevel(store.yard);
    const hallName = hallWord(store.kind);
    const free = workers.total - workers.busy;
    if (this.active === BuildCategory.DECORATIONS && store.kind === "main") {
      // Decorations need no worker but cost event coins: the purse goes in
      // the title bar, which a short window or a phone never scrolls away
      // (tester, 8 Nov: under the tiles it was cut off at 1280x800).
      const purse = coinAmount(store.eventCoins, { className: "build-menu__coins", size: 24 });
      purse.setAttribute("aria-label", coinWords(store.eventCoins));
      this.meta.title = "";
      this.meta.replaceChildren("You have ", purse);
    } else if (this.event) {
      this.meta.title = "";
      this.meta.textContent = "";
    } else {
      // The worker icon and "4 / 5 free", the number in place of a sentence
      // (owner, desk 18 Dec 2026: "1 / 6", graphic over text); in words on hover.
      this.meta.title = `${free} of ${workers.total} ${workers.total === 1 ? "worker" : "workers"} free`;
      this.meta.replaceChildren(
        glyph(WORKER, "build-menu__meta-icon"),
        `${free} / ${workers.total} free`,
        outpost ? " · Outpost limits" : hall > 0 ? ` · ${hallName} level ${hall}` : ` · No ${hallName}`,
      );
    }

    this.drawKinds();
    const offers = this.sorted();
    const pages = pageCount(offers.length);
    this.page = Math.min(this.page, pages - 1);
    if (this.picked !== null && !offers.some((offer) => offer.type === this.picked)) this.picked = null;
    this.element.classList.toggle("build-menu--picked", this.picked !== null);

    if (offers.length === 0) {
      const empty = document.createElement("li");
      empty.className = "build-menu__empty";
      empty.textContent =
        this.active !== BuildCategory.DECORATIONS
          ? "Nothing to build here yet."
          : store.kind === "main"
            ? "No decorations in storage. Recycle one to keep it here, then place it again from this tab."
            : "Decorations go in your main yard.";
      this.grid.replaceChildren(empty);
    } else {
      this.grid.replaceChildren(...pageOf(offers, this.page).map((offer) => this.tile(offer)));
    }

    this.previous.disabled = this.page === 0;
    this.next.disabled = this.page >= pages - 1;
    this.pages.replaceChildren(...this.pageDots(pages));
    this.drawLegend(outpost ? 0 : hall, this.active === BuildCategory.DECORATIONS);

    const offer = offers.find((one) => one.type === this.picked) ?? null;
    this.drawInfo(offer);

    if (focused) this.element.querySelector<HTMLElement>(`[data-focus="${focused}"]`)?.focus();
  }

  private pageDots(pages: number): Node[] {
    const dots = document.createElement("span");
    dots.className = "build-menu__dots";
    dots.setAttribute("aria-hidden", "true");
    for (let index = 0; index < pages; index++) {
      const dot = document.createElement("span");
      dot.className = "build-menu__dot";
      if (index === this.page) dot.classList.add("build-menu__dot--current");
      dots.append(dot);
    }
    const words = document.createElement("span");
    words.className = "build-menu__page";
    words.textContent = `Page ${this.page + 1} of ${pages}`;
    return [dots, words];
  }

  private drawLegend(hall: number, storage: boolean): void {
    // Decorations come from storage or for event coins: nothing is locked and
    // nothing runs out, so the build keys would only mislead.
    if (storage) {
      // Not a key: a narrow window hides those, and this is the tab's one line.
      // The purse itself is in the title bar (`draw`), always in view.
      const note = document.createElement("span");
      note.className = "build-menu__note";
      note.textContent = "Stored: free. Big events pay Glimmers.";
      this.legend.replaceChildren(note);
      return;
    }
    // No key of sentences under the tiles: the lock and the tick on a card
    // say it, and ready ones come first (rule 9, window-layout.md).
    const parts: HTMLElement[] = [];
    if (this.onTownHall && hall > 0) {
      const upgrade = document.createElement("button");
      upgrade.type = "button";
      upgrade.className = "btn btn--ghost build-menu__hall";
      upgrade.dataset["focus"] = "hall";
      upgrade.append(`Upgrade ${hallWord(this.binding.store.kind)}`, glyph(NEXT, "build-menu__hall-icon"));
      upgrade.addEventListener("click", () => this.onTownHall?.());
      parts.push(upgrade);
    }
    this.legend.replaceChildren(...parts);
    // An event yard never has a line here: no empty bar under the tiles.
    this.legend.hidden = this.event !== undefined;
  }

  private tile(offer: BuildOffer): HTMLElement {
    const kind = this.binding.store.kind;
    const name = typeName(offer.type, kind);
    const item = document.createElement("li");
    item.className = "build-menu__cell";

    const button = document.createElement("button");
    button.type = "button";
    button.className = `build-tile build-tile--${offer.status}`;
    button.dataset["type"] = String(offer.type);
    button.dataset["focus"] = `tile-${offer.type}`;
    tutTarget(button, `${TutTarget.BUILD_CARD}${offer.type}`);
    button.setAttribute("aria-pressed", String(offer.type === this.picked));
    button.addEventListener("click", () => this.pick(offer.type));

    const title = document.createElement("span");
    title.className = "build-tile__name";
    title.textContent = name;
    // Its widest word, so the CSS can shrink it to fit rather than break it (`tileNameFit.ts`).
    title.style.setProperty("--name-fit-em", String(nameFitEm(name)));
    const count = document.createElement("span");
    count.className = "build-tile__count";
    count.textContent = tileLine(offer, kind);
    // A decoration sold for event coins: the coin icon and the price, red while short.
    if (offer.price !== undefined) {
      count.replaceChildren(coinAmount(offer.price));
      count.classList.add("build-tile__count--price");
      count.classList.toggle("build-tile__count--short", offer.gate?.reason === "coins");
      button.setAttribute("aria-label", `${name}, ${tileLine(offer, kind)}`);
    }
    if (offer.status === "locked" && offer.gate?.reason === "requirements") {
      count.classList.add("build-tile__count--needs");
    }
    // All built: the tick on the picture says it, so the board shows only
    // the count; a screen reader still hears "all built" (rule 9, window-layout.md).
    if (offer.status === "maxed" && offer.price === undefined && offer.stored === null) {
      const spoken = document.createElement("span");
      spoken.className = "u-visually-hidden";
      spoken.textContent = " · all built";
      count.replaceChildren(`${offer.owned} / ${offer.most}`, spoken);
    }
    // "2 / 3" read out as "2 of 3 built".
    if (offer.status !== "locked" && offer.price === undefined && offer.stored === null) {
      count.title = offer.status === "maxed" ? `${offer.owned} of ${offer.most}, all built` : builtWords(offer);
    }

    button.append(picture(offer, "build-tile__picture", kind), title, count);
    item.append(button);
    return item;
  }

  private drawInfo(offer: BuildOffer | null): void {
    if (!offer) {
      this.info.removeAttribute("aria-label");
      const empty = document.createElement("p");
      empty.className = "build-info__empty";
      empty.textContent = "Pick a building to see what it needs and costs.";
      this.info.replaceChildren(empty);
      return;
    }
    const kind = this.binding.store.kind;
    const name = typeName(offer.type, kind);
    this.info.setAttribute("aria-label", name);

    const back = document.createElement("button");
    back.type = "button";
    back.className = "btn btn--ghost build-info__back";
    back.dataset["focus"] = "back";
    back.append(
      glyph(PREVIOUS, "build-info__back-icon"),
      offer.stored !== null ? "All decorations" : "All buildings",
    );
    back.addEventListener("click", () => this.pick(null));

    const head = document.createElement("div");
    head.className = "build-info__head";
    const title = document.createElement("h3");
    title.className = "build-info__name";
    title.textContent = name;
    const count = document.createElement("span");
    count.className = "build-info__count";
    // A locked building's Needs list below says what it waits for: the head
    // gives the count, not the same need again (rule 9, window-layout.md).
    const needsSayIt = offer.needs.some((need) => !need.met);
    count.textContent =
      offer.stored !== null || (offer.status === "locked" && !needsSayIt)
        ? tileLine(offer, kind)
        : builtLine(offer);
    if (count.textContent === builtLine(offer)) count.title = builtWords(offer);
    head.append(title, count);

    const blurb = document.createElement("p");
    blurb.className = "build-info__blurb";
    blurb.textContent =
      (kind === "inferno" ? infernoBuildBlurbs() : BUILD_BLURBS)[offer.type] ??
      (offer.price !== undefined
        ? "A decoration. It can go inside your yard or on the ground around it."
        : offer.stored !== null
          ? "A decoration from your storage. It can go inside your yard or on the ground around it."
          : "");
    if (offer.price !== undefined) {
      count.replaceChildren(coinAmount(offer.price));
      this.info.replaceChildren(back, picture(offer, "build-info__picture", kind), head, blurb, this.buyActions(offer, name));
      return;
    }
    if (offer.stored !== null) {
      this.info.replaceChildren(back, picture(offer, "build-info__picture", kind), head, blurb, this.storageActions(offer, name));
      return;
    }

    const needs = document.createElement("div");
    needs.className = "build-info__needs";
    const needsTitle = document.createElement("h4");
    needsTitle.className = "build-info__label";
    needsTitle.textContent = "Needs";
    const list = document.createElement("ul");
    list.className = "build-info__need-list";
    const anyUnmet = offer.needs.some((need) => !need.met);
    for (const need of offer.needs) {
      // Only what is still missing (rule 9, window-layout.md).
      if (anyUnmet && need.met) continue;
      const line = document.createElement("li");
      line.className = `build-need build-need--${need.met ? "met" : "unmet"}`;
      const mark = glyph(need.met ? TICK : CROSS, "build-need__mark", 14);
      const state = document.createElement("span");
      state.className = "u-visually-hidden";
      state.textContent = need.met ? "Done: " : "Not yet: ";
      const words = needText(need, kind, offerHall(offer, kind));
      line.append(mark, state, words.charAt(0).toUpperCase() + words.slice(1));
      list.append(line);
    }
    needs.append(needsTitle, list);
    // Needs all met say nothing the player acts on (rule 9, window-layout.md).
    needs.hidden = offer.needs.every((need) => need.met);

    const facts = document.createElement("ul");
    facts.className = "build-info__facts";
    facts.setAttribute("aria-label", "Cost");
    // A main-yard Inferno building is paid from the Inferno purse (WP 6.1).
    const held = offer.inferno ? purseFunds(this.binding.store.save).resources : this.binding.store.resources;
    facts.append(...costFactChips(offer.cost, held, offerRealm(offer)));
    const time = document.createElement("li");
    time.className = "build-info__fact";
    time.append(glyph(CLOCK, "build-info__fact-icon"), offer.atOnce || this.event ? "At once" : formatCountdown(offer.seconds));
    const worker = document.createElement("li");
    worker.className = "build-info__fact";
    worker.append(glyph(WORKER, "build-info__fact-icon"), offer.atOnce || this.event ? "No worker" : "1 worker");
    facts.append(time, worker);

    const nodes: Node[] = [back, picture(offer, "build-info__picture", kind), head, blurb, needs];

    // The cost, the reason it cannot be built and the Build button keep to the
    // window's foot together (`.build-info__actions`): with the chips above
    // it, the pinned button covered them on a short window (1440x900, beta 9).
    const actions = document.createElement("div");
    actions.className = "build-info__actions";
    actions.append(facts);

    // The needs list already says what a locked building waits for.
    const gate = offer.gate;
    const reasonId = `build-gate-${offer.type}`;
    const saysWhy = gate !== null && gate.reason !== "townHall" && gate.reason !== "requirements";
    if (gate && saysWhy) {
      // For a screen reader: a tap on the greyed Build says it in a bubble
      // (whyWrap), so no line over it (rule 7, window-layout.md).
      const reason = gateLine(gate, kind, offer.inferno);
      reason.id = reasonId;
      reason.classList.add("u-visually-hidden");
      actions.append(reason);
    }

    const build = document.createElement("button");
    build.type = "button";
    // Only a building that can be built wears the primary colour.
    build.className = gate ? "btn build-info__build" : "btn btn--primary build-info__build";
    build.dataset["focus"] = "build";
    tutTarget(build, TutTarget.BUILD_GO);
    build.textContent = "Build · then pick a spot";
    build.disabled = gate !== null && gate.reason !== "workers";
    build.setAttribute("aria-label", `Build ${name}` + (gate ? `. ${gateSentence(gate, kind, offer.inferno)}` : ""));
    if (saysWhy) build.setAttribute("aria-describedby", reasonId);
    // Every worker busy still picks the building up: the "all workers busy"
    // box comes once a spot is chosen, and the build goes on there (#345).
    build.addEventListener("click", () => this.onPick(offer.type, false));
    if (gate) build.dataset["why"] = gateSentence(gate, kind, offer.inferno);
    actions.append(whyWrap(build, "build-info__build-wrap"));

    // Short of resources that fit in storage: buy what is missing and build
    // (Flash's top-up, issue #393). Tap, then tap again, then pick a spot.
    const store = this.binding.store;
    const guidePaid = guidePays(offer.type, store.save.onboarding, store.kind);
    if (!this.event && !guidePaid && gate?.reason === "shortfall" && !gate.overCap) {
      const price = topUpPrice(gate.shortfall);
      if (price > 0) {
        const topUp = this.topUpButton(offer.type);
        topUp.setPrice(price);
        topUp.setBlocked(price > store.credits ? "Not enough Shiny." : null);
        actions.append(topUp.element);
      }
    }

    // Build instantly is offered once the hall and prerequisites allow the
    // building; what it lacks after that is Shiny, which the button itself says.
    // Not while the guided start pays for this one ("This one's on me: tap
    // Build"): there is nothing to spend Shiny on, and Bob's cover over the
    // panel swallowed the tap, so the button did nothing.
    if (!this.event && !guidePaid && (!offer.instantGate || offer.instantGate.reason === "credits")) {
      const instant = this.instantButton(offer.type);
      instant.setPrice(offer.instantPrice);
      instant.setBlocked(offer.instantGate ? "Not enough Shiny." : null);
      actions.append(instant.element);
    }
    nodes.push(actions);

    this.info.replaceChildren(...nodes);
  }

  /** A stored decoration's facts and its Place button: free, at once, no worker (§8.3). */
  private storageActions(offer: BuildOffer, name: string): HTMLElement {
    const facts = document.createElement("ul");
    facts.className = "build-info__facts";
    facts.setAttribute("aria-label", "Cost");
    for (const [icon, text] of [
      [null, "Free"],
      [CLOCK, "At once"],
      [WORKER, "No worker"],
    ] as const) {
      const fact = document.createElement("li");
      fact.className = "build-info__fact";
      if (icon) fact.append(glyph(icon, "build-info__fact-icon"));
      fact.append(text);
      facts.append(fact);
    }
    // The chips keep to the foot with the button (`build-info__actions`), never under it.
    const actions = document.createElement("div");
    actions.className = "build-info__actions";
    actions.append(facts);
    const place = document.createElement("button");
    place.type = "button";
    place.className = "btn btn--primary build-info__build";
    place.dataset["focus"] = "build";
    place.textContent = "Place · then pick a spot";
    place.setAttribute("aria-label", `Place ${name} from storage`);
    place.addEventListener("click", () => this.onPick(offer.type, false));
    actions.append(place);
    return actions;
  }

  /**
   * A decoration sold for event coins (owner decisions 2026-11-04 and 29):
   * its price, at once, no worker, and Buy, a {@link ShinyButton} in coins
   * (tap, then tap again) that starts the placement; `decor/buy` charges the
   * price when it goes down. Short of coins, Buy is blocked and a line says
   * how many more.
   */
  private buyActions(offer: BuildOffer, name: string): HTMLElement {
    const price = offer.price ?? 0;
    const facts = document.createElement("ul");
    facts.className = "build-info__facts";
    facts.setAttribute("aria-label", "Cost");
    const cost = document.createElement("li");
    cost.className = "build-info__fact";
    cost.append(coinAmount(price));
    facts.append(cost);
    for (const [icon, text] of [
      [CLOCK, "At once"],
      [WORKER, "No worker"],
    ] as const) {
      const fact = document.createElement("li");
      fact.className = "build-info__fact";
      fact.append(glyph(icon, "build-info__fact-icon"), text);
      facts.append(fact);
    }
    // The chips keep to the foot with the button (`build-info__actions`), never under it.
    const actions = document.createElement("div");
    actions.className = "build-info__actions";
    actions.append(facts);
    if (offer.gate) actions.append(gateLine(offer.gate));
    const buy = this.buyButton(offer.type, name);
    buy.setPrice(price);
    buy.setBlocked(offer.gate ? "Not enough Glimmers." : null);
    actions.append(buy.element);
    return actions;
  }

  /** Buy for a decoration, kept across redraws as Build instantly is (keyed by the negative type). */
  private buyButton(type: number, name: string): ShinyButton {
    const key = -type;
    let button = this.shiny.get(key);
    if (!button) {
      button = new ShinyButton({
        label: "Buy",
        what: name,
        spell: formatAmount,
        currency: "eventcoin",
        className: "btn--primary build-info__build build-info__buy",
        onSpend: () => {
          // Re-checked against the yard as it is now, not as the panel was drawn.
          const offer = buildOffer(type, this.binding.store);
          if (offer?.price !== undefined && !offer.gate) this.onPick(type, false);
        },
      });
      button.element.dataset["focus"] = "build";
      this.shiny.set(key, button);
    }
    return button;
  }

  private topUpButton(type: number): ShinyButton {
    let button = this.topUps.get(type);
    if (!button) {
      button = new ShinyButton({
        label: "Top up",
        spell: formatAmount,
        className: "btn--primary build-info__topup",
        onSpend: () => {
          // The price now, not as the panel was drawn: income may have lowered it.
          const gate = buildOffer(type, this.binding.store)?.gate;
          if (gate?.reason === "shortfall" && !gate.overCap) this.onPick(type, false, topUpPrice(gate.shortfall));
          else if (gate === null) this.onPick(type, false);
        },
      });
      button.element.dataset["focus"] = "topup";
      this.topUps.set(type, button);
    }
    return button;
  }

  private instantButton(type: number): ShinyButton {
    let button = this.shiny.get(type);
    if (!button) {
      button = new ShinyButton({
        label: "Build instantly for",
        spell: formatAmount,
        className: "btn--ghost build-info__instant",
        onSpend: () => {
          // Re-checked against the yard as it is now, not as the panel was drawn.
          const offer = buildOffer(type, this.binding.store);
          if (offer && !offer.instantGate) this.onPick(type, true);
        },
      });
      button.element.dataset["focus"] = "instant";
      tutTarget(button.element, TutTarget.BUILD_INSTANT);
      this.shiny.set(type, button);
    }
    return button;
  }
}

/**
 * The building's picture: with the Modern look its new look where it has one,
 * otherwise the original's build button; while it is locked, its dark
 * silhouette (`game/yard/buildButtonArt.ts`).
 */
const picture = (offer: BuildOffer, className: string, kind: YardKind): HTMLElement => {
  const box = document.createElement("span");
  box.className = className;
  box.setAttribute("aria-hidden", "true");
  const image = document.createElement("img");
  image.alt = "";
  image.setAttribute("decoding", "async");
  const locked = offer.status === "locked";
  const art = buildPicture(offer.type, kind);
  // Flash's silhouettes are of Flash's art: a Modern picture is shaded from itself.
  const silhouette = locked && !art.modern ? silhouetteUrl(offer.type, kind) : null;
  image.src = silhouette ?? art.url;
  // No silhouette on disk: the plain picture, drawn dark by the CSS.
  if (locked && !silhouette) box.classList.add(`${className}--shade`);
  // The new look on a transparent ground, on the tile's own colour.
  if (art.modern) box.classList.add(`${className}--modern`);
  box.append(image);
  if (offer.status === "locked" || offer.status === "maxed") {
    const badge = document.createElement("span");
    badge.className = `build-badge build-badge--${offer.status}`;
    badge.append(glyph(offer.status === "locked" ? LOCK : TICK, "build-badge__icon", 12));
    box.append(badge);
  }
  return box;
};

/**
 * Why a building cannot be built, as plain words (a button's accessible name,
 * the info's reason). `inferno`: a main-yard Inferno building, counted by the
 * Under Hall and paid from the Inferno purse.
 */
export const gateSentence = (gate: BuildGate, kind: YardKind = "main", inferno = false): string => {
  const hall = offerHall({ inferno }, kind);
  switch (gate.reason) {
    case "infernoLocked":
      return INFERNO_LOCKED_MESSAGE;
    case "townHall":
      return gate.have <= 0 ? `Build a ${hall} first.` : `Needs ${hall} ${gate.need}.`;
    case "limit":
      if (gate.used) {
        return `You have all ${gate.allowed}, and ${gate.used} of them ${gate.used === 1 ? "is" : "are"} used. Tap a used trap to arm it.`;
      }
      return gate.next === null
        ? `You have the most a yard can hold (${gate.allowed}).`
        : `You have all ${gate.allowed} your ${hall} allows. ${hall} ${gate.next} allows more.`;
    case "requirements":
      return `Needs ${gate.requirements
        .map(([type, count, level]) => needText({ kind: "building", type, count, level, met: false }, kind))
        .join(", ")}.`;
    case "shortfall":
      if (inferno) return gate.overCap ? NEED_MORE_PODS : "Not enough Inferno resources.";
      if (kind === "inferno") return gate.overCap ? NEED_MORE_PODS : "Not enough resources.";
      return gate.overCap ? NEED_MORE_SILOS : "Not enough resources.";
    case "workers":
      return gate.total === 1 ? "Your worker is busy." : `All ${gate.total} workers are busy.`;
    case "credits":
      return "Not enough Shiny.";
    case "coins":
      return "Not enough Glimmers.";
  }
};

/** The one line that says why a building cannot be built, amounts with their icons. */
export const gateLine = (gate: BuildGate, kind: YardKind = "main", inferno = false): HTMLElement => {
  const line = document.createElement("p");
  line.className = "build-info__gate";
  if (gate.reason === "shortfall" && !gate.overCap) {
    line.append("Need ", costAmounts(gate.shortfall, undefined, inferno ? { realm: "inferno" } : {}) ?? "", " more.");
  } else if (gate.reason === "credits") {
    line.append("Need ", resourceAmount("shiny", formatAmount(gate.need)), " more.");
  } else if (gate.reason === "coins") {
    line.append("Need ", coinAmount(gate.need), " more.");
  } else {
    line.textContent = gateSentence(gate, kind, inferno);
  }
  return line;
};

/** Why a spot is refused, for the bar. */
export const spotSentence = (check: SpotCheck, nameOf: (id: number) => string | null): string => {
  switch (check.problem) {
    case "outOfBounds":
      return "Outside your yard.";
    case "keptFree":
      return "This spot has to stay free.";
    case "overlap": {
      const other = check.blockedBy === null ? null : nameOf(check.blockedBy);
      return other ? `On top of your ${other}.` : "Something is already there.";
    }
    default:
      return "";
  }
};

/** On the placing bar's layer while the bar is in it (the dock steps aside, yard-hud.css, hud-new.css). */
export const PLACING_LAYER_CLASS = "overlay__layer--placing";

export interface PlacementBarOptions {
  readonly type: number;
  /** The yard's kind, for the Inferno's picture and name; the main yard when absent. */
  readonly kind?: YardKind;
  /** Placing finished for Shiny rather than for resources. */
  readonly instant: boolean;
  /** A decoration bought for event coins: its price, shown in place of the cost. */
  readonly price?: number;
  readonly instantPrice: number;
  readonly cost: BuildOffer["cost"];
  /** The realm the cost is drawn in: the Inferno's for a main-yard Inferno building. */
  readonly realm?: ResourceRealm;
  /** How long it takes, already spelled ("15m 0s", "At once"). */
  readonly time?: string;
  readonly onCancel: () => void;
  /** Build here: put it down where it is showing. Left out, the button is not drawn. */
  readonly onBuildHere?: () => void;
  /** A wall's line mode (walls Option B): the toggle, ✓ and ✗. Left out, none is drawn. */
  readonly line?: PlacementLineOptions;
}

/** The bar's side of a wall's line mode. */
export interface PlacementLineOptions {
  /** On when the bar opens. */
  readonly on: boolean;
  /** The Line toggle was pressed. */
  readonly onToggle: (on: boolean) => void;
  /** ✓: build the green Blocks. */
  readonly onConfirm: () => void;
  /** ✗: let the line go, keep the Block in hand. */
  readonly onClear: () => void;
  /** ↶: take the last corner away. */
  readonly onUndo?: () => void;
}

/** The tip over the bar in line mode: what to do next, or why nothing builds. */
export const lineHint = (phone: boolean, stage: LineStage | null, plan: LinePlan | null): string => {
  if (stage?.busy) return "Building…";
  if (plan && plan.build.length === 0) return "Nothing here can be built.";
  if (!stage || stage.empty) return phone ? "Tap to place corners. ✓ builds." : "Click to place corners. ✓ builds.";
  return phone ? "Tap for more corners. ✓ builds." : "Click for more corners. ✓ builds.";
};

/** How long the first tip stays before it fades, in milliseconds. */
const LINE_TIP_MS = 6000;

/** How long "Built 12." stays over the bar in line mode, in milliseconds. */
const LINE_MESSAGE_MS = 5000;

/** What to do next, before the spot has anything to say. */
const placeHint = (phone: boolean): string =>
  phone ? "Good spot. Tap to move it, or build here." : "Click a spot to build. Esc cancels.";

/** The strip along the bottom while a new building is carried. */
export class PlacementBar {
  readonly element: HTMLElement;
  private readonly hint: HTMLElement;
  private readonly message: HTMLElement;
  private readonly buttons: HTMLElement;
  private readonly here: HTMLButtonElement | null = null;
  private readonly phone = isPhone();
  /** What the spot last said, for when Building… gives the line back. */
  private spotText: string | null = null;
  private building = false;
  /* Line mode. */
  private readonly lineOptions: PlacementLineOptions | null;
  private lineOn = false;
  private lineToggle: HTMLButtonElement | null = null;
  private lineSummary: HTMLElement | null = null;
  private lineConfirm: HTMLButtonElement | null = null;
  private lineClear: HTMLButtonElement | null = null;
  private lineUndo: HTMLButtonElement | null = null;
  private lineStage: LineStage | null = null;
  /** Fades the first tip after a few seconds. */
  private tipTimer: ReturnType<typeof setTimeout> | null = null;
  /** The first tip has had its few seconds. */
  private tipSeen = false;
  /** Clears a good word over the bar in line mode. */
  private messageTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly cancel: HTMLButtonElement;
  private readonly unitCost: BuildOffer["cost"];
  private linePlan: LinePlan | null = null;
  private readonly realm: ResourceRealm | undefined;

  constructor(options: PlacementBarOptions) {
    this.lineOptions = options.line ?? null;
    this.unitCost = options.cost;
    this.realm = options.realm;
    this.element = document.createElement("div");
    this.element.className = "build-placing kit win-build kit-bg--b";
    this.element.setAttribute("role", "region");
    this.element.setAttribute("aria-label", "Placing a building");

    const what = document.createElement("div");
    what.className = "build-placing__what";
    const image = document.createElement("img");
    image.className = "build-placing__picture";
    image.src = buildPictureUrl(options.type, options.kind);
    image.alt = "";
    const words = document.createElement("div");
    words.className = "build-placing__words";
    const name = document.createElement("strong");
    name.className = "build-placing__name";
    name.textContent = typeName(options.type, options.kind);
    const price = document.createElement("span");
    price.className = "build-placing__price";
    if (options.instant) {
      price.append("Finished at once for ", resourceAmount("shiny", formatAmount(options.instantPrice)));
    } else if (options.price !== undefined) {
      price.append(coinAmount(options.price));
      if (options.time) {
        const time = document.createElement("span");
        time.className = "build-placing__time";
        time.textContent = ` · ${options.time}`;
        price.append(time);
      }
    } else {
      price.append(costAmounts(options.cost, undefined, options.realm ? { realm: options.realm } : {}) ?? "Free");
      if (options.time) {
        const time = document.createElement("span");
        time.className = "build-placing__time";
        time.textContent = ` · ${options.time}`;
        price.append(time);
      }
    }
    words.append(name, price);
    what.append(image, words);

    this.hint = document.createElement("p");
    this.hint.className = "build-placing__hint";
    this.hint.setAttribute("role", "status");
    this.hint.textContent = placeHint(this.phone);

    this.message = document.createElement("p");
    this.message.className = "build-placing__message";
    this.message.setAttribute("aria-live", "polite");

    const buttons = document.createElement("div");
    buttons.className = "build-placing__buttons";
    this.buttons = buttons;
    const cancel = document.createElement("button");
    cancel.type = "button";
    cancel.className = "btn build-placing__cancel";
    tutTarget(cancel, TutTarget.BUILD_CANCEL_CARRY);
    cancel.textContent = "Cancel";
    cancel.addEventListener("click", () => options.onCancel());
    buttons.append(cancel);
    this.cancel = cancel;
    if (options.onBuildHere) {
      const here = document.createElement("button");
      here.type = "button";
      here.className = "btn btn--primary build-placing__here";
      tutTarget(here, TutTarget.BUILD_HERE);
      here.textContent = "Build here";
      const onBuildHere = options.onBuildHere;
      here.addEventListener("click", () => onBuildHere());
      buttons.append(here);
      this.here = here;
    }

    const line = options.line;
    if (line) {
      // The Line switch: three Block pictures in a row, the word and an on/off
      // track. On reads by the track's fill and the knob's side, not a tick
      // (owner, 8 Nov: the old tick looked like the build ✓).
      const toggle = document.createElement("button");
      toggle.type = "button";
      toggle.className = "btn build-placing__line-toggle";
      toggle.title = "Draw walls corner to corner";
      const icon = document.createElement("span");
      icon.className = "build-placing__line-icon";
      icon.setAttribute("aria-hidden", "true");
      for (let i = 0; i < 3; i++) {
        const block = document.createElement("img");
        block.src = buildPictureUrl(options.type, options.kind);
        block.alt = "";
        icon.append(block);
      }
      const label = document.createElement("span");
      label.className = "build-placing__line-label";
      label.textContent = "Line";
      const track = document.createElement("span");
      track.className = "build-placing__switch";
      track.setAttribute("aria-hidden", "true");
      toggle.append(icon, label, track);
      toggle.addEventListener("click", () => {
        const on = !this.lineOn;
        this.setLineMode(on);
        line.onToggle(on);
      });
      buttons.prepend(toggle);
      this.lineToggle = toggle;

      // ↶ takes the last corner away: the Yard Planner's painted undo arrow.
      const undo = document.createElement("button");
      undo.type = "button";
      undo.className = "btn build-placing__line-undo";
      undo.title = this.phone ? "Undo last corner" : "Undo last corner (Backspace)";
      undo.setAttribute("aria-label", "Undo last corner");
      undo.append(gameIcon("undo", { size: 24, decorative: true }));
      const onUndo = line.onUndo;
      undo.addEventListener("click", () => onUndo?.());
      const clear = document.createElement("button");
      clear.type = "button";
      clear.className = "btn build-placing__line-clear";
      clear.textContent = "✗";
      clear.title = "Clear the line";
      clear.setAttribute("aria-label", "Clear the line");
      clear.addEventListener("click", () => line.onClear());
      const confirm = document.createElement("button");
      confirm.type = "button";
      confirm.className = "btn btn--primary build-placing__line-confirm";
      confirm.textContent = "✓ Build";
      confirm.title = "Build the green Blocks";
      confirm.addEventListener("click", () => line.onConfirm());
      buttons.append(undo, clear, confirm);
      this.lineUndo = undo;
      this.lineClear = clear;
      this.lineConfirm = confirm;

      const summary = document.createElement("div");
      summary.className = "build-placing__line";
      summary.setAttribute("aria-live", "polite");
      this.lineSummary = summary;
    }

    // The tip and the last build's message: inside the bar for one building,
    // a line above it in line mode (build-menu.css), out of the bar's middle.
    const notes = document.createElement("div");
    notes.className = "build-placing__notes";
    notes.append(this.hint, this.message);
    this.element.append(what, notes);
    if (this.lineSummary) this.element.append(this.lineSummary);
    this.element.append(buttons);
    if (line) this.setLineMode(line.on);
  }

  /** Whether the bar shows line mode. */
  get lineMode(): boolean {
    return this.lineOn;
  }

  /** Shows or hides line mode's parts: ✓ and ✗ in place of Build here, the count and cost. */
  setLineMode(on: boolean): void {
    if (!this.lineOptions) return;
    this.lineOn = on;
    this.element.classList.toggle("build-placing--line", on);
    this.lineToggle?.setAttribute("aria-pressed", String(on));
    if (this.here) this.here.hidden = on;
    if (this.lineConfirm) this.lineConfirm.hidden = !on;
    if (this.lineClear) this.lineClear.hidden = !on;
    if (this.lineUndo) this.lineUndo.hidden = !on;
    if (this.lineSummary) this.lineSummary.hidden = !on;
    // In line mode Cancel is the small × in the bar's corner, away from ✗ (build-menu.css).
    this.cancel.setAttribute("aria-label", on ? "Put the Block away" : "Cancel");
    this.cancel.title = on ? "Put the Block away" : "";
    this.lineStage = null;
    this.linePlan = null;
    this.hint.classList.remove("build-placing__hint--faded");
    this.renderLine();
    if (!on) this.setSpot(this.spotText);
  }

  /** The line's preview changed: the count, the cost and what is left out. */
  setLine(plan: LinePlan | null, stage: LineStage): void {
    this.linePlan = plan;
    this.lineStage = stage;
    if (stage.busy) this.setMessage(null);
    this.renderLine();
  }

  private renderLine(): void {
    if (!this.lineOn || !this.lineSummary) return;
    const plan = this.linePlan;
    const stage = this.lineStage;
    const busy = stage?.busy === true;
    this.element.classList.remove("build-placing--blocked");
    this.renderTip(lineHint(this.phone, stage, plan), stage, plan);
    const count = plan?.build.length ?? 0;
    if (this.lineConfirm) {
      this.lineConfirm.disabled = count === 0 || busy;
      this.lineConfirm.textContent = count > 0 ? `✓ Build ${count}` : "✓ Build";
      this.lineConfirm.setAttribute("aria-label", count > 0 ? `Build ${count} Blocks` : "Build");
    }
    if (this.lineClear) this.lineClear.disabled = !plan || busy;
    if (this.lineUndo) this.lineUndo.disabled = (stage?.anchors ?? 0) === 0 || busy;
    if (this.lineToggle) this.lineToggle.disabled = busy;

    // One summary, icons and numbers: ×count and what it costs, then what is
    // left out, each only when there is some. Before the first corner, one
    // Block's price.
    const summary = this.lineSummary;
    summary.replaceChildren();
    const realm = this.realm ? { realm: this.realm } : {};
    if (!plan) {
      const each = costAmounts(this.unitCost, undefined, realm);
      if (each) {
        each.classList.add("build-placing__line-cost");
        const unit = document.createElement("span");
        unit.className = "build-placing__line-each";
        unit.textContent = "each";
        summary.append(each, unit);
      }
      return;
    }
    const built = document.createElement("strong");
    built.className = "build-placing__line-count";
    built.title = `${count} to build`;
    built.textContent = `×${count}`;
    summary.append(built);
    if (count > 0) {
      const cost = costAmounts(plan.cost, undefined, realm);
      if (cost) {
        cost.classList.add("build-placing__line-cost");
        summary.append(cost);
      }
    }
    if (plan.blocked > 0) {
      const blocked = document.createElement("span");
      blocked.className = "build-placing__line-skip";
      blocked.title = `${plan.blocked} blocked: skipped`;
      blocked.textContent = `✕${plan.blocked}`;
      summary.append(blocked);
    }
    if (plan.short > 0) {
      const short = document.createElement("span");
      short.className = "build-placing__line-short";
      short.textContent = plan.shortReason === "limit" ? `${plan.short} over limit` : `${plan.short} can't afford`;
      short.title =
        plan.shortReason === "limit" ? "Past the Town Hall's Block limit" : "Past what your resources pay for";
      summary.append(short);
    }
  }

  /**
   * The tip over the bar: shown before the first corner and faded a few
   * seconds later or once a corner is down; back while building or when
   * nothing on the line can be built.
   */
  private renderTip(text: string, stage: LineStage | null, plan: LinePlan | null): void {
    this.hint.textContent = text;
    const urgent = stage?.busy === true || (plan !== null && plan.build.length === 0);
    const started = (stage?.anchors ?? 0) > 0;
    if (started) this.tipSeen = true;
    const show = urgent || (!started && !this.tipSeen);
    this.hint.classList.toggle("build-placing__hint--faded", !show);
    if (show && !urgent && this.tipTimer === null) {
      this.tipTimer = setTimeout(() => {
        this.tipTimer = null;
        this.tipSeen = true;
        if (this.lineOn) this.renderTip(lineHint(this.phone, this.lineStage, this.linePlan), this.lineStage, this.linePlan);
      }, LINE_TIP_MS);
    }
  }

  mount(container: HTMLElement): this {
    container.append(this.element);
    // Its layer says so with a class, not a CSS :has(> .build-placing): that
    // made any element put in under the HUD restyle the whole page
    // (hasRestyle.css.test.ts).
    container.classList.add(PLACING_LAYER_CLASS);
    return this;
  }

  /** What the spot says: nothing when it is fine, why when it is not. */
  setSpot(text: string | null): void {
    this.spotText = text;
    // In line mode each Block shows what it comes to; the bar keeps the line's own words.
    if (this.building || this.lineOn) return;
    this.element.classList.toggle("build-placing--blocked", Boolean(text));
    this.hint.textContent = text ? `Can't build here: ${text}` : placeHint(this.phone);
    if (this.here) this.here.disabled = Boolean(text);
  }

  /**
   * The building was put down and the server has not answered yet (#277):
   * the line says Building… and Cancel and Build here step aside. Off again
   * on a refusal, back to what the spot says.
   */
  setBuilding(building: boolean): void {
    this.building = building;
    this.element.classList.toggle("build-placing--building", building);
    this.buttons.hidden = building;
    if (building) {
      this.element.classList.remove("build-placing--blocked");
      this.hint.textContent = "Building…";
      this.setMessage(null);
    } else {
      this.setSpot(this.spotText);
    }
  }

  /** A line about the last drop: the server's refusal, or what was built. */
  setMessage(text: string | null, tone: "good" | "bad" = "good"): void {
    this.message.textContent = text ?? "";
    this.message.dataset["tone"] = tone;
    if (this.messageTimer !== null) clearTimeout(this.messageTimer);
    this.messageTimer = null;
    // In line mode a good word ("Built 12.") floats over the bar for a moment, then goes.
    if (text && tone === "good" && this.lineOn) {
      this.messageTimer = setTimeout(() => {
        this.messageTimer = null;
        if (this.message.textContent === text) this.setMessage(null);
      }, LINE_MESSAGE_MS);
    }
  }

  /** A wall or trap went down and another is in hand: say how to place the next. */
  setBuiltAgain(): void {
    this.setMessage(this.phone ? "Built. Tap a new spot for the next one." : "Built. Click again for another.");
  }

  destroy(): void {
    if (this.tipTimer !== null) clearTimeout(this.tipTimer);
    if (this.messageTimer !== null) clearTimeout(this.messageTimer);
    this.tipTimer = null;
    this.messageTimer = null;
    const layer = this.element.parentElement;
    this.element.remove();
    if (layer && !layer.querySelector(":scope > .build-placing")) layer.classList.remove(PLACING_LAYER_CLASS);
  }
}
