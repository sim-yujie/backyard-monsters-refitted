import type { WastelandState, WastelandYard } from "@/api/wasteland";
import {
  ARM_NAMES,
  SNOWFLAKE_LAYOUTS,
  STATUS_WORDS,
  branchStem,
  nearestYard,
  polar,
  yardName,
  yardPoint,
  type Point,
  type SnowflakeLayoutName,
} from "@/game/wasteland/wastelandMap";

/**
 * The Frozen Wasteland's snowflake (round 2, owner 9 Dec 2026: "spread out in a
 * bigger map ... i cant see the snowflake pattern"): the 43 yards on a real
 * snow crystal, drawn as SVG.
 *
 * The crystal (or its glowing lines) is drawn in map units and grows with the
 * zoom; each yard's mark is drawn in screen px and keeps its size, so zooming
 * in spreads the yards apart rather than blowing the marks up. A tap picks the
 * yard nearest the finger (within half the gap to its neighbour), so a small
 * mark still has a finger-sized target. Names are not printed on the map at
 * the default zoom (the round-1 labels overlapped): the card names the picked
 * yard, a mouse shows the name of the yard under it, and every name is printed
 * once the map is zoomed in far enough for them all to fit.
 */

const SVG = "http://www.w3.org/2000/svg";

const svg = <K extends keyof SVGElementTagNameMap>(tag: K, attributes: Record<string, string | number> = {}): SVGElementTagNameMap[K] => {
  const node = document.createElementNS(SVG, tag);
  for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, String(value));
  return node;
};

/** The status's sign in words and rows (the map draws its own). */
export const STATUS_ICON: Readonly<Record<WastelandYard["status"], string>> = {
  cleared: "✔",
  open: "⚔",
  locked: "🔒",
  waiting: "⏸",
};
export const CALL_ICON = "📣";

/** Half the map's width and height in map units at the fit: the tips stand at 1; the crystal's points reach 1.1, the Marches' arm numerals 1.2. */
const FIT_HALF: Readonly<Record<SnowflakeLayoutName, number>> = { seal: 1.12, expanse: 1.12, marches: 1.24 };
/** How far in a player may zoom, times the fit. */
const MAX_ZOOM = 3.2;
/** Pointer travel in CSS px above which a press is a drag, not a tap (as `YardInput`). */
const DRAG_SLOP = 6;
/** Closest two yards in any layout, in map units; a tap reaches half of it at least. */
const CLOSEST = 0.2;
/** A yard mark's radius in px at the default zoom on a desktop: leaves, junctions, the throne. */
const MARK = { leaf: 12, junction: 16, throne: 26 } as const;
/** Px between the closest two yards above which every name is printed. */
const NAMES_FROM_GAP = 92;

/**
 * The three round-2 drawings (Codex stand-in for neon, `docs/design/wasteland-map/codex-standin-advice-r2.md`):
 * - `seal` The Shattered Seal: one carved ice crystal on the dark ground;
 * - `expanse` Frostmaw Expanse: a snowfield crossed by six frost ridges;
 * - `marches` Six Broken Marches: six glacier territories in dark water round the throne's island.
 * Each has its own layout of the yards (`SNOWFLAKE_LAYOUTS`).
 */
export type SnowflakeStyle = SnowflakeLayoutName;

export interface SnowflakeOptions {
  readonly style: SnowflakeStyle;
  /** A yard was picked (null: the empty map). */
  readonly onPick: (baseid: string | null) => void;
}

interface Pinch {
  readonly distance: number;
  readonly span: number;
}

const kindOf = (yard: WastelandYard): keyof typeof MARK => yard.kind;

/** Points of a regular polygon (or a star with `inner`) round `0,0`. */
const polygon = (r: number, sides: number, turn = -Math.PI / 2, inner?: number): string =>
  Array.from({ length: inner ? sides * 2 : sides }, (_, i) => {
    const a = turn + ((Math.PI * 2) / (inner ? sides * 2 : sides)) * i;
    const d = inner && i % 2 === 1 ? r * inner : r;
    return `${(Math.cos(a) * d).toFixed(2)},${(Math.sin(a) * d).toFixed(2)}`;
  }).join(" ");

