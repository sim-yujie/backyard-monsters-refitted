import { CHAT_SOCKET_LIMITS } from "../config/SpamLimitConfig.js";
import type { HexShape } from "../game-rules/maproom/range.js";
import { isOwnChange } from "../game-rules/maproom/sightCells.js";
import { RELATIONS_MS, type CellsMessage, type OwnMessage, type SightMessage } from "../services/maproom/live/liveZones.js";
import { inZoneAnswer, maskShows, zoneMask, type LiveSight, type ZoneMask } from "../services/maproom/live/liveFog.js";
import type { PushedCell } from "../services/maproom/live/liveCells.js";
import type { SocketData } from "./chatState.js";

type ServerWebSocket<T> = import("bun").ServerWebSocket<T>;

/**
 * The live map's side of the chat socket server (beta 9, stages 1 and 2).
 *
 * The map opens its own connection to the chat port and signs in with
 * `live.auth` instead of chat's `auth`, so it works with World chat switched
 * off and never meets chat's one-connection-per-player rule. From then on
 * the socket only carries `live.*` frames:
 *
 * - `live.watch {z: [zoneId, ...], since?, away?}`: the zones the map has on screen
 *   (at most {@link MAX_WATCHED}); replaces the last list, and is also the
 *   map's 5-minute version check. A zone the player's fog hides entirely is
 *   refused (never watched, no version). Answered with `live.zones` holding
 *   every watched zone's version; with `since` (the last push id the map
 *   saw, after a reconnect) first with `live.cells` `rp:1`, everything the
 *   log holds since then for those zones ({@link replay}), and with `away`
 *   (how long the map was not listening, ms) with a `live.redo` naming the
 *   players whose relation to this one changed meanwhile. `own: 1` (a map
 *   opened again) also brings every cell the player owns (`live.own` `all: 1`).
 * - `live.cells {id, z: [[zoneId, version, from?]...], c: [[x, y, cell]...], ad?, rz?}`
 *   pushed when watched zones change (stage 2): each changed cell exactly as
 *   the player's own `getarea` would give it, minus what only they see
 *   (their relations to the owner, kept from their own answers). Cells the
 *   player's fog hides are left out; their own cells come on `live.own`
 *   instead, or the zone is named in `rz` (ask it again).
 * - `live.zones {z: [[zoneId, version]...]}`: a change without its cells (too
 *   big a bundle, or this socket's sight could not be read): ask those zones.
 *   While a sight is being re-read (after a change to it), the socket's pushes
 *   wait for it and are then cut to the new sight.
 * - `live.own {c}`: the player's own cells in full (army, resources, next
 *   hatch...), on their own sockets only. `live.redo {u}`: ask again the
 *   zones holding these players' cells (a relation to them changed: truce,
 *   friends, an attack).
 * - `live.sight {sv, from?, own?, att?, ally?}` pushed when the player's fog
 *   of war changed, with what changed since `from`, the sight this socket was
 *   last told of: a map holding that one needs no request. Any other map (or a
 *   change too old to be remembered: no `from`) asks `/worldmapv2/sight`. The
 *   player's own change goes at once; mates' ground is gathered for
 *   {@link SIGHT_GATHER_MS} and goes as one. A write that changed no cell the
 *   player sees is not sent. `live.ok` and a watch's answer name the sight too
 *   (`sv`), so a map that missed a change finds out.
 * - `live.ping`: keeps the socket inside the server's idle timeout.
 *
 * The registry is this process's own (which socket watches what, and each
 * socket's sight); zone versions, the push log, who has a map open and every
 * change come through Redis, so several socket servers can run side by side
 * (stage 3).
 */

/** Most zones one socket may watch: the map caches at most 300 (`ZoneStore.MAX_CACHED_ZONES`). */
export const MAX_WATCHED = 300;
/** Most live sockets per player (tabs); the load check raises it. */
export const maxSocketsPerPlayer = (): number => Number(process.env.LIVE_MAP_MAX_PER_USER) || 4;
/** Watch answers (a read of every watched zone's version) are at most this often per socket; the list itself always applies. */
export const MIN_WATCH_GAP_MS = 200;

/** A socket's sight is re-read when a watch comes this long after the last read (a Flinger finishing on its clock moves it unwritten). */
export const SIGHT_REFRESH_MS = 4 * 60_000;
/**
 * How long mates' changes to the sight are gathered before they are sent, ms. The owner's rule is
 * ground on screen within 10 seconds; the marks' bundle before it and the map's own fetch of the
 * zones after it (`BUNDLE_MS`, up to 2 s) take the rest.
 */
