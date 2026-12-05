import { setLocalRoute } from "@/api/http";
import type {
  DesignedSlot,
  InfernoEditorStatus,
  InfernoYardResponse,
  TribeId,
  TribeYardResponse,
} from "@/api/tribeEditor";
import { TribeYardSim } from "./tribeYardSim";

/**
 * The tribe yard editor's session (LOCAL game only): which yard the yard
 * screen has open in place of the player's own, and the {@link TribeYardSim}
 * that answers its yard routes in the browser meanwhile.
 *
 * Two modes: a Map Room 2 tribe camp ({@link TribeEdit}), or an Inferno yard
 * the owner designs as a Gauntlet or Moloch tier yard ({@link InfernoEdit},
 * owner, 5 Dec 2026).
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

export type YardEdit = TribeEdit | InfernoEdit;

/** Whether an edit is the Inferno mode's. */
export const isInfernoEdit = (edit: YardEdit | null | undefined): edit is InfernoEdit => edit?.kind === "inferno";

/** What the Inferno mode's picker hands the yard screen. */
export interface InfernoEditTarget {
  kind: "inferno";
  response: InfernoYardResponse;
  status: InfernoEditorStatus;
}

export type TribeEditTarget = (TribeYardResponse & { name: string }) | InfernoEditTarget;

const isInfernoTarget = (target: TribeEditTarget): target is InfernoEditTarget =>
  (target as { kind?: unknown }).kind === "inferno" && "status" in target;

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
  if (isInfernoTarget(response)) {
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

/** Whether the yard on screen is a yard in the editor (free, instant, no limits), either mode. */
export const isTribeEditing = (): boolean => current !== null;
