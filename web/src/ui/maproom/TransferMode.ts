import { monsterName } from "@/game/combat/rules";
import { monsterPortrait, showPortrait } from "@/game/portraits";
import { classicLook } from "@/game/classicLook";
import {
  canTick,
  countOf,
  currentPlan,
  fillAll,
  firstTicks,
  fitPicks,
  freeRoom,
  maxFor,
  pairsOf,
  rankTypes,
  roomOf,
  tapTicks,
  trayTypes,
  usedRoom,
  type ArmyYard,
  type DistanceOf,
  type MovePair,
  type MovePlan,
  type MoveMode,
  type MoveState,
  type SizeOf,
} from "@/game/maproom/transferPlan";
import { formatAmount } from "@/ui/format";
import {
  holdPress,
  speedUpInterval,
  speedUpNext,
  speedUpSize,
  SPEEDUP_DELAY_MS,
} from "@/ui/holdPress";
import { gameIcon, type GameIconName } from "@/ui/gameIcon";
import { Panel } from "@/ui/Panel";
import "@/ui/styles/transfer.css";

/**
 * Moving monsters from the world map (beta 9 #7, the owner's "B1 steel
 * plates", 22 Nov 2026; made simpler after the owner's playtest, 23 Nov). It
 * replaces the old Move Monsters dialog.
 *
 * The player taps one of their yards, then "Move monsters from here" or
 * "Bring monsters here" on its card. The map goes into move mode: every one
 * of the player's yards in sight wears a small plate with its two biggest
 * monster groups, a room bar and its free room, and a tray docks at the
 * bottom with one chip per monster type, each at 0 of the most there is.
 * - Bring to: every other yard with monsters starts ticked; tapping a yard
 *   (its plate or its hex) unticks or reticks it. The main yard gives first,
 *   then the outposts nearest.
 * - Move from: tapping a yard makes it the one target; tapping another moves
 *   the target there, tapping it again clears it.
 * Tapping a chip opens its stepper (− [n]/max + Max ✓; the count takes typing,
 * patch 10.1); a count never goes past
 * what fits in the target's free room, and "All" fills every type in roster
 * order until the room is full. The plates preview what each yard will get.
 * Hover (touch: press and hold) a plate to see the yard's whole army. Go sends
 * one move to the server (free and instant, every pair checked there), shows
 * what happened, and the plates go; or, with `after` (patch 10.1, `AfterGo`),
 * move mode stays on for the next move until the tray is closed.
 *
 * The scene owns the map: it says where each yard is on screen (`place`),
 * passes taps and hovers on the map's hexes in (`tapCell`, `hoverCell`), and
 * outlines the yards in play on the map itself (`mark`).
 */

/** Words the tray says, in one place for the tests. */
export const MOVE_TEXT = {
  titleOut: (name: string) => `Move from ${name}`,
  titleIn: (name: string) => `Bring to ${name}`,
  every: "All",
  max: "Max",
  pickFirst: "Pick monsters",
  tickOut: "Tap a yard",
  tickIn: "Tap yards",
  move: (n: number) => `Move ${formatAmount(n)}`,
  bring: (n: number, home: boolean) => `Bring ${formatAmount(n)} ${home ? "home" : "here"}`,
  from: "From",
  to: "To",
  empty: "Empty",
  full: "Full",
  noHousing: "No room",
  noHousingLong: "No housing",
  free: "free",
  attack: "Under attack",
  attackLong: "Under attack: no moves until it ends",
  noneHere: "No monsters here",
  noneOut: "Your outposts are empty",
  hex: (n: number) => `${n} hex`,
  loading: "Reading your yards...",
  failed: "Could not read your yards. Try again.",
  problem: "The move did not go through: ",
  noOutposts: "You need an outpost to move monsters.",
  fromMany: (n: number) => `from ${n} yards`,
  fromOne: (name: string) => `from ${name}`,
  home: "home",
  moved: (n: number) => `Moved ${formatAmount(n)}`,
  close: "Close move",
} as const;

export interface TransferModeOptions {
  /** The overlay's content layer: the plates and the tray go here. */
  readonly layer: HTMLElement;
  /** Housing one monster of a type takes, at the player's Academy level. */
  readonly sizeOf: SizeOf;
  /** Hex steps between two yards. */
  readonly distance: DistanceOf;
  /** "Main yard", an outpost's name, or its "x, y". */
  readonly nameOf: (yard: ArmyYard) => string;
  /**
   * Where a yard's hex is on screen now (its centre, CSS px) and how wide a
   * hex is drawn there; null when it is out of sight.
   */
  readonly place: (yard: ArmyYard) => { x: number; y: number; hexWidth: number } | null;
  /** Every one of the player's yards with its army (`POST /worldmapv2/ownarmies`). */
  readonly load: () => Promise<ArmyYard[]>;
  /** Sends the move (`POST /worldmapv2/transferbatch`). */
  readonly send: (
    pairs: readonly MovePair[],
  ) => Promise<{ yards: readonly { baseid: string; housed: Record<string, number>; capacity: number }[] }>;
  /** After a move landed: the yards it touched, for the map to read again. */
  readonly onMoved: (baseids: readonly string[]) => void;
  /** Outlines the yard the move started from and the yards ticked, on the map itself. */
  readonly mark: (marks: readonly { col: number; row: number; kind: "anchor" | "on" }[] | null) => void;
  /** Move mode ended (Go, the close button, Escape). */
  readonly onEnd: () => void;
  /** What happens after Go (patch 10.1, owner: "a toggle rather than a single action"). Default `end`. */
  readonly after?: AfterGo;
}

/**
 * After a move went through (patch 10.1 #3, three behaviours for the owner to
 * pick from; `?xferMode=a|b|c` in a dev build):
 * - `end`: today's: the result shows, then move mode ends.
 * - `same` (a): move mode stays on; the source and the target stay, every count back to 0.
 * - `next` (b): stays on; the source stays, the target is cleared ("Tap a yard"), counts back to 0.
 * - `repeat` (c): stays on; the source stays, the target is cleared, the counts stay
 *   (cut to what is left), so a tap on the next yard and Go sends the same again.
 * Bringing (`in`) keeps its ticked yards in every one; only the counts differ.
 */
export type AfterGo = "end" | "same" | "next" | "repeat";

/** The dev switch `?xferMode=a|b|c` (patch 10.1 #3): a, b or c, or null when absent. */
export const afterGoFrom = (search: string): AfterGo | null => {
  const asked = new URLSearchParams(search).get("xferMode");
  return asked === "a" ? "same" : asked === "b" ? "next" : asked === "c" ? "repeat" : null;
};

/** Digits only, no leading zeros, at most 7 of them: what the count field keeps of what was typed or pasted. */
export const typedDigits = (text: string): string => text.replace(/\D/g, "").replace(/^0+(?=\d)/, "").slice(0, 7);

/** Below this hex width the plates shrink to one line; below the next, to a dot. */
const FULL_PLATE_HEX = 84;
const SLIM_PLATE_HEX = 44;
/** A full plate's width (transfer.css): it shrinks a little where hexes are drawn narrower than it. */
const PLATE_WIDTH = 98;
/** How long the result stays on the plates before move mode ends. */
const RESULT_MS = 2_600;
/** Press and hold on a touch screen to see a yard's army. */
const HOLD_MS = 420;
/** Pixels a finger may drift on − or + before the first repeat and still be a press, not a swipe. */
const STEP_SLOP_PX = 12;

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, className = "", text?: string): HTMLElementTagNameMap[K] => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
};

const button = (className: string, label?: string): HTMLButtonElement => {
  const node = el("button", className);
  node.type = "button";
  if (label !== undefined) node.setAttribute("aria-label", label);
  return node;
};

