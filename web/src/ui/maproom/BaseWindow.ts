import type { PlanShortfall, PlanSummary } from "@/api/autoAttack";
import { CellType, isFogCell, isPlayerCell, isWaterCell, type MapCell, type TakeoverQuoteResponse } from "@/api/types";
import { BOMBS, championByType, monsterName } from "@/game/combat/rules";
import type { OffsetCell } from "@/game/HexGrid";
import { championPortrait, monsterPortrait, showPortrait, type Portrait } from "@/game/portraits";
import { agoText, catapultLabel } from "@/ui/attack/autoAttackText";
import { icon as lineIcon } from "@/ui/maproom1/icons";
import { championName } from "@/ui/attack/ArmyPanel";
import { formatAmount, formatCompact } from "@/ui/format";
import { gameIcon, type GameIconName } from "@/ui/gameIcon";
import { Popup } from "@/ui/Popup";
import { resourceIcon, resourceKeyOf } from "@/ui/resourceIcon";
import { AutoAttackControl } from "./AutoAttackControl";
import { CellPanel, type CellPanelOptions } from "./CellPanel";
import { yardCardScrollHint } from "./YardCard";
import { TakeoverControl } from "./TakeoverControl";
import "@/ui/styles/yard-card.css";
import "@/ui/styles/base-window.css";

/**
 * DESIGN PROTOTYPE (try/base-window, 1 Dec 2026; not for merging as it is).
 *
 * The owner wants the map's side panel (`CellPanel`) gone: every base opens a
 * centred window in the "Your outpost" frame (`YardCard`, yard-card.css).
 * This class keeps all of `CellPanel`'s logic (it builds one and never mounts
 * it) and re-hosts its parts in a `Popup`, laid out as one of neon's three
 * directions:
 *
 *  a  Mirror & Merge: the outpost window 1:1. Left = the base, right = the
 *     Repeat plan's army (a camp's "Monsters housed"), or the Take over price
 *     once destroyed, or a player's status. Attack always first.
 *  b  Compact card: a smaller card (560 px), two chips and a Details fold on
 *     the left, a strip of small army portraits on the right, Bookmark in the
 *     action bar; upright phones keep the map above it.
 *  c  Raid stepper: the outpost window's full size, a ‹ › strip that steps
 *     through the camps in range, two stat tiles, and Repeat as the main
 *     button when it can run.
 *
 * All three close themselves on Repeat (the map is clear when the result
 * sheet closes) and let taps through to the map around them, so tapping the
 * next camp swaps the window.
 *
 * `?baseWindow=a|b|c` in a dev build (or `__baseWindow("a")` in the console)
 * turns it on; without it the side panel stays.
 */

export type BaseWindowVariant = "a" | "b" | "c";

const VARIANTS: readonly BaseWindowVariant[] = ["a", "b", "c"];

let override: BaseWindowVariant | "off" | null = null;

/** The direction asked for, or null for today's side panel. Dev builds only. */
export const baseWindowVariant = (): BaseWindowVariant | null => {
  if (!import.meta.env.DEV) return null;
  if (override) return override === "off" ? null : override;
  if (typeof location === "undefined") return null;
  const asked = new URLSearchParams(location.search).get("baseWindow");
  return VARIANTS.includes(asked as BaseWindowVariant) ? (asked as BaseWindowVariant) : null;
};

/** The console's switch: a direction, or "off" for the side panel. */
export const setBaseWindowVariant = (variant: BaseWindowVariant | "off"): void => {
  override = variant;
};

/** Whether a cell gets a window: a camp or a player's yard (not water, fog or nothing). */
export const isBaseCell = (payload: MapCell | undefined): boolean =>
  !!payload && !isWaterCell(payload) && !isFogCell(payload) && (isPlayerCell(payload) || payload.b === CellType.WILD_MONSTER);

/** The stepper's needs (direction c): the camps in range in order, and a way to open one. */
export interface CampStepper {
  readonly camps: (cell: OffsetCell) => readonly OffsetCell[];
  readonly go: (cell: OffsetCell) => void;
}