/** A tapering blade from `a` to `b`, `wa` wide at `a` and `wb` at `b`, with a point `tip` beyond `b`. */
const blade = (a: Point, b: Point, wa: number, wb: number, tip: number): string => {
  const length = Math.hypot(b.x - a.x, b.y - a.y) || 1;
  const ux = (b.x - a.x) / length;
  const uy = (b.y - a.y) / length;
  const nx = -uy;
  const ny = ux;
  const pts = [
    [a.x + nx * wa, a.y + ny * wa],
    [b.x + nx * wb, b.y + ny * wb],
    [b.x + ux * tip, b.y + uy * tip],
    [b.x - nx * wb, b.y - ny * wb],
    [a.x - nx * wa, a.y - ny * wa],
  ];
  return pts.map(([x, y]) => `${x!.toFixed(4)},${y!.toFixed(4)}`).join(" ");
};

/**
 * A blade with a ragged outline (the Expanse's glacier masses): `blade`'s
 * shape with each long side broken into a few uneven steps, the same every
 * draw for one `seed`.
 */
const jagged = (a: Point, b: Point, wa: number, wb: number, tip: number, seed: number): string => {
  const length = Math.hypot(b.x - a.x, b.y - a.y) || 1;
  const ux = (b.x - a.x) / length;
  const uy = (b.y - a.y) / length;
  const nx = -uy;
  const ny = ux;
  const steps = 6;
  const wobble = (i: number, side: number): number => 0.75 + 0.5 * Math.abs(Math.sin((seed + 1) * 12.9898 + i * 78.233 + side * 37.719));
  const left: string[] = [];
  const right: string[] = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const w = wa + (wb - wa) * t;
    const x = a.x + (b.x - a.x) * t;
    const y = a.y + (b.y - a.y) * t;
    left.push(`${(x + nx * w * wobble(i, 1)).toFixed(4)},${(y + ny * w * wobble(i, 1)).toFixed(4)}`);
    right.unshift(`${(x - nx * w * wobble(i, -1)).toFixed(4)},${(y - ny * w * wobble(i, -1)).toFixed(4)}`);
  }
  return [...left, `${(b.x + ux * tip).toFixed(4)},${(b.y + uy * tip).toFixed(4)}`, ...right].join(" ");
};

const xy = (point: Point): { x: number; y: number } => ({ x: point.x, y: point.y });
const xy2 = (a: Point, b: Point): { x1: number; y1: number; x2: number; y2: number } => ({ x1: a.x, y1: a.y, x2: b.x, y2: b.y });

/** A yard's status shape, `r` px round its middle. */
const markShape = (yard: WastelandYard, r: number): SVGElement => {
  if (yard.kind === "throne") return svg("polygon", { points: polygon(r, 6, -Math.PI / 2, 0.64), class: "wl-mark__shape" });
  switch (yard.status) {
    case "open":
      // An upward triangle, its middle on the yard's spot.
      return svg("polygon", { points: polygon(r * 1.3, 3, -Math.PI / 2), class: "wl-mark__shape", transform: `translate(0 ${(r * 0.18).toFixed(1)})` });
    case "locked":
      return svg("rect", { x: -r * 0.86, y: -r * 0.86, width: r * 1.72, height: r * 1.72, rx: 2, class: "wl-mark__shape" });
    case "waiting":
      return svg("polygon", { points: polygon(r * 1.12, 4, -Math.PI / 2), class: "wl-mark__shape" });
    default:
      return svg("circle", { r, class: "wl-mark__shape" });
  }
};

