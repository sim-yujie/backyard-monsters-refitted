import { setLocalRoute } from "@/api/http";
import type {
  DesignedSlot,
  InfernoEditorStatus,
  InfernoYardResponse,
  TribeId,
  TribeYardResponse,
  WastelandEditorStatus,
  WastelandTowerLevel,
  WastelandYardResponse,
} from "@/api/tribeEditor";
import { TribeYardSim } from "./tribeYardSim";

/**
 * The tribe yard editor's session (LOCAL game only): which yard the yard
 * screen has open in place of the player's own, and the {@link TribeYardSim}
 * that answers its yard routes in the browser meanwhile.
 *
 * Three modes: a Map Room 2 tribe camp ({@link TribeEdit}), an Inferno yard
 * the owner designs as a Gauntlet or Moloch tier yard ({@link InfernoEdit},
 * owner, 5 Dec 2026), or one of the Frozen Wasteland's 43 yards
 * ({@link WastelandEdit}, owner, 8 Dec 2026).
 *
 * The picker hands the yard screen a target ({@link setTribeEditTarget},
 * {@link setInfernoEditTarget}); the screen takes it as it opens
 * ({@link consumeTribeEditTarget}), starts the session and ends it when it
 * closes, so leaving the yard screen in any way leaves the editor and the
 * player's own routes go to the server again.
 */

/** A Map Room 2 tribe camp's yard. */
export interface TribeEdit {
  readonly kind?: "tribe";
  readonly tribe: TribeId;
  /** The tribe's display name: "Legionnaire", "Kozu", "Abunakki", "Dreadnaut". */
  readonly name: string;
  readonly level: number;
  /** The level the yard it opened with stands at. */
  readonly from: number;
  readonly saved: boolean;
  readonly sim: TribeYardSim;
}

/** Which designed yard is open (or was last saved): Gauntlet yard 3, "spiral". */
export interface DesignedSlotRef {
  slot: DesignedSlot;
  n: number;
  label: string;
}

/** An Inferno yard being designed. */
export interface InfernoEdit {
  readonly kind: "inferno";
  /** The start key it opened from (`blank`, `descent:1`, `gauntlet:3`, …); saves build on it. */
  readonly from: string;
  /** "Descent yard 1", "Gauntlet yard 3", … */
  readonly name: string;
  /** The designed yard it opened as, or last saved as; null for a new one. */
  slot: DesignedSlotRef | null;
  /** What is saved where, for the overwrite check; replaced after each save. */
  status: InfernoEditorStatus;
  readonly sim: TribeYardSim;
}

/** A Frozen Wasteland yard being tuned (owner, 8 Dec 2026). */
export interface WastelandEdit {
  readonly kind: "wasteland";
  /** 1-43. */
  readonly n: number;
  /** "Outer leaf 2, arm 3", "Ice Throne". */
  readonly name: string;
  readonly toughness: number;
  /**
   * The frost towers the yard may hold (owner, 9 Dec 2026: one per arm, none
   * on arm 6, all five on the Ice Throne; the server's `wastelandArms.ts`).
   * The build menu offers only these, beside the walls and traps.
   */
  readonly frostTowers: readonly number[];
  /** Each tower group's level and fortification in the yard's ring (owner, 11 Dec 2026); empty from an older server. */
  readonly towerLevels: readonly WastelandTowerLevel[];
  /** Drift, Gate and Hollow (owner, 11 Dec 2026): the pool yard open and the pool's size; view only. */
  readonly pool?: { readonly pick: number; readonly size: number; readonly th: number };
  readonly viewOnly: boolean;
  /** The label it was saved with ("" for the slot's name). */
  label: string;
  /** The 43 yards; replaced after each save. */
  status: WastelandEditorStatus;
  readonly sim: TribeYardSim;
}

export type YardEdit = TribeEdit | InfernoEdit | WastelandEdit;

/** Whether an edit is the Inferno mode's. */
export const isInfernoEdit = (edit: YardEdit | null | undefined): edit is InfernoEdit => edit?.kind === "inferno";