export interface BaseWindowOptions extends CellPanelOptions {
  readonly variant: BaseWindowVariant;
  readonly stepper?: CampStepper;
}

const make = <K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text?: string): HTMLElementTagNameMap[K] => {
  const node = document.createElement(tag);
  node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
};

const TAKEOVER_AT = 90;

type Kind = "camp" | "destroyed" | "player" | "none";

const kindOf = (payload: MapCell | undefined): Kind => {
  if (!isBaseCell(payload) || !payload || isWaterCell(payload) || isFogCell(payload)) return "none";
  if (isPlayerCell(payload)) return "player";
  return payload.d === 1 ? "destroyed" : "camp";
};

export class BaseWindow {
  readonly popup: Popup;

  private readonly options: BaseWindowOptions;
  readonly variant: BaseWindowVariant;
  private readonly panel: CellPanel;
  private readonly repeat: AutoAttackControl | null;
  private readonly takeover: TakeoverControl | null;

  private readonly stepperRow: HTMLElement;
  private readonly stepPrev: HTMLButtonElement;
  private readonly stepNext: HTMLButtonElement;
  private readonly stepText: HTMLElement;
  private readonly head: HTMLElement;
  private readonly nameTools: HTMLElement;
  private readonly chips: HTMLElement;
  private readonly details: HTMLDetailsElement;
  private readonly detailChips: HTMLElement;
  private readonly stats: HTMLElement;
  private readonly sideTitle: HTMLElement;
  private readonly sideTag: HTMLElement;
  private readonly bar: HTMLElement;
  private readonly barFill: HTMLElement;
  private readonly barCaption: HTMLElement;
  private readonly sideBody: HTMLElement;
  private readonly sideNote: HTMLElement;
  private readonly sideSocial: HTMLElement;
  private readonly mainRow: HTMLElement;
  private readonly secondRow: HTMLElement;
  private readonly observer: MutationObserver | null;
  /** Status chips moved to the right column on a player's yard. */
  private statusChips: HTMLElement[] = [];
  private rangeChip: HTMLElement | null = null;
  private stopHints: () => void = () => undefined;