/** A yard's status sign, drawn (no emoji, so it reads the same in every browser). */
const markSign = (yard: WastelandYard, r: number): SVGElement => {
  const g = svg("g", { class: "wl-mark__sign" });
  if (yard.kind === "throne") {
    // A crown.
    const s = r * 0.5;
    g.append(svg("polygon", { points: `${-s},${s * 0.55} ${-s},${-s * 0.35} ${-s * 0.5},${s * 0.05} 0,${-s * 0.6} ${s * 0.5},${s * 0.05} ${s},${-s * 0.35} ${s},${s * 0.55}`, class: "wl-sign wl-sign--fill" }));
    return g;
  }
  const s = r * 0.45;
  switch (yard.status) {
    case "cleared":
      g.append(svg("polyline", { points: `${-s},0 ${-s * 0.25},${s * 0.75} ${s},${-s * 0.7}`, class: "wl-sign" }));
      break;
    case "open":
      // Crossed blades.
      g.append(svg("path", { d: `M ${-s} ${-s * 0.6} L ${s} ${s * 1.1} M ${s} ${-s * 0.6} L ${-s} ${s * 1.1}`, class: "wl-sign", transform: `translate(0 ${(r * 0.12).toFixed(1)})` }));
      break;
    case "locked":
      // A padlock.
      g.append(
        svg("rect", { x: -s * 0.75, y: -s * 0.1, width: s * 1.5, height: s * 1.1, rx: 1, class: "wl-sign wl-sign--fill" }),
        svg("path", { d: `M ${-s * 0.45} ${-s * 0.1} V ${-s * 0.5} A ${s * 0.45} ${s * 0.45} 0 0 1 ${s * 0.45} ${-s * 0.5} V ${-s * 0.1}`, class: "wl-sign" }),
      );
      break;
    default:
      // A pause.
      g.append(svg("path", { d: `M ${-s * 0.35} ${-s * 0.55} V ${s * 0.55} M ${s * 0.35} ${-s * 0.55} V ${s * 0.55}`, class: "wl-sign" }));
  }
  return g;
};

export class SnowflakeMap {
  readonly element: HTMLElement;
  private readonly map: SVGSVGElement;
  private readonly crystal: SVGGElement;
  private readonly marks: SVGGElement;
  private readonly tip: HTMLElement;
  private state: WastelandState | null = null;
  private selected: string | null = null;
  private highlighted: string | null = null;
  /** The view: its centre and the map units across the screen's shorter side. */
  private view = { x: 0, y: 0, span: 2.4 };
  private readonly pointers = new Map<number, { x: number; y: number }>();
  private press: { x: number; y: number; view: { x: number; y: number } } | null = null;
  private pinch: Pinch | null = null;
  private dragged = false;
  private readonly resize: ResizeObserver | null;

  private get layoutName(): SnowflakeLayoutName {
    return this.options.style;
  }

  private get half(): number {
    return FIT_HALF[this.options.style];
  }

