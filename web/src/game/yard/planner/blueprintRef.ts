import type { Blueprint, BlueprintNode } from "@/api/blueprints";
import type { Rect } from "../YardGrid";
import { yardSize } from "../YardGrid";
import { buildingName } from "../buildingArt";
import type { YardKind } from "../buildingCosts";
import { centredRect, TileCategory, tileCategory, tileColours, tileLabel, tileRect } from "./blueprint";
import { isDecoration } from "./placement";

/**
 * A shared blueprint drawn as a see-through reference layer in the flat
 * Blueprint view (beta 12, owner 18 Dec 2026: "Most players build in
 * blueprint view").
 *
 * Reference only: the player moves their own buildings by hand onto the
 * ghost tiles; nothing is placed for them. The layer lies under the
 * player's own tiles, so a ghost still showing is a building not yet moved.
 * A blueprint made on a bigger plot is shown whole, with the part beyond
 * the player's plot shaded and a "made for a bigger yard" note.
 *
 * Nothing here imports Pixi: `BlueprintLayer` draws what this describes.
 */

/** Whether a type is a trap: Booby, Heavy and the Frostmaw Ice Spike Trap. */
export const isTrapType = (type: number): boolean => tileCategory(type, isDecoration(type)) === TileCategory.TRAP;

/**
 * What a Share sends: each placed building's type and place, traps only when
 * "Include traps" is ticked. Levels and building ids never leave the game.
 */
export const shareNodes = (
  nodes: readonly { readonly t: number; readonly x: number; readonly y: number }[],
  traps: boolean,
): BlueprintNode[] => nodes.filter((node) => traps || !isTrapType(node.t)).map(({ t, x, y }) => ({ t, x, y }));

/** One ghost tile: where it is in blueprint world pixels, its colours and its short name. */
export interface RefTile {
  readonly rect: Rect;
  readonly fill: number;
  readonly edge: number;
  /** The shortened name, "" on a tile too narrow for one. */
  readonly label: string;
}

/** The ghost tiles of a blueprint, footprints as `kind`'s yard draws them. */
export const refTiles = (blueprint: Pick<Blueprint, "nodes">, kind: YardKind): RefTile[] =>
  blueprint.nodes.map((node) => {
    const rect = tileRect(node.t, node.x, node.y, kind);
    const colours = tileColours(node.t, isDecoration(node.t));
    const name = buildingName(node.t, kind) ?? "";
    return { rect, fill: colours.fill, edge: colours.edge, label: name ? tileLabel(name, 0, rect.width).name : "" };
  });

/** Whether the blueprint was made on a bigger plot than the player's. */
export const madeForBiggerYard = (blueprint: Pick<Blueprint, "expansion">, expansion: number): boolean =>
  blueprint.expansion > expansion;

/**
 * The shaded ring between the player's plot and the blueprint's bigger one,
 * as four bands in blueprint world pixels (top, bottom, left, right). Empty
 * when the blueprint's plot is not bigger.
 */
export const beyondPlotBands = (blueprintExpansion: number, expansion: number): Rect[] => {
  if (blueprintExpansion <= expansion) return [];
  const [outerWidth, outerHeight] = yardSize(blueprintExpansion);
  const [innerWidth, innerHeight] = yardSize(expansion);
  const outer = centredRect(outerWidth / 2, outerHeight / 2);
  const inner = centredRect(innerWidth / 2, innerHeight / 2);
  const bands: Rect[] = [
    { x: outer.x, y: outer.y, width: outer.width, height: inner.y - outer.y },
    { x: outer.x, y: inner.y + inner.height, width: outer.width, height: outer.y + outer.height - (inner.y + inner.height) },
    { x: outer.x, y: inner.y, width: inner.x - outer.x, height: inner.height },
    { x: inner.x + inner.width, y: inner.y, width: outer.x + outer.width - (inner.x + inner.width), height: inner.height },
  ];
  return bands.filter((band) => band.width > 0 && band.height > 0);
};

/** The blueprint's own plot outline in blueprint world pixels. */
export const blueprintPlotRect = (expansion: number): Rect => {
  const [width, height] = yardSize(expansion);
  return centredRect(width / 2, height / 2);
};

/* ── The layer's controls, remembered on this device ─────────────────────── */

/** The fade slider's ends, in percent of full strength (owner: "e.g. 20-80%"). */
export const FADE_MIN = 20;
export const FADE_MAX = 80;
export const FADE_DEFAULT = 50;

/** What the player last chose for a yard kind's layer. */
export interface RefPrefs {
  /** The code shown, or null for none. */
  readonly active: string | null;
  /** Layer on or off. */
  readonly visible: boolean;
  /** Strength in percent, {@link FADE_MIN} to {@link FADE_MAX}. */
  readonly fade: number;
}

export const DEFAULT_PREFS: RefPrefs = { active: null, visible: true, fade: FADE_DEFAULT };

const prefsKey = (kind: YardKind): string => `bymr.blueprintRef.${kind}`;

/** A fade as stored or dragged, held to the slider's ends and rounded. */
export const clampFade = (value: unknown): number => {
  const number = Number(value);
  if (!Number.isFinite(number)) return FADE_DEFAULT;
  return Math.min(FADE_MAX, Math.max(FADE_MIN, Math.round(number)));
};

/** The remembered choices, or the defaults when none (or storage is off). */
export const loadRefPrefs = (kind: YardKind, storage: Pick<Storage, "getItem"> | null = safeStorage()): RefPrefs => {
  try {
    const raw = storage?.getItem(prefsKey(kind));
    if (!raw) return DEFAULT_PREFS;
    const parsed = JSON.parse(raw) as Partial<Record<keyof RefPrefs, unknown>>;
    return {
      active: typeof parsed.active === "string" ? parsed.active : null,
      visible: parsed.visible !== false,
      fade: clampFade(parsed.fade ?? FADE_DEFAULT),
    };
  } catch {
    return DEFAULT_PREFS;
  }
};

export const saveRefPrefs = (
  kind: YardKind,
  prefs: RefPrefs,
  storage: Pick<Storage, "setItem"> | null = safeStorage(),
): void => {
  try {
    storage?.setItem(prefsKey(kind), JSON.stringify(prefs));
  } catch {
    // Private mode or a full store: the choice lasts this visit only.
  }
};

const safeStorage = (): Storage | null => {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
};