  constructor(options: BaseWindowOptions) {
    this.options = options;
    this.variant = options.variant;
    this.panel = new CellPanel(options);
    const parts = this.panel.parts;
    this.repeat = (parts.extras.find((one) => one instanceof AutoAttackControl) as AutoAttackControl | undefined) ?? null;
    this.takeover = (parts.extras.find((one) => one instanceof TakeoverControl) as unknown as TakeoverControl | undefined) ?? null;

    this.popup = new Popup({
      title: "Tribe camp",
      className: `yard-card base-window base-window--${this.variant}`,
      onClose: () => {
        this.observer?.disconnect();
        this.stopHints();
        this.panel.close();
      },
    });

    // ── Stepper (c) ──
    this.stepPrev = make("button", "base-window__step base-window__step--prev");
    this.stepPrev.type = "button";
    this.stepPrev.setAttribute("aria-label", "Previous camp in range");
    this.stepPrev.append(gameIcon("friendprev", { size: 24, decorative: true }));
    this.stepNext = make("button", "base-window__step base-window__step--next");
    this.stepNext.type = "button";
    this.stepNext.setAttribute("aria-label", "Next camp in range");
    this.stepNext.append(gameIcon("friendnext", { size: 24, decorative: true }));
    this.stepText = make("span", "base-window__step-text");
    this.stepperRow = make("div", "base-window__stepper");
    this.stepperRow.append(this.stepPrev, this.stepText, this.stepNext);
    this.stepPrev.addEventListener("click", () => this.step(-1));
    this.stepNext.addEventListener("click", () => this.step(1));

    // ── Left: the base ──
    const titles = make("div", "base-window__titles");
    const nameLine = make("div", "base-window__nameline");
    nameLine.append(parts.title, parts.level);
    titles.append(nameLine, parts.subtitle);
    this.nameTools = make("div", "base-window__tools");
    this.head = make("div", "base-window__head");
    this.head.append(parts.picture, titles, this.nameTools);

    this.chips = make("div", "yard-card__chips base-window__chips");
    this.detailChips = make("div", "yard-card__chips base-window__chips");
    this.details = make("details", "base-window__details");
    const summary = make("summary", "base-window__details-toggle", "Details");
    this.details.append(summary, this.detailChips);
    this.stats = make("div", "yard-card__stats base-window__stats");

    const about = make("section", "yard-card__about base-window__about");
    about.append(this.head, this.chips, this.details, this.stats, parts.flinger, parts.attackNote, parts.more);

    // ── Right: the plan, the price or the status ──
    this.sideTitle = make("h3", "yard-card__housed-title base-window__side-title");
    this.sideTag = make("span", "yard-card__housed-count base-window__side-tag");
    const sideHead = make("div", "yard-card__housed-head");
    sideHead.append(this.sideTitle, this.sideTag);
    this.bar = make("div", "yard-card__bar base-window__bar");
    this.barFill = make("span", "yard-card__bar-fill");
    const marker = make("span", "base-window__bar-marker");
    marker.style.left = `${TAKEOVER_AT}%`;
    marker.title = `Take over from ${TAKEOVER_AT}%`;
    this.bar.append(this.barFill, marker);
    this.barCaption = make("p", "base-window__bar-caption");
    this.sideBody = make("div", "base-window__side-body");
    this.sideNote = make("div", "base-window__side-note");
    this.sideSocial = make("div", "base-window__social");
    const side = make("section", "yard-card__housed base-window__side");
    side.append(sideHead, this.bar, this.barCaption, this.sideBody, this.sideNote, this.sideSocial);
    for (const extra of parts.extras) this.sideNote.append(extra.detail);

    const columns = make("div", "yard-card__columns base-window__columns");
    columns.append(about, side);
    this.popup.setContent(this.stepperRow, columns);

    // ── Foot ──
    this.mainRow = make("div", "yard-card__row yard-card__row--main base-window__row");
    this.secondRow = make("div", "yard-card__row yard-card__row--second base-window__row");
    const foot = make("footer", "yard-card__foot base-window__foot");
    foot.append(this.mainRow, this.secondRow);
    this.popup.element.append(foot);

    const sword = this.repeat?.button.querySelector("svg");
    if (sword) sword.replaceWith(lineIcon("respawn", 18, "map-icon"));
    // Repeat runs from its own sheet: a and b step aside so the map is clear afterwards; c stays
    // under the sheets, so its › opens the next camp once the result is closed.
    this.repeat?.button.addEventListener("click", () => {
      if (this.variant !== "c" && !this.repeat?.button.disabled) queueMicrotask(() => this.close());
    });
    // What scrolls fades where more is (the outpost window's way): the body upright, each column on its side.
    const stops = [yardCardScrollHint(this.popup.body), yardCardScrollHint(about, "yard-card__about"), yardCardScrollHint(side, "base-window__side")];
    this.stopHints = () => {
      for (const stop of stops) stop();
    };

    // Repeat attack and Take over answer later: lay out again when they change.
    this.observer =
      typeof MutationObserver === "function"
        ? new MutationObserver(() => {
            this.arrange();
          })
        : null;
    for (const extra of parts.extras) {
      this.observer?.observe(extra.button, { attributes: true, attributeFilter: ["hidden", "disabled"] });
      this.observer?.observe(extra.detail, { attributes: true, childList: true, subtree: true, characterData: true });
    }
  }

  get element(): HTMLElement {
    return this.popup.element;
  }

  get shownCell(): OffsetCell | null {
    return this.panel.shownCell;
  }

  mount(container: HTMLElement): this {
    this.popup.mount(container);
    return this;
  }

  show(cell: OffsetCell, payload: MapCell | undefined): void {
    this.panel.show(cell, payload);
    this.arrangeChips();
    this.arrange();
  }

  update(payload: MapCell | undefined, live = false): void {
    this.panel.update(payload, live);
    this.arrangeChips();
    this.arrange();
  }

  tick(nowSeconds: number): void {
    this.panel.tick(nowSeconds);
  }