  constructor(private readonly options: SnowflakeOptions) {
    this.view = { x: 0, y: 0, span: this.half * 2 };
    this.element = document.createElement("div");
    this.element.className = `wl-flake wl-flake--${options.style}`;
    this.map = svg("svg", { class: "wl-map", role: "group", "aria-label": "The snowflake of 43 Frostmaw yards" });
    const defs = svg("defs");
    defs.innerHTML = `
      <linearGradient id="wl-ice-fill" x1="0" y1="-1" x2="0" y2="1" gradientUnits="userSpaceOnUse">
        <stop offset="0" stop-color="#f2fbff"/><stop offset="0.5" stop-color="#bfe6fa"/><stop offset="1" stop-color="#8ccbec"/>
      </linearGradient>
      <radialGradient id="wl-ice-plate" cx="0" cy="0" r="0.2" gradientUnits="userSpaceOnUse">
        <stop offset="0" stop-color="#ffffff"/><stop offset="1" stop-color="#9fd8f5"/>
      </radialGradient>
      <filter id="wl-glow" x="-50%" y="-50%" width="200%" height="200%">
        <feGaussianBlur stdDeviation="0.012" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge>
      </filter>`;
    this.crystal = svg("g", { class: "wl-crystal" });
    this.marks = svg("g", { class: "wl-marks" });
    this.map.append(defs, this.crystal, this.marks);
    this.tip = document.createElement("div");
    this.tip.className = "wl-tip";
    this.tip.hidden = true;
    this.tip.setAttribute("aria-hidden", "true");
    const zoom = document.createElement("div");
    zoom.className = "wl-zoom";
    const zoomButton = (label: string, aria: string, act: () => void): HTMLButtonElement => {
      const node = document.createElement("button");
      node.type = "button";
      node.className = "wl-zoom__btn";
      node.textContent = label;
      node.setAttribute("aria-label", aria);
      node.addEventListener("click", act);
      return node;
    };
    zoom.append(
      zoomButton("+", "Zoom in", () => this.zoomBy(1.5)),
      zoomButton("−", "Zoom out", () => this.zoomBy(1 / 1.5)),
      zoomButton("⤢", "Show the whole snowflake", () => this.fit()),
    );
    this.element.append(this.map, this.tip, zoom);

    this.map.addEventListener("click", (event) => this.onClick(event));
    this.map.addEventListener("pointermove", (event) => this.onHover(event));
    this.map.addEventListener("pointerleave", () => this.showTip(null));
    this.map.addEventListener("pointerdown", (event) => this.onDown(event));
    this.map.addEventListener("pointermove", (event) => this.onMove(event));
    this.map.addEventListener("pointerup", (event) => this.onUp(event));
    this.map.addEventListener("pointercancel", (event) => this.onUp(event));
    this.map.addEventListener("wheel", (event) => this.onWheel(event), { passive: false });
    this.map.addEventListener("keydown", (event) => {
      const target = (event.target as Element | null)?.closest?.("[data-baseid]");
      if (!target || (event.key !== "Enter" && event.key !== " ")) return;
      event.preventDefault();
      const baseid = target.getAttribute("data-baseid");
      this.options.onPick(baseid === this.selected ? null : baseid);
    });
    this.resize = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(() => this.layout());
    this.resize?.observe(this.element);
  }

  /** Draws the map for `state`, `selected` picked. */
  render(state: WastelandState, selected: string | null): void {
    this.state = state;
    this.selected = selected;
    this.drawCrystal(state);
    this.drawMarks(state);
    this.layout();
  }

  /** Lights one yard (a list row hovered), or none. */
  highlight(baseid: string | null): void {
    this.highlighted = baseid;
    for (const mark of this.marks.querySelectorAll<SVGGElement>("[data-baseid]")) {
      mark.classList.toggle("wl-mark--lit", mark.dataset["baseid"] === baseid);
    }
  }

  /** The whole snowflake on screen. */
  fit(): void {
    this.view = { x: 0, y: 0, span: this.half * 2 };
    this.layout();
  }

  /** Zooms by `factor` round the middle of the screen. */
  zoomBy(factor: number): void {
    this.view = { ...this.view, span: this.clampSpan(this.view.span / factor) };
    this.clampCentre();
    this.layout();
  }

  /** Brings a yard into the middle of what is left of the screen (`offset`: px the card takes from the left or right, or from the bottom). */
  focus(baseid: string, offset: { x?: number; y?: number } = {}): void {
    const yard = this.state?.yards.find((one) => one.baseid === baseid);
    if (!yard) return;
    const at = yardPoint(yard, this.layoutName);
    const px = this.unitPx();
    this.view = { ...this.view, x: at.x + (offset.x ?? 0) / px / 2, y: at.y + (offset.y ?? 0) / px / 2 };
    this.clampCentre();
    this.layout();
  }

  /** Px per map unit now, and at the fit. */
  unitPx(): number {
    const box = this.size();
    return Math.min(box.width, box.height) / this.view.span;
  }

  /** Where a yard is drawn now, in px from the map's top left (for the floating card). */
  screenPoint(baseid: string): Point | null {
    const yard = this.state?.yards.find((one) => one.baseid === baseid);
    if (!yard) return null;
    return this.toScreen(yardPoint(yard, this.layoutName));
  }

  destroy(): void {
    this.resize?.disconnect();
    this.element.remove();
  }

  /* ── Drawing ─────────────────────────────────────────────────────── */