const icon = (name: GameIconName, size: 16 | 24 | 32 = 24, className = ""): HTMLImageElement =>
  gameIcon(name, { size, decorative: true, className });

/** The game's painted outpost icon, the Classic one in Classic. */
const outpostIcon = (size: 16 | 24 | 32 = 24, className = ""): HTMLImageElement =>
  icon(classicLook() ? "outpostclassic" : "outpost", size, className);

const portrait = (id: string, className: string): HTMLImageElement => {
  const image = el("img", className);
  image.alt = "";
  image.decoding = "async";
  image.draggable = false;
  showPortrait(image, monsterPortrait(id, "icon"));
  return image;
};

/** A count with a monster icon: the plates', the list's and the army card's. */
const monsterCount = (id: string, count: number, className = "xfer-mon"): HTMLElement => {
  const wrap = el("span", className);
  wrap.title = monsterName(id);
  wrap.append(portrait(id, "xfer-mon__pic"), el("b", "xfer-mon__n", formatAmount(count)));
  return wrap;
};

/** More types than shown: a small grey "+2", never the orange of monsters coming in. */
const moreDots = (more: number): HTMLElement => {
  const dots = el("span", "xfer-plate__more", `+${more}`);
  dots.title = `${more} more kinds`;
  return dots;
};

/** The pictures on a "+15" tag: the one kind moving, or the two biggest of several. */
const tagPictures = (moving: Readonly<Record<string, number>>): HTMLElement[] =>
  Object.keys(moving)
    .filter((id) => (moving[id] ?? 0) > 0)
    .sort((a, b) => (moving[b] ?? 0) - (moving[a] ?? 0))
    .slice(0, 2)
    .map((id) => portrait(id, "xfer-tag__pic"));

/** A room bar: used, and the move's preview (stripes in, pale out). */
const roomBar = (yard: ArmyYard, sizeOf: SizeOf, delta: number, className = "xfer-bar"): HTMLElement => {
  const bar = el("span", className);
  const cap = Math.max(1, yard.capacity);
  const used = Math.min(cap, usedRoom(yard, sizeOf));
  const fill = el("i", "xfer-bar__used");
  const free = cap - used;
  if (free / cap < 0.04) fill.classList.add("is-full");
  else if (free / cap < 0.2) fill.classList.add("is-low");
  fill.style.width = `${(used / cap) * 100}%`;
  bar.append(fill);
  if (delta > 0) {
    const add = el("i", "xfer-bar__add");
    add.style.left = `${(used / cap) * 100}%`;
    add.style.width = `${(Math.min(cap - used, delta) / cap) * 100}%`;
    bar.append(add);
  } else if (delta < 0) {
    const gone = Math.min(used, -delta);
    const sub = el("i", "xfer-bar__sub");
    sub.style.left = `${((used - gone) / cap) * 100}%`;
    sub.style.width = `${(gone / cap) * 100}%`;
    bar.append(sub);
  }
  return bar;
};

type Place = { x: number; y: number; hexWidth: number };

/**
 * Makes `parent`'s children exactly `kids`, in order, without taking out a
 * child that stays: one that has the keyboard (the count being typed) or the
 * finger (a held −) keeps it.
 */
const keepChildren = (parent: HTMLElement, kids: readonly HTMLElement[]): void => {
  const keep = new Set<Node>(kids);
  for (const child of [...parent.childNodes]) if (!keep.has(child)) child.remove();
  let at: ChildNode | null = parent.firstChild;
  for (const kid of kids) {
    if (kid === at) {
      at = at.nextSibling;
      continue;
    }
    parent.insertBefore(kid, at);
  }
};

/** A mouse (or trackpad): no on-screen keyboard to pop up. */
const finePointer = (): boolean =>
  typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia("(hover: hover) and (pointer: fine)").matches;

/** The open stepper's parts: − [count] /most + Max ✓. */
interface Stepper {
  readonly id: string;
  readonly chip: HTMLElement;
  readonly less: HTMLButtonElement;
  /** The count, typed into (patch 10.1 #4). */
  readonly field: HTMLInputElement;
  /** "/150": the most there is. */
  readonly most: HTMLElement;
  readonly more: HTMLButtonElement;
  readonly max: HTMLButtonElement;
  /** The count when the field was last tapped into: Escape puts it back. */
  before: number;
  readonly drop: () => void;
}

export class TransferMode {
  private readonly options: TransferModeOptions;
  private yards: ArmyYard[] = [];
  private byId = new Map<string, ArmyYard>();
  private state: MoveState | null = null;
  /** The monster type whose stepper is open. */
  private stepping: string | null = null;
  /** The yard whose army card is up. */
  private peek: string | null = null;
  private peekTimer: ReturnType<typeof setTimeout> | null = null;
  private holdTimer: ReturnType<typeof setTimeout> | null = null;
  private toastTimer: ReturnType<typeof setTimeout> | null = null;
  private held = false;
  /**
   * The open stepper: its chip and everything in it, made once when it opens
   * and kept, never taken out of the page, while it stays open. Every step
   * redraws the tray around it, so a held − or + stays the one under the
   * finger and its hold lives on, and the count field keeps the keyboard
   * (and a phone's number pad) while the player types. Dropped, with any hold
   * in progress, when the stepper closes or move mode ends.
   */
  private stepper: Stepper | null = null;
  /** The tray's two rows and the chip strip, made once per tray: a redraw changes what is in them. */
  private trayParts: { chipsRow: HTMLElement; chips: HTMLElement; actRow: HTMLElement; fade: () => void } | null = null;
  /** A phone's on-screen keyboard: what lifts the tray over it while the count field is typed in. */
  private keyboardWatch: (() => void) | null = null;
  private busy = false;
  /** What the last move did, shown on the plates until move mode ends. */
  private result: { add: MovePlan["add"]; sub: MovePlan["sub"]; total: number } | null = null;
  private resultTimer: ReturnType<typeof setTimeout> | null = null;
  /** The ticks last outlined on the map: the outlines change only when they do. */
  private markedTicks: readonly string[] | null = null;
  /** What `memo()` worked out, and for which state and roster. */
  private memoOf: {
    state: MoveState;
    yards: readonly ArmyYard[];
    value: { types: string[]; smallest: number; plan: ReturnType<typeof currentPlan> };
  } | null = null;
  /** The stepper just opened: scroll its chip into sight once. */
  private revealStep = false;

  /** The plates, under the HUD and the tray (first in the layer). */
  private readonly root: HTMLElement;
  private readonly plates: HTMLElement;
  /** The army card and the result, over everything (last in the layer). */
  private readonly over: HTMLElement;
  private readonly peekCard: HTMLElement;
  private readonly toast: HTMLElement;
  private tray: Panel | null = null;
  /** The plate elements by yard, and the place each was put at. */
  private readonly plateOf = new Map<string, { node: HTMLElement; tag: HTMLElement | null; at: Place | null }>();

  constructor(options: TransferModeOptions) {
    this.options = options;
    this.root = el("div", "xfer");
    this.plates = el("div", "xfer__plates");
    this.over = el("div", "xfer-over");
    this.peekCard = el("div", "xfer-peek");
    this.peekCard.hidden = true;
    this.toast = el("div", "xfer-toast");
    this.toast.hidden = true;
    this.toast.setAttribute("role", "status");
    this.toast.addEventListener("click", () => {
      this.toast.hidden = true;
    });
    this.root.append(this.plates);
    this.over.append(this.peekCard, this.toast);
    this.over.addEventListener("contextmenu", (event) => event.preventDefault());
    this.root.addEventListener("contextmenu", (event) => {
      if ((event.target as HTMLElement).closest(".xfer-plate")) event.preventDefault();
    });
  }

