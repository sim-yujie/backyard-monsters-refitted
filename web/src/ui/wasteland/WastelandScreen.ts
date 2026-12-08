import type { WastelandFriendCall, WastelandState, WastelandYard } from "@/api/wasteland";
import {
  ARM_NAMES,
  RING_KIND_WORDS,
  STATUS_WORDS,
  armProgress,
  armYards,
  clearedCount,
  nextRing,
  readyYards,
  ringDay,
  ringProgress,
  snowflakeLinks,
  timeLeft,
  toughnessSkulls,
  yardLine,
  yardName,
  yardPoint,
} from "@/game/wasteland/wastelandMap";
import { Popup } from "@/ui/Popup";
import "@/ui/styles/wasteland.css";

/**
 * The Frozen Wasteland's map screen (Frostmaw's Christmas event): the
 * snowflake of 43 Frostmaw yards, opened from the Frozen Rift at the yard's
 * north edge (`game/yard/plugins/frostChain.ts`).
 *
 * PROTOTYPE, LOOK NOT CHOSEN: four directions from neon's advice
 * (`docs/design/wasteland-map/neon-out-r1.md`), for the owner to
 * pick on the desk; then the other three go.
 *
 * - `a` Glacier War Table: a game window, the whole snowflake beside an
 *   inspector rail; a phone opens on a list.
 * - `b` Frozen Frontier: a full-screen map of ice islands, fog over the rings
 *   still to come, a floating card and a bottom dock.
 * - `c` Frost Astrolabe: six arm wedges round the throne; an arm opens as a
 *   tree of its seven yards beside the card.
 * - `d` Operations Board: the yards ready to attack as cards, the most
 *   damaged first, beside a small snowflake radar.
 */

export type WastelandLook = "a" | "b" | "c" | "d";
export const WASTELAND_LOOKS: readonly WastelandLook[] = ["a", "b", "c", "d"];

export interface WastelandActions {
  /** Attack `yard` of the map shown (the player's own, or the friend's who called). Resolves once started or refused. */
  readonly attack: (yard: WastelandYard, owner: number | null) => Promise<void> | void;
  /** Call for help on `baseid`, or end the call (null). Resolves with the fresh map. */
  readonly callForHelp: (baseid: string | null) => Promise<WastelandState | null>;
  /** Opens a friend's map, to help them. */
  readonly openFriend: (call: WastelandFriendCall) => Promise<WastelandState | null>;
  /** Back to the player's own map. */
  readonly openOwn: () => Promise<WastelandState | null>;
  /** The Ice Throne's Krampus. */
  readonly claimKrampus: () => Promise<void> | void;
  readonly onClose?: () => void;
}

export const WASTELAND_TITLE = "Frozen Wasteland";
const SVG = "http://www.w3.org/2000/svg";

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text?: string): HTMLElementTagNameMap[K] => {
  const node = document.createElement(tag);
  node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
};

const button = (label: string, className: string, onClick: () => void): HTMLButtonElement => {
  const node = el("button", className, label);
  node.type = "button";
  node.addEventListener("click", onClick);
  return node;
};

const svg = <K extends keyof SVGElementTagNameMap>(tag: K, attributes: Record<string, string | number>): SVGElementTagNameMap[K] => {
  const node = document.createElementNS(SVG, tag);
  for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, String(value));
  return node;
};

/** The icon on a yard for its status: never colour alone. */
export const STATUS_ICON: Readonly<Record<WastelandYard["status"], string>> = {
  cleared: "✔",
  open: "⚔",
  locked: "🔒",
  waiting: "⏳",
};
const CALL_ICON = "📣";

/** Map units: the snowflake spans -1..1; the view leaves room round the tips. */
const VIEW = 1.2;
/** A yard's drawn radius by kind, in map units. */
const RADIUS = { leaf: 0.075, junction: 0.095, throne: 0.14 } as const;

const polygon = (x: number, y: number, r: number, sides: number, turn = -Math.PI / 2, inner?: number): string =>
  Array.from({ length: inner ? sides * 2 : sides }, (_, i) => {
    const a = turn + ((Math.PI * 2) / (inner ? sides * 2 : sides)) * i;
    const d = inner && i % 2 === 1 ? r * inner : r;
    return `${(x + Math.cos(a) * d).toFixed(3)},${(y + Math.sin(a) * d).toFixed(3)}`;
  }).join(" ");

/**
 * A yard's shape, per look (neon r1: tier by size and silhouette, never by
 * the red/green alone): leaves diamonds or gems, junctions hexes, the throne
 * a six-pointed crest.
 */
