import type { WatchFeedEvent } from "@/api/watchSocket";

/**
 * Player watch's numbers and words for the dashboard (`watch.ts`): the
 * device and network labels (D1, N1, in the order they first show up in the
 * watch, as the Suspicious play scan labels its own), the gap before each
 * action, actions per hour, and the mouse words.
 */

export interface FeedRow {
  readonly event: WatchFeedEvent;
  /** Seconds since the action before (an action), or since the map move or action before (a map line); null for the first. */
  readonly gapS: number | null;
  /** "D1", "N1"; "" for an attack. */
  readonly device: string;
  readonly network: string;
}

const DEVICE_WORDS: Readonly<Record<string, string>> = {
  pc: "PC",
  phone: "phone",
  tablet: "tablet",
  script: "script client",
  other: "other client",
};

export const deviceWord = (kind: string): string => DEVICE_WORDS[kind] ?? (kind || "–");

/** The press in words: on a PC whether the mouse moved first; a touch is never judged. */
export const inputWords = (input: string): { text: string; tone: "good" | "bad" | "quiet" } => {
  if (input === "m1") return { text: "Moved", tone: "good" };
  if (input === "m0") return { text: "Not moved", tone: "bad" };
  if (input === "t") return { text: "Touch", tone: "quiet" };
  return { text: "–", tone: "quiet" };
};

/**
 * Lines oldest first, with labels and gaps: an action's since the action
 * before; a map line's (beta 12) since the line before it that was a map
 * move or an action, so the map timeline reads with its own gaps. An attack
 * has no gap.
 */
export const feedRows = (events: readonly WatchFeedEvent[]): FeedRow[] => {
  const devices = new Map<string, string>();
  const networks = new Map<string, string>();
  const label = (map: Map<string, string>, prefix: string, key: string): string => {
    if (!key) return "";
    let found = map.get(key);
    if (!found) map.set(key, (found = `${prefix}${map.size + 1}`));
    return found;
  };
  const sorted = [...events].sort((a, b) => a.at - b.at);
  let lastAction: number | null = null;
  let lastMove: number | null = null;
  return sorted.map((event) => {
    const isAction = event.kind === "action";
    const isMap = event.kind === "map";
    const since = isAction ? lastAction : isMap ? lastMove : null;
    const gapS = since !== null ? (event.at - since) / 1000 : null;
    if (isAction) lastAction = event.at;
    if (isAction || isMap) lastMove = event.at;
    return { event, gapS, device: label(devices, "D", event.dev), network: label(networks, "N", event.net) };
  });
};

/** A gap in words: "4 s", "1 min 12 s", "2 h 5 min". */
export const gapWords = (seconds: number): string => {
  const s = Math.round(seconds);
  if (s < 60) return `${s} s`;
  if (s < 3600) return `${Math.floor(s / 60)} min${s % 60 ? ` ${s % 60} s` : ""}`;
  return `${Math.floor(s / 3600)} h${Math.floor((s % 3600) / 60) ? ` ${Math.floor((s % 3600) / 60)} min` : ""}`;
};

export interface FeedFigures {
  readonly actions: number;
  /** Actions in the hour before `now`. */
  readonly lastHour: number;
  /** Actions per hour over the watch so far (from its start to `now` or its stop; at least an hour). */
  readonly perHour: number;
  /** The middle gap between actions, seconds; null under two actions. */
  readonly medianGapS: number | null;
  /** PC clicks and those with no mouse movement first. */
  readonly clicks: number;
  readonly still: number;
  readonly devices: number;
  readonly attacks: number;
  /** Map moves (beta 12): looks at the map, yards and takeover prices. */
  readonly mapMoves: number;
}

export const feedFigures = (rows: readonly FeedRow[], startedMs: number, endMs: number): FeedFigures => {
  const actions = rows.filter((row) => row.event.kind === "action");
  const gaps = actions.map((row) => row.gapS).filter((gap): gap is number => gap !== null).sort((a, b) => a - b);
  // Under an hour watched, the actions so far (no guess at a whole hour from a few minutes).
  const hours = Math.max((endMs - startedMs) / 3_600_000, 1);
  return {
    actions: actions.length,
    lastHour: actions.filter((row) => row.event.at > endMs - 3_600_000 && row.event.at <= endMs).length,
    perHour: actions.length / hours,
    medianGapS: gaps.length ? gaps[Math.floor((gaps.length - 1) / 2)]! : null,
    clicks: actions.filter((row) => row.event.input === "m1" || row.event.input === "m0").length,
    still: actions.filter((row) => row.event.input === "m0").length,
    devices: new Set(actions.map((row) => row.device).filter(Boolean)).size,
    attacks: rows.filter((row) => row.event.kind === "attacked").length,
    mapMoves: rows.filter((row) => row.event.kind === "map").length,
  };
};

/** Actions in each of the last `hours` clock hours before `endMs`, oldest first, with the hour's start. */
export const actionsByHour = (rows: readonly FeedRow[], endMs: number, hours = 24): { start: number; actions: number }[] => {
  const HOUR = 3_600_000;
  const last = Math.floor(endMs / HOUR) * HOUR;
  const out = Array.from({ length: hours }, (_, i) => ({ start: last - (hours - 1 - i) * HOUR, actions: 0 }));
  for (const row of rows) {
    if (row.event.kind !== "action") continue;
    const i = hours - 1 - Math.floor((last - Math.floor(row.event.at / HOUR) * HOUR) / HOUR);
    if (i >= 0 && i < hours) out[i]!.actions++;
  }
  return out;
};

/**
 * Whether a line belongs on the map timeline (beta 12): a map look, an
 * attack start or a takeover (real actions that name their target), or an
 * attack on the player.
 */
export const isMapTimeline = (event: WatchFeedEvent): boolean =>
  event.kind === "map" ||
  event.kind === "attacked" ||
  /base\/load$|takeoverCell$|declinetakeover$|attack\/start$|autoattack$/.test(event.route);

/**
 * The map timeline's rows (beta 12): its lines only, each gap counted from
 * the timeline line before (an attack on the player has none).
 */
export const timelineRows = (rows: readonly FeedRow[]): FeedRow[] => {
  let last: number | null = null;
  return rows
    .filter((row) => isMapTimeline(row.event))
    .map((row) => {
      if (row.event.kind === "attacked") return { ...row, gapS: null };
      const gapS = last === null ? null : (row.event.at - last) / 1000;
      last = row.event.at;
      return { ...row, gapS };
    });
};

/** The same line twice (pushed live and read back from the store) is shown once. */
export const eventKey = (event: WatchFeedEvent): string => `${event.at}|${event.kind}|${event.route}|${event.dev}`;