  /** The tray's top edge on screen, or null when it is not up. */
  trayTop(): number | null {
    return this.tray ? this.tray.element.getBoundingClientRect().top : null;
  }

  /** Whether move mode is on. */
  get active(): boolean {
    return this.state !== null;
  }

  /**
   * Starts a move from one of the player's yards: reads every yard's army,
   * then puts the plates and the tray up.
   */
  async start(anchor: string, mode: MoveMode): Promise<void> {
    this.end(false);
    this.state = { mode, anchor, ticks: [], picks: {} };
    this.options.layer.classList.add("xfer-on");
    if (!this.root.isConnected) this.options.layer.prepend(this.root);
    this.showToast([el("span", "xfer-toast__line", MOVE_TEXT.loading)], false, 0);
    try {
      this.setYards(await this.options.load());
    } catch {
      if (this.state?.anchor !== anchor) return;
      this.showToast([el("span", "xfer-toast__line", MOVE_TEXT.failed)], true);
      this.end();
      return;
    }
    if (this.state?.anchor !== anchor) return;
    this.toast.hidden = true;
    const home = this.byId.get(anchor);
    if (!home || this.yards.length < 2) {
      this.showToast([el("span", "xfer-toast__line", MOVE_TEXT.noOutposts)], true);
      this.end();
      return;
    }
    // Bringing: every yard that can send starts ticked; every count starts at 0.
    this.state = { ...this.state, ticks: firstTicks(mode, this.yards, home, this.options.sizeOf, this.options.distance) };
    this.openTray();
    this.render();
  }

  /** Ends move mode; `notify` false when the scene itself is closing it. */
  end(notify = true): void {
    const was = this.state !== null;
    this.state = null;
    this.stepping = null;
    this.dropStepper();
    this.peek = null;
    this.busy = false;
    this.result = null;
    this.markedTicks = null;
    this.revealStep = false;
    this.memoOf = null;
    for (const timer of [this.peekTimer, this.holdTimer, this.resultTimer]) if (timer) clearTimeout(timer);
    this.peekTimer = this.holdTimer = this.resultTimer = null;
    const tray = this.tray;
    this.tray = null;
    this.trayParts = null;
    tray?.close();
    this.plates.replaceChildren();
    this.plateOf.clear();
    this.options.mark(null);
    this.peekCard.hidden = true;
    this.options.layer.classList.remove("xfer-on");
    this.options.layer.style.removeProperty("--xfer-tray-height");
    this.root.remove();
    if (this.toast.hidden) this.over.remove();
    if (was && notify) this.options.onEnd();
  }

  /** Takes everything down for good (the map is closing). */
  destroy(): void {
    this.end(false);
    if (this.toastTimer) clearTimeout(this.toastTimer);
    this.over.remove();
  }

  /* ── The map's events ─────────────────────────────────────────────── */

  /** A tap on a hex of the map. True while move mode is on (it took the tap). */
  tapCell(col: number, row: number): boolean {
    if (!this.state) return false;
    const yard = this.yardAt(col, row);
    if (yard) this.toggle(yard.baseid);
    // Any other cell does nothing in move mode: the move stays on.
    return true;
  }

  /** The pointer over a hex (or off the map: null). */
  hoverCell(cell: { col: number; row: number } | null): void {
    if (!this.state) return;
    const yard = cell ? this.yardAt(cell.col, cell.row) : undefined;
    this.showPeek(yard?.baseid ?? null);
  }

  /** The camera moved: put every plate back over its yard. */
  place(): void {
    if (!this.state) return;
    this.renderPlates();
  }

  /* ── State ────────────────────────────────────────────────────────── */

  private setYards(yards: readonly ArmyYard[]): void {
    this.yards = [...yards];
    this.byId = new Map(this.yards.map((yard) => [yard.baseid, yard]));
  }

  private yardAt(col: number, row: number): ArmyYard | undefined {
    return this.yards.find((yard) => yard.x === col && yard.y === row);
  }

  private get anchor(): ArmyYard | undefined {
    return this.state ? this.byId.get(this.state.anchor) : undefined;
  }

  /** The monster types in the tray (they depend only on the yards, the anchor and the mode). */
  private types(): string[] {
    return this.memo()?.types ?? [];
  }

  /** The smallest monster the move could send, which decides when a yard is full. */
  private smallest(): number {
    return this.memo()?.smallest ?? 1;
  }

  /**
   * The tray's types, the smallest size and the plan, worked out once per
   * move state and roster: the camera moving (`place`) only reads them.
   */
  private memo(): { types: string[]; smallest: number; plan: ReturnType<typeof currentPlan> } | null {
    const state = this.state;
    if (!state) return null;
    const known = this.memoOf;
    if (known && known.state === state && known.yards === this.yards) return known.value;
    const types = trayTypes(state.mode, state.anchor, this.yards, this.options.sizeOf);
    const sizes = types.map((id) => this.options.sizeOf(id));
    const value = {
      types,
      smallest: sizes.length ? Math.min(...sizes) : 1,
      plan: currentPlan(state, this.byId, this.options.sizeOf, this.options.distance),
    };
    this.memoOf = { state, yards: this.yards, value };
    return value;
  }

  /**
   * Applies a change, then keeps the move honest: ticks only on yards that can
   * still take part (`out`: one), and every count cut to what the ticked
   * sources hold and what fits in the target's room.
   */
  private update(change: Partial<MoveState>): void {
    const state = this.state;
    const anchor = this.anchor;
    if (!state || !anchor) return;
    // Staying on after Go: the last move's result shows until the next change.
    if (this.result && this.stays) {
      this.clearResult();
      // The next move has begun: the last one's toast steps out of the way (not a refusal).
      if (!this.toast.classList.contains("is-bad")) this.toast.hidden = true;
    }
    const sizeOf = this.options.sizeOf;
    const smallest = this.smallest();
    const next = { ...state, ...change };
    const ticks = next.ticks.filter((id) => {
      const yard = this.byId.get(id);
      return yard !== undefined && canTick(yard, anchor, next.mode, sizeOf, smallest);
    });
    const cut = next.mode === "out" ? ticks.slice(0, 1) : ticks;
    // The same ticks keep the same list, so the map's outlines are not redrawn.
    const same = cut.length === next.ticks.length && cut.every((id, i) => id === next.ticks[i]);
    const kept = { ...next, ticks: same ? next.ticks : cut };
    const { held, room } = currentPlan(kept, this.byId, sizeOf, this.options.distance);
    this.state = { ...kept, picks: fitPicks(kept.picks, held, room, sizeOf) };
    this.render();
  }

  private toggle(baseid: string): void {
    const state = this.state;
    const anchor = this.anchor;
    const yard = this.byId.get(baseid);
    if (!state || !anchor || !yard || this.busy || this.locked) return;
    this.stepping = null;
    if (!state.ticks.includes(baseid) && !canTick(yard, anchor, state.mode, this.options.sizeOf, this.smallest())) {
      this.flashPlate(baseid);
      return;
    }
    this.update({ ticks: tapTicks(state.mode, state.ticks, baseid) });
  }

  private plan() {
    return this.memo()?.plan ?? null;
  }

  /** Whether move mode stays on after Go (patch 10.1 #3). */
  private get stays(): boolean {
    return (this.options.after ?? "end") !== "end";
  }

  /** The tray takes no taps: a move is showing its result before move mode ends (`after: "end"` only). */
  private get locked(): boolean {
    return this.result !== null && !this.stays;
  }

  private clearResult(): void {
    this.result = null;
    if (this.resultTimer) clearTimeout(this.resultTimer);
    this.resultTimer = null;
  }

  /* ── Rendering ────────────────────────────────────────────────────── */