const shapeOf = (look: WastelandLook, yard: WastelandYard): SVGElement => {
  const r = RADIUS[yard.kind];
  const { x, y } = yardPoint(yard);
  if (yard.kind === "throne") return svg("polygon", { points: polygon(x, y, r, 6, -Math.PI / 2, 0.55), class: "wl-shape" });
  if (yard.kind === "junction") return svg("polygon", { points: polygon(x, y, r, 6), class: "wl-shape" });
  if (look === "b") return svg("polygon", { points: polygon(x, y, r, 6), class: "wl-shape" });
  if (look === "d") return svg("circle", { cx: x, cy: y, r: r * 0.85, class: "wl-shape" });
  return svg("polygon", { points: `${x},${y - r * 1.2} ${x + r * 0.85},${y} ${x},${y + r * 1.2} ${x - r * 0.85},${y}`, class: "wl-shape" });
};

type View = "map" | "list" | "calls" | "overview" | "arm" | "deck" | "targets";

export class WastelandScreen {
  readonly popup: Popup;
  private state: WastelandState | null = null;
  private selected: string | null = null;
  private arm = 0;
  private view: View;
  private busy = false;
  private readonly root: HTMLElement;
  private readonly status: HTMLElement;
  private readonly timer: ReturnType<typeof setInterval>;

  constructor(
    host: HTMLElement,
    private readonly actions: WastelandActions,
    private readonly look: WastelandLook = "c",
  ) {
    const phone = typeof window !== "undefined" && window.matchMedia?.("(max-width: 620px)").matches === true;
    this.view = look === "a" ? (phone ? "list" : "map") : look === "c" ? "overview" : look === "d" ? (phone ? "deck" : "deck") : "map";
    this.popup = new Popup({
      title: WASTELAND_TITLE,
      className: `wasteland wasteland--${look}`,
      onClose: () => {
        clearInterval(this.timer);
        actions.onClose?.();
      },
    });
    this.root = el("div", "wl");
    this.status = el("p", "wl-status", "Loading the Frozen Wasteland…");
    this.popup.setContent(this.status, this.root);
    this.popup.mount(host);
    this.timer = setInterval(() => this.tick(), 1000);
  }

  /** The map, fresh from the server. */
  setState(state: WastelandState): void {
    this.state = state;
    this.busy = false;
    this.setStatus(!state.on ? "The Frozen Wasteland is closed: the Frostmaw event is over." : !state.riftOpen ? "The Frozen Rift has not opened yet." : null);
    if (state.owner && state.call) {
      this.selected = state.call.baseid;
      const yard = state.yards.find((one) => one.baseid === state.call!.baseid);
      if (yard?.arm !== null && yard?.arm !== undefined) this.arm = yard.arm;
      if (this.look === "c") this.view = "arm";
      if (this.look === "a" || this.look === "b") this.view = "map";
      if (this.look === "d") this.view = "deck";
    }
    if (this.selected && !state.yards.some((yard) => yard.baseid === this.selected)) this.selected = null;
    this.render();
  }

  setStatus(text: string | null): void {
    this.status.textContent = text ?? "";
    this.status.hidden = text === null;
  }

  /** Selects a yard (tests and the flow clip): on the Astrolabe it opens its arm. */
  select(baseid: string | null): void {
    this.selected = baseid;
    const yard = baseid ? this.state?.yards.find((one) => one.baseid === baseid) : undefined;
    if (yard && this.look === "c") {
      if (yard.arm !== null) {
        this.arm = yard.arm;
        this.view = "arm";
      }
    }
    this.render();
    // On a phone the card may be below the view: bring it in.
    if (yard && this.look !== "b") this.popup.element.querySelector(".wl-card")?.scrollIntoView?.({ block: "nearest" });
  }

  /** Shows one of the look's views (tests and the flow clip). */
  show(view: View, arm?: number): void {
    // A's phone sheet and B's floating card belong to the view they were opened on.
    if ((this.look === "a" || this.look === "b") && view !== this.view) this.selected = null;
    this.view = view;
    if (arm !== undefined) this.arm = arm;
    this.render();
  }

  close(): void {
    this.popup.close();
  }

  private tick(): void {
    if (!this.popup.element.isConnected) {
      clearInterval(this.timer);
      return;
    }
    if (!this.state) return;
    this.state = { ...this.state, now: this.state.now + 1 };
    for (const node of this.popup.element.querySelectorAll<HTMLElement>("[data-countdown]")) {
      node.textContent = timeLeft(Number(node.dataset["countdown"]), this.state.now);
    }
  }

