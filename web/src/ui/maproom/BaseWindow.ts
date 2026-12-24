import type { PlanShortfall, PlanSummary } from "@/api/autoAttack";
import { whyArea } from "@/ui/yard/whyBubble";
import { CellType, isFogCell, isPlayerCell, isWaterCell, type MapCell, type TakeoverQuoteResponse } from "@/api/types";
import { BOMBS, championByType, monsterName } from "@/game/combat/rules";
import type { OffsetCell } from "@/game/HexGrid";
import { championPortrait, monsterPortrait, showPortrait, type Portrait } from "@/game/portraits";
import { agoText, catapultLabel, feeLabel, movesLineText, puttyAmount } from "@/ui/attack/autoAttackText";
import { icon as lineIcon } from "@/ui/maproom1/icons";
import { championName } from "@/ui/attack/ArmyPanel";
import { championHealthBar, championHealthWords } from "@/ui/attack/championHealthBar";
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
 * The map's base window (owner, 1 Dec 2026, direction a "Mirror & Merge").
 *
 * Every base on Map Room 2 that is not the player's own (tribe camps, other
 * players' main yards and outposts) opens this centred window in the "Your
 * outpost" frame (`YardCard`, yard-card.css) instead of the old side panel.
 * The player's own yards keep `YardCard`; water, fog and empty cells open
 * nothing.
 *
 * Left: the base (picture, name, level, where, its chips). Right: on a live
 * camp the Repeat plan's army under the camp's health bar (owner, 2 Dec 2026:
 * it drains to 0 as damage rises, a mark at 10% health where Take over
 * starts); on a destroyed camp the Take over price, ticked or
 * crossed by what the player holds; on a player's yard whether it can be hit.
 *
 * All of `CellPanel`'s logic stays where it was: this window builds one,
 * never mounts it, and re-hosts its parts. Repeat attack (`AutoAttackControl`)
 * and Take over (`TakeoverControl`) come in as the panel's extra actions.
 *
 * The owner's rules for the buttons ({@link baseActions}):
 * - Below 90% damage: Attack (the orange plate), Repeat attack, Look inside.
 * - From 90% (the game's "destroyed", `VICTORY_THRESHOLD`): Repeat attack
 *   goes, Take over comes as the orange plate, greyed with the reason when
 *   the player cannot pay or reach it. Attack stays usable to 99%.
 * - At 100% Attack still shows but cannot be pressed (`attackEntry.ts`).
 * - Repeat attack starts straight away (no "Attack now" sheet: the window
 *   shows the army and the fee); the window steps aside so the map is clear
 *   when the result closes.
 *
 * No scrim: taps go through to the map around it, so tapping the next base
 * swaps the window and tapping water closes it.
 */

const make = <K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text?: string): HTMLElementTagNameMap[K] => {
  const node = document.createElement(tag);
  node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
};

/** A phone on its side: the base window's columns scroll on their own (base-window.css). */
const PHONE_SIDEWAYS_QUERY = "(min-width: 620.02px) and (max-height: 500px)";
/** A computer or a tablet: the base's column and the plan's side by side, both tall. */
const WIDE_QUERY = "(min-width: 620.02px) and (min-height: 500.02px)";

/** The smallest a long name is drawn before its longest word may break after all. */
export const NAME_MIN_PX = 12;

/**
 * A name breaks between its words only (window sheet, 19 Dec 2026:
 * "Bramblefooti / ngton"): from its CSS size, a pixel down at a time until
 * its longest word fits the name's line, never below {@link NAME_MIN_PX};
 * only a word too long even then may break (`base-window__name--break`).
 */
export const fitName = (title: HTMLElement): void => {
  title.style.removeProperty("font-size");
  title.classList.remove("base-window__name--break");
  const line = title.parentElement;
  const room = line?.clientWidth ?? 0;
  if (room <= 0) return;
  const over = (): boolean => title.scrollWidth > room + 1;
  let size = Number.parseFloat(getComputedStyle(title).fontSize);
  while (over() && size > NAME_MIN_PX) {
    size -= 1;
    title.style.fontSize = `${size}px`;
  }
  if (over()) title.classList.add("base-window__name--break");
};

/** The game's "destroyed" (`VICTORY_THRESHOLD`): Take over from here. */
export const TAKEOVER_AT = 90;

/** The health a camp has left at `damage` percent (owner, 2 Dec 2026: the bar drains to 0). */
export const campHealth = (damage: number): number => Math.max(0, Math.min(100, 100 - Math.max(0, damage)));

/** The bar's fill by health, as the map's own camp health bars (`campHealthColour`): over half, to a quarter, below. */
export const healthTone = (health: number): "good" | "hurt" | "low" => (health > 50 ? "good" : health > 25 ? "hurt" : "low");

/** What the window shows: a live camp, a destroyed one, another player's yard, or nothing. */
export type BaseKind = "camp" | "destroyed" | "player" | "none";

/** Whether a cell gets a window: a camp or a player's yard (not water, fog or nothing). */
export const isBaseCell = (payload: MapCell | undefined): boolean =>
  !!payload && !isWaterCell(payload) && !isFogCell(payload) && (isPlayerCell(payload) || payload.b === CellType.WILD_MONSTER);

export const baseKindOf = (payload: MapCell | undefined): BaseKind => {
  if (!payload || !isBaseCell(payload) || isWaterCell(payload) || isFogCell(payload)) return "none";
  if (isPlayerCell(payload)) return "player";
  return payload.d === 1 || payload.dm >= TAKEOVER_AT ? "destroyed" : "camp";
};

