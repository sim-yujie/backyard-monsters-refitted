import { AREA_ZONE_SIZE, WORLD_HEIGHT, WORLD_WIDTH } from "@/config";
import { unlockInbox } from "@/game/achievements/unlockInbox";
import { takeoverScores, type TakeoverScore } from "@/game/events/takeoverScores";
import type { MovePayment } from "@/game/maproom/rules/movePrice";
import { post, type RequestOptions } from "./http";
import type {
  AchievementUnlock,
  ApiEnvelope,
  GetAreaRequest,
  GetAreaResponse,
  MapCell,
  SightAnswer,
  TakeoverQuoteResponse,
} from "./types";

/**
 * Map Room 2 routes. Mounted at /worldmapv2/... with no /api/:apiVersion
 * prefix (docs/server-api.md §Map Room 2).
 */
const GET_AREA_PATH = "/worldmapv2/getarea";
const SIGHT_PATH = "/worldmapv2/sight";

/**
 * Rounds a coordinate down to a zone origin.
 *
 * The client divides the world into 10 x 10 zones aligned to multiples of 10
 * and asks for one zone at a time (docs/specs/maproom2.md §2). The server then
 * iterates x..x+10 inclusive, so what comes back is 11 x 11 and neighbouring
 * zones overlap by one row and one column.
 */
export const zoneOrigin = (value: number): number =>
  Math.floor(value / AREA_ZONE_SIZE) * AREA_ZONE_SIZE;

/** Stable id for a zone, matching the Flash client's `zoneX * 10000 + zoneY`. */
export const zoneId = (originX: number, originY: number): number =>
  (originX / AREA_ZONE_SIZE) * 10000 + originY / AREA_ZONE_SIZE;

/**
 * Fetches one area of the Map Room 2 grid.
 *
 * `x` and `y` are the zone origin, coerced to ints in 0..799 by the server's
 * zod schema; anything outside that range is a 400. `width` and `height` exist
 * in the old client's request but the server hardcodes both to 10 and ignores
 * what is sent, so they are not included here.
 *
 * No field on this call is a JSON string.
 *
 * The route sits behind verifyAccountStatus, so an account without an aged
 * Discord link gets a 401. It is also rate limited to 120 requests per minute
 * per user, which caps how fast the map may be panned.
 */
export const getArea = async (
  x: number,
  y: number,
  options: { sendResources?: boolean } = {},
): Promise<GetAreaResponse> => {
  const body: GetAreaRequest = {
    x: clampCoordinate(x, WORLD_WIDTH),
    y: clampCoordinate(y, WORLD_HEIGHT),
    sendresources: options.sendResources ? 1 : 0,
  };

  return post<GetAreaResponse>(GET_AREA_PATH, { ...body });
};

const GET_AREAS_PATH = "/worldmapv2/getareas";

/** `getareas`'s answer (live map, beta 9): each asked zone's `getarea` answer, in order. */
export interface GetAreasResponse extends ApiEnvelope {
  areas: GetAreaResponse[];
}

/**
 * Several zones' `getarea` answers in one call (`POST /worldmapv2/getareas`,
 * at most 10): the live map asks for the zones a push said changed together.
 */
export const getAreas = (
  zones: readonly { x: number; y: number }[],
  options: { sendResources?: boolean } = {},
): Promise<GetAreasResponse> =>
  post<GetAreasResponse>(GET_AREAS_PATH, {
    zones: zones.map((zone) => `${clampCoordinate(zone.x, WORLD_WIDTH)},${clampCoordinate(zone.y, WORLD_HEIGHT)}`).join(";"),
    sendresources: options.sendResources ? 1 : 0,
  });

const clampCoordinate = (value: number, size: number): number =>
  Math.min(Math.max(Math.trunc(value), 0), size - 1);

/**
 * Fetches what changed in the caller's Map Room 2 fog of war sight (issue #331,
 * `docs/design/fog-of-war.md` §5.2) since the one whose `sv` they hold ("" for
 * none), so the map can draw the fog edge and the minimap, and skip a zone
 * entirely outside it with no `getarea` request at all.
 */
export const getSight = (have: string): Promise<SightAnswer> => post<SightAnswer & ApiEnvelope>(SIGHT_PATH, { have });

/**
 * Reads one cell out of an area response.
 *
 * The payload is indexed `data[x][y]` with string keys, exactly as the server
 * builds it and the old client stored it.
 */
export const cellAt = (response: GetAreaResponse, x: number, y: number): MapCell | undefined =>
  response.data[String(x)]?.[String(y)];

/* ── Takeover (issue #82) ─────────────────────────────────────────────── */

/**
 * What taking a cell over would cost the caller, and whether the server
 * would allow it now (`POST /worldmapv2/takeoverquote`). Always a 200 with
 * `eligible` and `reason`; a cell the server cannot find answers
 * `reason: "notFound"` with no price.
 */
export const getTakeoverQuote = (baseid: string): Promise<TakeoverQuoteResponse> =>
  post<TakeoverQuoteResponse>("/worldmapv2/takeoverquote", { baseid });

/** How a takeover is paid: Flash's "Use resources" or "Use N Shiny". */
export type TakeoverPayment = "resources" | "shiny";

/** `takeoverCell`'s answer. */
export interface TakeoverCellResponse extends ApiEnvelope {
  /** Paid unlocks not yet shown (#204); absent when none, and while rewards are off. */
  achievements?: AchievementUnlock[];
  /** What the takeover scored in each event that counts takeovers (Monster Madness); absent when none is on. */
  eventPoints?: TakeoverScore[];
}