export const SIGHT_GATHER_MS = 7_000;
/** The longest a timer waits for a Flinger to finish; the sight is read again long before. */
const MAX_DUE_MS = 24 * 60 * 60_000;
/** How often this process tells Redis which players have a live map open here. */
export const PRESENCE_MS = 60_000;

export interface LiveIdentity {
  userId: number;
  allianceId: number | null;
  world: string;
}

/** What the replay log holds after an id (`liveGatewayDeps.ts`). */
export interface LogRead {
  entries: CellsMessage[];
  /** False when the log no longer reaches back that far (or was cut short): the version check catches up instead. */
  complete: boolean;
}

/** What the gateway needs from the rest of the server; tests pass their own. */
export interface LiveGatewayDeps {
  /** The signed-in player for a game session token, with their world; null when refused. */
  authenticate(token: string): Promise<LiveIdentity | null>;
  /** Zones' versions (`readZoneVersions`). */
  versions(world: string, ids: readonly number[]): Promise<number[]>;
  /** Players' current alliances (after their sight changed: they may have joined or left one). */
  alliancesOf(userIds: readonly number[]): Promise<Map<number, number | null>>;
  /** The player's sight exactly as `getarea` reads it (`getPlayerSight`); null when the fog is off. */
  sight(userId: number): Promise<LiveSight | null>;
  /** The map's hex shape (`mr2HexShape`). */
  shape(): HexShape;
  /** The pushes logged after `since` (`livemap:log`). */
  readLog?(since: string): Promise<LogRead>;
  /** The players whose relation to this one changed since `from`, ms (`readRelationsSince`). */
  relationsSince?(userId: number, from: number): Promise<number[]>;
  /** Every cell the player owns in the world, in full (`buildAllOwnCells`). */
  ownCells?(userId: number, world: string): Promise<PushedCell[]>;
  /** These players have a live map open here, as of `at` (ms). */
  present?(userIds: readonly number[], at: number): Promise<void>;
  warn(message: string): void;
}

export interface LiveSocket extends LiveIdentity {
  ws: Pick<ServerWebSocket<SocketData>, "send" | "close">;
  zones: Set<number>;
  lastWatchAt: number;
  /** A watch answer held back by {@link MIN_WATCH_GAP_MS}, sent when the gap is over. */
  replyTimer?: ReturnType<typeof setTimeout> | null;
  /** The player's sight as last read; an empty one (all fog) until the first read worked. */
  sight: LiveSight | null;
  sightAt: number;
  /** True while the sight is being re-read after a change: pushes go out without cells then. */
  sightStale: boolean;
  sightLoad?: Promise<void> | null;
  /** Raised by every sight change heard; a read that started before the last one reads again. */
  sightWanted: number;
  /** Each zone's mask under `sight`, worked out when first needed. */
  masks: Map<number, ZoneMask>;
  /** The last read failed: pushes go out as versions only until a retry works. */
  sightFailed?: boolean;
  sightRetry?: ReturnType<typeof setTimeout> | null;
  /** The player's own cells were sent whole on this socket ({@link tellOwnCells}). */
  ownTold?: boolean;
  /** The `sv` the map was last told of; null until `live.ok`. */
  toldSight: string | null;
  /** Mates' changes being gathered ({@link SIGHT_GATHER_MS}). */
  tellTimer?: ReturnType<typeof setTimeout> | null;
  /** Reads the sight again when a Flinger's countdown runs out, which no write announces. */
  dueTimer?: ReturnType<typeof setTimeout> | null;
  /** The finish last read for: one that stays due after its read waits {@link SIGHT_REFRESH_MS}, never a second. */
  dueRead?: number;
  /** Pushes waiting for the sight being re-read ({@link holdPush}). */
  held?: { push: PreparedPush; z: [number, number][] }[] | null;
}

const NO_SIGHT: LiveSight = { sv: "", sources: [], revealed: [] };

let deps: LiveGatewayDeps | null = null;
let presenceTimer: ReturnType<typeof setInterval> | null = null;

/** world -> zone -> sockets watching it */
const watchers = new Map<string, Map<number, Set<LiveSocket>>>();
const byUser = new Map<number, Set<LiveSocket>>();
const byAlliance = new Map<number, Set<LiveSocket>>();

export const initLiveGateway = (next: LiveGatewayDeps): void => {
  deps = next;
  if (presenceTimer) clearInterval(presenceTimer);
  presenceTimer = null;
  if (next.present) {
    presenceTimer = setInterval(() => {
      if (byUser.size) void deps?.present?.([...byUser.keys()], Date.now()).catch(() => undefined);
    }, PRESENCE_MS);
    presenceTimer.unref?.();
  }
};