  /* ── The look's layout ───────────────────────────────────────────── */

  private render(): void {
    const state = this.state;
    this.root.replaceChildren();
    this.root.dataset["view"] = this.view;
    if (!state || !state.on) return;
    if (state.owner) this.root.append(this.friendBanner(state));
    switch (this.look) {
      case "a":
        this.renderA(state);
        break;
      case "b":
        this.renderB(state);
        break;
      case "c":
        this.renderC(state);
        break;
      default:
        this.renderD(state);
    }
  }

  /** A: Glacier War Table. */
  private renderA(state: WastelandState): void {
    this.root.append(this.thawTrack(state));
    this.root.append(this.segments([
      ["list", "List"],
      ["map", "Map"],
      ["calls", this.callsLabel(state, "SOS")],
    ]));
    const grid = el("div", "wl-a__grid");
    const mapPane = el("div", "wl-pane wl-pane--map");
    mapPane.append(this.snowflake(state, {}));
    const listPane = el("div", "wl-pane wl-pane--list");
    listPane.append(this.yardList(state));
    const rail = el("aside", "wl-pane wl-rail");
    const yard = this.selectedYard();
    if (yard) {
      rail.append(button("← Overview", "wl-back", () => this.select(null)), this.yardCard(state, yard));
    } else {
      rail.append(this.summary(state), this.callsList(state));
    }
    const callsPane = el("div", "wl-pane wl-pane--calls");
    callsPane.append(this.callsList(state));
    grid.append(mapPane, listPane, rail, callsPane);
    this.root.append(grid);
    // A phone shows the card as a sheet over the view it was picked from.
    if (yard) this.root.append(this.sheet(state, yard));
  }

  /** B: Frozen Frontier, full screen. */
  private renderB(state: WastelandState): void {
    const next = nextRing(state);
    const pill = el("div", "wl-b__pill");
    pill.append(
      el("strong", "", `${clearedCount(state)}/43 cleared`),
      ...(next ? [el("span", "", ` · ${next.name} thaw in `), this.countdown(next.at, state.now)] : []),
    );
    const stage = el("div", "wl-b__stage");
    const scroll = el("div", "wl-b__scroll");
    scroll.append(this.snowflake(state, { fog: true, islands: true }));
    stage.append(scroll, pill);
    const yard = this.selectedYard();
    if (yard) {
      const card = el("div", "wl-b__card");
      card.append(this.yardCard(state, yard));
      stage.append(card);
    }
    if (this.view === "targets" || this.view === "calls") {
      const drawer = el("div", "wl-b__drawer");
      drawer.append(
        button("×", "btn btn--ghost btn--icon wl-b__drawer-close", () => this.show("map")),
        this.view === "targets" ? this.yardList(state, true) : this.callsList(state),
      );
      drawer.querySelector(".wl-b__drawer-close")?.setAttribute("aria-label", "Close the list");
      stage.append(drawer);
    }
    const dock = el("div", "wl-b__dock");
    dock.append(
      button(`⚔ Targets (${readyYards(state).length})`, "wl-dock", () => this.show(this.view === "targets" ? "map" : "targets")),
      button(this.callsLabel(state, "📣 SOS"), "wl-dock", () => this.show(this.view === "calls" ? "map" : "calls")),
      button("⬚ Fit all", "wl-dock", () => {
        scroll.scrollTo({ left: (scroll.scrollWidth - scroll.clientWidth) / 2, top: (scroll.scrollHeight - scroll.clientHeight) / 2 });
      }),
    );
    this.root.append(stage, dock);
    requestAnimationFrame(() => {
      scroll.scrollLeft = (scroll.scrollWidth - scroll.clientWidth) / 2;
      scroll.scrollTop = (scroll.scrollHeight - scroll.clientHeight) / 2;
    });
  }