  private render(): void {
    const state = this.state;
    if (!state) return;
    // The map's outlines change only with the ticks, not with every + on a chip.
    if (this.markedTicks !== state.ticks) {
      this.markedTicks = state.ticks;
      this.options.mark([
        ...this.yards
          .filter((yard) => yard.baseid === state.anchor)
          .map((yard) => ({ col: yard.x, row: yard.y, kind: "anchor" as const })),
        ...state.ticks
          .map((id) => this.byId.get(id))
          .filter((yard): yard is ArmyYard => yard !== undefined)
          .map((yard) => ({ col: yard.x, row: yard.y, kind: "on" as const })),
      ]);
    }
    this.renderTray();
    // The stepper closed (✓, another chip, All, a tick, Go): its hold ends with it.
    if (this.stepper && !this.stepper.less.isConnected) this.dropStepper();
    this.renderPlates(true);
    if (this.peek) this.renderPeek();
  }

  /**
   * The plates over the yards in sight. `rebuild` redraws their insides (the
   * move changed); otherwise only the yards that came into or left sight are
   * made or dropped, and the rest are moved.
   */
  private renderPlates(rebuild = false): void {
    const state = this.state;
    if (!state) return;
    const now = this.plan();
    const smallest = this.smallest();
    const seen = new Set<string>();
    for (const yard of this.yards) {
      const at = this.options.place(yard);
      if (!at) continue;
      seen.add(yard.baseid);
      const known = this.plateOf.get(yard.baseid);
      const size = at.hexWidth >= FULL_PLATE_HEX ? "full" : at.hexWidth >= SLIM_PLATE_HEX ? "slim" : "dot";
      if (!known || rebuild || known.node.dataset["size"] !== size) {
        known?.node.remove();
        known?.tag?.remove();
        const made = this.makePlate(yard, size, now?.plan ?? null, smallest);
        this.plates.append(made.node);
        if (made.tag) this.plates.append(made.tag);
        this.plateOf.set(yard.baseid, { ...made, at: null });
      }
      const plate = this.plateOf.get(yard.baseid)!;
      if (!plate.at || plate.at.x !== at.x || plate.at.y !== at.y || plate.at.hexWidth !== at.hexWidth) {
        // The plate sits on the lower half of the hex.
        const y = at.y + (size === "dot" ? 0 : at.hexWidth * 0.12);
        // Neighbours never overlap: a full plate is at most 90% of its hex. The
        // scale comes last, so it shrinks the plate and not where it stands.
        const fit = size === "full" ? Math.min(1, (at.hexWidth * 0.9) / PLATE_WIDTH) : 1;
        plate.node.style.transform = `translate(${Math.round(at.x)}px, ${Math.round(y)}px) translate(-50%, -50%) scale(${fit.toFixed(3)})`;
        // The tag sits on the plate's top right corner, over its own yard's
        // building: never on the plates of the row above.
        if (plate.tag) {
          const top = y - 21 * fit;
          // Just above its own plate, clear of its counts. Classic's rows sit
          // closer, so there the (slimmer) tag only just meets the plate's edge.
          const lift = classicLook() ? 4 : -1;
          plate.tag.style.transform = `translate(${Math.round(at.x)}px, ${Math.round(top + lift)}px) translate(-50%, -100%)`;
        }
        plate.at = at;
      }
    }
    for (const [baseid, plate] of this.plateOf) {
      if (seen.has(baseid)) continue;
      plate.node.remove();
      plate.tag?.remove();
      this.plateOf.delete(baseid);
    }
    if (this.peek) this.placePeek();
  }

  private makePlate(
    yard: ArmyYard,
    size: "full" | "slim" | "dot",
    plan: MovePlan | null,
    smallest: number,
  ): { node: HTMLElement; tag: HTMLElement | null } {
    const state = this.state!;
    const anchor = this.anchor!;
    const sizeOf = this.options.sizeOf;
    const isAnchor = yard.baseid === anchor.baseid;
    const ticked = state.ticks.includes(yard.baseid);
    const out = state.mode === "out";
    const shown = this.result ?? plan;
    // What moves to or from this yard: + on a target, − on a source.
    const gets = shown?.add[yard.baseid];
    const gives = shown?.sub[yard.baseid];
    const moving = (isAnchor ? (out ? gives : gets) : out ? gets : gives) ?? {};
    const delta = this.result ? 0 : roomOf(gets, sizeOf) - roomOf(gives, sizeOf);
    // What the yard houses now, as the army card and the List show it; the tag says what comes or goes.
    const now = yard;
    const tickable = canTick(yard, anchor, state.mode, sizeOf, smallest);

    const node = button("xfer-plate", this.options.nameOf(yard));
    node.dataset["size"] = size;
    node.dataset["baseid"] = yard.baseid;
    if (isAnchor) node.classList.add("is-anchor");
    if (ticked) node.classList.add("is-on");
    // Ticked, but nothing moves to or from it while something else does.
    if (ticked && countOf(moving) === 0 && (plan?.total ?? 0) > 0 && !this.result) node.classList.add("is-idle");
    if (yard.attack) node.classList.add("is-attack");
    if (!isAnchor && !ticked && !tickable) node.classList.add("is-dim");
    if (this.result && countOf(moving) > 0) node.classList.add("is-done");
    node.setAttribute("aria-pressed", String(ticked));
    if (isAnchor || !tickable) node.setAttribute("aria-disabled", "true");

    const free = Math.max(0, freeRoom(yard, sizeOf) - delta);
    const full = free < smallest;
    // "Full" on a yard that takes: every target, and the anchor when bringing to it (as the tray says).
    const fullShown = full && (!isAnchor || !out);

    if (size === "dot") {
      node.append(el("i", "xfer-plate__dot"));
    } else {
      const top = el("span", "xfer-plate__top");
      if (yard.attack) {
        top.append(icon("swords", 16, "xfer-plate__ico"), el("span", "xfer-plate__word", MOVE_TEXT.attack));
        node.title = MOVE_TEXT.attackLong;
      } else if (isAnchor) {
        top.append(
          yard.main ? icon("townhall", 16, "xfer-plate__ico") : outpostIcon(16, "xfer-plate__ico"),
          el("span", "xfer-plate__word", out ? MOVE_TEXT.from : MOVE_TEXT.to),
        );
      } else {
        const types = rankTypes(now, sizeOf, state.picks, moving);
        if (yard.capacity <= 0 && types.length === 0) {
          node.classList.add("is-nohousing");
          top.append(icon("housing", 16, "xfer-plate__ico"), el("span", "xfer-plate__word", MOVE_TEXT.noHousingLong));
        } else if (types.length === 0) top.append(el("span", "xfer-plate__none", MOVE_TEXT.empty));
        const room = size === "full" ? 2 : 1;
        for (const id of types.slice(0, room)) {
          const count = monsterCount(id, now.housed[id] ?? 0);
          if ((state.picks[id] ?? 0) > 0) count.classList.add("is-picked");
          top.append(count);
        }
        if (types.length > room) top.append(moreDots(types.length - room));
      }
      node.append(top);
      if (!yard.attack && size === "full" && !node.classList.contains("is-nohousing")) {
        const room = el("span", "xfer-plate__room");
        room.append(roomBar(yard, sizeOf, delta));
        const word = el("b", fullShown ? "xfer-plate__free is-full" : "xfer-plate__free");
        const words = yard.capacity <= 0 ? MOVE_TEXT.noHousing : fullShown ? MOVE_TEXT.full : formatAmount(free);
        word.append(icon("housing", 16, "xfer-plate__house"), document.createTextNode(words));
        room.append(word);
        node.append(room);
      } else if (!yard.attack && size === "slim") {
        node.append(roomBar(yard, sizeOf, delta, "xfer-bar xfer-bar--thin"));
      }
    }
    if (ticked) node.append(el("i", "xfer-plate__tick"));

    node.addEventListener("click", (event) => {
      event.stopPropagation();
      if (this.held) {
        this.held = false;
        return;
      }
      if (!isAnchor) this.toggle(yard.baseid);
    });
    node.addEventListener("pointerenter", (event) => {
      if (event.pointerType === "mouse") this.showPeek(yard.baseid);
    });
    node.addEventListener("pointerleave", (event) => {
      if (event.pointerType === "mouse") this.hidePeekSoon();
    });
    node.addEventListener("pointerdown", (event) => {
      if (event.pointerType === "mouse") return;
      this.held = false;
      if (this.holdTimer) clearTimeout(this.holdTimer);
      this.holdTimer = setTimeout(() => {
        this.held = true;
        this.showPeek(yard.baseid, 3_500);
      }, HOLD_MS);
    });
    const cancelHold = (): void => {
      if (this.holdTimer) clearTimeout(this.holdTimer);
      this.holdTimer = null;
    };
    node.addEventListener("pointerup", cancelHold);
    node.addEventListener("pointercancel", cancelHold);

    // The "+11 [Pokey]" a target will get (− on a source), or what the move did.
    const n = countOf(moving);
    let tag: HTMLElement | null = null;
    if (!isAnchor && n > 0 && size !== "dot") {
      const plus = out || (this.result !== null && !!gets);
      tag = el("span", `xfer-tag ${plus ? "xfer-tag--add" : "xfer-tag--sub"}${this.result ? " is-done" : ""}`);
      tag.append(el("b", "", `${plus ? "+" : "−"}${formatAmount(n)}`), ...tagPictures(moving));
    }
    return { node, tag };
  }

