import { createHmac } from "node:crypto";
import type { EntityManager } from "@mikro-orm/postgresql";

import { logger } from "../../utils/logger.js";
import { deviceKind, networkOf, pathWords } from "../suspicious/detectors.js";
import type { PressInput } from "./mouseCheck.js";
import { WATCH_FEED_CHANNEL, watchIdOf } from "./watchState.js";
import { storeWatchEvent, type WatchEvent } from "./watchStore.js";
import { isRepeat, type MapLine, targetWords } from "./watchMap.js";

/**
 * A watched player's feed lines (owner 12 Dec 2026, decision 12): each real
 * action as it happens, and each attack on their main yard, stored with the
 * watch (`watchStore.ts`) and published on {@link WATCH_FEED_CHANNEL} for the
 * dashboards watching (`chat/watchGateway.ts`), whichever server they are on.
 *
 * Nothing here runs for a player nobody watches: {@link watchIdOf} is one Map
 * lookup. The player's request never waits on the store or the publish.
 *
 * Device and network are keyed hashes (the server's secret and the watch's
 * id), the same all through one watch and different in every other; no
 * address or agent is kept.
 */

/** A pushed line: `{u, w, e}` (player, watch, event), or `{u, w, stopped: true}`. */
export interface WatchFeedMessage {
  readonly u: number;
  readonly w: number;
  readonly e?: WatchEvent;
  readonly stopped?: true;
}

export interface WatchFeedDeps {
  readonly em: () => EntityManager;
  readonly publish: (channel: string, message: string) => Promise<unknown>;
  readonly secret: string;
}

let deps: WatchFeedDeps | null = null;

/** Installs (or, with null, removes) where feed lines go; `server.ts` installs it at start-up. */
export const setWatchFeedDeps = (next: WatchFeedDeps | null): void => {
  deps = next;
};

/** A keyed hash of a device or network, stable for one watch. */
export const watchHash = (secret: string, watchId: number, kind: "d" | "n", value: string): string =>
  createHmac("sha256", `${secret}|player-watch:${watchId}`).update(`${kind}|${value}`).digest("hex").slice(0, 12);

/** Stores and publishes one line; never throws, never waited on by a request. */
export const emitWatchEvent = (userid: number, watchId: number, event: WatchEvent, into: WatchFeedDeps | null = deps): void => {
  if (!into) return;
  const message: WatchFeedMessage = { u: userid, w: watchId, e: event };
  into.publish(WATCH_FEED_CHANNEL, JSON.stringify(message)).catch((err) => logger.warn(`Watch feed not pushed: ${err}`));
  storeWatchEvent(into.em(), watchId, event).catch((err) => logger.warn(`Watch feed line not stored: ${err}`));
};

/** Tells the dashboards a watch stopped. */
export const publishWatchStopped = async (
  publish: (channel: string, message: string) => Promise<unknown>,
  userid: number,
  watchId: number,
): Promise<void> => {
  const message: WatchFeedMessage = { u: userid, w: watchId, stopped: true };
  await publish(WATCH_FEED_CHANNEL, JSON.stringify(message));
};

/** Routes whose real action the report's words would say wrong (an attack load is an attack's start). */
const ACTION_WORDS: Readonly<Record<string, string>> = {
  "POST /base/load": "attack start",
  "POST /api/:apiVersion/bm/base/load": "attack start",
  "POST /base/save": "attack or Flash yard save",
  "POST /api/:apiVersion/bm/inferno/attack/start": "Inferno attack start",
  "POST /api/:apiVersion/bm/wasteland/attack/start": "Wasteland attack start",
  "POST /api/:apiVersion/bm/presence/check/answer": "picture check solved",
};

/** A real action's route in plain words: "yard build", "attack start", "helping friends". */
export const actionWords = (route: string): string => ACTION_WORDS[route] ?? pathWords(route);

/**
 * A line's words with its target named (`watchMap.ts` `targetWords`): one
 * small read, for a watched player only. A failed read leaves the base id.
 */
const withTarget = async (words: string, baseid: string | undefined, into: WatchFeedDeps): Promise<string> => {
  if (!baseid) return words;
  try {
    return `${words}: ${await targetWords(into.em(), baseid)}`;
  } catch (err) {
    logger.warn(`Watch feed target not read: ${err}`);
    return `${words}: base ${baseid}`;
  }
};

/**
 * One real action, if the player is watched. `map` (beta 12) names an attack
 * start's or a takeover's target on the line (`watchMap.ts`).
 */
export const noteWatchedAction = (
  userid: number,
  route: string,
  atMs: number,
  ip: string | undefined,
  ua: string | undefined,
  input: PressInput,
  into: WatchFeedDeps | null = deps,
  map?: MapLine,
): void => {
  const watchId = watchIdOf(userid);
  if (watchId === undefined || !into) return;
  const net = networkOf(ip);
  const line = (detail: string): WatchEvent => ({
    at: atMs,
    kind: "action",
    route,
    detail,
    device: deviceKind(ua),
    dev: watchHash(into.secret, watchId, "d", `${net}|${ua ?? ""}`),
    net: watchHash(into.secret, watchId, "n", net),
    input,
  });
  if (map?.kind !== "action") {
    emitWatchEvent(userid, watchId, line(actionWords(route)), into);
    return;
  }
  withTarget(map.words, map.baseid, into)
    .then((detail) => emitWatchEvent(userid, watchId, line(detail), into))
    .catch((err) => logger.warn(`Watch feed line not made: ${err}`));
};

/**
 * A look at the map (`watchMap.ts`), if the player is watched: not a real
 * action, a line of its own kind. The same look again within a minute (the
 * live map asks for its areas again and again) is left out.
 */
export const noteWatchedMap = (
  userid: number,
  route: string,
  map: MapLine,
  atMs: number,
  ip: string | undefined,
  ua: string | undefined,
  into: WatchFeedDeps | null = deps,
): void => {
  const watchId = watchIdOf(userid);
  if (watchId === undefined || !into || map.kind !== "map") return;
  if (isRepeat(watchId, `${map.words}|${map.baseid ?? ""}`, atMs)) return;
  const net = networkOf(ip);
  withTarget(map.words, map.baseid, into)
    .then((detail) =>
      emitWatchEvent(
        userid,
        watchId,
        {
          at: atMs,
          kind: "map",
          route,
          detail,
          device: deviceKind(ua),
          dev: watchHash(into.secret, watchId, "d", `${net}|${ua ?? ""}`),
          net: watchHash(into.secret, watchId, "n", net),
          input: "",
        },
        into,
      ),
    )
    .catch((err) => logger.warn(`Watch feed map line not made: ${err}`));
};

/** An attack on the player's main yard landed, if the player is watched (`afterYardDefended.ts`). */
export const noteWatchedAttack = (userid: number, attacker: string, atMs: number, into: WatchFeedDeps | null = deps): void => {
  const watchId = watchIdOf(userid);
  if (watchId === undefined || !into) return;
  emitWatchEvent(
    userid,
    watchId,
    { at: atMs, kind: "attacked", route: "", detail: attacker, device: "", dev: "", net: "", input: "" },
    into,
  );
};
