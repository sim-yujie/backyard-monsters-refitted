import type { EntityManager } from "@mikro-orm/postgresql";

import { ATTACK_MODES } from "../../enums/Base.js";
import { MapRoomCell } from "../../enums/MapRoom.js";
import { Tribe, Tribes } from "../../enums/Tribes.js";
import { calculateTribeLevel } from "../maproom/v2/calculateTribeLevel.js";

/**
 * Player watch's map timeline (owner's grilling, 14 Dec 2026, beta 12): while
 * the owner watches a player, their map moves go on the feed as `map` lines
 * beside the real actions: the world map opened, the map areas read, the
 * yards and camps looked at, the takeover prices asked for; and the attack
 * starts and takeovers (real actions) name their target.
 *
 * The map reads stay what they are for every other rule: not real actions
 * (`user/realActions.ts`), so they keep no one online and feed no bot
 * pattern. They reach the feed by this separate path, and only for a player
 * being watched (`middleware/playerWatch.ts` asks only after its one Map
 * lookup said so): nobody else pays anything.
 */

/** How a request reads on the timeline: its words, and the base it is about (named by {@link targetWords}). */
export interface MapLine {
  /** `map` for a look (not a real action), `action` for a real action's target. */
  readonly kind: "map" | "action";
  readonly words: string;
  readonly baseid?: string;
}

type Body = Record<string, unknown> | undefined;

const str = (value: unknown): string | undefined =>
  typeof value === "string" && value.length > 0 && value.length <= 40 ? value : typeof value === "number" ? String(value) : undefined;

/** A zone list as sent to `getareas` ("12,30;12,40"), in words, at most 6 shown. */
const zonesWords = (zones: unknown): string => {
  if (typeof zones !== "string") return "";
  const list = zones.split(";").filter(Boolean);
  const shown = list.slice(0, 6).map((pair) => `(${pair})`);
  return `${shown.join(" ")}${list.length > shown.length ? ` +${list.length - shown.length}` : ""}`;
};

/** A takeover refusal's reason in words (`takeoverQuote.ts`); an unknown one as it is. */
const REFUSAL_WORDS: Readonly<Record<string, string>> = {
  notDestroyed: "not destroyed yet",
  outOfRange: "out of range",
  notFound: "not found",
  underAttack: "under attack",
  tooManyOutposts: "too many outposts",
};

const VIEW_WORDS: Readonly<Record<string, string>> = {
  view: "looked at a yard",
  wmview: "looked at a tribe camp",
  help: "opened a yard to help",
  iview: "looked at an Inferno yard",
  iwmview: "looked at an Inferno tribe",
};

const ATTACK_WORDS: Readonly<Record<string, string>> = {
  attack: "attack start",
  wmattack: "attack start on a tribe",
  iattack: "Inferno attack start",
  iwmattack: "Inferno tribe attack start",
};

/**
 * The timeline line for a request, or null when it is not on the map
 * timeline. `route` is the method and pattern (`POST /worldmapv2/getarea`);
 * `answer` the body the server answered.
 */
export const mapLineOf = (route: string, body: Body, answer: unknown): MapLine | null => {
  const reply = (answer ?? {}) as Record<string, unknown>;
  switch (route) {
    case "POST /worldmapv2/sight":
      return { kind: "map", words: "opened the world map" };
    case "POST /worldmapv2/getarea": {
      const x = str(body?.["x"]);
      const y = str(body?.["y"]);
      return { kind: "map", words: `map area read at ${x ?? "?"},${y ?? "?"}` };
    }
    case "POST /worldmapv2/getareas":
      return { kind: "map", words: `map areas read: ${zonesWords(body?.["zones"])}` };
    case "POST /worldmapv2/takeoverquote": {
      const baseid = str(body?.["baseid"]);
      const reason = str(reply["reason"]) ?? "?";
      const verdict = reply["eligible"] === true ? "can take it" : `refused (${REFUSAL_WORDS[reason] ?? reason})`;
      return { kind: "map", words: `takeover price asked: ${verdict}`, ...(baseid && { baseid }) };
    }
    case "POST /worldmapv2/takeoverCell": {
      const baseid = str(body?.["baseid"]);
      return { kind: "action", words: "takeover taken", ...(baseid && { baseid }) };
    }
    case "POST /worldmapv2/declinetakeover": {
      const baseid = str(body?.["baseid"]);
      return { kind: "action", words: "takeover declined", ...(baseid && { baseid }) };
    }
    case "POST /base/load":
    case "POST /api/:apiVersion/bm/base/load": {
      const type = str(body?.["type"]);
      const baseid = str(body?.["baseid"]);
      if (type === undefined) return null;
      if (ATTACK_MODES.has(type)) return { kind: "action", words: ATTACK_WORDS[type] ?? "attack start", ...(baseid && { baseid }) };
      const look = VIEW_WORDS[type];
      return look ? { kind: "map", words: look, ...(baseid && { baseid }) } : null;
    }
    default:
      return null;
  }
};