  /** A short shake on a yard that cannot be ticked. */
  private flashPlate(baseid: string): void {
    const node = this.plateOf.get(baseid)?.node;
    if (!node) return;
    node.classList.remove("is-nope");
    void node.offsetWidth;
    node.classList.add("is-nope");
  }

  /* ── The army card (hover, or press and hold) ─────────────────────── */

  private showPeek(baseid: string | null, ms = 0): void {
    if (this.peekTimer) clearTimeout(this.peekTimer);
    this.peekTimer = null;
    if (!baseid || !this.byId.has(baseid)) {
      this.hidePeekSoon();
      return;
    }
    this.peek = baseid;
    // The army card and a move's toast would sit on each other: the card wins (a refusal stays).
    if (!this.toast.hidden && !this.toast.classList.contains("is-bad") && this.state && !this.busy) this.toast.hidden = true;
    this.renderPeek();
    if (ms > 0) this.peekTimer = setTimeout(() => this.hidePeek(), ms);
  }

  private hidePeekSoon(): void {
    if (this.peekTimer) clearTimeout(this.peekTimer);
    this.peekTimer = setTimeout(() => this.hidePeek(), 250);
  }

  private hidePeek(): void {
    this.peek = null;
    this.peekCard.hidden = true;
    for (const plate of this.plateOf.values()) plate.node.classList.remove("is-peeked");
  }

  private renderPeek(): void {
    const state = this.state;
    const yard = this.peek ? this.byId.get(this.peek) : undefined;
    const anchor = this.anchor;
    if (!state || !yard || !anchor) {
      this.hidePeek();
      return;
    }
    if (!this.over.isConnected) this.options.layer.append(this.over);
    const sizeOf = this.options.sizeOf;
    const plan = this.result ? null : (this.plan()?.plan ?? null);
    const gets = plan?.add[yard.baseid];
    const gives = plan?.sub[yard.baseid];
    const delta = roomOf(gets, sizeOf) - roomOf(gives, sizeOf);
    const card = this.peekCard;
    card.replaceChildren();

    const head = el("div", "xfer-peek__head");
    head.append(yard.main ? icon("townhall", 24, "xfer-peek__ico") : outpostIcon(24, "xfer-peek__ico"));
    head.append(el("b", "xfer-peek__name", this.options.nameOf(yard)));
    if (yard.attack) head.append(icon("swords", 24, "xfer-peek__ico"));
    if (yard.baseid !== anchor.baseid)
      head.append(el("small", "xfer-peek__far", MOVE_TEXT.hex(this.options.distance(anchor, yard))));
    card.append(head);

    const grid = el("div", "xfer-peek__grid");
    const types = rankTypes(yard, sizeOf, state.picks, { ...(gets ?? {}), ...(gives ?? {}) });
    if (types.length === 0 && !gets) grid.append(el("span", "xfer-peek__none", MOVE_TEXT.noneHere));
    for (const id of types) {
      const cell = monsterCount(id, yard.housed[id] ?? 0, "xfer-mon xfer-mon--big");
      if ((state.picks[id] ?? 0) > 0) cell.classList.add("is-picked");
      const change = (gets?.[id] ?? 0) - (gives?.[id] ?? 0);
      if (change !== 0)
        cell.append(
          el("em", change > 0 ? "xfer-mon__add" : "xfer-mon__sub", `${change > 0 ? "+" : "−"}${formatAmount(Math.abs(change))}`),
        );
      grid.append(cell);
    }
    // Types moving in that the yard does not house yet.
    for (const [id, n] of Object.entries(gets ?? {})) {
      if (types.includes(id)) continue;
      const cell = monsterCount(id, 0, "xfer-mon xfer-mon--big is-new");
      cell.append(el("em", "xfer-mon__add", `+${formatAmount(n)}`));
      grid.append(cell);
    }
    card.append(grid);

    const room = el("div", "xfer-peek__room");
    room.append(roomBar(yard, sizeOf, delta));
    // Housed / room, as the yard card says it, then what is left.
    const free = Math.max(0, freeRoom(yard, sizeOf) - delta);
    const used = Math.max(0, yard.capacity - free);
    const words = el("span", "xfer-peek__free");
    words.append(icon("housing", 16), el("b", "", `${formatAmount(used)} / ${formatAmount(yard.capacity)}`));
    room.append(words);
    const fullHere = yard.baseid !== anchor.baseid && free < this.smallest();
    card.append(room, el("small", "xfer-peek__left", `${fullHere ? `${MOVE_TEXT.full} · ` : ""}${formatAmount(free)} ${MOVE_TEXT.free}`));
    if (this.held) {
      // Opened by press and hold: a finger closes it.
      const close = button("xfer-peek__close", "Close army card");
      close.addEventListener("click", () => this.hidePeek());
      card.append(close);
    }
    card.append(el("i", "xfer-peek__caret"));

    card.hidden = false;
    this.placePeek();
  }

  private placePeek(): void {
    const yard = this.peek ? this.byId.get(this.peek) : undefined;
    const at = yard ? this.options.place(yard) : null;
    if (!yard || !at) {
      this.peekCard.hidden = true;
      return;
    }
    const card = this.peekCard;
    const width = card.offsetWidth || 240;
    const height = card.offsetHeight || 120;
    const view = this.options.layer.getBoundingClientRect();
    const half = at.hexWidth / 2;
    // Above the yard when there is room under the top bar, else below it.
    const above = at.y - half - height - 8 > 70;
    const top = above ? at.y - half * 0.6 - height - 6 : at.y + half * 0.9 + 6;
    const left = Math.min(Math.max(at.x - width / 2, 8), view.width - width - 8);
    card.style.transform = `translate(${Math.round(left)}px, ${Math.round(Math.max(8, top))}px)`;
    // The caret points at the yard.
    card.style.setProperty("--xfer-caret", `${Math.round(Math.min(Math.max(at.x - left, 16), width - 16))}px`);
    for (const [baseid, plate] of this.plateOf) plate.node.classList.toggle("is-peeked", baseid === yard.baseid);
    card.classList.toggle("is-below", !above);
  }