/**
 * Takes the cell over (`POST /worldmapv2/takeoverCell`). The server charges
 * its own price whatever is posted; a positive `shiny` only says which of the
 * two payments was chosen. A refusal is an {@link ApiError} with the reason in
 * `details.data.reason` and Flash's `err_takeoverproblem` suffix as the message.
 * The answer's `achievements` join the unlock pop-up's queue, which shows them
 * on the yard that opens next (`game/achievements/unlockInbox.ts`); its
 * `eventPoints` wait for that yard's "Veni, Vidi, Vici!" (`game/events/takeoverScores.ts`).
 */
export const takeOverCell = async (baseid: string, payment: TakeoverPayment): Promise<TakeoverCellResponse> => {
  const answer = await post<TakeoverCellResponse>("/worldmapv2/takeoverCell", {
    baseid,
    shiny: payment === "shiny" ? "1" : undefined,
  });
  unlockInbox.add(answer.achievements);
  takeoverScores.set(answer.eventPoints);
  return answer;
};

/**
 * Turns down the one chance at a destroyed player outpost
 * (`POST /worldmapv2/declinetakeover`, issue #182). Its 8 hours of damage
 * protection start now. `keepalive` lets it go out with a closing page.
 */
export const declineTakeover = (
  baseid: string,
  options: RequestOptions = {},
): Promise<ApiEnvelope & { protectedUntil?: number }> =>
  post<ApiEnvelope & { protectedUntil?: number }>("/worldmapv2/declinetakeover", { baseid }, options);

/* ── Move between own yards (outposts WP7, #186) ───────────────────────── */

/**
 * `POST /base/migrate`'s answer: the new home cell, or, inside the day after
 * the last move, when the next one may be made (and nothing was charged).
 */
export interface RelocateResponse extends ApiEnvelope {
  coords?: [number, number];
  cantMoveTill?: number;
  currenttime?: number;
}

/**
 * Moves the main yard onto one of the player's own outposts, destroying the
 * outpost (`PopupRelocateMe.as`). The server charges its own price; `price`,
 * in the way they chose to pay, is the one the player was shown, and the move
 * is refused when it costs more by now (`details.data.price` is the new one).
 * 0 is the free move (patch 13.1); whether there is one is the server's to say. A refusal
 * is an {@link ApiError} whose message is the reason, for Flash's
 * `msg_err_relocate` prefix.
 */
export const moveMainYard = (baseid: string, payment: MovePayment, price: number): Promise<RelocateResponse> =>
  post<RelocateResponse>("/base/migrate", {
    type: "outpost",
    baseid,
    shiny: payment === "shiny" ? "1" : undefined,
    price: String(price),
  });

/**
 * `POST /worldmapv2/randommove`'s answer (issue #366): the new home cell, how
 * many outposts were lost, and the move's time, which starts the week's wait.
 */
export interface RandomMoveResponse extends ApiEnvelope {
  coords?: [number, number];
  outpostsLost?: number;
  randommoveat?: number;
}

/**
 * Moves the main yard to a random free spot in the same world, losing every
 * outpost (issue #366). Free, once every 7 days. A refusal (the week not up,
 * an attack running) is an {@link ApiError} whose message is the reason in a
 * whole sentence; inside the week, `errorDetails.data.availableAt` says when.
 */
export const moveToRandomSpot = (): Promise<RandomMoveResponse> =>
  post<RandomMoveResponse>("/worldmapv2/randommove", {});

/** One of the player's yards for the world map's move tray (`POST /worldmapv2/ownarmies`, beta 9 #7). */
export interface OwnArmyYard {
  baseid: string;
  main: boolean;
  x: number;
  y: number;
  housed: Record<string, number>;
  /** Room from the yard's own Housing, as the server measures a move. */
  capacity: number;
  /** An attack is running there. */
  attack: boolean;
}

export interface OwnArmiesResponse extends ApiEnvelope {
  yards?: OwnArmyYard[];
}

/** Every one of the player's yards on the main yard's world, with its army and room. */
export const getOwnArmies = (): Promise<OwnArmiesResponse> => post<OwnArmiesResponse>("/worldmapv2/ownarmies", {});

export interface TransferBatchResponse extends ApiEnvelope {
  moved?: number;
  yards?: { baseid: string; housed: Record<string, number>; capacity: number }[];
}

/**
 * One move from the world map's tray: several pairs of the player's yards at
 * once (`POST /worldmapv2/transferbatch`). Free and instant. The server checks
 * every pair (ownership, one world, no attack running, what each source
 * houses, each target's room) and refuses the whole move if one fails.
 */
export const transferBatch = (
  moves: readonly { from: string; to: string; moved: Readonly<Record<string, number>> }[],
): Promise<TransferBatchResponse> =>
  post<TransferBatchResponse>("/worldmapv2/transferbatch", { moves: JSON.stringify(moves) });

/**
 * Moves monsters between two of the player's yards
 * (`POST /worldmapv2/transferassets`): the counts moved, `{ C1: 5 }` (#196).
 * The server applies them to both yards' rosters as it has them now, so a
 * monster that hatched since the map was read stays where it is; Flash posted
 * both whole rosters instead (`MapRoom.as:856-888`), which dropped it. The
 * server checks the source houses them and the target can house the result.
 */
export const transferMonsters = (
  frombaseid: string,
  tobaseid: string,
  moved: Readonly<Record<string, number>>,
): Promise<ApiEnvelope> =>
  post<ApiEnvelope>("/worldmapv2/transferassets", {
    frombaseid,
    tobaseid,
    moved: JSON.stringify(moved),
  });