  /** C: Frost Astrolabe. */
  private renderC(state: WastelandState): void {
    const next = nextRing(state);
    const strip = el("div", "wl-strip");
    strip.append(el("strong", "", `${clearedCount(state)}/43 cleared`));
    if (next) strip.append(el("span", "", ` · Next thaw: ${next.name} in `), this.countdown(next.at, state.now));
    this.root.append(strip);
    this.root.append(this.segments([
      ["overview", "Snowflake"],
      ["arm", `Arm ${ARM_NAMES[this.arm]}`],
      ["calls", this.callsLabel(state, "Friends")],
    ]));
    const grid = el("div", "wl-c__grid");
    if (this.view === "calls") {
      grid.append(this.callsList(state));
    } else if (this.view === "overview") {
      const left = el("div", "wl-c__overview");
      left.append(this.snowflake(state, { wedges: true }));
      const jump = readyYards(state)[0];
      if (jump) {
        left.append(
          button(
            `Next open: ${yardName(jump)}${jump.damage ? ` · ${jump.damage}% damaged` : ""} →`,
            "wl-jump",
            () => this.select(jump.baseid),
          ),
        );
      }
      const right = el("aside", "wl-rail");
      right.append(this.summary(state), this.armList(state));
      grid.append(left, right);
    } else {
      const left = el("div", "wl-c__arm");
      const nav = el("div", "wl-c__nav");
      nav.append(
        button("◀", "wl-c__step", () => this.show("arm", (this.arm + 5) % 6)),
        el("strong", "wl-c__arm-name", `Arm ${ARM_NAMES[this.arm]} · ${this.arm + 1}/6`),
        button("▶", "wl-c__step", () => this.show("arm", (this.arm + 1) % 6)),
        button("All arms", "wl-c__all", () => this.show("overview")),
      );
      nav.querySelectorAll(".wl-c__step")[0]?.setAttribute("aria-label", "The arm before");
      nav.querySelectorAll(".wl-c__step")[1]?.setAttribute("aria-label", "The next arm");
      left.append(nav, this.armTree(state, this.arm));
      const right = el("aside", "wl-rail");
      const yard = this.selectedYard();
      right.append(yard ? this.yardCard(state, yard) : el("p", "wl-hint", "Tap a yard to see it. Each yard opens when the yards above it are cleared."));
      grid.append(left, right);
    }
    this.root.append(grid);
  }

  /** D: Operations Board. */
  private renderD(state: WastelandState): void {
    const head = el("div", "wl-d__head");
    head.append(this.thawTrack(state));
    const trophy = el("div", "wl-d__trophy");
    const inner = ringProgress(state, 3);
    trophy.append(el("span", "wl-d__trophy-icon", "👑"), el("span", "", `Krampus: ${inner.cleared}/6 Keeps`));
    head.append(trophy);
    this.root.append(head);
    this.root.append(this.segments([
      ["deck", `Attack (${readyYards(state).length})`],
      ["map", "Snowflake"],
      ["calls", this.callsLabel(state, "Friends")],
    ]));
    const grid = el("div", "wl-d__grid");
    const radar = el("div", "wl-pane wl-pane--map");
    radar.append(this.snowflake(state, {}), this.summary(state));
    const deck = el("div", "wl-pane wl-pane--deck");
    if (state.friendCalls.length > 0 && !state.owner) {
      const sos = button(
        `${CALL_ICON} ${state.friendCalls.length} friend${state.friendCalls.length === 1 ? "" : "s"} called for help · earn ${state.helperShiny} Shiny each`,
        "wl-d__sos",
        () => this.show("calls"),
      );
      deck.append(sos);
    }
    const yard = this.selectedYard();
    if (yard) deck.append(this.yardCard(state, yard));
    deck.append(el("h3", "wl-heading", "Ready to attack"));
    const ready = readyYards(state).filter((one) => one.baseid !== yard?.baseid);
    for (const one of ready) deck.append(this.yardRow(state, one, true));
    if (ready.length === 0 && !yard) deck.append(el("p", "wl-hint", "Nothing to attack right now. The next ring thaws soon."));
    const locked = state.yards.filter((one) => one.status === "locked");
    if (locked.length > 0) {
      deck.append(el("h3", "wl-heading", "Locked"));
      for (const one of locked.slice(0, 6)) deck.append(this.yardRow(state, one, false));
    }
    const calls = el("div", "wl-pane wl-pane--calls");
    calls.append(this.callsList(state));
    grid.append(radar, deck, calls);
    this.root.append(grid);
  }

  /* ── Parts ───────────────────────────────────────────────────────── */

  private selectedYard(): WastelandYard | undefined {
    return this.selected ? this.state?.yards.find((one) => one.baseid === this.selected) : undefined;
  }

  private callsLabel(state: WastelandState, word: string): string {
    return state.friendCalls.length > 0 ? `${word} (${state.friendCalls.length})` : word;
  }

  private countdown(at: number, now: number): HTMLElement {
    const node = el("span", "wl-countdown", timeLeft(at, now));
    node.dataset["countdown"] = String(at);
    return node;
  }