  /* ── The tray ─────────────────────────────────────────────────────── */

  private openTray(): void {
    const state = this.state;
    const anchor = this.anchor;
    if (!state || !anchor) return;
    const name = this.options.nameOf(anchor);
    this.tray = new Panel({
      title: state.mode === "out" ? MOVE_TEXT.titleOut(name) : MOVE_TEXT.titleIn(name),
      className: "xfer-tray",
      closeOnEscape: true,
      onClose: () => {
        if (this.tray) {
          this.tray = null;
          this.end();
        }
      },
    });
    this.tray.element.setAttribute("role", "region");
    this.tray.titlebar.querySelector("button")?.setAttribute("aria-label", MOVE_TEXT.close);
    this.tray.mount(this.options.layer);
  }

  private renderTray(): void {
    const tray = this.tray;
    const state = this.state;
    const anchor = this.anchor;
    const current = this.plan();
    if (!tray || !state || !anchor || !current) return;
    const { dst, held, room, plan } = current;
    const out = state.mode === "out";
    const sizeOf = this.options.sizeOf;

    // The rows and the strip stay; what is in them changes. The open stepper's
    // chip is put back where it was, never taken out: a held − or + and the
    // count being typed keep the finger and the keyboard.
    const parts = this.trayParts ?? this.makeTrayParts(tray);
    const { chips, chipsRow, actRow } = parts;
    const scrollLeft = chips.scrollLeft;

    const types = this.types();
    const nodes: HTMLElement[] = [];
    if (types.length === 0) nodes.push(el("span", "xfer-tray__none", out ? MOVE_TEXT.noneHere : MOVE_TEXT.noneOut));
    for (const id of types) nodes.push(this.chip(id, state, held, room));
    keepChildren(chips, nodes);

    // "All": as many of every type as fit, in roster order.
    const all = button("btn btn--outline xfer-all", "Pick as many as fit, every monster");
    all.append(el("span", "", MOVE_TEXT.every));
    // Greyed when it would change nothing (the room is full, or every monster is already picked).
    const filled = fillAll(types, held, room, sizeOf);
    const same = Object.keys(filled).length === Object.keys(state.picks).length &&
      Object.entries(filled).every(([id, n]) => state.picks[id] === n);
    all.disabled = types.length === 0 || same || this.busy || this.locked;
    all.addEventListener("click", () => {
      this.stepping = null;
      const latest = this.plan();
      if (!latest) return;
      this.update({ picks: fillAll(this.types(), latest.held, latest.room, sizeOf) });
    });
    keepChildren(chipsRow, [chips, all]);

    // Status: the room left at the target, counting down as monsters are picked.
    const status = el("div", "xfer-status");
    const target = dst[0];
    if (room !== null && target) {
      const left = el("span", "xfer-status__item");
      left.title = `Room left at ${this.options.nameOf(target)}`;
      // Moving out: an arrow says this is the room at the yard moved to, not here.
      if (out) left.append(el("i", "xfer-go__arrow xfer-status__to"));
      const rest = Math.max(0, room - roomOf(plan.moved, sizeOf));
      const full = rest < this.smallest();
      if (full) left.classList.add("is-full");
      // Nothing more fits: "Full", not a few rooms left that no monster can use.
      if (full) left.append(icon("housing", 24), el("b", "", MOVE_TEXT.full));
      else left.append(icon("housing", 24), el("b", "", formatAmount(rest)), el("small", "", MOVE_TEXT.free));
      status.append(left);
    }

    // Go says the next step until there is something to move.
    const go = button("btn btn--primary xfer-go");
    if (this.result && this.locked) {
      // Done: what moved, until move mode ends a moment later. Staying on, Go
      // says the next step at once; the toast and the plates say what moved.
      go.classList.add("is-done");
      go.append(el("i", "xfer-chip__check"), el("span", "", MOVE_TEXT.moved(this.result.total)));
    } else if (plan.total > 0 && target) {
      if (out) {
        go.append(
          el("span", "", MOVE_TEXT.move(plan.total)),
          el("i", "xfer-go__arrow"),
          el("span", "xfer-go__name", this.options.nameOf(target)),
        );
      } else {
        go.append(el("span", "", MOVE_TEXT.bring(plan.total, anchor.main)));
      }
    } else {
      go.classList.add("is-waiting");
      const words = state.ticks.length === 0 ? (out ? MOVE_TEXT.tickOut : MOVE_TEXT.tickIn) : MOVE_TEXT.pickFirst;
      go.append(el("span", "", words));
    }
    go.disabled = plan.total <= 0 || this.busy || this.locked;
    go.addEventListener("click", () => void this.go());
    actRow.replaceChildren(status, go);

    chips.scrollLeft = scrollLeft;
    // A stepper just opened: bring all of it into sight.
    const open = this.revealStep ? chips.querySelector<HTMLElement>(".xfer-chip.is-stepping") : null;
    this.revealStep = false;
    if (open) {
      const strip = chips.getBoundingClientRect();
      const box = open.getBoundingClientRect();
      if (box.right > strip.right) chips.scrollLeft += box.right - strip.right + 4;
      else if (box.left < strip.left) chips.scrollLeft -= strip.left - box.left + 4;
    }
    requestAnimationFrame(parts.fade);
    tray.element.classList.toggle("is-busy", this.busy);
    // The map's tools sit above the tray while it is up.
    requestAnimationFrame(() => {
      if (this.tray !== tray) return;
      this.options.layer.style.setProperty("--xfer-tray-height", `${Math.round(tray.element.offsetHeight)}px`);
    });
  }

  /** The tray's rows and its chip strip, once per tray. */
  private makeTrayParts(tray: Panel): NonNullable<TransferMode["trayParts"]> {
    const chips = el("div", "xfer-chips");
    chips.setAttribute("role", "group");
    const chipsRow = el("div", "xfer-tray__row xfer-tray__row--chips");
    const actRow = el("div", "xfer-tray__row xfer-tray__row--act");
    // More chips than fit: the strip fades at its right edge until scrolled to the end.
    const fade = (): void => {
      chips.classList.toggle("is-more-right", chips.scrollLeft + chips.clientWidth < chips.scrollWidth - 4);
      chips.classList.toggle("is-more-left", chips.scrollLeft > 4);
    };
    chips.addEventListener("scroll", fade, { passive: true });
    // A mouse wheel turns the strip sideways (a desktop mouse has no sideways wheel).
    chips.addEventListener(
      "wheel",
      (event) => {
        if (event.deltaX !== 0 || event.deltaY === 0 || chips.scrollWidth <= chips.clientWidth) return;
        event.preventDefault();
        chips.scrollLeft += event.deltaY;
      },
      { passive: false },
    );
    tray.setContent(chipsRow, actRow);
    const parts = { chips, chipsRow, actRow, fade };
    this.trayParts = parts;
    return parts;
  }