/** The routes {@link mapLineOf} reads, as `app.routes.ts` registers them. */
export const MAP_TIMELINE_ROUTES: ReadonlySet<string> = new Set([
  "POST /worldmapv2/sight",
  "POST /worldmapv2/getarea",
  "POST /worldmapv2/getareas",
  "POST /worldmapv2/takeoverquote",
  "POST /worldmapv2/takeoverCell",
  "POST /worldmapv2/declinetakeover",
  "POST /base/load",
  "POST /api/:apiVersion/bm/base/load",
]);

/** A Map Room 2/3 base id's cell: its last six digits (`maproom/v2/rangeCheck.ts`). */
const cellOfBaseid = (baseid: string): { x: number; y: number } | null => {
  if (!/^\d{7,}$/.test(baseid)) return null;
  return { x: Number(baseid.slice(-6, -3)), y: Number(baseid.slice(-3)) };
};

interface TargetSqlRow {
  x: number | string | null;
  y: number | string | null;
  base_type: number | string | null;
  username: string | null;
  owner: number | string | null;
  name: string | null;
  level: number | string | null;
  type: string | null;
  wmid: number | string | null;
}

/** A Map Room 2 camp's tribe from its `wmid` (tribe index x 10 + 1, `maproom/v2/tribeSaveV2.ts`). */
const TRIBES_IN_ORDER = [Tribe.LEGIONNAIRE, Tribe.KOZU, Tribe.ABUNAKKI, Tribe.DREADNAUT];
export const tribeOfWmid = (wmid: unknown): string | null => TRIBES_IN_ORDER[Math.floor(Number(wmid) / 10)] ?? null;

/**
 * A base in words for the timeline: "cell 120,45, outpost of Bob (#12)",
 * "cell 98,31, tribe camp Kozu L22", "main yard of Bob (#12)". One small
 * read, for a watched player only. Unknown bases say what the id says.
 */
export const targetWords = async (em: EntityManager, baseid: string): Promise<string> => {
  const [row] = await em.execute<TargetSqlRow[]>(
    `SELECT c.x, c.y, c.base_type, u.username, s.saveuserid AS owner, s.name, s.level, s.type, s.wmid
       FROM bym.save s
       LEFT JOIN bym.world_map_cell c ON c.cellid = s.cell_cellid
       LEFT JOIN bym."user" u ON u.userid = s.saveuserid AND s.saveuserid > 0
      WHERE s.baseid = ?
      LIMIT 1`,
    [baseid],
  );
  const cellText = (x: unknown, y: unknown) => (x !== null && x !== undefined && y !== null && y !== undefined ? `cell ${x},${y}` : "");
  if (!row) {
    const cell = cellOfBaseid(baseid);
    // A camp never attacked has no row yet: its id carries the cell, and the cell its tribe and level.
    if (!cell) return `base ${baseid}`;
    const tribe = Tribes[(cell.x + cell.y) % Tribes.length] as Tribe;
    return `cell ${cell.x},${cell.y}, tribe camp ${tribe} L${calculateTribeLevel(cell.x, cell.y, tribe)}`;
  }
  const where = cellText(row.x, row.y);
  const owned = row.username !== null;
  const kind = Number(row.base_type);
  const level = row.level !== null && Number(row.level) > 0 ? ` L${Number(row.level)}` : "";
  let what: string;
  const tribe = row.name || tribeOfWmid(row.wmid);
  if (!owned) what = `tribe camp${tribe ? ` ${tribe}` : ""}${level}`;
  else if (kind === MapRoomCell.OUTPOST || row.type === "outpost") what = `outpost of ${row.username} (#${Number(row.owner)})`;
  else what = `main yard of ${row.username} (#${Number(row.owner)})${level}`;
  return [where, what].filter(Boolean).join(", ");
};

/** The same map line again within this long is left out (the live map asks for its areas again and again). */
export const MAP_REPEAT_MS = 60_000;

/** Per watch: the last map line's words and time, to leave out repeats. Only watched players are ever in it. */
const lastLine = new Map<number, { words: string; at: number }>();

/** Whether a map line repeats the one before within {@link MAP_REPEAT_MS}; notes it when not. */
export const isRepeat = (watchId: number, words: string, atMs: number): boolean => {
  const last = lastLine.get(watchId);
  if (last && last.words === words && atMs - last.at < MAP_REPEAT_MS) return true;
  lastLine.set(watchId, { words, at: atMs });
  // Kept small: a watch is one entry, and the owner watches a handful at most.
  if (lastLine.size > 1_000) lastLine.delete(lastLine.keys().next().value!);
  return false;
};