/** For the load check and tests: how many live sockets this process holds, and the zones watched. */
export const liveStats = (): { sockets: number; zones: number } => {
  let sockets = 0;
  for (const set of byUser.values()) sockets += set.size;
  let zones = 0;
  for (const world of watchers.values()) zones += world.size;
  return { sockets, zones };
};

const send = (socket: LiveSocket, message: unknown): void => {
  socket.ws.send(JSON.stringify(message));
};

const addTo = <K>(index: Map<K, Set<LiveSocket>>, key: K, socket: LiveSocket): void => {
  let set = index.get(key);
  if (!set) index.set(key, (set = new Set()));
  set.add(socket);
};

const removeFrom = <K>(index: Map<K, Set<LiveSocket>>, key: K, socket: LiveSocket): void => {
  const set = index.get(key);
  if (!set) return;
  set.delete(socket);
  if (!set.size) index.delete(key);
};

const watch = (socket: LiveSocket, zone: number): void => {
  let world = watchers.get(socket.world);
  if (!world) watchers.set(socket.world, (world = new Map()));
  addTo(world, zone, socket);
};

const unwatch = (socket: LiveSocket, zone: number): void => {
  const world = watchers.get(socket.world);
  if (!world) return;
  removeFrom(world, zone, socket);
  if (!world.size) watchers.delete(socket.world);
};

const bytesOf = (data: string | Buffer): number => (typeof data === "string" ? Buffer.byteLength(data) : data.byteLength);

/** A valid zone id: `zoneX * 10000 + zoneY` on an 80 x 80 grid of zones. */
const isZoneId = (value: unknown): value is number =>
  typeof value === "number" && Number.isInteger(value) && value >= 0 && Math.floor(value / 10000) < 80 && value % 10000 < 80;

/** A push log id as Redis writes them (`<ms>-<seq>`). */
const isLogId = (value: unknown): value is string => typeof value === "string" && /^\d{1,16}-\d{1,10}$/.test(value);

/** The zone's mask under the socket's sight, worked out once per sight. */
const maskOf = (socket: LiveSocket, zone: number): ZoneMask => {
  let mask = socket.masks.get(zone);
  if (mask === undefined) {
    mask = deps ? zoneMask(socket.sight, zone, deps.shape()) : 0;
    socket.masks.set(zone, mask);
  }
  return mask;
};

/** Reads the socket's sight again (sign-in, a sight change, a watch long after the last read). */
/** How long after a failed sight read it is tried again. */
export const SIGHT_RETRY_MS = 5_000;

const loadSight = (socket: LiveSocket): Promise<void> => {
  if (socket.sightLoad) return socket.sightLoad;
  socket.sightStale = true;
  socket.sightFailed = false;
  if (socket.sightRetry) clearTimeout(socket.sightRetry);
  socket.sightRetry = null;
  socket.sightLoad = (async () => {
    try {
      // Read again while a change came in during the read: the answer may predate it.
      for (let tries = 0; tries < 3 && deps; tries++) {
        const wanted = socket.sightWanted;
        const sight = await deps.sight(socket.userId);
        socket.sight = sight;
        socket.sightAt = Date.now();
        socket.masks.clear();
        if (socket.sightWanted === wanted) {
          socket.sightStale = false;
          noteSight(socket);
          return;
        }
      }
      throw new Error("sight kept changing while it was read");
    } catch (error) {
      // Stale until a retry works: pushes go out without cells (the map asks `getarea`, which
      // reads the fog itself).
      socket.sightFailed = true;
      deps?.warn(`Live map sight not read for ${socket.userId}: ${error}`);
      socket.sightRetry = setTimeout(() => {
        socket.sightRetry = null;
        if (byUser.get(socket.userId)?.has(socket)) void loadSight(socket);
      }, SIGHT_RETRY_MS);
      socket.sightRetry.unref?.();
    } finally {
      socket.sightLoad = null;
      releaseHeld(socket);
    }
  })();
  return socket.sightLoad;
};