/** One of the window's action plates. */
export type BaseAction = "takeover" | "attack" | "repeat" | "look";

/** What the buttons' owners say about themselves, for {@link baseActions}. */
export interface BaseActionsInput {
  readonly kind: BaseKind;
  /** Repeat attack's button is shown by its control (the camp has a plan). */
  readonly repeatShown: boolean;
  /** Take over's button is shown by its control (a camp, or an outpost's one chance). */
  readonly takeoverShown: boolean;
}

/** Which plates show, in order, and which one is orange. */
export interface BaseActions {
  readonly order: readonly BaseAction[];
  readonly primary: BaseAction | null;
}

/**
 * The owner's button rules (1 Dec 2026) as a table: a live camp offers
 * Attack, Repeat attack and Look inside; a destroyed one Take over first,
 * then Attack and Look inside; a player's yard Attack and Look inside, with
 * Take over first while its outpost's one chance runs. Whether each can be
 * pressed is its own owner's say (`attackRefusal`, the controls).
 */
export const baseActions = ({ kind, repeatShown, takeoverShown }: BaseActionsInput): BaseActions => {
  switch (kind) {
    case "camp":
      return { order: repeatShown ? ["attack", "repeat", "look"] : ["attack", "look"], primary: "attack" };
    case "destroyed":
    case "player":
      return takeoverShown ? { order: ["takeover", "attack", "look"], primary: "takeover" } : { order: ["attack", "look"], primary: "attack" };
    case "none":
      return { order: [], primary: null };
  }
};

/**
 * Why Take over cannot run, in the window's words, or null when it can:
 * not eligible (out of range, protected, …: `refusal`, the control's words;
 * `reach`, the range chip's) or neither price affordable.
 */
export const takeoverBlockedReason = (quote: TakeoverQuoteResponse, refusal: string, reach: string): string | null => {
  if (!quote.eligible) {
    if (quote.reason === "outOfRange") return reach ? reach.replace(" · ", ": ") : "Out of range of your Flingers";
    return refusal || "Cannot be taken over now.";
  }
  const canPay = (quote.affordable?.resources ?? true) || (!quote.shinyLocked && (quote.affordable?.shiny ?? true));
  if (canPay) return null;
  const shiny = quote.shiny !== undefined && !quote.shinyLocked ? ` or ${formatAmount(quote.shiny)} Shiny` : "";
  // Short enough for one line on a phone (neon r2).
  return `Need ${formatCompact(quote.resources)} each${shiny}`;
};

export type BaseWindowOptions = CellPanelOptions;

export class BaseWindow {
  readonly popup: Popup;

  private readonly panel: CellPanel;
  private readonly repeat: AutoAttackControl | null;
  private readonly takeover: TakeoverControl | null;

  private readonly head: HTMLElement;
  private readonly nameTools: HTMLElement;
  private readonly chips: HTMLElement;
  private readonly sideTitle: HTMLElement;
  private readonly sideTag: HTMLElement;
  /** Under the plan's head: which attack it repeats, and when it was played. */
  private readonly planFrom: HTMLElement;
  private readonly bar: HTMLElement;
  private readonly barFill: HTMLElement;
  private readonly barCaption: HTMLElement;
  private readonly sideBody: HTMLElement;
  private readonly sideNote: HTMLElement;
  private readonly mainRow: HTMLElement;
  /** Over the plates: why a greyed one cannot be pressed, always in sight (neon r1). */
  private readonly footNote: HTMLElement;
  private readonly secondRow: HTMLElement;
  private readonly observer: MutationObserver | null;
  /** Fits the name again when its line changes width (a turned phone, the fonts arriving). */
  private readonly nameWidth: ResizeObserver | null;
  /** Chips that say where a player's yard stands (protected, truce, an outpost's one chance): the right column's. */
  private statusChips: HTMLElement[] = [];
  private rangeChip: HTMLElement | null = null;
  private stopHints: () => void = () => undefined;
  /** Look inside's (View yard's) short word on a phone. */
  private readonly lookShort: HTMLElement;
  /** Take over greyed by this window (the price), so it can be given back when the price is met. */
  private takeoverGreyed = false;

  private readonly options: BaseWindowOptions;
  /** Over the plates on a phone on its side: Repeats left beside the reasons (empty elsewhere). */
  private readonly noteRow: HTMLElement;
  /** The plan's column, where Repeats left sits (but on a phone on its side). */
  private readonly side: HTMLElement;
  /** A phone on its side (the layout whose columns scroll), or null without matchMedia. */
  private readonly sideways: MediaQueryList | null;
  /** The base's column (left). */
  private readonly about: HTMLElement;
  /** A computer or a tablet (the two columns side by side), or null without matchMedia. */
  private readonly wide: MediaQueryList | null;

