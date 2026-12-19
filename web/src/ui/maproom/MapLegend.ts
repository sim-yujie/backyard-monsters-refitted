import {
  ALLIANCES_LIVE,
  BORDER_RIM_COLOUR,
  type BorderStyle,
  cssHex,
  legendRows,
  PINNED_CENTRE_COLOUR,
  type PlayerRelation,
  RELATION_LOOK,
} from "@/game/maproom/relationLook";
import { shieldUrl } from "@/game/alliance/allianceRules";
import { classicLook } from "@/game/classicLook";
import { clusterArtUrl, type ClusterArt } from "@/game/maproom/cluster/clusterArt";
import { gameIcon, type GameIconName } from "@/ui/gameIcon";
import { button, el } from "@/ui/maproom1/icons";

/**
 * The map's key (owner, 8 Nov 2026): a "Key" button in the Map Room 2 tool row that opens a
 * small card explaining the border colours - yours, friend, pinned friend, alliance (once
 * alliances exist), hostile and neutral. Each row is a hex in that border's colour and line, the
 * painted icon the rest of the game uses for that kind of player, and one or two words.
 *
 * The button's picture is three little bordered hexes in the key's own colours: no painted "key"
 * icon exists yet, and the swatches say "colours" better than a key would.
 *
 * Escape, a press outside, or the button again closes the card.
 */

const SVG_NS = "http://www.w3.org/2000/svg";

/** The swatch's ground: the painted map's grass. */
const SWATCH_GROUND = "#4d7b0d";

/** The painted icon beside each row; neutral has none. */
const ROW_ICON: Partial<Record<PlayerRelation, GameIconName>> = {
  you: "townhall",
  friend: "friends",
  pinned: "pin",
  alliance: "alliance",
  hostile: "swords",
};

/** A few words under the row, only where the word alone is not enough. */
export const LEGEND_HINT: Partial<Record<PlayerRelation, string>> = {
  you: "Yard and outposts",
  hostile: "Attacked either way, no truce",
};

export const MAP_LEGEND_TEXT = {
  button: "Key",
  title: "Map key",
  tooltip: "What the border colours mean",
  zoomedOut: "Zoomed out",
} as const;

/**
 * Map pin clustering's plaques and crests (beta 9), under the borders: each picture with a word or
 * two, so a number on a shield is not read as a level (neon, 25 Nov 2026). Tapping one zooms in.
 */
export const LEGEND_TOKENS: readonly { art: ClusterArt; count?: number; label: string }[] = [
  { art: "crest-home", label: "Your yard" },
  { art: "crest-you", label: "Your outpost" },
  { art: "crest-hostile", label: "Hostile" },
  { art: "plaque-alliance", count: 12, label: "12 alliance outposts" },
  { art: "plaque-other", count: 9, label: "9 neutral outposts" },
];

/** Under the tokens: what a tap does. */
export const LEGEND_TAP_HINT = "Tap a plaque to zoom in";

/**
 * The colour a border line shows on the map: the painted shader runs the middle of the line 40 per
 * cent towards white, as a glowing tube does, so a swatch drawn in the plain colour looked darker
 * than the border it explains (the dark-blue alliance most).
 */
export const swatchLineColour = (colour: number): string => {
  const lift = (shift: number): number => {
    const channel = (colour >> shift) & 0xff;
    return Math.round(channel + (255 - channel) * 0.4);
  };
  return cssHex((lift(16) << 16) | (lift(8) << 8) | lift(0));
};

/** A pointy-top hex's corners inside a `w` by `h` box, inset by `inset`. */
const hexPoints = (w: number, h: number, inset: number): string => {
  const cx = w / 2;
  const cy = h / 2;
  const rx = w / 2 - inset;
  const ry = h / 2 - inset;
  return [
    [cx, cy - ry],
    [cx + rx, cy - ry / 2],
    [cx + rx, cy + ry / 2],
    [cx, cy + ry],
    [cx - rx, cy + ry / 2],
    [cx - rx, cy - ry / 2],
  ]
    .map(([x, y]) => `${x!.toFixed(1)},${y!.toFixed(1)}`)
    .join(" ");
};