/** The sight was read: tells the map if it changed, and sets the timer for its next change by the clock. */
const noteSight = (socket: LiveSocket): void => {
  if (!byUser.get(socket.userId)?.has(socket)) return;
  if (socket.dueTimer) clearTimeout(socket.dueTimer);
  socket.dueTimer = null;
  const dueAt = socket.sight?.dueAt;
  if (dueAt !== undefined) {
    // Half a second into that second, so the level read is the new one.
    const soonest = socket.dueRead !== undefined && dueAt <= socket.dueRead ? SIGHT_REFRESH_MS : 1_000;
    const wait = Math.min(MAX_DUE_MS, Math.max(soonest, dueAt * 1000 + 500 - Date.now()));
    socket.dueTimer = setTimeout(() => {
      // A wait cut short at a day has not reached its finish yet.
      if (dueAt * 1000 <= Date.now()) socket.dueRead = dueAt;
      sightChanged(socket);
      void loadSight(socket);
    }, wait);
    socket.dueTimer.unref?.();
  }

  const { toldSight: told, sight } = socket;
  if (told === null || !sight) return;
  if (sight.sv === told) {
    // Gathered changes that undid each other.
    if (socket.tellTimer) clearTimeout(socket.tellTimer);
    socket.tellTimer = null;
    return;
  }
  if (isOwnChange(told, sight.sv)) {
    tellSight(socket);
    return;
  }
  socket.tellTimer ??= setTimeout(() => tellSight(socket), SIGHT_GATHER_MS);
  socket.tellTimer.unref?.();
};

/** Sends the map everything its sight gained and lost since it was last told. */
const tellSight = (socket: LiveSocket): void => {
  if (socket.tellTimer) clearTimeout(socket.tellTimer);
  socket.tellTimer = null;
  const { toldSight: told, sight } = socket;
  if (told === null || !sight || !byUser.get(socket.userId)?.has(socket)) return;
  // The change as the sight stands now, which may be newer than the last read.
  const changes = sight.since?.(told);
  const sv = changes?.sv ?? sight.sv;
  if (sv === told) return;
  socket.toldSight = sv;
  // A whole set is not pushed: the map asks for it, over a connection that compresses.
  const whole = !changes || [changes.own, changes.att, changes.ally].some((part) => part?.w);
  send(socket, whole ? { type: "live.sight", sv } : { type: "live.sight", from: told, ...changes });
};

/** A sight change was heard for this socket: no cells until it is read again. */
const sightChanged = (socket: LiveSocket): void => {
  socket.sightStale = true;
  socket.sightWanted += 1;
};

/**
 * Takes a frame if it is the live map's: a socket already signed in as the
 * live map, or a `live.auth` on a socket not yet signed in to anything.
 * Returns false for anything chat should handle.
 */
export const routeLive = async (ws: ServerWebSocket<SocketData>, data: string | Buffer): Promise<boolean> => {
  const live = ws.data.live;
  if (!live) {
    if (ws.data.userId !== null) return false;
    const text = typeof data === "string" ? data : data.toString();
    if (!text.startsWith('{"type":"live.')) return false;
    if (bytesOf(data) > CHAT_SOCKET_LIMITS.maxUnauthenticatedBytes) {
      ws.close(1009, "Message too large");
      return true;
    }
    await signIn(ws, text);
    return true;
  }

  let message: { type?: unknown; z?: unknown; since?: unknown; away?: unknown; own?: unknown };
  try {
    message = JSON.parse(typeof data === "string" ? data : data.toString());
  } catch {
    return true;
  }
  if (message.type === "live.watch") await setWatch(live, message.z, isLogId(message.since) ? message.since : null, awayOf(message.away), message.own === 1);
  // `live.ping` and anything else: nothing to do (the frame itself resets the idle timer).
  return true;
};

const signIn = async (ws: ServerWebSocket<SocketData>, text: string): Promise<void> => {
  let message: { type?: unknown; token?: unknown };
  try {
    message = JSON.parse(text);
  } catch {
    return;
  }
  if (message.type !== "live.auth" || typeof message.token !== "string" || !message.token || !deps) return;
  let identity: LiveIdentity | null = null;
  try {
    identity = await deps.authenticate(message.token);
  } catch (error) {
    deps.warn(`Live map sign-in failed: ${error}`);
  }
  if (!identity) {
    ws.send(JSON.stringify({ type: "live.fail" }));
    ws.close(1008, "Sign-in refused");
    return;
  }
  // The socket may have closed while the sign-in was checked.
  if (ws.readyState !== undefined && ws.readyState > 1) return;
  const mine = byUser.get(identity.userId);
  if (mine && mine.size >= maxSocketsPerPlayer()) {
    // The oldest goes: a player who opened a new tab is looking at that one.
    const oldest = mine.values().next().value;
    if (oldest) {
      dropLive(oldest);
      oldest.ws.close(1000, "Opened elsewhere");
    }
  }
  // Until the sight is read the player sees nothing through this socket (fail closed). Registered
  // first, so a sight change heard during the read makes it read again.
  const socket: LiveSocket = {
    ...identity,
    ws,
    zones: new Set(),
    lastWatchAt: 0,
    sight: NO_SIGHT,
    sightAt: 0,
    sightStale: true,
    sightWanted: 0,
    toldSight: null,
    masks: new Map(),
  };
  ws.data.live = socket;
  if (ws.data.loginDeadline) clearTimeout(ws.data.loginDeadline);
  ws.data.loginDeadline = null;
  addTo(byUser, socket.userId, socket);
  if (socket.allianceId) addTo(byAlliance, socket.allianceId, socket);
  await loadSight(socket);
  if (!byUser.get(socket.userId)?.has(socket)) return;
  void deps.present?.([socket.userId], Date.now()).catch(() => undefined);
  socket.toldSight = socket.sight?.sv ?? "";
  send(socket, { type: "live.ok", ...svOf(socket) });
};