  setRangeOn(on: boolean): void {
    this.panel.setRangeOn(on);
  }

  close(): void {
    this.popup.close();
  }

  /* ── Layout ──────────────────────────────────────────────────────────── */

  /** Moves the chips the panel just drew into this window's places. */
  private arrangeChips(): void {
    const parts = this.panel.parts;
    const drawn = [...parts.chips.children] as HTMLElement[];
    if (drawn.length === 0) return;
    const kind = kindOf(this.panel.shownPayload);
    this.chips.replaceChildren();
    this.detailChips.replaceChildren();
    this.statusChips = [];
    this.rangeChip = null;
    const visible: HTMLElement[] = [];
    const folded: HTMLElement[] = [];
    const hidden: HTMLElement[] = [];
    for (const chip of drawn) {
      const cls = chip.classList;
      const text = chip.textContent ?? "";
      const isRange = (cls.contains("mr2-chip--accent") || cls.contains("mr2-chip--warning")) && /range/i.test(text) && !cls.contains("takeover-action__chip");
      const isDamage = cls.contains("mr2-chip--danger");
      const isStatus = kind === "player" && cls.contains("mr2-chip--info") && /Protected|Truce|Busy|Invite pending/.test(text);
      if (isRange) this.rangeChip = chip;
      if (cls.contains("takeover-action__chip")) {
        this.statusChips.push(chip);
        continue;
      }
      if (isStatus) {
        this.statusChips.push(chip);
        continue;
      }
      // neon r2: on a camp the bar says the damage, and open ground says nothing.
      if (kind !== "player" && (isDamage || cls.contains("mr2-chip--open"))) {
        hidden.push(chip);
        continue;
      }
      if (this.variant === "b") {
        // b: "In range · 2 cells from your outpost" fits as "In range · 2 cells from outpost".
        if (isRange) for (const node of chip.querySelectorAll("span")) if (node.childElementCount === 0) node.textContent = (node.textContent ?? "").replace(/your /g, "");
        // Compact: where it is and what the ground does stay; the rest folds.
        if (isRange || cls.contains("mr2-chip--land") || cls.contains("mr2-chip--alliance") || isDamage) visible.push(chip);
        else folded.push(chip);
        continue;
      }
      if (this.variant === "c" && isRange) continue; // c: said by the stat tile
      visible.push(chip);
    }
    // Damage first on a camp: it is what the player reads before anything.
    visible.sort((a, b) => Number(b.classList.contains("mr2-chip--danger")) - Number(a.classList.contains("mr2-chip--danger")));
    this.chips.append(...visible);
    this.detailChips.append(...folded);
    // Chips not shown stay alive off screen (the panel and Repeat attack still read and toggle them).
    for (const chip of drawn) if (!this.chips.contains(chip) && !this.detailChips.contains(chip) && !this.statusChips.includes(chip)) parts.chips.append(chip);
    void hidden;
    parts.chips.hidden = true;
  }

  /** Puts the head, the right column and the buttons in place for what is shown. */
  private arrange(): void {
    const parts = this.panel.parts;
    const payload = this.panel.shownPayload;
    const kind = kindOf(payload);
    const el = this.popup.element;
    for (const one of ["camp", "destroyed", "player", "none"]) el.classList.toggle(`base-window--${one}`, kind === one);

    if (payload && isPlayerCell(payload)) this.popup.setTitle(payload.b === CellType.OUTPOST ? "Outpost" : "Main yard");
    else this.popup.setTitle("Tribe camp");

    // Bookmark: a tool beside the name (a, c) or an icon plate at the end of the actions (b).
    parts.bookmarkButton.classList.toggle("yard-card__tool", this.variant !== "b");
    parts.bookmarkButton.classList.toggle("base-window__bookmark", true);
    if (this.variant !== "b") this.nameTools.replaceChildren(parts.bookmarkButton);
    else this.nameTools.replaceChildren();

    this.details.hidden = this.variant !== "b" || this.detailChips.childElementCount === 0;
    this.chips.hidden = this.chips.childElementCount === 0;

    this.arrangeStats(kind);
    this.arrangeSide(kind, payload);
    this.arrangeFoot(kind);
    this.arrangeStepper(kind);
    this.observer?.takeRecords();
  }