  private drawCrystal(state: WastelandState): void {
    const g = this.crystal;
    g.replaceChildren();
    const layout = this.layoutName;
    const shape = SNOWFLAKE_LAYOUTS[layout];
    const lit = new Set(state.yards.filter((yard) => yard.status === "cleared").map((yard) => yard.baseid));
    const style = this.options.style;
    const tipEnd = (arm: number, extra: number): Point => polar(arm, shape.tip + extra);
    for (let arm = 0; arm < 6; arm++) {
      const armYards = state.yards.filter((yard) => yard.arm === arm);
      const sides = armYards
        .map((yard) => ({ yard, stem: branchStem(yard, layout), at: yardPoint(yard, layout) }))
        .filter((one): one is { yard: WastelandYard; stem: Point; at: Point } => one.stem !== null);
      const reach = (from: Point, to: Point, extra: number): Point => {
        const length = Math.hypot(to.x - from.x, to.y - from.y) || 1;
        return { x: to.x + ((to.x - from.x) / length) * extra, y: to.y + ((to.y - from.y) / length) * extra };
      };
      if (style === "marches") {
        // A territory: the arm's land, its spine from near the throne to past the tip, a finger to each side yard.
        const start = polar(arm, shape.innerJunction - 0.06);
        const lines = [
          `M ${start.x} ${start.y} L ${tipEnd(arm, 0.07).x} ${tipEnd(arm, 0.07).y}`,
          ...sides.map(({ stem, at }) => {
            const end = reach(stem, at, 0.055);
            return `M ${stem.x} ${stem.y} L ${end.x} ${end.y}`;
          }),
        ].join(" ");
        g.append(
          svg("path", { d: lines, class: "wl-land wl-land--coast" }),
          svg("path", { d: lines, class: "wl-land" }),
          svg("path", { d: `M ${start.x} ${start.y} L ${polar(arm, shape.tip).x} ${polar(arm, shape.tip).y}`, class: "wl-land__track" }),
        );
        // The broken ice causeway to the throne's island.
        const from = polar(arm, shape.innerJunction - 0.06);
        const to = polar(arm, 0.15);
        g.append(svg("line", { x1: from.x, y1: from.y, x2: to.x, y2: to.y, class: "wl-causeway" }));
        const numeral = svg("text", { ...xy(tipEnd(arm, 0.14)), class: "wl-numeral", "text-anchor": "middle", "dominant-baseline": "central", "font-size": 0.11 });
        numeral.textContent = ARM_NAMES[arm]!;
        g.append(numeral);
        continue;
      }
      if (style === "expanse") {
        // Broad, irregular glacier masses on the snowfield: a wide ice ridge to the tip and a tongue to each side yard.
        const root = polar(arm, 0.1);
        const end = tipEnd(arm, 0);
        g.append(svg("polygon", { points: jagged(root, end, 0.085, 0.04, 0.08, arm), class: "wl-glacier wl-glacier--edge" }));
        for (const { stem, at } of sides) g.append(svg("polygon", { points: jagged(stem, at, 0.055, 0.03, 0.055, arm + 7), class: "wl-glacier wl-glacier--edge" }));
        g.append(svg("polygon", { points: jagged(root, end, 0.06, 0.026, 0.06, arm + 3), class: "wl-glacier" }));
        for (const { yard, stem, at } of sides) {
          g.append(svg("polygon", { points: jagged(stem, at, 0.038, 0.018, 0.04, arm + 11), class: `wl-glacier${lit.has(yard.baseid) ? " wl-glacier--lit" : ""}` }));
        }
        continue;
      }
      // seal: one carved ice crystal, wide blades with pointed ends, the dark ground between them.
      const root = polar(arm, 0.12);
      const end = tipEnd(arm, 0);
      g.append(svg("polygon", { points: blade(root, end, 0.075, 0.03, 0.1), class: "wl-blade wl-blade--spine" }));
      for (const { yard, stem, at } of sides) {
        g.append(svg("polygon", { points: blade(stem, at, 0.05, 0.022, 0.065), class: `wl-blade${lit.has(yard.baseid) ? " wl-blade--lit" : ""}` }));
      }
      g.append(svg("line", { ...xy2(root, end), class: "wl-facet" }));
    }
    if (style === "marches") {
      g.append(svg("circle", { cx: 0, cy: 0, r: 0.15, class: "wl-land wl-land--coast wl-land--island" }), svg("circle", { cx: 0, cy: 0, r: 0.15, class: "wl-land wl-land--island" }));
    } else if (style === "expanse") {
      g.append(svg("polygon", { points: polygon(0.17, 6), class: "wl-glacier wl-glacier--edge" }), svg("polygon", { points: polygon(0.13, 6), class: "wl-glacier" }));
    } else {
      g.append(svg("polygon", { points: polygon(0.2, 6), class: "wl-plate" }), svg("polygon", { points: polygon(0.12, 6, 0), class: "wl-plate wl-plate--inner" }));
    }
  }

