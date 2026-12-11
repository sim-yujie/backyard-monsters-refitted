import { ApiError, get, postJson } from "./http";
import type { ApiEnvelope, BaseLoadResponse, BuildingDataMap } from "./types";

/**
 * The tribe yard editor's routes (LOCAL servers only; the server registers
 * them only with `TRIBE_EDITOR=on`, `ENV=local` and no production `NODE_ENV`,
 * `server/src/controllers/tribeEditor/tribeEditor.ts`). Anywhere else they
 * answer 404, which {@link tribeEditorStatus} reads as "off".
 *
 *   GET  /api/:apiVersion/dev/tribe-editor/status
 *   GET  /api/:apiVersion/dev/tribe-editor/yard   tribe, level
 *   POST /api/:apiVersion/dev/tribe-editor/save   tribe, level, buildingdata, …
 *   POST /api/:apiVersion/dev/tribe-editor/reset  tribe, level (drops the LOCAL database's
 *                                                 stored camps of that tribe and level)
 */

const PREFIX = "/api/:apiVersion/dev/tribe-editor";

/** The four Map Room 2 tribes, by the id the server's data files use. */
export type TribeId = "legionnaire" | "kozu" | "abunaki" | "dreadnaught";

export interface EditorTribe {
  id: TribeId;
  /** "Legionnaire", "Kozu", "Abunakki", "Dreadnaut". */
  name: string;
  /** The levels its camps can have. */
  levels: number[];
  /** Where the original layouts stand. */
  originals: number[];
  /** Levels with a yard the editor saved. */
  saved: number[];
}

export interface TribeEditorStatus extends ApiEnvelope {
  enabled: true;
  tribes: EditorTribe[];
}

export interface TribeYardResponse extends ApiEnvelope {
  tribe: TribeId;
  level: number;
  /** The level the yard it opens with stands at: `level`, or the nearest below. */
  from: number;
  /** Whether that yard was saved by the editor (false for an original layout). */
  saved: boolean;
  yard: BaseLoadResponse;
}

export interface TribeSaveBody {
  tribe: TribeId;
  level: number;
  buildingdata: BuildingDataMap;
  academy?: Record<string, unknown>;
  monsters?: Record<string, unknown>;
  lockerdata?: Record<string, unknown>;
}

export interface TribeSaveResponse extends TribeEditorStatus {
  tribe: TribeId;
  level: number;
  /** The data file written, relative to the server folder. */
  file: string;
  buildings: number;
}

/**
 * Whether this build may ask for the editor at all: a development build (the
 * local game under Vite). The live game is a production build and never asks,
 * so its yard opens send no `status` request that can only answer 404
 * (13,640 of them a day on the live server, 28 Nov 2026).
 */
export const tribeEditorBuild = (): boolean => import.meta.env.DEV === true;

/** The editor's status, or null when this server has it off (or does not know it). */
export const tribeEditorStatus = async (): Promise<TribeEditorStatus | null> => {
  if (!tribeEditorBuild()) return null;
  try {
    const status = await get<TribeEditorStatus>(`${PREFIX}/status`);
    return status.enabled === true ? status : null;
  } catch (caught) {
    if (caught instanceof ApiError) return null;
    throw caught;
  }
};

/** The yard a camp of this tribe and level uses now. */
export const loadTribeYard = (tribe: TribeId, level: number): Promise<TribeYardResponse> =>
  get<TribeYardResponse>(`${PREFIX}/yard`, { tribe, level });

/** "Save as <Tribe> level <N>". */
export const saveTribeYard = (body: TribeSaveBody): Promise<TribeSaveResponse> =>
  postJson<TribeSaveResponse>(`${PREFIX}/save`, { ...body });

export interface TribeResetResponse extends ApiEnvelope {
  tribe: TribeId;
  level: number;
  /** How many stored camps the local database dropped. */
  removed: number;
}

/**
 * "Reset attacked camps": camps of this tribe and level that were already
 * opened or attacked keep their stored yard; this drops those rows in the
 * LOCAL database, so they are made again from the saved yard.
 */
export const resetTribeCamps = (tribe: TribeId, level: number): Promise<TribeResetResponse> =>
  postJson<TribeResetResponse>(`${PREFIX}/reset`, { tribe, level });

/* ── The Inferno mode (owner, 5 Dec 2026) ───────────────────────────────
 *
 *   GET  /api/:apiVersion/dev/tribe-editor/inferno/status
 *   GET  /api/:apiVersion/dev/tribe-editor/inferno/yard   from
 *   POST /api/:apiVersion/dev/tribe-editor/inferno/save   slot, n, label, from, overwrite, buildingdata, …
 *
 * The owner designs the Gauntlet's pit floors and the new Moloch tiers
 * (`server/src/controllers/tribeEditor/infernoEditor.ts`).
 */

const INFERNO_PREFIX = `${PREFIX}/inferno`;

/** The two kinds of designed Inferno yard. */
export type DesignedSlot = "gauntlet" | "molochTier";

/** A yard to start from: `blank`, `descent:N`, `moloch:<baseid>`, `gauntlet:N`, `molochTier:N`. */
export interface InfernoSource {
  key: string;
  label: string;
}

export interface DesignedYardSummary {
  n: number;
  label: string;
  from: string;
  savedAt: string;
}

export interface DesignedSlotStatus {
  id: DesignedSlot;
  /** "Gauntlet yard", "Moloch tier yard". */
  name: string;
  /** The highest number it takes. */
  max: number;
  saved: DesignedYardSummary[];
}

export interface InfernoEditorStatus extends ApiEnvelope {
  enabled: true;
  sources: InfernoSource[];
  slots: DesignedSlotStatus[];
}