/** Added to the time a map says it was away: a change written just before, still in its bundle. */
export const AWAY_MARGIN_MS = 60_000;

/** `live.watch`'s `away` (ms the map was not listening), or null for none or nonsense. */
const awayOf = (value: unknown): number | null =>
  typeof value === "number" && Number.isFinite(value) && value >= 0 ? Math.min(value, RELATIONS_MS) : null;

/** `live.redo` for every relation that changed since `from`. */
const tellMissedRelations = async (socket: LiveSocket, from: number): Promise<void> => {
  if (!deps?.relationsSince) return;
  try {
    const others = await deps.relationsSince(socket.userId, from);
    if (others.length && byUser.get(socket.userId)?.has(socket)) send(socket, { type: "live.redo", u: others });
  } catch (error) {
    deps.warn(`Live map relations not read: ${error}`);
  }
};

/** `live.own` with every cell the player owns, once per socket (a map asks once, as it opens). */
const tellOwnCells = async (socket: LiveSocket): Promise<void> => {
  if (!deps?.ownCells || socket.ownTold) return;
  socket.ownTold = true;
  try {
    const cells = await deps.ownCells(socket.userId, socket.world);
    if (byUser.get(socket.userId)?.has(socket)) send(socket, { type: "live.own", c: cells, all: 1 });
  } catch (error) {
    // Nothing said: the map asks for their zones itself after a moment.
    deps.warn(`Live map own cells not read: ${error}`);
  }
};

/** The sight's version for a frame: none while it could not be read, or with the fog off. */
const svOf = (socket: LiveSocket): { sv?: string } => (socket.sight?.sv && !socket.sightStale ? { sv: socket.sight.sv } : {});

const setWatch = async (socket: LiveSocket, raw: unknown, since: string | null, away: number | null = null, own = false, now: number = Date.now()): Promise<void> => {
  if (!deps || !Array.isArray(raw)) return;
  // The 5-minute check also re-reads the sight: a Flinger finishing on its clock is written nowhere.
  if (now - socket.sightAt > SIGHT_REFRESH_MS) await loadSight(socket);
  if (!byUser.get(socket.userId)?.has(socket)) return;
  const next = new Set<number>();
  for (const value of raw) {
    if (next.size >= MAX_WATCHED) break;
    // A zone the fog hides entirely is not the player's to know about (not even that it changed).
    if (isZoneId(value) && maskOf(socket, value) !== 0) next.add(value);
  }
  for (const zone of socket.zones) if (!next.has(zone)) unwatch(socket, zone);
  for (const zone of next) if (!socket.zones.has(zone)) watch(socket, zone);
  socket.zones = next;

  // Back after a short break: what the log holds since the last push it saw, before the versions.
  if (since) await replay(socket, since);
  // And whose relation to the player changed meanwhile: no version carries that.
  if (away !== null) await tellMissedRelations(socket, now - away - AWAY_MARGIN_MS);
  // A map opened again: the player's own cells, whose armies move no version. Not waited for.
  if (own) void tellOwnCells(socket);

  // The answer: at once, or (a second watch inside the gap) once the gap is over, for the list then.
  const wait = socket.lastWatchAt + MIN_WATCH_GAP_MS - now;
  if (wait > 0) {
    socket.replyTimer ??= setTimeout(() => {
      socket.replyTimer = null;
      void answerWatch(socket, Date.now());
    }, wait);
    return;
  }
  await answerWatch(socket, now);
};