  private arrangeStats(kind: Kind): void {
    this.stats.replaceChildren();
    this.stats.hidden = this.variant !== "c" || kind === "none";
    if (this.stats.hidden) return;
    const payload = this.panel.shownPayload;
    const range = this.rangeChip?.textContent ?? "";
    const inRange = !!this.rangeChip?.classList.contains("mr2-chip--accent");
    const [rangeHead, rangeRest] = range.split(" · ");
    const near = (rangeRest ?? "").replace(/your /g, "").replace(/^next to/, "Next to");
    this.stats.append(this.stat("range", rangeHead || "Range", near, inRange ? "" : "base-window__stat--warn"));
    // neon r2: the health tile repeated the bar; only the range tile stays.
    void payload;
  }

  private stat(icon: GameIconName, label: string, value: string, extra: string): HTMLElement {
    const tile = make("div", `yard-card__stat base-window__stat ${extra}`);
    const art = make("span", "yard-card__stat-art");
    art.append(gameIcon(icon, { size: 32, decorative: true }));
    const words = make("span", "yard-card__stat-words");
    words.append(make("span", "yard-card__stat-label", label), make("span", "yard-card__stat-value", value));
    tile.append(art, words);
    return tile;
  }

  private arrangeSide(kind: Kind, payload: MapCell | undefined): void {
    this.sideBody.replaceChildren();
    this.sideSocial.replaceChildren();
    this.sideSocial.hidden = true;
    this.sideTag.replaceChildren();
    this.barCaption.hidden = true;
    this.bar.hidden = true;
    this.bar.classList.remove("base-window__bar--full", "base-window__bar--health", "base-window__bar--ready");
    this.sideNote.hidden = true;
    for (const extra of this.panel.parts.extras) extra.detail.classList.add("base-window__detail-hidden");

    if (kind === "camp" && payload && !isWaterCell(payload) && !isFogCell(payload)) {
      this.campSide(payload.dm, payload.bid);
      return;
    }
    if (kind === "destroyed" && payload && !isWaterCell(payload) && !isFogCell(payload)) {
      this.takeoverSide(payload.dm);
      return;
    }
    if (kind === "player") this.playerSide();
  }

  /** A live camp: the Repeat plan's army under the camp's damage bar. */
  private campSide(damage: number, baseid: string): void {
    const state = this.repeat?.view ?? { status: "none" as const };
    this.title("lastarmy", "Repeat plan");
    this.bar.hidden = false;
    this.barFill.style.width = `${Math.max(0, Math.min(100, damage))}%`;
    this.barCaption.hidden = false;
    this.barCaption.textContent = `${damage > 0 ? damage : 0}% damaged · take over at ${TAKEOVER_AT}%`;

    if (state.status !== "answered") {
      this.sideBody.append(make("p", "yard-card__empty base-window__empty", state.status === "failed" ? "Could not load your plan." : "Checking your plan…"));
      return;
    }
    const answer = state.answer;
    const plan = answer.plan;
    if (!plan) {
      const hint = this.repeat?.detail.querySelector(".auto-attack-action__line")?.textContent ?? "";
      const box = make("div", "yard-card__empty base-window__empty");
      box.append(make("strong", "base-window__empty-title", "No Repeat plan yet"), make("span", "", hint));
      this.sideBody.append(box);
      return;
    }
    const where = plan.recordedOn.baseid === baseid ? "From this camp" : `From ${plan.recordedOn.x}, ${plan.recordedOn.y}`;
    this.sideTag.textContent = `${where} · ${agoText(Date.now() / 1000 - plan.recordedAt)}`;
    this.sideTag.title = `Your attack on ${plan.tribe} level ${plan.level} at ${plan.recordedOn.x}, ${plan.recordedOn.y}`;
    this.sideBody.append(this.armyGrid(plan, answer.missing));
    // Anything still in the way (housing, fee, range): its own words under the army.
    if (this.repeat && this.repeat.button.disabled) {
      this.sideNote.hidden = false;
      this.repeat.detail.classList.remove("base-window__detail-hidden");
    }
  }