  constructor(options: BaseWindowOptions) {
    this.options = options;
    // The panel tells after every redraw, its guard timer's too, so the window never goes stale.
    this.panel = new CellPanel({ ...options, onUpdated: () => this.relayout() });
    const parts = this.panel.parts;
    this.repeat = (parts.extras.find((one) => one instanceof AutoAttackControl) as AutoAttackControl | undefined) ?? null;
    this.takeover = (parts.extras.find((one) => one instanceof TakeoverControl) as unknown as TakeoverControl | undefined) ?? null;

    this.popup = new Popup({
      title: "Tribe camp",
      // `kit win-maproom`: the junkyard kit (kit.css, yard-card.css; owner
      // 18 Dec 2026), and the map's root class for a background variant.
      className: "yard-card base-window kit win-maproom",
      onClose: () => {
        this.sideways?.removeEventListener("change", this.onSidewaysChange);
        this.wide?.removeEventListener("change", this.onSidewaysChange);
        this.observer?.disconnect();
        this.nameWidth?.disconnect();
        this.stopHints();
        this.panel.close();
      },
    });

    // ── Left: the base ──
    const titles = make("div", "base-window__titles");
    const nameLine = make("div", "base-window__nameline");
    nameLine.append(parts.title, parts.level);
    titles.append(nameLine, parts.subtitle);
    this.nameTools = make("div", "base-window__tools");
    this.head = make("div", "base-window__head");
    this.head.append(parts.picture, titles, this.nameTools);
    this.chips = make("div", "yard-card__chips base-window__chips");

    const about = make("section", "yard-card__about base-window__about");
    this.about = about;
    about.append(this.head, this.chips, parts.flinger, parts.attackNote, parts.more);

    // ── Right: the plan, the price or the status ──
    this.sideTitle = make("h3", "yard-card__housed-title base-window__side-title");
    this.sideTag = make("span", "yard-card__housed-count base-window__side-tag");
    const sideHead = make("div", "yard-card__housed-head");
    sideHead.append(this.sideTitle, this.sideTag);
    this.planFrom = make("p", "base-window__plan-from");
    // The camp's health: full when fresh, draining to 0; the zone below 10% is where Take over starts.
    this.bar = make("div", "yard-card__bar base-window__bar");
    this.bar.setAttribute("role", "meter");
    this.bar.setAttribute("aria-valuemin", "0");
    this.bar.setAttribute("aria-valuemax", "100");
    this.barFill = make("span", "yard-card__bar-fill");
    const zone = make("span", "base-window__bar-zone");
    zone.style.width = `${100 - TAKEOVER_AT}%`;
    const marker = make("span", "base-window__bar-marker");
    marker.style.left = `${100 - TAKEOVER_AT}%`;
    marker.title = `Take over from ${100 - TAKEOVER_AT}% health`;
    this.bar.append(zone, this.barFill, marker);
    this.barCaption = make("p", "base-window__bar-caption");
    this.sideBody = make("div", "base-window__side-body");
    this.sideNote = make("div", "base-window__side-note");
    const side = make("section", "yard-card__housed base-window__side");
    // The camp's damage first, on its own (neon r1: under "Repeat plan" it read as the plan's damage).
    side.append(this.bar, this.barCaption, sideHead, this.planFrom, this.sideBody, this.sideNote);
    for (const extra of parts.extras) this.sideNote.append(extra.detail);
    this.side = side;

    const columns = make("div", "yard-card__columns base-window__columns");
    columns.append(about, side);
    this.popup.setContent(columns);

    // ── Foot ──
    this.mainRow = make("div", "yard-card__row yard-card__row--main base-window__row");
    this.secondRow = make("div", "yard-card__row yard-card__row--second base-window__row");
    const foot = make("footer", "yard-card__foot base-window__foot");
    this.footNote = make("p", "base-window__foot-note u-visually-hidden");
    this.footNote.setAttribute("role", "status");
    foot.append(whyArea(this.mainRow), this.secondRow);
    // A phone on its side: Repeats left and the reasons share one line over the plates.
    this.noteRow = make("div", "base-window__note-row");
    this.popup.element.append(this.footNote, this.noteRow, foot);
    // Repeats left (owner, beta 12, spot A): last in the plan's column, right
    // above the Repeat attack plate; on a phone on its side, where the column
    // scrolls, one line over the plates so it never scrolls out of sight.
    this.sideways = typeof window.matchMedia === "function" ? window.matchMedia(PHONE_SIDEWAYS_QUERY) : null;
    this.sideways?.addEventListener("change", this.onSidewaysChange);
    this.wide = typeof window.matchMedia === "function" ? window.matchMedia(WIDE_QUERY) : null;
    this.wide?.addEventListener("change", this.onSidewaysChange);
    this.placeMeter();

    // The plates' own classes, so the phone layout can tell them apart.
    parts.attackButton.classList.add("base-window__attack");
    parts.viewYardButton.classList.add("base-window__look");
    this.repeat?.button.classList.add("base-window__repeat");
    this.takeover?.button.classList.add("base-window__takeover");
    // Take over wears a picture like the plates beside it (neon r1).
    if (this.takeover && !this.takeover.button.querySelector(".map-icon")) {
      const words = make("span", "", this.takeover.button.textContent ?? "Take over");
      this.takeover.button.replaceChildren(lineIcon("home", 18, "map-icon"), words);
    }
    // "Invite to my outpost" is one of four small plates here: "Invite", the rest in its tooltip.
    const invite = parts.inviteRow.querySelector<HTMLElement>(".mr2-cell__invite-other");
    const inviteWords = invite?.querySelector("span:last-child");
    if (invite && inviteWords) {
      invite.setAttribute("aria-label", invite.title || "Invite to my outpost");
      inviteWords.textContent = "Invite";
    }
    // Phones show short words on the plates, as the outpost window does ("Repeat", "Look").
    const repeatWords = this.repeat?.button.querySelector("span");
    if (repeatWords) {
      repeatWords.classList.add("yard-card__label", "yard-card__label--long");
      repeatWords.after(make("span", "yard-card__label yard-card__label--short", "Repeat"));
    }
    parts.viewYardLabel.classList.add("yard-card__label", "yard-card__label--long");
    this.lookShort = make("span", "yard-card__label yard-card__label--short");
    parts.viewYardLabel.after(this.lookShort);
    const sword = this.repeat?.button.querySelector("svg");
    if (sword) sword.replaceWith(lineIcon("respawn", 18, "map-icon"));
    // Repeat attack runs at once (or opens "Move and attack"): the window steps aside so the
    // map is clear when the result closes, and the next camp is one tap away.
    this.repeat?.button.addEventListener("click", () => {
      if (!this.repeat?.button.disabled) queueMicrotask(() => this.close());
    });
    // What scrolls fades where more is (the outpost window's way): the body upright, each column on its side.
    const stops = [yardCardScrollHint(this.popup.body), yardCardScrollHint(about, "yard-card__about"), yardCardScrollHint(side, "base-window__side")];
    this.stopHints = () => {
      for (const stop of stops) stop();
    };
    let nameRoom = -1;
    this.nameWidth =
      typeof ResizeObserver === "function"
        ? new ResizeObserver(() => {
            const room = parts.title.parentElement?.clientWidth ?? 0;
            if (room === nameRoom) return;
            nameRoom = room;
            fitName(parts.title);
          })
        : null;
    if (parts.title.parentElement) this.nameWidth?.observe(parts.title.parentElement);
    void document.fonts?.ready.then(() => fitName(parts.title));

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
    this.watchAbove(container);
    return this;
  }