const polygon = (points: string, attrs: Record<string, string>): SVGPolygonElement => {
  const shape = document.createElementNS(SVG_NS, "polygon");
  shape.setAttribute("points", points);
  for (const [name, value] of Object.entries(attrs)) shape.setAttribute(name, value);
  return shape;
};

/** Stroke width of each line style in the swatch, matching the map's weights. */
const STROKE: Record<BorderStyle, number> = {
  thick: 3.6,
  solid: 2.6,
  thin: 2.2,
  double: 1.6,
  triple: 1.3,
  dashed: 2.6,
};

/**
 * One hex in a relation's border: the grass, the dark rim under the line, then the line itself
 * (one solid line, two thin lines for friends, or dashes for hostile).
 */
export const relationSwatch = (relation: PlayerRelation, size = 28): SVGSVGElement => {
  const look = RELATION_LOOK[relation];
  const w = size;
  const h = Math.round(size * 1.12);
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("viewBox", `0 0 ${w} ${h}`);
  svg.setAttribute("width", String(w));
  svg.setAttribute("height", String(h));
  svg.setAttribute("aria-hidden", "true");
  svg.classList.add("mr2-key__swatch");
  svg.dataset["style"] = look.style;

  const colour = swatchLineColour(look.colour);
  const rim = cssHex(BORDER_RIM_COLOUR);
  const width = STROKE[look.style];
  const outer = hexPoints(w, h, 2.5);
  svg.append(
    polygon(outer, {
      fill: SWATCH_GROUND,
      stroke: rim,
      "stroke-width": String(width + 2.4),
      "stroke-linejoin": "round",
    }),
  );

  if (look.style === "double" || look.style === "triple") {
    const gap = look.style === "triple" ? 4.6 : width + 2.2;
    svg.append(
      polygon(hexPoints(w, h, 2.5 + gap), {
        fill: "none",
        stroke: rim,
        "stroke-width": String(width + 1.6),
      }),
    );
    svg.append(
      polygon(outer, {
        fill: "none",
        stroke: colour,
        "stroke-width": String(width),
        "stroke-linejoin": "round",
      }),
    );
    svg.append(
      polygon(hexPoints(w, h, 2.5 + gap), {
        fill: "none",
        stroke: colour,
        "stroke-width": String(width),
        "stroke-linejoin": "round",
      }),
    );
    if (look.style === "triple") {
      svg.append(
        polygon(hexPoints(w, h, 2.5 + gap / 2), {
          fill: "none",
          stroke: swatchLineColour(PINNED_CENTRE_COLOUR),
          "stroke-width": String(width + 0.3),
          "stroke-linejoin": "round",
        }),
      );
    }
  } else {
    const attrs: Record<string, string> = {
      fill: "none",
      stroke: colour,
      "stroke-width": String(width),
      "stroke-linejoin": "round",
    };
    if (look.style === "dashed") attrs["stroke-dasharray"] = "5 3.2";
    svg.append(polygon(outer, attrs));
  }
  return svg;
};

/** The plaques and crests shown when zoomed out, in the look in use, with the player's own shield. */
const tokenList = (shield: string | null): HTMLElement => {
  const classic = classicLook();
  const list = el("ul", "mr2-key__tokens");
  for (const token of LEGEND_TOKENS) {
    const row = el("li", "mr2-key__token");
    row.dataset["art"] = token.art;
    const pic = el("span", token.count === undefined ? "mr2-key__crest" : "mr2-key__plaque");
    if (token.count === undefined) {
      const img = document.createElement("img");
      img.src = clusterArtUrl(classic, token.art);
      img.alt = "";
      pic.append(img);
    } else {
      pic.style.setProperty("--mc-plaque", `url("${clusterArtUrl(classic, token.art)}")`);
      const img = document.createElement("img");
      // Every alliance has a shield (owner 25 Nov): the player's own, or the first one as a sample.
      img.src = token.art === "plaque-alliance" ? (shield ?? shieldUrl(1, "medium")) : clusterArtUrl(classic, "icon-other");
      img.alt = "";
      pic.append(img, el("span", "mr2-key__plaque-n", String(token.count)));
    }
    row.append(pic, el("span", "mr2-key__token-label", token.label));
    list.append(row);
  }
  return list;
};