  private drawMarks(state: WastelandState): void {
    this.marks.replaceChildren();
    // A locked or waiting yard picked: the yards it still waits for are ringed.
    const picked = this.selected ? state.yards.find((yard) => yard.baseid === this.selected) : undefined;
    const blockers = new Set(
      picked && (picked.status === "locked" || picked.status === "waiting")
        ? picked.fedBy.filter((id) => state.yards.find((yard) => yard.baseid === id)?.status !== "cleared")
        : [],
    );
    // The picked yard last, so its ring is on top.
    const order = [...state.yards].sort((a, b) => (a.baseid === this.selected ? 1 : 0) - (b.baseid === this.selected ? 1 : 0));
    for (const yard of order) this.marks.append(this.mark(state, yard, blockers.has(yard.baseid)));
  }

  /**
   * A yard's mark, in px: its STATUS by shape, colour and sign (Codex stand-in
   * r2: cleared a teal circle with a tick, open an amber triangle with
   * crossed blades, locked a slate square with a padlock, waiting a hollow
   * diamond with a pause), its KIND by size and rim (leaves small with the
   * owner's red rim, junctions bigger with his green, the throne a crown).
   */
  private mark(state: WastelandState, yard: WastelandYard, blocker: boolean): SVGGElement {
    const called = state.call?.baseid === yard.baseid;
    const picked = this.selected === yard.baseid;
    const group = svg("g", {
      class: [
        "wl-mark",
        `wl-mark--${yard.kind}`,
        `wl-mark--${yard.status}`,
        picked ? "wl-mark--selected" : "",
        called ? "wl-mark--called" : "",
        blocker ? "wl-mark--blocker" : "",
        this.highlighted === yard.baseid ? "wl-mark--lit" : "",
      ]
        .filter(Boolean)
        .join(" "),
      tabindex: 0,
      role: "button",
      "data-baseid": yard.baseid,
    });
    group.setAttribute("aria-label", `${yardName(yard)}, ${STATUS_WORDS[yard.status]}${yard.damage ? `, ${yard.damage}% damaged` : ""}`);
    group.setAttribute("aria-pressed", String(picked));
    const body = svg("g", { class: "wl-mark__body" });
    const r = MARK[kindOf(yard)];
    if (picked) body.append(svg("circle", { r: r + 10, class: "wl-mark__pick-shade" }), svg("circle", { r: r + 9, class: "wl-mark__pick" }));
    if (blocker) body.append(svg("circle", { r: r + 8, class: "wl-mark__blocker" }));
    if (yard.status === "open") body.append(svg("circle", { r: r + 5, class: "wl-mark__pulse" }));
    body.append(markShape(yard, r));
    if (yard.damage && yard.status === "open") {
      const ring = r + 5;
      const length = 2 * Math.PI * ring;
      body.append(
        svg("circle", {
          r: ring,
          class: "wl-mark__damage",
          "stroke-dasharray": `${((length * yard.damage) / 100).toFixed(2)} ${length.toFixed(2)}`,
          transform: "rotate(-90)",
        }),
      );
    }
    body.append(markSign(yard, r));
    if (called) {
      body.append(svg("circle", { cx: r * 0.75, cy: -r * 0.75, r: 7, class: "wl-mark__call-dot" }));
      const call = svg("text", { x: r * 0.75, y: -r * 0.75, class: "wl-mark__call", "text-anchor": "middle", "dominant-baseline": "central", "font-size": 9 });
      call.textContent = CALL_ICON;
      body.append(call);
    }
    // Printed only once the map is zoomed in far enough for every name to fit.
    const name = svg("text", { y: r + 15, class: "wl-mark__name", "text-anchor": "middle" });
    name.textContent = yard.damage && yard.status === "open" ? `${yardName(yard)} · ${yard.damage}%` : yardName(yard);
    body.append(name);
    if (picked) {
      // The picked yard's name on a plate over its ring, so the card's name has a place on the map (critique r1).
      const words = yardName(yard);
      const width = 16 + words.length * 7.6;
      const plate = svg("g", { class: "wl-mark__tag", transform: `translate(0 ${-(r + 24)})` });
      const label = svg("text", { "text-anchor": "middle", "dominant-baseline": "central" });
      label.textContent = words;
      plate.append(svg("rect", { x: -width / 2, y: -11, width, height: 22, rx: 11 }), label);
      body.append(plate);
    }
    group.append(body);
    return group;
  }