  /**
   * One monster type in the tray: its picture and "picked/most". A tap
   * anywhere on it opens its stepper: − [n] /most + Max ✓. The most is what
   * the ticked yards hold; + and Max stop where the next one would not fit,
   * and so does a typed count (patch 10.1 #4).
   */
  private chip(id: string, state: MoveState, held: (id: string) => number, room: number | null): HTMLElement {
    const name = monsterName(id);
    const most = held(id);
    const now = Math.min(state.picks[id] ?? 0, most);

    if (this.stepping === id && most > 0) {
      const stepper = this.stepperFor(id, name);
      const cap = maxFor(id, state.picks, held, room, this.options.sizeOf);
      stepper.chip.classList.toggle("is-on", now > 0);
      stepper.less.disabled = now <= 0;
      stepper.more.disabled = now >= cap;
      // Stopped by the room, not by the count: say so.
      if (now >= cap && cap < most) stepper.more.title = MOVE_TEXT.full;
      else stepper.more.removeAttribute("title");
      stepper.max.disabled = now >= cap;
      stepper.most.textContent = `/${formatAmount(most)}`;
      // Not under the player's typing: the field shows what is picked.
      if (document.activeElement !== stepper.field) stepper.field.value = formatAmount(now);
      return stepper.chip;
    }

    // Closed: the whole chip is one button.
    const chip = button("xfer-chip", `${name}: ${formatAmount(now)} of ${formatAmount(most)}, tap to set how many`);
    chip.dataset["id"] = id;
    if (now > 0) chip.classList.add("is-on");
    chip.disabled = most <= 0 || this.busy || this.locked;
    const face = el("span", "xfer-chip__face");
    face.append(portrait(id, "xfer-chip__pic"));
    const count = el("span", "xfer-chip__count");
    count.append(
      el("b", now > 0 ? "" : "is-none", formatAmount(now)),
      el("small", "", `/${formatAmount(most)}`),
      el("i", "xfer-chip__edit"),
    );
    chip.append(face, count);
    chip.addEventListener("click", () => {
      this.stepping = id;
      this.revealStep = true;
      this.render();
      // With a mouse, the count is ready to type into at once; a phone keeps
      // its keyboard down until the number itself is tapped.
      if (finePointer()) this.stepper?.field.focus({ preventScroll: true });
    });
    return chip;
  }

  /**
   * The stepper open on `id`, made once and kept across redraws. A tap on −
   * or + steps one; held, they repeat and speed up (owner, 29 Nov 2026,
   * "Speeds up": ones, then tens, then hundreds; see `speedUpSize`). The
   * count between them takes typing (patch 10.1 #4, owner: "Possible to make
   * it typable?").
   */
  private stepperFor(id: string, name: string): Stepper {
    if (this.stepper?.id === id) return this.stepper;
    this.dropStepper();
    const make = (dir: 1 | -1, label: string, text: string) => {
      const node = button("xfer-step xfer-step--hold", label);
      node.textContent = text;
      node.dataset["step"] = dir > 0 ? "more" : "less";
      // Nothing on the press: a tap steps on release, a hold after the delay,
      // and a swipe across the button steps nothing.
      const drop = holdPress(
        node,
        { step: (heldMs) => this.holdStep(id, dir, heldMs), end: () => undefined },
        { stepOnPress: false, delayMs: SPEEDUP_DELAY_MS, interval: speedUpInterval, slopPx: STEP_SLOP_PX },
      );
      return { node, drop };
    };
    const less = make(-1, `Fewer ${name}`, "−");
    const more = make(1, `More ${name}`, "+");

    const chip = el("div", "xfer-chip is-stepping");
    chip.dataset["id"] = id;
    const face = el("span", "xfer-chip__face");
    face.title = name;
    face.append(portrait(id, "xfer-chip__pic"));

    // The count: tap it and type. A phone shows its number pad.
    const value = el("label", "xfer-step__n");
    const field = el("input", "xfer-step__field");
    field.type = "text";
    field.inputMode = "numeric";
    field.pattern = "[0-9]*";
    field.autocomplete = "off";
    field.spellcheck = false;
    field.enterKeyHint = "done";
    field.maxLength = 9;
    field.setAttribute("aria-label", `How many ${name}`);
    const mostNode = el("small", "xfer-step__most");
    value.append(field, mostNode);

    const max = button("xfer-step xfer-step--max", `As many ${name} as fit`);
    max.textContent = MOVE_TEXT.max;
    max.addEventListener("click", () => this.setPick(id, this.capOf(id)));
    const ok = button("xfer-step xfer-step--ok", "Done");
    ok.append(el("i", "xfer-chip__check"));
    ok.addEventListener("click", () => this.closeStepper());
    chip.append(face, less.node, value, more.node, max, ok);

    const unhook = this.wireField(id, field);
    this.stepper = {
      id,
      chip,
      less: less.node,
      field,
      most: mostNode,
      more: more.node,
      max,
      before: 0,
      drop: () => {
        less.drop();
        more.drop();
        unhook();
        this.stopKeyboardWatch();
      },
    };
    return this.stepper;
  }

