import type { BaseLoadResponse } from "@/api/types";
import type { WastelandState } from "@/api/wasteland";

/**
 * The hand-over from the yard to the Frozen Wasteland's map room
 * (`app/scenes/WastelandScene.ts`): the own yard's load (for the attack's
 * army and its checks, so the room need not load the yard again) and a word
 * to show on arrival (a Wasteland attack's landing). Taken once.
 */
export interface RoomEntry {
  readonly save: BaseLoadResponse | null;
  readonly notice: string | null;
  /** Whose map to open: null for the player's own, else the friend's they went to help. */
  readonly owner: number | null;
  /** DEV only (the layout check, pictures): a map to show instead of the server's, and the yard to pick on it. */
  readonly preview?: { readonly state: WastelandState; readonly pick: string | null };
}

let pending: RoomEntry | null = null;

export const handToRoom = (entry: RoomEntry): void => {
  pending = entry;
};

export const takeRoomEntry = (): RoomEntry | null => {
  const entry = pending;
  pending = null;
  return entry;
};
