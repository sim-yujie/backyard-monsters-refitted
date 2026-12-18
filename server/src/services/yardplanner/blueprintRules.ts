import { randomInt } from "node:crypto";

import { isTrap } from "../../game-rules/combat/damagePercent.js";
import type { WordFilter } from "../chat/badWords.js";
import type { BuildingDataMap } from "../../types/BuildingData.js";
import { LAYOUT_NODE_MAX } from "../../schemas/YardPlannerSchemas.js";
import { rectOf } from "./layoutGeometry.js";

/**
 * The rules of shared Yard Planner blueprints (beta 12, owner 18 Dec 2026),
 * kept apart from the database so they are tested on their own.
 *
 * A blueprint is a frozen copy of a planner layout as a code (`BP-7KQ2X`)
 * another player pastes to see it as a see-through layer in their own
 * Blueprint view. It holds building types and positions only: never the
 * sharer's building ids, never levels. Traps go in only when the sharer
 * ticks "Include traps".
 */

/** The letters a code is made of: no 0/O, 1/I/L, so a code read aloud or typed from a picture cannot be misread. */
export const CODE_ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";

/** Letters after the `BP-`. 31^5 is about 28.6 million codes. */
export const CODE_LENGTH = 5;

/** What every code starts with, as the player sees it. */
export const CODE_PREFIX = "BP-";

/** The longest blueprint name, in characters (the layout slots' own limit). */
export const BLUEPRINT_NAME_MAX = 20;

/** How many pasted blueprints a player keeps, per yard kind. */
export const RECEIVED_MAX = 5;

/** The yard kinds a blueprint can be made in and opened in. Outposts have no blueprints. */
export type BlueprintKind = "main" | "inferno";

/** One building in a blueprint: its type and where it stands, in yard units. */
export interface BlueprintNode {
  readonly t: number;
  readonly x: number;
  readonly y: number;
}

/** A blueprint as the game reads it. */
export interface Blueprint {
  /** `BP-XXXXX`. */
  readonly code: string;
  readonly name: string;
  /** The sharer's player name, as it is now. */
  readonly sharer: string;
  readonly kind: BlueprintKind;
  /** The plot size it was made on (expansions bought, 0 to 6). */
  readonly expansion: number;
  /** Whether the sharer kept the traps in. */
  readonly traps: boolean;
  readonly nodes: readonly BlueprintNode[];
  /** When it was made, ISO 8601. */
  readonly created: string;
}

/** A new random code, without the prefix. */
export const makeCode = (pick: (max: number) => number = randomInt): string => {
  let code = "";
  for (let i = 0; i < CODE_LENGTH; i++) code += CODE_ALPHABET[pick(CODE_ALPHABET.length)];
  return code;
};

/** A stored code as the player sees it. */
export const showCode = (code: string): string => `${CODE_PREFIX}${code}`;

/**
 * A code as typed or pasted, without the prefix, or null when it cannot be
 * one: case, spaces, dashes and the `BP` in front do not matter, so
 * "bp-7kq2x", "BP 7KQ2X" and "7kq2x" are all the same code.
 */
export const parseCode = (raw: unknown): string | null => {
  if (typeof raw !== "string" || raw.length > 40) return null;
  let text = raw.toUpperCase().replace(/[\s\-_.]+/g, "");
  if (text.length === CODE_LENGTH + 2 && text.startsWith("BP")) text = text.slice(2);
  if (text.length !== CODE_LENGTH) return null;
  for (const letter of text) if (!CODE_ALPHABET.includes(letter)) return null;
  return text;
};

/** Control characters, zero-width and direction marks. */
// oxlint-disable-next-line no-control-regex -- matching them is the point
const CONTROL_CHARACTERS = new RegExp("[\\u0000-\\u001f\\u007f\\u200b-\\u200f\\u2028-\\u202e\\u2066-\\u2069\\ufeff]", "g");

export type BlueprintNameRefusal = "nameNeeded" | "tooLong" | "badWords";

/**
 * A blueprint name as stored: control characters gone, spaces squeezed,
 * trimmed. Refused when empty, longer than {@link BLUEPRINT_NAME_MAX}, or
 * when the chat word filter catches a word in it (refused, not starred out,
 * as outpost names and bios are).
 */