  private armyGrid(plan: PlanSummary, missing: readonly PlanShortfall[]): HTMLElement {
    const short = new Map<string, number>();
    for (const item of missing) if (item.kind === "monster") short.set(item.id, item.need - item.have);
    const grid = make("ul", `yard-card__grid base-window__army${this.variant === "b" ? " base-window__army--mini" : ""}`);
    grid.setAttribute("aria-label", "The army Repeat attack sends");
    const tiles: HTMLElement[] = [];
    for (const champion of plan.champions) {
      const picture = championPortrait(championByType(champion.t) ?? `G${champion.t}`, champion.l, "icon");
      tiles.push(this.tile(picture, championName(champion.t), `Lv ${champion.l}`, "base-window__tile--champion"));
    }
    const monsters = Object.entries(plan.monsters).filter(([, count]) => count > 0).sort((a, b) => b[1] - a[1]);
    for (const [id, count] of monsters) {
      const tile = this.tile(monsterPortrait(id, "icon"), monsterName(id), `×${formatAmount(count)}`, "");
      const gap = short.get(id);
      if (gap && gap > 0) {
        tile.classList.add("base-window__tile--short");
        tile.append(make("span", "base-window__short", `−${formatAmount(gap)}`));
        tile.title = `${monsterName(id)}: ${formatAmount(gap)} short`;
      }
      tiles.push(tile);
    }
    for (const id of new Set(plan.bombs)) {
      const bomb = BOMBS.find((one) => one.id === id);
      const tile = make("li", "yard-card__monster base-window__tile--bomb");
      tile.append(resourceIcon(resourceKeyOf(bomb?.resource ?? 1), { decorative: true, realm: "surface" }));
      const caption = make("span", "yard-card__caption");
      // "Big twigs", not "Big" alone (neon r2: a bare size read as a price).
      caption.append(make("span", "yard-card__count", catapultLabel(id).replace(/^Catapult, /, "").replace(/^./, (c) => c.toUpperCase())));
      tile.append(caption);
      tile.title = catapultLabel(id);
      tiles.push(tile);
    }
    if (this.variant === "b" && tiles.length > 5) {
      const more = make("li", "yard-card__monster base-window__more", `+${tiles.length - 4}`);
      grid.append(...tiles.slice(0, 4), more);
    } else grid.append(...tiles);
    return grid;
  }

  private tile(picture: Portrait, name: string, count: string, extra: string): HTMLElement {
    const tile = make("li", `yard-card__monster ${extra}`.trim());
    tile.title = `${name} ${count}`;
    const image = make("img", "yard-card__portrait");
    showPortrait(image, picture);
    image.alt = "";
    image.decoding = "async";
    image.draggable = false;
    if (picture.fallback !== null) {
      tile.classList.add("yard-card__monster--painted");
      image.addEventListener("load", () => {
        if (image.getAttribute("src") !== picture.src) tile.classList.remove("yard-card__monster--painted");
      });
    }
    const caption = make("span", "yard-card__caption");
    if (this.variant !== "b") caption.append(make("span", "yard-card__monster-name", name));
    caption.append(make("span", "yard-card__count", count));
    tile.append(image, caption);
    return tile;
  }