/** Sends every watched zone's version (`live.zones` with `all`). */
const answerWatch = async (socket: LiveSocket, now: number): Promise<void> => {
  if (!deps || !byUser.get(socket.userId)?.has(socket)) return;
  socket.lastWatchAt = now;
  const ids = [...socket.zones].filter((id) => maskOf(socket, id) !== 0);
  let versions: number[] = [];
  try {
    versions = await deps.versions(socket.world, ids);
  } catch (error) {
    deps.warn(`Live map versions not read: ${error}`);
    return;
  }
  // `all`: the answer to a watch, every watched zone; a push carries only the changed ones.
  send(socket, { type: "live.zones", all: 1, ...svOf(socket), z: ids.map((id, index) => [id, versions[index] ?? 0]) });
};

/** Forgets a socket (closed, or replaced by a newer tab). */
export const dropLive = (socket: LiveSocket): void => {
  if (socket.sightRetry) clearTimeout(socket.sightRetry);
  socket.sightRetry = null;
  socket.held = null;
  if (socket.replyTimer) clearTimeout(socket.replyTimer);
  socket.replyTimer = null;
  if (socket.tellTimer) clearTimeout(socket.tellTimer);
  socket.tellTimer = null;
  if (socket.dueTimer) clearTimeout(socket.dueTimer);
  socket.dueTimer = null;
  for (const zone of socket.zones) unwatch(socket, zone);
  socket.zones.clear();
  removeFrom(byUser, socket.userId, socket);
  if (socket.allianceId) removeFrom(byAlliance, socket.allianceId, socket);
};

/** The socket closed: true when it was a live one (chat has nothing to clean up then). */
export const closeLive = (ws: ServerWebSocket<SocketData>): boolean => {
  const live = ws.data.live;
  if (!live) return false;
  dropLive(live);
  ws.data.live = undefined;
  return true;
};

/** A player cell's owner, or 0 (camps, water, ground). */
const ownerOf = (cell: PushedCell): number => {
  const payload = cell[2] as { uid?: unknown; b?: unknown } | null | undefined;
  return payload && typeof payload.uid === "number" && typeof payload.b === "number" && payload.b >= 2 ? payload.uid : 0;
};

/**
 * What one socket may be sent of a set of changed zones and cells: the zones its fog does not
 * wholly hide (`z`), the cells it can see in them (`cells`, indexes), and the zones to ask again
 * (`rz`): one holding the player's own cell whose full copy is not on its way (`ownSent`), or one
 * whose cells did not come (`incomplete`).
 */
const cut = (
  socket: LiveSocket,
  zones: readonly (readonly number[])[],
  cells: readonly PushedCell[],
  zoneCells: Map<number, number[]>,
  ownSent: boolean,
  incomplete: ReadonlySet<number>,
): { z: (readonly number[])[]; cells: number[]; rz: number[] } => {
  const z: (readonly number[])[] = [];
  const included = new Set<number>();
  const rz = new Set<number>();
  for (const pair of zones) {
    const zone = pair[0]!;
    const mask = maskOf(socket, zone);
    if (mask === 0) continue;
    z.push(pair);
    if (incomplete.has(zone)) rz.add(zone);
    for (const index of zoneCells.get(zone) ?? []) {
      const cell = cells[index]!;
      if (!maskShows(mask, zone, cell[0], cell[1])) continue;
      if (ownerOf(cell) === socket.userId) {
        // The player's own cell: its full copy comes on their own channel, or they ask again.
        if (!ownSent) rz.add(zone);
        continue;
      }
      included.add(index);
    }
  }
  return { z, cells: [...included].sort((a, b) => a - b), rz: [...rz] };
};

/** Which of `cells` (indexes) each zone's 11 x 11 answer holds. */
const cellsByZone = (zones: Iterable<number>, cells: readonly PushedCell[]): Map<number, number[]> => {
  const out = new Map<number, number[]>();
  for (const zone of zones) {
    const list: number[] = [];
    cells.forEach((cell, index) => {
      if (inZoneAnswer(zone, cell[0], cell[1])) list.push(index);
    });
    if (list.length) out.set(zone, list);
  }
  return out;
};

/**
 * A `livemap:zones` push: each watching socket gets its own zones' new versions and the changed
 * cells its fog lets it see, once. Sockets that may be sent the same are sent the same text, built
 * once.
 */
