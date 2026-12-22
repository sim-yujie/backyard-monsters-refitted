import { buildOffer, type BuildGate } from "@/game/yard/buildCatalogue";
import { actionKey, type YardActionResult, type YardStore } from "@/game/yard/YardStore";
import { INFERNO_LOCKED_MESSAGE } from "@/game/yard/surfaceInferno";
import { post } from "./http";
import type { UpgradeCost, YardResponse } from "./types";
import { yardBody, type YardRefusal } from "./yard";

/**
 * Building from the build menu (`docs/design/yard-buildings.md` §5.3; wire
 * contract in `docs/server-api.md` "Yard actions"):
 *
 *   POST /api/:apiVersion/bm/yard/build           type, x, y
 *   POST /api/:apiVersion/bm/yard/build/cancel    id
 *   POST /api/:apiVersion/bm/yard/build/instant   type, x, y
 *   POST /api/:apiVersion/bm/yard/build/walls     type, cells (JSON [[x, y], …])
 *
 * The calls hold no state; {@link buildActions} runs them through the
 * `YardStore`'s one-at-a-time queue, which merges each answer, so a line of
 * walls clicked quickly goes out one block at a time, each re-checked against
 * the yard the answer before it left.
 */

const BUILD_PATH = "/api/:apiVersion/bm/yard/build";

/** `report` of `build`. */
export interface BuildReport {
  /** The new building's id. */
  id: number;
  t: number;
  x: number;
  y: number;
  /** The countdown written, after Sharper Tools; 0 for a wall or trap. */
  seconds: number;
  /** Written finished at level 1 (a wall or trap, D13). */
  finished: boolean;
  cost: UpgradeCost;
  /** Points awarded now: a finished wall or trap's. */
  points: number;
}

/** `report` of `build/instant`. */
export interface InstantBuildReport {
  id: number;
  t: number;
  x: number;
  y: number;
  /** Shiny charged. */
  credits: number;
  points: number;
}

/** `report` of `build/walls`: a drawn line of wall Blocks (walls Option B). */
export interface BuildWallsReport {
  t: number;
  /** The Blocks built, in line order. */
  built: { id: number; x: number; y: number }[];
  /** The cells left out, in line order, with the single build's refusal reason. */
  refused: { x: number; y: number; reason: string; placement?: string; with?: number }[];
  /** The one charge for the lot. */
  cost: UpgradeCost;
  points: number;
}

/** `report` of `build/cancel`. */
export interface CancelBuildReport {
  id: number;
  t: number;
  /** What came back, after the storage cap. */
  refund: UpgradeCost;
}

/**
 * Places a new building. Refusals, in the server's order: 400 `notBuildable`,
 * `townHall`, `limit`, `requirements`, `shortfall`, `placement`, `workers`.
 */
export const buildAt = (
  type: number,
  x: number,
  y: number,
  baseid?: string,
  /** `topUp`: the Shiny the player agreed to for a short pool (Flash's `TopoffBuild`). */
  extra: { topUp?: number } = {},
): Promise<YardResponse<BuildReport>> =>
  post<YardResponse<BuildReport>>(
    BUILD_PATH,
    yardBody(extra.topUp === undefined ? { type, x, y } : { type, x, y, topUp: extra.topUp }, baseid),
  );

/** Places a new building finished, for Shiny. Refusals: `build`'s short of `shortfall` and `workers`, then `shinyLocked`, `credits`. */
export const instantBuildAt = (
  type: number,
  x: number,
  y: number,
  baseid?: string,
): Promise<YardResponse<InstantBuildReport>> =>
  post<YardResponse<InstantBuildReport>>(
    `${BUILD_PATH}/instant`,
    yardBody({ type, x, y }, baseid),
  );

/**
 * Builds a line of wall Blocks, in order (`server/src/services/yard/buildWalls.ts`):
 * blocked cells skipped, the rest built while the hall's limit and the
 * resources last. Refusals when nothing at all builds: `build`'s, and 400
 * `notWall`.
 */
export const buildWallsAt = (
  type: number,
  cells: readonly { x: number; y: number }[],
  baseid?: string,
): Promise<YardResponse<BuildWallsReport>> =>
  post<YardResponse<BuildWallsReport>>(
    `${BUILD_PATH}/walls`,
    yardBody({ type, cells: JSON.stringify(cells.map(({ x, y }) => [x, y])) }, baseid),
  );

/** Takes down a building still under construction for its full price back. Refusal: `notBuilding`. */
export const cancelBuild = (
  id: number,
  baseid?: string,
): Promise<YardResponse<CancelBuildReport>> =>
  post<YardResponse<CancelBuildReport>>(`${BUILD_PATH}/cancel`, yardBody({ id }, baseid));

/** The three calls, so the actions can be handed a stand-in under test. */
export interface BuildApi {
  build: typeof buildAt;
  instant: typeof instantBuildAt;
  cancel: typeof cancelBuild;
  /** Absent in older stand-ins; the line then cannot be sent. */
  walls?: typeof buildWallsAt;
}

export const buildApi: BuildApi = { build: buildAt, instant: instantBuildAt, cancel: cancelBuild, walls: buildWallsAt };