export interface InfernoYardResponse extends ApiEnvelope {
  /** The start key it opened from. */
  from: string;
  /** "Descent yard 1", "Gauntlet yard 3", … */
  fromLabel: string;
  /** The saved yard it opened, when it is one. */
  slot: { slot: DesignedSlot; n: number; label: string } | null;
  /** An Inferno yard (`type: "inferno"`). */
  yard: BaseLoadResponse;
}

export interface InfernoSaveBody {
  slot: DesignedSlot;
  n: number;
  label: string;
  from: string;
  /** Required to replace a yard already saved under that number. */
  overwrite: boolean;
  buildingdata: BuildingDataMap;
  monsters?: Record<string, unknown>;
  academy?: Record<string, unknown>;
  lockerdata?: Record<string, unknown>;
}

export interface InfernoSaveResponse extends InfernoEditorStatus {
  slot: DesignedSlot;
  n: number;
  label: string;
  /** The yard's file, relative to the server folder. */
  file: string;
  buildings: number;
}

/** The Inferno mode's status, or null when this server has the editor off. */
export const infernoEditorStatus = async (): Promise<InfernoEditorStatus | null> => {
  if (!tribeEditorBuild()) return null;
  try {
    const status = await get<InfernoEditorStatus>(`${INFERNO_PREFIX}/status`);
    return status.enabled === true ? status : null;
  } catch (caught) {
    if (caught instanceof ApiError) return null;
    throw caught;
  }
};

/** The yard a start key names, as an Inferno yard to edit. */
export const loadInfernoEditYard = (from: string): Promise<InfernoYardResponse> =>
  get<InfernoYardResponse>(`${INFERNO_PREFIX}/yard`, { from });

/** "Save as Gauntlet yard N" / "Save as Moloch tier yard N". */
export const saveInfernoYard = (body: InfernoSaveBody): Promise<InfernoSaveResponse> =>
  postJson<InfernoSaveResponse>(`${INFERNO_PREFIX}/save`, { ...body });

/* ── The Wasteland mode (owner, 8 Dec 2026) ─────────────────────────────
 *
 *   GET  /api/:apiVersion/dev/tribe-editor/wasteland/status
 *   GET  /api/:apiVersion/dev/tribe-editor/wasteland/yard   n
 *   POST /api/:apiVersion/dev/tribe-editor/wasteland/save   n, label, buildingdata
 *
 * The Frozen Wasteland's 43 Frostmaw yards, copied from live yards and tuned
 * here (`server/src/controllers/tribeEditor/wastelandEditor.ts`).
 */

const WASTELAND_PREFIX = `${PREFIX}/wasteland`;

export interface WastelandYardSummary {
  /** 1-43. */
  n: number;
  /** "301"-"343". */
  baseid: string;
  /** 0 outer leaves … 4 the Ice Throne. */
  ring: number;
  kind: "leaf" | "junction" | "throne";
  /** 1-5. */
  toughness: number;
  /** "Outer leaf 2, arm 3", "Ice Throne". */
  name: string;
  label: string;
  /** "live TH5 yard", "live TH5 yard, edited"; on Drift, Gate and Hollow "drawn per player from 79 live TH6 yards". */
  from: string;
  savedAt: string;
  saved: boolean;
  /** Drift, Gate and Hollow (owner, 11 Dec 2026): dealt per player from a pool of this many live yards. */
  pool?: number;
}

export interface WastelandEditorStatus extends ApiEnvelope {
  enabled: true;
  yards: WastelandYardSummary[];
}

/** One tower group's numbers in a Wasteland ring: "Cannon/Sniper", level 8, fortification 4. */
export interface WastelandTowerLevel {
  name: string;
  level: number;
  fort: number;
}

export interface WastelandYardResponse extends ApiEnvelope {
  n: number;
  name: string;
  toughness: number;
  /** The frost tower types this yard may hold (its arm's two, all five on the Ice Throne). */
  frostTowers: number[];
  /** Each tower group's level and fortification in the yard's ring (the server's `WASTELAND_LEVEL_GROUPS`). */
  towerLevels?: WastelandTowerLevel[];
  saved: boolean;
  label: string;
  /** On Drift, Gate and Hollow: which pool yard is open (0 first) of how many, and its source Town Hall. */
  pool?: { pick: number; size: number; th: number };
  /** A pool yard: it opens to view, it cannot be saved. */
  viewOnly?: boolean;
  /** A main yard with `frostmaw: true`. */
  yard: BaseLoadResponse;
}

export interface WastelandSaveBody {
  n: number;
  label: string;
  buildingdata: BuildingDataMap;
}

export interface WastelandSaveResponse extends WastelandEditorStatus {
  n: number;
  label: string;
  /** The yard's file, relative to the server folder. */
  file: string;
  buildings: number;
}

/** The Wasteland mode's status, or null when this server has the editor off (or an older server). */
export const wastelandEditorStatus = async (): Promise<WastelandEditorStatus | null> => {
  if (!tribeEditorBuild()) return null;
  try {
    const status = await get<WastelandEditorStatus>(`${WASTELAND_PREFIX}/status`);
    return status.enabled === true ? status : null;
  } catch (caught) {
    if (caught instanceof ApiError) return null;
    throw caught;
  }
};

/** Wasteland yard `n`, to edit; on a pooled ring pool yard `pick` (without it, the one this account is dealt), to view. */
export const loadWastelandEditYard = (n: number, pick?: number): Promise<WastelandYardResponse> =>
  get<WastelandYardResponse>(`${WASTELAND_PREFIX}/yard`, pick === undefined ? { n } : { n, pick });

/** "Save Wasteland yard N". */
export const saveWastelandYard = (body: WastelandSaveBody): Promise<WastelandSaveResponse> =>
  postJson<WastelandSaveResponse>(`${WASTELAND_PREFIX}/save`, { ...body });