export const fanOutZones = (payload: string): void => {
  let message: CellsMessage;
  try {
    message = JSON.parse(payload);
  } catch {
    return;
  }
  const world = watchers.get(message.w);
  if (!world || !message.z) return;
  const perSocket = new Map<LiveSocket, [number, number][]>();
  for (const [key, version] of Object.entries(message.z)) {
    const set = world.get(Number(key));
    if (!set) continue;
    for (const socket of set) {
      let list = perSocket.get(socket);
      if (!list) perSocket.set(socket, (list = []));
      list.push([Number(key), Number(version)]);
    }
  }
  if (!perSocket.size) return;
  const push = preparePush(message);
  for (const [socket, z] of perSocket) {
    if (socket.sightStale && !socket.sightFailed) {
      // Its sight is being re-read (tens of ms): the push waits for it, then is cut to the new one.
      holdPush(socket, push, z);
      continue;
    }
    deliver(socket, push, z);
  }
};

/** A push's parts shared by every socket it goes to, and the frames already built for them. */
interface PreparedPush {
  cells?: PushedCell[];
  zoneCells: Map<number, number[]>;
  cellText?: string[];
  head: string;
  adText: string;
  owners: Set<number>;
  frames: Map<string, string>;
}

const NO_ZONES = new Set<number>();

const preparePush = (message: CellsMessage): PreparedPush => {
  const cells = message.x ? undefined : message.c;
  return {
    ...(cells && { cells, cellText: cells.map((cell) => JSON.stringify(cell)) }),
    zoneCells: cells ? cellsByZone(Object.keys(message.z).map(Number), cells) : new Map<number, number[]>(),
    head: `{"type":"live.cells"${message.id ? `,"id":${JSON.stringify(message.id)}` : ""}`,
    adText: message.ad?.length ? `,"ad":${JSON.stringify(message.ad)}` : "",
    owners: new Set(message.ow ?? []),
    frames: new Map(),
  };
};

/** Sends one socket its part of a push (`z`: the watched zones it changed). */
const deliver = (socket: LiveSocket, push: PreparedPush, z: [number, number][]): void => {
  if (!push.cells || socket.sightStale) {
    // No cells (too many, not built) or a sight that could not be read: the versions alone, ask again.
    const shown = z.filter(([zone]) => maskOf(socket, zone) !== 0);
    if (shown.length) send(socket, { type: "live.zones", z: shown });
    return;
  }
  const part = cut(socket, z, push.cells, push.zoneCells, push.owners.has(socket.userId), NO_ZONES);
  if (!part.z.length) return;
  const key = `${JSON.stringify(part.z)}|${part.cells.join(",")}|${part.rz.join(",")}`;
  let frame = push.frames.get(key);
  if (frame === undefined) {
    frame =
      `${push.head},"z":${JSON.stringify(part.z)},"c":[${part.cells.map((index) => push.cellText![index]).join(",")}]` +
      `${part.cells.length ? push.adText : ""}${part.rz.length ? `,"rz":${JSON.stringify(part.rz)}` : ""}}`;
    push.frames.set(key, frame);
  }
  socket.ws.send(frame);
};

/** Most pushes held for one socket while its sight is re-read; past it, the oldest go as versions only. */
export const MAX_HELD_PUSHES = 50;

/** Keeps a push for a socket whose sight is being re-read; `loadSight` sends them when it is done. */
const holdPush = (socket: LiveSocket, push: PreparedPush, z: [number, number][]): void => {
  const held = (socket.held ??= []);
  held.push({ push, z });
  if (held.length > MAX_HELD_PUSHES) {
    const oldest = held.shift()!;
    const shown = oldest.z.filter(([zone]) => maskOf(socket, zone) !== 0);
    if (shown.length) send(socket, { type: "live.zones", z: shown });
  }
};

/** The held pushes, in order, cut to the sight now read (or as versions, if it could not be). */
const releaseHeld = (socket: LiveSocket): void => {
  const held = socket.held;
  socket.held = null;
  if (!held || !byUser.get(socket.userId)?.has(socket)) return;
  for (const { push, z } of held) deliver(socket, push, z.filter(([zone]) => socket.zones.has(zone)));
};

/**
 * Back after a short break (`live.watch` with `since`): everything the log holds after `since`
 * for the socket's zones, as one `live.cells` with `rp: 1`, cut to what its sight shows NOW, each
 * cell's latest copy only. Each zone is `[zone, last version, first version]`: the map takes it
 * only when it held the version just before the first. A log that no longer reaches back that far
 * sends nothing; the watch answer's versions catch up as in stage 1.
 */