/** The button's picture: three small hexes in the key's colours. */
const buttonPicture = (): HTMLElement => {
  const wrap = el("span", "mr2-key__icon");
  wrap.setAttribute("aria-hidden", "true");
  for (const relation of ["you", "friend", "hostile"] as const)
    wrap.append(relationSwatch(relation, 14));
  return wrap;
};

export class MapLegend {
  /** The tool row's "Key" button. */
  readonly toggle: HTMLButtonElement;
  /** The card it opens; goes just after {@link toggle}. */
  readonly element: HTMLElement;
  /** The zoomed-out plaques and crests, drawn again on each open in the look in use. */
  private tokens: HTMLElement;
  /** The player's own alliance shield picture, or null (not in one, or not known yet). */
  private allianceShield: () => string | null = () => null;

  /** Where the key finds the player's own alliance shield, for its plaque sample. */
  setAllianceShield(shield: () => string | null): void {
    this.allianceShield = shield;
  }

  constructor(options: { alliances?: boolean } = {}) {
    this.element = el("section", "mr2-float mr2-key kit win-maproom");
    this.element.id = "mr2-key";
    this.element.hidden = true;
    this.element.setAttribute("aria-label", MAP_LEGEND_TEXT.title);
    this.element.append(el("h2", "mr2-key__title", MAP_LEGEND_TEXT.title));

    const list = el("ul", "mr2-key__list");
    for (const relation of legendRows(options.alliances ?? ALLIANCES_LIVE)) {
      const row = el("li", "mr2-key__row");
      row.dataset["relation"] = relation;
      const iconName = ROW_ICON[relation];
      const iconSlot = el("span", "mr2-key__picture");
      if (iconName) iconSlot.append(gameIcon(iconName, { size: 24, decorative: true }));
      const words = el("span", "mr2-key__words");
      words.append(el("span", "mr2-key__label", RELATION_LOOK[relation].label));
      const hint = LEGEND_HINT[relation];
      if (hint) words.append(el("span", "mr2-key__hint", hint));
      row.append(relationSwatch(relation), iconSlot, words);
      list.append(row);
    }
    this.element.append(list);
    this.tokens = tokenList(null);
    this.element.append(
      el("h3", "mr2-key__subtitle", MAP_LEGEND_TEXT.zoomedOut),
      this.tokens,
      el("p", "mr2-key__hint mr2-key__tap", LEGEND_TAP_HINT),
    );

    this.toggle = button("mr2-tool mr2-key__toggle kit win-maproom");
    this.toggle.append(buttonPicture(), el("span", "mr2-tool__label", MAP_LEGEND_TEXT.button));
    this.toggle.title = MAP_LEGEND_TEXT.tooltip;
    this.toggle.setAttribute("aria-controls", this.element.id);
    this.toggle.setAttribute("aria-expanded", "false");
    this.toggle.addEventListener("click", () => this.setOpen(!this.open));
    document.addEventListener("pointerdown", this.dismiss, true);
    document.addEventListener("keydown", this.dismiss, true);
  }

  get open(): boolean {
    return !this.element.hidden;
  }

  setOpen(open: boolean): void {
    if (open && this.element.hidden) {
      // The look may have changed since the card was made (neon r1: Classic showed Modern plaques).
      const fresh = tokenList(this.allianceShield());
      this.tokens.replaceWith(fresh);
      this.tokens = fresh;
    }
    this.element.hidden = !open;
    this.toggle.setAttribute("aria-expanded", String(open));
  }

  destroy(): void {
    document.removeEventListener("pointerdown", this.dismiss, true);
    document.removeEventListener("keydown", this.dismiss, true);
  }

  /** A press outside the button and the card, or Escape, closes the card. */
  private readonly dismiss = (event: Event): void => {
    if (!this.open) return;
    if (event instanceof KeyboardEvent) {
      if (event.key === "Escape") this.setOpen(false);
      return;
    }
    const target = event.target;
    if (
      target instanceof Node &&
      (this.element.contains(target) || this.toggle.contains(target))
    )
      return;
    this.setOpen(false);
  };
}