  /* ── The view ────────────────────────────────────────────────────── */

  private size(): { width: number; height: number } {
    const width = this.element.clientWidth || 600;
    const height = this.element.clientHeight || width;
    return { width, height };
  }

  /** Sets the view box from the view, then each yard's mark at its spot in px. */
  private layout(): void {
    const { width, height } = this.size();
    const short = Math.min(width, height);
    const spanX = (this.view.span * width) / short;
    const spanY = (this.view.span * height) / short;
    this.map.setAttribute("viewBox", `${(this.view.x - spanX / 2).toFixed(4)} ${(this.view.y - spanY / 2).toFixed(4)} ${spanX.toFixed(4)} ${spanY.toFixed(4)}`);
    const px = short / this.view.span;
    const fitPx = short / (this.half * 2);
    // The marks keep a size made for the screen: smaller on a phone, and smaller still on a phone on its side,
    // where the whole snowflake has under 300 px (the tap still reaches half way to the next yard; zoom enlarges).
    const scale = Math.min(1.15, Math.max(0.6, fitPx / 270));
    const unit = scale / px;
    const names = CLOSEST * px >= NAMES_FROM_GAP;
    this.element.classList.toggle("wl-flake--names", names);
    for (const mark of this.marks.querySelectorAll<SVGGElement>("[data-baseid]")) {
      const yard = this.state?.yards.find((one) => one.baseid === mark.dataset["baseid"]);
      if (!yard) continue;
      const at = yardPoint(yard, this.layoutName);
      mark.setAttribute("transform", `translate(${at.x} ${at.y}) scale(${unit.toFixed(5)})`);
    }
    this.element.style.setProperty("--wl-unit-px", px.toFixed(2));
  }

  private clampSpan(span: number): number {
    return Math.min(this.half * 2, Math.max((this.half * 2) / MAX_ZOOM, span));
  }

  /** Keeps the snowflake's middle reachable: the centre never leaves the crystal. */
  private clampCentre(): void {
    const room = Math.max(0, this.half - this.view.span / 2);
    this.view = { ...this.view, x: Math.max(-room, Math.min(room, this.view.x)), y: Math.max(-room, Math.min(room, this.view.y)) };
  }

  private toMap(clientX: number, clientY: number): Point {
    const box = this.map.getBoundingClientRect();
    const { width, height } = this.size();
    const px = Math.min(width, height) / this.view.span;
    return { x: this.view.x + (clientX - box.left - width / 2) / px, y: this.view.y + (clientY - box.top - height / 2) / px };
  }

  private toScreen(point: Point): Point {
    const { width, height } = this.size();
    const px = Math.min(width, height) / this.view.span;
    return { x: width / 2 + (point.x - this.view.x) * px, y: height / 2 + (point.y - this.view.y) * px };
  }

  /* ── Input ───────────────────────────────────────────────────────── */