  /**
   * A window opened over this one from it (Attack's army window, Take over's,
   * a truce): this one steps out of sight until it goes, so two framed windows
   * never stack with both name plates showing.
   */
  private watchAbove(container: HTMLElement): void {
    if (typeof MutationObserver !== "function") return;
    const backdrop = this.popup.backdrop;
    const update = (): void => {
      let above = false;
      for (let next = backdrop.nextElementSibling; next; next = next.nextElementSibling) {
        if (next instanceof HTMLElement && !next.hidden && (next.classList.contains("popup-backdrop") || next.querySelector(".panel"))) above = true;
      }
      backdrop.classList.toggle("base-window__backdrop--under", above);
    };
    const watcher = new MutationObserver(update);
    watcher.observe(container, { childList: true });
    const stop = this.stopHints;
    this.stopHints = () => {
      stop();
      watcher.disconnect();
    };
  }

  show(cell: OffsetCell, payload: MapCell | undefined): void {
    this.panel.show(cell, payload);
  }

  update(payload: MapCell | undefined, live = false): void {
    this.panel.update(payload, live);
  }

  /**
   * At the cap on a phone on its side, Repeats left (0 / 100, when the next is
   * back) is the line over the plates already: the reason is not said again
   * (astra r1: the extra line hid the army).
   */
  private capSaidOverPlates(): boolean {
    return !!this.repeat?.capped && this.repeat.meter.classList.contains("auto-attack-meter--row");
  }

  /** On turning the phone: the meter moves, and the reasons over the plates are said again. */
  private readonly onSidewaysChange = (): void => {
    this.placeMeter();
    this.relayout();
  };

  /** Repeats left in the plan's column, or over the plates (beside the reasons) on a phone on its side. */
  private readonly placeMeter = (): void => {
    const meter = this.repeat?.meter;
    if (!meter) return;
    const row = this.sideways?.matches ?? false;
    meter.classList.toggle("auto-attack-meter--row", row);
    // One line, so the plan's column (which scrolls there) loses no more height than the reasons took.
    if (row) {
      if (meter.parentElement !== this.noteRow) this.noteRow.append(meter, this.footNote);
    } else {
      if (this.footNote.parentElement === this.noteRow) this.noteRow.before(this.footNote);
      if (meter.parentElement !== this.side) this.side.append(meter);
    }
  };