  /** A destroyed camp: Take over's price, ticked or crossed by what the player holds. */
  private takeoverSide(damage: number): void {
    // "Destroyed" is the game's 90% and over (`VICTORY_THRESHOLD`), so the bar shows the real damage.
    const shown = damage >= TAKEOVER_AT ? Math.min(100, damage) : 100;
    this.title("outpost", "Take over");
    this.bar.hidden = false;
    this.bar.classList.add("base-window__bar--full");
    this.barFill.style.width = `${shown}%`;
    this.barCaption.hidden = false;
    this.barCaption.textContent = `Destroyed ${shown}% · yours to take`;
    for (const chip of this.statusChips) this.sideTag.append(chip);

    const state = this.takeover?.view;
    if (!state || state.status !== "quoted") {
      this.sideBody.append(make("p", "yard-card__empty base-window__empty", state?.status === "failed" ? "Could not check the price." : "Checking the price…"));
      return;
    }
    const quote = state.quote;
    const blocked = this.blockedReason(quote);
    const pill = make("span", `base-window__pill base-window__pill--${blocked ? "blocked" : "ready"}`, blocked ? "Blocked" : "Ready");
    this.sideTag.prepend(pill);
    this.barCaption.textContent = blocked ? `Destroyed ${shown}%` : `Destroyed ${shown}% · yours to take`;
    // neon r2: green when it can be taken, red when it cannot.
    this.bar.classList.toggle("base-window__bar--ready", !blocked);

    const costs = make("div", "yard-card__stats base-window__costs");
    if (quote.resources !== undefined) {
      const ok = quote.affordable?.resources ?? true;
      const tile = make("div", `yard-card__stat base-window__cost${ok ? "" : " base-window__cost--short"}`);
      const piles = make("span", "base-window__piles");
      for (const key of ["r1", "r2", "r3", "r4"] as const) piles.append(resourceIcon(key, { decorative: true, realm: "surface" }));
      const words = make("span", "yard-card__stat-words");
      words.append(make("span", "yard-card__stat-label", "Resources"), make("span", "yard-card__stat-value", `${formatCompact(quote.resources)} each`));
      tile.append(piles, words, make("span", `base-window__tick base-window__tick--${ok ? "ok" : "no"}`, ok ? "✓" : "✗"));
      tile.title = `${formatAmount(quote.resources)} of each resource`;
      costs.append(tile);
    }
    if (quote.shiny !== undefined && !quote.shinyLocked) {
      const ok = quote.affordable?.shiny ?? true;
      const tile = make("div", `yard-card__stat base-window__cost${ok ? "" : " base-window__cost--short"}`);
      const piles = make("span", "base-window__piles");
      piles.append(resourceIcon("shiny", { decorative: true }));
      const words = make("span", "yard-card__stat-words");
      words.append(make("span", "yard-card__stat-label", "or Shiny"), make("span", "yard-card__stat-value", formatAmount(quote.shiny)));
      tile.append(piles, words, make("span", `base-window__tick base-window__tick--${ok ? "ok" : "no"}`, ok ? "✓" : "✗"));
      costs.append(tile);
    }
    this.sideBody.append(costs);
    if (blocked) this.sideBody.append(make("p", "base-window__reason", blocked));
  }

  /** Why Take over cannot run, in the window's words; null when it can. */
  private blockedReason(quote: TakeoverQuoteResponse): string | null {
    if (!quote.eligible) {
      if (quote.reason === "outOfRange") {
        const reach = this.rangeChip?.textContent ?? "";
        return reach ? reach.replace(" · ", ": ") : "Out of range of your Flingers";
      }
      return this.takeover?.detail.textContent?.trim() || "Cannot be taken over now.";
    }
    const canPay = (quote.affordable?.resources ?? true) || (!quote.shinyLocked && (quote.affordable?.shiny ?? true));
    if (!canPay) {
      const shiny = quote.shiny !== undefined && !quote.shinyLocked ? ` or ${formatAmount(quote.shiny)} Shiny` : "";
      return `Need ${formatCompact(quote.resources)} of each resource${shiny}`;
    }
    return null;
  }

  /** Another player's yard: whether it can be hit now, then (b) the social buttons. */
  private playerSide(): void {
    this.title("shield", "Status");
    const cards = make("div", "base-window__status");
    for (const chip of this.statusChips) {
      chip.classList.add("base-window__status-chip");
      cards.append(chip);
    }
    if (!this.statusChips.some((chip) => !chip.hidden)) {
      const open = make("span", "mr2-chip mr2-chip--accent base-window__status-chip base-window__status-chip--open");
      open.append(gameIcon("swords", { size: 24, decorative: true }), make("span", "", "No shield · open to attack"));
      cards.append(open);
    }
    this.sideBody.append(cards);
    if (this.variant === "b") {
      const parts = this.panel.parts;
      this.sideSocial.hidden = false;
      this.sideSocial.append(parts.social, parts.friendRow, parts.inviteRow);
    }
  }