  /**
   * Typing a count (patch 10.1 #4). Every keystroke sets the count at once
   * (no server call: the plates and the room left follow it), digits only, so
   * a paste of "1,818" is 1818 and letters do nothing; empty is 0. Past what
   * fits it stops at the most that fits and says which limit with a pulse:
   * the "/150" (that is all there is) or the room left (the target is full).
   * Enter or ✓ closes the stepper with the count; Escape puts back the count
   * from before the typing and closes the stepper only (a second Escape
   * closes move mode).
   */
  private wireField(id: string, field: HTMLInputElement): () => void {
    const onFocus = (): void => {
      const stepper = this.stepper;
      if (stepper?.field !== field) return;
      stepper.before = this.pickOf(id);
      field.value = String(stepper.before);
      // Typing replaces the count: select it all, and again after the tap's
      // own caret, but never once a digit is in (a slow frame on a busy phone
      // came after the first digit and the second replaced it).
      let typed = false;
      field.addEventListener("input", () => (typed = true), { once: true });
      field.select();
      requestAnimationFrame(() => {
        if (document.activeElement === field && !typed) field.select();
      });
      this.watchKeyboard();
    };
    const onInput = (): void => {
      if (!this.state || this.busy || this.locked) return;
      const digits = typedDigits(field.value);
      const cap = this.capOf(id);
      const typed = digits === "" ? 0 : Number(digits);
      const n = Math.min(typed, cap);
      const shown = typed > cap ? String(cap) : digits;
      if (field.value !== shown) field.value = shown;
      if (n !== this.pickOf(id)) this.setPick(id, n);
      if (typed > cap) this.flashCap(id);
    };
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === "Enter") {
        event.preventDefault();
        event.stopPropagation();
        this.closeStepper();
      } else if (event.key === "Escape") {
        // Not the tray's Escape (that closes move mode): this one undoes the typing.
        event.preventDefault();
        event.stopPropagation();
        const back = this.stepper?.field === field ? this.stepper.before : this.pickOf(id);
        this.stepping = null;
        const state = this.state;
        if (state) this.update({ picks: { ...state.picks, [id]: Math.min(back, this.capOf(id)) } });
      } else if (event.key === "ArrowUp" || event.key === "ArrowDown") {
        event.preventDefault();
        const n = Math.min(this.capOf(id), Math.max(0, this.pickOf(id) + (event.key === "ArrowUp" ? 1 : -1)));
        this.setPick(id, n);
        field.value = String(n);
      }
    };
    const onBlur = (): void => {
      this.stopKeyboardWatch();
      // Left empty, or with what was typed: the field shows the count as the chip does.
      if (this.stepper?.field === field && this.state) field.value = formatAmount(this.pickOf(id));
    };
    field.addEventListener("focus", onFocus);
    field.addEventListener("input", onInput);
    field.addEventListener("keydown", onKey);
    field.addEventListener("blur", onBlur);
    return () => {
      field.removeEventListener("focus", onFocus);
      field.removeEventListener("input", onInput);
      field.removeEventListener("keydown", onKey);
      field.removeEventListener("blur", onBlur);
    };
  }

  /** A short pulse on what stopped a typed count: the "/most" (all there is) or the room left (the target is full). */
  private flashCap(id: string): void {
    const stepper = this.stepper;
    const current = this.plan();
    if (!stepper || !current) return;
    const byRoom = this.capOf(id) < current.held(id);
    const limit = byRoom ? this.tray?.body.querySelector<HTMLElement>(".xfer-status__item") : stepper.most;
    for (const node of [stepper.field, limit]) {
      if (!node) continue;
      node.classList.remove("is-capped");
      void node.offsetWidth;
      node.classList.add("is-capped");
    }
  }

  /**
   * A phone's keyboard covers the bottom of the screen, where the tray is:
   * while the count is typed in, the tray rides on top of it.
   */
  private watchKeyboard(): void {
    this.stopKeyboardWatch();
    const view = typeof window === "undefined" ? undefined : window.visualViewport;
    if (!view) return;
    const layer = this.options.layer;
    const lift = (): void => {
      const covered = Math.round(window.innerHeight - view.height - view.offsetTop);
      // A few dozen pixels is a browser bar coming and going, not a keyboard.
      const keyboard = covered > 80 ? covered : 0;
      if (keyboard > 0) layer.style.setProperty("--xfer-kb", `${keyboard}px`);
      else layer.style.removeProperty("--xfer-kb");
      this.tray?.element.classList.toggle("is-keyboard", keyboard > 0);
    };
    view.addEventListener("resize", lift);
    view.addEventListener("scroll", lift);
    lift();
    this.keyboardWatch = () => {
      view.removeEventListener("resize", lift);
      view.removeEventListener("scroll", lift);
      layer.style.removeProperty("--xfer-kb");
      this.tray?.element.classList.remove("is-keyboard");
    };
  }

  private stopKeyboardWatch(): void {
    const stop = this.keyboardWatch;
    this.keyboardWatch = null;
    stop?.();
  }

  private dropStepper(): void {
    const stepper = this.stepper;
    this.stepper = null;
    stepper?.drop();
  }

  private closeStepper(): void {
    this.stepping = null;
    this.render();
  }

  /** How many of `id` are picked now. */
  private pickOf(id: string): number {
    const state = this.state;
    const current = this.plan();
    return state && current ? Math.min(state.picks[id] ?? 0, current.held(id)) : 0;
  }

  /** The most of `id` that can be picked now, with the other picks as they are. */
  private capOf(id: string): number {
    const state = this.state;
    const current = this.plan();
    return state && current ? maxFor(id, state.picks, current.held, current.room, this.options.sizeOf) : 0;
  }

  private setPick(id: string, n: number): void {
    const state = this.state;
    if (!state) return;
    this.update({ picks: { ...state.picks, [id]: Math.max(0, n) } });
  }

  /**
   * One step of − or + on `id`, read from the latest counts (not the ones
   * drawn when the button was pressed). False when it can go no further: 0
   * going down, the most that fits going up, or the stepper has closed.
   */
  private holdStep(id: string, dir: 1 | -1, heldMs: number): boolean {
    const state = this.state;
    const current = this.plan();
    if (!state || !current || this.stepping !== id || this.busy || this.locked) return false;
    const now = Math.min(state.picks[id] ?? 0, current.held(id));
    const cap = maxFor(id, state.picks, current.held, current.room, this.options.sizeOf);
    if (dir > 0 ? now >= cap : now <= 0) return false;
    const next = Math.min(cap, Math.max(0, speedUpNext(now, dir, speedUpSize(heldMs))));
    this.update({ picks: { ...state.picks, [id]: next } });
    return dir > 0 ? next < cap : next > 0;
  }

  /* ── Go ───────────────────────────────────────────────────────────── */

  private async go(): Promise<void> {
    const state = this.state;
    const anchor = this.anchor;
    const current = this.plan();
    if (!state || !anchor || !current || current.plan.total <= 0 || this.busy) return;
    const { plan, src, dst } = current;
    const pairs = pairsOf(plan, state.mode, state.anchor);
    this.busy = true;
    this.stepping = null;
    this.dropStepper();
    this.render();
    try {
      const answer = await this.options.send(pairs);
      if (this.state !== state) return;
      // The server's rosters, as it wrote them.
      for (const written of answer.yards) {
        const yard = this.byId.get(written.baseid);
        if (yard) this.byId.set(written.baseid, { ...yard, housed: written.housed, capacity: written.capacity });
      }
      this.yards = this.yards.map((yard) => this.byId.get(yard.baseid) ?? yard);
      this.options.onMoved(pairs.flatMap((pair) => [pair.from, pair.to]));
      this.busy = false;
      const result = { add: plan.add, sub: plan.sub, total: plan.total };
      this.showResult(plan, src, dst);
      if (this.stays) {
        // Move mode stays on (patch 10.1 #3): the next move starts at once.
        // Bringing keeps its ticked yards; moving out keeps its target only in
        // `same`. A yard that filled up or emptied drops out, and the counts
        // `repeat` keeps are cut to what is left.
        const after = this.options.after;
        this.update({
          ticks: state.mode === "in" || after === "same" ? state.ticks : [],
          picks: after === "repeat" ? state.picks : {},
        });
        // What moved shows on the plates and Go until the next tap.
        this.result = result;
        this.render();
        this.resultTimer = setTimeout(() => {
          this.resultTimer = null;
          if (!this.result || !this.state) return;
          this.result = null;
          this.render();
        }, RESULT_MS);
        return;
      }
      this.result = result;
      this.render();
      this.resultTimer = setTimeout(() => this.end(), RESULT_MS);
    } catch (caught) {
      if (this.state !== state) return;
      this.busy = false;
      this.showToast([el("span", "xfer-toast__line", MOVE_TEXT.problem + messageOf(caught))], true, 6_000);
      // Read the yards again: something changed under the move.
      try {
        this.setYards(await this.options.load());
      } catch {
        // Keep what we had.
      }
      if (this.state !== state) return;
      // A yard may have come under attack or filled up: the ticks and counts follow.
      this.update({});
    }
  }

  private showResult(plan: MovePlan, src: readonly ArmyYard[], dst: readonly ArmyYard[]): void {
    const line = el("span", "xfer-toast__line");
    const types = Object.keys(plan.moved)
      .sort((a, b) => (plan.moved[b] ?? 0) - (plan.moved[a] ?? 0))
      .slice(0, 4);
    for (const id of types) line.append(portrait(id, "xfer-toast__pic"));
    line.append(el("b", "", formatAmount(plan.total)), el("i", "xfer-go__arrow"));
    const to = dst[0];
    line.append(el("span", "", to?.main ? MOVE_TEXT.home : to ? this.options.nameOf(to) : ""));
    const sources = Object.keys(plan.sub);
    const from = this.byId.get(sources[0] ?? "") ?? src[0];
    const sub = sources.length > 1 ? MOVE_TEXT.fromMany(sources.length) : MOVE_TEXT.fromOne(from ? this.options.nameOf(from) : "");
    this.showToast([line, el("small", "xfer-toast__sub", sub)], false, 4_500);
  }

  private showToast(lines: HTMLElement[], bad: boolean, ms = 4_000): void {
    if (!this.over.isConnected) this.options.layer.append(this.over);
    const toast = this.toast;
    toast.replaceChildren();
    const mark = el("i", bad ? "xfer-toast__mark is-bad" : "xfer-toast__mark");
    const body = el("span", "xfer-toast__body");
    body.append(...lines);
    toast.append(mark, body);
    toast.classList.toggle("is-bad", bad);
    toast.hidden = false;
    if (this.toastTimer) clearTimeout(this.toastTimer);
    this.toastTimer = null;
    if (ms > 0)
      this.toastTimer = setTimeout(() => {
        toast.hidden = true;
        if (!this.state) this.over.remove();
      }, ms);
  }
}

const messageOf = (caught: unknown): string => {
  if ((caught as { name?: unknown } | null)?.name === "NetworkError") return "the server could not be reached.";
  return caught instanceof Error && caught.message ? caught.message : "something went wrong.";
};