/** The queue keys, for `store.isRunning`. */
export const BuildKey = {
  place: (type: number): string => actionKey("build", type),
  cancel: (id: number): string => actionKey("cancel", id),
} as const;

/** A local refusal, in the server's shape. */
const refuse = (reason: string, message: string): YardRefusal => ({
  reason,
  message,
  detail: {},
  local: true,
});

/**
 * A gate as the sentence a local refusal carries. A main-yard Inferno
 * building's (`inferno`) hall is the Under Hall and its price the purse's,
 * in the server's words for them (`server/src/services/yard/surfaceInferno.ts`).
 */
export const gateMessage = (gate: BuildGate, inferno = false): string => {
  switch (gate.reason) {
    case "infernoLocked":
      return INFERNO_LOCKED_MESSAGE;
    case "townHall":
      if (inferno) return `Under Hall Level ${Math.max(gate.need, 1)} required.`;
      return gate.have <= 0 ? "Build a Town Hall first." : `That needs a level ${gate.need} Town Hall.`;
    case "limit":
      return gate.next === null
        ? `You already have ${gate.have}, the most a yard can hold.`
        : `You already have ${gate.have}. Upgrade your ${inferno ? "Under Hall" : "Town Hall"} to level ${gate.next} to build more.`;
    case "requirements":
      return "That needs other buildings first.";
    case "shortfall":
      return inferno ? "You do not have enough Inferno resources for that." : "You do not have enough resources for that.";
    case "workers":
      return "All your workers are busy.";
    case "credits":
      return "You do not have enough Shiny for that.";
    case "coins":
      return "You do not have enough Glimmers for that.";
  }
};

/** The server's reason for a gate: a main-yard Inferno building's hall gate is `underHall`. */
const reasonOf = (gate: BuildGate, inferno: boolean): string =>
  inferno && gate.reason === "townHall" ? "underHall" : gate.reason;

export interface BuildActions {
  /** Places a building of `type` with its footprint at `(x, y)`. */
  build(type: number, x: number, y: number, topUp?: number): Promise<YardActionResult<BuildReport>>;
  /** The same, finished at once for Shiny. */
  instant(type: number, x: number, y: number): Promise<YardActionResult<InstantBuildReport>>;
  /** Cancels a building under construction. */
  cancel(id: number): Promise<YardActionResult<CancelBuildReport>>;
  /** Builds a drawn line of wall Blocks of `type`, in order. */
  walls(type: number, cells: readonly { x: number; y: number }[]): Promise<YardActionResult<BuildWallsReport>>;
}

/**
 * The build routes through `store.run`, each re-checking its gate against the
 * state the answer ahead of it left (T4). Placement is not re-checked here:
 * the placement already held the spot, and the server measures it again.
 */
export const buildActions = (store: YardStore, api: BuildApi = buildApi): BuildActions => ({
  build: (type, x, y, topUp) =>
    store.run({
      key: BuildKey.place(type),
      check: (reader) => {
        const offer = buildOffer(type, reader);
        if (!offer) return refuse("notBuildable", "That cannot be built here.");
        // A topped-up build pays its shortfall in Shiny: the server prices and checks it.
        if (topUp !== undefined && offer.gate?.reason === "shortfall") return null;
        return offer.gate ? refuse(reasonOf(offer.gate, offer.inferno), gateMessage(offer.gate, offer.inferno)) : null;
      },
      send: (_api, ...yard) =>
        topUp === undefined ? api.build(type, x, y, ...yard) : api.build(type, x, y, yard[0], { topUp }),
    }),
  instant: (type, x, y) =>
    store.run({
      key: BuildKey.place(type),
      check: (reader) => {
        const offer = buildOffer(type, reader);
        if (!offer) return refuse("notBuildable", "That cannot be built here.");
        return offer.instantGate
          ? refuse(reasonOf(offer.instantGate, offer.inferno), gateMessage(offer.instantGate, offer.inferno))
          : null;
      },
      send: (_api, ...yard) => api.instant(type, x, y, ...yard),
    }),
  cancel: (id) =>
    store.run({
      key: BuildKey.cancel(id),
      check: (reader) => {
        const building = reader.building(id);
        if (!building) return refuse("badRequest", "That building is not in your yard.");
        return building.countdown?.kind === "build"
          ? null
          : refuse("notBuilding", "That building is not under construction.");
      },
      send: (_api, ...yard) => api.cancel(id, ...yard),
    }),
  // The same gate as one Block: the first Block of the line must be buildable.
  // Each cell after it is the server's to judge.
  walls: (type, cells) =>
    store.run({
      key: BuildKey.place(type),
      check: (reader) => {
        if (cells.length === 0) return refuse("badRequest", "Draw a line first.");
        const offer = buildOffer(type, reader);
        if (!offer) return refuse("notBuildable", "That cannot be built here.");
        return offer.gate ? refuse(reasonOf(offer.gate, offer.inferno), gateMessage(offer.gate, offer.inferno)) : null;
      },
      send: (_api, ...yard) => (api.walls ?? buildWallsAt)(type, cells, ...yard),
    }),
});