  private title(icon: GameIconName, words: string): void {
    this.sideTitle.replaceChildren(gameIcon(icon, { size: 24, decorative: true }), make("span", "", words));
  }

  /** The action bar: one orange plate, the others brass. */
  private arrangeFoot(kind: Kind): void {
    const parts = this.panel.parts;
    const repeat = this.repeat?.button ?? null;
    const takeover = this.takeover?.button ?? null;
    const attack = parts.attackButton;
    const look = parts.viewYardButton;

    // The owner's rule: once destroyed, Repeat attack goes and Take over takes its place.
    if (repeat && kind === "destroyed") repeat.hidden = true;
    if (takeover && kind !== "destroyed") takeover.hidden = true;

    const repeatReady = !!repeat && !repeat.hidden && !repeat.disabled;
    // c: Repeat always in the first slot (neon r2: never swap places), orange only when it can run.
    const repeatFirst = this.variant === "c" && kind === "camp" && repeatReady;
    const order: (HTMLElement | null)[] =
      kind === "destroyed"
        ? [parts.liveBar, takeover, attack, look]
        : this.variant === "c"
          ? [parts.liveBar, repeat, attack, look]
          : [parts.liveBar, attack, repeat, look];
    if (this.variant === "b") {
      order.push(parts.bookmarkButton);
      const words = repeat?.querySelector("span:last-child");
      if (words) words.textContent = "Repeat";
    }
    this.mainRow.replaceChildren(...order.filter((node): node is HTMLElement => node !== null));

    // One orange plate.
    const primary = kind === "destroyed" ? takeover : repeatFirst ? repeat : attack;
    for (const button of [attack, repeat, takeover, look]) {
      if (!button) continue;
      const main = button === primary;
      button.classList.toggle("btn--primary", main);
      button.classList.toggle("btn--outline", !main);
    }
    // Take over greyed when it cannot be paid for (the window says why).
    if (takeover && kind === "destroyed" && this.takeover?.view.status === "quoted") {
      const quote = this.takeover.view.quote;
      if (quote.eligible && this.blockedReason(quote)) takeover.disabled = true;
    }

    if (kind === "player" && this.variant !== "b") {
      this.secondRow.replaceChildren(parts.social, parts.friendRow, parts.inviteRow);
      this.secondRow.hidden = false;
    } else {
      this.secondRow.replaceChildren();
      this.secondRow.hidden = true;
    }
  }

  private arrangeStepper(kind: Kind): void {
    const stepper = this.options.stepper;
    const cell = this.panel.shownCell;
    this.stepperRow.hidden = this.variant !== "c" || !stepper || !cell || kind === "player" || kind === "none";
    if (this.stepperRow.hidden || !stepper || !cell) return;
    const camps = stepper.camps(cell);
    const index = camps.findIndex((one) => one.col === cell.col && one.row === cell.row);
    const payload = this.panel.shownPayload;
    const kin = payload && !isWaterCell(payload) && !isFogCell(payload) && !isPlayerCell(payload) ? `${payload.n} ${payload.l}` : "Camps";
    this.stepText.textContent =
      camps.length === 0 ? `No other live ${kin} in range` : index >= 0 ? `${kin} · ${index + 1} of ${camps.length}` : `${camps.length} live ${kin} in range`;
    this.stepText.title = "Live camps of this tribe and level that your Flingers reach";
    this.stepPrev.disabled = camps.length < 2 && index >= 0;
    this.stepNext.disabled = camps.length < 2 && index >= 0;
  }

  private step(direction: 1 | -1): void {
    const stepper = this.options.stepper;
    const cell = this.panel.shownCell;
    if (!stepper || !cell) return;
    const camps = stepper.camps(cell);
    if (camps.length === 0) return;
    const index = camps.findIndex((one) => one.col === cell.col && one.row === cell.row);
    const next = camps[(index + direction + camps.length) % camps.length];
    if (next) stepper.go(next);
  }
}