export const checkBlueprintName = (
  raw: unknown,
  filter: WordFilter,
): { ok: true; name: string } | { ok: false; reason: BlueprintNameRefusal } => {
  const text = typeof raw === "string" ? raw : "";
  const name = text.replace(CONTROL_CHARACTERS, "").replace(/\s+/g, " ").trim();
  if (!name) return { ok: false, reason: "nameNeeded" };
  if ([...name].length > BLUEPRINT_NAME_MAX) return { ok: false, reason: "tooLong" };
  if (filter.isProfane(name)) return { ok: false, reason: "badWords" };
  return { ok: true, name };
};

/** Half the decoration area every building stands in (`MAX_YARD_DIMENSIONS`, 3240 x 2600). */
const AREA_HALF_WIDTH = 1620;
const AREA_HALF_HEIGHT = 1300;

export type BlueprintNodesRefusal = "badLayout" | "empty";

/**
 * The buildings to keep from the sharer's planner, or why none can be kept.
 *
 * Read from what the game sent (a frozen copy of the planner), then held to
 * the sharer's own yard: each type at most as many times as the yard has
 * that building, so a blueprint is always a layout someone really has, and
 * every footprint inside the decoration area. Traps are dropped unless
 * `traps`. Only `t`, `x` and `y` are kept, whatever else a node carries.
 */
export const checkBlueprintNodes = (
  raw: unknown,
  owned: BuildingDataMap | null | undefined,
  kind: BlueprintKind,
  traps: boolean,
): { ok: true; nodes: BlueprintNode[] } | { ok: false; reason: BlueprintNodesRefusal } => {
  let list: unknown = raw;
  if (typeof list === "string") {
    try {
      list = JSON.parse(list);
    } catch {
      return { ok: false, reason: "badLayout" };
    }
  }
  if (!Array.isArray(list) || list.length > LAYOUT_NODE_MAX) return { ok: false, reason: "badLayout" };

  const left = new Map<number, number>();
  for (const building of Object.values(owned ?? {})) {
    const type = Number(building?.t);
    if (Number.isInteger(type)) left.set(type, (left.get(type) ?? 0) + 1);
  }

  const nodes: BlueprintNode[] = [];
  for (const entry of list) {
    if (typeof entry !== "object" || entry === null) return { ok: false, reason: "badLayout" };
    const { t, x, y } = entry as Record<string, unknown>;
    if (!Number.isInteger(t) || !Number.isInteger(x) || !Number.isInteger(y)) return { ok: false, reason: "badLayout" };
    const node = { t: t as number, x: x as number, y: y as number };
    if (!traps && isTrap(node.t)) continue;
    const count = left.get(node.t) ?? 0;
    if (count <= 0) return { ok: false, reason: "badLayout" };
    left.set(node.t, count - 1);
    const rect = rectOf(node.t, node.x, node.y, kind);
    if (rect.x < -AREA_HALF_WIDTH || rect.y < -AREA_HALF_HEIGHT || rect.x + rect.w > AREA_HALF_WIDTH || rect.y + rect.h > AREA_HALF_HEIGHT) {
      return { ok: false, reason: "badLayout" };
    }
    nodes.push(node);
  }
  if (nodes.length === 0) return { ok: false, reason: "empty" };
  return { ok: true, nodes };
};

/** Whether "Include traps" was ticked, as JSON or a form sends it. */
export const trapsTicked = (raw: unknown): boolean => raw === true || raw === "true" || raw === "1" || raw === 1;

export type BlueprintRefusal =
  | BlueprintNameRefusal
  | BlueprintNodesRefusal
  | "badCode"
  | "unknownCode"
  | "forInferno"
  | "forMain"
  | "plannerNeeded"
  | "notHere";

/** The words for each refusal, as the game shows them. */
export const BLUEPRINT_REFUSAL_WORDS: Record<BlueprintRefusal, string> = {
  nameNeeded: "Give your blueprint a name.",
  tooLong: `Names can be up to ${BLUEPRINT_NAME_MAX} letters.`,
  badWords: "That name has a word that is not allowed.",
  badLayout: "This layout could not be shared. Please try again.",
  empty: "There is nothing on the plot to share.",
  badCode: "That is not a blueprint code.",
  unknownCode: "No blueprint has that code.",
  forInferno: "That is an Inferno blueprint. Open it in your Inferno yard.",
  forMain: "That is a main yard blueprint. Open it in your main yard.",
  plannerNeeded: "Build a Yard Planner",
  notHere: "Blueprints are not available in this yard.",
};