/** Whether an edit is the Wasteland mode's. */
export const isWastelandEdit = (edit: YardEdit | null | undefined): edit is WastelandEdit => edit?.kind === "wasteland";

/** What the Wasteland mode's picker hands the yard screen. */
export interface WastelandEditTarget {
  kind: "wasteland";
  response: WastelandYardResponse;
  status: WastelandEditorStatus;
}

/** What the Inferno mode's picker hands the yard screen. */
export interface InfernoEditTarget {
  kind: "inferno";
  response: InfernoYardResponse;
  status: InfernoEditorStatus;
}

export type TribeEditTarget = (TribeYardResponse & { name: string }) | InfernoEditTarget | WastelandEditTarget;

const isInfernoTarget = (target: TribeEditTarget): target is InfernoEditTarget =>
  (target as { kind?: unknown }).kind === "inferno" && "status" in target;

const isWastelandTarget = (target: TribeEditTarget): target is WastelandEditTarget =>
  (target as { kind?: unknown }).kind === "wasteland" && "status" in target;

let target: TribeEditTarget | null = null;
let current: YardEdit | null = null;

/** Asks the next yard screen to open this tribe yard in the editor. */
export const setTribeEditTarget = (response: TribeYardResponse & { name: string }): void => {
  target = response;
};

/** Asks the next yard screen to open this Inferno yard in the editor. */
export const setInfernoEditTarget = (response: InfernoYardResponse, status: InfernoEditorStatus): void => {
  target = { kind: "inferno", response, status };
};

/** Asks the next yard screen to open this Wasteland yard in the editor. */
export const setWastelandEditTarget = (response: WastelandYardResponse, status: WastelandEditorStatus): void => {
  target = { kind: "wasteland", response, status };
};

/** Takes (and clears) the yard the yard screen was asked to open. */
export const consumeTribeEditTarget = (): TribeEditTarget | null => {
  const taken = target;
  target = null;
  return taken;
};

/** Starts editing: from now on the yard's routes are answered by the sim. */
export function startTribeEdit(response: TribeYardResponse & { name: string }): TribeEdit;
export function startTribeEdit(response: TribeEditTarget): YardEdit;
export function startTribeEdit(response: TribeEditTarget): YardEdit {
  let edit: YardEdit;
  if (isWastelandTarget(response)) {
    edit = {
      kind: "wasteland",
      n: response.response.n,
      name: response.response.name,
      toughness: response.response.toughness,
      frostTowers: response.response.frostTowers ?? [],
      towerLevels: response.response.towerLevels ?? [],
      ...(response.response.pool && { pool: response.response.pool }),
      viewOnly: response.response.viewOnly === true,
      label: response.response.label,
      status: response.status,
      sim: new TribeYardSim(response.response.yard),
    };
  } else if (isInfernoTarget(response)) {
    const sim = new TribeYardSim(response.response.yard);
    edit = {
      kind: "inferno",
      from: response.response.from,
      name: response.response.fromLabel,
      slot: response.response.slot,
      status: response.status,
      sim,
    };
  } else {
    const tribe = response as TribeYardResponse & { name: string };
    const sim = new TribeYardSim(tribe.yard);
    edit = {
      tribe: tribe.tribe,
      name: tribe.name,
      level: tribe.level,
      from: tribe.from,
      saved: tribe.saved,
      sim,
    };
  }
  current = edit;
  setLocalRoute(edit.sim.handle);
  return edit;
}

/** Stops editing: the yard's routes go to the server again. */
export const endTribeEdit = (): void => {
  if (!current) return;
  current = null;
  setLocalRoute(null);
};

/** Whether the yard on screen is a Frozen Wasteland yard in the editor's Wasteland mode. */
export const isWastelandEditing = (): boolean => current?.kind === "wasteland";

/** The frost towers the Wasteland yard being edited may hold; empty when none is. */
export const wastelandFrostTowers = (): readonly number[] =>
  current?.kind === "wasteland" ? current.frostTowers : [];

/** Whether the yard on screen is a yard in the editor (free, instant, no limits), either mode. */
export const isTribeEditing = (): boolean => current !== null;