  private onClick(event: MouseEvent): void {
    if (this.dragged) {
      this.dragged = false;
      return;
    }
    const state = this.state;
    if (!state) return;
    // A click on a mark itself (a keyboard's, a test's), else the yard nearest the pointer.
    const direct = (event.target as Element | null)?.closest?.("[data-baseid]")?.getAttribute("data-baseid") ?? null;
    let baseid = direct;
    if (!baseid && (event.clientX !== 0 || event.clientY !== 0)) {
      const px = this.unitPx();
      const reach = Math.min(0.2, Math.max(CLOSEST / 2, 26 / px));
      baseid = nearestYard(state.yards, this.toMap(event.clientX, event.clientY), reach, this.layoutName)?.baseid ?? null;
    }
    this.options.onPick(baseid !== null && baseid === this.selected ? null : baseid);
  }

  private onHover(event: PointerEvent): void {
    if (event.pointerType !== "mouse" || this.pointers.size > 0 || !this.state) return;
    const px = this.unitPx();
    const yard = nearestYard(this.state.yards, this.toMap(event.clientX, event.clientY), Math.min(0.2, Math.max(CLOSEST / 2, 26 / px)), this.layoutName);
    this.showTip(yard);
    this.map.style.cursor = yard ? "pointer" : "grab";
  }

  private showTip(yard: WastelandYard | null): void {
    if (!yard || yard.baseid === this.selected || this.element.classList.contains("wl-flake--names")) {
      this.tip.hidden = true;
      return;
    }
    const at = this.toScreen(yardPoint(yard, this.layoutName));
    this.tip.textContent = `${yardName(yard)} · ${yard.status === "open" && yard.damage ? `${yard.damage}% damaged` : STATUS_WORDS[yard.status]}`;
    this.tip.style.transform = `translate(${Math.round(at.x)}px, ${Math.round(at.y - 30)}px) translate(-50%, -100%)`;
    this.tip.hidden = false;
  }

  private onDown(event: PointerEvent): void {
    this.pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    this.map.setPointerCapture?.(event.pointerId);
    if (this.pointers.size === 1) {
      this.press = { x: event.clientX, y: event.clientY, view: { x: this.view.x, y: this.view.y } };
      this.dragged = false;
    } else if (this.pointers.size === 2) {
      const [a, b] = [...this.pointers.values()];
      this.pinch = { distance: Math.hypot(a!.x - b!.x, a!.y - b!.y) || 1, span: this.view.span };
      this.dragged = true;
    }
  }

  private onMove(event: PointerEvent): void {
    if (!this.pointers.has(event.pointerId)) return;
    this.pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (this.pinch && this.pointers.size >= 2) {
      const [a, b] = [...this.pointers.values()];
      const distance = Math.hypot(a!.x - b!.x, a!.y - b!.y) || 1;
      this.view = { ...this.view, span: this.clampSpan((this.pinch.span * this.pinch.distance) / distance) };
      this.clampCentre();
      this.layout();
      return;
    }
    const press = this.press;
    if (!press) return;
    const dx = event.clientX - press.x;
    const dy = event.clientY - press.y;
    if (!this.dragged && Math.hypot(dx, dy) <= DRAG_SLOP) return;
    this.dragged = true;
    this.showTip(null);
    const px = this.unitPx();
    this.view = { ...this.view, x: press.view.x - dx / px, y: press.view.y - dy / px };
    this.clampCentre();
    this.layout();
  }

  private onUp(event: PointerEvent): void {
    this.pointers.delete(event.pointerId);
    if (this.pointers.size < 2) this.pinch = null;
    if (this.pointers.size === 0) this.press = null;
  }

  private onWheel(event: WheelEvent): void {
    event.preventDefault();
    const before = this.toMap(event.clientX, event.clientY);
    const factor = Math.exp(-event.deltaY * 0.0015);
    this.view = { ...this.view, span: this.clampSpan(this.view.span / factor) };
    // Zoom round the pointer: the point under it stays under it.
    const after = this.toMap(event.clientX, event.clientY);
    this.view = { ...this.view, x: this.view.x + before.x - after.x, y: this.view.y + before.y - after.y };
    this.clampCentre();
    this.layout();
  }
}