const replay = async (socket: LiveSocket, since: string): Promise<void> => {
  if (!deps?.readLog || !socket.zones.size) return;
  let log: LogRead;
  try {
    log = await deps.readLog(since);
  } catch (error) {
    deps.warn(`Live map log not read: ${error}`);
    return;
  }
  if (!log.complete || !log.entries.length) return;
  const range = new Map<number, [number, number]>();
  const incomplete = new Set<number>();
  const latest = new Map<string, PushedCell>();
  const crests = new Map<number, unknown>();
  let lastId: string | undefined;
  for (const entry of log.entries) {
    lastId = entry.id ?? lastId;
    if (entry.w !== socket.world) continue;
    for (const [key, raw] of Object.entries(entry.z ?? {})) {
      const zone = Number(key);
      if (!socket.zones.has(zone)) continue;
      const version = Number(raw);
      const seen = range.get(zone);
      range.set(zone, seen ? [Math.max(seen[0], version), Math.min(seen[1], version)] : [version, version]);
      if (entry.x || !entry.c) incomplete.add(zone);
    }
    for (const cell of entry.c ?? []) latest.set(`${cell[0]},${cell[1]}`, cell);
    for (const crest of entry.ad ?? []) crests.set(crest.alliance_id, crest);
  }
  if (!range.size) return;
  const cells = [...latest.values()];
  const zones = [...range].map(([zone, [last, first]]) => [zone, last, first] as const);
  // No own-channel copies in the log: a zone holding one of the player's own cells is asked again.
  const part = cut(socket, zones, cells, cellsByZone(range.keys(), cells), false, incomplete);
  if (!part.z.length) return;
  send(socket, {
    type: "live.cells",
    rp: 1,
    ...(lastId && { id: lastId }),
    z: part.z,
    c: part.cells.map((index) => cells[index]),
    ...(part.cells.length && crests.size && { ad: [...crests.values()] }),
    ...(part.rz.length && { rz: part.rz }),
  });
};

/**
 * A `livemap:own` message: a player's own cells in full (`live.own`), or the players whose relation
 * to them changed (`live.redo {u}`: the map asks again every cached zone holding those players'
 * cells; it only names players the player already knows, the other side of their own truce,
 * friendship or attack), or that a Repeat plan of theirs was saved (`live.plans`: an attack the
 * server finished for them, or one played on another device).
 */
export const fanOutOwn = (payload: string): void => {
  let message: OwnMessage;
  try {
    message = JSON.parse(payload);
  } catch {
    return;
  }
  for (const socket of byUser.get(message.u) ?? []) {
    if (message.c?.length && socket.world === message.w) send(socket, { type: "live.own", c: message.c });
    if (message.ro?.length) send(socket, { type: "live.redo", u: message.ro });
    if (message.pl) send(socket, { type: "live.plans" });
  }
};

/**
 * A `livemap:sight` message: the players (and alliances' members) whose sight may have changed.
 * Each is read again at once, for the pushes' sake; the map is told when it did ({@link noteSight}).
 */
export const fanOutSight = async (payload: string): Promise<void> => {
  let message: SightMessage;
  try {
    message = JSON.parse(payload);
  } catch {
    return;
  }
  const users = (message.u ?? []).filter((id) => byUser.has(id));
  // Until their sight is read again, their pushes wait for it (`sightStale`, `holdPush`).
  for (const id of users) for (const socket of byUser.get(id) ?? []) sightChanged(socket);
  for (const id of message.a ?? []) for (const socket of byAlliance.get(id) ?? []) sightChanged(socket);
  // A player whose sight changed may have joined or left an alliance: re-read theirs.
  if (users.length && deps) {
    try {
      const alliances = await deps.alliancesOf(users);
      for (const id of users) {
        const now = alliances.get(id) ?? null;
        for (const socket of byUser.get(id) ?? []) {
          if (socket.allianceId === now) continue;
          if (socket.allianceId) removeFrom(byAlliance, socket.allianceId, socket);
          socket.allianceId = now;
          if (now) addTo(byAlliance, now, socket);
        }
      }
    } catch (error) {
      deps.warn(`Live map alliances not re-read: ${error}`);
    }
  }
  const told = new Set<LiveSocket>();
  for (const id of users) for (const socket of byUser.get(id) ?? []) told.add(socket);
  for (const id of message.a ?? []) for (const socket of byAlliance.get(id) ?? []) told.add(socket);
  for (const socket of told) {
    sightChanged(socket);
  }
  await Promise.all([...told].map((socket) => loadSight(socket)));
};

/** Tests only: forgets every socket. */
export const resetLiveGateway = (): void => {
  watchers.clear();
  byUser.clear();
  byAlliance.clear();
  if (presenceTimer) clearInterval(presenceTimer);
  presenceTimer = null;
  deps = null;
};