  private segments(items: readonly (readonly [View, string])[]): HTMLElement {
    const row = el("div", "wl-segments tab-row");
    row.setAttribute("role", "group");
    row.setAttribute("aria-label", "Show");
    for (const [view, label] of items) {
      const tab = button(label, "wl-segment", () => this.show(view));
      tab.dataset["view"] = view;
      tab.setAttribute("aria-pressed", String(this.view === view));
      row.append(tab);
    }
    return row;
  }

  private friendBanner(state: WastelandState): HTMLElement {
    const banner = el("div", "wl-banner");
    banner.append(
      el("span", "", `${CALL_ICON} Helping ${state.owner!.username}: attack the yard they called you to.`),
      button("My Wasteland", "btn btn--secondary wl-banner__back", () => void this.actions.openOwn().then((fresh) => fresh && this.setState(fresh))),
    );
    return banner;
  }

  /** The five rings as a track: day, name, cleared of all, or the countdown. */
  private thawTrack(state: WastelandState): HTMLElement {
    const track = el("ol", "wl-thaw");
    track.setAttribute("aria-label", "When each ring opens");
    for (const ring of state.rings) {
      const progress = ringProgress(state, ring.ring);
      const open = ring.opensAt <= state.now;
      const chip = el("li", `wl-thaw__chip wl-thaw__chip--${open ? (progress.cleared === progress.of ? "done" : "open") : "waiting"}`);
      chip.append(el("span", "wl-thaw__day", `Day ${ringDay(state, ring.ring) ?? "?"}`), el("span", "wl-thaw__name", ring.name));
      if (open) chip.append(el("span", "wl-thaw__count", `${progress.cleared}/${progress.of}`));
      else chip.append(this.countdown(ring.opensAt, state.now));
      track.append(chip);
    }
    return track;
  }

  private summary(state: WastelandState): HTMLElement {
    const box = el("div", "wl-summary");
    const done = clearedCount(state);
    const bar = el("div", "wl-meter");
    const fill = el("div", "wl-meter__fill");
    fill.style.width = `${Math.round((done / 43) * 100)}%`;
    bar.append(fill);
    box.append(
      el("strong", "wl-summary__count", `${done} / 43 yards cleared`),
      bar,
      el("p", "wl-summary__prize", "Clear the Ice Throne to win your own Krampus."),
    );
    return box;
  }

  /** The snowflake as SVG; `wedges` adds the six arm wedges (C), `fog` veils rings still to come (B). */
  private snowflake(state: WastelandState, options: { wedges?: boolean; fog?: boolean; islands?: boolean }): SVGSVGElement {
    const map = svg("svg", { viewBox: `${-VIEW} ${-VIEW} ${VIEW * 2} ${VIEW * 2}`, class: "wl-map", role: "group" });
    map.setAttribute("aria-label", "The snowflake of 43 Frostmaw yards");
    const byId = new Map(state.yards.map((yard) => [yard.baseid, yard]));
    map.append(svg("circle", { cx: 0, cy: 0, r: 1.1, class: "wl-dial" }));
    for (const r of [0.32, 0.62, 0.9]) map.append(svg("circle", { cx: 0, cy: 0, r, class: "wl-ring-line" }));
    if (options.wedges) {
      for (let arm = 0; arm < 6; arm++) {
        const a0 = ((-90 + 60 * arm - 30) * Math.PI) / 180;
        const a1 = ((-90 + 60 * arm + 30) * Math.PI) / 180;
        const r = 1.1;
        const wedge = svg("path", {
          d: `M ${0.17 * Math.cos(a0)} ${0.17 * Math.sin(a0)} L ${r * Math.cos(a0)} ${r * Math.sin(a0)} A ${r} ${r} 0 0 1 ${r * Math.cos(a1)} ${r * Math.sin(a1)} L ${0.17 * Math.cos(a1)} ${0.17 * Math.sin(a1)} Z`,
          class: "wl-wedge",
          tabindex: 0,
          role: "button",
        });
        const progress = armProgress(state, arm);
        wedge.setAttribute("aria-label", `Arm ${ARM_NAMES[arm]}: ${progress.cleared} of 7 cleared, ${progress.open} open`);
        wedge.addEventListener("click", () => this.show("arm", arm));
        map.append(wedge);
        const mid = ((-90 + 60 * arm) * Math.PI) / 180;
        const label = svg("text", { x: 1.03 * Math.cos(mid), y: 1.03 * Math.sin(mid), class: "wl-wedge-label", "text-anchor": "middle", "dominant-baseline": "central" });
        label.textContent = ARM_NAMES[arm]!;
        map.append(label);
      }
    }
    for (const link of snowflakeLinks(state.yards)) {
      const from = byId.get(link.from);
      const to = byId.get(link.to);
      if (!from || !to) continue;
      const a = yardPoint(from);
      const b = yardPoint(to);
      map.append(svg("line", { x1: a.x, y1: a.y, x2: b.x, y2: b.y, class: `wl-link wl-link--${from.status === "cleared" ? "lit" : "dark"}` }));
    }
    if (options.fog) {
      // Each ring still to come under a band of drifting fog.
      const bands = [[0.78, 1.06], [0.52, 0.72], [0.18, 0.5], [0.2, 0.42], [0, 0.18]];
      for (const ring of state.rings) {
        if (ring.opensAt <= state.now) continue;
        const [inner, outer] = bands[ring.ring]!;
        const mid = (inner! + outer!) / 2;
        map.append(svg("circle", { cx: 0, cy: 0, r: mid, class: "wl-fog", "stroke-width": outer! - inner! }));
      }
    }
    for (const yard of state.yards) map.append(this.yardNode(state, yard, options.islands === true));
    return map;
  }