  /** After the panel drew: its parts into this window's places. */
  private relayout(): void {
    this.arrangeBadge();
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

  /** Lays the window out again: for the tests, once the controls' answers are in. */
  refresh(): void {
    this.arrange();
  }

  /* ── Layout ──────────────────────────────────────────────────────────── */

  /**
   * A friend's badge, which the panel just drew before the name, beside the
   * level instead, so the name has the whole line (neon r1: it wrapped above a
   * long name, or pushed it into the Bookmark tool).
   */
  private arrangeBadge(): void {
    const parts = this.panel.parts;
    parts.level.parentElement?.querySelector(":scope > .base-window__badge")?.remove();
    const badge = parts.title.querySelector(".mr2-cell__friend");
    if (!badge) return;
    badge.classList.add("base-window__badge");
    parts.level.after(badge);
    parts.title.textContent = (parts.title.textContent ?? "").trim();
  }

  /** Moves the chips the panel just drew into this window's places. */
  private arrangeChips(): void {
    const parts = this.panel.parts;
    const drawn = [...parts.chips.children] as HTMLElement[];
    if (drawn.length === 0) return;
    const kind = baseKindOf(this.panel.shownPayload);
    this.chips.replaceChildren();
    this.statusChips = [];
    this.rangeChip = null;
    const visible: HTMLElement[] = [];
    for (const chip of drawn) {
      const cls = chip.classList;
      const text = chip.textContent ?? "";
      const isTakeover = cls.contains("takeover-action__chip");
      const isRange = !isTakeover && (cls.contains("mr2-chip--accent") || cls.contains("mr2-chip--warning")) && /range/i.test(text);
      if (isRange) this.rangeChip = chip;
      if (isTakeover || (kind === "player" && cls.contains("mr2-chip--info") && /Protected|Truce|Busy|Invite pending/.test(text))) {
        this.statusChips.push(chip);
        continue;
      }
      // On a camp the bar says the damage (a scratch's "Damaged" included), and open ground says nothing.
      if (kind !== "player" && (cls.contains("mr2-chip--danger") || cls.contains("mr2-chip--open"))) continue;
      visible.push(chip);
    }
    // The long range chip first, so the short ones (neighbours, height) share a line (neon r1).
    visible.sort((a, b) => Number(b === this.rangeChip) - Number(a === this.rangeChip));
    this.chips.append(...visible);
    // Chips not shown stay alive off screen (the panel and Repeat attack still read and toggle them).
    for (const chip of drawn) if (!this.chips.contains(chip) && !this.statusChips.includes(chip)) parts.chips.append(chip);
    parts.chips.hidden = true;
  }

  /** Puts the head, the right column and the buttons in place for what is shown. */
  private arrange(): void {
    const parts = this.panel.parts;
    const payload = this.panel.shownPayload;
    const kind = baseKindOf(payload);
    const el = this.popup.element;
    for (const one of ["camp", "destroyed", "player", "none"]) el.classList.toggle(`base-window--${one}`, kind === one);

    if (payload && isPlayerCell(payload)) this.popup.setTitle(payload.b === CellType.OUTPOST ? "Outpost" : "Main yard");
    else this.popup.setTitle("Tribe camp");

    // A long word in the name (a player's, "Legionnaire") a size down, so it is not split.
    const longest = Math.max(0, ...(parts.title.textContent ?? "").split(/\s+/).map((word) => word.length));
    el.classList.toggle("base-window--long-name", longest >= 10);
    fitName(parts.title);


    // "Wild monsters" and "241, 210" on lines of their own, as on the outpost window (neon r1: a
    // wrapped line left a dangling "·").
    const subtitle = parts.subtitle.textContent ?? "";
    const split = subtitle.lastIndexOf(" · ");
    if (split > 0 && !parts.subtitle.querySelector(".base-window__where")) {
      parts.subtitle.replaceChildren(
        make("span", "base-window__what", subtitle.slice(0, split)),
        " ",
        make("span", "base-window__where", subtitle.slice(split + 3)),
      );
    }

    const look = parts.viewYardLabel.textContent ?? "";
    this.lookShort.textContent = look === "Look inside" ? "Look" : look === "View yard" ? "View" : look;

    // Bookmark: a tool beside the name, as on the outpost window.
    parts.bookmarkButton.classList.add("yard-card__tool", "base-window__bookmark");
    this.nameTools.replaceChildren(parts.bookmarkButton);
    this.chips.hidden = this.chips.childElementCount === 0;

    this.arrangeSide(kind, payload);
    this.placeState(kind);
    this.arrangeFoot(kind);
    this.observer?.takeRecords();
  }

  /**
   * A tribe camp on a computer or a tablet (owner, 21 Dec 2026, layout A):
   * the camp's health and what the plan is short of stand in the camp's own
   * column under its name, which was mostly empty; the plan's column keeps
   * the plan, its army and Repeats left. A phone keeps them over the army.
   */
  private placeState(kind: BaseKind): void {
    const left = kind === "camp" && (this.wide?.matches ?? false);
    this.popup.element.classList.toggle("base-window--state-left", left);
    if (left) {
      if (this.bar.parentElement !== this.about) this.about.append(this.bar, this.barCaption, this.sideNote);
    } else if (this.bar.parentElement !== this.side) {
      this.side.prepend(this.bar, this.barCaption);
      const meter = this.repeat?.meter;
      if (meter && meter.parentElement === this.side) meter.before(this.sideNote);
      else this.side.append(this.sideNote);
    }
  }

  private arrangeSide(kind: BaseKind, payload: MapCell | undefined): void {
    this.sideBody.replaceChildren();
    this.sideTag.replaceChildren();
    this.sideTag.removeAttribute("title");
    this.planFrom.hidden = true;
    this.barCaption.hidden = true;
    this.bar.hidden = true;
    this.bar.classList.remove("base-window__bar--good", "base-window__bar--hurt", "base-window__bar--low", "base-window__bar--empty");
    this.sideNote.hidden = true;
    for (const extra of this.panel.parts.extras) extra.detail.classList.add("base-window__detail-hidden");
    this.repeat?.meter.classList.add("base-window__detail-hidden");

    if (kind === "camp" && payload && !isWaterCell(payload) && !isFogCell(payload)) this.campSide(payload.dm, payload.bid);
    else if (kind === "destroyed" && payload && !isWaterCell(payload) && !isFogCell(payload)) this.takeoverSide(payload.dm);
    else if (kind === "player") this.playerSide();
  }

  /**
   * The health bar at `damage` percent, and its line: a heart and the health
   * left, then (neon, 2 Dec) the flag and where Take over starts ("at", not
   * "≤": the display font has no "≤"), or `after`.
   * `said` replaces the number (a scratched camp reads "<100%").
   */
  private showHealth(damage: number, after: { take: boolean; words?: string | undefined }, said?: string): void {
    const health = campHealth(damage);
    this.bar.hidden = false;
    this.bar.classList.add(`base-window__bar--${healthTone(health)}`);
    this.bar.classList.toggle("base-window__bar--empty", health <= 0);
    this.bar.setAttribute("aria-valuenow", String(health));
    this.bar.setAttribute("aria-label", `Camp health ${health}%`);
    this.barFill.style.width = `${health}%`;
    this.barCaption.hidden = false;
    const shown = said ?? `${health}%`;
    const line: (Node | string)[] = [gameIcon("health", { size: 16, decorative: true }), make("span", "base-window__health", shown)];
    if (after.take) line.push(make("span", "base-window__dot", "·"), gameIcon("outpost", { size: 16, decorative: true }), make("span", "", `Take over at ${100 - TAKEOVER_AT}%`));
    else if (after.words) line.push(make("span", "base-window__dot", "·"), make("span", "", after.words));
    this.barCaption.replaceChildren(...line);
  }

  /** A live camp: the Repeat plan's army under the camp's health bar. */
  private campSide(damage: number, baseid: string): void {
    const state = this.repeat?.view ?? { status: "none" as const };
    this.title("lastarmy", "Repeat plan");
    const answer = state.status === "answered" ? state.answer : null;
    // A camp scratched below 1% reads 0% but will not save a plan (patch 8.3): say it is damaged.
    const scratched = !!answer && answer.fresh === false && damage <= 0;
    // A scratch below 1% never reads 100%: the camp is not full health, so no plan saves (neon, 2 Dec).
    this.showHealth(damage, { take: true }, scratched ? "<100%" : undefined);

    if (!answer) {
      if (!this.repeat) return;
      this.sideBody.append(make("p", "yard-card__empty base-window__empty", state.status === "failed" ? "Could not load your plan." : "Checking your plan…"));
      return;
    }
    const plan = answer.plan;
    if (!plan) {
      // One short hint (rule 9; UX review, batch 2): how a plan is made, in six words.
      const box = make("div", "yard-card__empty base-window__empty");
      box.append(make("strong", "base-window__empty-title", "No Repeat plan yet"), make("span", "", "Win at full health to save one."));
      this.sideBody.append(box);
      return;
    }
    const where = plan.recordedOn.baseid === baseid ? "From this camp" : `From ${plan.recordedOn.x}, ${plan.recordedOn.y}`;
    this.planFrom.hidden = false;
    this.planFrom.textContent = `${where} · ${agoText(Date.now() / 1000 - plan.recordedAt)}`;
    this.planFrom.title = `Your attack on ${plan.tribe} level ${plan.level} at ${plan.recordedOn.x}, ${plan.recordedOn.y}`;
    // The putty fee is burned before the attack starts (owner, 20 Nov 2026): in the plan's head, since
    // no sheet asks (neon r1: under the army it fell out of sight on a phone on its side).
    const fee = answer.fee ?? 0;
    if (fee > 0) {
      const lack = answer.missing.find((item) => item.kind === "fee");
      const short = lack ? lack.need - lack.have : 0;
      const pill = make("span", `base-window__fee${short > 0 ? " base-window__fee--short" : ""}`);
      const said = short > 0 ? `${feeLabel(fee)}. Putty: ${puttyAmount(short, "up")} short` : feeLabel(fee);
      pill.title = said;
      pill.setAttribute("aria-label", said);
      pill.append(make("span", "base-window__fee-word", "Fee"), resourceIcon("r3", { decorative: true, realm: "surface" }), make("span", "", puttyAmount(fee)));
      this.sideTag.append(pill);
    }
    this.sideBody.append(this.armyGrid(plan, answer.missing));
    this.repeat?.meter.classList.remove("base-window__detail-hidden");
    // At the cap the meter and the greyed plate say it all (0 / 100, when the next is back).
    if (this.repeat?.capped) return;
    if (this.repeat && this.repeat.button.disabled) {
      // Anything in the way (monsters, housing, putty, range, someone attacking): its own words under the army.
      this.sideNote.hidden = false;
      this.repeat.detail.classList.remove("base-window__detail-hidden");
    } else {
      // Smart Repeat attack: monsters move in first, and "Move and attack" shows where from before anything moves.
      const moves = answer.moves?.length ?? 0;
      if (moves > 0) this.sideBody.append(make("p", "base-window__moves", `${movesLineText(moves)} first: you see them before they move.`));
    }
  }

  private armyGrid(plan: PlanSummary, missing: readonly PlanShortfall[]): HTMLElement {
    const short = new Map<string, number>();
    for (const item of missing) if (item.kind === "monster") short.set(item.id, item.need - item.have);
    const grid = make("ul", "yard-card__grid base-window__army");
    grid.setAttribute("aria-label", "The army Repeat attack sends");
    for (const champion of plan.champions) {
      const picture = championPortrait(championByType(champion.t) ?? `G${champion.t}`, champion.l, "icon");
      const tile = this.tile(picture, championName(champion.t), `Lv ${champion.l}`, "base-window__tile--champion");
      const health = championHealthBar(champion);
      if (health) {
        tile.append(health);
        tile.title += `, ${championHealthWords(champion)}`;
      }
      grid.append(tile);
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
      grid.append(tile);
    }
    for (const id of new Set(plan.bombs)) {
      const bomb = BOMBS.find((one) => one.id === id);
      const tile = make("li", "yard-card__monster base-window__tile--bomb");
      tile.append(resourceIcon(resourceKeyOf(bomb?.resource ?? 1), { decorative: true, realm: "surface" }));
      const caption = make("span", "yard-card__caption");
      // "Big twigs", not "Big" alone (neon r2: a bare size read as a price).
      caption.append(make("span", "yard-card__count", catapultLabel(id).replace(/^Catapult, | jam$/g, "").replace(/^./, (c) => c.toUpperCase())));
      tile.append(caption);
      tile.title = catapultLabel(id);
      grid.append(tile);
    }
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
    caption.append(make("span", "yard-card__monster-name", name), make("span", "yard-card__count", count));
    tile.append(image, caption);
    return tile;
  }

  /** A destroyed camp: Take over's price, ticked or crossed by what the player holds. */
  private takeoverSide(damage: number): void {
    const shown = Math.max(TAKEOVER_AT, Math.min(100, damage));
    const health = campHealth(shown);
    this.title("outpost", "Take over");
    // Take over's "Ready" or "Can't afford" is right below: the line says only the health (neon, 2 Dec).
    this.showHealth(shown, { take: false, words: health <= 0 ? "Destroyed" : undefined });
    for (const chip of this.statusChips) this.sideTag.append(chip);

    const state = this.takeover?.view;
    if (!state || state.status !== "quoted") {
      this.sideBody.append(make("p", "yard-card__empty base-window__empty", state?.status === "failed" ? "Could not check the price." : "Checking the price…"));
      return;
    }
    const quote = state.quote;
    const blocked = this.blockedReason(quote);
    const cost = blocked !== null && quote.eligible;
    const pill = make("span", `base-window__pill base-window__pill--${blocked ? "blocked" : "ready"}`, blocked ? (cost ? "Can't afford" : "Blocked") : "Ready");
    this.sideTag.prepend(pill);

    const costs = make("div", "yard-card__stats base-window__costs");
    if (quote.resources !== undefined) {
      const ok = quote.affordable?.resources ?? true;
      const tile = make("div", `yard-card__stat base-window__cost${ok ? "" : " base-window__cost--short"}`);
      const piles = make("span", "base-window__piles");
      for (const key of ["r1", "r2", "r3", "r4"] as const) piles.append(resourceIcon(key, { decorative: true, realm: "surface" }));
      const head = make("span", "base-window__cost-head");
      head.append(piles, make("span", "yard-card__stat-label", "Resources"));
      tile.append(head, make("span", "yard-card__stat-value", `${formatCompact(quote.resources)} each`), this.tickMark(ok));
      tile.title = `${formatAmount(quote.resources)} of each resource`;
      costs.append(tile);
    }
    if (quote.shiny !== undefined && !quote.shinyLocked) {
      const ok = quote.affordable?.shiny ?? true;
      const tile = make("div", `yard-card__stat base-window__cost${ok ? "" : " base-window__cost--short"}`);
      const piles = make("span", "base-window__piles");
      piles.append(resourceIcon("shiny", { decorative: true }));
      const head = make("span", "base-window__cost-head");
      head.append(piles, make("span", "yard-card__stat-label", "or Shiny"));
      tile.append(head, make("span", "yard-card__stat-value", formatAmount(quote.shiny)), this.tickMark(ok));
      costs.append(tile);
    }
    if (costs.childElementCount > 0) this.sideBody.append(costs);
    // Both ticked: the next step asks which to spend (neon r1: it read as if Shiny went at once).
    const both = quote.resources !== undefined && quote.shiny !== undefined && !quote.shinyLocked && (quote.affordable?.resources ?? true) && (quote.affordable?.shiny ?? true);
    if (!blocked && both) this.sideBody.append(make("p", "base-window__pay-hint", "You pick how to pay next."));
  }

  private tickMark(ok: boolean): HTMLElement {
    const mark = make("span", `base-window__tick base-window__tick--${ok ? "ok" : "no"}`, ok ? "✓" : "✗");
    mark.setAttribute("aria-label", ok ? "You have enough" : "Not enough");
    return mark;
  }

  private blockedReason(quote: TakeoverQuoteResponse): string | null {
    const refusal = this.takeover?.detail.textContent?.trim() ?? "";
    return takeoverBlockedReason(quote, refusal, this.rangeChip?.textContent ?? "");
  }

  /** Another player's yard: whether it can be hit now (and an outpost's one chance to take it). */
  private playerSide(): void {
    this.title("shield", "Status");
    const cards = make("div", "base-window__status");
    for (const chip of this.statusChips) {
      chip.classList.add("base-window__status-chip");
      cards.append(chip);
    }
    if (!this.statusChips.some((chip) => !chip.hidden && !chip.classList.contains("takeover-action__chip"))) {
      const open = make("span", "mr2-chip mr2-chip--accent base-window__status-chip base-window__status-chip--open");
      open.append(gameIcon("swords", { size: 24, decorative: true }), make("span", "", "No shield · open to attack"));
      cards.prepend(open);
    }
    this.sideBody.append(cards);
    // An outpost's one chance: its price or why not, under the status.
    if (this.takeover && !this.takeover.button.hidden) {
      this.sideNote.hidden = false;
      this.takeover.detail.classList.remove("base-window__detail-hidden");
    }
  }

  private title(icon: GameIconName, words: string): void {
    this.sideTitle.replaceChildren(gameIcon(icon, { size: 24, decorative: true }), make("span", "", words));
  }

  /** The action bar: one orange plate, the others brass ({@link baseActions}). */
  /**
   * Over the plates, why each greyed one cannot be pressed (neon r1: in the
   * columns it scrolled out of sight on a phone on its side, and Attack's at
   * 100% sat far from its plate). One reason alone; several by plate.
   */
  private arrangeFootNote(plates: readonly (readonly [string, string | null, HTMLElement | null])[]): void {
    const reasons: [string, string][] = [];
    for (const [name, reason, button] of plates) {
      const why = (reason ?? "").trim();
      // The greyed plate says it on a tap (whyBubble.ts whyArea; rule 7,
      // notes/decisions/window-layout.md); the note over the plates is for a
      // screen reader only.
      if (button) {
        if (why) button.dataset["why"] = why;
        else delete button.dataset["why"];
      }
      if (why && !reasons.some(([, said]) => said === why)) reasons.push([name, why]);
    }
    this.footNote.replaceChildren(
      ...reasons.map(([name, why]) => make("span", "base-window__foot-reason", reasons.length > 1 ? `${name}: ${why}` : why)),
    );
    this.footNote.hidden = reasons.length === 0;
    // Attack's own line in the left column says the same: the note over the plates says it once.
    this.panel.parts.attackNote.hidden = true;
  }

  /**
   * Why Attack is greyed, when the game refuses it (or someone is attacking the
   * yard): not the live map's moment of guard after a change, which greys it
   * for a breath with nothing to say.
   */
  private attackReason(): string | null {
    const attack = this.panel.parts.attackButton;
    if (attack.hidden || !attack.disabled) return null;
    if (attack.classList.contains("mr2-cell__primary--busy")) return attack.title;
    return this.options.attackRefusal(this.panel.shownPayload);
  }

  /** Why Take over is greyed, once the price is known (not while it is asked). */
  private takeoverReason(): string | null {
    const button = this.takeover?.button;
    const view = this.takeover?.view;
    if (!button || button.hidden || !button.disabled || view?.status !== "quoted") return null;
    return this.blockedReason(view.quote) ?? button.title;
  }

  private arrangeFoot(kind: BaseKind): void {
    const parts = this.panel.parts;
    const repeat = this.repeat?.button ?? null;
    const takeover = this.takeover?.button ?? null;

    // Take over is a destroyed camp's, or an outpost's one chance; Repeat attack a live camp's.
    if (repeat && kind !== "camp") repeat.hidden = true;
    if (takeover && kind === "camp") takeover.hidden = true;
    // Greyed below for the price; given back first, so a price now met frees it.
    if (takeover && this.takeoverGreyed) {
      this.takeoverGreyed = false;
      if (this.takeover?.view.status === "quoted" && this.takeover.view.quote.eligible) takeover.disabled = false;
    }

    const { order, primary } = baseActions({
      kind,
      repeatShown: !!repeat && !repeat.hidden,
      takeoverShown: !!takeover && !takeover.hidden,
    });
    const plates: Record<BaseAction, HTMLElement | null> = {
      takeover,
      attack: parts.attackButton,
      repeat,
      look: parts.viewYardButton,
    };
    const shown = order.map((one) => plates[one]).filter((node): node is HTMLElement => node !== null);
    // The live map's "Taken by …" bar stands in Attack's place while it shows.
    // Detaching a pressed button between pointerdown and pointerup cancels
    // the browser's click. Snapshot and quote updates often leave this row unchanged.
    const row = [parts.liveBar, ...shown];
    if (this.mainRow.children.length !== row.length || row.some((node, index) => this.mainRow.children[index] !== node)) {
      this.mainRow.replaceChildren(...row);
    }
    for (const one of Object.keys(plates) as BaseAction[]) {
      const button = plates[one];
      if (!button) continue;
      button.classList.toggle("btn--primary", one === primary);
      button.classList.toggle("btn--outline", one !== primary);
    }
    // Take over greyed when it cannot be paid for (the window says why).
    if (takeover && !takeover.hidden && !takeover.disabled && this.takeover?.view.status === "quoted") {
      const quote = this.takeover.view.quote;
      const blocked = quote.eligible ? this.blockedReason(quote) : null;
      if (blocked) {
        takeover.disabled = true;
        takeover.title = blocked;
        this.takeoverGreyed = true;
      }
    }

    // A player's shield or truce is already said in the status column, big: Attack's reason is not repeated.
    const statusSaid = kind === "player" && this.statusChips.some((chip) => !chip.hidden && !chip.classList.contains("takeover-action__chip"));
    this.arrangeFootNote([
      ["Take over", this.takeoverReason(), takeover],
      ["Attack", statusSaid ? null : this.attackReason(), parts.attackButton],
      ["Repeat attack", repeat && !repeat.hidden && repeat.disabled && this.repeat?.view.status === "answered" && !this.capSaidOverPlates() ? repeat.title : null, repeat],
    ]);

    if (kind === "player") {
      // "Friends" is already the badge by the name: only a button (Add friend, Accept) joins the plates.
      const friendShown = parts.friendRow.querySelector("button") !== null;
      this.secondRow.replaceChildren(parts.social, ...(friendShown ? [parts.friendRow] : []), parts.inviteRow);
      this.secondRow.hidden = false;
    } else {
      this.secondRow.replaceChildren();
      this.secondRow.hidden = true;
    }
  }
}