  private yardNode(state: WastelandState, yard: WastelandYard, island: boolean): SVGGElement {
    const calledHere = state.call?.baseid === yard.baseid;
    const group = svg("g", {
      class: [
        "wl-yard",
        `wl-yard--${yard.kind}`,
        `wl-yard--${yard.status}`,
        this.selected === yard.baseid ? "wl-yard--selected" : "",
        calledHere ? "wl-yard--called" : "",
      ].join(" "),
      tabindex: 0,
      role: "button",
      "data-baseid": yard.baseid,
    });
    group.setAttribute("aria-label", `${yardName(yard)}, ${STATUS_WORDS[yard.status]}${yard.damage ? `, ${yard.damage}% damaged` : ""}`);
    const { x, y } = yardPoint(yard);
    const r = RADIUS[yard.kind];
    group.append(svg("circle", { cx: x, cy: y, r: r * 1.6, class: "wl-hit" }));
    if (island) group.append(svg("ellipse", { cx: x, cy: y + r * 0.55, rx: r * 1.35, ry: r * 0.7, class: "wl-island" }));
    if (yard.status === "open") group.append(svg("circle", { cx: x, cy: y, r: r * 1.32, class: "wl-pulse" }));
    group.append(shapeOf(this.look, yard));
    if (yard.damage && yard.status === "open") {
      const ring = r * 1.32;
      const length = 2 * Math.PI * ring;
      group.append(
        svg("circle", {
          cx: x,
          cy: y,
          r: ring,
          class: "wl-damage",
          "stroke-dasharray": `${((length * yard.damage) / 100).toFixed(3)} ${length.toFixed(3)}`,
          transform: `rotate(-90 ${x} ${y})`,
        }),
      );
    }
    const icon = svg("text", { x, y, class: "wl-icon", "text-anchor": "middle", "dominant-baseline": "central" });
    icon.textContent = calledHere ? CALL_ICON : STATUS_ICON[yard.status];
    group.append(icon);
    if (yard.kind !== "leaf" || island) {
      const label = svg("text", { x, y: y + r + 0.065, class: "wl-label", "text-anchor": "middle" });
      label.textContent = yard.damage && yard.status === "open" ? `${yardName(yard)} ${yard.damage}%` : yardName(yard);
      group.append(label);
    }
    const choose = () => this.select(this.selected === yard.baseid ? null : yard.baseid);
    group.addEventListener("click", (event) => {
      event.stopPropagation();
      choose();
    });
    group.addEventListener("keydown", (event) => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        choose();
      }
    });
    return group;
  }

  /** The Astrolabe's arm as a tree, outside in: its 3 outer leaves, junction, 2 inner leaves, junction, then the throne. */
  private armTree(state: WastelandState, arm: number): HTMLElement {
    const yards = armYards(state, arm);
    const throne = state.yards.find((yard) => yard.kind === "throne");
    const tree = el("ol", "wl-tree");
    const rows: WastelandYard[][] = [
      yards.filter((yard) => yard.ring === 0),
      yards.filter((yard) => yard.ring === 1),
      yards.filter((yard) => yard.ring === 2),
      yards.filter((yard) => yard.ring === 3),
      throne ? [throne] : [],
    ];
    rows.forEach((row, index) => {
      const item = el("li", `wl-tree__row wl-tree__row--${index}`);
      const ring = state.rings.find((one) => one.ring === index);
      item.append(el("span", "wl-tree__ring", `${ring?.name ?? ""} · Day ${ringDay(state, index) ?? "?"}`));
      const plaques = el("div", "wl-tree__plaques");
      for (const yard of row) plaques.append(this.plaque(state, yard));
      item.append(plaques);
      tree.append(item);
    });
    return tree;
  }

  private plaque(state: WastelandState, yard: WastelandYard): HTMLButtonElement {
    const called = state.call?.baseid === yard.baseid;
    const plaque = button("", `wl-plaque wl-plaque--${yard.kind} wl-plaque--${yard.status}${this.selected === yard.baseid ? " wl-plaque--selected" : ""}`, () =>
      this.select(yard.baseid),
    );
    plaque.dataset["baseid"] = yard.baseid;
    plaque.append(
      el("span", "wl-plaque__icon", called ? CALL_ICON : STATUS_ICON[yard.status]),
      el("span", "wl-plaque__name", yardName(yard)),
      el("span", "wl-plaque__state", yard.status === "open" && yard.damage ? `${yard.damage}%` : STATUS_WORDS[yard.status]),
    );
    if (yard.status === "open" && yard.damage) {
      const bar = el("span", "wl-plaque__bar");
      bar.style.setProperty("--wl-damage", `${yard.damage}%`);
      plaque.append(bar);
    }
    return plaque;
  }

  /** The arms' progress, for the Astrolabe's overview. */
  private armList(state: WastelandState): HTMLElement {
    const list = el("div", "wl-arms");
    for (let arm = 0; arm < 6; arm++) {
      const progress = armProgress(state, arm);
      const row = button("", "wl-arms__row", () => this.show("arm", arm));
      row.append(
        el("strong", "", `Arm ${ARM_NAMES[arm]}`),
        el("span", "", `${progress.cleared}/7 cleared`),
        el("span", progress.open > 0 ? "wl-arms__open" : "wl-arms__none", progress.open > 0 ? `${progress.open} open` : "—"),
      );
      list.append(row);
    }
    return list;
  }

  /** Every yard grouped by status, for A's phone list and B's Targets. */
  private yardList(state: WastelandState, readyOnly = false): HTMLElement {
    const list = el("div", "wl-list");
    const groups: [string, WastelandYard[]][] = readyOnly
      ? [["Ready to attack", readyYards(state)]]
      : [
          ["Open now", readyYards(state)],
          ["Locked", state.yards.filter((yard) => yard.status === "locked")],
          ["Opens soon", state.yards.filter((yard) => yard.status === "waiting")],
          ["Cleared", state.yards.filter((yard) => yard.status === "cleared")],
        ];
    for (const [title, yards] of groups) {
      if (yards.length === 0) continue;
      list.append(el("h3", "wl-heading", `${title} (${yards.length})`));
      for (const yard of title === "Opens soon" ? yards.slice(0, 6) : yards) list.append(this.yardRow(state, yard, yard.status === "open"));
    }
    return list;
  }

  /** One yard as a row (lists) or a card (D's deck): name, state, damage, Attack. */
  private yardRow(state: WastelandState, yard: WastelandYard, attack: boolean): HTMLElement {
    const row = el("div", `wl-row wl-row--${yard.status}`);
    const pick = button("", "wl-row__pick", () => this.select(yard.baseid));
    pick.dataset["baseid"] = yard.baseid;
    pick.append(
      el("span", `wl-row__icon wl-row__icon--${yard.kind}`, STATUS_ICON[yard.status]),
      el("span", "wl-row__name", yardName(yard)),
      el("span", "wl-row__line", yard.status === "open" ? `${RING_KIND_WORDS[yard.ring]} · ${toughnessSkulls(yard.toughness)}` : yardLine(state, yard)),
    );
    row.append(pick);
    if (yard.status === "open" && yard.damage) {
      const bar = el("div", "wl-row__bar");
      const fill = el("div", "wl-row__fill");
      fill.style.width = `${yard.damage}%`;
      bar.append(fill);
      row.append(bar);
    }
    if (attack) row.append(this.attackButton(state, yard, "wl-row__go"));
    return row;
  }

  private attackButton(state: WastelandState, yard: WastelandYard, className: string): HTMLButtonElement {
    const own = state.owner === null;
    const go = button(own ? "Attack" : "Help attack", `btn btn--primary ${className}`, () => void this.attack(yard));
    go.disabled = this.busy || yard.status !== "open" || (!own && state.call?.baseid !== yard.baseid);
    go.dataset["attack"] = yard.baseid;
    return go;
  }

  /** The yard's card: name, status, facts, why not yet, Attack and Call for help. */
  private yardCard(state: WastelandState, yard: WastelandYard): HTMLElement {
    const own = state.owner === null;
    const card = el("section", `wl-card wl-card--${yard.status}`);
    card.setAttribute("aria-live", "polite");
    const head = el("div", "wl-card__head");
    head.append(
      el("h3", "wl-card__name", yardName(yard)),
      el("span", `wl-chip wl-chip--${yard.status}`, `${STATUS_ICON[yard.status]} ${STATUS_WORDS[yard.status]}`),
    );
    const close = button("×", "btn btn--ghost btn--icon wl-card__close", () => this.select(null));
    close.setAttribute("aria-label", "Close the yard card");
    head.append(close);

    const facts = el("dl", "wl-facts");
    const fact = (term: string, value: string) => facts.append(el("dt", "", term), el("dd", "", value));
    fact("Ring", RING_KIND_WORDS[yard.ring] ?? "");
    fact("Danger", toughnessSkulls(yard.toughness));
    fact("Loot", yard.kind === "throne" ? "Your own Krampus + 30M each" : "20M Twigs, Pebbles, Putty · 10M Goo");
    if (yard.status === "open") {
      const bar = el("div", "wl-meter wl-meter--damage");
      const fill = el("div", "wl-meter__fill");
      fill.style.width = `${yard.damage ?? 0}%`;
      bar.append(fill, el("span", "wl-meter__mark"));
      card.append(head, facts, bar, el("p", "wl-card__line", `${yard.damage ?? 0}% of 90% to clear. Damage stays between attacks.`));
    } else {
      card.append(head, facts, el("p", "wl-card__line", yardLine(state, yard)));
    }
    const actions = el("div", "wl-card__actions");
    if (yard.status === "open") actions.append(this.attackButton(state, yard, "wl-card__go"));
    if (own && yard.status === "open") {
      const called = state.call?.baseid === yard.baseid;
      actions.append(
        button(called ? "Stop calling" : `${CALL_ICON} Call for help`, "btn btn--secondary wl-card__help", () => void this.call(called ? null : yard.baseid)),
      );
    }
    if (own && yard.kind === "throne" && state.throne.cleared && !state.throne.claimed) {
      const claim = button("Claim Krampus", "btn btn--primary wl-card__claim", () => void this.actions.claimKrampus());
      claim.disabled = !state.throne.claimable;
      if (!state.throne.claimable) claim.title = "Krampus joins yards soon. Your claim is kept.";
      actions.append(claim);
    }
    if (actions.childElementCount > 0) card.append(actions);
    if (own && yard.status === "open") {
      card.append(el("p", "wl-card__note", state.call?.baseid === yard.baseid ? `Your friends can see this call. A friend who clears it earns ${state.helperShiny} Shiny.` : "Friends who help earn Shiny. You can also clear it alone."));
    }
    return card;
  }

  /** A phone's sheet: the card over the view it was picked from (A). */
  private sheet(state: WastelandState, yard: WastelandYard): HTMLElement {
    const sheet = el("div", "wl-sheet");
    sheet.append(this.yardCard(state, yard));
    return sheet;
  }

  private callsList(state: WastelandState): HTMLElement {
    const box = el("section", "wl-calls");
    box.append(el("h3", "wl-heading", `${CALL_ICON} Friends asking for help`));
    if (state.friendCalls.length === 0) {
      box.append(el("p", "wl-hint", "No friend has called for help. When one does, they show here."));
      return box;
    }
    for (const call of state.friendCalls) {
      const row = el("div", "wl-call");
      row.append(
        el("span", "wl-call__name", call.username),
        el("span", "wl-call__line", `Needs help on a yard · +${state.helperShiny} Shiny`),
        button("Help", "btn btn--primary wl-call__go", () => void this.actions.openFriend(call).then((fresh) => fresh && this.setState(fresh))),
      );
      box.append(row);
    }
    return box;
  }

  private async attack(yard: WastelandYard): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    this.render();
    try {
      await this.actions.attack(yard, this.state?.owner?.userid ?? null);
    } finally {
      this.busy = false;
      if (this.popup.element.isConnected) this.render();
    }
  }

  private async call(baseid: string | null): Promise<void> {
    const fresh = await this.actions.callForHelp(baseid);
    if (fresh) this.setState(fresh);
  }
}
